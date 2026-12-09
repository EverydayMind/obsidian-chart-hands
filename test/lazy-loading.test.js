'use strict';
// Run: node --test test/lazy-loading.test.js
// Plotly and D3 are stubbed: this checks when the plugin loads them, not that charts draw.
const assert = require('node:assert/strict');
const vm = require('node:vm');
const test = require('node:test');
const buildPlugin = require('./helpers/build-plugin');

const code = buildPlugin();

async function setup({ failPlotly = 0, gateData = false, document = {}, plotly = {}, window: windowExtra = {} } = {}) {
    const notices = [], readyCallbacks = [], required = [], hooks = {};
    let releaseData;
    const dataGate = new Promise(resolve => { releaseData = resolve; });
    let plotlyFailures = failPlotly;
    const timers = new Map();
    let timerId = 0;
    const window = {
        setTimeout(fn, ms) { const id = ++timerId; timers.set(id, { fn, ms }); return id; },
        clearTimeout(id) { timers.delete(id); },
        ...windowExtra
    };
    const obsidian = {
        Plugin: class {
            async loadData() { if (gateData) await dataGate; return {}; }
            registerMarkdownCodeBlockProcessor(name, fn) { this.processor = fn; }
            addCommand() {}
            registerEvent() {}
            addSettingTab() {}
        },
        PluginSettingTab: class {}, Setting: class {},
        // Like Obsidian: unload() runs the hook only for a child that is loaded.
        MarkdownRenderChild: class {
            constructor(containerEl) { this.containerEl = containerEl; this._loaded = false; }
            load() { this._loaded = true; }
            unload() { if (this._loaded) { this._loaded = false; this.onunload?.(); } }
        },
        Notice: class {
            constructor(message, duration) { Object.assign(this, { message, duration }); notices.push(this); }
            hide() { this.hidden = true; }
        },
        parseYaml: JSON.parse,
        stringifyYaml: (value) => JSON.stringify(value)
    };
    const stubs = {
        obsidian,
        d3: { version: 'test' },
        'plotly.js-dist-min': { newPlot() {}, purge() {}, validate() { return [{ msg: 'schema issue' }]; }, ...plotly }
    };
    const require = (name) => {
        required.push(name);
        hooks[name]?.();
        if (name === 'plotly.js-dist-min' && plotlyFailures > 0) { plotlyFailures--; throw new Error('boom'); }
        return stubs[name];
    };
    const module = { exports: {} };
    const context = vm.createContext({ window, document, console: { log() {}, error() {} }, module, exports: module.exports,
        require, WeakRef, structuredClone, Promise, AbortController, AbortSignal });
    vm.runInContext('Array.prototype.contains = Array.prototype.includes;', context);
    vm.runInContext(code, context);
    const plugin = new module.exports.default();
    plugin.manifest = { id: 'chart-hands', name: 'Chart Hands', version: '0.9.3' };
    plugin.app = { workspace: { onLayoutReady(fn) { readyCallbacks.push(fn); }, trigger() {}, on() { return {}; } } };
    const onloaded = plugin.onload();
    if (!gateData) await onloaded;
    const flush = async () => { for (let i = 0; i < 20; i++) await Promise.resolve(); };
    const tick = async ms => {
        for (const [id, timer] of [...timers]) if (timer.ms === ms) { timers.delete(id); timer.fn(); }
        await flush();
    };
    const ready = async () => { readyCallbacks.forEach(fn => fn()); await flush(); await tick(0); };
    return { plugin, window, notices, required, timers, flush, ready, stubs, hooks, onloaded, releaseData };
}

