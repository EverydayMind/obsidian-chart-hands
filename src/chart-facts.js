import { periodKey } from './period.js';
import { periodWords } from './period-words.js';
import { labelStatesValue } from './eda.js';
import { periodHeader, isIdentifierHeader } from './column-roles.js';
import { courseLine, seriesCourse } from './series-course.js';
import { between, fixed, meanOf, minus, sumOf, tidy } from './exact.js';

// Numeric display shared by chart facts and visible value labels.
const CURRENCY = new Set(['₩', '$', '€', '£', '¥']);
const CURRENCY_UNIT_RE = /^((?:US)?\$|[₩€£¥])(.*)$/;
const SPACED_UNIT_RE = /^(?!kg$|km$)[A-Za-z]{2,}$/;

// The parts of a unit written before and after its number, as in US$1.5 million.
export function unitParts(unit) {
    const currency = CURRENCY_UNIT_RE.exec(unit);
    if (currency) return [currency[1], currency[2]];
    return ['', SPACED_UNIT_RE.test(unit) ? ` ${unit}` : unit];
}

export function joinUnit(number, unit = '') {
    const [before, after] = unitParts(unit);
    return `${before}${number}${after}`;
}

export function formatNumber(value, decimals) {
    const [whole, fraction] = fixed(Math.abs(value), decimals).split('.');
    const formatted = `${whole.replace(/\B(?=(?:\d{3})+$)/g, ',')}${fraction ? `.${fraction}` : ''}`;
    return value < 0 && /[1-9]/.test(formatted) ? `−${formatted}` : formatted;
}

function baseDecimals(values, rawValues = [], averaged = false) {
    const maxAbs = Math.max(0, ...values.map(Math.abs));
    const rule = values.every(Number.isInteger) || maxAbs >= 100 ? 0 : maxAbs >= 1 ? (averaged && maxAbs < 10 ? 2 : 1) : 3;
    const precision = rawValues.reduce((max, value) => {
        if (!Number.isFinite(value)) return max;
        const [coefficient, exponent = '0'] = String(tidy(value)).split('e');
        return Math.max(max, (coefficient.split('.')[1]?.length ?? 0) - Number(exponent));
    }, 0);
    return Math.max(rule, Math.min(2, precision));
}

export function displayGroup(values, { unit = '', quantity = 'value', target, rawValues = quantity === 'value' ? values : [], averaged = false, minDecimals = 0, maxDecimals = Infinity } = {}) {
    const canonical = value => rawValues.length ? value : tidy(value);
    const all = [...values, ...(Number.isFinite(target) ? [target] : [])].filter(Number.isFinite).map(canonical);
    const base = Math.max(baseDecimals(all, rawValues, averaged), minDecimals);
    let decimals = base;
    const collisions = d => {
        const found = new Set();
        for (let i = 0; i < all.length; i++) for (let j = i + 1; j < all.length; j++) {
            if (all[i] !== all[j] && formatNumber(all[i], d) === formatNumber(all[j], d)) {
                found.add(all[i]); found.add(all[j]);
            }
        }
        return found;
    };
    while (decimals < Math.min(base + 3, maxDecimals) && collisions(decimals).size) decimals++;
    const fallback = collisions(decimals);
    const displayUnit = quantity === 'difference' && unit === '%' ? '%p' : unit;
    const render = value => {
        if (!Number.isFinite(value)) return null;
        value = canonical(value);
        let number = fallback.has(value) ? String(value).replace(/^-/, '−') : formatNumber(value, decimals);
        if (quantity === 'difference' && value > 0 && Number(number.replace(/,/g, '')) !== 0) number = `+${number}`;
        return joinUnit(number, displayUnit);
    };
    return { decimals, strings: values.map(render), ...(Number.isFinite(target) ? { targetString: render(target) } : {}) };
}

const ADDITIVE_UNITS = new Set([
    '원', '천원', '만원', '백만원', '억원', '조원', '달러', ...CURRENCY, '건', '개', '회', '곳', '개소', '톤', 'kg',
    'K', 'k', 'M', 'B', 'bn', 'mn', 'thousand', 'million', 'billion',
    'USD', 'EUR', 'KRW', 'JPY', 'GBP',
    'pcs', 'units', 'people', 'cases', 'items',
    ...[...CURRENCY].flatMap(c => ['K', 'k', 'M', 'B', 'bn', 'mn', ' thousand', ' million', ' billion'].map(s => c + s))
]);
export function defaultReduction(unit) {
    if (ADDITIVE_UNITS.has(unit)) return 'sum';
    if (['', '%', '%p', 'pp'].includes(unit)) return 'mean';
    return null;
}
export const isTargetReference = name => /목표|계획|(?<![\p{L}\p{N}])(?:target|goal|plan|planned)(?![\p{L}\p{N}])/iu.test(name);
const SINGLE = ['pie', 'donut', 'treemap', 'sunburst', 'waterfall', 'indicator'];
const ADDITIVE_TYPES = ['bar', 'barh', 'line', 'area', 'combo', 'pie', 'donut', 'funnel'];
const valid = Number.isFinite;
const countText = value => formatNumber(value, 0);

export { periodHeader as isPeriodHeader } from './column-roles.js';

export function periodColumnKeys(labels, header = '') {
    const compact = periodHeader(header);
    if (isIdentifierHeader(header)) return null;
    const keys = labels.map(label => {
        const value = String(label).trim();
        if (!compact && /^\d+$/.test(value)) return '';
        const key = periodKey(value, { compact, weeks: true });
        return /^[YMDQHW]\d{4}(?:-|$)/.test(key) && +key.slice(1, 5) >= 1900 && +key.slice(1, 5) <= 2100 ? key : '';
    });
    return keys.length && keys.every(key => key && key[0] === keys[0][0]) ? keys : null;
}

