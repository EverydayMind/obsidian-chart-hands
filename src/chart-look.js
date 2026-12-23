import { chartDisplay, unitParts } from './chart-facts.js';

const WIDTH = 700, HEIGHT = 420;
const MIN_ROW_SIZE = 8;
const TITLE_SIZE = { slides: 22, default: 17 };
const fontSize = style => (style === 'slides' ? 16 : 13);
const HANGUL = /[가-힣]/;

const textWidth = (text, size) => size * [...String(text)].reduce((sum, char) => sum
    + (/[\u1100-\uFFDC]/.test(char) ? 1 : /[.,\s]/.test(char) ? 0.3 : 0.58), 0);

const axisTitleText = axis => (typeof axis?.title === 'string' ? axis.title : axis?.title?.text);
const normalizeUnit = text => String(text).replace(/&#36;/g, '$').replace(/\s+/g, '');
const axisHasUnit = (title, unit) => typeof title === 'string' && Boolean(unit)
    && [...title.replace(/<[^<>]*>/g, '').matchAll(/[([（［]([^)\]）］]*)[)\]）］]/g)].some(match => normalizeUnit(match[1]) === normalizeUnit(unit));
const axisUnitTitle = (unit, korean) => (korean ? `단위: ${unit}` : unit);

function stripUnit(text, unit) {
    if (typeof text !== 'string' || !text || !unit) return text;
    const [prefix, suffix] = unitParts(unit);
    if ((prefix && !text.startsWith(prefix)) || (suffix && !text.endsWith(suffix))) return text;
    return text.slice(prefix.length, suffix ? text.length - suffix.length : text.length);
}

// The chart's own words decide its language; the app language only when it has no title to go by.
export const isKoreanChart = (args, locale) => [args.title, args.x_title, args.y_title, args.y2_title, args.unit, ...(args.series ?? []).map(entry => entry?.name)]
    .some(text => typeof text === 'string' && HANGUL.test(text)) || (!args.title && locale === 'ko');

function legendRows(names, size) {
    const items = names.map(name => textWidth(name, size) + 45), room = WIDTH - 80;
    if (items.reduce((sum, item) => sum + item, 0) <= room) return 1;
    // Plotly makes every entry as wide as the longest one when the legend wraps.
    return Math.ceil(items.length / Math.max(1, Math.floor(room / Math.max(...items))));
}

export function topMargin({ title, legendNames = [], style }) {
    if (!legendNames.length) return title ? 60 : 24;
    const size = fontSize(style);
    return (title ? 84 : 48) + (legendRows(legendNames, size) - 1) * Math.round(size * 1.5);
}

export const titlePlace = style => ({ y: 0.965, yanchor: 'top', yref: 'container', font: { size: TITLE_SIZE[style] ?? TITLE_SIZE.default } });

export function targetSide(data, axis, target, count, stacked) {
    const members = data.filter(trace => (trace.yaxis ?? 'y') === axis && Array.isArray(trace.y));
    const bars = members.filter(trace => trace.type === 'bar').map(trace => trace.y);
    const lines = members.filter(trace => trace.type !== 'bar').map(trace => trace.y);
    const heights = i => {
        const values = bars.map(y => y[i]).filter(Number.isFinite);
        return stacked && values.length ? [values.reduce((sum, value) => sum + value, 0)] : values;
    };
    const cover = Math.max(1, Math.ceil(count * 0.22));
    // Bars can run under the label and lines can cross it.
    const room = from => Math.min(...Array.from({ length: cover }, (_, k) => from + k).flatMap(i => [
        ...heights(i).map(value => Math.max(0, target - value)),
        ...lines.map(y => y[i]).filter(Number.isFinite).map(value => Math.abs(value - target))
    ]));
    return room(0) > room(count - cover) * 1.2 ? 'left' : 'right';
}

const plotHeight = (layout, args) => HEIGHT - (layout.margin?.t ?? 60) - (args.caption ? 90 : 60);

