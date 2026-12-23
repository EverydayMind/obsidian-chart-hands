import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { createRequire } from 'node:module';
import { droppedLabelAxes } from '../src/label-guard.js';

const require = createRequire(import.meta.url);
const buildPlugin = require('./helpers/build-plugin');

const linearAxis = () => ({
    type: 'linear',
    d2c(label) {
        const n = Number(label);
        return typeof label === 'string' && label.trim() !== '' && Number.isFinite(n) ? n : undefined;
    }
});

const dateAxis = () => ({
    type: 'date',
    d2c(label) {
        return typeof label === 'string' && /^\d{4}-\d{2}(-\d{2})?$/.test(label) ? Date.parse(label) : undefined;
    }
});

test('detects a forecast label dropped on a linear axis', () => {
    const gd = {
        _fullData: [{
            type: 'bar',
            visible: true,
            xaxis: 'x',
            yaxis: 'y',
            x: ['2020', '2021', '2025', '2026(전망)'],
            y: [10, 12, 15, 18]
        }],
        _fullLayout: { xaxis: linearAxis(), yaxis: linearAxis() }
    };
    assert.deepEqual(droppedLabelAxes(gd, {}), ['xaxis']);
});

test('detects a total row dropped among dates', () => {
    const gd = {
        _fullData: [{
            type: 'bar',
            visible: true,
            x: ['2025-01', '2025-02', '합계'],
            y: [100, 200, '300']
        }],
        _fullLayout: { xaxis: dateAxis(), yaxis: linearAxis() }
    };
    assert.deepEqual(droppedLabelAxes(gd, {}), ['xaxis']);
});

test('checks yaxis for horizontal bars and waterfalls', () => {
    const barh = {
        _fullData: [{
            type: 'bar',
            orientation: 'h',
            visible: true,
            x: ['1,200', '2,500'],
            y: ['2024', '2025(추정)']
        }],
        _fullLayout: { xaxis: linearAxis(), yaxis: linearAxis() }
    };
    assert.deepEqual(droppedLabelAxes(barh, {}), ['yaxis']);

    const waterfall = {
        _fullData: [{
            type: 'waterfall',
            orientation: 'h',
            visible: true,
            x: [10, 20],
            y: ['2025-01', '합계']
        }],
        _fullLayout: { xaxis: linearAxis(), yaxis: dateAxis() }
    };
    assert.deepEqual(droppedLabelAxes(waterfall, {}), ['yaxis']);
});

test('checks scatter lines without mode and with stackgroup, skips markers only', () => {
    const noMode = {
        _fullData: [{
            type: 'scatter',
            visible: true,
            x: ['2024', '2025(전망)'],
            y: [1, 2]
        }],
        _fullLayout: { xaxis: linearAxis(), yaxis: linearAxis() }
    };
    assert.deepEqual(droppedLabelAxes(noMode, {}), ['xaxis']);

    const stacked = {
        _fullData: [{
            type: 'scatter',
            mode: 'none',
            stackgroup: 'one',
            visible: true,
            x: ['2024', '2025(전망)'],
            y: [1, 2]
        }],
        _fullLayout: { xaxis: linearAxis(), yaxis: linearAxis() }
    };
    assert.deepEqual(droppedLabelAxes(stacked, {}), ['xaxis']);

    const markersOnly = {
        _fullData: [{
            type: 'scatter',
            mode: 'markers',
            visible: true,
            x: ['2024', '2025(전망)'],
            y: [1, 2]
        }],
        _fullLayout: { xaxis: linearAxis(), yaxis: linearAxis() }
    };
    assert.deepEqual(droppedLabelAxes(markersOnly, {}), []);
});

test('skips axes when author set type or range', () => {
    const gd = {
        _fullData: [{
            type: 'bar',
            visible: true,
            x: ['2024', '2025(전망)'],
            y: [1, 2]
        }],
        _fullLayout: { xaxis: linearAxis(), yaxis: linearAxis() }
    };
    assert.deepEqual(droppedLabelAxes(gd, { xaxis: { type: 'linear' } }), []);
    assert.deepEqual(droppedLabelAxes(gd, { xaxis: { range: [2020, 2026] } }), []);
    assert.deepEqual(droppedLabelAxes(gd, { xaxis: { title: { text: '연도' } } }), ['xaxis']);
});