test('startup registers APIs without loading libraries; concurrent demand loads once after layout ready', async () => {
    const h = await setup();
    assert.equal(h.required.includes('plotly.js-dist-min'), false);
    assert.equal(typeof h.plugin.processor, 'function');
    assert.equal(typeof h.window.renderPlotly, 'function');
    const staticApi = Symbol.for('dev.chart-hands.static-chart-v1');
    assert.equal(h.plugin[staticApi].protocol, 'chart-hands-static');
    const first = h.window.loadPlotlyLibraries();
    assert.equal(first, h.window.loadPlotlyLibraries());
    await h.flush();
    assert.equal(h.required.includes('plotly.js-dist-min'), false);
    await h.ready();
    const result = await first;
    assert.equal(result.Plotly, h.plugin.Plotly);
    assert.equal(h.window.d3.version, 'test');
    assert.equal(h.required.filter(name => name === 'plotly.js-dist-min').length, 1);
    assert.equal(h.required.filter(name => name === 'd3').length, 1);
    await h.window.loadPlotlyLibraries();
    assert.equal(h.required.filter(name => name === 'plotly.js-dist-min').length, 1);
    assert.equal(h.notices.length, 1);
    assert.equal(h.notices[0].duration, 0);
    assert.equal(h.notices[0].hidden, true);
    h.plugin.onunload();
    assert.equal(h.plugin[staticApi], undefined);
});

test('load failure hides notice and allows retry', async () => {
    const h = await setup({ failPlotly: 1 });
    const first = h.plugin.ensureLibraries();
    const rejected = assert.rejects(first, /boom/);
    await h.ready();
    await rejected;
    assert.equal(h.notices[0].hidden, true);
    assert.match(h.notices.at(-1).message, /다시 시도/);
    const retry = h.plugin.ensureLibraries();
    await h.flush(); await h.ready(); await retry;
    h.plugin.onunload();
});

test('unload before layout readiness settles pending callers without loading', async () => {
    const h = await setup();
    const cancelled = assert.rejects(h.plugin.ensureLibraries(), /unloaded/);
    h.plugin.onunload(); await cancelled; await h.ready();
    assert.equal(h.required.includes('plotly.js-dist-min'), false);
    assert.equal(h.notices.length, 0);
    assert.equal(h.window.renderPlotly, undefined);
    assert.equal(h.window.loadPlotlyLibraries, undefined);
});

test('closed markdown blocks are not rendered after loading completes', async () => {
    const h = await setup();
    const children = [];
    const rendered = h.plugin.processor('{"data":[]}', {}, { addChild(c) { children.push(c); } });
    children[0].onunload();
    await h.ready(); await rendered;
    assert.equal(children.length, 1);
    h.plugin.onunload();
});

test('agent checks await libraries and perform Plotly schema validation on first use', async () => {
    const h = await setup();
    const checked = h.plugin.agentProvider.callTool('check_chart', { source: '{"data":[{"y":[1]}]}' });
    await h.ready();
    const result = await checked;
    assert.equal(result.structuredContent.valid, false);
    assert.match(result.content[0].text, /schema issue/);
    h.plugin.onunload();
});


test('chart validation loads Plotly without initializing D3', async () => {
    const h = await setup();
    const checked = h.plugin.agentProvider.callTool('check_chart', { source: '{"data":[{"y":[1]}]}' });
    await h.ready();
    await checked;
    assert.equal(h.required.filter(name => name === 'plotly.js-dist-min').length, 1);
    assert.equal(h.required.includes('d3'), false);
    h.plugin.onunload();
});

// A fake chart container, enough for PlotlyChart in the stubbed environment.
function fakeEl() {
    const gd = { style: { setProperty() {} }, classList: { toggle() {} }, clientWidth: 500, querySelectorAll: () => [],
        on() { this.onCalls++; }, onCalls: 0, win: { ResizeObserver: class { observe() {} disconnect() {} } }, remove() { this.removed = true; } };
    const el = { ownerDocument: { createElement() { return gd; } }, appended: [], appendChild(node) { this.appended.push(node); }, gd };
    return el;
}
const newCtx = () => { const children = []; return { children, addChild(c) { children.push(c); c.load(); } }; };

test('window.d3 and window.Plotly are published by the loader and removed only when they are our own', async () => {
    const h = await setup();
    const loaded = h.window.loadPlotlyLibraries();
    await h.flush(); await h.ready();
    const result = await loaded;
    assert.equal(result.d3, h.stubs.d3);
    assert.equal(h.window.d3, h.stubs.d3);
    assert.equal(h.window.Plotly, h.stubs['plotly.js-dist-min']);
    h.plugin.onunload();
    assert.equal(h.window.d3, undefined);
    assert.equal(h.window.Plotly, undefined);
});

