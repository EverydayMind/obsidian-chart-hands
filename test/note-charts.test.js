import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parse, stringify } from 'yaml';
import buildPlugin from './helpers/build-plugin.js';
import { loadHarness } from './helpers/locale-harness.js';
import { chartBlock } from './helpers/chart-block.js';
import { assertPlain } from './helpers/plain-result.js';
import { rebuildComment } from '../src/note-charts.js';

const code = buildPlugin();
const note = 'reports/chart.md';
const csv = 'data/raw.csv';
const fence = definition => ['```plotly', typeof definition === 'string' ? definition : JSON.stringify(definition), '```'].join('\n');
const plot = (...data) => fence({ data });
const plain = value => JSON.parse(JSON.stringify(value));
const text = result => result.content[0].text;
const ok = result => {
    assert.ok(!result.isError, text(result));
    assertPlain(result.structuredContent);
    return plain(result.structuredContent);
};
const invalid = (result, pattern) => {
    assert.equal(result.structuredContent.code, 'INVALID_ARGUMENT', text(result));
    assert.match(text(result), pattern);
};
const definition = result => parse(chartBlock(result).split('\n').slice(1, -1).join('\n'));
const checkedDefinition = result => {
    ok(result);
    return definition(result);
};

function provider(files, { locale = 'en', plugins, validator } = {}) {
    const { exports } = loadHarness(code, locale, { parse, stringify });
    const entries = Object.keys(files).map(path => ({ path, extension: path.split('.').at(-1) }));
    return exports.createAgentProvider({
        manifest: { id: 'chart-hands', name: 'Chart Hands', version: 'test' },
        app: { plugins, vault: {
            getAbstractFileByPath: path => entries.find(file => file.path === path),
            getFiles: () => entries,
            cachedRead: async file => files[file.path]
        } },
        ...(validator ? { ensureLibraries: async () => ({ validate: validator }) } : {})
    }, locale, { now: () => new Date(2026, 10, 28) });
}

test('C1 period rate requests chart rates, preserve percentage-point differences and order mixed requests', async () => {
    const request = '2025년 대비 2026년 부서별 증감률을 보여 줘';
    const p = provider({
        [csv]: '연도,부서,실적\n2025,A,10\n2025,B,90\n2026,A,20\n2026,B,80',
        'percent.csv': '연도,부서,집행률\n2025,A,10%\n2026,A,20%'
    }, { locale: 'ko' });
    const run = async (path, request) => ok(await p.callTool('suggest_chart', { path, request })).candidates;
    const [rate] = await run(csv, request);
    assert.equal(rate.type, 'barh');
    assert.equal((await run(csv, request)).length, 1);
    assert.match(rate.why, /합계/);
    assert.equal(rate.build.source.analysis.rank_by, 'rate');
    const out = checkedDefinition(await p.callTool('build_chart', rate.build)).data[0];
    const values = Object.fromEntries(out.y.map((label, i) => [label, out.x[i]]));
    assert.equal(values.A, 100);
    assert.ok(Math.abs(values.B - (-100 / 9)) < 1e-10);
    assert.deepEqual((await run(csv, request.replace('증감률', '증감액과 증감률'))).map(candidate => candidate.build.series[0].column), ['difference', 'rate']);
    for (const phrase of ['증가율', '감소율', '성장률', '신장률']) {
        assert.equal((await run(csv, request.replace('증감률', phrase)))[0].build.series[0].column, 'rate');
    }
    const [points] = await run('percent.csv', request.replace('실적', '집행률'));
    assert.equal(points.build.series[0].column, 'difference');
    assert.match(points.cautions.join(' '), /차이\(%p\).*상대 변화율\(%\)/);
    assert.match(points.why, /평균/);
    const en = provider({ [csv]: 'year,dept,actual\n2025,A,10\n2026,A,20' });
    for (const phrase of ['percent change', 'percentage change', 'growth rate', 'rate of change']) {
        const candidates = ok(await en.callTool('suggest_chart', { path: csv, request: `Show ${phrase} from 2025 to 2026` })).candidates;
        assert.deepEqual(candidates.map(candidate => candidate.build.series[0].column), ['rate'], phrase);
    }
});

test('C1 rate ranking and highlights include a small increase, and count zero baselines beyond the limit', async () => {
    const rows = ['2025,Small,1', '2026,Small,4'];
    for (let i = 0; i < 101; i++) rows.push(`2025,G${i},1000`, `2026,G${i},1100`);
    for (const group of ['Zero', 'None']) rows.push(`2025,${group},0`, `2026,${group},1`);
    const p = provider({ [csv]: '연도,부서,실적\n' + rows.join('\n') }, { locale: 'ko' });
    const [candidate] = ok(await p.callTool('suggest_chart', {
        path: csv, request: '2025년 대비 2026년 부서별 증감률을 보여 주고 증가가 가장 큰 1개를 강조해 줘'
    })).candidates;
    assert.deepEqual(candidate.build.highlight, { labels: ['Small'] });
    assert.match(candidate.cautions.join(' '), /기준값이 0인 2개/);
    const chart = checkedDefinition(await p.callTool('build_chart', candidate.build)).data[0];
    assert.equal(chart.x[chart.y.indexOf('Small')], 300);
    const analysis = candidate.build.source.analysis;
    const result = ok(await p.callTool('eda_analyze', { path: csv, analysis: { ...analysis, rank_by: 'ratio' } }));
    assert.equal(result.rankedBy, 'rate');
    assert.equal(result.chartArgs.series[0].column, 'rate');
    assert.equal(result.groups[0].group, 'Small');
    const top = ok(await p.callTool('suggest_chart', {
        path: csv, request: '2025년 대비 2026년 부서별 증감률 상위 1개만 보여 줘'
    })).candidates[0].build;
    assert.equal(top.source.analysis.limit, 1);
    assert.deepEqual(checkedDefinition(await p.callTool('build_chart', top)).data[0].y, ['Small']);
    const small = provider({ [csv]: '연도,부서,실적\n2025,A,0\n2026,A,20\n2025,B,1\n2026,B,2' });
    const withNull = ok(await small.callTool('eda_analyze', { path: csv, analysis }));
    assert.equal(withNull.groups.find(group => group.group === 'A').rate, null);
    const trace = checkedDefinition(await small.callTool('build_chart', withNull.chartArgs)).data[0];
    assert.equal(trace.y[trace.x.indexOf('A')], null);
});