export function fitRows(definition, args, rows) {
    if (!['barh', 'heatmap'].includes(args.type)) return;
    const { data, layout } = definition, base = fontSize(args.style), height = plotHeight(layout, args);
    const size = Math.min(base, Math.max(MIN_ROW_SIZE, Math.floor(height / (rows * 1.3))));
    if (size >= base) return;
    layout.yaxis = { ...layout.yaxis, tickfont: { size } };
    if (rows * MIN_ROW_SIZE * 1.1 <= height) Object.assign(layout.yaxis, { tickmode: 'linear', tick0: 0, dtick: 1 });
    if (args.type === 'barh') for (const trace of data) if (trace.type === 'bar') trace.textfont = { ...trace.textfont, size };
}

export function labelHighlighted(data, args, labels) {
    const chosen = args.highlight?.labels;
    const bars = data.filter(trace => trace.type === 'bar');
    if (!chosen || bars.length < 2 || args.stacked) return;
    const displays = chartDisplay(args);
    data.forEach((trace, i) => {
        if (trace.type !== 'bar') return;
        trace.text = labels.map((label, n) => (chosen.includes(label) && Number.isFinite(args.series[i].values[n]) ? displays[i].strings[n] : ''));
        Object.assign(trace, { texttemplate: '%{text}', textposition: 'outside', cliponaxis: false });
    });
}

export function fitValueLabels(definition, args, count, korean = isKoreanChart(args)) {
    const { data, layout } = definition, base = fontSize(args.style);
    const bars = data.filter(trace => trace.type === 'bar').length;
    const clear = trace => { for (const key of ['text', 'texttemplate', 'textposition', 'cliponaxis']) delete trace[key]; };
    const displays = chartDisplay(args);
    const maxWidth = texts => Math.max(0, ...texts.map(text => textWidth(text ?? '', base)));
    let dropBars = false;
    const barPlans = [];
    for (const [i, trace] of data.entries()) {
        if (!['bar', 'waterfall'].includes(trace.type) || !trace.texttemplate) continue;
        const horizontal = trace.orientation === 'h';
        const room = (horizontal ? plotHeight(layout, args) : WIDTH - 90) / (count * (args.stacked ? 1 : Math.max(1, bars)));
        const hasText = Array.isArray(trace.text);
        const texts = hasText ? trace.text : displays[i].strings;
        const need = horizontal ? (trace.textfont?.size ?? base) * 1.05 : maxWidth(texts);
        if (trace.type === 'waterfall') {
            if (need > room) clear(trace);
            continue;
        }
        if (horizontal) {
            if (need > room) dropBars = true;
            continue;
        }
        const entry = displays[i];
        const displayedUnit = hasText
            ? (entry.quantity === 'difference' && entry.unit === '%' ? '%p' : entry.unit)
            : (args.unit || '');
        const axisKey = trace.yaxis === 'y2' ? 'yaxis2' : 'yaxis';
        barPlans.push({ trace, hasText, texts, displayedUnit, axisKey, room, overflow: need > room });
    }
    if (!dropBars && barPlans.some(plan => plan.overflow)) {
        const axesToStrip = new Set(barPlans.filter(plan => plan.overflow).map(plan => plan.axisKey));
        const titlesToWrite = new Map();
        const strips = [];
        for (const axisKey of axesToStrip) {
            const members = barPlans.filter(plan => plan.axisKey === axisKey);
            const title = axisTitleText(layout[axisKey]);
            const untitled = !title;
            const unitsOnAxis = new Set();
            for (const plan of members) {
                if (!plan.displayedUnit) { dropBars = true; break; }
                const bareTexts = plan.texts.map(text => stripUnit(text, plan.displayedUnit));
                if (maxWidth(bareTexts) > plan.room) { dropBars = true; break; }
                if (!untitled && !axisHasUnit(title, plan.displayedUnit)) { dropBars = true; break; }
                unitsOnAxis.add(plan.displayedUnit);
                strips.push({ plan, bareTexts });
            }
            if (dropBars) break;
            // A line without labels is read against the same axis title.
            for (const [i, trace] of data.entries()) {
                if ((trace.yaxis === 'y2' ? 'yaxis2' : 'yaxis') !== axisKey || members.some(plan => plan.trace === trace)) continue;
                const { unit, quantity } = displays[i] ?? {};
                unitsOnAxis.add(quantity === 'difference' && unit === '%' ? '%p' : unit);
            }
            if (untitled) {
                if (unitsOnAxis.size !== 1) { dropBars = true; break; }
                titlesToWrite.set(axisKey, [...unitsOnAxis][0]);
            }
        }
        if (!dropBars) {
            for (const { plan, bareTexts } of strips) {
                if (plan.hasText) plan.trace.text = bareTexts;
                else plan.trace.texttemplate = stripUnit(plan.trace.texttemplate, plan.displayedUnit);
            }
            for (const [axisKey, unit] of titlesToWrite) {
                layout[axisKey] = { ...layout[axisKey], title: { text: axisUnitTitle(unit, korean) } };
            }
        }
    }
    if (dropBars) for (const trace of data) if (trace.type === 'bar' && trace.texttemplate) clear(trace);
}

