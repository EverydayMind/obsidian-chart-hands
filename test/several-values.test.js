import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { analyze, parseDataset, selectRows } from '../src/eda.js';
import { suggestChart } from '../src/suggest.js';
import { formatConditions } from '../src/source-line.js';
import { readRebuild } from '../src/note-charts.js';

const require = createRequire(import.meta.url);
const { chartBlock } = require('./helpers/chart-block');
const { loadHarness } = require('./helpers/locale-harness');
const code = require('./helpers/build-plugin')();
const plain = value => JSON.parse(JSON.stringify(value));
const provider = (csv, locale = 'ko') => loadHarness(code, locale).exports.createAgentProvider({
    manifest: { id: 'chart-hands', name: 'Chart Hands', version: 'test' },
    app: { vault: { getAbstractFileByPath: path => ({ path, extension: 'csv' }), cachedRead: async () => csv } }
}, locale, { now: () => new Date(2026, 11, 25) });
const chart = result => JSON.parse(chartBlock(plain(result)).split('\n').slice(1, -1).filter(line => !line.startsWith('#')).join('\n'));

const items = ['구리', '리튬', '니켈'];
const stock = ['연월,품목,재고일수', ...['2026-01', '2026-02', '2026-03'].flatMap((month, m) => items.map((item, i) => `${month},${item},${(i + 1) * 10 + m}`))].join('\n');
const eq = (...values) => values.map(value => ({ column: '품목', op: 'eq', value }));

test('several eq on one column select rows with any of those values, and other conditions still narrow them', () => {
    const ds = parseDataset(stock);
    const pick = filter => selectRows(ds, filter, 'ko').map(({ row }) => `${row[0]} ${row[1]}`);
    assert.equal(pick(eq('구리', '리튬')).length, 6);
    assert.deepEqual(pick([...eq('구리', '니켈'), { column: '연월', op: 'gte', value: '2026-03' }]), ['2026-03 구리', '2026-03 니켈']);
    assert.deepEqual(pick([...eq('구리'), { column: '연월', op: 'eq', value: '2026-02' }]), ['2026-02 구리']);
    assert.deepEqual(pick([...eq('구리', '리튬'), { column: '품목', op: 'ne', value: '구리' }, { column: '연월', op: 'eq', value: '2026-01' }]), ['2026-01 리튬']);
    assert.throws(() => selectRows(ds, Array(9).fill(eq('구리')[0]), 'ko'), /at most 8 conditions/);
    assert.equal(formatConditions([...eq('구리', '리튬'), { column: '연월', op: 'gte', value: '2026-02' }], 'ko'), '품목 구리·리튬, 연월 2026-02 이상');
    assert.equal(formatConditions(eq('구리'), 'en'), '품목 구리');
});

test('a pivot of two items of a long table is analyzed and charted from one filter', async () => {
    const analysis = { type: 'pivot', columns: ['연월', '품목', '재고일수'], function: 'mean', sort: 'original', filter: eq('구리', '니켈') };
    for (const locale of ['ko', 'en']) {
        const p = provider(stock, locale);
        const analyzed = await p.callTool('eda_analyze', { path: 'stock.csv', analysis });
        assert.notEqual(analyzed.isError, true, analyzed.content[0].text);
        assert.match(analyzed.content[0].text, locale === 'ko' ? /같은 열의 eq 여러 개는 그중 하나와 같은 행을 고릅니다: 품목 구리·니켈\./ : /Several eq on one column select rows with any of those values: 품목 구리, 니켈\./);
        assert.deepEqual(plain(analyzed.structuredContent.chart.series), [{ name: '구리', values: [10, 11, 12] }, { name: '니켈', values: [30, 31, 32] }]);
        assert.ok(analyzed.structuredContent.notes.some(note => note.includes('sort')));
        const { sort: _sort, ...rest } = analysis;
        const built = await p.callTool('build_chart', { type: 'line', source: { path: 'stock.csv', analysis: rest }, series: [{ column: 'value' }], style: 'report' });
        assert.notEqual(built.isError, true, built.content[0].text);
        assert.deepEqual(chart(built).data.map(trace => trace.name), ['구리', '니켈']);
    }
});

