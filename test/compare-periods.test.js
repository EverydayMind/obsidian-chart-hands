import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { analyze, parseDataset, resolveChartSource } from '../src/eda.js';
import { analysisPresentation } from '../src/chart-facts.js';

const csv = ['month,China,USA,Japan', ...[2025, 2026].flatMap(year =>
    Array.from({ length: year === 2025 ? 12 : 10 }, (_, i) =>
        `${year}-${String(i + 1).padStart(2, '0')},${year === 2025 ? '10,20,30' : '40,30,10'}`)
)].join('\n');
const dataset = parseDataset(csv);
const spec = {
    type: 'compare', columns: ['China', 'USA', 'Japan'], sort: 'original',
    period: { column: 'month', base: '2025-01~2025-10', target: '2026-01~2026-10' }
};
const withPeriods = (base, target, extra = {}) => ({ ...spec, period: { column: 'month', base, target }, ...extra });
const bounds = (count, first, last = first) => ({ count, first, last });
const close = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-12, `${actual} != ${expected}`);
const chart = (analysis, fields, data = dataset, locale = 'en', type = 'bar') => resolveChartSource(data, {
    type, source: { path: 'data.csv', analysis }, series: fields.map(column => ({ column }))
}, locale);

test('one wide comparison sums the same months across years and computes shares for all listed countries', () => {
    const result = analyze(dataset, spec, 'en');
    assert.deepEqual(result.basePeriods, bounds(10, '2025-01', '2025-10'));
    assert.deepEqual(result.targetPeriods, bounds(10, '2026-01', '2026-10'));
    assert.deepEqual(result.chart, { labels: ['China', 'USA', 'Japan'], base: [100, 200, 300], target: [400, 300, 100], difference: [300, 100, -200], rate: [3, 0.5, -0.666666666666667] });
    assert.deepEqual(result.shareTotals, { base: 600, target: 800 });
    result.groups.forEach((group, i) => {
        close(group.base_share, [1 / 6, 1 / 3, 1 / 2][i]);
        close(group.target_share, [1 / 2, 3 / 8, 1 / 8][i]);
        close(group.share_change, group.target_share - group.base_share);
    });
    const { display } = analysisPresentation(result, 'en');
    assert.deepEqual(display.base_share, ['16.7%', '33.3%', '50.0%']);
    assert.deepEqual(display.target_share, ['50.0%', '37.5%', '12.5%']);
    assert.deepEqual(display.share_change, ['+33.3%p', '+4.2%p', '−37.5%p']);
    const limited = analyze(dataset, { ...spec, limit: 1 }, 'en');
    assert.deepEqual(limited.shareTotals, result.shareTotals);
    assert.deepEqual(limited.groups, result.groups.slice(0, 1));
});

test('listing the period column allows two wide values and one value column works on its own', () => {
    const two = analyze(dataset, { ...spec, columns: ['month', 'USA', 'China'] }, 'en');
    assert.deepEqual(two.chart.labels, ['USA', 'China']);
    assert.deepEqual(two.shareTotals, { base: 300, target: 700 });
    assert.equal(two.notes, undefined);
    const one = analyze(dataset, { ...spec, columns: ['Japan'] }, 'en');
    assert.deepEqual(one.groups, [{ group: 'Japan', base: 300, target: 100, difference: -200, rate: -0.666666666666667 }]);
    assert.throws(() => analyze(dataset, { ...spec, columns: ['month'] }, 'en'), /Invalid compare columns/);
    assert.throws(() => analyze(dataset, { ...spec, columns: ['China', 'month', 'month'] }, 'en'), /lists month twice/);
});

