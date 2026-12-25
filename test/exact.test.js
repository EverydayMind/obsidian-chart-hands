'use strict';
const assert = require('node:assert/strict');
const test = require('node:test');
const Module = require('node:module');
const path = require('node:path');
const load = Module._load;
Module._load = function (name, ...args) {
    if (name === 'obsidian') return { Plugin: class {}, PluginSettingTab: class {}, Setting: class {}, MarkdownRenderChild: class {}, moment: { locale: () => 'ko' }, parseYaml: text => JSON.parse(text), stringifyYaml: value => JSON.stringify(value, null, 2) + '\n' };
    return load.call(this, name, ...args);
};
const bundle = new Module(path.join(__dirname, 'exact-plugin.js'), module);
bundle.filename = bundle.id; bundle.paths = Module._nodeModulePaths(__dirname);
bundle._compile(require('./helpers/build-plugin')(), bundle.filename);
Module._load = load;
const provider = csv => bundle.exports.createAgentProvider({ manifest: { id: 'chart-hands', name: 'Chart Hands', version: 'test' },
    app: { vault: { getAbstractFileByPath: file => file === 'data.csv' ? { path: file, extension: 'csv' } : null, cachedRead: async () => csv } } }, 'ko');
const analyze = async (csv, analysis) => {
    const result = await provider(csv).callTool('eda_analyze', { path: 'data.csv', analysis });
    return { error: result.isError === true, text: result.content[0].text, data: result.structuredContent };
};

test('sums, means and differences are exact in decimal digits', async () => {
    const { between, fixed, meanOf, minus, sumOf, tidy } = await import('../src/exact.js');
    assert.equal(sumOf([0.1, 0.2]), 0.3);
    assert.equal(sumOf([1000000.1, -1000000]), 0.1);
    assert.deepEqual([sumOf([1, 1e100, -1e100]), meanOf([1, 1e100, -1e100, 1])], [1, 0.5]);
    assert.equal(sumOf(Array.from({ length: 5000 }, (_, i) => Number((i * 0.1 + 0.07).toFixed(2)))), 1250100);
    assert.equal(sumOf([1234567890123456, 765432109876543]), 1999999999999999);
    assert.equal(sumOf([Number.MAX_SAFE_INTEGER, 1, -1]), Number.MAX_SAFE_INTEGER);
    assert.equal(sumOf([1e308, 1e308]), Infinity);
    assert.equal(sumOf([]), 0);
    assert.equal(meanOf([1, 1, 5, 1, 5]), 2.6);
    assert.equal(meanOf([1e308, 1e308]), 1e308);
    assert.equal(minus(172.4, 160.7), 11.7);
    assert.equal(between(0.1, 0.3, 0.5), 0.2);
    assert.deepEqual([fixed(1.005, 2), fixed(2.675, 2), fixed(-0.285 * 100, 0), fixed(4691357802475, 0)], ['1.01', '2.68', '-28', '4691357802475']);
    assert.deepEqual([tidy(3.8000000000000003), tidy(1234567890123457), tidy(null), tidy(Infinity)], [3.8, 1234567890123457, null, Infinity]);
    assert.deepEqual([0.7999999999999999, 434.99999999999994, 12345678901234.01, 12345678901234.56].map(tidy), [0.8, 435, 12345678901234.01, 12345678901234.56]);
});

