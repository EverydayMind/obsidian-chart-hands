// Builds a Plotly chart definition for the build_chart agent tool. Pure: no DOM, no Obsidian API.
import { PALETTE } from './chart-guide.js';
import { chartDisplay, displayGroup, highlightIndices, joinUnit, unitParts } from './chart-facts.js';
import { labelAxis, looksNumeric } from './axis-format.js';
import { slicesAcross } from './pie-slices.js';
import { pointsShape } from './plain-readings.js';
import { fitRows, fitValueLabels, isKoreanChart, labelHighlighted, padNegativeHorizontalBars, padPointNames, showUnit, targetSide, titlePlace, topMargin } from './chart-look.js';

export const CHART_TYPES = [
    'line', 'area', 'bar', 'barh', 'combo', 'scatter', 'bubble',
    'pie', 'donut', 'treemap', 'sunburst', 'waterfall', 'funnel',
    'histogram', 'box', 'violin', 'heatmap', 'radar', 'indicator'
];
/** The names a caller can give. A gauge is what an indicator with its dial is called. */
export const CHART_TYPE_NAMES = [...CHART_TYPES, 'gauge'];
// Data shape of each type: labels plus one value per label, raw observations, or x/y points.
const PER_LABEL = ['line', 'area', 'bar', 'barh', 'combo', 'pie', 'donut', 'treemap', 'sunburst', 'waterfall', 'funnel', 'heatmap', 'radar'];
const POINTS = ['scatter', 'bubble'];
export const SINGLE_SERIES_TYPES = ['pie', 'donut', 'treemap', 'sunburst', 'waterfall', 'indicator'];
const NO_AXES = ['pie', 'donut', 'treemap', 'sunburst', 'radar', 'indicator'];
const SECONDARY_AXIS = ['line', 'area', 'bar', 'combo'];
const RANGE_SLIDER = ['line', 'area', 'bar', 'combo', 'scatter', 'bubble'];
const MEASURES = ['relative', 'total', 'absolute'];

// Neighbours in this order, and the last next to the first (a donut), stay apart for colour-blind readers.
const SERIES_COLORS = [PALETTE.primary, PALETTE.series2, PALETTE.series3, PALETTE.highlight, PALETTE.neutral, '#D97706', '#BE185D', '#0891B2'];
const PRINT_COLORS = ['#111827', '#4B5563', '#9CA3AF', '#D1D5DB', '#6B7280'];
const LINE_DASHES = ['solid', 'dash', 'dot', 'dashdot'];
const MARKER_SYMBOLS = ['circle', 'square', 'diamond', 'triangle-up'];
const SEQUENTIAL_SCALE = [[0, '#EFF6FF'], [0.5, '#60A5FA'], [1, '#1E3A8A']];
const DIVERGING_SCALE = [[0, PALETTE.highlight], [0.5, '#F8FAFC'], [1, PALETTE.primary]];
const HEATMAP_TEXT_CELLS = 150;
const BUBBLE_MAX_PX = 40;

// Mixes a #RRGGBB colour 70% toward white (pale version for non-highlighted categories).
const tint = (hex) => /^#[0-9a-f]{6}$/i.test(hex) ? `#${[1, 3, 5].map(i => Math.round(parseInt(hex.slice(i, i + 2), 16) * 0.3 + 255 * 0.7).toString(16).padStart(2, '0')).join('').toUpperCase()}` : '#E2E8F0';
const luma = hex => 0.2126 * parseInt(hex.slice(1, 3), 16) + 0.7152 * parseInt(hex.slice(3, 5), 16) + 0.0722 * parseInt(hex.slice(5, 7), 16);
const highlightPair = style => (style === 'print' ? ['#111827', '#D1D5DB'] : [PALETTE.highlight, '#CBD5E1']);
const fail = (message) => {
    throw new Error(message);
};
export function checkSeriesInputs(series, locale, type) {
    if (!Array.isArray(series)) return;
    const shape = POINTS.includes(type) ? ` ${pointsShape(type, locale)}` : '';
    series.forEach((entry, i) => {
        if (entry && Object.hasOwn(entry, 'column') && Object.hasOwn(entry, 'values')) fail(locale === 'ko'
            ? `series[${i}]에 column과 values가 함께 있습니다. CSV 값이면 values를 빼고 source를 주세요. 숫자를 직접 주면 column을 빼세요.${shape}`
            : `series[${i}] has both column and values. For CSV values, remove values and provide source. For direct numbers, remove column.${shape}`);
    });
}

/** The most categories a call lists, and the most bins of a histogram. */
const MOST_ITEMS = 200;
const MOST_VALUES = 2000, NAME_LENGTH = 100, MOST_NAMES_SHOWN = 30;

/** The lists that stand in the call itself. What a file gives has bounds of its own, and a chart that is stored is drawn as it is. */
export function checkGivenLists(args, locale = 'ko') {
    const ko = locale === 'ko', count = value => value.toLocaleString('en-US');
    const short = (key, list, most, instead) => {
        if (Array.isArray(list) && list.length > most) fail(ko ? `${key}에는 ${count(most)}개까지 줄 수 있습니다(받은 것: ${count(list.length)}개). ${instead[0]}`
            : `${key} takes up to ${count(most)} items (given: ${count(list.length)}). ${instead[1]}`);
    };
    for (const key of ['labels', 'parents', 'measure']) short(key, args[key], MOST_ITEMS, ['묶거나 상위 항목만 고르세요.', 'Group them or pick the largest ones.']);
    (Array.isArray(args.series) ? args.series : []).forEach((entry, i) => {
        if (!entry || typeof entry !== 'object') return;
        for (const key of ['values', 'x', 'size', 'text']) short(`series[${i}].${key}`, entry[key], MOST_VALUES, ['파일에 있는 값이면 source로 읽게 하세요.', 'Let source read values that are in a file.']);
        if (!POINTS.includes(args.type) || !Array.isArray(entry.text)) return;
        const long = entry.text.find(name => String(name).length > NAME_LENGTH);
        if (long !== undefined) fail(ko ? `series[${i}].text의 이름은 ${NAME_LENGTH}자까지입니다: ${String(long).slice(0, 40)}…` : `A name in series[${i}].text has up to ${NAME_LENGTH} characters: ${String(long).slice(0, 40)}…`);
        // Names that do not match the points one by one stand at the wrong ones.
        if (args.source === undefined && Array.isArray(entry.values) && entry.text.length !== entry.values.length) fail(ko
            ? `series[${i}].text의 이름 ${entry.text.length}개가 점 ${entry.values.length}개와 맞지 않습니다. 점마다 이름 하나를 같은 순서로 주고, 이름을 붙이지 않을 점에는 ""를 주세요.`
            : `series[${i}].text has ${entry.text.length} name(s) for ${entry.values.length} points. Give one name for each point, in the same order, and "" for a point without a name.`);
    });
}

export function dropIgnoredKinds(args, ignored) {
    if (!Array.isArray(args?.series) || !Array.isArray(ignored) || !ignored.length) return args;
    const indexes = new Set();
    for (const item of ignored) {
        const match = /^series\[(\d+)\]\.kind$/.exec(item);
        if (match) indexes.add(Number(match[1]));
    }
    if (!indexes.size) return args;
    return {
        ...args,
        series: args.series.map((entry, i) => {
            if (!indexes.has(i) || !entry || typeof entry !== 'object' || Array.isArray(entry) || !Object.hasOwn(entry, 'kind')) return entry;
            const rest = { ...entry };
            delete rest.kind;
            return rest;
        })
    };
}

