import { buildChartDefinition, CHART_TYPES, validateBuildArgs } from './chart-builder.js';
import { drawChart } from './block-image.js';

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
const escapeHtml = value => value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const literal = value => escapeHtml(value).split('$').join('&#36;');
// One '$' cannot open a math delimiter pair, so single-dollar units keep currency formatting.
const literalUnit = value => {
    const escaped = escapeHtml(value);
    return escaped.indexOf('$') === escaped.lastIndexOf('$') ? escaped : escaped.split('$').join('&#36;');
};

/** Only plain builder inputs, no arbitrary Plotly definition, markup or external sources. */
export function parseStaticChart(source, { encodeText = true, locale = 'ko' } = {}) {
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
    if (strict) validateBuildArgs(args, locale);
    if (encodeText) {
        for (const key of ['title', 'x_title', 'y_title', 'y2_title', 'caption']) if (args[key] !== undefined) args[key] = literal(args[key]);
        if (args.unit !== undefined) args.unit = literalUnit(args.unit);
        if (args.target?.label !== undefined) args.target.label = literal(args.target.label);
        if (args.highlight?.labels) args.highlight.labels = args.highlight.labels.map(literal);
        for (const key of ['labels', 'parents']) if (args[key] !== undefined) args[key] = args[key].map(literal);
        for (const series of args.series) {
            if (series.name !== undefined) series.name = literal(series.name);
            if (series.text !== undefined) series.text = series.text.map(literal);
        }
    }
    return buildChartDefinition(args, { mode: 'legacy', locale });
}

/** Produces PNG bytes in memory only; caller is responsible for source binding and approval. */
export async function renderStaticChart(source, { document, loadPlotly, signal, timeoutMs = 30000, locale = 'ko' }) {
    const definition = parseStaticChart(source, { locale });
    if (!Number.isFinite(timeoutMs) || timeoutMs < 1 || timeoutMs > 30000) throw new Error('Invalid static chart timeout.');
    const layout = { ...definition.layout, width: 700, height: 420 };
    if (layout.xaxis && typeof layout.xaxis === 'object' && Object.hasOwn(layout.xaxis, 'rangeslider')) {
        layout.xaxis = { ...layout.xaxis };
        delete layout.xaxis.rangeslider;
    }
    const bytes = await drawChart(definition, {
        document, loadPlotly, signal, timeoutMs, layout, width: 700, height: 420, scale: 10 / 7, urlLimit: 12_000_000,
        config: { staticPlot: true, responsive: false, displayModeBar: false, showSendToCloud: false }
    });
    return { bytes, width: 1000, height: 600 };
}