test('two names are groups of a wide table when the first column holds amounts, and group codes stay group names', () => {
    const amounts = parseDataset('month,China,USA\n2025-01,120,20\n2025-02,131,22\n2025-03,127,25\n2026-01,142,30\n2026-02,131,31\n2026-03,155,33');
    const wide = analyze(amounts, withPeriods('2025', '2026', { columns: ['China', 'USA'] }), 'en');
    assert.deepEqual(wide.groups.map(({ group, base, target }) => [group, base, target]), [['China', 378, 428], ['USA', 67, 94]]);
    assert.deepEqual(wide.notes, ['Read China as a value column, not as group names, because it holds numbers.']);
    assert.match(analyze(amounts, withPeriods('2025', '2026', { columns: ['China', 'USA'] }), 'ko').notes[0], /^China 열은 숫자라서/);
    assert.equal(chart(withPeriods('2025', '2026', { columns: ['China', 'USA'] }), ['base', 'target'], amounts).y_title, 'Value');
    const yearly = parseDataset('month,quota,staff\n2025,120,110\n2026,120,118');
    assert.deepEqual(analyze(yearly, withPeriods('2025', '2026', { columns: ['quota', 'staff'] }), 'en').groups.map(({ group, difference }) => [group, difference]), [['120', 8]]);
    const rates = parseDataset('month,tax,paid\n2025-01,3.3%,5\n2025-01,10%,6\n2026-01,3.3%,7\n2026-01,10%,8');
    assert.deepEqual(analyze(rates, withPeriods('2025', '2026', { columns: ['tax', 'paid'] }), 'en').groups.map(({ group }) => group), ['3.3%', '10%']);
    const codes = parseDataset('month,store,sales\n2025-01,101,5\n2025-01,102,6\n2025-01,103,1\n2026-01,101,7\n2026-01,102,8\n2026-01,104,9');
    const long = analyze(codes, withPeriods('2025', '2026', { columns: ['store', 'sales'] }), 'en');
    assert.deepEqual(long.groups.map(({ group }) => group), ['101', '102']);
    assert.equal(long.notes, undefined);
});

test('long-form share totals include one-sided groups and respect filters before the limit', () => {
    const rows = parseDataset('month,g,v,keep\n2025-01,A,2,y\n2025-02,A,3,y\n2026-01,A,10,y\n2026-02,A,10,y\n2025-02,B,5,y\n2026-02,C,20,y\n2026-02,C,80,n');
    const analysis = withPeriods('2025-01~02', '2026-01~02', { columns: ['g', 'v'], limit: 1, filter: [{ column: 'keep', op: 'eq', value: 'y' }] });
    const result = analyze(rows, analysis, 'en');
    assert.deepEqual(result.groups, [{ group: 'A', base: 5, target: 20, difference: 15, rate: 3, base_share: 0.5, target_share: 0.5, share_change: 0 }]);
    assert.deepEqual(result.onlyInBase, { count: 1, names: ['B'] });
    assert.deepEqual(result.onlyInTarget, { count: 1, names: ['C'] });
    assert.deepEqual(result.shareTotals, { base: 10, target: 40 });
    assert.deepEqual(result.overall, { base: 5, target: 20, difference: 15, rate: 3, method: 'sum of common groups' });
});

test('years, quarters and half years collect whole monthly periods', () => {
    for (const [base, target, count] of [['2025', '2026', 12], ['2025Q1', '2026 1분기', 3], ['2025 상반기', '2026H1', 6]]) {
        const result = analyze(dataset, withPeriods(base, target), 'en');
        assert.deepEqual(result.basePeriods, bounds(count, '2025-01', `2025-${String(count).padStart(2, '0')}`));
        assert.equal(result.groups[0].base, 10 * count);
        assert.equal(result.targetPeriods.count, Math.min(count, 10));
    }
});

test('range separators and omitted years work in English and Korean, including day boundaries', () => {
    for (const base of ['2025-01~10', '2025년 1월～10월', '2025-01〜2025-10', '2025-01 – 2025-10', '2025-01—2025-10', '2025-01..2025-10']) {
        assert.equal(analyze(dataset, withPeriods(base, spec.period.target), 'en').groups[0].base, 100, base);
    }
    const days = parseDataset('month,v\n2025-01-20,3\n2025-01-01,500\n2025-01-15,2\n2025-01,400\n2026-02-28,5');
    const result = analyze(days, withPeriods('2025-01-15~01-20', '2026-02', { columns: ['v'] }), 'en');
    assert.deepEqual(result.basePeriods, bounds(2, '2025-01-15', '2025-01-20'));
    assert.deepEqual(result.targetPeriods, bounds(1, '2026-02-28'));
    assert.equal(result.groups[0].base, 5);
});