export function validateBuildArgs(args, locale = 'ko') {
    const { type } = args;
    const series = Array.isArray(args.series) ? args.series : [];
    const text = (ko, en) => (locale === 'ko' ? ko : en);
    const domainErrors = [];
    // Collected rejections come first, so the first reported problem stays the one reported before they were collected.
    const joined = (messages) => {
        const shown = messages.slice(0, 10);
        const message = shown.join('\n');
        return messages.length > shown.length || message.length > 1950
            ? `${message.slice(0, 1900)}\n${text(`문제 ${messages.length}개 중 일부`, `Some of ${messages.length} problems`)}`
            : message;
    };
    const stop = (message) => fail(joined([...domainErrors, message]));
    const error = (ko, en) => stop(text(ko, en));
    const reject = (key, allowed) => { domainErrors.push(text(`${key}은 ${allowed}에만 쓸 수 있습니다. 해당 유형으로 바꾸거나 인자를 빼세요.`, `${key} is only supported for ${allowed}; change the type or omit it.`)); };
    checkSeriesInputs(series, locale, args.source === undefined ? type : undefined);
    if (PER_LABEL.includes(type) && Array.isArray(args.labels)) checkDuplicateLabels(args.labels, locale);
    if (args.style !== undefined && !['clean', 'plain', 'report', 'print', 'slides'].includes(args.style)) reject('style', 'clean, plain, report, print, slides');
    for (const [key, types] of [['parents', ['treemap', 'sunburst']], ['measure', ['waterfall']], ['bins', ['histogram']]]) if (args[key] !== undefined && !types.includes(type)) reject(key, types.join(', '));
    if (type === 'histogram' && args.bins !== undefined && !(Number.isInteger(args.bins) && args.bins >= 1 && args.bins <= MOST_ITEMS)) error(`bins는 1~${MOST_ITEMS}의 정수여야 합니다.`, `bins must be an integer from 1 to ${MOST_ITEMS}.`);
    if (args.range_slider && !RANGE_SLIDER.includes(type)) reject('range_slider', RANGE_SLIDER.join(', '));
    if (args.gauge !== undefined && (type !== 'indicator' || typeof args.gauge !== 'boolean')) reject('gauge', 'indicator (boolean)');
    const expandsSeries = args.source?.analysis?.type === 'pivot';
    const ignored = [];
    series.forEach((s, i) => {
        if (!s || typeof s !== 'object' || Array.isArray(s)) return;
        for (const [key, types] of [['x', POINTS], ['size', ['bubble']], ['sizeColumn', ['bubble']]]) if (s[key] !== undefined && !types.includes(type)) reject(`series[${i}].${key}`, types.join(', '));
        if (s.kind !== undefined && type !== 'combo') {
            if (['line', 'bar', 'area'].includes(type) && s.kind === type) ignored.push(`series[${i}].kind`);
            else reject(`series[${i}].kind`, 'combo');
        }
        if (s.secondary && !SECONDARY_AXIS.includes(type)) reject(`series[${i}].secondary`, SECONDARY_AXIS.join(', '));
    });
    if (args.stacked && !expandsSeries && args.source?.analysis?.type !== 'summary') {
        const bars = series.filter((s, i) => type === 'combo' ? (s?.kind || (i ? 'line' : 'bar')) === 'bar' : ['bar', 'barh'].includes(type)).length;
        if (!(type === 'area' || type === 'histogram' && series.length >= 2 || ['bar', 'barh', 'combo'].includes(type) && (bars >= 2 || type === 'combo' && series.some(s => s?.kind === 'area')))) reject('stacked', 'bar/barh/combo with two bars, combo with area, area, or histogram with two series');
    }
    if (NO_AXES.includes(type)) for (const key of ['x_title', 'y_title']) if (args[key] !== undefined) ignored.push(key);
    if (type === 'funnel' && args.x_title !== undefined) ignored.push('x_title');
    if (args.y2_title !== undefined && !series.some(s => s?.secondary)) ignored.push('y2_title');
    if (['scatter', 'bubble', 'histogram', 'box', 'violin', 'indicator'].includes(type)) {
        if (args.labels !== undefined) ignored.push('labels');
        if (!POINTS.includes(type) && args.source?.labels !== undefined) ignored.push('source.labels');
    }
    if (!POINTS.includes(type)) series.forEach((s, i) => { if (s?.text?.length) ignored.push(`series[${i}].text`); });
    for (const [key, max] of [['unit', 12], ['caption', 200]]) if (args[key] !== undefined && (typeof args[key] !== 'string' || args[key].length > max || /\p{Cc}/u.test(args[key]))) reject(key, `string ≤ ${max}`);
    if (args.target !== undefined) {
        if (!['line', 'area', 'bar', 'barh', 'combo', 'indicator'].includes(type)) reject('target', 'line, area, bar, barh, combo, indicator');
        const t = args.target;
        if (!t || typeof t !== 'object' || Array.isArray(t) || Object.keys(t).some(k => !['value', 'label', 'series'].includes(k)) || !Number.isFinite(t.value) || t.label !== undefined && (typeof t.label !== 'string' || t.label.length > 100 || /\p{Cc}/u.test(t.label)) || t.series !== undefined && (!Number.isInteger(t.series) || t.series < 0 || series.length > 0 && t.series >= series.length) || series.some(s => s?.secondary) && t.series === undefined) error('target의 값 또는 계열이 잘못되었습니다. 보조축이 있으면 target.series를 지정하세요.', 'Invalid target value or series; specify target.series when a secondary axis is present.');
        if (type === 'indicator' && (t.series ?? 0) !== 0) stop('target.series must be 0 for indicator.');
        const reference = series[0]?.values?.[1];
        if (type === 'indicator' && reference != null && reference !== t.value) stop('target.value and series[0].values[1] must agree. Supply one reference value.');
    }
    if (args.highlight !== undefined && !expandsSeries) {
        const h = args.highlight, keys = h && typeof h === 'object' && !Array.isArray(h) ? Object.keys(h) : [];
        const k = keys[0];
        if (keys.length > 1 && keys.every(key => ['labels', 'top', 'bottom', 'below_target', 'above_target'].includes(key))) error(`highlight에는 선택자를 하나만 주세요(받은 것: ${keys.join(', ')}). 이름을 정해 강조하면 labels만 씁니다.`, `Give highlight only one selector (received: ${keys.join(', ')}). To highlight by name, use labels alone.`);
        if (keys.length !== 1 || !['labels', 'top', 'bottom', 'below_target', 'above_target'].includes(k) || (k === 'labels' ? !Array.isArray(h[k]) || !h[k].length || h[k].length > 50 || h[k].some(v => typeof v !== 'string') : ['top', 'bottom'].includes(k) ? !Number.isInteger(h[k]) || h[k] < 1 || h[k] > 50 : h[k] !== true || !args.target)) error('highlight 선택자가 잘못되었습니다. labels, top, bottom, below_target, above_target 중 하나를 지정하세요.', 'Invalid highlight selector; specify exactly one of labels, top, bottom, below_target or above_target.');
        if (k === 'labels' && Array.isArray(args.labels) && h.labels.some(v => !args.labels.includes(v))) error(`highlight.labels는 실제 labels에서 선택하세요: ${args.labels.join(', ')}`, `Choose highlight.labels from the actual labels: ${args.labels.join(', ')}`);
        const bar = type === 'combo' ? series.findIndex((s, i) => (s?.kind || (i ? 'line' : 'bar')) === 'bar') : 0;
        const ok = k === 'labels'
            ? (['bar', 'barh'].includes(type) || type === 'combo' && bar >= 0)
            // The rows of a file may leave one category, and then its series are the bars. The chart itself is checked once they are read.
            : (type === 'combo' && bar >= 0 || ['bar', 'barh'].includes(type) && (series.length === 1 || args.source !== undefined && !args.source.analysis));
        if (!ok) {
            if (!['bar', 'barh'].includes(type) && !(type === 'combo' && bar >= 0)) error(`highlight은 bar, barh, 또는 막대가 있는 combo에만 쓸 수 있습니다(지금 type: ${type}). type을 bar나 barh로 바꾸거나 highlight를 빼세요.`, `highlight is only supported for bar, barh, or combo with a bar (type is ${type}); change type to bar or barh, or omit highlight.`);
            error('top·bottom·below_target·above_target은 단일 계열 막대에만 쓸 수 있습니다. 여러 계열이면 highlight.labels로 범주를 지정하세요.', 'top, bottom, below_target and above_target are only supported for a single bar series. With several series, use highlight.labels to pick categories.');
        }
        if (['below_target', 'above_target'].includes(k) && (args.target.series ?? 0) !== bar) error('목표를 단 계열과 강조할 막대 계열이 다릅니다.', 'The target series differs from the highlighted bar series.');
    }
    if (domainErrors.length) fail(joined(domainErrors));
    return ignored;
}
export function checkDuplicateLabels(labels, locale = 'ko') {
    const seen = new Set();
    for (const value of labels) {
        const name = String(value).slice(0, 100);
        if (seen.has(name)) fail(locale === 'ko' ? `범주 이름이 겹칩니다: ${name}. 같은 이름의 행을 합치려면 source.analysis로 aggregate하세요.` : `Duplicate category name: ${name}. To combine rows with the same name, aggregate with source.analysis.`);
        seen.add(name);
    }
}
// CSV blanks are gaps, never zeroes.
const isNumberList = (value) => Array.isArray(value) && value.every(item => item === null || typeof item === 'number' && Number.isFinite(item));
const translucent = (hex, alpha) => {
    const value = parseInt(hex.slice(1), 16);
    return `rgba(${value >> 16}, ${(value >> 8) & 255}, ${value & 255}, ${alpha})`;
};