export function highlightIndices(highlight, labels, values, target) {
    const key = Object.keys(highlight)[0];
    if (key === 'labels') return labels.flatMap((label, i) => highlight.labels.includes(label) ? [i] : []);
    const indices = values.flatMap((value, i) => valid(value) ? [i] : []);
    if (key === 'top' || key === 'bottom') {
        const direction = key === 'top' ? -1 : 1;
        return indices.sort((a, b) => direction * (values[a] - values[b]) || a - b).slice(0, highlight[key]);
    }
    return indices.filter(i => key === 'above_target' ? values[i] >= target.value : values[i] < target.value);
}

/** The same chart with the decimals of its data. Labels of sums are rounded for the eye, and a caller writes the amounts that it is told. */
export const inFull = args => args.calculatedValues && !args.averaged ? Object.create(args, { calculatedValues: { value: false } }) : args;

// One precision per axis or color scale. Render each quantity with its own sign and unit.
export function chartDisplay(args) {
    const series = SINGLE.includes(args.type) ? args.series.slice(0, 1) : args.series;
    const units = args.seriesUnits;
    const targetIndex = args.target?.series ?? 0;
    const result = [];
    for (const secondary of [false, true]) {
        const members = series.flatMap((entry, i) => Boolean(entry.secondary) === secondary ? [i] : []);
        if (!members.length) continue;
        const values = members.flatMap(i => series[i].values);
        const rawValues = args.calculatedValues ? [] : members.flatMap(i => {
            const entry = series[i];
            if ((entry.quantity ?? 'value') !== 'value') return [];
            return args.type === 'indicator' ? entry.values.slice(0, 1) : entry.values;
        });
        const target = members.includes(targetIndex) ? args.target?.value : undefined;
        const formatted = groupedDisplay(values, target, rawValues, args.averaged);
        let offset = 0;
        for (const i of members) {
            const { quantity = 'value', values } = series[i];
            const unit = units?.[i] || args.unit || '';
            const strings = values.map((value, j) => withUnit(formatted.strings[offset + j], value, unit, quantity));
            const targetString = i === targetIndex ? withUnit(formatted.targetString, target, unit, 'value') : undefined;
            result[i] = { unit, quantity, strings, decimals: formatted.decimals, ...(targetString !== undefined ? { targetString } : {}) };
            offset += values.length;
        }
    }
    return result;
}

function withUnit(string, value, unit = '', quantity) {
    if (string == null) return string;
    const number = (quantity === 'difference' || quantity === 'rate') && value > 0 && +string.replace(/,/g, '') !== 0 ? `+${string}` : string;
    return joinUnit(number, quantity === 'difference' && unit === '%' ? '%p' : unit);
}

function groupedDisplay(values, target, rawValues = [], averaged = false) {
    const canonical = value => rawValues.length ? value : tidy(value);
    const unique = [...new Set([...values, target].filter(valid).map(canonical))];
    // For a large axis, find equal displays by lookup to avoid formatting every pair.
    if (unique.length <= 24) {
        const result = displayGroup(unique, { target, rawValues, averaged });
        const byValue = new Map(unique.map((value, i) => [value, result.strings[i]]));
        return { strings: values.map(value => byValue.get(canonical(value)) ?? null), targetString: result.targetString, decimals: result.decimals };
    }
    const base = baseDecimals(unique, rawValues, averaged);
    let strings, collisions, decimals = base;
    for (; decimals <= base + 3; decimals++) {
        strings = new Map(unique.map(value => [value, formatNumber(value, decimals)]));
        const seen = new Map();
        collisions = new Set();
        for (const [value, string] of strings) {
            if (seen.has(string)) { collisions.add(value); collisions.add(seen.get(string)); }
            else seen.set(string, value);
        }
        if (!collisions.size) break;
    }
    for (const value of collisions) strings.set(value, String(value).replace(/^-/, '−'));
    return { strings: values.map(value => strings.get(canonical(value)) ?? null), targetString: strings.get(canonical(target)), decimals: Math.min(decimals, base + 3) };
}

function displayValues(values, unit, quantity = 'value', rawValues = [], averaged = false) {
    return groupedDisplay(values, undefined, rawValues, averaged).strings.map((string, i) => withUnit(string, values[i], unit, quantity));
}

function extrema(items) {
    if (!items.length) return {};
    return {
        max: items.reduce((a, b) => b.value > a.value ? b : a),
        min: items.reduce((a, b) => b.value < a.value ? b : a)
    };
}

function statistics(values, unit) {
    if (!values.length) return {};
    const sorted = [...values].sort((a, b) => a - b);
    const middle = Math.floor(sorted.length / 2);
    const fields = { min: sorted[0], median: sorted.length % 2 ? sorted[middle] : between(sorted[middle - 1], sorted[middle], .5), max: sorted.at(-1), mean: meanOf(values) };
    const strings = displayValues(Object.values(fields), unit);
    return { ...fields, display: Object.fromEntries(Object.keys(fields).map((key, i) => [key, strings[i]])) };
}

function delta(value, unit, decimals) {
    if (!valid(value)) return { value: null, display: null };
    const rounded = tidy(value);
    let number = formatNumber(rounded, decimals);
    while (rounded && +number === 0 && decimals < 20) number = formatNumber(rounded, ++decimals);
    if (rounded && +number === 0) number = String(rounded).replace(/^-/, '−');
    return { value, display: withUnit(number, value, unit, 'difference') };
}

// Units and names whose values are already rates: a percent change of them would read as a second kind of percent.
// An exchange rate is a price: its change in percent is what people quote.
const RATE_TEXT = /[%％]|퍼센트|percent|\bpp\b|(?<!환)[률율](?![\p{L}\p{N}])|(?<!exchange )\brates?\b/iu;
/** A name or an axis title that gives percent as its only unit: "점유율 (%)". */
const PERCENT_TEXT = /^[^()（）,/·]*[(（]?\s*(?:%|％|퍼센트|percent)\s*[)）]?$/iu;