test('amounts over a trillion keep their last digits in every result', async () => {
    const won = '부서,연월,금액(원)\n가,2026-01,"1,234,567,890,123"\n가,2026-02,"1,234,567,890,124"\n나,2026-01,"2,345,678,901,237"\n나,2026-02,"2,345,678,901,239"\n';
    const sum = await analyze(won, { type: 'aggregate', columns: ['부서', '금액(원)'] });
    assert.deepEqual(sum.data.display.value, ['4,691,357,802,476', '2,469,135,780,247']);
    assert.match(sum.data.factLines[0], /나 4,691,357,802,476/);
    const compared = await analyze(won, { type: 'compare', columns: ['부서', '금액(원)'], period: { column: '연월', base: '2026-01', target: '2026-02' }, sort: 'label' });
    assert.deepEqual(compared.data.display.target, ['1,234,567,890,124', '2,345,678,901,239']);
    assert.deepEqual(compared.data.display.difference, ['+1', '+2']);
    const is = (column, value) => ({ column, op: 'eq', value }), written = value => analyze(won, { type: 'check', columns: ['부서', '금액(원)'], filter: [is('연월', '2026-01')], written: [['가', value]] });
    assert.match((await written('1,234,567,890,123')).text, /같음 1개, 다름 0개/);
    const wrong = await written('1,234,567,890,125');
    assert.match(wrong.text, /같음 0개, 다름 1개/, 'one won too much is a difference');
    assert.match(wrong.text, /1,234,567,890,125/);
});

test('sums keep the cents of their data, and their traces are gone', async () => {
    const usd = '부서,금액(달러)\n가,0.1\n가,0.2\n나,1000000.10\n나,-1000000\n다,115.57\n다,3100.4\n';
    const { data } = await analyze(usd, { type: 'aggregate', columns: ['부서', '금액(달러)'], sort: 'label' });
    assert.deepEqual(data.groups.map(group => group.value), [0.3, 0.1, 3215.97]);
    assert.deepEqual(data.display.value, ['0.30', '0.10', '3,215.97']);
    assert.equal(data.total, 3216.37);
    const { data: summary } = await analyze(usd, { type: 'summary', columns: ['금액(달러)'] });
    assert.equal(summary.statistics.sum, 3216.37);
    const large = await analyze('부서,금액(달러)\n가,12345678901234.55\n가,0.01\n', { type: 'aggregate', columns: ['부서', '금액(달러)'] });
    assert.deepEqual(large.data.display.value, ['12,345,678,901,234.56']);
});

test('the grand total is taken from the values, and cents tell written values apart', async () => {
    const { data } = await analyze('구분,금액\n가,10000000000000000\n가,1\n나,-10000000000000000\n', { type: 'aggregate', columns: ['구분', '금액'] });
    assert.equal(data.total, 1);
    const cents = await analyze('항목,금액\n가,100000000000000.11\n나,5\n', { type: 'check', columns: ['항목', '금액'], written: [['가', '100,000,000,000,000.12'], ['나', '5']] });
    assert.match(cents.text, /같음 1개, 다름 1개/);
});

test('a chart of sums tells the amounts in full, and its labels and its title stay rounded', async () => {
    const { content, structuredContent: chart } = await provider('부서,금액(USD)\n가,100.01\n나,150.12\n나,50.12\n').callTool('build_chart', { type: 'bar', title: '부서별',
        source: { path: 'data.csv', analysis: { type: 'aggregate', columns: ['부서', '금액(USD)'], function: 'sum' } }, series: [{ column: 'value' }] });
    assert.match(content[0].text, /최댓값: 나 200\.24 · /);
    assert.deepEqual(chart.factLines, ['최댓값: 나 200.24 · 표시 2곳 중 유효 2곳', '최솟값: 가 100.01 · 표시 2곳 중 유효 2곳']);
    assert.equal(chart.facts.series[0].max.display, '200.24');
    assert.equal(chart.titleDraft, '나 200으로 가장 큼');
    assert.match(chart.reportSnippet, /"text": \[\s*"200",\s*"100"\s*\]/);
    // A mean has more digits than its data, and keeps its rounding everywhere.
    const { structuredContent: mean } = await provider('부서,값\n가,1\n가,2\n가,2\n나,4\n').callTool('build_chart', { type: 'bar', title: '평균',
        source: { path: 'data.csv', analysis: { type: 'aggregate', columns: ['부서', '값'], function: 'mean' } }, series: [{ column: 'value' }] });
    assert.match(mean.factLines[1], /가 1\.67 · /);
});
