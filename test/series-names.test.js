import test from 'node:test';
import assert from 'node:assert/strict';
import { parseDataset, resolveChartSource } from '../src/eda.js';
import { chartFacts, factLines } from '../src/chart-facts.js';
import { unitCheckLines } from '../src/unit-check.js';
import { parseStaticChart } from '../src/static-chart.js';
import { createRequire } from 'node:module';
import Module from 'node:module';

const require = createRequire(import.meta.url);
const load = Module._load;
Module._load = function (request, ...rest) {
    if (request === 'obsidian') return { Plugin: class {}, PluginSettingTab: class {}, Setting: class {}, MarkdownRenderChild: class {}, moment: { locale: () => 'ko' }, parseYaml: require('yaml').parse, stringifyYaml: require('yaml').stringify };
    return load.call(this, request, ...rest);
};
const bundle = new Module(require.resolve('./helpers/build-plugin.js'));
bundle.filename = require.resolve('./helpers/build-plugin.js');
bundle.paths = Module._nodeModulePaths(process.cwd());
bundle._compile(require('./helpers/build-plugin.js')(), bundle.filename);
Module._load = load;

const source = { path: 'data.csv', labels: 'year' };
const args = { type: 'line', source, series: [{ column: 'memory_조원' }, { column: 'parts_조원' }] };
const data = parseDataset('year,memory_조원,parts_조원,other\n2025,10,2,5\n2026,13,4,6');

test('series names and axis titles preserve caller inputs', () => {
    for (const locale of ['ko', 'en']) {
        const resolved = resolveChartSource(data, args, locale);
        assert.deepEqual(resolved.series.map(s => s.name), ['memory_조원', 'parts_조원']);
        assert.equal(resolved.y_title, locale === 'ko' ? '값(조원)' : 'Value (조원)');
        assert.deepEqual(args.series, [{ column: 'memory_조원' }, { column: 'parts_조원' }]);
        assert.deepEqual(unitCheckLines(data, args, resolved, locale), unitCheckLines(data, args, { ...resolved, series: resolved.series.map(({ name, ...s }) => s) }, locale));
        const custom = resolveChartSource(data, { ...args, y_title: 'Custom', series: [{ column: 'memory_조원', name: 'First' }, { column: 'other', secondary: true }, { column: 'parts_조원' }] }, locale);
        assert.equal(custom.y_title, 'Custom');
        assert.equal(custom.y2_title, 'other');
        assert.equal(custom.series[0].name, 'First');
        const single = resolveChartSource(data, { ...args, series: [args.series[0]] }, locale);
        assert.equal(single.series[0].name, undefined);
        assert.equal(single.y_title, locale === 'ko' ? 'memory(조원)' : 'memory (조원)');
        const horizontal = resolveChartSource(data, { ...args, type: 'barh' }, locale);
        assert.equal(horizontal.x_title, resolved.y_title);
    }
});

test('axis units use cell units or matching suffixes', () => {
    const cells = parseDataset('year,a,b\n2025,1%,2%\n2026,3%,4%');
    assert.equal(resolveChartSource(cells, { ...args, series: [{ column: 'a' }, { column: 'b' }] }, 'en').y_title, 'Value (%)');
    assert.equal(resolveChartSource(data, { ...args, series: [{ column: 'memory_조원' }, { column: 'other' }] }, 'en').y_title, 'Value');
    const periods = parseDataset('year,exports_2026,imports_2026,exports_Q3,imports_Q3\n2025,1,2,3,4\n2026,3,4,5,6');
    for (const ending of ['2026', 'Q3']) assert.equal(resolveChartSource(periods, { ...args, series: [{ column: `exports_${ending}` }, { column: `imports_${ending}` }] }, 'ko').y_title, '값');
});

test('change facts identify the series', () => {
    const resolved = resolveChartSource(data, args, 'en');
    const facts = chartFacts(resolved, { labelColumn: 'year' });
    assert.match(factLines(facts, 'en').find(line => line.includes('2025→2026')), /^memory_조원 · /);
});

test('built charts retain the recipe, static block, and trace comparisons', async () => {
    const files = { 'data.csv': 'year,memory_조원,parts_조원\n2025,10,2\n2026,13,4' };
    const provider = bundle.exports.createAgentProvider({ manifest: { id: 'chart-hands', name: 'Chart Hands', version: 'test' }, app: { vault: {
        getAbstractFileByPath: path => ({ path, extension: path.split('.').at(-1) }),
        cachedRead: async file => files[file.path]
    } } }, 'en');
    const built = await provider.callTool('build_chart', args);
    assert.ok(!built.isError, built.content[0].text);
    assert.doesNotThrow(() => parseStaticChart(built.structuredContent.staticBlock.split('\n').slice(1, -1).join('\n')));
    files['chart.md'] = built.structuredContent.reportSnippet;
    const read = await provider.callTool('read_charts', { path: 'chart.md', chart: 1, compare: { path: 'data.csv', labels: 'year', columns: ['memory_조원', 'parts_조원'] } });
    assert.ok(!read.isError, read.content[0].text);
    assert.deepEqual(read.structuredContent.items[0].rebuild.series, args.series);
    assert.deepEqual(read.structuredContent.compare.traces.map(trace => [trace.column, trace.compared, trace.mismatchCount]), [['memory_조원', 2, 0], ['parts_조원', 2, 0]]);
});