function perLabel(entry, labels, scope, presentation, options) {
    const { unit, quantity, strings, targetString, decimals } = presentation;
    // The difference of two percentages is in points, also where only the title says that the values are percentages.
    const step = unit || (options.percent && quantity === 'value' ? '%' : '');
    const items = entry.values.flatMap((value, i) => valid(value) ? [{ label: labels[i], value, display: strings[i] }] : []);
    const nulls = scope.shown - items.length;
    const result = { scope, count: items.length, nulls, display: { count: countText(items.length), nulls: countText(nulls) }, ...extrema(items) };
    if (options.additive && quantity === 'value' && ADDITIVE_UNITS.has(unit) && items.length) {
        const sum = sumOf(items.map(item => item.value));
        if (valid(sum)) { result.sumOfShown = sum; result.display.sumOfShown = displayValues([sum], unit, 'value', [sum])[0]; }
    }
    if (options.ordered && items.length) {
        result.first = items[0];
        result.last = items.at(-1);
        const between = (from, to) => {
            const difference = minus(to, from);
            const percent = quantity === 'value' && !options.rates && from > 0 && to >= 0 ? difference / from * 100 : null;
            return { ...delta(difference, step, decimals), ...(valid(percent) ? { rate: percent / 100, rateDisplay: displayValues([percent], '%', 'rate')[0] } : {}) };
        };
        const toLast = ({ value }) => between(value, result.last.value);
        if (items.length > 1) {
            const indices = entry.values.flatMap((value, i) => valid(value) ? [i] : []);
            const previous = items.at(-2);
            const skippedNulls = scope.shown - indices.at(-2) - 2;
            result.change = { from: previous.label, to: result.last.label, ...toLast(previous), skippedNulls, skippedNullsDisplay: countText(skippedNulls) };
            result.totalChange = { from: result.first.label, to: result.last.label, ...delta(minus(result.last.value, result.first.value), step, decimals) };
            // With the peak and the change of the whole range alone, a caller gave the second as the fall since the first.
            // From the item just before the last one, `change` says it already.
            result.sinceExtreme = Object.fromEntries(['max', 'min'].filter(key => result[key].value !== result.last.value && result[key] !== previous).map(key => [key, toLast(result[key])]));
        }
        const course = seriesCourse(entry.values, labels);
        if (course) {
            const at = i => ({ label: labels[i], display: strings[i] });
            const run = found => {
                if (!found) return found;
                const { display: change, rateDisplay: rate } = between(entry.values[found.from], entry.values[found.to]);
                return { ...found, from: at(found.from), to: at(found.to), change, rate };
            };
            const { first, last } = result, { display: change, rateDisplay: rate } = toLast(first);
            result.course = { whole: { from: first, to: last, change, rate }, up: course.up.map(i => labels[i]), down: course.down.map(i => labels[i]), unchanged: course.unchanged, alone: course.alone.map(i => labels[i]), rise: run(course.rise), fall: run(course.fall) };
        }
    }
    if (options.target !== undefined) {
        const { value, label } = options.target;
        const below = items.filter(item => isUnder(item.value, value)).length;
        const atOrAbove = items.length - below;
        result.target = { value, ...(label !== undefined ? { label } : {}), display: targetString, atOrAbove, below, atOrAboveDisplay: countText(atOrAbove), belowDisplay: countText(below) };
        if (result.last) result.target.lastGap = delta(minus(result.last.value, value), step, decimals);
    }
    return result;
}

export const differenceText = (value, unit, decimals) => delta(value, unit, decimals).display;

const NAMED_BELOW = 5;
// 49.99999999999999 is 50 that a division left a trace on.
const isUnder = (value, line) => tidy(value) < tidy(line);

// The items under the reference line, for every series drawn on its axis. The facts of one series give a count only,
// and a caller that reads the items off the values tends to name the last one.
export function itemsBelow(target, entries, ordered, display) {
    const series = entries.map(({ name, labels, values, strings }, index) => {
        const items = values.flatMap((value, i) => valid(value) ? [{ label: String(labels[i]), display: strings[i], below: isUnder(value, target.value), at: i }] : []);
        const runs = [];
        items.forEach((item, i) => {
            if (!item.below) return;
            // A period without a value ends the run.
            if (i && items[i - 1].below && items[i - 1].at === item.at - 1) runs.at(-1)[1] = item.label;
            else runs.push([item.label, item.label]);
        });
        return { name: name || (entries.length > 1 ? `Series ${index + 1}` : undefined), count: items.length, below: items.filter(item => item.below), above: items.filter(item => !item.below), runs: ordered ? runs : [] };
    }).filter(entry => entry.count);
    return series.length ? { value: target.value, label: target.label, display, series } : undefined;
}

// The facts as data for the caller, without the marks that only the wording needs. The host refuses hidden properties.
export function publicFacts({ periodLabels: _periodLabels, wholeEnd: _wholeEnd, below: _below, ...facts }) {
    return facts.series ? { ...facts, series: facts.series.map(({ callerName: _callerName, sinceExtreme: _sinceExtreme, course: _course, ...series }) => series) } : facts;
}