test('skips axes with numeric annotation or shape, keeps string annotation', () => {
    const gd = {
        _fullData: [{
            type: 'bar',
            visible: true,
            x: ['2024', '2025(전망)'],
            y: [1, 2]
        }],
        _fullLayout: { xaxis: linearAxis(), yaxis: linearAxis() }
    };
    assert.deepEqual(droppedLabelAxes(gd, { annotations: [{ x: 2024, y: 1, text: 'numeric' }] }), []);
    assert.deepEqual(droppedLabelAxes(gd, { shapes: [{ x0: 2024, x1: 2025, y0: 0, y1: 1, yref: 'paper' }] }), []);
    assert.deepEqual(droppedLabelAxes(gd, { annotations: [{ x: '2025(전망)', y: 2, text: 'forecast' }] }), ['xaxis']);
    assert.deepEqual(droppedLabelAxes(gd, {
        shapes: [{ xref: 'paper', x0: 0, x1: 1, yref: 'y', y0: 1.5, y1: 1.5 }],
        annotations: [{ xref: 'paper', x: 1, yref: 'y', y: 1.5, text: 'target' }]
    }), ['xaxis']);
});

test('ignores missing marks and labels without finite numeric values', () => {
    const marks = ['', '   ', '-', '–', '—', '.', 'N/A', 'na', 'NULL', 'NaN', 'None'];
    const gdMarks = {
        _fullData: [{
            type: 'bar',
            visible: true,
            x: ['2024', ...marks],
            y: [10, ...marks.map(() => 5)]
        }],
        _fullLayout: { xaxis: linearAxis(), yaxis: linearAxis() }
    };
    assert.deepEqual(droppedLabelAxes(gdMarks, {}), []);

    const gdNoValue = {
        _fullData: [{
            type: 'bar',
            visible: true,
            x: ['2024', '2025(전망)', '합계', '기타', '미정'],
            y: [10, null, undefined, '', 'abc']
        }],
        _fullLayout: { xaxis: linearAxis(), yaxis: linearAxis() }
    };
    assert.deepEqual(droppedLabelAxes(gdNoValue, {}), []);
});

test('handles second axes and skips missing internals without throwing', () => {
    const gd = {
        _fullData: [
            { type: 'bar', visible: true, xaxis: 'x2', yaxis: 'y2', x: ['2024', '2025(전망)'], y: [1, 2] },
            { type: 'bar', visible: true, xaxis: 'x2', yaxis: 'y2', x: ['2024', '합계'], y: [3, 4] }
        ],
        _fullLayout: { xaxis2: linearAxis(), yaxis2: linearAxis() }
    };
    assert.deepEqual(droppedLabelAxes(gd, {}), ['xaxis2']);
    assert.deepEqual(droppedLabelAxes(gd, { annotations: [{ xref: 'x2', x: 2024, y: 1 }] }), []);

    assert.deepEqual(droppedLabelAxes(null, {}), []);
    assert.deepEqual(droppedLabelAxes({}, {}), []);
    assert.deepEqual(droppedLabelAxes({ _fullData: [{}], _fullLayout: {} }, {}), []);
    assert.deepEqual(droppedLabelAxes({
        _fullData: [{ type: 'bar', visible: true, x: ['2025(전망)'], y: [1] }],
        _fullLayout: { xaxis: { type: 'linear' } }
    }, {}), []);
});

const pluginCode = buildPlugin();

