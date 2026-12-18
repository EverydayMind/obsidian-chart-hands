'use strict';
const assert = require('node:assert/strict');
const test = require('node:test');
const { loadHarness } = require('./helpers/locale-harness');
const buildPlugin = require('./helpers/build-plugin');

const bundle = buildPlugin();
const manifest = { id: 'chart-hands', name: 'Chart Hands', version: 'test' };
const plain = value => JSON.parse(JSON.stringify(value));
const message = result => result.content[0].text;
const provider = (files, locale = 'ko') => loadHarness(bundle, locale).exports.createAgentProvider({
    manifest,
    app: { vault: {
        getAbstractFileByPath: path => Object.hasOwn(files, path) ? { path, extension: path.split('.').at(-1) } : null,
        cachedRead: async file => files[file.path]
    } }
}, locale);
const run = async (p, name, args) => plain(await p.callTool(name, args));
const analyze = (p, analysis, path = 'data.csv') => run(p, 'eda_analyze', { path, analysis });
const build = (p, args) => run(p, 'build_chart', args);
const value = result => {
    assert.ok(!result.isError, message(result));
    return result.structuredContent;
};
const definition = result => JSON.parse(value(result).reportSnippet.split('\n').slice(1).filter(line => !line.startsWith('#')).join('\n').split('\n```')[0]);

const week = n => `2026-W${n}`;
const inventoryColumns = ['주시작일', '주차', '품목', '수입단가_전주비_%', '수입량_전주비_%', '재고일수', '경보단계'];
const stateColumns = ['품목', '주차', '경보단계'];
const items = ['갈륨', 'EUV 포토레지스트', 'A', 'B', 'C', 'D', 'E', 'F'];
const inventory = [inventoryColumns.join(','), ...items.flatMap((item, i) =>
    Array.from({ length: 19 }, (_, j) => {
        const date = new Date(Date.UTC(2026, 5, 29 + j * 7)).toISOString().slice(0, 10);
        const state = i === 1 ? '관심' : i === 7 ? '정상' : j < 7 ? '관심' : j < 15 || i > 2 ? '주의' : '경계';
        return [date, week(27 + j), item, `${j}%`, `${i}%`, 20 + j + i, state].join(',');
    }))].join('\n');
const ratings = Array.from({ length: 12 }, (_, i) => `Q1_${i + 1}번`);
const survey = [['응답자구분', '기업규모', ...ratings, 'Q4_대응준비도', 'Q5_정부지원1순위'].join(','),
    ...Array.from({ length: 8 }, (_, i) => [`응답${i % 2}`, `규모${i % 2}`, ...ratings.map((_, j) => (j + i) % 5 + 1), i + 1, `지원${i}`].join(','))].join('\n');
const recent = [{ column: '주시작일', op: 'gte', value: '2026-07-01' }];

