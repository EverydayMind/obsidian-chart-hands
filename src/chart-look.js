import { chartDisplay } from './chart-facts.js';

const WIDTH = 700, HEIGHT = 420;
const MIN_ROW_SIZE = 8;
const TITLE_SIZE = { slides: 22, default: 17 };
const fontSize = style => (style === 'slides' ? 16 : 13);
const HANGUL = /[가-힣]/;

const textWidth = (text, size) => size * [...String(text)].reduce((sum, char) => sum
    + (/[\u1100-\uFFDC]/.test(char) ? 1 : /[.,\s]/.test(char) ? 0.3 : 0.58), 0);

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

export function fitValueLabels(definition, args, count) {
    const { data, layout } = definition, base = fontSize(args.style);
    const bars = data.filter(trace => trace.type === 'bar').length;
    const clear = trace => { for (const key of ['text', 'texttemplate', 'textposition', 'cliponaxis']) delete trace[key]; };
    let dropBars = false;
    for (const [i, trace] of data.entries()) {
        if (!['bar', 'waterfall'].includes(trace.type) || !trace.texttemplate) continue;
        const horizontal = trace.orientation === 'h';
        const room = (horizontal ? plotHeight(layout, args) : WIDTH - 90) / (count * (args.stacked ? 1 : Math.max(1, bars)));
        const texts = Array.isArray(trace.text) ? trace.text : chartDisplay(args)[i].strings;
        const need = horizontal ? (trace.textfont?.size ?? base) * 1.05 : Math.max(0, ...texts.map(text => textWidth(text ?? '', base)));
        if (need > room) {
            if (trace.type === 'bar') dropBars = true;
            else clear(trace);
        }
    }
    if (dropBars) for (const trace of data) if (trace.type === 'bar' && trace.texttemplate) clear(trace);
}

export function showUnit(definition, args, korean) {
    const { data, layout } = definition, unit = args.unit;
    if (!unit || !['line', 'area', 'bar', 'barh', 'combo', 'waterfall'].includes(args.type)
        || data.some(trace => (trace.type !== 'waterfall' && trace.texttemplate) || trace.yaxis === 'y2')) return;
    const key = args.type === 'barh' ? 'xaxis' : 'yaxis';
    if (layout[key]?.title?.text) return;
    const written = [args.title, ...args.series.map(entry => entry.name)].some(text => typeof text === 'string'
        && [...text.matchAll(/[([（［]([^)\]）］]*)[)\]）］]/g)].some(match => match[1].includes(unit) || match[1].replace(/&#36;/g, '$').includes(unit)));
    if (!written) layout[key] = { ...layout[key], title: { text: korean ? `단위: ${unit}` : unit } };
}