test('C1 X 대비 Y selects distinct numeric reference and value columns or asks for values', async () => {
    const paths = {
        [csv]: '연도,부서,실적,계획\n2025,A,10,11\n2026,A,20,22\n2026,B,80,88',
        'budget.csv': '부서,예산,집행액\nA,10,8\nB,20,19',
        'previous.csv': '부서,전년,당해\nA,10,8\nB,20,19'
    };
    const p = provider(paths, { locale: 'ko' });
    for (const [path, request, value, reference] of [
        [csv, '계획 대비 실적을 보여 줘', '실적', '계획'],
        ['budget.csv', '예산 대비 집행액', '집행액', '예산'],
        ['previous.csv', '전년 대비 당해를 보여 줘', '당해', '전년']
    ]) {
        const result = ok(await p.callTool('suggest_chart', { path, request }));
        const ratio = result.candidates.find(candidate => candidate.build?.series[0].column === 'ratio');
        assert.deepEqual(ratio.build.source.analysis.columns, ['부서', value, reference]);
    }
    const ask = ok(await p.callTool('suggest_chart', { path: csv, request: '계획 대비 보여 줘' }));
    assert.ok(ask.needs.includes('values'));
    assert.ok(!ask.candidates.some(candidate => candidate.build));
    const explicit = ok(await p.callTool('suggest_chart', { path: csv, request: '계획 대비 실적을 보여 줘', values: ['계획'], reference: '실적' }));
    const ratio = explicit.candidates.find(candidate => candidate.build?.series[0].column === 'ratio');
    assert.deepEqual(ratio.build.source.analysis.columns, ['부서', '계획', '실적']);
});

test('C2 only named targets get automatic target lines in reference comparisons', async () => {
    for (const [reference, expected] of [['전년', false], ['계획', true], ['explanation', false], ['plant capacity', false], ['정원', false], ['annual planned value', true], ['annual_plan', true]]) {
        const p = provider({ [csv]: `권역,당해,${reference}\nA,10,20\nB,20,10` }, { locale: 'ko' });
        const analysis = { type: 'compare', columns: ['권역', '당해', reference], rank_by: 'rate' };
        const analyzed = ok(await p.callTool('eda_analyze', { path: csv, analysis }));
        const suggested = ok(await p.callTool('suggest_chart', { path: csv, goal: 'target', values: ['당해'], reference }));
        const ratio = suggested.candidates.find(candidate => candidate.build?.series[0].column === 'ratio');
        assert.equal(analyzed.rankedBy, 'ratio');
        assert.equal(analyzed.chartArgs.series[0].column, 'ratio');
        invalid(await p.callTool('build_chart', { ...analyzed.chartArgs, series: [{ column: 'rate' }] }), /ratio/);
        for (const args of [analyzed.chartArgs, ratio.build]) {
            assert.deepEqual(args.target, expected ? { value: 100 } : undefined, reference);
            const result = ok(await p.callTool('build_chart', { ...args, title_from: 'facts' }));
            if (expected) assert.match([result.titleDraft, ...result.factLines].join(' '), /목표 100/);
            else assert.doesNotMatch([result.titleDraft, ...result.factLines].join(' '), /목표/);
        }
        if (!expected) assert.equal(ratio.why, `${reference} 대비 비율(%)을 보여줍니다.`);
    }
});

test('C3 provider percentage means and summary functions round-trip to build_chart', async () => {
    const p = provider({
        [csv]: '부서,집행률\nA,20%\nA,20%\nB,50%',
        'period.csv': '연도,부서,집행률,계획\n2025,A,20%,60%\n2025,A,40%,40%\n2025,B,80%,80%\n2026,A,30%,40%\n2026,B,50%,60%',
        'summary.csv': '실적\n20\n40\n60\n80'
    }, { locale: 'ko' });
    const analysis = { type: 'aggregate', columns: ['부서', '집행률'] };
    const analyze = async (path, analysis) => ok(await p.callTool('eda_analyze', { path, analysis }));
    const build = async args => checkedDefinition(await p.callTool('build_chart', args)).data[0];
    const mean = await analyze(csv, analysis);
    assert.equal(mean.chartArgs.source.analysis.function, 'mean');
    assert.deepEqual(mean.groups, [{ group: 'B', rows: 1, value: 50 }, { group: 'A', rows: 2, value: 20 }]);
    assert.ok(mean.notes.includes('단위가 %라서 합계 대신 단순 평균을 썼습니다. 합산할 수 있는 비중이면 function에 "sum"을 주세요. 전체 비율은 분자와 분모로 다시 계산해야 합니다.'));
    assert.deepEqual((await build(mean.chartArgs)).y, [50, 20]);
    const sum = await analyze(csv, { ...analysis, function: 'sum' });
    assert.deepEqual(sum.chart.values, [50, 40]);
    assert.equal(sum.notes, undefined);
    const direct = { ...mean.chartArgs, source: { path: csv, analysis } };
    assert.deepEqual((await build(direct)).y, [50, 40]);
    const periodSpec = { type: 'compare', columns: ['부서', '집행률'], period: { column: '연도', base: '2025', target: '2026' } };
    const period = await analyze('period.csv', periodSpec);
    assert.ok(Math.abs(period.overall.base - (20 + 40 + 80) / 3) < 1e-10);
    assert.equal(period.overall.target, 40);
    assert.equal(period.chartArgs.source.analysis.function, 'mean');
    assert.deepEqual((await build(period.chartArgs)).y, period.chart.difference);
    const ref = await analyze('period.csv', { type: 'compare', columns: ['부서', '집행률', '계획'] });
    assert.equal(ref.overall.value, 44);
    assert.equal(ref.overall.reference, 56);
    assert.equal(ref.chartArgs.source.analysis.function, 'mean');
    for (const [fn, value] of [[undefined, 50], ['sum', 200]]) {
        const result = await analyze('summary.csv', { type: 'summary', columns: ['실적'], ...(fn ? { function: fn } : {}) });
        assert.equal(result.chartArgs.source.analysis.function, fn ?? 'mean');
        assert.equal((await build(result.chartArgs)).value, value);
    }
    const pivot = await analyze('period.csv', { type: 'pivot', columns: ['연도', '부서', '집행률'] });
    assert.equal(pivot.chartArgs.source.analysis.function, 'mean');
});