export function padNegativeHorizontalBars(definition) {
    const { data, layout } = definition;
    if (!Array.isArray(data) || !layout || layout.barmode === 'stack') return;
    if (layout.xaxis?.range !== undefined || layout.xaxis?.autorange === false) return;
    const shown = trace => trace?.visible === undefined || trace.visible === true;
    const bars = data.filter(trace => trace?.type === 'bar' && trace.orientation === 'h' && shown(trace)
        && trace.texttemplate && trace.textposition === 'outside' && Array.isArray(trace.x));
    if (!bars.length) return;
    const base = layout.font?.size ?? fontSize();
    const tickSize = layout.yaxis?.tickfont?.size ?? base;
    const categories = data.flatMap(trace => Array.isArray(trace?.y) ? trace.y : []);
    const categoryWidth = categories.length ? Math.max(...categories.map(cat => textWidth(cat ?? '', tickSize))) : 0;
    const yTitleRoom = axisTitleText(layout.yaxis) ? Math.round(tickSize * 1.9) : 0;
    const leftMargin = Math.min(WIDTH * 0.45, Math.max(layout.margin?.l ?? 50, categoryWidth + 24 + yTitleRoom));
    const rightMargin = layout.margin?.r ?? 30;
    const plotWidth = Math.max(180, WIDTH - leftMargin - rightMargin);
    let maxVal = 0;
    let rightLabelWidth = 0;
    const negatives = [];
    for (const trace of bars) {
        const size = trace.textfont?.size ?? base;
        const hasText = Array.isArray(trace.text);
        trace.x.forEach((value, i) => {
            if (!Number.isFinite(value)) return;
            const label = hasText ? trace.text[i] : String(value).replace(/^-/, '−');
            if (typeof label !== 'string' || !label) return;
            const width = textWidth(label, size);
            if (value > maxVal) {
                maxVal = value;
                rightLabelWidth = width + 10;
            }
            else if (value === maxVal && value > 0) {
                rightLabelWidth = Math.max(rightLabelWidth, width + 10);
            }
            if (value < 0) negatives.push({ value, width: width + 16 });
        });
    }
    if (!negatives.length) return;
    for (const shape of layout.shapes ?? []) {
        if (shape?.type === 'line' && shape.xref === 'x' && Number.isFinite(shape.x0)) maxVal = Math.max(maxVal, shape.x0);
    }
    for (const trace of data) {
        if (trace?.type === 'bar' && trace.orientation === 'h' && shown(trace) && Array.isArray(trace.x)) {
            for (const value of trace.x) if (Number.isFinite(value) && value > maxVal) maxVal = value;
        }
    }
    const effectiveWidth = Math.max(120, plotWidth - Math.min(rightLabelWidth, plotWidth * 0.3));
    let low = Infinity;
    for (const { value, width } of negatives) {
        const neededWidth = Math.min(width, effectiveWidth * 0.45);
        const bound = value - (neededWidth / (effectiveWidth - neededWidth)) * (maxVal - value);
        if (Number.isFinite(bound) && bound < low) low = bound;
    }
    if (!Number.isFinite(low) || low >= 0) return;
    const includeValue = Number(low.toPrecision(4));
    const existing = Array.isArray(layout.xaxis?.autorangeoptions?.include) ? layout.xaxis.autorangeoptions.include : [];
    const existingNeg = existing.filter(value => Number.isFinite(value) && value < 0);
    const nonNeg = existing.filter(value => !Number.isFinite(value) || value >= 0);
    const minNeg = existingNeg.length ? Math.min(includeValue, ...existingNeg) : includeValue;
    layout.xaxis = {
        ...layout.xaxis,
        autorangeoptions: { ...layout.xaxis?.autorangeoptions, include: [...nonNeg, minNeg] }
    };
}

