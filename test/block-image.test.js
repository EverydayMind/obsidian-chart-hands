import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { parse } from 'yaml';
import buildPlugin from './helpers/build-plugin.js';
import { SMALLEST_TRACES } from './helpers/smallest-traces.js';
import { BLOCK_IMAGE_API, createBlockImageApi } from '../src/block-image.js';
import { parseStaticChart } from '../src/static-chart.js';

const png = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const pngUrl = bytes => `data:image/png;base64,${bytes.toString('base64')}`;
const input = (layout = {}, data = [{ x: [1], y: [2] }]) => JSON.stringify({ data, layout });
const staticSource = JSON.stringify({
    type: 'bar', labels: ['Jan', 'Feb', '합계'], series: [{ values: [2, 3, 5] }], title: 'R&D $5', range_slider: true
});
const SIZE = { width: 700, height: 450 };
const config = { staticPlot: true, responsive: false, displayModeBar: false, showSendToCloud: false, typesetMath: false };
function deferred() {
    let resolve;
    const promise = new Promise(done => { resolve = done; });
    return { promise, resolve };
}

function fixture(overrides = {}) {
    const events = [], attached = new Set();
    let loads = 0;
    const document = {
        defaultView: { setTimeout, clearTimeout, atob },
        body: { appendChild: container => attached.add(container) },
        createElement() {
            return { style: {}, remove() { attached.delete(this); events.push(['remove', this]); } };
        }
    };
    const plotly = {
        newPlot(container, data, layout, settings) {
            events.push(['plot', container, data, structuredClone(layout), settings]);
            return overrides.newPlot?.(container, data, layout, settings);
        },
        relayout(container, changes) {
            events.push(['relayout', container, changes]);
            return overrides.relayout?.(container, changes);
        },
        toImage(container, options) {
            events.push(['image', container, options]);
            return overrides.toImage ? overrides.toImage(container, options) : pngUrl(png);
        },
        purge(container) { events.push(['purge', container]); }
    };
    const api = createBlockImageApi({
        parseChartYaml: parse, parseStaticChart, getLocale: () => overrides.locale ?? 'en', document,
        loadPlotly: () => { loads++; return plotly; }
    });
    return { api, document, plotly, events, attached, loads: () => loads };
}

function assertDrawing(f, width, height, scale = 2.5) {
    const [, container, , layout, settings] = f.events.find(([stage]) => stage === 'plot');
    assert.equal(container.style.width, `${width}px`);
    assert.equal(container.style.height, `${height}px`);
    assert.equal(layout.width, width);
    assert.equal(layout.height, height);
    assert.deepEqual(settings, config);
    assert.deepEqual(f.events.find(([stage]) => stage === 'image'), ['image', container, { format: 'png', width, height, scale }]);
    assert.deepEqual(f.events.slice(-2), [['purge', container], ['remove', container]]);
    assert.equal(f.attached.size, 0);
    return layout;
}

test('both block languages draw at CSS dimensions and export scaled PNGs', async () => {
    const f = fixture();
    const source = JSON.stringify({
        data: [{ x: [1], y: [2], text: ['<a href="https://example.invalid/">$5</a>'] }],
        layout: { title: 'Direct title', width: 1200, height: 123, autosize: true, transition: { duration: 50 },
            xaxis: { rangeslider: { visible: true } }, xaxis2: { rangeslider: {} }, paper_bgcolor: 'rgba(10, 20, 30, 0)', plot_bgcolor: '#aabbcc' },
        config: { typesetMath: true, responsive: true, displayModeBar: true }, fit: true
    });
    const image = await f.api.render('plotly', source);
    assert.deepEqual(image, { bytes: Uint8Array.from(png), width: 1200, height: 200, title: 'Direct title' });
    const layout = assertDrawing(f, 1200, 200);
    assert.deepEqual(layout, { title: { text: 'Direct title' }, width: 1200, height: 200, xaxis: {}, xaxis2: {},
        paper_bgcolor: '#FFFFFF', plot_bgcolor: '#aabbcc' });
    assert.deepEqual(f.events[0][2][0].text, ['$5']);
    f.events.length = 0;
    assert.deepEqual(await f.api.render('chart-hands-static', staticSource),
        { bytes: Uint8Array.from(png), width: 700, height: 420, title: 'R&D $5' });
    assert.equal(Object.hasOwn(assertDrawing(f, 700, 420).xaxis, 'rangeslider'), false);
});