test('C4 only nonempty overflow blocks calculation, even beyond ten row issues', async () => {
    const head = '| 이름 | 값 |\n|---|---|\n';
    const chart = plot({ type: 'bar', x: ['A'], y: [1] });
    const p = provider({
        [note]: head + '| A | 1 |\n| B | 10 | 80 |\n\n' + head + '| A | 1 | |\n' +
            String.raw`| A\|B | 2 |` + '\n| `a|b` | 3 |\n| short |\n\n' + chart,
        'later.md': head + '| short |\n'.repeat(10) + '| B | 10 | 80 |'
    }, { locale: 'ko' });
    const call = (tool, args) => p.callTool(tool, { path: note, ...args });
    const profile = await call('eda_profile', {});
    assert.equal(ok(profile).rowIssueCount, 1);
    assert.deepEqual(ok(profile).rowIssues, [{ line: 4, expected: 2, actual: 3 }]);
    assert.match(text(profile), /열 수가 맞지 않는 행 1개/);
    const analysis = { type: 'aggregate', columns: ['이름', '값'] };
    const error = /표 1의 4줄에 칸이 3개인데 머리글은 2열입니다.*\| 는 \\\| 로/;
    invalid(await call('eda_analyze', { analysis }), error);
    invalid(await call('suggest_chart', { goal: 'compare' }), error);
    invalid(await p.callTool('build_chart', { type: 'bar', source: { path: note, analysis }, series: [{ column: 'value' }] }), error);
    invalid(await call('read_charts', { chart: 1, compare: { path: note, labels: '이름', columns: ['값'] } }), error);
    assert.equal(ok(await call('eda_analyze', { table: 2, analysis })).total, 6);
    const second = ok(await call('eda_profile', { table: 2 }));
    assert.equal(second.rowIssueCount, 1);
    assert.deepEqual(second.rowIssues, [{ line: 11, expected: 2, actual: 1 }]);
    const later = ok(await call('eda_profile', { path: 'later.md' }));
    assert.equal(later.rowIssueCount, 11);
    assert.equal(later.rowIssues.length, 10);
    invalid(await call('eda_analyze', { path: 'later.md', analysis }), /13줄/);
    assert.equal(ok(await call('read_charts', {})).charts, 1);
    const edited = await p.callTool('build_chart', { from_chart: { path: note, chart: 1 }, style: 'print' });
    assert.deepEqual(checkedDefinition(edited).data[0].y, [1]);
});

test('C5 subtotal filters use the original cell and only warn for included rows', async () => {
    const markdown = '| 권역 | 부서 | 금액 |\n|---|---|---|\n| 동부 | A | 10 |\n| 동부 | **합계** | 10 |\n| 서부 | 소계 | 없음 |\n| 총계 | 소계 | 20 |';
    const p = provider({ [note]: markdown, [csv]: '권역,부서,금액\n동부,A,10\n동부,합계,10' }, { locale: 'ko' });
    const profile = ok(await p.callTool('eda_profile', { path: note }));
    assert.equal(profile.summaryRowCount, 3);
    assert.deepEqual(profile.summaryRowCandidates[0], { rowNumber: 2, column: '부서', label: '합계', line: 4 });
    const analysis = { type: 'aggregate', columns: ['권역', '금액'] };
    const result = ok(await p.callTool('eda_analyze', { path: note, analysis }));
    const fromCell = result.notes.find(line => line.includes('**합계**'));
    const filter = JSON.parse(fromCell.match(/\{.*\}/)[0]);
    assert.deepEqual(filter, { column: '부서', op: 'ne', value: '**합계**' });
    assert.equal(result.notes.length, 3);
    assert.ok(!result.notes.some(line => line.includes('없음')));
    const excluded = ok(await p.callTool('eda_analyze', { path: note, analysis: { ...analysis, filter: [filter] } }));
    assert.equal(excluded.total, 30);
    assert.ok(!excluded.notes.some(line => line.includes('**합계**')));
    const plainTotal = ok(await p.callTool('eda_analyze', { path: csv, analysis }));
    assert.match(plainTotal.notes[0], /"column":"부서","op":"ne","value":"합계"/);
    for (const spec of [{ type: 'summary', columns: ['금액'] }, { type: 'pivot', columns: ['권역', '부서', '금액'] }]) {
        const included = ok(await p.callTool('eda_analyze', { path: note, analysis: spec }));
        assert.ok(included.notes.some(line => line.includes('**합계**')));
        const without = ok(await p.callTool('eda_analyze', { path: note, analysis: { ...spec, filter: [filter] } }));
        assert.ok(!without.notes.some(line => line.includes('**합계**')));
    }
});