test('B1a uses the keys and filtered column facts, and rejects conflicting or ambiguous requests', async () => {
    const p = provider({ 'data.csv': inventory, 'survey.csv': survey, 'mixed.csv': 'group,phase,value\nA,one,text\nA,two,3' });
    for (const [path, spec, type] of [
        ['survey.csv', { by: '응답자구분', columns: ratings, function: 'mean' }, 'summary'],
        ['data.csv', { by: '품목', columns: ['재고일수'], filter: recent, function: 'mean' }, 'summary'],
        ['data.csv', { columns: ['경보단계'], filter: recent, function: 'count' }, 'aggregate'],
        ['mixed.csv', { type: null, columns: ['value'], filter: [{ column: 'phase', op: 'eq', value: 'one' }], function: 'count' }, 'aggregate']
    ]) {
        const result = await analyze(p, spec, path);
        const data = value(result);
        assert.equal(data.type, type);
        assert.deepEqual(data.filled, { 'analysis.type': type });
        assert.equal(data.chartArgs.source.analysis.type, type);
        assert.equal(message(result).split('\n')[0], `analysis.type을 ${type}로 채웠습니다(이 키와 열을 받는 형식이 하나뿐입니다).`);
    }
    const conflicting = await analyze(p, { columns: ['재고일수'], filter: recent, function: 'mean', method: 'pearson', sort: 'original' });
    assert.equal(conflicting.structuredContent.code, 'INVALID_ARGUMENT');
    assert.match(message(conflicting), /형식: 없음/);
    assert.ok(message(conflicting).includes(JSON.stringify({ type: 'summary', columns: ['재고일수'], filter: recent, function: 'mean' })));
    assert.doesNotMatch(message(conflicting), /"method"|"sort"/);
    const empty = await analyze(p, { by: '품목', columns: ['재고일수'], function: 'mean', filter: [{ column: '품목', op: 'eq', value: 'absent' }] });
    assert.equal(empty.structuredContent.code, 'INVALID_ARGUMENT');
    assert.match(message(empty), /형식: 없음/);
    const ambiguous = await analyze(p, { columns: stateColumns });
    assert.equal(ambiguous.structuredContent.code, 'INVALID_ARGUMENT');
    assert.match(message(ambiguous), /형식: rows, states/);
    // Recorded shape: a count of answers by group with an unaccepted sort. The examples show pivot [answer, group] before rows.
    const byCount = await analyze(p, { columns: ['경보단계'], by: '주차', function: 'count', sort: 'original' });
    assert.equal(byCount.structuredContent.code, 'INVALID_ARGUMENT');
    const shown = message(byCount).split('예: ')[1].split(' / ');
    assert.deepEqual(shown, [
        JSON.stringify({ type: 'aggregate', columns: ['경보단계'], function: 'count' }),
        JSON.stringify({ type: 'pivot', columns: ['경보단계', '주차'], function: 'count' }),
        JSON.stringify({ type: 'rows', columns: ['경보단계'] })
    ]);
    const byText = await analyze(p, { columns: ['경보단계'], by: '품목', sort: 'desc' });
    assert.ok(message(byText).includes(JSON.stringify({ type: 'pivot', columns: ['경보단계', '품목'], function: 'count' })));
});

test('B1b fills the same type as chartArgs before series and rebuild, including null calls', async () => {
    const p = provider({ 'data.csv': inventory, 'survey.csv': survey });
    const study = { type: 'summary', by: '기업규모', columns: ['Q4_대응준비도'], function: 'mean' };
    const stock = { type: 'summary', by: '품목', columns: ['재고일수'], filter: recent, function: 'mean' };
    const shares = { type: 'pivot', columns: ['Q5_정부지원1순위', '기업규모'], function: 'count' };
    const from = (path, analysis, extras) => ({ source: { path, analysis }, style: 'report', ...extras });
    for (const [type, args] of [
        ['bar', from('survey.csv', study, { series: [{ column: 'value' }], title: '대응준비도', unit: '점', y_title: '점수' })],
        ['barh', from('data.csv', stock, { title: '품목별 재고일수', unit: '일', y_title: '품목' })],
        ['barh', from('survey.csv', shares, { series: [{ column: 'share' }], title: '지원 응답', unit: '%', x_title: '비율', y_title: '응답' })],
        ['barh', from('data.csv', stock, { type: null, title: '평균 재고일수' })],
        ['bar', from('survey.csv', { ...study, type: null }, { type: null })]
    ]) {
        const inferred = await build(p, args);
        const analysis = args.source.analysis;
        const explicit = await build(p, { ...args, type, source: { ...args.source, analysis: { ...analysis, type: analysis.type ?? 'summary' } } });
        assert.equal(value(inferred).reportSnippet, value(explicit).reportSnippet);
        assert.equal(value(inferred).source.type, undefined);
        assert.ok(value(inferred).normalizedArgs.includes(`type → ${type}`));
        assert.equal(value(inferred).filled.type, type);
        if (analysis.type === null) assert.match(message(inferred), /^analysis.type을 summary로, type을 bar로, series를 \[{"column":"value"}\]로 채웠습니다\./);
        if (type === 'barh' && !args.series) assert.match(message(inferred), /^type을 barh로, series를 \[{"column":"value"}\]로 채웠습니다\./);
        const chartArgs = value(await analyze(p, { ...analysis, type: analysis.type ?? 'summary' }, args.source.path)).chartArgs;
        const { type: chartType, ...omitted } = chartArgs;
        assert.equal(chartType, type);
        assert.equal(value(await build(p, omitted)).reportSnippet, value(await build(p, chartArgs)).reportSnippet);
    }
    const raw = { labels: ['A'], series: [{ values: [2] }] };
    const missing = await build(p, raw);
    assert.equal(missing.structuredContent.code, 'INVALID_ARGUMENT');
    assert.ok(message(missing).includes(JSON.stringify({ type: 'bar', ...raw })));
    const noChart = await build(p, from('data.csv', { type: 'aggregate', columns: ['품목'], filter: [{ column: '품목', op: 'eq', value: 'absent' }] }, { series: [{ column: 'value' }] }));
    assert.equal(noChart.structuredContent.code, 'INVALID_ARGUMENT');
    assert.match(message(noChart), /^type이 없습니다/);
    const files = { 'note.md': value(await build(p, { type: 'bar', ...raw })).reportSnippet };
    const edit = await build(provider(files), { from_chart: { path: 'note.md', chart: 1 }, type: null, style: 'report' });
    assert.ok(!edit.isError, message(edit));
    assert.doesNotMatch(message(edit), /채웠습니다/);
});