export function chartFacts(args, meta = {}) {
    if (args.horizontalReversed) {
        args = Object.assign(Object.create(args), {
            labels: [...args.labels].reverse(),
            series: args.series.map(entry => ({ ...entry, values: [...entry.values].reverse() })),
            highlight: args.originalHighlight ?? args.highlight
        });
    }
    const { type } = args;
    const labels = (args.labels ?? []).map(String);
    const analysis = meta.analysis ?? (['aggregate', 'compare'].includes(args.analysisResult?.type) ? args.analysisResult : undefined);
    const labelColumn = meta.labelColumn ?? analysis?.columns[0] ?? '';
    const beforeLimit = analysis?.groupCount ?? meta.beforeLimit;
    const common = analysis?.type === 'compare' ? analysis.groupCount : undefined;
    const scope = (shown, valid) => ({ shown, valid, ...(beforeLimit !== undefined ? { beforeLimit } : {}), ...(common !== undefined ? { common } : {}) });
    const periodKeys = args.analysisResult?.type === 'summary' && !args.analysisResult.by ? null : periodColumnKeys(labels, labelColumn);
    const facts = { type, place: /기관|부서|지역|시도|시군구|기관명|청|과/.test(labelColumn), ...(periodKeys ? { periodLabels: true } : {}) };
    const displays = meta.displays ?? (['scatter', 'bubble', 'histogram', 'box', 'violin'].includes(type) ? [] : chartDisplay(args));
    const targetIndex = args.target?.series ?? 0;
    const entries = SINGLE.includes(type) ? args.series.slice(0, 1) : args.series;
    const seriesInfo = i => {
        const { name, quantity = 'value' } = entries[i];
        const field = args.seriesFields?.[i];
        return { index: i, ...(name ? { name } : {}), unit: args.seriesUnits?.[i] || args.unit || '', quantity, ...(field ? { field } : {}) };
    };
    if (type === 'heatmap') {
        const cells = entries.flatMap((entry, row) => entry.values.flatMap((value, col) => valid(value) ? [{ row: entry.name || `Row ${row + 1}`, label: labels[col], value, display: displays[row].strings[col] }] : []));
        facts.scope = { ...scope(labels.length, cells.length), cells: labels.length * entries.length };
        Object.assign(facts, extrema(cells));
        if (analysis?.type === 'compare') facts.series = entries.slice(0, 3).map((entry, i) => ({
            ...seriesInfo(i), ...perLabel(entry, labels, scope(labels.length, entry.values.filter(valid).length), displays[i], {})
        }));
    } else if (type === 'indicator') {
        const [value, embeddedReference] = entries[0].values;
        const reference = args.target?.value ?? embeddedReference ?? undefined;
        facts.scope = scope(1, Number(valid(value)));
        const unit = displays[0].unit;
        facts.value = value;
        facts.display = { value: displays[0].strings[0] };
        if (reference !== undefined) {
            const difference = valid(value) && valid(reference) && valid(value - reference) ? minus(value, reference) : null;
            const ratio = valid(value) && reference && valid(value / reference) ? value / reference : null;
            Object.assign(facts, { reference, difference, ratio });
            Object.assign(facts.display, { reference: displays[0].targetString ?? displays[0].strings[1], difference: delta(difference, unit, displays[0].decimals).display, ratio: displayValues([ratio === null ? null : ratio * 100], '%')[0] });
        }
    } else {
        const keys = args.analysisResult?.type === 'summary' || meta.valueSorted || (analysis && !['label', 'original'].includes(analysis.sort)) ? null : periodKeys;
        const ordered = keys?.every((key, i) => i === 0 || key > keys[i - 1]);
        const additive = ADDITIVE_TYPES.includes(type) && (analysis ? analysis.type === 'aggregate' && ['sum', 'count'].includes(analysis.function) : meta.beforeLimit !== undefined);
        const indices = entries.length > 3 && targetIndex >= 3 ? [0, 1, targetIndex] : entries.slice(0, 3).map((_, i) => i);
        facts.series = indices.map(i => {
            const entry = entries[i], info = seriesInfo(i), { unit } = info;
            if (['scatter', 'bubble'].includes(type)) {
                const pairs = entry.values.flatMap((y, j) => valid(y) && valid(entry.x[j]) && (type !== 'bubble' || valid(entry.size[j])) ? [[entry.x[j], y, entry.size?.[j]]] : []);
                const columns = meta.pointColumns?.[i] ?? [];
                const range = (axis, unit) => {
                    const values = pairs.map(pair => pair[axis]);
                    const [min, max] = [Math.min(...values), Math.max(...values)];
                    const [low, high] = displayValues([min, max], unit, 'value', values);
                    return { ...(columns[axis] ? { column: columns[axis] } : {}), min, max, display: { min: low, max: high } };
                };
                return { ...info, scope: scope(entry.values.length, pairs.length), count: pairs.length, display: { count: countText(pairs.length) }, ...(pairs.length ? { x: range(0, meta.xUnit), y: range(1, unit), ...(type === 'bubble' ? { size: range(2, meta.sizeUnits?.[i]) } : {}) } : {}) };
            }
            const values = entry.values.filter(valid);
            const ownScope = scope(entry.values.length, values.length);
            if (['histogram', 'box', 'violin'].includes(type)) {
                const { display, ...stats } = statistics(values, unit);
                return { ...info, scope: ownScope, count: values.length, ...stats, display: { ...display, count: countText(values.length) } };
            }
            const texts = [unit, entry.name, type === 'barh' ? args.x_title : entry.secondary ? args.y2_title : args.y_title].filter(text => typeof text === 'string').map(text => text.trim());
            const [rates, percent] = [RATE_TEXT, PERCENT_TEXT].map(pattern => texts.some(text => pattern.test(text)));
            const fact = perLabel(entry, labels, ownScope, displays[i], { ordered, additive, rates, percent, target: i === targetIndex ? args.target : undefined });
            return { ...info, ...fact };
        });
        facts.scope = facts.series.find(series => series.index === targetIndex).scope;
        // In a stack the line is read against the total, not against one series. A target set for one series is that series' own.
        if (args.target && ['line', 'area', 'bar', 'barh', 'combo'].includes(type) && !(args.stacked && (meta.shared || entries.length > 1))) {
            const { unit, quantity, targetString } = displays[targetIndex];
            const drawn = entries.flatMap((entry, i) => (args.target.series === undefined || i === targetIndex) && Boolean(entry.secondary) === Boolean(entries[targetIndex].secondary) && displays[i].unit === unit && displays[i].quantity === quantity
                ? [{ name: entry.name, labels, values: entry.values, strings: displays[i].strings }] : []);
            facts.below = itemsBelow(args.target, [...drawn, ...(meta.sameAxis ?? []).filter(entry => entry.quantity === quantity)], ordered, targetString);
        }
    }
    if (beforeLimit > labels.length) {
        // A list cut to its first rows holds the extreme of the whole set only at the end it was sorted by.
        const field = args.seriesFields?.[0] ?? 'value';
        const sorted = analysis ? analysis.type === 'compare' ? analysis.rankedBy === field : ['value', 'share'].includes(field) : meta.sortedSeries === 0;
        facts.wholeEnd = sorted && { desc: 'max', asc: 'min' }[analysis ? analysis.sort : meta.sortOrder] || 'none';
    }
    if (args.highlight) {
        const index = type === 'combo' ? entries.findIndex((entry, i) => (entry.kind ?? (i === 0 ? 'bar' : 'line')) === 'bar') : 0;
        facts.highlighted = highlightIndices(args.highlight, labels, entries[index].values, args.target).map(i => labels[i]);
        facts.highlight = Object.keys(args.highlight)[0];
    }
    if (analysis?.type === 'compare') {
        Object.assign(facts, compareFacts(analysis, facts.series?.[0], meta.exact));
        if (facts.series && args.callerSeriesNames?.[0]) facts.series[0].callerName = true;
    }
    return facts;
}