test('suggest_chart keeps the items of a long table apart when the request names them', () => {
    const ds = parseDataset(stock);
    const first = (request, args = {}) => suggestChart(ds, { path: 'stock.csv', request, ...args }, 'ko').candidates[0];
    const named = first('구리와 니켈 재고일수 추이를 한 그래프로');
    assert.equal(named.type, 'line');
    assert.deepEqual(named.build.source.analysis, { type: 'pivot', columns: ['연월', '품목', '재고일수'], function: 'mean', filter: eq('구리', '니켈') });
    assert.deepEqual(named.build.series, [{ column: 'value' }]);
    const each = first('품목별 재고일수 추이');
    assert.deepEqual(each.build.source.analysis, { type: 'pivot', columns: ['연월', '품목', '재고일수'], function: 'mean' });
    // Naming every item is no selection, but they are still kept apart.
    const all = first('구리와 리튬과 니켈 재고일수 추이').build.source.analysis;
    assert.deepEqual([all.type, all.filter], ['pivot', undefined]);
    assert.deepEqual(first('구리와 리튬의 품목별 재고일수 추이').build.source.analysis.filter, eq('구리', '리튬'));
    // Items to highlight are not a selection.
    const bars = first('구리와 리튬을 강조한 품목별 재고일수 막대');
    assert.equal((bars.build.source.filter ?? bars.build.source.analysis?.filter), undefined);
    // Values that do not all fit under the limit are left out together.
    const seven = Array.from({ length: 7 }, (_, i) => ({ column: '재고일수', op: 'ne', value: String(90 + i) }));
    const full = suggestChart(ds, { path: 'stock.csv', request: '구리와 니켈 재고일수 추이', filter: seven }, 'ko');
    assert.deepEqual(full.inferredFilter, { applied: [], dropped: eq('구리', '니켈').map(condition => ({ condition, reason: 'limit' })) });
    // One line over all items is still offered when nothing names them, and says what it averages.
    const whole = first('재고일수 추이');
    assert.equal(whole.build.source.analysis.type, 'aggregate');
    assert.ok(whole.cautions.some(text => text.includes('여러 품목(모두 3개)의 값을 평균한 선') && text.includes('"type":"pivot"')), whole.cautions.join('\n'));
    assert.deepEqual(first('구리 재고일수 추이').build.source.filter, eq('구리'));
});

test('suggest_chart says that a line adds up items when there are too many of them to draw apart', () => {
    const many = ['연월,지역,수출액', ...['2026-01', '2026-02', '2026-03'].flatMap(month => Array.from({ length: 13 }, (_, i) => `${month},R${i},${i + 1}원`))].join('\n');
    for (const locale of ['ko', 'en']) {
        const [candidate] = suggestChart(parseDataset(many), { path: 'many.csv', request: '지역별 수출액 추이' }, locale).candidates;
        assert.equal(candidate.build.source.analysis.type, 'aggregate');
        assert.ok(candidate.cautions.some(text => locale === 'ko' ? text.includes('여러 지역(모두 13개)의 값을 더한 선') : text.includes('adds up the rows of different 지역 values (13 in all)')), candidate.cautions.join('\n'));
    }
});

const stages = '주차,정상,관심,주의,심각\nW1,176,25,9,0\nW2,180,21,9,0';
const spec = { type: 'compare', columns: ['정상', '관심', '주의', '심각'], period: { column: '주차', base: 'W1', target: 'W2' } };

test('bars of both sides keep the listed columns in order; a ranking is made when it is asked for', async () => {
    const p = provider(stages);
    const build = async (series, extra = {}, type = 'bar') => {
        const result = await p.callTool('build_chart', { type, source: { path: 'stages.csv', analysis: { ...spec, ...extra } }, series: series.map(column => ({ column })) });
        assert.notEqual(result.isError, true, result.content[0].text);
        return chart(result).data[0].x;
    };
    assert.deepEqual(await build(['base', 'target']), ['정상', '관심', '주의', '심각']);
    assert.deepEqual(await build(['base', 'target'], { sort: 'original', rank_by: 'difference' }), ['정상', '관심', '주의', '심각']);
    assert.equal((await build(['base', 'target'], { rank_by: 'difference' })).at(-1), '관심');
    assert.equal((await build(['difference'])).at(-1), '관심');
    const { notes, rankedBy } = analyze(parseDataset(stages), { ...spec, sort: 'original', rank_by: 'rate' }, 'ko');
    assert.ok(notes.some(note => note.includes('rank_by는 쓰지 않았습니다')));
    assert.equal(rankedBy, 'difference');
});

