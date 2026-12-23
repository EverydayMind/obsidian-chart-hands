import assert from 'node:assert/strict';
import test from 'node:test';
import { parse, stringify } from 'yaml';
import { buildChartDefinition, findBuiltTarget, restyleChart } from '../src/chart-builder.js';
import { joinUnit } from '../src/chart-facts.js';
import { parseStaticChart, renderStaticChart } from '../src/static-chart.js';
import { createBlockImageApi } from '../src/block-image.js';
import { rebuildComment } from '../src/note-charts.js';
import buildPlugin from './helpers/build-plugin.js';
import { chartBlock } from './helpers/chart-block.js';
import { loadHarness } from './helpers/locale-harness.js';

const png = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const luma = hex => 0.2126 * parseInt(hex.slice(1, 3), 16) + 0.7152 * parseInt(hex.slice(3, 5), 16) + 0.0722 * parseInt(hex.slice(5, 7), 16);

function makeProvider(noteSource, locale) {
    const { exports } = loadHarness(buildPlugin(), locale, { parse, stringify });
    return exports.createAgentProvider({
        manifest: { id: 'chart-hands', name: 'Chart Hands', version: 'test' },
        app: {
            vault: {
                getAbstractFileByPath: path => path === 'report.md' ? { path, extension: 'md' } : null,
                cachedRead: async () => noteSource
            }
        }
    }, locale);
}

test('target edit recomputes below_target and above_target bar emphasis across styles and orientations', async () => {
    const args = {
        type: 'bar',
        style: 'report',
        title: '목표 비교',
        labels: ['A', 'B', 'C'],
        series: [{ values: [110, 70, 90] }],
        target: { value: 80 },
        highlight: { below_target: true }
    };
    const built = buildChartDefinition(args, { locale: 'ko' });
    assert.deepEqual(built.data[0].marker.color, ['#CBD5E1', '#C2410C', '#CBD5E1']);

    const replacement = findBuiltTarget(built, { type: 'bar', target: args.target }, ['']);
    const raised = restyleChart(built, { target: { value: 100 } }, 'ko', { replacement, previousStyle: 'report', highlight: args.highlight });
    assert.deepEqual(raised.data[0].marker.color, ['#CBD5E1', '#C2410C', '#C2410C']);
    assert.equal(raised.layout.shapes[0].y0, 100);
    // Input definition stays intact.
    assert.deepEqual(built.data[0].marker.color, ['#CBD5E1', '#C2410C', '#CBD5E1']);

    const raisedPrint = restyleChart(built, { style: 'print', target: { value: 100 } }, 'ko', { replacement, previousStyle: 'report', highlight: args.highlight });
    assert.deepEqual(raisedPrint.data[0].marker.color, ['#D1D5DB', '#111827', '#111827']);

    const builtPrint = buildChartDefinition({ ...args, style: 'print' }, { locale: 'ko' });
    assert.deepEqual(builtPrint.data[0].marker.color, ['#D1D5DB', '#111827', '#D1D5DB']);
    const printReplacement = findBuiltTarget(builtPrint, { type: 'bar', target: args.target }, ['']);
    const raisedFromPrint = restyleChart(builtPrint, { target: { value: 100 } }, 'ko', { replacement: printReplacement, previousStyle: 'print', highlight: args.highlight });
    assert.deepEqual(raisedFromPrint.data[0].marker.color, ['#D1D5DB', '#111827', '#111827']);

    const barh = buildChartDefinition({ ...args, type: 'barh', highlight: { above_target: true } }, { locale: 'ko' });
    assert.deepEqual(barh.data[0].marker.color, ['#C2410C', '#CBD5E1', '#C2410C']);
    const barhReplacement = findBuiltTarget(barh, { type: 'barh', target: args.target }, ['']);
    const barhRaised = restyleChart(barh, { target: { value: 100 } }, 'ko', { replacement: barhReplacement, previousStyle: 'report', highlight: { above_target: true } });
    assert.deepEqual(barhRaised.data[0].marker.color, ['#C2410C', '#CBD5E1', '#CBD5E1']);

    // Neighbouring cases: non-target highlight, multiple bar traces, or scalar color stay unchanged.
    const labelHighlight = buildChartDefinition({ ...args, highlight: { labels: ['B'] } }, { locale: 'ko' });
    const labelEdited = restyleChart(labelHighlight, { target: { value: 100 } }, 'ko', { previousStyle: 'report', highlight: { labels: ['B'] } });
    assert.deepEqual(labelEdited.data[0].marker.color, ['#CBD5E1', '#C2410C', '#CBD5E1']);

    const scalarBar = buildChartDefinition({ type: 'bar', style: 'report', labels: ['A', 'B', 'C'], series: [{ values: [110, 70, 90] }], target: { value: 80 } }, { locale: 'ko' });
    const scalarEdited = restyleChart(scalarBar, { target: { value: 100 } }, 'ko', { previousStyle: 'report', highlight: { below_target: true } });
    assert.equal(typeof scalarEdited.data[0].marker.color, 'string');

    // End-to-end from_chart with rebuild comment updates emphasis and does not warn about stale emphasis.
    const recipe = rebuildComment({
        type: 'bar',
        style: 'report',
        source: { path: 'data.csv', labels: 'name' },
        series: [{ column: 'value' }],
        target: { value: 80 },
        highlight: { below_target: true }
    });
    const noteWithRebuild = ['```plotly', recipe, JSON.stringify(built), '```'].join('\n');
    const provider = makeProvider(noteWithRebuild, 'ko');
    const result = await provider.callTool('build_chart', { from_chart: { path: 'report.md', chart: 1 }, target: { value: 100 } });
    assert.ok(!result.isError, result.content[0].text);
    const edited = parse(chartBlock(result).split('\n').slice(1, -1).join('\n'));
    assert.deepEqual(edited.data[0].marker.color, ['#CBD5E1', '#C2410C', '#C2410C']);
    assert.ok(!result.content[0].text.includes('막대 강조가 이전 목표 기준일 수 있습니다'));
});