test('a foreign window.d3 is neither used nor overwritten nor deleted', async () => {
    const foreign = { version: 'foreign' };
    const h = await setup({ window: { d3: foreign } });
    const loaded = h.window.loadPlotlyLibraries();
    await h.flush(); await h.ready();
    const result = await loaded;
    assert.equal(result.d3, h.stubs.d3);
    assert.equal(h.window.d3, foreign);
    h.plugin.onunload();
    assert.equal(h.window.d3, foreign);
});

test('a library import that finishes after unload publishes nothing', async () => {
    const h = await setup();
    const pending = h.plugin.ensureLibraries();
    const rejected = assert.rejects(pending, /unloaded/);
    h.hooks['plotly.js-dist-min'] = () => h.plugin.onunload();
    await h.flush(); await h.ready(); await rejected;
    assert.equal(h.window.Plotly, undefined);
    const h2 = await setup();
    const loading = h2.window.loadPlotlyLibraries();
    const rejected2 = assert.rejects(loading, /unloaded/);
    h2.hooks.d3 = () => h2.plugin.onunload();
    await h2.flush(); await h2.ready(); await rejected2;
    assert.equal(h2.window.d3, undefined);
    assert.equal(h2.window.Plotly, undefined);
});

test('unload while settings are loading publishes no window API', async () => {
    const h = await setup({ gateData: true });
    h.plugin.onunload();
    h.releaseData();
    await h.onloaded;
    assert.equal(h.window.renderPlotly, undefined);
    assert.equal(h.window.loadPlotlyLibraries, undefined);
    assert.equal(h.plugin[Symbol.for('dev.chart-hands.static-chart-v1')], undefined);
    assert.equal(h.plugin.agentProvider, undefined);
});

test('APIs saved before unload reject afterwards', async () => {
    const h = await setup();
    const load = h.window.loadPlotlyLibraries;
    const render = h.window.renderPlotly;
    const staticRender = h.plugin[Symbol.for('dev.chart-hands.static-chart-v1')].render;
    const loaded = load();
    await h.flush(); await h.ready(); await loaded;
    h.plugin.onunload();
    await assert.rejects(load(), /unloaded/);
    await assert.rejects(render(fakeEl(), []), /unloaded/);
    await assert.rejects(staticRender('{}'), /unloaded/);
});

test('renderPlotly does not draw when the plugin unloads before the call continues', async () => {
    const h = await setup();
    let drawn = 0;
    h.stubs['plotly.js-dist-min'].newPlot = () => { drawn++; };
    const loaded = h.window.loadPlotlyLibraries();
    await h.flush(); await h.ready(); await loaded;
    // Libraries are ready, so the call only waits one tick; unload lands inside that wait.
    const pending = h.window.renderPlotly(fakeEl(), []);
    const rejected = assert.rejects(pending, /unloaded/);
    h.plugin.onunload();
    await rejected;
    assert.equal(drawn, 0);
});

test('unload aborts a running static chart render and drops its listener on the caller signal', async () => {
    const win = { setTimeout: (fn, ms) => setTimeout(fn, ms), clearTimeout: id => clearTimeout(id) };
    const containers = [];
    const document = { defaultView: win, body: { appendChild() {} },
        createElement: () => { const c = { style: {}, remove() { this.removed = true; } }; containers.push(c); return c; } };
    let entered;
    const newPlotEntered = new Promise(resolve => { entered = resolve; });
    const h = await setup({ document, plotly: { newPlot: () => { entered(); return new Promise(() => {}); } } });
    // A caller signal without AbortSignal.any support behind it: only add/remove listener.
    const caller = { aborted: false, listeners: 0, addEventListener() { this.listeners++; }, removeEventListener() { this.listeners--; } };
    const render = h.plugin[Symbol.for('dev.chart-hands.static-chart-v1')].render;
    const rendering = render('{"type":"bar","labels":["a","b"],"series":[{"values":[1,2]}]}', caller);
    // The timeout error is not an AbortError, so only the unload can satisfy this.
    const rejected = assert.rejects(rendering, error => error.name === 'AbortError');
    await newPlotEntered;
    assert.equal(caller.listeners, 1);
    h.plugin.onunload();
    await rejected;
    assert.equal(containers.length, 1);
    assert.equal(containers[0].removed, true);
    assert.equal(caller.listeners, 0);
});