test('a chart stored in a note keeps the order it was made with', () => {
    const recipe = (analysis, columns = ['base', 'target']) => `# chart-hands build v2: ${JSON.stringify({ type: 'bar', source: { path: 'stages.csv', analysis }, series: columns.map(column => ({ column })) })}\ndata: []`;
    const read = (...args) => readRebuild(recipe(...args), path => path, 'ko').rebuild.source.analysis;
    assert.equal(read(spec).sort, 'desc');
    assert.equal(read({ ...spec, sort: 'original' }).sort, 'original');
    assert.equal(read({ ...spec, rank_by: 'rate' }).sort, undefined);
    assert.equal(read(spec, ['difference']).sort, undefined);
});

test('a new chart in the listed order says so in its recipe', async () => {
    const result = await provider(stages).callTool('build_chart', { type: 'bar', source: { path: 'stages.csv', analysis: spec }, series: [{ column: 'base' }, { column: 'target' }] });
    assert.equal(readRebuild(chartBlock(plain(result)).split('\n').slice(1, -1).join('\n'), path => path, 'ko').rebuild.source.analysis.sort, 'original');
});

test('the last change of a series comes with its rate, except for values that are rates themselves', async () => {
    const lines = async (header, values, args = {}) => {
        const csv = `연월,${header}\n${values.map((value, i) => `2026-0${i + 1},${value}`).join('\n')}`;
        const result = await provider(csv).callTool('build_chart', { type: 'line', source: { path: 'a.csv', labels: '연월' }, series: [{ column: header }], ...args });
        assert.notEqual(result.isError, true, result.content[0].text);
        return result.structuredContent.factLines[0];
    };
    assert.match(await lines('수출_억달러', [150, 160.7, 172.4]), /^2026-02→2026-03 \+11\.7 \(\+7\.3%\)/);
    assert.match(await lines('재고일수', [50, 40, 30]), /−10 \(−25(\.0)?%\)/);
    for (const [header, values, args] of [
        ['집행률', [50, 60, 66]], ['전년동월비_%', [5, 6, 7]], ['비중', ['10%', '12%', '15%']], ['점수', [5, 6, 7], { y_title: '달성률(%)' }], ['증감', [5, -2, 7]], ['잔액', [5, 0, 7]], ['Growth rate (annual)', [5, 5, 6]]
    ]) assert.doesNotMatch(await lines(header, values, args), /\([+−]/, header);
});

test('the latest periods picked with desc and a limit are drawn in time order', async () => {
    const csv = '주차,정상,관심\n2026-W43,170,30\n2026-W45,180,21\n2026-W44,176,25';
    const build = async (source, type = 'bar') => {
        const result = await provider(csv).callTool('build_chart', { type, source: { path: 'a.csv', labels: '주차', ...source }, series: [{ column: '정상' }, { column: '관심' }] });
        assert.notEqual(result.isError, true, result.content[0].text);
        return { data: chart(result).data, text: result.content[0].text };
    };
    const latest = await build({ sort: { column: '주차', order: 'desc' }, limit: 2 });
    assert.deepEqual([latest.data[0].x, latest.data[0].y, latest.data[1].y], [['2026-W44', '2026-W45'], [176, 180], [25, 21]]);
    assert.match(latest.text, /가장 최근 2개를 골라 시간 순으로 그렸습니다/);
    // An order asked for all rows, by value, or for bars that run downwards is kept.
    assert.deepEqual((await build({ sort: { column: '주차', order: 'desc' } })).data[0].x, ['2026-W45', '2026-W44', '2026-W43']);
    assert.deepEqual((await build({ sort: { column: '정상', order: 'desc' }, limit: 2 })).data[0].x, ['2026-W45', '2026-W44']);
    assert.doesNotMatch((await build({ sort: { column: '주차', order: 'desc' }, limit: 2 }, 'barh')).text, /시간 순으로/);
    // A waterfall lines measure up with the rows as sorted, so their order is part of its meaning.
    const steps = plain(await provider('월,금액\n2026-01,5\n2026-02,10\n2026-03,50').callTool('build_chart', {
        type: 'waterfall', source: { path: 'a.csv', labels: '월', sort: { column: '월', order: 'desc' }, limit: 2 }, series: [{ column: '금액' }], measure: ['absolute', 'relative']
    }));
    assert.notEqual(steps.isError, true, steps.content[0].text);
    assert.deepEqual([chart(steps).data[0].x, chart(steps).data[0].y], [['2026-03', '2026-02'], [50, 10]]);
});

test('series named after items of a column become one series per item', async () => {
    const build = async (args, csv = stock) => plain(await provider(csv).callTool('build_chart', { type: 'line', source: { path: 'stock.csv', labels: '연월' }, ...args }));
    const named = (...names) => names.map(name => ({ column: '재고일수', name }));
    const read = await build({ series: named('니켈', '구리') });
    assert.notEqual(read.isError, true, read.content[0].text);
    assert.deepEqual(chart(read).data.map(({ name, x, y }) => [name, x, y]), [['구리', ['2026-01', '2026-02', '2026-03'], [10, 11, 12]], ['니켈', ['2026-01', '2026-02', '2026-03'], [30, 31, 32]]]);
    assert.match(read.content[0].text, /계열 이름\(니켈, 구리\)이 품목 열의 항목이라/);
    // The recipe holds the pivot, so a rebuild does not have to guess again.
    const { rebuild } = readRebuild(chartBlock(read).split('\n').slice(1, -1).join('\n'), path => path, 'ko');
    assert.deepEqual(rebuild.source.analysis, { type: 'pivot', columns: ['연월', '품목', '재고일수'], filter: eq('니켈', '구리') });
    assert.deepEqual(rebuild.series, [{ column: 'value' }]);
    // A name that is no item, two rows for one point, or another column in play is not a clear request.
    for (const [args, csv] of [
        [{ series: named('구리', '아연') }], [{ series: named('구리', '리튬') }, `${stock}\n2026-03,구리,99`],
        [{ series: [{ column: '재고일수', name: '구리' }, { column: '재고일수', name: '리튬', secondary: true }] }]
    ]) assert.equal((await build(args, csv)).isError, true);
});

test('series are split by item only when the pivot shows exactly the rows that were asked for', async () => {
    const build = async (csv, args) => plain(await provider(csv).callTool('build_chart', { type: 'line', ...args, source: { path: 'a.csv', labels: '월', ...args.source } }));
    const named = (...names) => names.map(name => ({ column: '값', name }));
    // Conditions for more items than the series name: only the named ones are drawn.
    const rows = '월,항목,값\n2026-01,가,1\n2026-01,나,2\n2026-01,다,3\n2026-02,가,4\n2026-02,나,5\n2026-02,다,7\n2026-02,다,9';
    const three = await build(rows, { source: { filter: ['가', '나', '다'].map(value => ({ column: '항목', op: 'eq', value })) }, series: named('가', '나') });
    assert.notEqual(three.isError, true, three.content[0].text);
    assert.deepEqual(chart(three).data.map(({ name, y }) => [name, y]), [['가', [1, 4]], ['나', [2, 5]]]);
    // 01 equals 1 as a number, and a row without a label is dropped by the pivot.
    assert.equal((await build('월,항목,값\n2026-01,01,1\n2026-01,02,2\n2026-01,1,9', { series: named('01', '02') })).isError, true);
    assert.equal((await build('월,항목,값\n,가,1\n,나,2\n2026-01,나,3', { series: named('가', '나') })).isError, true);
    // Labels that do not repeat leave no line to split, and the same column twice is no comparison.
    assert.match((await build('월,항목,값\n2026-01,가,1\n2026-02,나,2\n2026-03,다,3', { series: named('가', '나') })).content[0].text, /같은 값이 두 번 그려집니다/);
    // The line is one for all series of the axis, and the stored arguments build the chart again.
    const target = await build(rows.replace(/\n2026-02,다,\d/g, ''), { series: named('나', '가'), target: { value: 3, series: 1 } });
    assert.notEqual(target.isError, true, target.content[0].text);
    const { rebuild } = readRebuild(chartBlock(target).split('\n').slice(1, -1).join('\n'), path => path, 'ko');
    assert.deepEqual(rebuild.target, { value: 3 });
    assert.match(target.content[0].text, /목표 3보다 낮은 항목: 가 1개\(2026-01 1\), 나 1개\(2026-01 2\)/);
});

test('the call shown for repeated labels keeps the items already picked and never mixes rows', async () => {
    const error = async (csv, source) => {
        const result = plain(await provider(csv).callTool('build_chart', { type: 'line', source: { path: 'a.csv', labels: '월', ...source }, series: [{ column: '값' }] }));
        assert.equal(result.isError, true);
        return result.content[0].text;
    };
    const rows = '월,항목,값\n2026-01,가,1\n2026-01,나,2\n2026-01,다,3', filter = ['가', '나', '다'].map(value => ({ column: '항목', op: 'eq', value }));
    assert.deepEqual(JSON.parse((await error(rows, { filter, sort: { column: '월', order: 'desc' } })).match(/source:(\{.*?\}),series:/)[1]).analysis.filter, filter);
    // Two rows for one item and month stay hidden behind a limit: no split is suggested.
    assert.match(await error('월,항목,값\n2026-01,가,1\n2026-01,나,2\n2026-01,가,3', { limit: 2 }), /aggregate하세요/);
    const pivot = async analysis => (await error(rows, { analysis: { type: 'pivot', ...analysis } })).match(/"columns":(\[[^\]]*\])/)[1];
    assert.equal(await pivot({ columns: ['월', '항목'], function: 'count' }), '["월","항목"]');
    assert.equal(await pivot({ columns: ['항목', '값'] }), '["월","항목","값"]');
});

