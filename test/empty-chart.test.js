import assert from 'node:assert/strict';
import test from 'node:test';
import { emptyChart, emptyChartMessage, staticChartHint, toolArgumentHint } from '../src/empty-chart.js';
import { SMALLEST_TRACES } from './helpers/smallest-traces.js';

test('the smallest normal chart of every trace type has something to draw', () => {
    for (const [type, trace] of Object.entries(SMALLEST_TRACES)) assert.equal(emptyChart({ data: [{ type, ...trace }] }), false, type);
    const others = [
        { y: [1, 2] }, { x: [1, 2] }, { y: [null, 0] }, { y: [false] }, { type: 'bar', x: ['A', 'B'] },
        { type: 'treemap', labels: ['A'] }, { type: 'sunburst', ids: ['A'] }, { type: 'pie', labels: ['A', 'A', 'B'] },
        { type: 'indicator', value: 0 }, { type: 'table', header: { values: ['A'] } }, { type: 'scattergl', y: [1] },
        { type: 'choropleth', locations: ['KOR'], z: [1] }, { type: 'scattergeo', lat: [37], lon: [127] },
        { type: 'splom', dimensions: [{ values: [1] }] }, { x: { dtype: 'i1', bdata: 'AA==' } }
    ];
    for (const trace of others) assert.equal(emptyChart({ data: [trace] }), false, JSON.stringify(trace));
});

test('a chart without any value is empty', () => {
    const empty = [
        {}, { type: 'bar' }, { type: 'bar', x: [], y: [] }, { type: 'bar', x: ['A'], y: [null] }, { x: [''], y: [1] }, { y: [null, ['']] },
        { type: 'pie', values: [], labels: [] }, { type: 'heatmap', z: [[null, null]] }, { type: 'indicator' }, { type: 'indicator', value: null },
        { type: 'sankey', node: { label: ['A', 'B'] } }, { type: 'sankey', node: { label: ['A'] }, link: { source: [0], target: [1] } },
        { type: 'table', cells: { fill: { color: 'red' } } }, { type: 'parcats', dimensions: [{ label: 'A' }] }, { type: 'box', name: 'A' },
        { type: 'bar', source: { path: 'data.csv' }, series: [{ column: 'value' }] }
    ];
    for (const trace of empty) assert.equal(emptyChart({ data: [trace] }), true, JSON.stringify(trace));
    assert.equal(emptyChart({ data: [{}, { y: [null] }] }), true);
    assert.equal(emptyChart({ data: [{}], layout: { annotations: [{ text: 'Source' }] } }), true);
});

test('one trace with values, a shape, or anything unclear is enough', () => {
    assert.equal(emptyChart({ data: [{ name: 'legend only', y: [null] }, { y: [1] }] }), false);
    assert.equal(emptyChart({ data: [{}], layout: { shapes: [{ type: 'line' }] } }), false);
    assert.equal(emptyChart({ data: [{ y: Array(30000).fill(null) }] }), false);
    const loop = []; loop.push(loop);
    assert.equal(emptyChart({ data: [{ y: loop }] }), false);
    for (const chart of [undefined, null, {}, { data: [] }, { data: 'x' }, { data: [null] }]) assert.equal(emptyChart(chart), false);
});

test('tool arguments in a block name the tool to call, within the length the image API keeps', () => {
    for (const [locale, call] of [['ko', /build_chart를 불러/], ['en', /Call build_chart/]]) {
        const block = { data: [{ type: 'bar', source: { path: 'data.csv' }, series: [{ column: 'value' }] }] };
        assert.match(emptyChartMessage(block, locale), call);
        assert.ok(emptyChartMessage(block, locale).length <= 200);
        assert.doesNotMatch(emptyChartMessage({ data: [{}] }, locale), call);
        assert.match(toolArgumentHint({ source: {}, data: [] }, locale), call);
        assert.equal(toolArgumentHint({ data: [{ source: 'text', y: [1] }] }, locale), '');
        assert.match(staticChartHint('{"type":"bar","source":{"path":"data.csv"}}', locale), call);
        assert.match(staticChartHint('{"type":"bar","series":[{"column":"value"}]}', locale), call);
        for (const source of ['{}', 'null', '[]', '{"series":[{"values":[1]}]}', '{"series":[null]}', '{"labels":["a"],"series":[{"values":[1]}]}']) assert.equal(staticChartHint(source, locale), '');
    }
});