// Names above the points are cut at the edge of the plot: widen the axis until the outermost ones fit.
export function padPointNames({ data, layout }) {
    if (layout.xaxis?.range !== undefined || layout.xaxis?.autorange === false) return;
    const size = layout.font?.size ?? fontSize();
    const width = WIDTH - (layout.margin?.l ?? 80) - (layout.margin?.r ?? 30);
    const names = data.filter(trace => trace.type === 'scatter' && trace.mode === 'markers+text' && Array.isArray(trace.text))
        .flatMap(trace => trace.x.flatMap((x, i) => Number.isFinite(x) && Number.isFinite(trace.y[i]) && trace.text[i]
            ? [{ x, half: Math.min(textWidth(trace.text[i], trace.textfont?.size ?? size) / 2 + 6, width * 0.3) }] : []));
    if (!names.length) return;
    const all = data.flatMap(trace => trace.x ?? []).filter(Number.isFinite);
    const min = Math.min(...all), max = Math.max(...all);
    if (min === max) return;
    let low = min, high = max;
    for (let i = 0; i < 20; i++) {
        const perPixel = (high - low) / width;
        low = Math.min(min, ...names.map(name => name.x - name.half * perPixel));
        high = Math.max(max, ...names.map(name => name.x + name.half * perPixel));
    }
    // The automatic range already leaves some room beside the outermost points.
    const spare = (max - min) * 0.05, step = 10 ** (Math.floor(Math.log10(max - min)) - 3);
    const include = [...(low < min - spare ? [low] : []), ...(high > max + spare ? [high] : [])].map(value => Number((Math.round(value / step) * step).toPrecision(12)));
    if (include.length) layout.xaxis = { ...layout.xaxis, autorangeoptions: { ...layout.xaxis?.autorangeoptions, include } };
}

export function showUnit(definition, args, korean) {
    const { data, layout } = definition, unit = args.unit;
    if (!unit || !['line', 'area', 'bar', 'barh', 'combo', 'waterfall'].includes(args.type)
        || data.some(trace => (trace.type !== 'waterfall' && trace.texttemplate) || trace.yaxis === 'y2')) return;
    const key = args.type === 'barh' ? 'xaxis' : 'yaxis';
    if (layout[key]?.title?.text) return;
    const written = [args.title, ...args.series.map(entry => entry.name)].some(text => typeof text === 'string'
        && [...text.matchAll(/[([（［]([^)\]）］]*)[)\]）］]/g)].some(match => match[1].includes(unit) || match[1].replace(/&#36;/g, '$').includes(unit)));
    if (!written) layout[key] = { ...layout[key], title: { text: axisUnitTitle(unit, korean) } };
}