test('normalized distinct periods preserve the first source spelling and chronological order', () => {
    const rows = parseDataset('month,v\n2025년 10월,3\n2025.1,7\n2025-01,3\n2026,20');
    const result = analyze(rows, withPeriods('2025', '2026', { columns: ['v'] }), 'en');
    assert.deepEqual(result.basePeriods, bounds(2, '2025.1', '2025년 10월'));
    assert.deepEqual(result.targetPeriods, bounds(1, '2026'));
    assert.equal(result.targetKey, 'Y2026');
    assert.equal(result.groups[0].base, 13);
});

test('exact matches take precedence and preserve the legacy exact result when shares are inapplicable', () => {
    const rows = parseDataset('month,g,v\n2025,A,10\n2025-01,A,500\n2026,A,20');
    const analysis = { type: 'compare', columns: ['g', 'v'], period: { column: 'month', base: '2025', target: '2026' } };
    assert.deepEqual(analyze(rows, analysis, 'en'), {
        ...analysis, mode: 'period', function: 'sum', baseKey: 'Y2025', targetKey: 'Y2026', sort: 'desc', rankedBy: 'difference',
        groups: [{ group: 'A', base: 10, target: 20, difference: 10, rate: 1 }], groupCount: 1, truncated: false,
        overall: { base: 10, target: 20, difference: 10, rate: 1, method: 'sum of common groups' },
        excludedRows: 0, missingGroupRows: 0, chart: { labels: ['A'], base: [10], target: [20], difference: [10], rate: [1] }, totalRows: 3
    });
    const literal = parseDataset('month,v\n2025-01~2025-10,10\n2025-01,50\n2026-01,20');
    const exact = analyze(literal, withPeriods('2025-01~2025-10', '2026-01', { columns: ['v'] }), 'en');
    assert.equal(exact.groups[0].base, 10);
    assert.equal(exact.basePeriods, undefined);
});

test('reversed, overlapping and unmatched periods produce localized errors', () => {
    assert.throws(() => analyze(dataset, withPeriods('2025-10~01', '2026'), 'en'), /base range is reversed/);
    assert.throws(() => analyze(dataset, withPeriods('2025-01~10', '2025-06~12'), 'ko'), /base와 target의 기간이 겹칩니다\(2025-06~2025-10\)/);
    assert.throws(() => analyze(dataset, withPeriods('2024', '2026'), 'en'), /First 20 distinct values: 2025-01.*Ranges such as "2025-01~2025-10"/);
});

test('periods that contain each other are not added up twice', () => {
    const rows = parseDataset('month,v\n2025-01,1\n2025-02,2\n2025-03,3\n2025Q1,6\n2026-01,4\n2026-02,5');
    const wide = { columns: ['v'] };
    assert.throws(() => analyze(rows, withPeriods('2025', '2026', wide), 'en'), /base covers overlapping periods \(2025-01, 2025Q1\)/);
    assert.throws(() => analyze(rows, withPeriods('2025', '2026', wide), 'ko'), /base에 서로 겹치는 기간\(2025-01, 2025Q1\)/);
    const months = { ...wide, filter: [{ column: 'month', op: 'contains', value: '-' }] };
    assert.equal(analyze(rows, withPeriods('2025', '2026', months), 'en').groups[0].base, 6);
    assert.equal(analyze(rows, withPeriods('2025Q1', '2026', wide), 'en').groups[0].base, 6);
});

