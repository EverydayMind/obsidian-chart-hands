import assert from 'node:assert/strict';
import test from 'node:test';
import { parse, stringify } from 'yaml';
import { buildChartDefinition, findBuiltTarget, restyleChart } from '../src/chart-builder.js';
import { chartDisplay } from '../src/chart-facts.js';
import { isKoreanChart } from '../src/chart-look.js';
import { rebuildComment } from '../src/note-charts.js';
import buildPlugin from './helpers/build-plugin.js';
import { chartBlock } from './helpers/chart-block.js';
import { loadHarness } from './helpers/locale-harness.js';

const base = { type: 'bar', labels: ['A', 'B', 'C'], series: [{ name: 'First', values: [1, 3, 9] }] };
const build = (args = {}, locale = 'en') => buildChartDefinition({ ...base, ...args }, { locale });

test('title placement, margins and standoff follow the chart style', () => {
    const args = { title: 'Report', x_title: 'Period', y_title: 'Amount' };
    const clean = build(args).layout;
    assert.equal(clean.title.font.size, 17);
    assert.equal(clean.title.y, 0.965);
    assert.equal(clean.title.yanchor, 'top');
    assert.equal(clean.title.yref, 'container');
    assert.equal(clean.margin.t, 60);
    assert.equal(clean.xaxis.title.standoff, 12);
    assert.equal(clean.yaxis.title.standoff, 10);
    assert.equal(build().layout.margin.t, 24);
    const series = [...base.series, { name: 'Second', values: [1, 2, 3], secondary: true }];
    const slides = build({ ...args, style: 'slides', y2_title: 'Plan', series }).layout;
    assert.equal(slides.title.font.size, 22);
    assert.equal(slides.title.font.color, clean.title.font.color);
    assert.equal(slides.title.x, 0);
    assert.equal(slides.title.xanchor, 'left');
    assert.equal(slides.title.pad.l, 8);
    assert.equal(slides.yaxis2.title.standoff, 10);
    assert.equal(slides.margin.t, 84);
    assert.deepEqual(build({ ...args, style: 'plain' }).layout, { title: { text: 'Report' }, xaxis: { title: { text: 'Period' } }, yaxis: { title: { text: 'Amount' } } });
    for (const type of ['treemap', 'sunburst', 'indicator']) {
        const definition = buildChartDefinition({ type, title: 'Title', labels: ['A'], parents: [''], series: [{ values: [1] }], ...(type === 'indicator' ? { parents: undefined } : {}) });
        assert.equal(definition.layout.margin.t, 70);
        assert.equal(definition.layout.title.font.size, 17);
    }
});

test('wide legends reserve extra rows and horizontal bars list series from the top', () => {
    const names = Array.from({ length: 9 }, (_, i) => `A long series name for this report ${i}`);
    const series = names.map(name => ({ name, values: [1, 2, 3] }));
    assert.equal(build({ series, title: 'Report' }).layout.margin.t, 164);
    assert.equal(build({ series, title: 'Report', style: 'slides' }).layout.margin.t, 276);
    assert.equal(build({ series, type: 'box', title: 'Report' }).layout.margin.t, 60);
    assert.equal(build({ series, type: 'barh' }).layout.legend.traceorder, 'reversed');
    const values = names.map(() => 1);
    for (const type of ['pie', 'donut']) assert.equal(build({ type, labels: names, series: [{ values }], title: 'Report' }).layout.margin.t, 164);
});