async function setupChartHost(plotlyStub) {
    const readyCallbacks = [];
    const errors = [];
    const window = {
        setTimeout(fn) { fn(); return 1; },
        clearTimeout() {}
    };
    const obsidian = {
        Plugin: class {
            async loadData() { return {}; }
            registerMarkdownCodeBlockProcessor(name, fn) { if (name === 'plotly') this.processor = fn; }
            addCommand() {}
            registerEvent() {}
            addSettingTab() {}
            registerView() {}
        },
        ItemView: class {},
        MarkdownView: class {},
        TFile: class {},
        PluginSettingTab: class {},
        Setting: class {},
        MarkdownRenderChild: class {
            constructor(containerEl) { this.containerEl = containerEl; this._loaded = false; }
            load() { this._loaded = true; }
            unload() { if (this._loaded) { this._loaded = false; this.onunload?.(); } }
        },
        Notice: class { hide() {} },
        parseYaml: source => JSON.parse(source),
        stringifyYaml: value => JSON.stringify(value)
    };
    const stubs = {
        obsidian,
        d3: { version: 'test' },
        'plotly.js-dist-min': { newPlot() {}, relayout: async () => {}, purge() {}, ...plotlyStub }
    };
    const module = { exports: {} };
    const context = vm.createContext({
        window,
        document: { createElement: () => ({}) },
        console: { log() {}, error(err) { errors.push(err); } },
        module,
        exports: module.exports,
        require: name => stubs[name],
        WeakRef,
        structuredClone,
        Promise,
        AbortController,
        AbortSignal
    });
    vm.runInContext('Array.prototype.contains = Array.prototype.includes;', context);
    vm.runInContext(pluginCode, context);
    const plugin = new module.exports.default();
    plugin.manifest = { id: 'chart-hands', name: 'Chart Hands', version: 'test' };
    plugin.app = {
        workspace: {
            onLayoutReady(fn) { readyCallbacks.push(fn); },
            trigger() {},
            on() {},
            getActiveViewOfType() { return null; },
            getLeavesOfType() { return []; }
        },
        vault: {}
    };
    await plugin.onload();
    const ready = async () => {
        readyCallbacks.splice(0).forEach(fn => fn());
        for (let i = 0; i < 20; i++) await Promise.resolve();
    };
    const fakeEl = () => {
        const gd = {
            style: { setProperty() {} },
            classList: { toggle() {} },
            clientWidth: 500,
            querySelectorAll: () => [],
            on(event) { this.events.push(event); },
            events: [],
            win: { ResizeObserver: class { observe() {} disconnect() {} } },
            remove() { this.removed = true; }
        };
        return {
            ownerDocument: { createElement() { return gd; } },
            appended: [],
            appendChild(node) { this.appended.push(node); },
            gd
        };
    };
    const newCtx = () => {
        const children = [];
        return { children, addChild(c) { children.push(c); c.load(); } };
    };
    return { plugin, ready, fakeEl, newCtx, errors };
}

test('PlotlyChart runs one relayout after a dropped label and none when all labels map', async () => {
    const relayouts = [];
    const h = await setupChartHost({
        newPlot: async (gd, data) => {
            gd._fullData = data.map(trace => ({ visible: true, ...trace }));
            gd._fullLayout = { width: 500, height: 450, xaxis: linearAxis(), yaxis: linearAxis() };
        },
        relayout: async (gd, update) => { relayouts.push({ gd, update }); }
    });

    const el1 = h.fakeEl();
    const ctx1 = h.newCtx();
    const p1 = h.plugin.processor(JSON.stringify({
        data: [{ type: 'bar', x: ['2024', '2025(전망)'], y: [10, 20] }],
        layout: {}
    }), el1, ctx1);
    await h.ready();
    await p1;
    assert.equal(relayouts.length, 1);
    assert.deepEqual(JSON.parse(JSON.stringify(relayouts[0].update)), { 'xaxis.type': 'category' });
    assert.deepEqual(el1.gd.events, ['plotly_afterplot']);

    const el2 = h.fakeEl();
    const ctx2 = h.newCtx();
    await h.plugin.processor(JSON.stringify({
        data: [{ type: 'bar', x: ['2024', '2025'], y: [10, 20] }],
        layout: {}
    }), el2, ctx2);
    assert.equal(relayouts.length, 1);
    assert.deepEqual(el2.gd.events, ['plotly_afterplot']);
    h.plugin.onunload();
});