test('repeated labels are explained by the column that tells the rows apart', async () => {
    const error = async (args, csv = stock) => {
        const result = plain(await provider(csv).callTool('build_chart', { type: 'line', source: { path: 'stock.csv', labels: '연월' }, series: [{ column: '재고일수' }], ...args }));
        assert.equal(result.isError, true);
        return result.content[0].text;
    };
    const text = await error({});
    assert.match(text, /^범주 이름이 겹칩니다: 2026-01\. 연월 하나에 품목마다 행이 따로 있습니다\(품목 3개\)/);
    // The call it shows works as it stands.
    const [, source, series] = text.match(/source:(\{.*?\}),series:(\[.*?\])\. /);
    const shown = plain(await provider(stock).callTool('build_chart', { type: 'line', source: JSON.parse(source), series: JSON.parse(series) }));
    assert.deepEqual(chart(shown).data.map(entry => entry.name), ['구리', '리튬']);
    assert.match(await error({}, '연월,재고일수\n2026-01,1\n2026-01,2'), /aggregate하세요/);
    assert.match(await error({ source: { path: 'stock.csv', labels: '연월', analysis: { type: 'pivot', columns: ['재고일수'] } } }), /pivot의 가로축은 .*"columns":\["연월","<계열로 나눌 열>","재고일수"\]/);
    assert.match(await error({ source: { path: 'stock.csv', labels: '연월', x: '품목', analysis: { type: 'pivot', columns: ['재고일수'] } } }), /source\.labels, source\.x는 빼세요\./);
});