test('B2 shortens only chart labels and accepts original highlight names, including heatmaps', async () => {
    const p = provider({ 'data.csv': 'group,Q1_전문인력부족,Q1_예산부족\nA,8,3\nB,4,9' });
    const columns = ['Q1_전문인력부족', 'Q1_예산부족'];
    const labels = ['전문인력부족', '예산부족'];
    for (const by of [undefined, 'group']) {
        const analysis = { type: 'summary', columns, ...(by ? { by } : {}) };
        const result = value(await analyze(p, analysis));
        assert.deepEqual(result.columns, columns);
        assert.deepEqual(result.chart.labels, labels);
        assert.equal(result.labelPrefix, 'Q1_');
        assert.match((by ? result.groups[0] : result).ranking[0], /Q1_/);
        const chartArgs = result.chartArgs;
        const full = await build(p, { ...chartArgs, highlight: { labels: [columns[0]] } });
        const short = await build(p, { ...chartArgs, highlight: { labels: [labels[0]] } });
        assert.deepEqual(definition(full), definition(short));
        assert.deepEqual(JSON.parse(value(full).staticBlock.split('\n')[1]).labels, labels);
        assert.match(value(full).reportSnippet, /summary Q1_전문인력부족 Q1_예산부족/);
    }
    const grouped = { type: 'summary', columns, by: 'group' };
    const heatmap = await build(p, { type: 'heatmap', source: { path: 'data.csv', analysis: grouped } });
    assert.deepEqual(definition(heatmap).data[0].x, labels);
    const { chart } = value(await analyze(p, { ...grouped, columns: columns.slice(0, 1) }));
    assert.deepEqual(chart.labels, ['A', 'B']);
    const { commonLabelPrefix } = await import('../src/label-prefix.js');
    assert.equal(commonLabelPrefix(['Q1_ab', 'Q1_ac']), 'Q1_');
    assert.equal(commonLabelPrefix(['매출 2025', '매출 2026']), '매출 ');
    for (const names of [['Q1ab', 'Q1ac'], ['Q1_ a', 'Q1_a'], ['Q1_a'], ['Q1_', 'Q1_b'], ['1.5배', '1.8배'], ['2024_매출', '2024_이익']]) {
        assert.equal(commonLabelPrefix(names), '', names.join(', '));
    }
});

test('B2 read_charts.compare pairs shortened categories with original row names', async () => {
    for (const [a, b] of [['Q1_a', 'Q1_b'], ['Q1_Q1_a', 'Q1_a']]) {
        const files = { 'data.csv': `group,${a},${b}\nA,2,3`, 'rows.csv': `name,value\n${a},2\n${b},3` };
        const p = provider(files);
        const args = value(await analyze(p, { type: 'summary', columns: [a, b] })).chartArgs;
        files['chart.md'] = value(await build(p, args)).reportSnippet;
        const result = value(await run(p, 'read_charts', { path: 'chart.md', chart: 1, compare: { path: 'rows.csv', labels: 'name', columns: ['value'] } }));
        const [compared] = result.compare.traces;
        assert.equal(compared.compared, 2);
        assert.equal(compared.mismatchCount, 0);
        assert.equal(compared.dataOnly.count + compared.chartOnly.count, 0);
    }
});