test('targets use the clearer end, including stacked bars, and old and new anchors are recognized', () => {
    const target = { value: 10 };
    const left = build({ target });
    const right = build({ target, series: [{ values: [9, 3, 1] }] });
    assert.deepEqual([left.layout.annotations[0].x, left.layout.annotations[0].xanchor], [0, 'left']);
    assert.deepEqual([right.layout.annotations[0].x, right.layout.annotations[0].xanchor], [1, 'right']);
    assert.equal(build({ target, style: 'plain' }).layout.annotations[0].x, 1);
    assert.equal(build({ target, type: 'barh' }).layout.annotations[0].x, 10);
    const series = [{ values: [4, 3, 3] }, { values: [4, 3, 4] }];
    assert.equal(build({ target, series }).layout.annotations[0].x, 1);
    assert.equal(build({ target, series, stacked: true }).layout.annotations[0].x, 1);
    const stackedLeft = [{ values: [4, 3, 4] }, { values: [3, 3, 4] }];
    assert.equal(build({ target, series: stackedLeft }).layout.annotations[0].x, 1);
    assert.equal(build({ target, series: stackedLeft, stacked: true }).layout.annotations[0].x, 0);
    assert.equal(build({ target, type: 'line' }).layout.annotations[0].x, 0);
    for (const definition of [left, right, build({ target, style: 'print' })]) {
        assert.deepEqual(findBuiltTarget(definition, { type: 'bar', target }, ['%', '']), { shapeIndex: 0, annotationIndex: 0, unit: '' });
    }
    const secondary = [{ values: [9, 3, 1] }, { values: [1, 3, 9], secondary: true }];
    const onY2 = { value: 10, series: 1 };
    const dual = build({ series: secondary, target: onY2, unit: '%' });
    assert.equal(dual.layout.annotations[0].x, 0);
    assert.deepEqual(findBuiltTarget(dual, { type: 'bar', target: onY2 }, ['%']), { shapeIndex: 0, annotationIndex: 0, unit: '%' });
});

test('highlighted bars reuse display strings and suppress unchosen and missing values', () => {
    const series = [{ values: [1, 2.25, 3] }, { values: [5, null, 7] }, { kind: 'line', values: [1, 2, 3] }];
    const args = { ...base, type: 'combo', series: series.map((entry, i) => ({ kind: i < 2 ? 'bar' : 'line', ...entry })), highlight: { labels: ['B', 'C'] }, unit: '%' };
    const displays = chartDisplay(args);
    const { data } = buildChartDefinition(args);
    assert.deepEqual(data[0].text, ['', ...displays[0].strings.slice(1)]);
    assert.deepEqual(data[1].text, ['', '', displays[1].strings[2]]);
    assert.equal(data[0].texttemplate, '%{text}');
    assert.equal(data[0].textposition, 'outside');
    assert.equal(data[0].cliponaxis, false);
    assert.equal(data[2].text, undefined);
    for (const options of [{ stacked: true }, { style: 'plain' }]) {
        assert.equal(buildChartDefinition({ ...args, ...options }).data[0].text, undefined);
    }
});

test('dense bars drop crowded values, while horizontal labels shrink to fit rows', () => {
    const labels = (count) => Array.from({ length: count }, (_, i) => `${2024 + Math.floor(i / 12)}-${String(i % 12 + 1).padStart(2, '0')}`);
    const dense = build({ labels: labels(36), series: [{ values: labels(36).map((_, i) => 1000 + i) }], unit: 'USD' });
    for (const key of ['text', 'texttemplate', 'textposition', 'cliponaxis']) assert.equal(dense.data[0][key], undefined);
    assert.deepEqual(dense.layout.yaxis.title, { text: 'USD', standoff: 10 });
    for (const [count, size] of [[24, 10], [30, 8]]) {
        const names = labels(count);
        const barh = build({ type: 'barh', labels: names, series: [{ values: names.map(() => 1) }] });
        assert.deepEqual(barh.layout.yaxis.tickfont, { size });
        assert.deepEqual(barh.data[0].textfont, { size });
        assert.equal(barh.layout.yaxis.tickmode, 'linear');
        assert.equal(barh.layout.yaxis.tick0, 0);
        assert.equal(barh.layout.yaxis.dtick, 1);
    }
    const series = labels(30).map(name => ({ name, values: [1, 2, 3] }));
    const heatmap = build({ type: 'heatmap', series, caption: 'Source' });
    assert.deepEqual(heatmap.layout.yaxis.tickfont, { size: 8 });
    assert.equal(heatmap.layout.yaxis.dtick, 1);
    assert.equal(build({ type: 'heatmap', series: [...series, { name: 'Extra', values: [1, 2, 3] }], caption: 'Source', title: 'Report' }).layout.yaxis.dtick, undefined);
});