test('a hand-made reference line without its ends is reported, because Plotly draws it over half of the chart', async () => {
    const check = async shapes => plain(await provider('a,b\n1,2').callTool('check_chart', { source: JSON.stringify({ data: [{ type: 'scatter', x: [1, 2, 3], y: [3, 5, 4] }], layout: { shapes } }) })).content[0].text;
    const short = /layout\.shapes\[(\d)\] has no ([xy])0 and/;
    assert.deepEqual((await check([{ type: 'line', yref: 'y', y0: 4, y1: 4 }])).match(short).slice(1), ['0', 'x']);
    assert.deepEqual((await check([{ type: 'line', x0: 1, x1: 3, y0: 4, y1: 4 }, { type: 'line', x0: 2, x1: 2 }])).match(short).slice(1), ['1', 'y']);
    // In pixel mode the missing ends have fixed defaults, not a share of the axis.
    assert.doesNotMatch(await check([{ type: 'line', xsizemode: 'pixel', xanchor: 2, y0: 4, y1: 4 }]), short);
    assert.doesNotMatch(await check([{ type: 'line', xref: 'paper', x0: 0, x1: 1, y0: 4, y1: 4 }, { type: 'rect', x0: 1, x1: 2, yref: 'paper', y0: 0, y1: 1 }]), short);
});