const checkTree = (labels, parents, values) => {
    if (!Array.isArray(parents) || parents.length !== labels.length) {
        fail(`parents must have one entry per label (${labels.length}); use "" for a top-level item.`);
    }
    if (new Set(labels).size !== labels.length) {
        fail('labels must be unique for a treemap or sunburst.');
    }
    parents.forEach((parent, index) => {
        if (parent !== '' && !labels.includes(parent)) {
            fail(`parents[${index}] "${parent}" is not one of the labels; use "" for a top-level item.`);
        }
    });
    if (!parents.includes('')) {
        fail('parents needs at least one "" entry for a top-level item.');
    }
    if (values.some(value => value < 0)) {
        fail('treemap and sunburst values cannot be negative.');
    }
};

const checkSeries = (args, labels, locale) => {
    const { type, series } = args;
    if (!Array.isArray(series) || !series.length) {
        fail('series needs at least one entry with a values array.');
    }
    series.forEach((entry, index) => {
        const where = `series[${index}]`;
        if (!entry || !isNumberList(entry.values) || !entry.values.length) {
            fail(`${where}.values must be a non-empty array of numbers.`);
        }
        if (POINTS.includes(type) && (!isNumberList(entry.x) || entry.x.length !== entry.values.length)) {
            fail(locale === 'ko' ? `${where}.x에 values와 같은 개수(${entry.values.length})의 숫자를 주세요. ${pointsShape(type, locale)}`
                : `${where}.x must be an array of numbers with the same length as values (${entry.values.length}). ${pointsShape(type, locale)}`);
        }
        if (type === 'bubble' && (!isNumberList(entry.size) || entry.size.length !== entry.values.length || entry.size.some(size => size < 0))) {
            fail(locale === 'ko' ? `${where}.size에 values와 같은 개수(${entry.values.length})의 0 이상인 숫자를 주세요. ${pointsShape(type, locale)}`
                : `${where}.size must be an array of non-negative numbers with the same length as values (${entry.values.length}). ${pointsShape(type, locale)}`);
        }
        if (PER_LABEL.includes(type) && entry.values.length !== labels.length) {
            fail(`${where}.values has ${entry.values.length} items but labels has ${labels.length}.`);
        }
        if (entry.secondary && !SECONDARY_AXIS.includes(type)) {
            fail(`${where}.secondary works only with ${SECONDARY_AXIS.join(', ')}.`);
        }
    });
    if ((type === 'pie' || type === 'donut') && series[0].values.some(value => value < 0)) {
        fail('pie and donut values cannot be negative.');
    }
    if (type === 'treemap' || type === 'sunburst') {
        checkTree(labels, args.parents, series[0].values);
    }
    if (type === 'waterfall' && args.measure !== undefined
        && (!Array.isArray(args.measure) || args.measure.length !== labels.length || args.measure.some(item => !MEASURES.includes(item)))) {
        fail(`measure must have one entry per label (${labels.length}), each one of: ${MEASURES.join(', ')}.`);
    }
    if (type === 'radar' && labels.length < 3) {
        fail('a radar chart needs at least 3 labels (one per axis).');
    }
    if (type === 'indicator' && series[0].values.length > 2) {
        fail('an indicator takes values [value] or [value, reference].');
    }
    if (type === 'indicator' && series[0].values[0] === null) fail('series[0].values[0] must be a number for indicator.');
    if (args.range_slider && !RANGE_SLIDER.includes(type)) {
        fail(`range_slider works only with ${RANGE_SLIDER.join(', ')}.`);
    }
};