test('from_chart warns when target changes on a bar array color without a readable rebuild comment', async () => {
    const built = buildChartDefinition({
        type: 'bar',
        style: 'report',
        title: 'Sales',
        labels: ['A', 'B', 'C'],
        series: [{ values: [110, 70, 90] }],
        target: { value: 80 },
        highlight: { below_target: true }
    }, { locale: 'en' });
    const noteNoRebuild = ['```plotly', JSON.stringify(built), '```'].join('\n');

    const koRes = await makeProvider(noteNoRebuild, 'ko').callTool('build_chart', { from_chart: { path: 'report.md', chart: 1 }, target: { value: 100 } });
    assert.ok(!koRes.isError, koRes.content[0].text);
    assert.ok(koRes.content[0].text.includes('막대 강조가 이전 목표 기준일 수 있습니다. 그림을 확인하세요.'));

    const enRes = await makeProvider(noteNoRebuild, 'en').callTool('build_chart', { from_chart: { path: 'report.md', chart: 1 }, target: { value: 100 } });
    assert.ok(!enRes.isError, enRes.content[0].text);
    assert.ok(enRes.content[0].text.includes('The bar emphasis may still follow the previous target. Check the chart.'));

    // Neighbouring case: scalar bar color without rebuild comment does not warn about bar emphasis.
    const plainBar = buildChartDefinition({ type: 'bar', style: 'report', title: 'Sales', labels: ['A', 'B'], series: [{ values: [10, 20] }] }, { locale: 'en' });
    const noteScalar = ['```plotly', JSON.stringify(plainBar), '```'].join('\n');
    const scalarRes = await makeProvider(noteScalar, 'en').callTool('build_chart', { from_chart: { path: 'report.md', chart: 1 }, target: { value: 15 } });
    assert.ok(!scalarRes.isError, scalarRes.content[0].text);
    assert.ok(!scalarRes.content[0].text.includes('The bar emphasis may still follow the previous target.'));
});

