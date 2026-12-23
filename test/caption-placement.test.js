import test from 'node:test';
import assert from 'node:assert/strict';
import { captionIndices, captionPlacer, captionTarget, measure, placeCaptions } from '../src/caption-placement.js';
import { renderStaticChart } from '../src/static-chart.js';

const caption = { xref: 'paper', yref: 'paper', x: 0, y: -0.2, xanchor: 'left', yanchor: 'top', showarrow: false, font: { size: 11, color: '#6B7280' } };
const source = captionText => JSON.stringify({ type: 'bar', labels: ['A'], series: [{ values: [1] }], ...(captionText ? { caption: captionText } : {}) });
const png = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

function plotFixture(layout = { annotations: [{ ...caption }], margin: { b: 20 } }) {
    const element = (top, bottom) => ({ getBoundingClientRect: () => ({ top, bottom, width: 100, height: bottom - top }), ownerDocument: { defaultView: { getComputedStyle: () => ({}) } } });
    const svg = element(0, 225);
    const annotation = Object.assign(element(200, 210), { contains: () => false });
    const title = Object.assign(element(190, 211), { closest: () => null });
    return { layout, _fullLayout: { height: 450, _size: { t: 90, h: 270 }, margin: { b: 20 } },
        querySelector: selector => selector === '.svg-container > .main-svg' ? svg : selector === '.infolayer .annotation[data-index="0"]' ? annotation : null,
        querySelectorAll: () => [title] };
}

test('caption selection and placement computation', () => {
    assert.deepEqual(captionIndices({ annotations: [{}, caption, { ...caption, y: 0 }] }), [1]);
    assert.deepEqual(captionTarget(360, [377, 422], 17, 30), { yshift: -70, margin: 93 });
    assert.deepEqual(captionTarget(360, [], 17, 100), { yshift: -8, margin: 100 });
});

test('a caption moved down or up by hand is still the caption, one inside the plot is not', () => {
    const caption = y => ({ xref: 'paper', yref: 'paper', x: 0, y, xanchor: 'left', yanchor: 'top', showarrow: false, text: 'Source: a.csv', font: { size: 11, color: '#6B7280' } });
    assert.deepEqual(captionIndices({ annotations: [caption(-0.2), caption(-0.22), caption(-0.35), caption(0), caption(0.5), caption(-1.5), caption('-0.2'), caption(undefined)] }), [0, 1, 2]);
});

test('measurement includes rendered text below the plot and excludes caption and hover text', () => {
    const gd = plotFixture();
    const element = (bottom, options = {}) => ({
        getBoundingClientRect: () => ({ bottom, width: 100, height: 10 }),
        closest: selector => selector === '.hoverlayer' && options.hover ? {} : null,
        ownerDocument: { defaultView: { getComputedStyle: () => ({}) } }
    });
    const slice = element(220), captionText = element(240), hoverText = element(250, { hover: true }), legend = element(150);
    const annotation = { ...element(210), contains: child => child === captionText };
    const originalQuery = gd.querySelector;
    gd.querySelector = selector => selector === '.infolayer .annotation[data-index="3"]' ? annotation : originalQuery(selector);
    gd.querySelectorAll = () => [slice, captionText, hoverText, legend];
    assert.deepEqual(measure(gd, [3]), { yshift: -88, margin: 114 });
    gd.querySelectorAll = () => [legend];
    assert.deepEqual(measure(gd, [3]), { yshift: -8, margin: 34 });
});

test('placement stops when stable, tolerates one pixel, and caps passes', async () => {
    const gd = plotFixture();
    let calls = 0;
    const plotly = { relayout: async (_gd, changes) => {
        calls++;
        if (changes['annotations[0].y'] !== undefined) gd.layout.annotations[0].y = changes['annotations[0].y'];
        if (changes['annotations[0].yshift'] !== undefined) gd.layout.annotations[0].yshift = changes['annotations[0].yshift'];
        if (changes['margin.b'] !== undefined) gd.layout.margin.b = changes['margin.b'];
    } };
    await placeCaptions(plotly, gd, [0]);
    assert.equal(calls, 1);
    gd.layout.annotations[0].yshift += 1;
    await placeCaptions(plotly, gd, [0]);
    assert.equal(calls, 1);
    gd.layout.annotations[0].yshift = 0;
    await placeCaptions({ relayout: async () => { calls++; } }, gd, [0]);
    assert.equal(calls, 4);
});