function compareFacts(analysis, series, exact) {
    const { overall, mode, period, groupCount } = analysis;
    // The difference of two percentages is in points; the two sides are still percentages.
    const unit = analysis.unit || (['base', 'target', 'value', 'reference', 'difference'].includes(series?.field) ? series.unit.replace(/^%p$/, '%') : '');
    const valueKeys = mode === 'period' ? ['base', 'target'] : ['value', 'reference'];
    const values = valueKeys.map(key => overall[key]);
    const averaged = ['mean', 'median'].includes(analysis.function);
    const displays = groupedDisplay(values, undefined, exact ? values : [], averaged);
    const relative = mode === 'period' ? 'rate' : 'ratio';
    const percent = overall[relative] * 100;
    const relativeDisplay = valid(overall[relative]) && valid(percent)
        ? (relative === 'ratio' ? `${formatNumber(percent, 1)}%` : displayValues([percent], '%', 'rate')[0]) : null;
    return {
        compare: { mode, ...(period ? { period } : {}), overall: {
            ...overall, scope: 'common', display: {
                ...Object.fromEntries(valueKeys.map((key, i) => [key, withUnit(displays.strings[i], values[i], unit)])),
                difference: delta(overall.difference, unit, displays.decimals).display, [relative]: relativeDisplay
            }
        } },
        ...Object.fromEntries(['onlyInBase', 'onlyInTarget'].filter(key => analysis[key]).map(key => [key, { count: analysis[key].count, names: analysis[key].names.slice(0, 3) }])),
        ...(analysis.excludedRows ? { excludedRows: analysis.excludedRows } : {}),
        ...(analysis.missingGroupRows ? { missingGroupRows: analysis.missingGroupRows } : {}),
        common: groupCount
    };
}

export function analysisPresentation(result, locale) {
    const fields = result.type === 'compare'
        ? result.mode === 'period' ? ['base', 'target', 'difference', 'rate', ...(result.shareTotals ? ['base_share', 'target_share', 'share_change'] : [])] : ['value', 'reference', 'difference', 'ratio']
        : ['value', ...(result.function === 'sum' || result.function === 'count' ? ['share'] : []), ...(['label', 'original'].includes(result.sort) ? ['change', 'changeRate'] : [])];
    const relative = ['share', 'rate', 'ratio', 'changeRate', 'base_share', 'target_share'];
    const signed = ['difference', 'change', 'rate', 'changeRate', 'share_change'];
    const values = field => result.groups.map(group => valid(group[field]) ? group[field] * (relative.includes(field) || field === 'share_change' ? 100 : 1) : null);
    const labels = result.groups.map(group => group.group);
    const paired = fields.filter(field => !relative.includes(field) && !signed.includes(field));
    const commonValues = paired.flatMap(values).map(value => valid(value) ? tidy(value) : value);
    const averaged = ['mean', 'median'].includes(result.function);
    // A mean has more digits than its data. A sum has theirs, and a caller writes the amount as it is told here;
    // the labels of a chart stay rounded.
    const common = groupedDisplay(commonValues, undefined, averaged ? [] : commonValues, averaged);
    const commonDisplay = common.strings.map((string, i) => withUnit(string, commonValues[i], result.unit));
    const display = Object.fromEntries(fields.map(field => {
        if (paired.includes(field)) {
            const start = paired.indexOf(field) * labels.length;
            return [field, commonDisplay.slice(start, start + labels.length)];
        }
        const percent = relative.includes(field);
        const unit = percent ? '%' : field === 'share_change' || (result.unit === '%' && signed.includes(field)) ? '%p' : result.unit;
        const quantity = signed.includes(field) ? percent ? 'rate' : 'difference' : 'value';
        return [field, displayValues(values(field), unit, quantity)];
    }));
    const field = result.type === 'aggregate' || result.mode === 'reference' ? 'value' : 'target';
    const entry = { values: values(field) };
    const presentation = { unit: result.unit, quantity: 'value', strings: display[field], decimals: common.decimals };
    const facts = chartFacts({ type: 'bar', unit: result.unit, labels, series: [entry] }, { analysis: result, displays: [presentation], exact: !averaged });
    if (result.type === 'aggregate' && result.excludedRows) facts.excludedRows = result.excludedRows;
    const lines = [...factLines(facts, locale), ...courseLines(facts, locale)];
    if (result.mode !== 'period') return { display, factLines: lines };
    // The largest total is not the largest change, so each line says what it is the largest of.
    const ko = locale === 'ko', largest = ['difference', 'rate'].map(name => {
        const all = result.groups.map(group => group[name]).filter(valid), at = result.groups.findIndex(group => group[name] === Math.max(...all));
        return all.length > 1 && Math.max(...all) > 0 && display[name] ? `${ko ? { difference: '증감', rate: '증감률' }[name] : { difference: 'change', rate: 'change rate' }[name]} ${labels[at]} ${display[name][at]}` : '';
    }).filter(Boolean);
    return { display, factLines: [
        ...lines.map(line => /^(최댓값|최솟값|Maximum|Minimum): /.test(line) ? `${result.period.target} ${line}` : line),
        ...(largest.length ? [`${ko ? '가장 크게 늘어난 항목' : 'Largest increase'}: ${largest.join(', ')}`] : [])
    ] };
}