test('unequal-period notes suggest the matching span only when it exists', () => {
    const result = analyze(dataset, withPeriods('2025', '2026'), 'ko');
    assert.deepEqual(result.notes, ['base는 12개월(2025-01~2025-12), target은 10개월(2026-01~2026-10)입니다. 같은 달끼리 견주려면 base를 "2025-01~2025-10"으로 주세요.']);
    const longerTarget = analyze(dataset, withPeriods('2025-02~03', '2026'), 'en');
    assert.match(longerTarget.notes[0], /set target to "2026-02~2026-03"/);
    const missing = parseDataset('month,v\n2025-01,2\n2025-02,3\n2025-03,4\n2026-03,5\n2026-04,6');
    const noSuggestion = analyze(missing, withPeriods('2025', '2026', { columns: ['v'] }), 'en');
    assert.deepEqual(noSuggestion.notes, ['base covers 3 months (2025-01~2025-03), and target covers 2 months (2026-03~2026-04).']);
    const quarters = parseDataset('month,v\n2025Q1,2\n2025Q2,3\n2025Q3,4\n2026Q1,5\n2026Q2,6');
    assert.match(analyze(quarters, withPeriods('2025', '2026', { columns: ['v'] }), 'en').notes[0], /set base to "2025Q1~2025Q2"/);
});

test('weeks match exact values or ranges of weeks and yearless rows match only exactly', () => {
    const weeks = parseDataset('month,v\n2025-W04,3\n2025-W05,4\n2025-W06,8\n2025-01,100\n2026-W04,7\n2026-01,50\n1월,30');
    const wide = { columns: ['v'] };
    const result = analyze(weeks, withPeriods('2025-W04~2025-W05', '2026-W04', wide), 'en');
    assert.equal(result.groups[0].base, 7);
    assert.deepEqual(result.basePeriods, bounds(2, '2025-W04', '2025-W05'));
    assert.match(result.notes[0], /^base covers 2 periods/);
    assert.equal(analyze(weeks, withPeriods('2025', '2026', wide), 'en').groups[0].base, 100);
    assert.equal(analyze(weeks, withPeriods('1월', '2025-01', wide), 'en').groups[0].base, 30);
    assert.throws(() => analyze(weeks, withPeriods('2025-W04~2025-01', '2026', wide), 'en'), /No rows match/);
});

test('wide columns reject text, mixed units between columns and mixed units within a column', () => {
    const mixed = parseDataset('month,num,percent,note\n2025-01,2억원,3%,pending\n2026-01,4억원,5%,done');
    const analysis = columns => withPeriods('2025', '2026', { columns });
    assert.throws(() => analyze(mixed, analysis(['note']), 'ko'), /값 열이 아닌 열이 있습니다: note/);
    assert.throws(() => analyze(mixed, analysis(['month', 'num', 'percent']), 'ko'), /단위가 다른 열이 있습니다: num\(억원\), percent\(%\)/);
    const one = parseDataset('month,value\n2025-01,2USD\n2026-01,3%');
    assert.throws(() => analyze(one, analysis(['value']), 'en'), /different units: value\(USD, %\)/);
});

test('total groups, means, negative values and percentage units omit shares and explain chart errors', () => {
    const total = parseDataset(csv.split('\n').map((row, i) => `${row},${i === 0 ? 'Total' : 100}`).join('\n'));
    const negative = parseDataset(csv.replace('2025-01,10', '2025-01,-10'));
    const percent = parseDataset(csv.replace(/,(\d+)/g, ',$1%'));
    for (const [data, analysis, reason] of [
        [total, { ...spec, columns: [...spec.columns, 'Total'] }, /A total column or row/],
        [dataset, { ...spec, function: 'mean' }, /require function: sum/],
        [negative, spec, /include negatives/],
        [percent, spec, /percent or percentage-point units/]
    ]) {
        const result = analyze(data, analysis, 'en');
        assert.equal(result.shareTotals, undefined);
        assert.ok(result.groups.every(group => !Object.hasOwn(group, 'base_share')));
        assert.throws(() => chart(analysis, ['share_change'], data), reason);
    }
    assert.match(analyze(total, { ...spec, columns: [...spec.columns, 'Total'] }, 'ko').notes[0], /합계 열\(또는 행\)이 섞여 있어 비중은 내지 않았습니다/);
    const zeros = parseDataset('month,A,B\n2025-01,0,0\n2026-01,1,3');
    const result = analyze(zeros, withPeriods('2025', '2026', { columns: ['month', 'A', 'B'] }), 'en');
    assert.deepEqual(result.shareTotals, { base: 0, target: 4 });
    assert.deepEqual(result.groups.map(g => [g.base_share, g.share_change]), [[null, null], [null, null]]);
});