test('goal compare with a request for a course puts the chart of every period first', () => {
    const ds = parseDataset(stock);
    const suggest = (args, locale = 'ko') => suggestChart(ds, { path: 'stock.csv', goal: 'compare', ...args }, locale);
    const trend = suggest({ request: '구리와 니켈의 재고일수 추이를 비교하고 20일 기준선 표시', target_value: 20 });
    assert.equal(trend.goal, 'compare');
    assert.deepEqual(trend.candidates.map(({ type }) => type), ['line', 'bar', 'barh']);
    assert.deepEqual(trend.candidates[0].build.source.analysis, { type: 'pivot', columns: ['연월', '품목', '재고일수'], function: 'mean', filter: eq('구리', '니켈') });
    assert.deepEqual(trend.candidates[0].build.target, { value: 20 });
    assert.match(trend.notes[0], /^request가 기간에 따른 추이를 말하므로/);
    assert.match(suggest({ request: 'compare the trend of 구리 and 니켈' }, 'en').notes[0], /^The request speaks of a course over time/);
    // A label that is no period, two periods to set side by side, and a request without such a word keep their bars first.
    for (const args of [
        { request: '구리와 니켈의 재고일수 비교' },
        { request: '구리와 니켈의 재고일수 추이를 비교', label: '품목' },
        { request: '품목별 재고일수 추이 비교', period: { column: '연월', base: '2026-01', target: '2026-03' } },
        { request: '2026-01 대비 2026-03 품목별 재고일수 추이 비교' }
    ]) {
        const plainBars = suggest(args);
        assert.notEqual(plainBars.candidates[0]?.type, 'line', JSON.stringify(args));
        assert.equal(plainBars.notes, undefined, JSON.stringify(args));
    }
});

test('goal compare puts the chart of every period first when its bars would be averages over many periods', () => {
    const table = (weeks, names, header = '재고일수') => parseDataset(['주시작일,품목,' + header, ...Array.from({ length: weeks }, (_, w) =>
        names.map((name, i) => `2026-${String(1 + Math.floor(w / 4)).padStart(2, '0')}-${String(1 + 7 * (w % 4)).padStart(2, '0')},${name},${(i + 1) * 10 + w}`)).flat()].join('\n'));
    const suggest = (ds, args = {}, locale = 'ko') => suggestChart(ds, { path: 'weeks.csv', goal: 'compare', ...args }, locale);
    const types = result => result.candidates.map(({ type }) => type);
    const ds = table(9, items);
    const each = suggest(ds, { request: '구리와 니켈의 재고일수를 한 그래프로 비교', target_value: 20 });
    assert.deepEqual(types(each), ['line', 'bar', 'barh']);
    assert.deepEqual(each.candidates[0].build.source.analysis, { type: 'pivot', columns: ['주시작일', '품목', '재고일수'], function: 'mean', filter: eq('구리', '니켈') });
    assert.deepEqual(each.candidates[0].build.target, { value: 20 });
    assert.deepEqual(each.notes, ['기간마다 값이 따로 있어 기간마다 그리는 후보를 앞에 두었습니다. 나머지 후보는 모든 기간의 평균 하나만 냅니다.']);
    assert.match(suggest(ds, { request: 'compare 구리 and 니켈' }, 'en').notes[0], /^There is a separate value for every period/);
    // What the request means is left to the reader of the list: a request for averages gets the same list.
    assert.deepEqual(suggest(ds, { request: '구리와 니켈의 평균 재고일수 비교' }).candidates.slice(1).map(({ build }) => build.source.analysis.type), ['aggregate', 'aggregate']);
    const bars = [
        suggest(ds, { label: '품목' }),
        suggest(ds, { filter: [{ column: '주시작일', op: 'eq', value: '2026-01-08' }] }),
        suggest(ds, { period: { column: '주시작일', base: '2026-01-01', target: '2026-01-08' } }),
        suggest(table(3, items)),
        // Amounts are added up over the periods, not averaged.
        suggest(table(9, items, '금액(억원)')),
        // Too many items for one line each: a line would merge the very items to be compared.
        suggest(table(9, Array.from({ length: 20 }, (_, i) => `품목${i}`)))
    ];
    for (const [i, result] of bars.entries()) {
        assert.notEqual(result.candidates[0]?.type, 'line', `case ${i}`);
        assert.equal(result.notes, undefined, `case ${i}`);
    }
});