test('units appear on the value axis when labels, a title or a secondary axis do not convey them', () => {
    const line = { type: 'line', unit: 'USD' };
    assert.deepEqual(build(line, 'ko').layout.yaxis.title, { text: '단위: USD', standoff: 10 });
    assert.deepEqual(build({ ...line, title: 'Sales' }, 'ko').layout.yaxis.title, { text: 'USD', standoff: 10 });
    assert.deepEqual(build(line).layout.yaxis.title, { text: 'USD', standoff: 10 });
    assert.deepEqual(build({ ...line, title: '매출' }).layout.yaxis.title, { text: '단위: USD', standoff: 10 });
    for (const key of ['title', 'x_title', 'y_title', 'y2_title', 'unit']) assert.equal(isKoreanChart({ [key]: '매출' }), true);
    assert.equal(isKoreanChart({ series: [{ name: '매출' }] }), true);
    assert.equal(isKoreanChart({ labels: ['매출'] }), false);
    assert.equal(build({ unit: 'USD' }).layout.yaxis.title, undefined);
    assert.equal(build({ ...line, title: 'Sales (USD)' }).layout.yaxis.title, undefined);
    assert.equal(build({ ...line, series: [{ name: 'Sales［USD］', values: [1, 2, 3] }] }).layout.yaxis.title, undefined);
    assert.equal(build({ ...line, series: [{ values: [1, 2, 3], secondary: true }] }).layout.yaxis.title, undefined);
    assert.equal(build({ ...line, y_title: 'Revenue' }).layout.yaxis.title.text, 'Revenue');
    assert.equal(build({ ...line, style: 'plain' }).layout.yaxis.title, undefined);
    const series = [...base.series, { values: [4, 5, 6] }];
    assert.deepEqual(build({ type: 'barh', series, unit: 'USD' }).layout.xaxis.title, { text: 'USD', standoff: 12 });
});

test('restyle applies the new layout and target position to a definition with old builder settings', () => {
    const target = { value: 10 };
    const data = [
        { type: 'bar', name: 'First', x: ['2025-01', '2025-02', '2025-03'], y: [4, 3, 4] },
        { type: 'bar', name: 'Second', x: ['2025-01', '2025-02', '2025-03'], y: [3, 3, 4] },
        { type: 'bar', name: 'Hidden', x: ['2025-01', '2025-02', '2025-03'], y: [0, 0, 0], showlegend: false }
    ];
    const old = build({ style: 'plain', target });
    old.data = data;
    Object.assign(old.layout, { title: { text: 'Old', font: { size: 20 } }, margin: { t: 90 }, xaxis: { title: { text: 'Month' } }, barmode: 'stack', legend: { orientation: 'h', y: 1.02, yanchor: 'bottom' } });
    const replacement = findBuiltTarget(old, { type: 'bar', target }, ['']);
    const styled = restyleChart(old, { style: 'report' }, 'en', { replacement });
    assert.deepEqual(styled.data, data);
    assert.equal(styled.layout.title.font.size, 17);
    assert.equal(styled.layout.title.yref, 'container');
    assert.equal(styled.layout.margin.t, 84);
    assert.equal(styled.layout.xaxis.title.standoff, 12);
    assert.equal(styled.layout.xaxis.tickformat, '%b\n%Y');
    assert.equal(styled.layout.annotations[0].x, 0);
    assert.equal(restyleChart(old, { style: 'report', target }, 'en', { replacement }).layout.annotations[0].x, 0);
    assert.equal(old.layout.annotations[0].x, 1);
    for (const [key, value] of Object.entries({ type: 'category', range: [0, 1], tickformat: 'd', dtick: 2, tick0: 1, tickvals: [1, 2], tickmode: 'array' })) {
        const axis = { [key]: value };
        const result = restyleChart({ data, layout: { xaxis: axis } }, { style: 'report' }, 'en');
        assert.deepEqual(result.layout.xaxis[key], value);
        assert.equal(result.layout.xaxis.type, axis.type);
        assert.deepEqual(Object.keys(axis), [key]);
    }
    const hidden = data.map(trace => ({ ...trace, showlegend: false }));
    assert.equal(restyleChart({ data: hidden, layout: old.layout }, { style: 'report' }, 'en').layout.margin.t, 60);
    for (const legend of [undefined, { orientation: 'h' }, { orientation: 'h', y: -0.2 }, { y: 1 }]) {
        assert.equal(restyleChart({ data, layout: { ...old.layout, legend } }, { style: 'report' }, 'en').layout.margin.t, 60);
    }
    const line = { type: 'scatter', mode: 'lines', x: data[0].x, y: data[0].y };
    assert.equal(restyleChart({ data: [line] }, { style: 'slides', title: '월별 보고서' }, 'en').layout.xaxis.tickformat, '%-m월\n%Y년');
    assert.equal(restyleChart({ data: [{ ...line, mode: 'markers' }] }, { style: 'report' }, 'en').layout.xaxis.type, undefined);
    assert.equal(restyleChart({ data: [line, { ...line, x: ['2024-12', ...line.x], y: [1, 2, 3, 4] }] }, { style: 'report' }, 'en').layout.xaxis.type, undefined);
});