test('chart shares use percent units and period series share a value axis label', () => {
    const shares = chart(spec, ['base_share', 'target_share']);
    assert.equal(shares.unit, '%');
    assert.deepEqual(shares.series.map(({ quantity, name }) => [quantity, name]), [['share', '2025-01~2025-10 share'], ['share', '2026-01~2026-10 share']]);
    const change = chart(spec, ['share_change']);
    assert.equal(change.unit, '%p');
    assert.equal(change.series[0].quantity, 'difference');
    assert.equal(change.series[0].name, 'Share change');
    close(change.series[0].values[0], 100 / 3);
    assert.equal(chart(spec, ['share_change'], dataset, 'ko').series[0].name, '비중 변화');
    assert.equal(chart(spec, ['base', 'target']).y_title, 'Value');
    assert.equal(chart(spec, ['base', 'target'], dataset, 'ko').y_title, '값');
    const long = parseDataset('month,g,Exports\n2025-01,A,2USD\n2026-01,A,4USD');
    assert.equal(chart(withPeriods('2025', '2026', { columns: ['g', 'Exports'] }), ['base', 'target'], long).y_title, 'Exports (USD)');
    assert.throws(() => chart(spec, ['share_change'], dataset, 'en', 'waterfall'), /waterfall/);
});

test('both tools infer period compare, build the chart in one call and expose localized schema descriptions', async () => {
    const require = createRequire(import.meta.url);
    const { loadHarness } = require('./helpers/locale-harness');
    const { chartBlock } = require('./helpers/chart-block');
    const code = require('./helpers/build-plugin')();
    const { type, ...analysis } = spec;
    for (const locale of ['en', 'ko']) {
        const { createAgentProvider } = loadHarness(code, locale).exports;
        const provider = createAgentProvider({ manifest: { id: 'chart-hands', name: 'Chart Hands', version: 'test' }, app: { vault: {
            getAbstractFileByPath: path => ({ path, extension: 'csv' }), cachedRead: async () => csv
        } } }, locale);
        const { tools } = await provider.describe();
        const edaPeriod = tools.find(tool => tool.name === 'eda_analyze').inputSchema.properties.analysis.properties.period;
        const sourceAnalysis = tools.find(tool => tool.name === 'build_chart').inputSchema.properties.source.properties.analysis;
        // The keys are explained once, where the analysis is tried out; the chart takes the same ones.
        assert.match(edaPeriod.description, /2025-01~2025-10/);
        assert.deepEqual([Object.keys(sourceAnalysis.properties.period.properties), sourceAnalysis.properties.period.required], [Object.keys(edaPeriod.properties), edaPeriod.required]);
        assert.match(sourceAnalysis.description, /base_share, target_share, share_change/);
        for (const tool of tools) assert.ok(tool.description.length <= 1024, tool.name);
        const analyzed = await provider.callTool('eda_analyze', { path: 'data.csv', analysis });
        assert.equal(analyzed.structuredContent.type, 'compare');
        assert.equal(analyzed.structuredContent.shareTotals.base, 600);
        const plotted = await provider.callTool('build_chart', { source: { path: 'data.csv', analysis }, series: [{ column: 'share_change' }] });
        assert.equal(plotted.isError, undefined, JSON.stringify(plotted.content));
        const block = chartBlock(plotted);
        assert.match(block, new RegExp(locale === 'ko' ? '비중 변화' : 'Share change'));
        assert.match(block, /\+33\.3%p/);
        if (locale === 'en') assert.doesNotMatch(JSON.stringify([tools, analyzed, plotted]), /\p{Script=Hangul}/u);
    }
});