function wording(facts, locale, several = facts.series?.length > 1) {
    const ko = locale === 'ko';
    const countUnit = ko ? facts.place ? '곳' : '항목' : ' items';
    const number = n => `${countText(n)}${countUnit}`;
    const series = facts.type === 'heatmap' ? undefined : facts.series?.find(item => item.target) ?? facts.series?.[0];
    const { shown, valid, cells } = series?.scope ?? facts.scope;
    const count = cells ?? shown;
    const scope = ko
        ? cells === undefined ? `표시 ${number(count)} 중 유효 ${number(valid)}` : `표시 ${countText(count)}칸 중 유효 ${countText(valid)}칸`
        : cells === undefined ? `${number(count)} shown, ${number(valid)} valid` : `${countText(count)} cells shown, ${countText(valid)} valid`;
    const periods = comparePeriodWords(facts.compare?.period, locale);
    const commonScope = facts.compare?.mode === 'period'
        ? (ko ? `${periods ? '양 기간' : '양쪽'} 공통 ${number(facts.common)}` : `${number(facts.common)} common to both ${periods ? 'periods' : 'sides'}`)
        : (ko ? `공통 ${number(facts.common ?? 0)}` : `${number(facts.common ?? 0)} with both values`);
    // With several series a title or a fact line describes one of them (the target, else the first): name it as a heatmap names its row.
    const seriesName = several && series?.name ? `${series.name} · ` : '';
    return { ko, series, seriesName, number, scope, commonScope, periods, scoped: (line, common = false) => `${line} · ${common ? commonScope : scope}` };
}

function comparePeriodWords(period, locale) {
    const base = periodWords(period?.base, locale), target = periodWords(period?.target, locale);
    return base && target ? { base, target } : null;
}

function compareLine(facts, ko, words) {
    if (!facts.compare) return undefined;
    const { mode, period, overall: { display } } = facts.compare;
    if (mode === 'period' && display.target && display.base && display.difference) {
        const { base, target } = words ?? period;
        const rate = display.rate ? `${ko && words ? '' : ' '}(${display.rate})` : '';
        return ko ? `${target} ${display.target}, ${base} 대비 ${display.difference}${rate}` : `${target} ${display.target}, ${display.difference} vs ${base}${rate}`;
    }
    if (mode === 'reference' && display.ratio && display.difference) {
        return ko ? `기준 대비 ${display.ratio}, 차이 ${display.difference}` : `${display.ratio} of reference, difference ${display.difference}`;
    }
    return undefined;
}

const amongShown = (facts, ko) => ko ? `표시한 ${facts.place ? '곳' : '항목'} 중 ` : 'of those shown, ';

function compareTitle(facts, ko, periods, label) {
    const first = facts.series?.[0], end = facts.wholeEnd;
    if (periods && first?.count) {
        const { field, min, max } = first;
        if (['rate', 'difference', 'share_change'].includes(field) && (min.value !== 0 || max.value !== 0)) {
            const name = first.name || (ko ? { rate: '증감률', difference: '증감', share_change: '비중 변화' }
                : { rate: 'Change rate', difference: 'Change', share_change: 'Share change' })[field];
            const decline = end === 'min' ? min.value < 0 : max.value <= 0;
            const among = end && end !== (decline ? 'min' : 'max') ? amongShown(facts, ko) : '';
            const item = decline ? min : max;
            const basis = /대비|(?<![\p{L}\p{N}_])vs(?![\p{L}\p{N}_])/iu.test(name) ? '' : ko ? `(${periods.base} 대비)` : ` vs ${periods.base}`;
            const overall = facts.compare.overall.display[field];
            const tail = overall ? (ko ? `, 전체 ${overall}` : `, overall ${overall}`) : '';
            return ko ? `${periods.target} ${name}${basis}: ${among}${label(item.label)} ${item.display}${ro(item.display)} ${decline ? '가장 크게 줄어듦' : '가장 큼'}${tail}`
                : `${periods.target} ${name}${basis}: ${among}${label(item.label)} ${decline ? 'fell most' : 'highest'} at ${item.display}${tail}`;
        }
        if (['base_share', 'target_share'].includes(field)) {
            const side = field === 'base_share' ? 'base' : 'target';
            const title = first.callerName ? first.name : ko ? '비중' : 'share';
            const prefix = first.callerName && [periods[side], facts.compare.period[side]].some(period => title.includes(period)) ? '' : `${periods[side]} `;
            const among = end ? amongShown(facts, ko) : '';
            return ko ? `${prefix}${title}: ${among}${label(max.label)} ${max.display}${ro(max.display)} 가장 큼`
                : `${prefix}${title}: ${among}${label(max.label)} highest at ${max.display}`;
        }
    }
    return compareLine(facts, ko, periods);
}

function targetLine(series, ko, number, { label = value => value, named = false, legacy = false } = {}) {
    const target = series?.target;
    if (!target || !series.count) return undefined;
    const name = named && target.label
        ? labelStatesValue(target.label, target.value, series.unit) ? target.label : `${target.label}(${target.display})`
        : `${ko ? '목표' : 'target'} ${target.display}`;
    const gap = legacy ? displayValues([target.lastGap?.value], series.unit, 'difference')[0] : target.lastGap?.display;
    if (gap) return ko ? `${label(series.last.label)} ${series.last.display}, ${name} 대비 ${gap}`
        : `${label(series.last.label)} ${series.last.display}, ${gap} vs ${name}`;
    return ko ? `${name} 미달 ${target.belowDisplay}/${number(series.count)}`
        : `${target.belowDisplay}/${number(series.count)} below ${name}`;
}

