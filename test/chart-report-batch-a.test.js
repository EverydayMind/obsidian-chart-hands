'use strict';
const assert = require('node:assert/strict');
const test = require('node:test');
const Module = require('node:module');
const path = require('node:path');
const load = Module._load;
const parseYaml = text => JSON.parse(text.replace(/^\s*#.*$/gm, ''));
Module._load = function (name, ...args) {
    if (name === 'obsidian') return { Plugin: class {}, PluginSettingTab: class {}, Setting: class {}, MarkdownRenderChild: class {},
        moment: { locale: () => 'ko' }, parseYaml, stringifyYaml: value => JSON.stringify(value, null, 2) + '\n' };
    return load.call(this, name, ...args);
};
const bundle = new Module(path.join(__dirname, 'batch-a-plugin.js'), module);
bundle.filename = bundle.id;
bundle.paths = Module._nodeModulePaths(__dirname);
bundle._compile(require('./helpers/build-plugin')(), bundle.filename);
Module._load = load;

const { createAgentProvider } = bundle.exports;
const provider = (csv, locale = 'ko', file = 'data.csv') => createAgentProvider({
    manifest: { id: 'chart-hands', name: 'Chart Hands', version: 'test' },
    app: { vault: { getAbstractFileByPath: p => p === file ? { path: p, extension: 'csv' } : null, cachedRead: async () => csv } }
}, locale);
const message = result => result.content[0].text;
const analyze = (p, analysis) => p.callTool('eda_analyze', { path: 'data.csv', analysis });
const chart = (p, type, analysis, extra) => p.callTool('build_chart', { type, source: { path: 'data.csv', analysis }, ...extra });
const staticJson = result => result.structuredContent.staticBlock.split('\n')[1];
const definition = result => parseYaml(result.structuredContent.reportSnippet.split('\n```')[0].split('\n').slice(1).join('\n'));

test('W1 text-only columns produce a filtered count example on both analysis paths', async () => {
    const csv = 'group,response,other,score,keep\nA,one,blue,3,yes\nB,two,red,4,yes\n,99,100,5,yes\nA,3,6,7,no';
    const filter = [{ column: 'keep', op: 'eq', value: 'yes' }];
    for (const locale of ['ko', 'en']) {
        const p = provider(csv, locale);
        const grouped = { type: 'summary', columns: ['response', 'other', 'score'], by: 'group', filter };
        const pivot = { type: 'pivot', columns: ['response', 'group'], function: 'count', filter };
        for (const result of [await analyze(p, grouped), await chart(p, 'bar', grouped)]) {
            assert.equal(result.structuredContent.code, 'INVALID_ARGUMENT');
            assert.match(message(result), /response.*other/);
            assert.match(message(result), /숫자 값 0개, 응답 2개|0 numeric values, 2 responses/);
            assert.match(message(result), /응답 열을 빼세요|Leave these response columns out/);
            assert.ok(message(result).includes(JSON.stringify(pivot)));
        }
        assert.equal((await analyze(p, { type: 'summary', columns: ['response'], filter })).structuredContent.statistics.count, 1);
        const onlyText = [{ column: 'response', op: 'ne', value: '99' }, ...filter];
        const requested = { type: 'summary', columns: ['response'], filter: onlyText };
        const aggregate = { ...requested, type: 'aggregate', function: 'count' };
        for (const result of [await analyze(p, requested), await chart(p, 'indicator', requested)]) {
            assert.equal(result.structuredContent.code, 'INVALID_ARGUMENT');
            assert.ok(message(result).includes(JSON.stringify({ type: 'aggregate', columns: aggregate.columns, function: 'count', filter: onlyText })), message(result));
        }
        const empty = await analyze(p, { ...requested, filter: [{ column: 'keep', op: 'eq', value: 'absent' }] });
        assert.equal(empty.structuredContent.statistics.count, 0);
    }
});

test('W2 count pivots return denominators, competition ranks, ties and blank-row counts', async () => {
    const csv = ['answer,group', ...Array(5).fill('A,small'), ...Array(5).fill('B,small'),
        ...Array(4).fill('C,small'), ...Array(9).fill('D,small'), 'Z,large', ',small', 'C,', ','].join('\n');
    const p = provider(csv);
    const result = await analyze(p, { type: 'pivot', columns: ['answer', 'group'], function: 'count' });
    const { chart, excludedRows, missingAnswerRows, missingGroupRows, missingBothRows } = result.structuredContent;
    assert.deepEqual([excludedRows, missingAnswerRows, missingGroupRows, missingBothRows], [3, 2, 2, 1]);
    assert.deepEqual(chart.labels, ['A', 'B', 'C', 'D', 'Z']);
    const small = chart.series.find(s => s.name === 'small');
    assert.equal(small.total, 23);
    assert.deepEqual(small.values, [5, 5, 4, 9, 0]);
    assert.deepEqual(small.ranks, [2, 2, 4, 1, 5]);
    assert.ok(Math.abs(small.shares[0] - 5 / 23) < 1e-14);
    assert.equal(small.ranking[1], 'A 5 (21.7%)');
    assert.match(message(result), /small\(23행\): 1위 D 9건\(39.1%\), 2위 A 5건\(21.7%\) · 2위 B 5건\(21.7%\)/);
    assert.doesNotMatch(message(result), /위 Z 0건/);
    const ties = provider(['answer,group', ...Array.from({ length: 8 }, (_, i) => `a${i},X`)].join('\n'));
    const tied = await analyze(ties, { type: 'pivot', columns: ['answer', 'group'], function: 'count' });
    assert.match(message(tied), /외 공동 3개/);
});

test('W2 emitted bar and barh arguments build percentage charts and explain the static size limit', async () => {
    for (const [categories, groups, type] of [[3, 2, 'bar'], [8, 2, 'barh'], [22, 7, 'barh']]) {
        const csv = ['answer,group', ...Array.from({ length: categories * groups }, (_, i) => `answer${i % categories},group${i % groups}`)].join('\n');
        const p = provider(csv, 'en');
        const analyzed = await analyze(p, { type: 'pivot', columns: ['answer', 'group'], function: 'count' });
        const args = analyzed.structuredContent.chartArgs;
        assert.equal(args.type, type);
        assert.deepEqual(args.series, [{ column: 'share' }]);
        const built = await p.callTool('build_chart', args);
        assert.equal(built.structuredContent.valid, true, message(built));
        const axis = type === 'bar' ? 'y' : 'x';
        const plot = definition(built);
        assert.match(plot.layout[`${axis}axis`].title.text, /Share within group.*%/);
        for (const trace of plot.data) assert.ok(Math.abs(trace[axis].reduce((sum, value) => sum + value, 0) - 100) < 1e-10);
        if (built.structuredContent.staticBlock) {
            const json = staticJson(built);
            assert.ok(json.length <= 2000);
            assert.equal(JSON.parse(json).unit, '%');
        } else {
            assert.equal(built.structuredContent.staticBlockMissing, 'too_long');
            assert.match(message(built), /JSON exceeds 2,000 characters/);
            assert.match(message(built), /run check_export/);
            assert.match(message(built), /For PPTX create_deck, reduce source\.analysis\.filter/);
        }
    }
});

test('W2 result trimming preserves raw counts and denominators and large matrices default to heatmap', async () => {
    const csv = ['answer,group', ...Array.from({ length: 800 }, (_, i) => `answer${i % 40},group${Math.floor(i / 40)}`)].join('\n');
    const result = await analyze(provider(csv, 'en'), { type: 'pivot', columns: ['answer', 'group'], function: 'count' });
    const { chart, chartArgs } = result.structuredContent;
    assert.equal(chartArgs.type, 'heatmap', message(result));
    assert.deepEqual(chartArgs.series, [{ column: 'value' }]);
    assert.ok(chart.omittedSeriesFields.includes('ranking'));
    for (const group of chart.series) {
        assert.equal(group.total, 40);
        assert.deepEqual(group.values, Array(40).fill(1));
    }
});

test('W3 single-column grouped summary yields group categories and correct extrema, with heatmap unchanged', async () => {
    const p = provider('group,score\nC,2.175\nD,\nB,3.175\nA,3.478', 'en');
    const summary = { type: 'summary', columns: ['score'], by: 'group', function: 'mean' };
    const analyzed = await analyze(p, summary);
    const { chartArgs, chart: matrix } = analyzed.structuredContent;
    assert.deepEqual(matrix, { labels: ['A', 'B', 'C', 'D'], series: [{ name: 'score', values: [3.478, 3.175, 2.175, null] }] });
    assert.equal(chartArgs.type, 'bar');
    const built = await p.callTool('build_chart', { ...chartArgs, target: { value: 3 }, highlight: { labels: ['C'] } });
    assert.match(message(built), /max.*A.*3\.48/i);
    assert.match(message(built), /min.*C.*2\.18/i);
    assert.equal(definition(built).layout.xaxis.title.text, 'group');
    assert.match(definition(built).layout.yaxis.title.text, /score/);
    const heat = definition(await chart(p, 'heatmap', summary));
    assert.deepEqual(heat.data[0].x, ['score']);
    assert.deepEqual(heat.data[0].y, ['A', 'B', 'C', 'D']);
    const weeks = provider(['week,score', ...[10, 9, 8, 7, 6, 5, 4, 3, 2].map(i => `2026-W${i},${i}`)].join('\n'), 'en');
    const ordered = (await analyze(weeks, { ...summary, by: 'week' })).structuredContent;
    assert.equal(ordered.chartArgs.type, 'barh');
    assert.deepEqual(ordered.chart.labels, [2, 3, 4, 5, 6, 7, 8, 9, 10].map(i => `2026-W${i}`));
});

test('W4 median and implicit percentage means share static and interactive chart precision', async () => {
    const { parseStaticChart } = await import('../src/static-chart.js');
    const p = provider('group,score\nA,3.478%\nA,3.478%\nB,2.295%', 'en');
    for (const analysis of [
        { type: 'aggregate', columns: ['group', 'score'], function: 'median' },
        { type: 'summary', by: 'group', columns: ['score'] }
    ]) {
        const built = await chart(p, 'bar', analysis, { style: 'report', series: [{ column: 'value' }] });
        assert.match(message(built), /3\.48%/);
        assert.ok(['mean', 'median'].includes(built.structuredContent.source.analysis.function));
        const json = staticJson(built);
        assert.equal(JSON.parse(json).averaged, true);
        assert.deepEqual(parseStaticChart(json).data[0].text, definition(built).data[0].text);
        assert.throws(() => parseStaticChart(json.replace('"averaged":true', '"averaged":"yes"')), /Invalid/);
    }
    const indicator = await chart(p, 'indicator', { type: 'summary', columns: ['score'], function: 'median' });
    assert.equal(definition(indicator).data[0].number.valueformat, ',.2f');
    assert.equal(parseStaticChart(staticJson(indicator)).data[0].number.valueformat, ',.2f');
});

test('W5 fills only uniquely determined series and saves it in the rebuild recipe', async () => {
    const p = provider('group,response,score\nA,x,3\nB,y,4');
    for (const [type, analysis] of [
        ['bar', { type: 'summary', columns: ['score'], by: 'group' }],
        ['indicator', { type: 'summary', columns: ['score'] }],
        ['heatmap', { type: 'pivot', columns: ['response', 'group', 'score'] }]
    ]) {
        const built = await chart(p, type, analysis);
        assert.equal(built.structuredContent.valid, true, message(built));
        assert.equal(message(built).split('\n')[0], 'series를 [{column:"value"}]로 채웠습니다.');
        assert.match(built.structuredContent.reportSnippet, /# chart-hands build v1: .*"series":\[\{"column":"value"\}\]/);
    }
    for (const analysis of [
        { type: 'pivot', columns: ['response', 'group'], function: 'count' },
        { type: 'summary', columns: ['score', 'response'] },
        { type: 'aggregate', columns: ['group', 'score'] },
        { type: 'compare', columns: ['group', 'score', 'score'] }
    ]) {
        const missing = await chart(p, 'bar', analysis);
        assert.equal(missing.structuredContent.code, 'INVALID_ARGUMENT');
        assert.doesNotMatch(message(missing), /labels/);
        const withLabels = await chart(p, 'bar', analysis, { labels: ['A'] });
        assert.match(message(withLabels), /labels/);
    }
});

const profileSize = result => [message(result), JSON.stringify(result.structuredContent)].join('\n').length;
const profile = (p, from, file = 'data.csv') => p.callTool('eda_profile', { path: file, ...(from ? { from } : {}) });
const header = count => Array.from({ length: count }, (_, i) => `c${i + 1}`).join(',');
test('W8 emits 23 short columns and handles the exact 40-column page boundary', async () => {
    for (const count of [23, 40, 41]) {
        const p = provider(`${header(count)}\n${Array(count).fill('x').join(',')}`, 'en');
        const result = (await profile(p)).structuredContent;
        assert.equal(result.to, Math.min(count, 40));
        assert.equal(result.complete, count <= 40);
        if (count <= 40) assert.equal(result.nextFrom, undefined);
        else {
            assert.equal(result.nextFrom, 41);
            const last = (await profile(p, result.nextFrom)).structuredContent;
            assert.deepEqual([last.from, last.to, last.complete, last.nextFrom], [41, 41, true, undefined]);
        }
    }
});

test('W8 budgets the final text plus JSON, including escaped values, and resumes with the next column', async () => {
    const count = 23;
    const csv = [header(count), ...Array.from({ length: 5 }, (_, i) => Array(count).fill(`"${'""'.repeat(78)}${i}"`).join(','))].join('\n');
    const p = provider(csv, 'en');
    const first = await profile(p);
    assert.ok(first.structuredContent.to < count);
    assert.ok(profileSize(first) <= 9000);
    const second = await profile(p, first.structuredContent.nextFrom);
    assert.equal(second.structuredContent.from, first.structuredContent.to + 1);
    assert.equal(second.structuredContent.columns[0].name, `c${second.structuredContent.from}`);
    assert.ok(profileSize(second) <= 9000);
    const missing = second.structuredContent.columns[0];
    assert.ok(profileSize(first) + JSON.stringify(missing).length > 9000);
});

test('W8 accepts a page at exactly 9,000 characters and trims top values if one column alone overflows', async () => {
    const count = 8;
    const csv = [header(count), ...Array.from({ length: 5 }, (_, i) => Array(count).fill(`"${'""'.repeat(78)}${i}"`).join(','))].join('\n');
    const base = await profile(provider(csv, 'en'));
    assert.equal(base.structuredContent.complete, true);
    const exactPath = 'x'.repeat(9000 - profileSize(base)) + 'data.csv';
    const exact = await profile(provider(csv, 'en', exactPath), 1, exactPath);
    assert.equal(profileSize(exact), 9000, message(exact));
    assert.equal(exact.structuredContent.complete, true);
    const longer = 'x' + exactPath;
    const overflow = await profile(provider(csv, 'en', longer), 1, longer);
    assert.equal(overflow.structuredContent.nextFrom, count);
    assert.ok(profileSize(overflow) <= 9000);

    const single = 'name\n' + Array.from({ length: 5 }, (_, i) => `item-${i}-${'x'.repeat(75)}`).join('\n');
    const original = await profile(provider(single, 'en'));
    const longPath = 'x'.repeat(9050 - profileSize(original)) + 'data.csv';
    const shortened = await profile(provider(single, 'en', longPath), 1, longPath);
    assert.equal(shortened.structuredContent.complete, true);
    assert.equal(shortened.structuredContent.columns[0].topOmitted, 'too_long');
    assert.ok(shortened.structuredContent.columns[0].top.length < 5);
    assert.ok(profileSize(shortened) <= 9000);
});

test('a single-column grouped summary ranks the groups by that measure, ties and blanks included', async () => {
    const csv = ['size,score', 'L,3.5', 'L,3.5', 'M,3.2', 'M,3.1', 'S,2', 'S,2.4', 'T,3.5', 'U,', ',5'].join('\n');
    const ko = await analyze(provider(csv), { type: 'summary', columns: ['score'], by: 'size' });
    const lines = message(ko).split('\n');
    assert.equal(lines[1], '집단별 score 순위(큰 값부터): 1위 L 3.50 · 1위 T 3.50, 3위 M 3.15, 4위 S 2.20 · 값 없음: U');
    assert.match(lines[2], /^전체\(8행\): score /);
    assert.equal(lines[3], '집단 크기: L 2행, M 2행, S 2행, T 1행, U 1행');
    assert.ok(!message(ko).includes('1위 score'), 'no within-group column ranking for one column');
    const en = await analyze(provider(csv, 'en'), { type: 'summary', columns: ['score'], by: 'size' });
    assert.equal(message(en).split('\n')[1], 'Groups ranked by score (largest first): #1 L 3.50 · #1 T 3.50, #3 M 3.15, #4 S 2.20 · No values: U');
});