test('an edit without a style leaves the look alone, except for the room a first title needs', () => {
    const layout = { title: { text: 'Old', x: 0.5, font: { size: 24 } }, margin: { t: 40, l: 90 }, xaxis: { title: { text: 'Month' } }, legend: { orientation: 'h', y: 1.02 } };
    const data = [{ type: 'bar', name: 'A', x: ['2025-01', '2025-02'], y: [1, 2] }, { type: 'bar', name: 'B', x: ['2025-01', '2025-02'], y: [2, 1] }];
    assert.deepEqual(restyleChart({ data, layout }, { title: 'New' }, 'en').layout, { ...layout, title: { ...layout.title, text: 'New' } });
    assert.deepEqual(restyleChart({ data, layout }, { target: { value: 2 } }, 'en').layout.margin, layout.margin);
    for (const style of [undefined, 'report', 'slides']) {
        for (const series of [base.series, [...base.series, { name: 'Second', values: [2, 3, 4] }]]) {
            const untitled = build({ series, ...(style ? { style } : {}) });
            const titled = build({ series, title: 'New', ...(style ? { style } : {}) });
            const edited = restyleChart(untitled, { title: 'New' }, 'en', { previousStyle: style }).layout;
            assert.deepEqual(edited.margin, titled.layout.margin);
            assert.equal(edited.title.y, titled.layout.title.y);
            assert.equal(edited.title.font.size, titled.layout.title.font.size);
        }
    }
    const roomy = { data, layout: { margin: { t: 150 } } };
    assert.deepEqual(restyleChart(roomy, { title: 'New' }, 'en').layout, { margin: { t: 150 }, title: { text: 'New' } });
    assert.deepEqual(restyleChart({ data }, { title: 'New' }, 'en').layout, { title: { text: 'New' } });
});

test('style-only note edits move the saved target without replacing its text or shape', async () => {
    const target = { value: 10, label: 'Goal' };
    const old = build({ style: 'plain', target });
    const recipe = rebuildComment({ type: 'bar', target, source: { path: 'source.csv', labels: 'label' }, series: [{ column: 'value' }] });
    const source = ['```plotly', recipe, JSON.stringify(old), '```'].join('\n');
    const { exports } = loadHarness(buildPlugin(), 'en', { parse, stringify });
    const provider = exports.createAgentProvider({
        manifest: { id: 'chart-hands', name: 'Chart Hands', version: 'test' },
        app: { vault: {
            getAbstractFileByPath: path => path === 'report.md' ? { path, extension: 'md' } : null,
            cachedRead: async () => source
        } }
    }, 'en');
    const result = await provider.callTool('build_chart', { from_chart: { path: 'report.md', chart: 1 }, style: 'report' });
    assert.ok(!result.isError, result.content[0].text);
    const { layout } = parse(chartBlock(result).split('\n').slice(1, -1).join('\n'));
    assert.deepEqual(layout.shapes, old.layout.shapes);
    assert.deepEqual(layout.annotations, [{ ...old.layout.annotations[0], x: 0, xanchor: 'left' }]);
});