// One trace per series for the types that draw several series on shared axes.
const buildTrace = (args, labels, entry, index, count, clean) => {
    const { type } = args;
    const name = entry.name || (count > 1 || type === 'box' || type === 'violin' ? `Series ${index + 1}` : undefined);
    const colors = args.style === 'print' ? PRINT_COLORS : SERIES_COLORS;
    const color = colors[index % colors.length];
    const kind = type === 'combo' ? (entry.kind || (index === 0 ? 'bar' : 'line')) : type;
    const trace = {};
    if (kind === 'line' || kind === 'area') {
        Object.assign(trace, { x: labels, y: entry.values, type: 'scatter', mode: kind === 'line' ? 'lines+markers' : 'lines' });
        if (kind === 'area') {
            if (args.stacked) {
                trace.stackgroup = 'one';
            }
            else {
                trace.fill = 'tozeroy';
            }
        }
    }
    else if (kind === 'bar') {
        Object.assign(trace, { x: labels, y: entry.values, type: 'bar' });
    }
    else if (kind === 'barh') {
        Object.assign(trace, { x: entry.values, y: labels, type: 'bar', orientation: 'h' });
    }
    else if (kind === 'scatter' || kind === 'bubble') {
        Object.assign(trace, { x: entry.x, y: entry.values, type: 'scatter', mode: 'markers' });
        if (Array.isArray(entry.text) && entry.text.length) {
            trace.text = entry.text.map(String);
            // More names than this cover each other; the text is then shown when a point is pointed at.
            if (args.series.reduce((sum, item) => sum + (item.text?.filter(name => String(name).trim()).length ?? 0), 0) <= MOST_NAMES_SHOWN) {
                trace.mode = 'markers+text';
                trace.textposition = 'top center';
            }
        }
        if (kind === 'bubble') {
            const largest = Math.max(...args.series.flatMap(item => item.size), 1);
            trace.marker = { size: entry.size, sizemode: 'area', sizeref: (2 * largest) / (BUBBLE_MAX_PX ** 2), sizemin: 4 };
        }
    }
    else if (kind === 'funnel') {
        Object.assign(trace, { x: entry.values, y: labels, type: 'funnel', textinfo: 'value+percent initial' });
    }
    else if (kind === 'histogram') {
        Object.assign(trace, { x: entry.values, type: 'histogram' });
        if (args.bins) {
            trace.nbinsx = args.bins;
        }
    }
    else if (kind === 'box') {
        Object.assign(trace, { y: entry.values, type: 'box', boxmean: true });
    }
    else if (kind === 'violin') {
        Object.assign(trace, { y: entry.values, type: 'violin', box: { visible: true }, meanline: { visible: true } });
    }
    else if (kind === 'radar') {
        // Repeat the first point so the outline closes.
        Object.assign(trace, { r: [...entry.values, entry.values[0]], theta: [...labels, labels[0]], type: 'scatterpolar', fill: 'toself' });
    }
    if (name) {
        trace.name = name;
    }
    if (entry.secondary) {
        trace.yaxis = 'y2';
    }
    if (!clean) {
        return trace;
    }
    if (kind === 'line') {
        trace.line = { color, dash: LINE_DASHES[index % LINE_DASHES.length], width: 2 };
        trace.marker = { color, symbol: MARKER_SYMBOLS[index % MARKER_SYMBOLS.length], size: 7 };
    }
    else if (kind === 'area') {
        trace.line = { color, width: 2 };
        trace.fillcolor = translucent(color, args.stacked ? 0.55 : 0.18);
    }
    else if (kind === 'scatter' || kind === 'bubble') {
        trace.marker = Object.assign(trace.marker || { size: 8 }, { color, symbol: MARKER_SYMBOLS[index % MARKER_SYMBOLS.length] });
        if (kind === 'bubble') {
            Object.assign(trace.marker, { opacity: 0.7, line: { color: '#FFFFFF', width: 1 } });
        }
    }
    else if (kind === 'bar' || kind === 'barh') {
        trace.marker = { color };
        if (count === 1 && (type === 'combo' || entry.values.length <= 40)) {
            trace.texttemplate = type === 'combo' ? '%{y:,.12~g}' : '%{text}';
            trace.textposition = 'outside';
            trace.cliponaxis = false;
        }
    }
    else if (kind === 'funnel') {
        trace.marker = { color };
        if (count > 1) {
            trace.connector = { visible: false };
        }
    }
    else if (kind === 'histogram') {
        trace.marker = { color, line: { color: '#FFFFFF', width: 1 } };
        if (count > 1 && !args.stacked) {
            trace.opacity = 0.6;
        }
    }
    else if (kind === 'box' || kind === 'violin') {
        trace.marker = { color };
        trace.line = { color };
    }
    else if (kind === 'radar') {
        trace.line = { color, width: 2 };
        trace.fillcolor = translucent(color, 0.15);
        trace.marker = { color, symbol: MARKER_SYMBOLS[index % MARKER_SYMBOLS.length], size: 6 };
    }
    return trace;
};

const buildPie = (args, labels, entry, clean) => {
    const trace = { type: 'pie', labels, values: entry.values };
    if (args.type === 'donut') {
        trace.hole = 0.55;
    }
    if (entry.name) {
        trace.name = entry.name;
    }
    if (clean) {
        const colors = args.style === 'print' ? PRINT_COLORS : SERIES_COLORS;
        trace.marker = { colors: labels.map((_, index) => colors[index % colors.length]), line: { color: '#FFFFFF', width: 2 } };
        trace.textinfo = 'label+percent';
        trace.sort = false;
    }
    return trace;
};

// branchvalues total draws nothing when a parent is smaller than its children, so it is used only
// when every parent value equals the sum of its children.
const buildTree = (args, labels, entry, clean) => {
    const values = entry.values;
    const isParentTotal = labels.every((label, index) => {
        const children = labels.filter((_, child) => args.parents[child] === label);
        if (!children.length) {
            return true;
        }
        const sum = children.reduce((total, child) => total + values[labels.indexOf(child)], 0);
        return Math.abs(sum - values[index]) <= Math.abs(values[index]) * 1e-9;
    });
    const trace = { type: args.type, labels, parents: args.parents.map(String), values };
    if (isParentTotal && args.parents.some(parent => parent !== '')) {
        trace.branchvalues = 'total';
    }
    if (entry.name) {
        trace.name = entry.name;
    }
    if (clean) {
        trace.marker = { line: { color: '#FFFFFF', width: 2 } };
        trace.textinfo = args.type === 'treemap' ? 'label+value+percent parent' : 'label+percent parent';
    }
    return trace;
};

const buildWaterfall = (args, labels, entry, clean) => {
    const measure = args.measure || labels.map(() => 'relative');
    const trace = { type: 'waterfall', x: labels, y: entry.values, measure };
    if (entry.name) {
        trace.name = entry.name;
    }
    if (clean) {
        trace.texttemplate = measure.map(item => (item === 'relative' ? '%{delta:+,.12~g}' : '%{final:,.12~g}'));
        trace.textposition = 'outside';
        trace.cliponaxis = false;
        trace.increasing = { marker: { color: args.style === 'print' ? PRINT_COLORS[1] : PALETTE.series2 } };
        trace.decreasing = { marker: { color: args.style === 'print' ? PRINT_COLORS[2] : PALETTE.highlight } };
        trace.totals = { marker: { color: args.style === 'print' ? PRINT_COLORS[0] : PALETTE.primary } };
        trace.connector = { line: { color: PALETTE.neutral, dash: 'dot', width: 1 } };
    }
    return trace;
};

const buildHeatmap = (labels, series, clean) => {
    const z = series.map(entry => entry.values);
    const trace = { type: 'heatmap', x: labels, y: series.map((entry, index) => entry.name || `Row ${index + 1}`), z };
    if (!clean) {
        return trace;
    }
    const flat = z.flat();
    const diverging = Math.min(...flat) < 0 && Math.max(...flat) > 0;
    trace.colorscale = diverging ? DIVERGING_SCALE : SEQUENTIAL_SCALE;
    if (diverging) {
        trace.zmid = 0;
    }
    trace.xgap = 2;
    trace.ygap = 2;
    if (flat.length <= HEATMAP_TEXT_CELLS) {
        trace.texttemplate = '%{text}';
    }
    return trace;
};

