import test from 'node:test';
import assert from 'node:assert/strict';
import { parseStaticChart, renderStaticChart } from '../src/static-chart.js';

const png = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

function mockEnv() {
    const containers = [];
    const seen = {};
    const document = {
        body: { appendChild() {} },
        defaultView: {
            setTimeout,
            clearTimeout,
            atob: value => Buffer.from(value, 'base64').toString('binary')
        },
        createElement: () => {
            const el = { style: {}, remove() {} };
            containers.push(el);
            return el;
        }
    };
    const plotly = {
        newPlot: async (container, data, layout, config) => {
            seen.containerStyle = { ...container.style };
            seen.data = data;
            seen.layout = layout;
            seen.config = config;
        },
        toImage: async (_container, options) => {
            seen.imageOptions = options;
            return `data:image/png;base64,${png.toString('base64')}`;
        },
        purge() {}
    };
    return { document, plotly, seen };
}

test('renderStaticChart lays out at 700x420, exports with scale 10/7, and returns 1000x600', async () => {
    const { document, plotly, seen } = mockEnv();
    const source = JSON.stringify({ type: 'bar', labels: ['A', 'B'], series: [{ values: [1, 2] }] });
    const result = await renderStaticChart(source, { document, loadPlotly: async () => plotly });
    assert.equal(seen.containerStyle.width, '700px');
    assert.equal(seen.containerStyle.height, '420px');
    assert.equal(seen.layout.width, 700);
    assert.equal(seen.layout.height, 420);
    assert.deepEqual(seen.imageOptions, { format: 'png', width: 700, height: 420, scale: 10 / 7 });
    assert.equal(result.width, 1000);
    assert.equal(result.height, 600);
    assert.deepEqual(result.bytes, Uint8Array.from(png));
});

test('range slider stays in parseStaticChart but is omitted from the rendered static image', async () => {
    const source = JSON.stringify({ type: 'line', labels: ['Q1', 'Q2', 'Q3'], series: [{ values: [1, 2, 3] }], range_slider: true });
    const parsed = parseStaticChart(source);
    assert.deepEqual(parsed.layout.xaxis.rangeslider, { visible: true });

    const { document, plotly, seen } = mockEnv();
    await renderStaticChart(source, { document, loadPlotly: async () => plotly });
    assert.equal(Object.hasOwn(seen.layout.xaxis, 'rangeslider'), false);
});

test('parseStaticChart allows up to 30 heatmap rows and keeps 12 series for other types', () => {
    const rows = count => Array.from({ length: count }, (_, i) => ({ name: `R${i + 1}`, values: [1, 2] }));
    const heatmap30 = JSON.stringify({ type: 'heatmap', labels: ['C1', 'C2'], series: rows(30) });
    const heatmap31 = JSON.stringify({ type: 'heatmap', labels: ['C1', 'C2'], series: rows(31) });
    const bar12 = JSON.stringify({ type: 'bar', labels: ['C1', 'C2'], series: rows(12) });
    const bar13 = JSON.stringify({ type: 'bar', labels: ['C1', 'C2'], series: rows(13) });

    assert.equal(parseStaticChart(heatmap30).data[0].z.length, 30);
    assert.throws(() => parseStaticChart(heatmap31), /Invalid or unsupported/);
    assert.equal(parseStaticChart(bar12).data.length, 12);
    assert.throws(() => parseStaticChart(bar13), /Invalid or unsupported/);
});