test('B3 reports the full C3 timeline and global counts across filtered group pages', async () => {
    const p = provider({ 'data.csv': inventory });
    const spec = { type: 'states', columns: stateColumns };
    const result = await analyze(p, spec);
    const data = value(result);
    assert.equal(data.totalRows, 152);
    assert.equal(data.groupCount, 8);
    assert.deepEqual(data.periods, { first: week(27), last: week(45), count: 19 });
    assert.deepEqual(data.stateOrder, ['관심', '정상', '주의', '경계']);
    assert.deepEqual(data.lastStateCounts, { 관심: 1, 정상: 1, 주의: 4, 경계: 2 });
    assert.deepEqual([data.changedGroups, data.unchangedGroups], [6, 2]);
    assert.equal(data.chartArgs, undefined);
    assert.deepEqual(data.groups[0].runs, [
        { state: '관심', from: week(27), to: week(33), periods: 7 },
        { state: '주의', from: week(34), to: week(41), periods: 8 },
        { state: '경계', from: week(42), to: week(45), periods: 4 }
    ]);
    assert.deepEqual(data.groups[0].first, { period: week(27), state: '관심' });
    assert.deepEqual(data.groups[0].last, { period: week(45), state: '경계' });
    assert.equal(data.groups[1].changeCount, 0);
    assert.match(message(result), /EUV 포토레지스트: 관심 그대로/);
    assert.match(message(result), /"columns":\["주차","품목","<값 열>"\]/);
    const first = value(await analyze(p, { ...spec, limit: 3 }));
    const second = value(await analyze(p, { ...spec, limit: 3, offset: first.nextOffset }));
    assert.equal(first.nextOffset, 3);
    assert.equal(second.nextOffset, 6);
    assert.deepEqual(second.groups.map(g => g.group), items.slice(3, 6));
    assert.deepEqual(second.lastStateCounts, data.lastStateCounts);
    const filtered = value(await analyze(p, { ...spec, filter: recent }));
    assert.equal(filtered.filteredRows, 144);
    assert.equal(filtered.periods.first, week(28));
});

test('B3 records gaps, blanks, conflicts and early endings without inventing changes', async () => {
    const rows = 'g,p,s,n\nA,2026-W33,watch,3\nA,2026-W27,ok,1\nA,2026-W27,ok,1\nA,2026-W28,,2\nA,2026-W30,ok,2\nA,2026-W31,ok,2\nA,2026-W31,watch,2\nB,2026-W29,ok,1\nB,2026-W32,ok,1\nB,2026-W34,ok,1\n,2026-W35,ok,1\nC,,ok,1';
    const p = provider({ 'data.csv': rows, 'text.csv': 'g,p,s\nB,phase 10,ready\nB,phase 2,waiting' });
    const spec = { type: 'states', columns: ['g', 'p', 's'] };
    const result = await analyze(p, spec);
    const data = value(result);
    const [a, b] = data.groups;
    assert.equal(data.excludedRows, 2);
    assert.equal(a.runs[0].periods, 2);
    assert.deepEqual(a.blankPeriods, [week(28)]);
    assert.deepEqual(a.conflicts, [{ period: week(31), states: ['ok', 'watch'] }]);
    assert.deepEqual(a.missingPeriods, [28, 29, 31, 32].map(week));
    assert.deepEqual(a.changes, [{ from: 'ok', to: 'watch', lastSeen: week(30), firstSeen: week(33), gap: [week(31), week(32)] }]);
    assert.equal(b.endsBeforeData, true);
    assert.match(message(result), /2026-W31~2026-W32 관측 없음/);
    assert.match(message(result), /같은 기간 상충: 2026-W31 ok·watch/);
    assert.match(message(result), /마지막 관측 2026-W33, 자료 마지막 기간 2026-W35에는 관측 없음/);
    const text = await analyze(p, spec, 'text.csv');
    assert.equal(value(text).periodOrder, 'text');
    assert.equal(value(text).groups[0].first.period, 'phase 2');
    assert.match(message(text), /자연 순서/);
    assert.doesNotMatch(message(text), /숫자 열:/);
});