test('plotly defaults each dimension independently, clamps both ends and disables default financial sliders', async () => {
    for (const [layout, width, height] of [[{}, 700, 450], [{ width: '900', height: '400' }, 700, 450],
        [{ width: 20, height: 1800 }, 300, 1000], [{ width: 1800, height: 299 }, 1400, 299]]) {
        const f = fixture();
        const image = await f.api.render('plotly', input(layout));
        assert.deepEqual(image, { bytes: Uint8Array.from(png), width, height });
        assert.deepEqual(f.api.check('plotly', input(layout)), { ok: true, width, height });
        const drawn = assertDrawing(f, width, height);
        assert.equal(drawn.paper_bgcolor, '#FFFFFF');
        assert.equal(drawn.plot_bgcolor, '#FFFFFF');
    }
    const f = fixture();
    await f.api.render('plotly', input({ template: { layout: { autosize: true, transition: {}, xaxis2: { rangeslider: {} } } } },
        [{ type: 'candlestick', xaxis: 'x2', close: [1] }, { type: 'ohlc' }]));
    const layout = assertDrawing(f, 700, 450);
    assert.deepEqual(layout.template.layout, { xaxis2: {} });
    for (const axis of ['xaxis', 'xaxis2']) assert.deepEqual(layout[axis], { rangeslider: { visible: false } });
});

test('the label guard, title and caption run in order before the image', async () => {
    const rect = { top: 0, left: 0, bottom: 450, width: 700, height: 450 };
    const svg = { getBoundingClientRect: () => rect };
    const title = { getBoundingClientRect: () => ({ ...rect, width: 260, height: 18 }), querySelectorAll: () => [] };
    const caption = { getBoundingClientRect: () => ({ ...rect, width: 60, bottom: 405, height: 11 }), contains: () => false };
    const f = fixture({
        newPlot(container, data, layout) {
            Object.assign(container, {
                layout,
                _fullData: data.map(trace => ({ ...trace, visible: true })),
                _fullLayout: { width: 700, height: 450, _size: { t: 80, h: 290 }, title: { xanchor: 'left' },
                    xaxis: { type: 'linear', d2c: label => label === '합계' ? undefined : 1 } },
                querySelector: selector => ({
                    '.svg-container > .main-svg': svg, '.g-gtitle .gtitle': title, '.infolayer .annotation[data-index="0"]': caption
                })[selector],
                querySelectorAll: () => []
            });
            layout.xaxis = { type: 'linear' };
        },
        relayout(container, changes) {
            if (changes['title.pad.l']) container.layout.title.pad = { l: changes['title.pad.l'] };
            if (Object.hasOwn(changes, 'annotations[0].y')) {
                Object.assign(container.layout.annotations[0], { y: 0, yshift: changes['annotations[0].yshift'] });
                container.layout.margin = { b: changes['margin.b'] };
            }
        }
    });
    const annotations = [{ text: 'Source', x: 0, y: -0.2, xref: 'paper', yref: 'paper', xanchor: 'left', yanchor: 'top',
        showarrow: false, font: { size: 11, color: '#6B7280' } }];
    await f.api.render('plotly', input({ title: { text: 'Monthly sales by region' }, annotations },
        [{ type: 'bar', x: ['Jan', 'Feb', '합계'], y: [2, 3, 5] }]));
    assert.deepEqual(f.events.map(([event]) => event), ['plot', 'relayout', 'relayout', 'relayout', 'image', 'purge', 'remove']);
    assert.deepEqual(f.events[1][2], { 'xaxis.type': 'category' });
    assert.equal(f.events[2][2]['title.pad.l'], 8);
    assert.equal(f.events[3][2]['annotations[0].y'], 0);

    const frozen = fixture({ newPlot(container, data) {
        container._fullData = data.map(trace => ({ ...trace, visible: true }));
        container._fullLayout = { xaxis: { type: 'linear', d2c: label => label === '합계' ? undefined : 1 } };
    } });
    await frozen.api.render('chart-hands-static', staticSource);
    assert.deepEqual(frozen.events[1][2], { 'xaxis.type': 'category' });
});