function belowLine({ below, series, scope: shownScope }, ko, number) {
    if (!below) return undefined;
    const { label, value, display } = below;
    const name = label ? labelStatesValue(label, value, series[0].unit) ? label : `${label}(${display})` : `${ko ? '목표' : 'target'} ${display}`;
    const some = below.series.filter(entry => entry.below.length), none = below.series.filter(entry => !entry.below.length);
    const cap = some.length > 2 ? 3 : NAMED_BELOW;
    const parts = some.slice(0, NAMED_BELOW).map(entry => {
        const n = entry.below.length, all = n === entry.count;
        const detail = all ? ''
            : n <= cap ? entry.below.map(item => `${item.label} ${item.display}`).join(', ')
                : entry.runs.length && entry.runs.length <= 3 ? entry.runs.map(([from, to]) => from === to ? from : `${from}~${to}`).join(', ')
                    : entry.above.length <= cap ? `${entry.above.map(item => item.label).join(', ')} ${ko ? '제외' : 'excepted'}` : '';
        const counted = all ? ko ? `전체 ${countText(n)}개` : `all ${countText(n)}`
            : detail ? `${countText(n)}${ko ? '개' : ''}` : ko ? `${countText(entry.count)}개 중 ${countText(n)}개` : `${countText(n)} of ${countText(entry.count)}`;
        return `${below.series.length > 1 && entry.name ? `${entry.name} ` : ''}${counted}${detail ? `${ko ? '' : ' '}(${detail})` : ''}`;
    });
    if (some.length > NAMED_BELOW) parts.push(ko ? `그 밖의 계열 ${some.length - NAMED_BELOW}개에도 있음` : `and in ${some.length - NAMED_BELOW} more series`);
    const names = none.map(entry => entry.name).filter(Boolean);
    const without = !none.length ? '' : names.length === none.length && names.length <= 3 ? names.join(', ') : ko ? `나머지 계열 ${none.length}개` : `the other ${none.length} series`;
    const list = !some.length ? ko ? '없음' : 'none' : `${parts.join(', ')}${without ? ko ? `; ${without} 없음` : `; none in ${without}` : ''}`;
    const { shown, beforeLimit } = shownScope;
    const cut = beforeLimit > shown ? ko ? ` · 전체 ${number(beforeLimit)} 중 ${number(shown)} 표시` : ` · ${countText(shown)} of ${number(beforeLimit)} shown` : '';
    return `${ko ? `${name}보다 낮은 항목` : `Below ${name}`}: ${list}${cut}`;
}

function rankLine(facts, ko, number, label = value => value) {
    if (!facts.highlighted?.length || !['bottom', 'top'].includes(facts.highlight)) return undefined;
    const labels = facts.highlighted.slice(0, 3).map(label).join(', ');
    const count = number(facts.highlighted.length);
    return ko ? `${labels} ${facts.highlight === 'bottom' ? '하위' : '상위'} ${count}`
        : `${facts.highlight === 'bottom' ? 'Bottom' : 'Top'} ${count}: ${labels}`;
}

function ro(text) {
    const value = String(text ?? '').trim();
    if (!value || /%p?$/.test(value)) return '로';
    const last = value.at(-1);
    if (/[0-9]/.test(last)) return /[036]/.test(last) ? '으로' : '로';
    const code = last.charCodeAt(0);
    if (code >= 0xAC00 && code <= 0xD7A3) {
        const jong = (code - 0xAC00) % 28;
        return jong === 0 || jong === 8 ? '로' : '으로';
    }
    return '로';
}

// several: the chart has more series than these facts (facts read back from one trace of a chart).
export function titleDraft(facts, locale = 'ko', several = undefined) {
    const { ko, series, seriesName, number, scope, commonScope, periods } = wording(facts, locale, several);
    const label = value => facts.periodLabels ? periodWords(value, locale) ?? value : value;
    const { shown, valid, cells, beforeLimit } = series?.scope ?? facts.scope;
    const missing = valid < (cells ?? shown);
    const tail = beforeLimit > shown
        ? ko ? `전체 ${number(beforeLimit)} 중 ${number(shown)} 표시${missing ? `, 유효 ${cells === undefined ? number(valid) : `${countText(valid)}칸`}` : ''}`
            : `${countText(shown)} of ${number(beforeLimit)} shown${missing ? `, ${countText(valid)}${cells === undefined ? '' : ' cells'} valid` : ''}`
        : missing ? scope : '';
    const scoped = (line, common = false) => [line, tail, common && (facts.onlyInBase || facts.onlyInTarget || facts.excludedRows || facts.missingGroupRows) ? commonScope : ''].filter(Boolean).join(' · ');
    const target = targetLine(series, ko, number, { label, named: true });
    if (target) return scoped(`${seriesName}${target}`);
    const compare = compareTitle(facts, ko, periods, label);
    if (compare) return scoped(compare, true);
    // One highlighted maximum: the sentence about the maximum says more than a rank or a trend.
    const peak = facts.highlight === 'top' && facts.highlighted.length === 1 && facts.highlighted[0] === series?.max?.label;
    if (series?.count && facts.highlighted?.length && !peak) {
        const rank = rankLine(facts, ko, number, label);
        if (rank) return scoped(rank);
        if (facts.highlight === 'labels') {
            const picked = facts.highlighted.slice(0, 3).map(label).join(', ');
            return scoped(ko ? `강조: ${picked}` : `Highlighted: ${picked}`);
        }
    }
    if (series?.totalChange?.display && !peak) {
        const { first, last, totalChange } = series;
        const range = `${first.label}~${last.label}`;
        return scoped(`${seriesName}${label(range)} ${first.display}→${last.display}${ko ? '' : ' '}(${totalChange.display})`);
    }
    const lowest = facts.wholeEnd === 'min' && series?.min;
    const extreme = lowest || (series?.max ?? facts.max);
    if (extreme && typeof extreme === 'object') {
        const among = !lowest && facts.wholeEnd && facts.wholeEnd !== 'max' ? amongShown(facts, ko) : '';
        const subject = `${extreme.row ? `${extreme.row} · ` : seriesName}${among}${label(extreme.label)}`;
        return scoped(ko ? `${subject} ${extreme.display}${ro(extreme.display)} ${lowest ? '가장 작음' : '가장 큼'}` : `${subject} ${lowest ? 'lowest' : 'highest'} at ${extreme.display}`);
    }
    return undefined;
}