test('C6 changing a saved target replaces its exact pair and regenerates only a generated title', async () => {
    const paths = { [csv]: '부서,실적\nA,72%\nB,105%', [note]: '' };
    const p = provider(paths, { locale: 'ko' });
    const built = await p.callTool('build_chart', {
        type: 'bar', style: 'report', source: { path: csv, labels: '부서' }, series: [{ column: '실적' }],
        target: { value: 100 }, title_from: 'facts'
    });
    assert.match(ok(built).titleDraft, /목표 100%/);
    const body = chartBlock(built).split('\n').slice(1, -1);
    const comments = body.filter(line => line.startsWith('#'));
    const original = definition(built);
    const personal = { type: 'line', xref: 'paper', x0: 0, x1: 1, yref: 'y', y0: 77, y1: 77, line: { color: 'blue' } };
    original.layout.shapes.push(personal);
    const save = doc => { paths[note] = fence([...comments, stringify(doc)].join('\n')) + '\n\n- 기존 목표 100%'; };
    const edit = args => p.callTool('build_chart', { from_chart: { path: note, chart: 1 }, ...args });
    save(original);
    const changed = await edit({ target: { value: 90 } });
    const next = checkedDefinition(changed);
    assert.deepEqual(next.layout.shapes.map(shape => shape.y0), [90, 77]);
    assert.deepEqual(next.layout.shapes[1], personal);
    assert.match(next.layout.title.text, /목표 90%/);
    assert.doesNotMatch(next.layout.title.text, /100/);
    assert.ok(next.layout.annotations.some(annotation => annotation.text === '목표 90%'));
    assert.match(text(changed), /차트 아래 사실 줄은 이전 목표 기준일 수 있습니다\. factLines와 대조해 고치세요\./);
    assert.ok(ok(changed).factLines.some(line => line.includes('목표 90%')));
    assert.match(paths[note], /기존 목표 100%/);
    original.layout.title.text = '목표 100% 미달 1/2곳 · 표시 2곳 중 유효 2곳';
    save(original);
    assert.equal(checkedDefinition(await edit({ target: { value: 90 } })).layout.title.text, '목표 90% 미달 1/2곳');
    original.layout.title.text = '사람이 직접 고친 제목';
    save(original);
    assert.equal(checkedDefinition(await edit({ target: { value: 90 } })).layout.title.text, original.layout.title.text);
    const styled = await edit({ style: 'print' });
    assert.deepEqual(checkedDefinition(styled).layout.shapes, original.layout.shapes);
    assert.doesNotMatch(text(styled), /이전 목표/);
    original.layout.shapes.push(original.layout.shapes[0]);
    save(original);
    const ambiguous = await edit({ target: { value: 90 } });
    assert.deepEqual(checkedDefinition(ambiguous).layout.shapes.map(shape => shape.y0), [100, 77, 100, 90]);
    assert.match(text(ambiguous), /옛 목표선이 남아 있을 수 있습니다\./);

    const custom = await p.callTool('build_chart', {
        type: 'barh', y_title: '부서', x_title: '집행률', source: { path: csv, labels: '부서', limit: 1 },
        series: [{ column: '실적' }], target: { value: 100, label: '기존 기준' }, title_from: 'facts'
    });
    paths[note] = chartBlock(custom);
    const customEdit = checkedDefinition(await edit({ target: { value: 90 } }));
    assert.deepEqual(customEdit.layout.shapes.map(shape => shape.x0), [90]);
    assert.equal(customEdit.layout.title.text, '목표 90% 미달 1/1곳 · 전체 2곳 중 1곳 표시');

    // The unit stands only in the cells and in the title, after the name of the series.
    paths[csv] = '부서,실적,계획\nA,7달러,9달러\nB,9달러,9달러';
    const named = await p.callTool('build_chart', {
        type: 'bar', y_title: '금액', source: { path: csv, labels: '부서' },
        series: [{ column: '실적' }, { column: '계획' }], target: { value: 8 }, title_from: 'facts'
    });
    assert.equal(ok(named).titleDraft, '실적 · 목표 8달러 미달 1/2곳');
    paths[note] = chartBlock(named);
    assert.equal(checkedDefinition(await edit({ target: { value: 10 } })).layout.title.text, '실적 · 목표 10달러 미달 2/2곳');
});

test('a chart read back from a note knows values that are rates by the title of their axis', async () => {
    const paths = { [csv]: '연월,A,B\n2026-01,70,7\n2026-02,60,6\n2026-03,50,5', [note]: '' };
    const p = provider(paths, { locale: 'ko' });
    const lines = async args => {
        const built = await p.callTool('build_chart', { type: 'line', source: { path: csv, labels: '연월' }, ...args });
        paths[note] = chartBlock(built);
        const edited = await p.callTool('build_chart', { from_chart: { path: note, chart: 1 }, style: 'report' });
        return [built, edited].map(result => ok(result).factLines.join('\n'));
    };
    for (const text of await lines({ y_title: '점유율 (%)', series: [{ column: 'A' }] })) assert.match(text, /2026-02→2026-03 −10%p ·/);
    // Two units in one title: the values may be either.
    for (const text of await lines({ y_title: '금액(억원) / 비율(%)', series: [{ column: 'A' }] })) assert.match(text, /2026-02→2026-03 −10 ·/);
    for (const text of await lines({ y_title: '환율 (원)', series: [{ column: 'A', name: '환율' }] })) assert.match(text, /2026-02→2026-03 −10[^ ]* \(−16\.7%\)/);
    for (const text of await lines({ y_title: '금액 (억원)', series: [{ column: 'A' }] })) assert.match(text, /2026-02→2026-03 −10[^ ]* \(−16\.7%\)/);
    for (const text of await lines({ type: 'barh', x_title: '점유율 (%)', series: [{ column: 'A' }] })) assert.doesNotMatch(text, /%\)/);
});

test('a generated title of a chart with several series keeps naming the target series when the target changes', async () => {
    const paths = { [csv]: '연월,목표 달성률,집행률\n2026-01,91%,80%\n2026-02,92%,85%', [note]: '' };
    const p = provider(paths, { locale: 'ko' });
    const built = await p.callTool('build_chart', {
        type: 'line', source: { path: csv, labels: '연월' }, series: [{ column: '목표 달성률' }, { column: '집행률' }], target: { value: 95 }, title_from: 'facts'
    });
    const title = ok(built).titleDraft;
    assert.match(title, /^목표 달성률 · 2026년 2월 92%, 목표 95% 대비 −3%p/);
    const edit = async block => {
        paths[note] = block;
        const result = await p.callTool('build_chart', { from_chart: { path: note, chart: 1 }, target: { value: 90 } });
        return [checkedDefinition(result).layout.title.text, ok(result).factLines];
    };
    const expected = title.replace('목표 95% 대비 −3%p', '목표 90% 대비 +2%p');
    const [text, lines] = await edit(chartBlock(built));
    assert.equal(text, expected);
    assert.ok(lines.every(line => /(?:목표 달성률|집행률) · |^목표 90%보다 낮은 항목: 집행률 전체 2개; 목표 달성률 없음$/.test(line)), lines.join('\n'));
    // A chart made before the series was named: its generated title is still recognized and brought up to date.
    assert.equal((await edit(chartBlock(built).replaceAll(title, '2026-02 92%, 목표 95% 대비 −3%p · 표시 2항목 중 유효 2항목')))[0], expected);
    assert.equal((await edit(chartBlock(built).replaceAll(title, '사람이 고친 제목')))[0], '사람이 고친 제목');
});