test('editing highlighted charts to print keeps emphasized bars darker for one and two series', () => {
    const single = buildChartDefinition({
        type: 'bar',
        style: 'report',
        labels: ['A', 'B', 'C'],
        series: [{ values: [110, 70, 90] }],
        target: { value: 80 },
        highlight: { below_target: true }
    }, { locale: 'en' });
    const singlePrint = restyleChart(single, { style: 'print' }, 'en');
    const [m0, hi, m2] = singlePrint.data[0].marker.color;
    assert.equal(m0, m2);
    assert.ok(luma(hi) < luma(m0), `expected ${hi} darker than ${m0}`);

    const twoSeries = buildChartDefinition({
        type: 'bar',
        style: 'report',
        labels: ['A', 'B', 'C'],
        series: [{ name: '2025', values: [10, 20, 30] }, { name: '2026', values: [15, 25, 35] }],
        highlight: { labels: ['B'] }
    }, { locale: 'en' });
    const twoPrint = restyleChart(twoSeries, { style: 'print' }, 'en');
    for (const trace of twoPrint.data) {
        const [a, b, c] = trace.marker.color;
        assert.equal(a, c);
        assert.ok(luma(b) < luma(a), `expected emphasized ${b} darker than muted ${a}`);
    }
    assert.notEqual(twoPrint.data[0].marker.color[1], twoPrint.data[1].marker.color[1]);

    // Neighbouring cases: three distinct colours and numeric colour arrays keep existing behaviour.
    const multiColor = {
        data: [
            { type: 'bar', x: ['A', 'B', 'C'], y: [1, 2, 3], marker: { color: ['#CBD5E1', '#C2410C', '#2563EB'] } },
            { type: 'scatter', mode: 'markers', x: [1, 2, 3], y: [1, 2, 3], marker: { color: [10, 20, 30] } }
        ],
        layout: {}
    };
    const multiPrint = restyleChart(multiColor, { style: 'print' }, 'en');
    assert.deepEqual(multiPrint.data[0].marker.color, ['#222222', '#555555', '#888888']);
    assert.deepEqual(multiPrint.data[1].marker.color, [10, 20, 30]);
});