test('check accepts note YAML comments, JSON and the installed SVG trace types', () => {
    const f = fixture();
    const { check } = f.api;
    assert.deepEqual(check('plotly', '# chart-hands source: note\ndata:\n  - x: [1, 2]\n    y: [3, 4]\nlayout:\n  title: Sales'), { ok: true, ...SIZE, title: 'Sales' });
    assert.deepEqual(check('plotly', 'data:\n  - x: [!!timestamp 2025-01-01]\n    y: [3]'), { ok: true, ...SIZE });
    assert.deepEqual(check('plotly', input()), { ok: true, ...SIZE });
    assert.equal(Object.keys(SMALLEST_TRACES).length, 29);
    for (const [type, trace] of Object.entries(SMALLEST_TRACES)) {
        assert.deepEqual(check('plotly', input({}, [{ type, ...trace }])), { ok: true, ...SIZE }, type);
    }
    assert.deepEqual(check('plotly', input({}, [{ type: 'sankey', link: { source: [0], target: [1], value: [2] } }])), { ok: true, ...SIZE });
    assert.equal(f.loads(), 0);
});

test('check normalizes titles from both languages', () => {
    const { check } = fixture().api;
    assert.deepEqual(check('plotly', input({ title: { text: ' <b>Sales</b><BR/><br /> &amp; &lt; &gt; &quot; &#36;  \n Now ' } })),
        { ok: true, ...SIZE, title: 'Sales & < > " $ Now' });
    assert.deepEqual(check('plotly', input({ title: '  Simple title ' })), { ok: true, ...SIZE, title: 'Simple title' });
    assert.deepEqual(check('plotly', input({ title: { text: '<i> </i>' } })), { ok: true, ...SIZE });
    assert.deepEqual(check('plotly', input({ title: '한'.repeat(300) })), { ok: true, ...SIZE, title: '한'.repeat(200) });
    assert.deepEqual(check('chart-hands-static', staticSource), { ok: true, title: 'R&D $5', width: 700, height: 420 });
});

test('check bounds arrays, nested table cells, trace count, placements, source length and depth', () => {
    const { check } = fixture().api;
    const cells = [1, 'two', false, null, ...Array(9996).fill(5)];
    assert.equal(check('plotly', input({}, [{ type: 'table', cells: { values: [cells] } }])).ok, true);
    assert.match(check('plotly', input({}, [{ type: 'table', cells: { values: [cells, [[false]]] } }])).reason, /data.*10,000/);
    const nested = size => [{ y: [1], customdata: [{ field: [Array(size - 1).fill(null)] }] }];
    assert.equal(check('plotly', input({}, nested(10000))).ok, true);
    assert.match(check('plotly', input({}, nested(10001))).reason, /10,000/);
    assert.equal(check('plotly', input({}, Array(30).fill({ y: [1] }))).ok, true);
    assert.match(check('plotly', input({}, Array(31).fill({}))).reason, /data/);
    assert.match(check('plotly', input({}, [])).reason, /data/);
    assert.match(check('plotly', input({}, [null])).reason, /trace.*object/);
    const base = input();
    assert.equal(check('plotly', base.padEnd(200000)).ok, true);
    assert.match(check('plotly', base.padEnd(200001)).reason, /200,000/);
    const annotations = Array(100).fill({});
    const shapes = Array(100).fill({});
    assert.equal(check('plotly', input({ annotations, shapes })).ok, true);
    assert.match(check('plotly', input({ annotations, template: { layout: { shapes: [...shapes, {}] } } })).reason, /annotations and shapes.*200/);
    const deep = depth => Array.from({ length: depth }).reduce(value => ({ layer: value }), 0);
    assert.equal(check('plotly', input(deep(19))).ok, true);
    assert.match(check('plotly', input(deep(20))).reason, /depth.*20/);
});