test('H5 compare selects one chart, matches period labels and reports mismatches and both missing directions', async () => {
    const p = provider({
        [note]: [plot({ x: ['skip'], y: [99] }), plot({
            type: 'scatter', name: ' Sales ', x: [' 2026-01 ', '2026-03', '2026(전망)', 'W34'], y: [1, 183.2, 4, 5]
        })].join('\r\n'),
        [csv]: 'period,Sales_(USD),Other\n2026년 1월,1,8\n2026-03,138.2,183.2\n2026,4,3\n2026-W34,5,4'
    });
    const args = { path: note, chart: 2, compare: { path: 'raw.csv', labels: 'period' } };
    const result = await p.callTool('read_charts', args);
    const page = ok(result);
    assert.deepEqual([page.from, page.to, page.complete], [2, 2, true]);
    assert.deepEqual(page.items.map(item => item.chart), [2]);
    assert.equal(page.compare.path, csv);
    assert.deepEqual(page.compare.traces, [{
        trace: 1, column: 'Sales_(USD)', compared: 2, mismatchCount: 1,
        mismatches: [{ label: '2026-03', chart: 183.2, data: 138.2 }],
        chartOnly: { count: 2, labels: ['2026(전망)', 'W34'] },
        dataOnly: { count: 2, labels: ['2026', '2026-W34'] }
    }]);
    assert.match(text(result).split('\n')[0], /original column values/);
    assert.match(text(result).split('\n')[1], /2 compared · 1 different: 2026-03 chart 183.2, data 138.2/);
    assert.deepEqual(plain(result._meta), { 'dev.agentinterop/resource': { path: note, paths: [csv] }, 'dev.agentinterop/evidencePaths': [csv] });
    const tolerant = ok(await p.callTool('read_charts', { ...args, compare: { ...args.compare, tolerance: 45 } }));
    assert.equal(tolerant.compare.traces[0].mismatchCount, 0);
    assert.deepEqual(tolerant.compare.traces[0].mismatches, []);
});

test('H5 compare uses explicit numeric columns for horizontal bars and pies and refuses ambiguous names', async () => {
    const table = 'data/tables.md';
    const p = provider({
        [note]: plot({ type: 'bar', orientation: 'h', name: 'v', y: [' A ', 'B'], x: [1, 2] }, { type: 'pie', labels: ['A', 'B'], values: [4, 5] }),
        [table]: '| ignored | x |\n|---|---|\n| Z | 0 |\n\n| name | v | v_other | text |\n|---|---|---|---|\n| A | 1 | 4 | red |\n| B | 2 | 5 | green |'
    });
    const spec = { path: table, table: 2, labels: 'name' };
    const read = (compare, chart = 1) => p.callTool('read_charts', { path: note, chart, compare });
    const ambiguous = await read(spec);
    invalid(ambiguous, /compare.columns.*Numeric columns: v, v_other/);
    assert.deepEqual(plain(ambiguous._meta['dev.agentinterop/evidencePaths']), [table]);
    invalid(await read({ ...spec, columns: ['v'] }), /one numeric column per trace/);
    invalid(await read({ ...spec, columns: ['v', 'text'] }), /Numeric columns: v, v_other/);
    invalid(await read({ ...spec, columns: ['v', 'v_other'], tolerance: -1 }), /tolerance/);
    invalid(await read(spec, 2), /existing chart/);
    invalid(await p.callTool('read_charts', { path: note, compare: spec }), /requires a chart number/);
    const result = ok(await read({ ...spec, columns: ['v', 'v_other'] }));
    assert.equal(result.compare.table, 2);
    assert.deepEqual(result.compare.traces.map(trace => [trace.compared, trace.mismatchCount]), [[2, 0], [2, 0]]);
});

test('H5 compare caps previews while preserving counts and rejects duplicate dataset labels', async () => {
    const labels = Array.from({ length: 75 }, (_, i) => 'L' + i);
    const chart = { x: [...labels, ...Array.from({ length: 12 }, (_, i) => 'C' + i)], y: Array(87).fill(0) };
    const data = ['label,v', ...labels.map(label => label + ',1'), ...Array.from({ length: 13 }, (_, i) => 'D' + i + ',2')].join('\n');
    const args = { path: note, chart: 1, compare: { path: csv, labels: 'label', columns: ['v'] } };
    const result = ok(await provider({ [note]: plot(chart), [csv]: data }).callTool('read_charts', args));
    const [trace] = result.compare.traces;
    assert.deepEqual([trace.compared, trace.mismatchCount, trace.mismatches.length], [75, 75, 50]);
    assert.deepEqual([trace.chartOnly.count, trace.chartOnly.labels.length, trace.dataOnly.count, trace.dataOnly.labels.length], [12, 10, 13, 10]);
    const duplicate = provider({ [note]: plot(chart), [csv]: data + '\nL0,1' });
    invalid(await duplicate.callTool('read_charts', args), /duplicate labels/);
    const many = provider({ [note]: plot(...Array(12).fill(chart)), [csv]: data });
    const wide = await many.callTool('read_charts', { ...args, compare: { ...args.compare, columns: Array(12).fill('v') } });
    assert.ok(text(wide).length + 1 + JSON.stringify(wide.structuredContent).length <= 8000);
    const traces = ok(wide).compare.traces;
    assert.equal(traces.length, 12);
    assert.ok(traces.every(trace => trace.mismatchCount === 75 && trace.mismatches.length > 0 && trace.mismatches.length < 50));
});