test('static charts validate before encoding, keep single-$ currency rules, and respect locale and chart language', async () => {
    const caption198 = `R&D ${'a'.repeat(194)}`;
    assert.equal(caption198.length, 198);
    const chart = parseStaticChart(JSON.stringify({
        type: 'bar',
        title: 'Revenue',
        labels: ['Q1', 'Q2'],
        series: [{ values: [1.5, 2.5] }],
        unit: 'US$ million',
        caption: caption198,
        target: { value: 1.8 }
    }));
    assert.equal(chart.data[0].text[0], 'US$1.5 million');
    assert.equal(chart.layout.annotations.find(a => a.text.startsWith('R&amp;D')).text, `R&amp;D ${'a'.repeat(194)}`);
    assert.equal(chart.layout.annotations.find(a => a.text.startsWith('Target')).text, 'Target US$1.8 million');

    const bn = parseStaticChart(JSON.stringify({
        type: 'bar',
        title: 'Sales',
        labels: ['A', 'B'],
        series: [{ values: [1.5, 2] }],
        unit: '$bn'
    }));
    assert.deepEqual(bn.data[0].text, ['$1.5bn', '$2.0bn']);

    const indicator = parseStaticChart(JSON.stringify({
        type: 'indicator',
        title: 'Price',
        series: [{ values: [5] }],
        unit: '$'
    }));
    assert.equal(indicator.data[0].number.prefix, '$');
    assert.equal(indicator.data[0].number.suffix, undefined);

    const scaledIndicator = parseStaticChart(JSON.stringify({
        type: 'indicator',
        title: 'Cap',
        series: [{ values: [1.5] }],
        unit: '$bn'
    }));
    assert.equal(scaledIndicator.data[0].number.prefix, '$');
    assert.equal(scaledIndicator.data[0].number.suffix, 'bn');

    // Neighbouring cases: length limits, 2+ $ and HTML chars in unit, and joinUnit without &#36; special case.
    assert.throws(() => parseStaticChart(JSON.stringify({ type: 'bar', labels: ['A'], series: [{ values: [1] }], unit: '1234567890123' })));
    assert.throws(() => parseStaticChart(JSON.stringify({ type: 'bar', labels: ['A'], series: [{ values: [1] }], caption: 'a'.repeat(201) })));
    const twoDollar = parseStaticChart(JSON.stringify({ type: 'bar', labels: ['A'], series: [{ values: [5] }], unit: '$x$' }));
    assert.equal(twoDollar.data[0].text[0], '5&#36;x&#36;');
    const htmlUnit = parseStaticChart(JSON.stringify({ type: 'bar', labels: ['A'], series: [{ values: [5] }], unit: 'A&B<1>' }));
    assert.equal(htmlUnit.data[0].text[0], '5A&amp;B&lt;1&gt;');
    assert.equal(joinUnit(5, '$'), '$5');
    assert.equal(joinUnit(1.5, '$bn'), '$1.5bn');
    assert.equal(joinUnit(1.5, 'US$ million'), 'US$1.5 million');
    assert.equal(joinUnit(1.5, 'USD'), '1.5 USD');
    assert.equal(joinUnit(1.5, '억원'), '1.5억원');
    assert.equal(joinUnit(5, '&#36;'), '5&#36;');

    // Untitled static chart follows passed locale in parseStaticChart, renderStaticChart, and createBlockImageApi.
    const untitled = JSON.stringify({ type: 'bar', labels: ['A', 'B'], series: [{ values: [1, 2] }], target: { value: 1.8 } });
    assert.equal(parseStaticChart(untitled, { locale: 'en' }).layout.annotations[0].text, 'Target 1.8');
    assert.equal(parseStaticChart(untitled).layout.annotations[0].text, '목표 1.8');

    let seenLayout;
    const document = {
        body: { appendChild() {} },
        defaultView: { setTimeout, clearTimeout, atob: value => Buffer.from(value, 'base64').toString('binary') },
        createElement: () => ({ style: {}, remove() {} })
    };
    const plotly = {
        newPlot: async (_container, _data, layout) => { seenLayout = layout; },
        toImage: async () => `data:image/png;base64,${png.toString('base64')}`,
        purge() {}
    };
    await renderStaticChart(untitled, { document, loadPlotly: async () => plotly, locale: 'en' });
    assert.equal(seenLayout.annotations[0].text, 'Target 1.8');

    const blockImage = createBlockImageApi({ parseChartYaml: parse, parseStaticChart, getLocale: () => 'en', document, loadPlotly: async () => plotly });
    await blockImage.render('chart-hands-static', untitled);
    assert.equal(seenLayout.annotations[0].text, 'Target 1.8');
});

test('default target labels follow chart language in buildChartDefinition and restyleChart while keeping findBuiltTarget bilingual', () => {
    const enInKoApp = buildChartDefinition({
        type: 'bar',
        title: 'Quarterly Sales',
        labels: ['Q1', 'Q2'],
        series: [{ values: [1, 2] }],
        target: { value: 1.8 }
    }, { locale: 'ko' });
    assert.equal(enInKoApp.layout.annotations[0].text, 'Target 1.8');
    assert.deepEqual(findBuiltTarget(enInKoApp, { type: 'bar', target: { value: 1.8 } }, ['']), { shapeIndex: 0, annotationIndex: 0, unit: '' });

    const koInEnApp = buildChartDefinition({
        type: 'bar',
        title: '분기 매출',
        labels: ['Q1', 'Q2'],
        series: [{ values: [1, 2] }],
        target: { value: 1.8 }
    }, { locale: 'en' });
    assert.equal(koInEnApp.layout.annotations[0].text, '목표 1.8');
    assert.deepEqual(findBuiltTarget(koInEnApp, { type: 'bar', target: { value: 1.8 } }, ['']), { shapeIndex: 0, annotationIndex: 0, unit: '' });

    // restyleChart decides language from definition title, axis titles, and trace names.
    const restyledEn = restyleChart({
        data: [{ type: 'bar', name: 'Sales', x: ['Q1', 'Q2'], y: [1, 2] }],
        layout: { title: { text: 'Quarterly Sales' } }
    }, { target: { value: 1.8 } }, 'ko');
    assert.equal(restyledEn.layout.annotations[0].text, 'Target 1.8');

    const restyledKoByAxis = restyleChart({
        data: [{ type: 'bar', x: ['Q1', 'Q2'], y: [1, 2] }],
        layout: { title: { text: '2026' }, yaxis: { title: { text: '매출' } } }
    }, { target: { value: 1.8 } }, 'en');
    assert.equal(restyledKoByAxis.layout.annotations[0].text, '목표 1.8');

    const restyledKoByTrace = restyleChart({
        data: [{ type: 'bar', name: '실적', x: ['Q1', 'Q2'], y: [1, 2] }],
        layout: { title: { text: '2026' } }
    }, { target: { value: 1.8 } }, 'en');
    assert.equal(restyledKoByTrace.layout.annotations[0].text, '목표 1.8');

    // Neighbouring case: explicit target.label is untouched.
    const customLabel = buildChartDefinition({
        type: 'bar',
        title: 'Quarterly Sales',
        labels: ['Q1', 'Q2'],
        series: [{ values: [1, 2] }],
        target: { value: 1.8, label: '기준' }
    }, { locale: 'ko' });
    assert.equal(customLabel.layout.annotations[0].text, '기준');
});