test('check refuses resource, animation, WebGL and prototype keys at any relevant depth', () => {
    const { check } = fixture().api;
    for (const key of ['images', 'geo', 'map', 'mapbox', 'scene', 'updatemenus', 'sliders', 'geojson', 'topojsonURL',
        'geo2', 'map3', 'scene2', 'mapbox2', 'source', '__proto__', 'constructor', 'prototype']) {
        const entry = { [key]: 'disallowed' };
        for (const source of [input({ template: { layout: entry } }), input({}, [{ marker: { customdata: [{ nested: entry }] } }])]) {
            assert.ok(check('plotly', source).reason.includes(key), key);
        }
    }
    assert.match(check('plotly', JSON.stringify({ data: [{}], frames: [] })).reason, /frames/);
    assert.match(check('plotly', input({}, [{ x: { dtype: 'i1', bdata: 'AA==' } }])).reason, /bdata/);
    assert.match(check('plotly', '{ "data": [{}], "fit": { "constructor": 1 } }').reason, /constructor/);
    for (const type of ['scattergl', 'scattermap', 'scattergeo', 'scattermapbox', 'mesh3d', 'parcoords', 'splom', 'image', 'unknown']) {
        assert.ok(check('plotly', input({}, [{ type }])).reason.includes(type), type);
    }
    assert.match(check('plotly', '[]').reason, /object/);
    assert.match(check('plotly', 'data: [').reason, /YAML or JSON/);
    assert.match(check('chart-hands-static', '{}').reason, /chart-hands-static/);
    assert.match(check('dataviewjs', 'return 1;').reason, /language/);
});

test('check accepts small markup and refuses text styles and font choices that could load resources', () => {
    const f = fixture();
    const { check } = f.api;
    const text = '<b>Bold</b><br><i>italic</i> H<sub>2</sub>O <span style="color: red">red</span> <a href="https://example.invalid/">label</a>';
    assert.equal(check('plotly', input({ title: text })).ok, true);
    for (const style of ['fill: url(example.invalid)', 'fill: &#117;rl(example.invalid)', 'background: image-set("remote.png" 1x)', 'fill: var(--fill)']) {
        assert.match(check('plotly', input({ title: `<span style='${style}'>Text</span>` })).reason, /style/);
    }
    assert.match(check('plotly', input({ font: { family: 'url(remote.woff)' } })).reason, /family/);
    assert.match(check('plotly', input({ font: { color: 'url(remote.svg)' } })).reason, /color/);
    assert.equal(check('plotly', input({ font: { family: 'Example Font' } })).ok, true);
});

test('refusals are localized one-line reasons and render returns the same reason without loading', async () => {
    for (const locale of ['ko', 'en']) {
        const f = fixture({ locale });
        const source = JSON.stringify({ data: [{}], ['unexpected\n한' + 'k'.repeat(300)]: false });
        const { ok, reason } = f.api.check('plotly', source);
        assert.equal(ok, false);
        assert.match(reason, /unexpected/);
        assert.doesNotMatch(reason, /[\r\n]/);
        assert.equal(reason.length, 200);
        assert.equal(/[가-힣]/u.test(reason), locale === 'ko');
        await assert.rejects(f.api.render('plotly', source), { message: reason });
        assert.equal(f.loads(), 0);
        assert.deepEqual(f.events, []);
    }
});