export function legacyTargetTitle(facts, locale, several) {
    const { ko, series, seriesName, number, scoped } = wording(facts, locale, several);
    const target = targetLine(series, ko, number, { legacy: true });
    return target ? scoped(`${seriesName}${target}`) : undefined;
}

/**
 * The course of each series over its periods, for the caller only: these lines stay out of a note, where the chart shows
 * them. The highest and the lowest value are named where no other line says them, which is so for every series but one.
 */
export function courseLines(facts, locale = 'ko', { extremes = false, by } = {}) {
    const { series: shown } = wording(facts, locale);
    return (facts.type === 'heatmap' ? [] : facts.series ?? []).filter(series => series.course).map(series =>
        courseLine(series.course, { name: series.name, by, ...(extremes || series !== shown ? { max: series.max, min: series.min } : {}) }, locale));
}

const highlightLine = (facts, ko, number) => {
    if (!facts.highlighted?.length) return undefined;
    const count = number(facts.highlighted.length);
    return `${ko ? `실제 강조 ${count}` : `${count} highlighted`}: ${rankLine(facts, ko, number) ?? facts.highlighted.slice(0, 3).join(', ')}`;
};

/** What a target or a highlight says, for a chart whose other facts are told in lines of their own. */
export function askedLines(facts, locale = 'ko', several = undefined) {
    const { ko, series, seriesName, number, scoped } = wording(facts, locale, several);
    const target = targetLine(series, ko, number, { named: true }), highlight = highlightLine(facts, ko, number);
    return [target && `${seriesName}${target}`, highlight].filter(Boolean).map(line => scoped(line).replace(/\p{Cc}/gu, ' '));
}

export function factLines(facts, locale = 'ko', several = undefined) {
    const { ko, series, seriesName, number, scoped, periods } = wording(facts, locale, several);
    const lines = [];
    const target = targetLine(series, ko, number, { named: true });
    if (target) lines.push(scoped(`${seriesName}${target}`));
    const below = belowLine(facts, ko, number);
    if (below) lines.push(below);
    const compare = compareLine(facts, ko);
    if (compare) lines.push(scoped(compare, true));
    if (facts.onlyInBase || facts.onlyInTarget) {
        const only = [facts.onlyInBase, facts.onlyInTarget].filter(Boolean);
        const count = number(only.reduce((sum, item) => sum + item.count, 0));
        const names = only.flatMap(item => item.names).slice(0, 3).join(', ');
        lines.push(scoped(ko ? `한쪽${periods ? ' 기간' : ''}에만 있어 비교에서 제외: ${count} (${names})` : `Excluded from comparison, present ${periods ? 'in one period' : 'on one side'}: ${count} (${names})`, true));
    }
    if (facts.excludedRows) lines.push(scoped(ko ? `유효한 값이 없어 제외한 행: ${countText(facts.excludedRows)}행` : `Rows excluded for missing or nonnumeric values: ${countText(facts.excludedRows)}`, Boolean(facts.compare)));
    const highlight = highlightLine(facts, ko, number);
    if (highlight) lines.push(scoped(highlight));
    if (series?.change?.display) lines.push(scoped(`${seriesName}${series.change.from}→${series.change.to} ${series.change.display}${series.change.rateDisplay ? ` (${series.change.rateDisplay})` : ''}`));
    for (const [key, label] of [['max', ko ? '최댓값' : 'Maximum'], ['min', ko ? '최솟값' : 'Minimum']]) {
        const item = series?.[key] ?? facts[key];
        const since = series?.sinceExtreme?.[key], change = since?.display && `${since.display}${since.rateDisplay ? ` (${since.rateDisplay})` : ''}`;
        const after = !change ? '' : ko ? `, 그 뒤 ${series.last.label}까지 ${change}` : `, then ${change} to ${series.last.label}`;
        if (item && typeof item === 'object') lines.push(scoped(`${label}: ${item.row ? `${item.row} · ` : seriesName}${item.label} ${item.display}${after}`));
    }
    if (series?.display?.sumOfShown) lines.push(scoped(`${ko ? '표시값 합계' : 'Sum of shown values'}: ${series.display.sumOfShown}`));
    if (series?.display?.median) lines.push(scoped(ko
        ? `최솟값 ${series.display.min}, 중앙값 ${series.display.median}, 최댓값 ${series.display.max}, 평균 ${series.display.mean}`
        : `Minimum ${series.display.min}, median ${series.display.median}, maximum ${series.display.max}, mean ${series.display.mean}`));
    if (series?.x) {
        // The columns are named: an axis title may say one thing while another column is drawn.
        const ranges = [['x', series.x], ['y', series.y], [ko ? '원 크기' : 'circle size', series.size]].filter(([, range]) => range);
        lines.push(scoped(`${ko ? '좌표 범위' : 'Coordinate ranges'}: ${ranges.map(([name, { column, display }]) => `${name} ${column ? `${column} ` : ''}${display.min}~${display.max}`).join(', ')}`));
    }
    if (facts.type === 'indicator' && facts.display.value) {
        const { value, reference, difference, ratio } = facts.display;
        const parts = [`${ko ? '지표값' : 'Indicator value'} ${value}`];
        if (reference) parts.push(`${ko ? '기준값' : 'Reference'} ${reference}`);
        if (difference) parts.push(`${ko ? '차이' : 'Difference'} ${difference}`);
        if (ratio) parts.push(`${ko ? '기준 대비' : 'Ratio to reference'} ${ratio}`);
        lines.push(scoped(parts.join(', ')));
    }
    return lines.slice(0, below ? 6 : 5).map(line => line.replace(/\p{Cc}/gu, ' '));
}
