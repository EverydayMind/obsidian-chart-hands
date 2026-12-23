'use strict';
const assert = require('node:assert/strict');
const test = require('node:test');

const labels = Array.from({ length: 8 }, (_, i) => `Item ${i + 1}`);
const values = labels.map((_, i) => i + 1);

test('eight slices or series have eight colours, and a ninth starts again', async () => {
    const { buildChartDefinition } = await import('../src/chart-builder.js');
    const donut = buildChartDefinition({ type: 'donut', labels, series: [{ values }] });
    assert.equal(new Set(donut.data[0].marker.colors).size, 8);
    const colorOf = trace => trace.line?.color ?? trace.marker?.color;
    for (const type of ['line', 'bar', 'area']) {
        const chart = buildChartDefinition({ type, labels, series: [...labels, 'Item 9'].map(name => ({ name, values })) });
        const colors = chart.data.map(colorOf);
        assert.equal(new Set(colors.slice(0, 8)).size, 8, type);
        assert.equal(colors[8], colors[0], type);
    }
});

test('a highlighted category keeps the own colour of every series', async () => {
    const { buildChartDefinition } = await import('../src/chart-builder.js');
    const chart = buildChartDefinition({ type: 'bar', labels: ['A', 'B'], series: labels.map(name => ({ name, values: [1, 2] })), highlight: { labels: ['B'] } });
    const chosen = chart.data.map(trace => trace.marker.color[1]);
    assert.equal(new Set(chosen).size, 8);
});