test('waterfall charts display their unit on the value axis while bar charts with unit labels stay unchanged', () => {
    const waterfall = buildChartDefinition({
        type: 'waterfall',
        labels: ['가', '나'],
        series: [{ values: [10, -3] }],
        unit: '억원',
        style: 'report',
        title: '증감'
    }, { locale: 'ko' });
    assert.equal(waterfall.layout.yaxis.title.text, '단위: 억원');

    const enWaterfall = buildChartDefinition({
        type: 'waterfall',
        labels: ['Start', 'Delta'],
        series: [{ values: [10, -3] }],
        unit: 'USD',
        style: 'report',
        title: 'Bridge'
    }, { locale: 'en' });
    assert.equal(enWaterfall.layout.yaxis.title.text, 'USD');

    // Neighbouring cases: unit already in bar text, in title parentheses, or explicit y_title.
    const barWithUnit = buildChartDefinition({
        type: 'bar',
        labels: ['가', '나'],
        series: [{ values: [10, 20] }],
        unit: '억원',
        style: 'report',
        title: '매출'
    }, { locale: 'ko' });
    assert.equal(barWithUnit.layout.yaxis.title, undefined);

    const titledWaterfall = buildChartDefinition({
        type: 'waterfall',
        labels: ['가', '나'],
        series: [{ values: [10, -3] }],
        unit: '억원',
        style: 'report',
        title: '증감 (억원)'
    }, { locale: 'ko' });
    assert.equal(titledWaterfall.layout.yaxis.title, undefined);

    const explicitAxis = buildChartDefinition({
        type: 'waterfall',
        labels: ['가', '나'],
        series: [{ values: [10, -3] }],
        unit: '억원',
        style: 'report',
        title: '증감',
        y_title: '금액'
    }, { locale: 'ko' });
    assert.equal(explicitAxis.layout.yaxis.title.text, '금액');
});

test('when one bar trace value label overflows, value labels are removed from all bar traces', () => {
    const labels = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'];
    const crowded = buildChartDefinition({
        type: 'bar',
        style: 'report',
        labels,
        series: [
            { name: 'Short', values: labels.map(() => 50) },
            { name: 'Long', values: labels.map(() => 123456) }
        ],
        highlight: { labels: ['A', 'B'] }
    }, { locale: 'en' });
    for (const trace of crowded.data) {
        for (const key of ['text', 'texttemplate', 'textposition', 'cliponaxis']) {
            assert.equal(trace[key], undefined);
        }
    }

    // Neighbouring case: when both series fit, both keep their highlighted value labels.
    const roomy = buildChartDefinition({
        type: 'bar',
        style: 'report',
        labels: ['A', 'B', 'C'],
        series: [
            { name: 'Short', values: [50, 50, 50] },
            { name: 'Long', values: [123456, 123456, 123456] }
        ],
        highlight: { labels: ['A'] }
    }, { locale: 'en' });
    assert.deepEqual(roomy.data[0].text, ['50', '', '']);
    assert.deepEqual(roomy.data[1].text, ['123,456', '', '']);
    assert.equal(roomy.data[0].texttemplate, '%{text}');
    assert.equal(roomy.data[1].texttemplate, '%{text}');
});