test('drawing is serial, and a cancelled waiter never enters or unblocks the active slot', async () => {
    const started = deferred(), firstImage = deferred();
    const f = fixture({ toImage() {
        if (f.events.filter(([stage]) => stage === 'image').length !== 1) return pngUrl(png);
        started.resolve();
        return firstImage.promise;
    } });
    const first = f.api.render('plotly', input());
    const abort = new AbortController();
    const skipped = f.api.render('plotly', input(), abort.signal);
    const last = f.api.render('chart-hands-static', staticSource);
    await started.promise;
    abort.abort();
    await assert.rejects(skipped, { name: 'AbortError' });
    assert.equal(f.loads(), 1);
    assert.equal(f.attached.size, 1);
    firstImage.resolve(pngUrl(png));
    await Promise.all([first, last]);
    assert.deepEqual(f.events.map(([stage]) => stage), ['plot', 'image', 'purge', 'remove', 'plot', 'image', 'purge', 'remove']);
    assert.equal(f.attached.size, 0);
});

test('abort before and during drawing releases the container, including late completion', async () => {
    const started = deferred(), plot = deferred();
    const f = fixture({ newPlot() { started.resolve(); return plot.promise; } });
    const abort = new AbortController();
    await assert.rejects(f.api.render('plotly', input(), AbortSignal.abort()), { name: 'AbortError' });
    assert.equal(f.loads(), 0);
    const drawing = f.api.render('plotly', input(), abort.signal);
    await started.promise;
    abort.abort();
    await assert.rejects(drawing, { name: 'AbortError' });
    assert.equal(f.attached.size, 0);
    assert.deepEqual(f.events.map(([stage]) => stage), ['plot', 'purge', 'remove']);
    plot.resolve();
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(f.events.map(([stage]) => stage), ['plot', 'purge', 'remove', 'purge']);
});

test('the 30 second drawing deadline and a failed newPlot both clean up the container', async () => {
    const started = deferred();
    const f = fixture({ newPlot() { started.resolve(); return new Promise(() => {}); } });
    let expire, remaining;
    f.document.defaultView.setTimeout = (callback, delay) => { expire = callback; remaining = delay; };
    f.document.defaultView.clearTimeout = () => {};
    const drawing = f.api.render('plotly', input());
    await started.promise;
    assert.ok(remaining <= 30000 && remaining > 29000);
    expire();
    await assert.rejects(drawing, /timed out/);
    assert.equal(f.attached.size, 0);
    assert.deepEqual(f.events.map(([stage]) => stage), ['plot', 'purge', 'remove']);

    const failed = fixture({ newPlot: () => { throw new Error('newPlot failed'); } });
    await assert.rejects(failed.api.render('plotly', input()), /newPlot failed/);
    assert.equal(failed.attached.size, 0);
    assert.deepEqual(failed.events.map(([stage]) => stage), ['plot', 'purge', 'remove']);
});

test('PNG limit retries at 1.5 and cleans up after success, oversized and invalid images', async () => {
    const large = Buffer.alloc(8 * 1024 * 1024 + 1);
    png.copy(large);
    const oversized = pngUrl(large);
    for (const retryFails of [false, true]) {
        const f = fixture({ toImage: (_, options) => options.scale === 2.5 || retryFails ? oversized : pngUrl(png) });
        const render = f.api.render('plotly', input());
        if (retryFails) await assert.rejects(render, /8 MiB/);
        else assert.deepEqual((await render).bytes, Uint8Array.from(png));
        assert.deepEqual(f.events.filter(([stage]) => stage === 'image').map(([, , options]) => options.scale), [2.5, 1.5]);
        assertDrawing(f, 700, 450);
    }
    const f = fixture({ toImage: () => pngUrl(Buffer.from('invalid PNG')) });
    await assert.rejects(f.api.render('plotly', input()), /Invalid chart PNG/);
    assertDrawing(f, 700, 450);
});