test('destruction during placement prevents another relayout', async () => {
    let live = true, calls = 0;
    await placeCaptions({ relayout: async () => { calls++; live = false; } }, plotFixture(), [0], () => live);
    assert.equal(calls, 1);
});

test('placement reports a chart it could not measure', async () => {
    const unsized = plotFixture();
    const svg = unsized.querySelector('.svg-container > .main-svg');
    svg.getBoundingClientRect = () => ({ top: 0, bottom: 0, width: 0, height: 0 });
    let calls = 0;
    assert.equal(await placeCaptions({ relayout: async () => { calls++; } }, unsized, [0]), false);
    assert.equal(calls, 0);
    assert.equal(await placeCaptions({ relayout: async () => {} }, plotFixture(), []), true);
    const sized = plotFixture();
    assert.equal(await placeCaptions({ relayout: async (_gd, changes) => { Object.assign(sized.layout.annotations[0], { y: 0, yshift: changes['annotations[0].yshift'] }); sized.layout.margin.b = changes['margin.b']; } }, sized, [0]), true);
});

test('a placer runs again for a redraw during placement and keeps an unmeasured chart pending', async () => {
    let calls = 0, release;
    const results = [false, true];
    const placer = captionPlacer(async () => { calls++; if (calls === 1) await new Promise(resolve => { release = resolve; }); return results.shift() ?? true; });
    const first = placer.run();
    await placer.run();
    assert.equal(calls, 1);
    release();
    await first;
    assert.equal(calls, 2);
    assert.equal(placer.pending, false);
    const unmeasured = captionPlacer(async () => false);
    await unmeasured.run();
    assert.equal(unmeasured.pending, true);
    let rounds = 0, placerRef;
    placerRef = captionPlacer(async () => { rounds++; void placerRef.run(); return true; });
    await placerRef.run();
    assert.equal(rounds, 3);
});

function staticFixture(relayout) {
    let attached = 0, purged = 0;
    const events = [];
    const document = { body: { appendChild: () => { attached++; } }, defaultView: { setTimeout, clearTimeout, atob: value => Buffer.from(value, 'base64').toString('binary') },
        createElement: () => ({ style: {}, remove() { attached--; } }) };
    const plotly = { newPlot: async (container, _data, layout) => Object.assign(container, plotFixture(layout)),
        relayout: (...args) => { events.push('relayout'); return relayout(...args); },
        toImage: async () => { events.push('image'); return `data:image/png;base64,${png.toString('base64')}`; },
        purge: () => { purged++; } };
    return { document, plotly, events, state: () => ({ attached, purged }) };
}

test('static placement runs before image only for captions', async () => {
    const f = staticFixture(async () => {});
    await renderStaticChart(source(), { document: f.document, loadPlotly: async () => f.plotly });
    assert.deepEqual(f.events, ['image']);
    f.events.length = 0;
    await renderStaticChart(source('Source'), { document: f.document, loadPlotly: async () => f.plotly });
    assert.deepEqual(f.events, ['relayout', 'relayout', 'relayout', 'image']);
});

test('static placement timeout and abort clean up, including late completion', async () => {
    for (const mode of ['timeout', 'abort']) {
        let finish, started;
        const entered = new Promise(resolve => { started = resolve; });
        const f = staticFixture(() => { started(); return new Promise(resolve => { finish = resolve; }); });
        const controller = new AbortController();
        const pending = renderStaticChart(source('Source'), { document: f.document, loadPlotly: async () => f.plotly, signal: controller.signal, timeoutMs: mode === 'timeout' ? 20 : 30000 });
        await entered;
        if (mode === 'abort') controller.abort();
        await assert.rejects(pending);
        assert.deepEqual(f.state(), { attached: 0, purged: 1 });
        finish();
        await new Promise(resolve => setTimeout(resolve, 0));
        assert.deepEqual(f.state(), { attached: 0, purged: 2 });
        assert.deepEqual(f.events, ['relayout']);
    }
});