function gaugeRange(value, reference, unit) {
    const min = Math.min(0, value, reference ?? 0), max = Math.max(0, value, reference ?? 0);
    if (unit === '%' && min === 0 && max <= 100) return [0, 100];
    if (min === max) return [0, 1];
    const outward = magnitude => {
        if (!magnitude) return 0;
        const power = 10 ** Math.floor(Math.log10(magnitude));
        return [1, 2, 5, 10].map(step => step * power).find(bound => Number.isFinite(bound) && bound >= magnitude) ?? (power ? Number.MAX_VALUE : magnitude);
    };
    return [min === 0 ? 0 : -outward(-min), outward(max)];
}

const buildIndicator = (args, entry, clean) => {
    const [value, embeddedReference] = entry.values;
    const reference = args.target?.value ?? embeddedReference ?? undefined;
    const trace = { type: 'indicator', mode: `${args.gauge ? 'gauge+' : ''}number${reference === undefined ? '' : '+delta'}`, value };
    if (reference !== undefined) {
        const points = ['%', '%p'].includes(args.unit);
        trace.delta = points ? { reference, relative: false, suffix: '%p', valueformat: `,.${displayGroup([value - reference], { quantity: 'difference' }).decimals}f` } : { reference, relative: true, valueformat: '.1%' };
        if (clean) {
            Object.assign(trace.delta, { increasing: { color: PALETTE.series2 }, decreasing: { color: PALETTE.highlight } });
        }
    }
    if (args.gauge) trace.gauge = { axis: { range: gaugeRange(value, reference, args.unit) }, ...(reference === undefined ? {} : { threshold: { value: reference } }) };
    if (entry.name) {
        trace.title = { text: entry.name };
    }
    if (args.averaged) {
        const { decimals } = displayGroup([value], { target: reference, averaged: true, rawValues: [] });
        trace.number = { valueformat: `,.${decimals}f` };
    }
    if (clean) {
        trace.number = { valueformat: ',', ...trace.number, font: { color: PALETTE.title } };
    }
    return trace;
};

const buildLayout = (args, data, clean) => {
    const { type, title } = args;
    const count = data.length;
    const layout = {};
    if (title) {
        layout.title = { text: title };
    }
    const axes = !NO_AXES.includes(type);
    if (axes) {
        const axis = (text) => (text ? { title: { text } } : {});
        // A funnel hides its value axis, so it gets only the stage axis.
        if (type !== 'funnel') {
            layout.xaxis = axis(args.x_title);
        }
        layout.yaxis = axis(args.y_title);
        if (type === 'barh') layout.yaxis.type = 'category';
    }
    const secondary = data.some(trace => trace.yaxis === 'y2');
    if (secondary) {
        layout.yaxis2 = { overlaying: 'y', side: 'right' };
        if (args.y2_title) {
            layout.yaxis2.title = { text: args.y2_title };
        }
    }
    const bars = data.filter(trace => trace.type === 'bar').length;
    if (bars > 1) {
        layout.barmode = args.stacked ? 'stack' : 'group';
    }
    if (type === 'funnel' && count > 1) {
        layout.funnelmode = 'group';
    }
    if (type === 'histogram' && count > 1) {
        layout.barmode = args.stacked ? 'stack' : 'overlay';
    }
    if (args.range_slider) {
        layout.xaxis.rangeslider = { visible: true };
    }
    if (type === 'heatmap') {
        // The first series is the top row, as in a table.
        layout.yaxis.autorange = 'reversed';
    }
    if (type === 'box' || type === 'violin' || type === 'waterfall') {
        layout.showlegend = false;
    }
    if (!clean) {
        return layout;
    }
    applyBaseStyle(layout, type, secondary);
    if (type === 'radar') {
        layout.polar = {
            radialaxis: { visible: true, gridcolor: PALETTE.grid, linecolor: PALETTE.grid },
            angularaxis: { gridcolor: PALETTE.grid, linecolor: PALETTE.grid }
        };
    }
    if (type === 'treemap' || type === 'sunburst') {
        layout.colorway = SERIES_COLORS;
        layout.margin = { l: 10, r: 10, t: title ? 70 : 20, b: 10, autoexpand: true };
    }
    if (type === 'indicator') {
        layout.margin = { l: 20, r: 20, t: title ? 70 : 20, b: 20, autoexpand: true };
    }
    if (layout.showlegend !== false && type !== 'heatmap' && type !== 'indicator' && (count > 1 || type === 'pie' || type === 'donut')) {
        layout.legend = { orientation: 'h', x: 0, y: 1.02, yanchor: 'bottom' };
    }
    if ((type === 'line' || type === 'area' || type === 'combo') && count > 1) {
        layout.hovermode = 'x unified';
    }
    return layout;
};

function applyBaseStyle(layout, type, secondary) {
    layout.margin = { ...layout.margin, l: 50, r: 30, b: 50, autoexpand: true };
    layout.font = { ...layout.font, color: PALETTE.text };
    if (layout.title && typeof layout.title === 'object') {
        layout.title = { ...layout.title, font: { ...layout.title.font, color: PALETTE.title } };
    }
    if (!NO_AXES.includes(type)) {
        const grid = { automargin: true, showgrid: true, gridcolor: PALETTE.grid, griddash: 'dot', showline: false, zeroline: false };
        const plain = { automargin: true, showgrid: false, showline: false, zeroline: false };
        const horizontal = type === 'barh' || type === 'funnel';
        if (layout.xaxis) {
            Object.assign(layout.xaxis, horizontal || type === 'scatter' || type === 'bubble' ? grid : plain);
        }
        Object.assign(layout.yaxis, horizontal || type === 'heatmap' ? plain : grid);
        if (secondary) {
            // An overlaying axis syncs its ticks to the primary grid by default, which gives odd tick values.
            Object.assign(layout.yaxis2, { automargin: true, showgrid: false, zeroline: false, tickmode: 'auto' });
        }
    }
}

const REPORT_STYLES = ['report', 'print', 'slides'];
function applyReportStyle(layout, style, colors = PRINT_COLORS) {
    layout.font = { ...layout.font, family: '"Malgun Gothic", "Apple SD Gothic Neo", "Noto Sans KR", sans-serif', size: style === 'slides' ? 16 : 13 };
    if (style === 'print') {
        layout.colorway = colors;
        layout.paper_bgcolor = layout.plot_bgcolor = '#FFFFFF';
    }
}

function applyLabelAxis(layout, data, labels, type, korean, clean) {
    const numeric = values => values.some(value => value != null && looksNumeric(String(value)));
    if (['line', 'area', 'bar', 'combo', 'waterfall'].includes(type)) {
        const settings = labelAxis(labels, { bars: data.some(trace => trace.type === 'bar'), ordered: type === 'waterfall', korean });
        if (settings && (clean || settings.type === 'category')) Object.assign(layout.xaxis, settings);
    }
    else if (type === 'heatmap' || type === 'funnel') {
        if (type === 'heatmap' && numeric(labels)) layout.xaxis.type = 'category';
        if (numeric(data[0].y)) layout.yaxis.type = 'category';
    }
    else if ((type === 'box' || type === 'violin') && numeric(data.map(trace => trace.name))) {
        layout.xaxis.type = 'category';
    }
    else if (type === 'radar' && numeric(labels)) {
        layout.polar ??= {};
        layout.polar.angularaxis = { ...layout.polar.angularaxis, type: 'category' };
    }
}