test('plugin installs the frozen API beside v1 and unload aborts renders and deletes it', async () => {
    const started = deferred();
    const f = fixture({ newPlot() { started.resolve(); return new Promise(() => {}); } });
    const obsidian = {
        parseYaml: parse, PluginSettingTab: class {}, Setting: class {}, MarkdownRenderChild: class {},
        Plugin: class {
            loadData() { return {}; }
            registerMarkdownCodeBlockProcessor() {}
            registerView() {}
            registerEvent() {}
            addSettingTab() {}
            addCommand() {}
        }
    };
    const module = { exports: {} };
    const context = vm.createContext({
        module, exports: module.exports, document: f.document, window: {}, WeakRef, AbortController, structuredClone,
        require(name) {
            if (name === 'obsidian') return obsidian;
            if (name === 'plotly.js-dist-min') return f.plotly;
            throw new Error(name);
        }
    });
    vm.runInContext('Array.prototype.contains = Array.prototype.includes;', context);
    vm.runInContext(buildPlugin(), context);
    const plugin = new module.exports.default();
    plugin.manifest = { id: 'chart-hands', name: 'Chart Hands', version: 'test' };
    plugin.app = { workspace: { onLayoutReady() {}, on() {}, trigger() {}, getLeavesOfType: () => [] } };
    await plugin.onload();
    const api = plugin[BLOCK_IMAGE_API];
    assert.deepEqual(Object.keys(api), ['protocol', 'version', 'languages', 'check', 'render']);
    assert.equal(api.protocol, 'chart-hands-block-image');
    assert.equal(api.version, 1);
    assert.deepEqual(Array.from(api.languages), ['plotly', 'chart-hands-static']);
    assert.ok(Object.isFrozen(api));
    assert.ok(Object.isFrozen(api.languages));
    const { value, ...attributes } = Object.getOwnPropertyDescriptor(plugin, BLOCK_IMAGE_API);
    assert.equal(value, api);
    assert.deepEqual(attributes, { writable: false, enumerable: false, configurable: true });
    assert.equal(api.check('plotly', 'data:\n\t- x: [1]\n\t  y: [2]').ok, true);
    const drawing = api.render('plotly', input());
    const waiting = api.render('chart-hands-static', staticSource);
    await started.promise;
    plugin.onunload();
    await Promise.all([assert.rejects(drawing, { name: 'AbortError' }), assert.rejects(waiting, { name: 'AbortError' })]);
    assert.equal(plugin[BLOCK_IMAGE_API], undefined);
    assert.equal(f.attached.size, 0);
});

test('a plotly block without values is refused as empty, and tool arguments in a block name the tool', async () => {
    for (const [locale, nothing, call] of [['ko', /^그릴 값이 없습니다\./, /build_chart를 불러/], ['en', /^Nothing to draw:/, /Call build_chart/]]) {
        const { api } = fixture({ locale });
        const empty = api.check('plotly', input({ title: 'Sales' }, [{ type: 'bar', source: { path: 'data.csv' }, series: [{ column: 'value' }] }]));
        assert.equal(empty.ok, false);
        assert.equal(empty.empty, true);
        assert.match(empty.reason, nothing);
        assert.match(empty.reason, call);
        await assert.rejects(api.render('plotly', input({}, [{}])), { message: nothing });
        const top = api.check('plotly', JSON.stringify({ type: 'bar', data: [{ y: [1] }], series: [{ column: 'value' }] }));
        assert.equal(Object.hasOwn(top, 'empty'), false);
        assert.match(top.reason, call);
        const stat = api.check('chart-hands-static', JSON.stringify({ type: 'bar', source: { path: 'data.csv' }, series: [{ column: 'value' }] }));
        assert.equal(Object.hasOwn(stat, 'empty'), false);
        assert.match(stat.reason, call);
        assert.doesNotMatch(api.check('chart-hands-static', '{}').reason, call);
    }
});