test('B3 pages complete histories within the result budget and rejects unsuitable state columns', async () => {
    const long = ['g,p,s', ...Array.from({ length: 20 }, (_, i) => Array.from({ length: 35 }, (_, j) => `g${i},${week(1 + j)},s${j % 2}`).join('\n'))].join('\n');
    const many = ['g,p,s', ...Array.from({ length: 21 }, (_, i) => `A,${week(1 + i)},state${i}`)].join('\n');
    const p = provider({ 'data.csv': long, 'many.csv': many, 'num.csv': 'g,p,s\nA,2026-W03,5\nA,2026-W02,3' });
    const spec = { type: 'states', columns: ['g', 'p', 's'] };
    const page = await analyze(p, spec);
    const data = value(page);
    assert.equal(data.nextOffset, data.groups.length);
    assert.ok(data.nextOffset > 0 && data.nextOffset < 20);
    assert.ok(message(page).length + JSON.stringify(data).length + 1 <= 15000);
    assert.ok(data.groups.every(group => group.runs.length === 35 && group.changes.length === 34));
    assert.match(message(page), new RegExp(`나머지는 offset ${data.nextOffset}`));
    assert.equal(value(await analyze(p, { ...spec, offset: data.nextOffset })).groups[0].group, `g${data.nextOffset}`);
    for (const [path, example, extra] of [
        ['many.csv', '{"type":"pivot","columns":["s","g"],"function":"count"}', /21개/],
        ['num.csv', '{"type":"pivot","columns":["p","g","s"],"function":"mean"}', /범주 값/]
    ]) {
        const result = await analyze(p, spec, path);
        assert.equal(result.structuredContent.code, 'INVALID_ARGUMENT');
        assert.ok(message(result).includes(example));
        assert.match(message(result), extra);
    }
});

test('B4 short pivots show the submitted column in a typed example and list CSV column roles', async () => {
    const p = provider({ 'data.csv': inventory });
    for (const [name, columns, fn] of [
        ['재고일수', ['<x 열>', '<계열 열>', '재고일수'], 'mean'],
        ['경보단계', ['<x 열>', '경보단계'], 'count']
    ]) {
        const result = await analyze(p, { type: 'pivot', columns: [name] });
        assert.equal(result.structuredContent.code, 'INVALID_ARGUMENT');
        assert.ok(message(result).includes(JSON.stringify({ type: 'pivot', columns, function: fn })));
        assert.match(message(result), /기간 열: 주시작일, 주차\. 범주 열: 품목, 경보단계\./);
    }
});

test('line pivots suggest swapping columns only when the swapped pivot fits', async () => {
    const csv = itemCount => ['item,period,value', ...Array.from({ length: itemCount }, (_, i) =>
        Array.from({ length: 14 }, (_, j) => `item${i + 1},${week(j + 1)},${i + j + 1}`).join('\n'))].join('\n');
    const files = { 'data.csv': csv(3), 'wide.csv': csv(14) };
    const line = (path, columns) => ({ type: 'line', source: { path, analysis: { type: 'pivot', columns } } });
    const columns = ['item', 'period', 'value'];
    const swapped = ['period', 'item', 'value'];
    for (const [locale, swapMessage, sizeMessage] of [
        ['ko', '피벗 계열(두 번째 열 period)이 14개라 12개 한도를 넘습니다. 첫 두 열을 바꾸면 계열이 3개입니다: source.analysis.columns ["period","item","value"]. 아니면 source.analysis.filter로 행을 줄이세요.',
            '피벗이 차트 또는 결과 크기 한도를 넘습니다. source.analysis.filter로 행을 줄이세요.'],
        ['en', 'The pivot has 14 series (second column period), over the limit of 12. Swapping the first two columns gives 3 series: source.analysis.columns ["period","item","value"]. Or use source.analysis.filter to select fewer rows.',
            'Pivot exceeds the chart or result size limit. Use source.analysis.filter to select fewer rows.']
    ]) {
        const p = provider(files, locale);
        const rejected = await build(p, line('data.csv', columns));
        assert.equal(rejected.structuredContent.code, 'INVALID_ARGUMENT');
        assert.equal(message(rejected), swapMessage);

        const chart = definition(await build(p, line('data.csv', swapped)));
        assert.deepEqual(chart.data.map(series => series.name), ['item1', 'item2', 'item3']);
        assert.equal(chart.data[0].y.length, 14);

        const tooWide = await build(p, line('wide.csv', columns));
        assert.equal(tooWide.structuredContent.code, 'INVALID_ARGUMENT');
        assert.equal(message(tooWide), sizeMessage);
    }
});