test('H5 rebuild round-trips the same block and snippet and exposes the canonical source', async () => {
    const files = { [csv]: 'month,v\n2026-01,1\n2026-02,7\n2026-03,2' };
    const args = {
        type: 'bar', source: { path: 'raw.csv', labels: 'month' }, series: [{ column: 'v', name: 'V' }],
        style: 'report', title_from: 'facts', target: { value: 3 }, highlight: { top: 1 },
        x_title: 'Month', y_title: 'Quantity', caption: 'Published source'
    };
    const built = await provider(files).callTool('build_chart', args);
    const snippet = ok(built).reportSnippet;
    assert.match(snippet.split('\n')[1], /^# chart-hands source: data\/raw.csv/);
    assert.match(snippet.split('\n')[2], /^# chart-hands build v1: \{/);
    assert.equal(snippet.split('\n').at(-1), 'Source: Published source');
    assert.match(text(built).split('\n')[0], /^Source: data\/raw.csv$/);
    assert.ok(definition(built).layout.annotations.some(annotation => annotation.text === args.caption));
    const p = provider({ ...files, [note]: '# Report\r\n\r\n' + snippet.replaceAll('\n', '\r\n') + '\r\n\r\n- Separate list\r\nProse' });
    const read = await p.callTool('read_charts', { path: note });
    const [item] = ok(read).items;
    assert.equal(item.startLine, 3);
    assert.equal(item.endLine, 2 + chartBlock(built).split('\n').length);
    assert.deepEqual(item.snippet, { startLine: 3, endLine: 2 + snippet.split('\n').length });
    assert.deepEqual(item.rebuild, { ...args, source: { ...args.source, path: csv } });
    assert.deepEqual(plain(read._meta['dev.agentinterop/evidencePaths']), [csv]);
    const rebuilt = await p.callTool('build_chart', item.rebuild);
    assert.equal(ok(rebuilt).reportSnippet, snippet);
});

test('H5 rebuild accepts 600 JSON characters and omits larger recipes and rejects malformed or newer comments', async () => {
    const short = { type: 'bar', source: { path: csv, labels: 'label' }, series: [{ column: 'v' }], title: '', caption: '', x_title: '', y_title: '' };
    const padding = 600 - JSON.stringify(short).length;
    const sized = { ...short, title: 'T'.repeat(200), caption: 'C'.repeat(200), x_title: 'X'.repeat(padding - 400) };
    assert.equal(JSON.stringify(sized).length, 600);
    assert.match(rebuildComment(sized), /^# chart-hands build v1: /);
    assert.equal(rebuildComment({ ...sized, y_title: 'Y' }), '');
    const files = { [csv]: 'label,v\nA,1\nB,2' };
    const large = await provider(files).callTool('build_chart', { ...sized, y_title: 'Y' });
    assert.equal(ok(large).valid, true);
    assert.doesNotMatch(chartBlock(large), /# chart-hands build/);
    const body = '{"data":[{"x":["A"],"y":[1]}]}';
    const charts = [
        fence('# chart-hands build v1: {broken}\n' + body),
        fence('# chart-hands build v3: {}\n' + body),
        fence('# chart-hands build v1: {"type":"bar","source":{"path":"../bad.csv"},"series":[{}]}\n' + body),
        fence(body) + '\n\n자료: 설명\n\nMore text',
        chartBlock(large) + '\n\n\n- Separate list',
        fence('# chart-hands build v1\n' + body)
    ].join('\n\n');
    const result = ok(await provider({ [note]: charts }).callTool('read_charts', { path: note }));
    assert.deepEqual(result.items.map(item => item.rebuild), Array(6).fill(null));
    assert.match(result.items[0].rebuildReason, /JSON/);
    assert.match(result.items[1].rebuildReason, /version/);
    assert.match(result.items[2].rebuildReason, /arguments/);
    assert.equal(result.items[3].snippet.endLine, result.items[3].endLine + 2);
    assert.equal(result.items[4].rebuildReason, undefined);
    assert.equal(result.items[4].snippet.endLine, result.items[4].endLine);
    assert.match(result.items[5].rebuildReason, /JSON/);
});

test('a target set on a chart in a note reads every trace the way the chart draws it', async () => {
    const below = result => ok(result).factLines.find(line => /^Below /.test(line));
    const edited = async (args, value, target = { value }) => {
        const files = { [csv]: 'Month,Item,Value\n2026-01,A,4\n2026-01,B,9\n2026-02,A,8\n2026-02,B,3\n2026-03,A,9\n2026-03,B,2' };
        const built = await provider(files).callTool('build_chart', args);
        const again = await provider({ ...files, [note]: chartBlock(built) }).callTool('build_chart', { from_chart: { path: note, chart: 1 }, target });
        return [below(await provider(files).callTool('build_chart', { ...args, target })), below(again)];
    };
    const pivot = { path: csv, analysis: { type: 'pivot', columns: ['Month', 'Item', 'Value'], function: 'sum' } };
    // The bars of a horizontal chart are stored from the bottom up.
    const [drawn, read] = await edited({ type: 'barh', source: pivot, series: [{ column: 'value' }] }, 5);
    assert.match(drawn, /A 1 \(2026-01 4\), B 2 \(2026-02 3, 2026-03 2\)/);
    assert.equal(read, drawn);
    // One entry in series stands for every trace of a pivot: shares keep their unit in all of them.
    const count = { path: csv, analysis: { type: 'pivot', columns: ['Month', 'Item'], function: 'count' } };
    const [shares, again] = await edited({ type: 'line', source: count, series: [{ column: 'share' }] }, 55);
    assert.match(shares, /A all 3, B all 3/);
    assert.equal(again, shares);
    // The line of a stack is read against the total, whichever series the target names.
    assert.deepEqual(await edited({ type: 'bar', stacked: true, source: pivot, series: [{ column: 'value' }] }, 5, { value: 5, series: 0 }), [undefined, undefined]);
    // The unit of a hand-written horizontal chart is in the title of its x axis.
    const hand = fence({ data: [{ type: 'bar', orientation: 'h', y: ['Jan', 'Feb'], x: [4, 6] }], layout: { xaxis: { title: { text: 'Rate (%)' } } } });
    assert.match(below(await provider({ [note]: hand }).callTool('build_chart', { from_chart: { path: note, chart: 1 }, target: { value: 5 } })), /Below target 5%: 1 \(Jan 4%\)/);
});

test('H5 from_chart preserves Plotly data and custom layout while applying print, target and caption', async () => {
    const original = {
        data: [
            { type: 'bar', orientation: 'h', y: ['A', 'B'], x: [3, 1], customdata: [{ id: 1 }, { id: 2 }], marker: { color: ['#ff0000', 'blue'], opacity: 0.5 } },
            { type: 'bar', orientation: 'h', y: ['A', 'B'], x: [4, 8], marker: { color: [100, 200], colorscale: 'Viridis' } }
        ],
        layout: { title: { text: 'Old', subtitle: { text: 'Keep' } }, barmode: 'stack', xaxis: { range: [0, 10] },
            annotations: [{ x: 4, y: 'A', text: 'Keep this note' }], shapes: [{ type: 'rect', x0: 0, x1: 1 }] },
        config: { displayModeBar: false }, fit: 'fill'
    };
    const files = { [note]: '# Report\n' + fence(original) + '\n\n- Old facts' };
    const checks = [];
    const p = provider(files, { validator: (data, layout) => checks.push({ data, layout }) && [] });
    const args = { type: 'pie', from_chart: { path: note, chart: 1 }, style: 'print', title: 'New', caption: 'A caption', target: { value: 5 }, stacked: true };
    const result = await p.callTool('build_chart', args);
    const built = ok(result);
    assert.equal(built.valid, true);
    assert.deepEqual(built.ignoredArgs, ['type', 'stacked']);
    assert.deepEqual(built.replaces, { startLine: 2, endLine: 4 });
    assert.equal(built.facts[0].series[0].max.value, 3);
    assert.equal(checks.length, 1);
    const edited = definition(result);
    const isGray = color => /^#([0-9a-f]{2})\1\1$/i.test(color);
    assert.ok(edited.layout.colorway.every(isGray));
    assert.ok(edited.data[0].marker.color.every(isGray));
    assert.ok(edited.data[1].marker.colorscale.every(([, color]) => isGray(color)));
    assert.deepEqual(edited.data[1].marker.color, [100, 200]);
    assert.deepEqual(edited.data.map(({ marker, ...data }) => data), original.data.map(({ marker, ...data }) => data));
    assert.equal(edited.data[0].marker.opacity, 0.5);
    assert.deepEqual(edited.config, original.config);
    assert.equal(edited.fit, original.fit);
    assert.equal(edited.layout.title.text, 'New');
    assert.deepEqual(edited.layout.title.subtitle, original.layout.title.subtitle);
    assert.deepEqual(edited.layout.xaxis.range, [0, 10]);
    assert.deepEqual(edited.layout.shapes[0], original.layout.shapes[0]);
    assert.deepEqual(edited.layout.annotations[0], original.layout.annotations[0]);
    assert.equal(edited.layout.shapes[1].xref, 'x');
    assert.equal(edited.layout.shapes[1].x0, 5);
    assert.equal(edited.layout.annotations.at(-1).text, 'A caption');
});

test('H5 from_chart rejects data overrides, secondary axes, excess traces and open fences', async () => {
    const files = {
        [csv]: 'month,value,other\n2026-01,1,3\n2026-02,2,4',
        [note]: [
            plot({ y: [1] }), fence({ data: [{ y: [1] }], layout: { xaxis2: {} } }),
            plot({ y: [1], yaxis: 'y2' }), plot(...Array(13).fill({ y: [1] })),
            '```plotly\n{"data":[{"y":[1]}]}'
        ].join('\n\n')
    };
    const p = provider(files);
    const edit = (chart, args = {}) => p.callTool('build_chart', { type: 'bar', from_chart: { path: note, chart }, ...args });
    for (const args of [{ source: { path: csv } }, { labels: [] }, { series: [{ values: [1] }] }]) invalid(await edit(1, args), /cannot be combined/);
    for (const index of [2, 3]) invalid(await edit(index), /secondary axes/);
    invalid(await edit(4), /more than 12/);
    invalid(await edit(5), /Close the chart fence/);
    invalid(await edit(6), /existing chart/);
    invalid(await edit(1, { style: 'plain' }), /report, print or slides/);
    invalid(await edit(1, { target: { value: 4, series: 1 } }), /Invalid target/);
    invalid(await edit(1, { caption: 'line\nline' }), /one line/);
    invalid(await p.callTool('build_chart', { type: 'bar' }), /Without source each series requires a numeric values array/);
    invalid(await p.callTool('build_chart', { type: 'bar', source: { path: csv } }), /This build_chart call was not processed: series is missing\./);
    const missingSource = await p.callTool('build_chart', { type: 'bar', source: { path: 'data/missing.csv' } });
    assert.equal(missingSource.structuredContent.code, 'NOT_FOUND', text(missingSource));
    const twelve = provider({ [note]: plot(...Array(12).fill({ y: [1] })) });
    assert.equal(ok(await twelve.callTool('build_chart', { type: 'bar', from_chart: { path: note, chart: 1 }, title: 'Allowed' })).valid, true);
});

test('H5 non-Cartesian charts allow title and caption edits and retain numeric facts', async () => {
    const pie = { type: 'pie', labels: ['A', 'B'], values: [2, 3] };
    const heatmap = { type: 'heatmap', x: ['A', 'B'], y: ['Y'], z: [[10, 20]] };
    const p = provider({ [note]: [plot(pie), plot(heatmap), fence('data: [')].join('\n') });
    const edit = (chart, args) => p.callTool('build_chart', { type: 'line', from_chart: { path: note, chart }, ...args });
    for (const [i, trace] of [pie, heatmap].entries()) {
        const chart = i + 1;
        invalid(await edit(chart, { style: 'report' }), /title and caption edits only/);
        invalid(await edit(chart, { target: { value: 3 } }), /title and caption edits only/);
        const result = await edit(chart, { title: 'Title', caption: 'Caption' });
        assert.ok(ok(result).facts.length);
        assert.deepEqual(definition(result).data[0], trace);
    }
    invalid(await edit(3, { title: 'Title' }), /Run check_chart/);
});

test('H6 hints use body lines for syntax failures, respect block scalars and stop at eight', async () => {
    const yaml = [
        'layout:', '  title:', '    text: |', '      color: #abcdef',
        '  annotations:', '    - text: >-', '        color: #abcdef',
        '      showarrow: false', '  paper_bgcolor: #abcdef',
        'style: print', '\tother: [',
        'data: ['
    ].join('\r\n');
    const p = provider({ [note]: 'preamble\n' + fence(yaml) });
    const checked = ok(await p.callTool('check_chart', { source: fence(yaml) }));
    assert.deepEqual(checked.hints.map(({ line, code }) => [line, code]), [[9, 'UNQUOTED_HEX'], [10, 'UNKNOWN_TOP_LEVEL_KEY'], [11, 'TAB_INDENT']]);
    const read = ok(await p.callTool('read_charts', { path: note, chart: 1 }));
    assert.deepEqual(read.items[0].hints, checked.hints);
    const capped = ok(await p.callTool('check_chart', { source: Array.from({ length: 10 }, (_, i) => 'unknown' + i + ': null').join('\n') + '\ndata: [' }));
    assert.equal(capped.hints.length, 8);
    const structure = ok(await p.callTool('check_chart', { source: 'data: []\nstyle: print' }));
    assert.equal(structure.valid, false);
    assert.equal(structure.hints, undefined);
    const scalar = ok(await p.callTool('check_chart', { source: 'data: [{y: [1]}]\nlayout:\n  title:\n    text: |\n      color: #abcdef' }));
    assert.equal(scalar.valid, true);
    assert.equal(scalar.hints, undefined);
    const brokenJson = ok(await p.callTool('check_chart', { source: '{\n"style":"report",\n"layout": {"title":{"text":"color: #abcdef\n"data":[' }));
    assert.deepEqual(brokenJson.hints.map(({ line, code }) => [line, code]), [[2, 'UNKNOWN_TOP_LEVEL_KEY']]);
});

test('H7 check and read treat empty fit as defaults and still reject unknown keys', async () => {
    const p = provider({ [note]: fence('data: [{y: [1]}]\nfit: {}') });
    for (const fit of ['{}', '""']) {
        const result = ok(await p.callTool('check_chart', { source: 'data: [{y: [1]}]\nfit: ' + fit }));
        assert.equal(result.valid, true);
        assert.ok(result.advice.includes('Remove the empty fit value.'));
    }
    for (const fit of ['[]', '{mode: fill}', '" "']) {
        const result = ok(await p.callTool('check_chart', { source: 'data: [{y: [1]}]\nfit: ' + fit }));
        assert.equal(result.valid, false);
    }
    const nullFit = ok(await p.callTool('check_chart', { source: 'data: [{y: [1]}]\nfit: null' }));
    assert.equal(nullFit.valid, true);
    assert.ok(!nullFit.advice.includes('Remove the empty fit value.'));
    const unknown = ok(await p.callTool('check_chart', { source: 'data: [{y: [1]}]\nfit: ""\nframes: []' }));
    assert.equal(unknown.valid, false);
    const read = ok(await p.callTool('read_charts', { path: note }));
    assert.ok(read.items[0].advice.includes('Remove the empty fit value.'));
});

test('H11 Dataview guide prefixes live status in both languages and leaves other topics unchanged', async () => {
    for (const [locale, enabled, setting, expected, prefix] of [
        ['en', true, false, false, 'Current status: Dataview on · JavaScript queries off — dataviewjs blocks appear as code.'],
        ['en', true, true, true, 'Current status: Dataview on · JavaScript queries on'],
        ['en', false, 'true', null, 'Current status: Dataview off · JavaScript queries unknown — dataviewjs blocks appear as code.'],
        ['ko', true, false, false, '지금 상태: Dataview 켜짐 · JavaScript 쿼리 꺼짐 — dataviewjs 블록은 코드로만 보입니다.'],
        ['ko', false, undefined, null, '지금 상태: Dataview 꺼짐 · JavaScript 쿼리 확인할 수 없음 — dataviewjs 블록은 코드로만 보입니다.']
    ]) {
        const plugins = { enabledPlugins: new Set(enabled ? ['dataview'] : []), plugins: { dataview: { settings: { enableDataviewJs: setting } } } };
        const p = provider({}, { locale, plugins });
        const result = await p.callTool('get_chart_guide', { topic: 'dataviewjs' });
        assert.deepEqual(ok(result).dataview, { enabled, javascript: expected });
        assert.equal(text(result).split('\n')[0], prefix);
        const basics = await p.callTool('get_chart_guide', { topic: 'basics' });
        assert.equal(ok(basics).dataview, undefined);
        assert.doesNotMatch(text(basics), /Current status|지금 상태/);
    }
    const plugins = { plugins: { dataview: { get settings() { throw new Error('Reloading'); } } } };
    const result = await provider({}, { locale: 'en', plugins }).callTool('get_chart_guide', { topic: 'dataviewjs' });
    assert.deepEqual(ok(result).dataview, { enabled: true, javascript: null });
});

test('WP-8 from_chart accepts hand-edited same-type kind in rebuild comment and strips kind when rewriting', async () => {
    const rebuild = '# chart-hands build v1: {"type":"line","source":{"path":"data/raw.csv","labels":"month"},"series":[{"column":"v","kind":"line"}]}';
    const body = JSON.stringify({ data: [{ type: 'scatter', mode: 'lines+markers', x: ['2026-01', '2026-02'], y: [1, 2] }] });
    const p = provider({
        [note]: fence(`${rebuild}\n${body}`),
        [csv]: 'month,v\n2026-01,1\n2026-02,2'
    });
    const edited = await p.callTool('build_chart', { type: 'line', from_chart: { path: note, chart: 1 }, title: 'Updated' });
    const content = ok(edited);
    assert.equal(content.valid, true);
    const block = chartBlock(edited);
    assert.match(block, /# chart-hands build v1: /);
    assert.doesNotMatch(block, /"kind"/);
    const read = ok(await provider({ [note]: block }).callTool('read_charts', { path: note }));
    assert.deepEqual(read.items[0].rebuild, {
        type: 'line', source: { path: csv, labels: 'month' }, series: [{ column: 'v' }], title: 'Updated'
    });
});

test('a target added to a saved chart takes its unit from the axis title, not a year or a state', async () => {
    const target = async (text, series, value) => {
        const files = { [csv]: text, [note]: '' };
        const p = provider(files, { locale: 'ko' });
        const built = await p.callTool('build_chart', { type: 'bar', title: '제목', style: 'report', source: { path: csv, labels: '월' }, series: [series] });
        ok(built);
        files[note] = chartBlock(built);
        const edited = await p.callTool('build_chart', { from_chart: { path: note, chart: 1 }, target: { value } });
        ok(edited);
        return checkedDefinition(edited).layout.annotations.map(part => part.text).filter(part => part.startsWith('목표'));
    };
    assert.deepEqual(await target('월,매출\n1월,50\n2월,60', { column: '매출', name: '매출(2025)' }, 100), ['목표 100']);
    assert.deepEqual(await target('월,매출\n1월,50\n2월,60', { column: '매출', name: '매출(잠정)' }, 100), ['목표 100']);
    assert.deepEqual(await target('월,중량[kg]\n1월,5kg\n2월,7kg', { column: '중량[kg]' }, 6), ['목표 6kg']);
});