test('PlotlyChart skips relayout after destroy and purges if destroyed during relayout', async () => {
    let finishPlot;
    let finishRelayout;
    let enteredRelayout;
    const relayoutEntered = new Promise(resolve => { enteredRelayout = resolve; });
    const relayouts = [];
    const purges = [];
    let phase = 'before-relayout';
    const h = await setupChartHost({
        newPlot: (gd, data) => {
            gd._fullData = data.map(trace => ({ visible: true, ...trace }));
            gd._fullLayout = { width: 500, height: 450, xaxis: linearAxis(), yaxis: linearAxis() };
            if (phase === 'before-relayout') return new Promise(resolve => { finishPlot = resolve; });
            return Promise.resolve();
        },
        relayout: (gd, update) => {
            relayouts.push(update);
            enteredRelayout();
            return new Promise(resolve => { finishRelayout = resolve; });
        },
        purge: gd => { purges.push(gd); }
    });

    const el1 = h.fakeEl();
    const ctx1 = h.newCtx();
    const p1 = h.plugin.processor(JSON.stringify({
        data: [{ type: 'bar', x: ['2024', '2025(전망)'], y: [10, 20] }]
    }), el1, ctx1);
    await h.ready();
    ctx1.children.forEach(child => child.unload());
    finishPlot();
    await p1;
    assert.equal(relayouts.length, 0);
    assert.equal(purges.length, 2);
    assert.equal(el1.gd.events.length, 0);

    phase = 'during-relayout';
    const el2 = h.fakeEl();
    const ctx2 = h.newCtx();
    const p2 = h.plugin.processor(JSON.stringify({
        data: [{ type: 'bar', x: ['2024', '2025(전망)'], y: [10, 20] }]
    }), el2, ctx2);
    await relayoutEntered;
    ctx2.children.forEach(child => child.unload());
    finishRelayout();
    await p2;
    assert.equal(relayouts.length, 1);
    assert.equal(purges.length, 4);
    assert.equal(el2.gd.events.length, 0);
    h.plugin.onunload();
});

test('a throwing guard or failing relayout is logged and still leaves a drawn chart', async () => {
    const h = await setupChartHost({
        newPlot: async (gd, data) => {
            gd._fullData = data.map(trace => ({ visible: true, ...trace }));
            gd._fullLayout = {
                width: 500,
                height: 450,
                xaxis: { type: 'linear', d2c() { throw new Error('d2c failed'); } },
                yaxis: linearAxis()
            };
        },
        relayout: async () => { throw new Error('should not be called'); }
    });

    const el = h.fakeEl();
    const ctx = h.newCtx();
    const done = h.plugin.processor(JSON.stringify({
        data: [{ type: 'bar', x: ['2024', '2025(전망)'], y: [10, 20] }]
    }), el, ctx);
    await h.ready();
    await done;
    assert.equal(h.errors.length, 1);
    assert.match(h.errors[0].message, /d2c failed/);
    assert.deepEqual(el.gd.events, ['plotly_afterplot']);
    assert.equal(el.appended.length, 1);
    h.plugin.onunload();

    const h2 = await setupChartHost({
        newPlot: async (gd, data) => {
            gd._fullData = data.map(trace => ({ visible: true, ...trace }));
            gd._fullLayout = { width: 500, height: 450, xaxis: linearAxis(), yaxis: linearAxis() };
        },
        relayout: async () => { throw new Error('relayout failed'); }
    });
    const el2 = h2.fakeEl();
    const ctx2 = h2.newCtx();
    const done2 = h2.plugin.processor(JSON.stringify({
        data: [{ type: 'bar', x: ['2024', '2025(전망)'], y: [10, 20] }]
    }), el2, ctx2);
    await h2.ready();
    await done2;
    assert.equal(h2.errors.length, 1);
    assert.match(h2.errors[0].message, /relayout failed/);
    assert.deepEqual(el2.gd.events, ['plotly_afterplot']);
    assert.equal(el2.appended.length, 1);
    h2.plugin.onunload();
});