function placeTitle(layout, style) {
    const { font, ...placement } = titlePlace(style);
    // A left-anchored title gets a small pad so it does not touch the figure edge (static PNGs show the edge).
    if (REPORT_STYLES.includes(style)) Object.assign(placement, { x: 0, xanchor: 'left', pad: { ...layout.title.pad, l: 8 } });
    layout.title = { ...layout.title, ...placement, font: { ...layout.title.font, ...font } };
}

function applyChartLook(layout, type, style, legendNames) {
    if (layout.title?.text) placeTitle(layout, style);
    if (!['treemap', 'sunburst', 'indicator'].includes(type)) {
        layout.margin = { ...layout.margin, t: topMargin({ title: layout.title?.text, legendNames, style }) };
    }
    if (type === 'barh' && layout.legend && legendNames.length > 1) {
        layout.legend = { ...layout.legend, traceorder: 'reversed' };
    }
}

export const titleText = title => (typeof title === 'string' ? title : title?.text);

function spaceAxisTitles(layout) {
    for (const [key, standoff] of [['xaxis', 12], ['yaxis', 10], ['yaxis2', 10]]) {
        const title = layout[key]?.title, text = titleText(title);
        if (text) layout[key] = { ...layout[key], title: { ...(typeof title === 'object' ? title : null), text, standoff } };
    }
}

function targetParts(target, horizontal, axis, style, unit, locale, side, printColor = PRINT_COLORS[0]) {
    const line = { dash: 'dot', color: style === 'print' ? printColor : PALETTE.highlight };
    const { value, label } = target;
    const shape = horizontal
        ? { type: 'line', xref: 'x', x0: value, x1: value, yref: 'paper', y0: 0, y1: 1, line }
        : { type: 'line', xref: 'paper', x0: 0, x1: 1, yref: axis, y0: value, y1: value, line };
    const position = horizontal ? { xref: 'x', x: value, yref: 'paper', y: 1 } : { xref: 'paper', x: side === 'left' ? 0 : 1, xanchor: side, yref: axis, y: value };
    const annotation = { ...position, yanchor: 'bottom', showarrow: false, text: label ?? (locale === 'ko' ? '목표' : 'Target') + ' ' + joinUnit(value, unit) };
    return { shape, annotation };
}

function addTarget(layout, target, horizontal, axis, style, unit, locale, side) {
    const { shape, annotation } = targetParts(target, horizontal, axis, style, unit, locale, side);
    layout.shapes = [...(layout.shapes || []), shape];
    layout.annotations = [...(layout.annotations || []), annotation];
}

function sameTargetPart(actual, expected) {
    return actual && Object.keys(actual).length === Object.keys(expected).length
        && Object.entries(expected).every(([key, value]) => key === 'line' ? sameTargetPart(actual[key], value) : actual[key] === value);
}

export function findBuiltTarget(definition, rebuild, units) {
    const layout = definition.layout;
    if (!rebuild?.target || !Array.isArray(layout?.shapes) || !Array.isArray(layout?.annotations)) return null;
    const shapeIndices = new Set(), annotations = new Map();
    const horizontal = rebuild.type === 'barh';
    const axis = definition.data?.[rebuild.target.series ?? 0]?.yaxis ?? 'y';
    for (const [style, color] of [['report', undefined], ['print', PRINT_COLORS[0]], ['print', GRAYS[0]]]) {
        const { shape } = targetParts(rebuild.target, horizontal, axis, style, '', 'en', 'right', color);
        layout.shapes.forEach((part, i) => { if (sameTargetPart(part, shape)) shapeIndices.add(i); });
    }
    for (const unit of units) {
        for (const locale of ['ko', 'en']) {
            for (const side of horizontal ? ['right'] : ['right', 'left']) {
                const { annotation } = targetParts(rebuild.target, horizontal, axis, 'report', unit, locale, side);
                layout.annotations.forEach((part, i) => {
                    if (!annotations.has(i) && sameTargetPart(part, annotation)) annotations.set(i, unit);
                });
            }
        }
    }
    if (shapeIndices.size !== 1 || annotations.size !== 1) return null;
    const [[annotationIndex, unit]] = annotations;
    return { shapeIndex: [...shapeIndices][0], annotationIndex, unit };
}

function addCaption(layout, caption) {
    layout.annotations = [...(layout.annotations || []), { xref: 'paper', yref: 'paper', x: 0, y: -0.2, xanchor: 'left', yanchor: 'top', showarrow: false, text: caption, font: { size: 11, color: '#6B7280' } }];
    layout.margin = { ...layout.margin, b: Math.max(layout.margin?.b || 0, 90) };
}
// The height may have been changed by hand to clear the labels; the caption is placed below them anyway.
export const isBuilderCaption = annotation => annotation?.xref === 'paper' && annotation.yref === 'paper'
    && annotation.x === 0 && typeof annotation.y === 'number' && annotation.y >= -1 && annotation.y < 0 && annotation.xanchor === 'left' && annotation.yanchor === 'top'
    && annotation.showarrow === false && annotation.font?.size === 11 && annotation.font.color === '#6B7280';

