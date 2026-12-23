import { buildChartDefinition, CHART_TYPES } from './chart-builder.js';
import { captionIndices, placeCaptions } from './caption-placement.js';
import { titlePlacer } from './title-placement.js';

// A distinct internal API for frozen report inputs, not the Markdown renderer.
export const STATIC_CHART_API = Symbol.for('dev.chart-hands.static-chart-v1');
const TOP_KEYS = new Set(['type', 'title', 'labels', 'parents', 'measure', 'series', 'x_title', 'y_title', 'y2_title', 'stacked', 'bins', 'range_slider', 'style', 'target', 'highlight', 'unit', 'caption', 'averaged']);
const SERIES_KEYS = new Set(['name', 'values', 'x', 'size', 'text', 'kind', 'secondary', 'quantity']);
const text = (value, max) => typeof value === 'string' && value.length <= max
    && !Array.from(value).some(char => char.codePointAt(0) < 32 || char.codePointAt(0) === 127);
const stringArray = (value, maxItems, maxChars) => Array.isArray(value) && value.length <= maxItems && value.every(item => text(item, maxChars));
const numberArray = (value) => Array.isArray(value) && value.length <= 2000 && value.every(item => item === null || typeof item === 'number' && Number.isFinite(item));
const object = (value, keys) => value !== null && typeof value === 'object' && !Array.isArray(value) && Object.keys(value).every(key => keys.has(key));
const invalid = () => { throw new Error('Invalid or unsupported static chart data. Use bounded plain JSON without control characters.'); };
// Plotly interprets HTML-like markup and dollar-delimited math. Encode user text
// exactly once, so it is displayed literally and cannot activate those paths.
const literal = value => value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').split('$').join('&#36;');

/** Only plain builder inputs, no arbitrary Plotly definition, markup or external sources. */
export function parseStaticChart(source) {
    if (typeof source !== 'string' || source.length > 200000) return invalid();
    let args;
    try { args = JSON.parse(source); } catch { return invalid(); }
    if (!object(args, TOP_KEYS) || !CHART_TYPES.includes(args.type)) return invalid();
    const strict = ['target', 'highlight', 'unit', 'caption'].some(key => Object.hasOwn(args, key)) || args.series?.some(s => s && Object.hasOwn(s, 'quantity')) || ['report', 'print', 'slides'].includes(args.style);
    for (const key of ['title', 'x_title', 'y_title', 'y2_title', 'unit', 'caption']) {
        if (args[key] !== undefined && !text(args[key], key === 'unit' ? 12 : ['title', 'caption'].includes(key) ? 200 : 100)) return invalid();
    }
    if (args.target !== undefined && (!object(args.target, new Set(['value', 'label', 'series'])) || args.target.label !== undefined && !text(args.target.label, 100))) return invalid();
    if (args.highlight !== undefined && (!object(args.highlight, new Set(['labels', 'top', 'bottom', 'below_target', 'above_target'])) || args.highlight.labels !== undefined && !stringArray(args.highlight.labels, 50, 100))) return invalid();
    for (const key of ['labels', 'parents', 'measure']) {
        if (args[key] !== undefined && !stringArray(args[key], 200, 100)) return invalid();
    }
    if (args.measure && args.measure.some(item => !['relative', 'total', 'absolute'].includes(item))) return invalid();
    if (args.style !== undefined && !['clean', 'plain', 'report', 'print', 'slides'].includes(args.style)) return invalid();
    for (const key of ['stacked', 'range_slider', 'averaged']) if (args[key] !== undefined && typeof args[key] !== 'boolean') return invalid();
    if (args.bins !== undefined && (!Number.isInteger(args.bins) || args.bins < 1 || args.bins > 200)) return invalid();
    const maxSeries = args.type === 'heatmap' ? 30 : 12;
    if (!Array.isArray(args.series) || args.series.length < 1 || args.series.length > maxSeries) return invalid();
    let total = 0;
    for (const series of args.series) {
        if (!object(series, SERIES_KEYS) || !numberArray(series.values) || !series.values.length) return invalid();
        total += series.values.length;
        for (const key of ['x', 'size']) if (series[key] !== undefined && !numberArray(series[key])) return invalid();
        if (series.name !== undefined && !text(series.name, 100)) return invalid();
        if (series.text !== undefined && !stringArray(series.text, 2000, 100)) return invalid();
        if (series.kind !== undefined && !['bar', 'line', 'area'].includes(series.kind)) return invalid();
        if (series.secondary !== undefined && typeof series.secondary !== 'boolean') return invalid();
        if (series.quantity !== undefined && !['value', 'share', 'rate', 'ratio', 'difference'].includes(series.quantity)) return invalid();
    }
    if (total > 10000) return invalid();
    if (args.series.some(series => series.quantity !== undefined)) Object.defineProperty(args, 'calculatedValues', { value: true });
    for (const key of ['title', 'x_title', 'y_title', 'y2_title', 'unit', 'caption']) if (args[key] !== undefined) args[key] = literal(args[key]);
    if (args.target?.label !== undefined) args.target.label = literal(args.target.label);
    if (args.highlight?.labels) args.highlight.labels = args.highlight.labels.map(literal);
    for (const key of ['labels', 'parents']) if (args[key] !== undefined) args[key] = args[key].map(literal);
    for (const series of args.series) {
        if (series.name !== undefined) series.name = literal(series.name);
        if (series.text !== undefined) series.text = series.text.map(literal);
    }
    return buildChartDefinition(args, { mode: strict ? 'strict' : 'legacy' });
}