// Draws a plotly block with a controllable newPlot; the block has two render children.
async function drawChart(h, newPlot) {
    h.stubs['plotly.js-dist-min'].newPlot = newPlot;
    const ctx = newCtx(), el = fakeEl();
    const done = h.plugin.processor('{"data":[{"y":[1]}]}', el, ctx);
    await h.ready();
    return { ctx, el, done };
}
const withDocument = () => ({ createElement: () => ({}) });

test('every render child loses its hook when the plugin unloads (loaded or never loaded)', async () => {
    const h = await setup({ document: withDocument() });
    const { ctx, done } = await drawChart(h, () => new Promise(() => {}));
    void done;
    assert.equal(ctx.children.length, 2);
    assert.ok(ctx.children.every(child => typeof child.onunload === 'function'));
    const registry = h.plugin.renderChildren;
    assert.equal(registry.size, 2);
    // A child that Obsidian never loaded: unload() does not run its hook, so it must be cleared too.
    const never = { onunload: () => {}, unload() {} };
    registry.add(never);
    h.plugin.onunload();
    assert.ok(ctx.children.every(child => !('onunload' in child)));
    assert.equal('onunload' in never, false);
    assert.equal(registry.size, 0);
});

test('a child unloaded normally by Obsidian also loses its hook and leaves the set', async () => {
    const h = await setup({ document: withDocument() });
    const { ctx, el } = await drawChart(h, () => new Promise(() => {}));
    ctx.children.forEach(child => child.unload());
    assert.ok(ctx.children.every(child => !('onunload' in child)));
    assert.equal(h.plugin.renderChildren.size, 0);
    assert.equal(el.gd.removed, true);
    h.plugin.onunload();
});

test('destroy runs once; a draw that ends after destroy purges again and attaches nothing', async () => {
    const h = await setup({ document: withDocument() });
    const purges = [];
    h.stubs['plotly.js-dist-min'].purge = gd => purges.push(gd);
    let finish;
    const { ctx, el, done } = await drawChart(h, () => new Promise(resolve => { finish = resolve; }));
    ctx.children.forEach(child => child.unload());
    assert.equal(purges.length, 1);
    h.plugin.onunload();
    assert.equal(purges.length, 1);
    finish();
    await done;
    assert.equal(purges.length, 2);
    assert.equal(el.gd.onCalls, 0);
});

test('an error that arrives after the block was unloaded is not shown; before it, it is', async () => {
    const h = await setup({ document: withDocument() });
    let fail;
    const late = await drawChart(h, () => new Promise((resolve, reject) => { fail = reject; }));
    late.ctx.children.forEach(child => child.unload());
    fail(new Error('late'));
    await late.done;
    assert.equal(late.el.appended.length, 1);
    const early = await drawChart(h, () => Promise.reject(new Error('early')));
    await early.done;
    assert.equal(early.el.appended.length, 2);
    h.plugin.onunload();
});

test('a block whose render child was never loaded is cancelled by the unload and draws nothing', async () => {
    const h = await setup({ document: withDocument() });
    const loading = h.plugin.ensureLibraries();
    await h.ready(); await loading;
    // Obsidian may add a child to a component that is not loaded yet: addChild does not load it.
    const children = [];
    const ctx = { children, addChild(c) { children.push(c); } };
    const el = fakeEl();
    const done = h.plugin.processor('{"data":[{"y":[1]}]}', el, ctx);
    assert.equal(children.length, 1);
    const child = children[0];
    assert.equal(child._loaded, false);
    let hookRan = false;
    const hook = child.onunload;
    child.onunload = function () { hookRan = true; return hook.call(this); };
    h.plugin.onunload();
    await done;
    assert.equal(hookRan, true);
    assert.equal(Object.prototype.hasOwnProperty.call(child, 'onunload'), false);
    assert.equal(children.length, 1);
    assert.equal(el.appended.length, 0);
    assert.equal(h.plugin.renderChildren.size, 0);
});

test('a processor that starts after unload creates nothing', async () => {
    const h = await setup();
    h.plugin.onunload();
    const ctx = newCtx();
    await h.plugin.processor('{"data":[]}', fakeEl(), ctx);
    assert.equal(ctx.children.length, 0);
    assert.equal(h.plugin.renderChildren.size, 0);
});