const GRAYS = ['#222222', '#555555', '#888888', '#BBBBBB', '#707070'];
function printTraceColors(data) {
    const shades = new Map();
    const gray = value => {
        if (Array.isArray(value)) {
            if (value.every(item => typeof item === 'string' && /^#[0-9a-f]{6}$/i.test(item))) {
                const distinct = [...new Set(value.map(item => item.toUpperCase()))];
                if (distinct.length === 2) {
                    const darker = luma(distinct[0]) <= luma(distinct[1]) ? distinct[0] : distinct[1];
                    const shade = gray(darker);
                    const pale = tint(shade);
                    return value.map(item => item.toUpperCase() === darker ? shade : pale);
                }
            }
            return value.map(gray);
        }
        if (typeof value !== 'string') return value; // Numeric colors are data; retain their values.
        if (value === 'transparent') return value;
        if (!shades.has(value)) shades.set(value, GRAYS[shades.size % GRAYS.length]);
        const shade = shades.get(value);
        const opacity = /^rgba\([^,]+,[^,]+,[^,]+,\s*([0-9.]+)\s*\)$/i.exec(value);
        if (opacity) {
            const channel = parseInt(shade.slice(1, 3), 16);
            return 'rgba(' + [channel, channel, channel, opacity[1]].join(',') + ')';
        }
        return shade;
    };
    const recolor = part => {
        if (!part || typeof part !== 'object') return;
        for (const key of ['color', 'fillcolor', 'outliercolor', 'fgcolor', 'bgcolor']) {
            if (Object.hasOwn(part, key)) part[key] = gray(part[key]);
        }
        for (const key of ['line', 'marker', 'pattern', 'textfont', 'selected', 'unselected']) recolor(part[key]);
        if (Object.hasOwn(part, 'colorscale') || Array.isArray(part.color) && part.color.some(Number.isFinite)) {
            part.colorscale = Array.isArray(part.colorscale)
                ? part.colorscale.map(stop => Array.isArray(stop) ? [stop[0], gray(stop[1])] : stop)
                : [[0, GRAYS[3]], [1, GRAYS[0]]];
            part.autocolorscale = false;
        }
    };
    data.forEach(recolor);
}

const isKoreanDefinition = (data, layout, unit, locale) => isKoreanChart({
    title: titleText(layout.title),
    x_title: titleText(layout.xaxis?.title),
    y_title: titleText(layout.yaxis?.title),
    y2_title: titleText(layout.yaxis2?.title),
    unit,
    series: data
}, locale);

function restyleLabelAxis(data, layout, unit, locale) {
    if (['type', 'range', 'tickformat', 'dtick', 'tick0', 'tickvals', 'tickmode'].some(key => Object.hasOwn(layout.xaxis, key))) return;
    if (!data.every(trace => (trace.type === 'bar' && trace.orientation !== 'h'
        || ['line', 'area'].includes(trace.type)
        || (trace.type ?? 'scatter') === 'scatter' && (String(trace.mode ?? '').includes('lines') || trace.stackgroup || trace.fill === 'tozeroy'))
        && Array.isArray(trace.x) && trace.x.every(label => typeof label === 'string'))) return;
    const labels = data[0].x;
    if (data.some(trace => trace.x.length !== labels.length || trace.x.some((label, i) => label !== labels[i]))) return;
    const korean = isKoreanDefinition(data, layout, unit, locale);
    applyLabelAxis(layout, data, labels, 'combo', korean, true);
}

// The names in a legend that sits above the plot; anywhere else it needs no room there.
function topLegendNames(data, layout) {
    if (layout.showlegend === false || layout.legend?.orientation !== 'h' || !(layout.legend.y >= 1)) return [];
    const visible = data.map((trace, i) => ({ trace, i })).filter(({ trace }) => trace.showlegend !== false && trace.visible !== false
        && !['heatmap', 'treemap', 'sunburst', 'indicator'].includes(trace.type));
    if (visible.length < 2 && !layout.showlegend && !visible.some(({ trace }) => trace.showlegend || trace.type === 'pie')) return [];
    return visible.flatMap(({ trace, i }) => trace.type === 'pie' ? trace.labels ?? [] : [trace.name ?? `trace ${i}`]);
}

// Edit the parsed definition directly. No trace is reconstructed from builder arguments.
export function restyleChart(definition, args, locale, { replacement, unit = '', previousStyle, highlight } = {}) {
    const error = (ko, en) => fail(locale === 'ko' ? ko : en);
    let data = definition.data;
    const layout = { ...definition.layout };
    if (data.length > 12) error('계열이 12개를 넘는 차트는 바꿀 수 없습니다.', 'Charts with more than 12 traces cannot be edited.');
    if (Object.keys(layout).some(key => /^[xy]axis(?:[2-9]|\d{2,})$/.test(key))
        || data.some(trace => [trace.xaxis, trace.yaxis].some(axis => /^[xy](?:[2-9]|\d{2,})$/.test(axis)))) {
        error('보조축이 있는 차트는 바꿀 수 없습니다.', 'Charts with secondary axes cannot be edited.');
    }
    const types = data.map(trace => trace.type ?? 'scatter');
    const cartesian = types.every(type => ['bar', 'scatter', 'line', 'area', 'histogram', 'box'].includes(type));
    if (!cartesian && (args.style !== undefined || args.target !== undefined)) {
        error('이 차트에서는 title과 caption만 바꿀 수 있습니다.', 'This chart supports title and caption edits only.');
    }
    const horizontalBar = trace => trace.type === 'bar' && trace.orientation === 'h';
    const horizontal = data.every(horizontalBar);
    const type = horizontal ? 'barh' : types[0];
    const sideFor = value => targetSide(data, 'y', value, Math.max(...data.map(trace => trace.y?.length ?? 0)), layout.barmode === 'stack');
    const untitled = !titleText(layout.title);
    if (args.title !== undefined) layout.title = { ...(typeof layout.title === 'object' ? layout.title : null), text: args.title };
    if (args.style !== undefined) {
        if (!REPORT_STYLES.includes(args.style)) error('from_chart의 style은 report, print, slides 중 하나여야 합니다.', 'from_chart style must be report, print or slides.');
        if (typeof layout.title === 'string') layout.title = { text: layout.title };
        layout.xaxis = { ...layout.xaxis };
        layout.yaxis = { ...layout.yaxis };
        const points = data.every(trace => (trace.type ?? 'scatter') === 'scatter' && !String(trace.mode ?? '').includes('lines') && !trace.stackgroup);
        applyBaseStyle(layout, horizontal ? 'barh' : points ? 'scatter' : 'bar', false);
        applyReportStyle(layout, args.style, GRAYS);
        restyleLabelAxis(data, layout, unit, locale);
        if (args.style === 'print') {
            data = structuredClone(data);
            printTraceColors(data);
        }
        applyChartLook(layout, type, args.style, topLegendNames(data, layout));
        spaceAxisTitles(layout);
        if (Array.isArray(layout.annotations) && layout.annotations.some(isBuilderCaption)) layout.margin.b = Math.max(layout.margin.b, 90);
    }
    const style = args.style ?? previousStyle;
    if (args.style === undefined && args.title && untitled) {
        // A chart built without a title has no room for one.
        const t = topMargin({ title: args.title, legendNames: topLegendNames(data, layout), style });
        if (layout.margin?.t < t) {
            layout.margin = { ...layout.margin, t };
            placeTitle(layout, style);
        }
    }
    if (args.target !== undefined) {
        const { target } = args;
        if (!target || typeof target !== 'object' || Array.isArray(target) || Object.keys(target).some(key => !['value', 'label', 'series'].includes(key))
            || !Number.isFinite(target.value) || target.series !== undefined && (!Number.isInteger(target.series) || target.series < 0 || target.series >= data.length)
            || target.label !== undefined && (typeof target.label !== 'string' || target.label.length > 100 || /\p{Cc}/u.test(target.label))) {
            error('target의 값 또는 계열이 잘못되었습니다.', 'Invalid target value or series.');
        }
        const onX = horizontalBar(data[target.series ?? 0]);
        const side = onX || style === 'plain' ? 'right' : sideFor(target.value);
        const targetLocale = isKoreanDefinition(data, layout, unit, locale) ? 'ko' : 'en';
        const { shape, annotation } = targetParts(target, onX, 'y', style, unit, targetLocale, side, GRAYS[0]);
        if (replacement) {
            layout.shapes = layout.shapes.map((part, i) => i === replacement.shapeIndex ? shape : part);
            layout.annotations = layout.annotations.map((part, i) => i === replacement.annotationIndex ? annotation : part);
        } else {
            layout.shapes = [...(layout.shapes || []), shape];
            layout.annotations = [...(layout.annotations || []), annotation];
        }
        if (highlight && typeof highlight === 'object' && !Array.isArray(highlight) && Object.keys(highlight).length === 1
            && (highlight.below_target === true || highlight.above_target === true)) {
            const bars = data.filter(trace => trace.type === 'bar');
            if (bars.length === 1) {
                const bar = bars[0];
                const values = horizontalBar(bar) ? bar.x : bar.y;
                if (Array.isArray(values) && Array.isArray(bar.marker?.color) && bar.marker.color.length === values.length) {
                    const [emphasized, muted] = highlightPair(style);
                    const chosen = new Set(highlightIndices(highlight, [], values, target));
                    data = data.map(trace => trace === bar
                        ? { ...trace, marker: { ...trace.marker, color: values.map((_, i) => chosen.has(i) ? emphasized : muted) } }
                        : trace);
                }
            }
        }
    }
    else if (args.style !== undefined && replacement) {
        const annotation = layout.annotations[replacement.annotationIndex];
        if (annotation.xref === 'paper') {
            const side = sideFor(annotation.y);
            layout.annotations = layout.annotations.map((part, i) => i === replacement.annotationIndex
                ? { ...part, x: side === 'left' ? 0 : 1, xanchor: side } : part);
        }
    }
    // After the target line, which may be the largest value on the axis.
    if (args.style !== undefined) padNegativeHorizontalBars({ data, layout });
    if (args.caption !== undefined) {
        if (typeof args.caption !== 'string' || args.caption.length > 200 || /\p{Cc}/u.test(args.caption)) error('caption에는 200자 이하의 한 줄을 주세요.', 'caption must be one line of up to 200 characters.');
        if (Array.isArray(layout.annotations)) layout.annotations = layout.annotations.filter(annotation => !isBuilderCaption(annotation));
        if (args.caption) addCaption(layout, args.caption);
    }
    return { ...definition, data, layout };
}

// Returns { data, layout, config }. Throws an Error with a message the agent can act on.
export const buildChartDefinition = (args, { mode = 'strict', locale = 'ko' } = {}) => {
    const type = args.type;
    const across = slicesAcross(args);
    if (across) return buildChartDefinition({ ...args, ...across }, { mode, locale });
    if (mode !== 'legacy') validateBuildArgs(args, locale);
    if (!CHART_TYPES.includes(type)) {
        fail(`type must be one of: ${CHART_TYPES.join(', ')}.`);
    }
    const clean = args.style !== 'plain';
    const labels = Array.isArray(args.labels) ? args.labels.map(String) : [];
    if (PER_LABEL.includes(type) && !labels.length) {
        fail('labels is required for this chart type (categories, slice or node names, heatmap columns or radar axes).');
    }
    checkSeries(args, labels, locale);
    const series = SINGLE_SERIES_TYPES.includes(type) ? args.series.slice(0, 1) : args.series;
    const config = clean ? { responsive: true, displaylogo: false } : { responsive: true };
    let data;
    if (type === 'pie' || type === 'donut') {
        data = [buildPie(args, labels, series[0], clean)];
    }
    else if (type === 'treemap' || type === 'sunburst') {
        data = [buildTree(args, labels, series[0], clean)];
    }
    else if (type === 'waterfall') {
        data = [buildWaterfall(args, labels, series[0], clean)];
    }
    else if (type === 'heatmap') {
        data = [buildHeatmap(labels, series, clean)];
    }
    else if (type === 'indicator') {
        data = [buildIndicator(args, series[0], clean)];
    }
    else {
        data = series.map((entry, index) => buildTrace(args, labels, entry, index, series.length, clean));
    }
    if (data[0].texttemplate === '%{text}') {
        const displays = chartDisplay(args);
        data[0].text = type === 'heatmap' ? displays.map(entry => entry.strings) : displays[0].strings;
    }
    const layout = buildLayout(args, data, clean);
    const korean = isKoreanChart(args, locale);
    applyLabelAxis(layout, data, labels, type, korean, clean);
    if (REPORT_STYLES.includes(args.style)) {
        applyReportStyle(layout, args.style);
        if (args.style === 'print') {
            if (type === 'heatmap') data[0].colorscale = [[0, '#F9FAFB'], [1, '#111827']];
            data.forEach((trace, i) => { if (trace.type === 'bar') trace.marker = { ...trace.marker, color: layout.colorway[i % 5], ...(data.filter(t => t.type === 'bar').length > 1 ? { pattern: { shape: ['', '/', 'x', '.'][i % 4] } } : {}) }; });
        }
    }
    if (clean) {
        const legendNames = !layout.legend ? [] : data[0].type === 'pie' ? labels : data.map(trace => trace.name);
        applyChartLook(layout, type, args.style, legendNames);
    }
    if (args.unit) {
        const format = value => joinUnit(value, args.unit);
        const [prefix, suffix] = unitParts(args.unit);
        data.forEach(trace => {
            if (type === 'combo' && trace.type === 'bar' && trace.texttemplate) trace.texttemplate = format(trace.texttemplate);
            if (trace.type === 'funnel') trace.texttemplate = `${format('%{value:,.12~g}')}<br>%{percentInitial}`;
            if (trace.type === 'indicator') trace.number = { ...trace.number, ...(prefix ? { prefix } : {}), ...(suffix ? { suffix } : {}) };
        });
    }
    if (args.averaged && (type === 'funnel' || type === 'treemap' && clean)) {
        const displays = chartDisplay(args);
        data.forEach((trace, i) => {
            trace.text = displays[i].strings;
            trace.texttemplate = type === 'funnel' ? '%{text}<br>%{percentInitial}' : '%{label}<br>%{text}<br>%{percentParent}';
        });
    }
    if (args.target && type !== 'indicator') {
        const axis = series[args.target.series ?? 0]?.secondary ? 'y2' : 'y';
        const side = clean && type !== 'barh' ? targetSide(data, axis, args.target.value, labels.length, args.stacked) : 'right';
        addTarget(layout, args.target, type === 'barh', axis, args.style, args.unit || '', korean ? 'ko' : 'en', side);
    }
    if (args.highlight) {
        const [highlightColor, mutedColor] = highlightPair(args.style);
        if (Object.hasOwn(args.highlight, 'labels')) {
            const chosen = new Set(highlightIndices(args.highlight, labels, series[0].values, args.target));
            const bars = data.filter(trace => trace.type === 'bar');
            // One bar series: highlight colour vs grey. Several: each series keeps its own colour on the chosen
            // categories and a pale tint of it elsewhere, so the series stay distinguishable.
            const colors = args.style === 'print' ? PRINT_COLORS : SERIES_COLORS;
            bars.forEach((trace, n) => {
                const base = bars.length === 1 ? highlightColor : typeof trace.marker?.color === 'string' ? trace.marker.color : colors[n % colors.length];
                const faded = bars.length === 1 ? mutedColor : tint(base);
                trace.marker = { ...trace.marker, color: labels.map((_, i) => chosen.has(i) ? base : faded) };
            });
        } else {
            const i = type === 'combo' ? data.findIndex(t => t.type === 'bar') : 0;
            const chosen = new Set(highlightIndices(args.highlight, labels, series[i].values, args.target));
            data[i].marker = { ...data[i].marker, color: labels.map((_, n) => chosen.has(n) ? highlightColor : mutedColor) };
        }
    }
    const definition = { data, layout, config };
    if (clean) {
        labelHighlighted(data, args, labels);
        fitRows(definition, args, type === 'heatmap' ? series.length : labels.length);
        fitValueLabels(definition, args, labels.length, korean);
        showUnit(definition, args, korean);
        spaceAxisTitles(layout);
        padNegativeHorizontalBars(definition);
        if (['scatter', 'bubble'].includes(type)) padPointNames(definition);
    }
    if (args.caption) addCaption(layout, args.caption);
    return definition;
};