/** Keep the caller responsive even if Plotly or its loader never settles. */
function waitFor(promise, signal, deadline, timers) {
    return new Promise((resolve, reject) => {
        let done = false;
        const finish = (callback, value) => {
            if (done) return;
            done = true; timers.clearTimeout(timer); signal?.removeEventListener('abort', aborted); callback(value);
        };
        const aborted = () => finish(reject, signal.reason ?? new Error('Chart rendering cancelled.'));
        const timer = timers.setTimeout(() => finish(reject, new Error('Static chart rendering timed out.')), Math.max(0, deadline - Date.now()));
        signal?.addEventListener('abort', aborted, { once: true });
        if (signal?.aborted) aborted();
        Promise.resolve(promise).then(value => finish(resolve, value), error => finish(reject, error));
    });
}

/** Produces PNG bytes in memory only; caller is responsible for source binding and approval. */
export async function renderStaticChart(source, { document, loadPlotly, signal, timeoutMs = 30000 }) {
    const definition = parseStaticChart(source);
    const placeTitle = titlePlacer(definition.layout);
    if (!Number.isFinite(timeoutMs) || timeoutMs < 1 || timeoutMs > 30000) throw new Error('Invalid static chart timeout.');
    const deadline = Date.now() + timeoutMs;
    const timers = document.defaultView;
    if (!timers) throw new Error('Static chart requires a window.');
    const assertLive = () => {
        signal?.throwIfAborted();
        if (Date.now() >= deadline) throw new Error('Static chart rendering timed out.');
    };
    assertLive();
    const plotly = await waitFor(loadPlotly(), signal, deadline, timers);
    assertLive();
    const container = document.createElement('div');
    Object.assign(container.style, { position: 'fixed', left: '-10000px', top: '0', width: '700px', height: '420px', pointerEvents: 'none' });
    document.body.appendChild(container);
    const purge = () => { try { plotly.purge(container); } catch { /* Plotly may not have finished initializing. */ } };
    const waitForStage = async operation => {
        let pending = true;
        const tracked = Promise.resolve(operation).then(value => { pending = false; return value; }, error => { pending = false; throw error; });
        try { return await waitFor(tracked, signal, deadline, timers); }
        catch (error) {
            // A timed-out Plotly operation may still initialize resources later.
            // Clean up again after it settles, without awaiting or retrying it.
            if (pending) void tracked.then(purge, purge);
            throw error;
        }
    };
    try {
        const layout = { ...definition.layout, width: 700, height: 420 };
        if (layout.xaxis && typeof layout.xaxis === 'object' && Object.hasOwn(layout.xaxis, 'rangeslider')) {
            layout.xaxis = { ...layout.xaxis };
            delete layout.xaxis.rangeslider;
        }
        await waitForStage(plotly.newPlot(container, definition.data, layout, { staticPlot: true, responsive: false, displayModeBar: false, showSendToCloud: false }));
        assertLive();
        const indices = captionIndices(definition.layout);
        if (typeof plotly.relayout === 'function' && container._fullLayout && typeof container.querySelector === 'function') {
            try {
                const isLive = () => {
                    assertLive();
                    return true;
                };
                await waitForStage(placeTitle(plotly, container, isLive));
                await waitForStage(placeCaptions(plotly, container, indices, isLive));
            }
            catch (error) {
                assertLive();
                console.error(error);
            }
            assertLive();
        }
        const url = await waitForStage(plotly.toImage(container, { format: 'png', width: 700, height: 420, scale: 10 / 7 }));
        assertLive();
        if (typeof url !== 'string' || !url.startsWith('data:image/png;base64,') || url.length > 12_000_000) throw new Error('Invalid chart image.');
        const binary = document.defaultView.atob(url.slice(22));
        assertLive();
        const bytes = Uint8Array.from(binary, char => char.charCodeAt(0));
        assertLive();
        if (bytes.length < 8 || [137, 80, 78, 71, 13, 10, 26, 10].some((value, index) => bytes[index] !== value)) throw new Error('Invalid chart image.');
        return { bytes, width: 1000, height: 600 };
    } finally {
        try { purge(); } finally { container.remove(); }
    }
}
