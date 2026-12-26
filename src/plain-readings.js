import { joinUnit } from './chart-facts.js';
import { minus, sumOf } from './exact.js';

// Some calls have one sensible reading that their arguments, taken word for word, miss: an empty bar, a refused name.
// Each function here returns that reading with the words that tell the caller of it, or null when there is nothing to read.

const isNamed = entry => typeof entry?.name === 'string' && entry.name.trim() !== '';
const hasNumber = value => typeof value === 'number' && Number.isFinite(value);
const MOST_NAMED = 12;
/** What an entry of a plain bar series holds. An entry with more says something that the reading would drop, and is refused or read as it stands. */
const BAR_KEYS = ['name', 'values', 'quantity', 'secondary'];
const list = (names, ko) => names.slice(0, MOST_NAMED).join(', ') + (names.length > MOST_NAMED ? ko ? ` 외 ${names.length - MOST_NAMED}개` : ` and ${names.length - MOST_NAMED} more` : '');

/**
 * A table with a column for each item, cut to one row, leaves one category on the axis and a series for each item. The items
 * are what is compared, so they are the categories. `columns` are the columns behind the series and `labelColumn` the one
 * behind the category. The series stay when the call speaks of them as series: a stack or none, a target of one of them.
 */
export function barsAcross({ type, labels, series, highlight, stacked, target, title, ...args }, { columns = [], labelColumn = '' } = {}) {
    if (!['bar', 'barh'].includes(type) || stacked !== undefined || !Array.isArray(labels) || labels.length !== 1 || !Array.isArray(series) || series.length < 2 || target?.series !== undefined
        || !series.every(entry => isNamed(entry) && Array.isArray(entry.values) && entry.values.length === 1 && !entry.secondary && Object.keys(entry).every(key => BAR_KEYS.includes(key)))) return null;
    const wanted = highlight && Array.isArray(highlight.labels) ? highlight.labels : null;
    const names = series.map(entry => entry.name.trim()), only = String(labels[0]);
    if (new Set(names).size !== names.length || wanted?.includes(only)) return null;
    const chosen = wanted?.map(name => names.includes(name) ? name : names[columns.indexOf(name)] ?? name);
    // What the bars belong to stood at the axis; it stays there unless the title says it.
    const axis = type === 'barh' ? 'y_title' : 'x_title', given = args[axis]?.trim?.();
    const under = given && given !== labelColumn ? args[axis] : String(title ?? '').includes(only) ? undefined : only;
    return {
        read: { labels: names, series: [{ name: only, values: series.map(entry => entry.values[0]) }], [axis]: under, ...(chosen ? { highlight: { labels: chosen } } : {}) },
        change: { entry: 'series → labels',
            ko: `범주가 하나(${only})뿐이라 계열을 축의 항목으로 그렸습니다: ${list(names, true)}${highlight ? '' : '. 강조할 항목은 highlight.labels에 이 이름으로 줍니다'}`,
            en: `there is one category (${only}), so the series are drawn as the categories: ${list(names)}${highlight ? '' : '. Bars to highlight are given by these names in highlight.labels'}` }
    };
}

/** Nothing stands before the first bar of a waterfall, so a total there is 0 whatever is given for it. What is given is the level to start from. */
export function levelFirst({ type, measure, series, unit }) {
    const value = series?.[0]?.values?.[0];
    if (type !== 'waterfall' || !Array.isArray(measure) || measure[0] !== 'total' || !hasNumber(value) || value === 0) return null;
    const shown = joinUnit(String(value), unit ?? '');
    return {
        read: { measure: ['absolute', ...measure.slice(1)] },
        change: { entry: 'measure[0] total → absolute',
            ko: `첫 막대 앞에는 더할 것이 없어, 준 값(${shown})을 시작 수준(absolute)으로 그렸습니다`,
            en: `nothing comes before the first bar, so its value (${shown}) is drawn as the starting level (absolute)` }
    };
}

/** The level of each total: the last starting level and every change after it. They are added at once, because a level rounded on the way is another one. */
function totalLevels(measure, values) {
    let parts = [];
    return values.map((value, i) => {
        if (measure[i] === 'total') return sumOf(parts);
        if (measure[i] === 'absolute') parts = [];
        parts.push(value ?? 0);
        return undefined;
    });
}

const decimalsOf = value => (/\.(\d+)$/.exec(String(value)) ?? ['', ''])[1].length;

/** A total is drawn at the sum of the bars before it, whatever is given for it. Where the two differ, a step is missing or wrong. */
export function totalsApart({ type, measure, series, labels, unit }, locale) {
    const values = series?.[0]?.values;
    if (type !== 'waterfall' || !Array.isArray(measure) || !Array.isArray(values)) return [];
    return totalLevels(measure, values).flatMap((level, i) => {
        const value = values[i];
        // 0 stands for a value that was left out. A total written with fewer decimals than its steps is the same total.
        if (level === undefined || !hasNumber(value) || value === 0 || Math.abs(minus(level, value)) <= 0.5 * 10 ** -decimalsOf(value)) return [];
        const [sum, given] = [level, value].map(number => joinUnit(String(number), unit ?? ''));
        return [locale === 'ko'
            ? `${labels?.[i]}의 합계 막대는 앞 막대를 더한 값(${sum})에 그려집니다. 준 값(${given})과 다르니, 빠지거나 잘못된 증감이 없는지 자료를 확인하고 차이를 답에 밝히세요.`
            : `The total bar ${labels?.[i]} stands at the sum of the bars before it (${sum}), not at the value given for it (${given}). Check the data for a missing or wrong step, and mention the difference in the reply.`];
    });
}

/** The values of a waterfall with each total at the sum it is drawn at, so that what is said of the chart is what it shows. */
export function valuesDrawn({ type, measure, series }) {
    const values = series?.[0]?.values;
    if (type !== 'waterfall' || !Array.isArray(measure) || !Array.isArray(values)) return series;
    return [{ ...series[0], values: totalLevels(measure, values).map((level, i) => level ?? values[i]) }, ...series.slice(1)];
}

/** Names given where bars have their categories are the names of the points of a scatter or bubble chart. */
export function pointNames({ type, labels, series, source }) {
    if (!['scatter', 'bubble'].includes(type) || source !== undefined || !Array.isArray(labels) || !labels.length || labels.some(name => typeof name !== 'string')
        || !Array.isArray(series) || !series.length || series.some(entry => !Array.isArray(entry?.values) || entry.text !== undefined)) return null;
    const single = series.length === 1 && series[0].values.length === labels.length;
    // A series of one point for each name.
    if (!single && !(series.length === labels.length && series.every(entry => entry.values.length === 1))) return null;
    return {
        read: { labels: undefined, series: series.map((entry, i) => ({ ...entry, text: single ? [...labels] : [labels[i]] })) },
        change: { entry: 'labels → series[].text',
            ko: `labels의 이름을 점 이름(series[].text)으로 붙였습니다: ${list(labels, true)}`,
            en: `the names in labels are given to the points (series[].text): ${list(labels)}` }
    };
}

/** The call as it is meant, with a change for each argument that was read otherwise than it stands. */
export function readPlainly(args, known) {
    const changes = [];
    for (const reading of [pointNames, levelFirst, barsAcross]) {
        const found = reading(args, known);
        if (!found) continue;
        args = Object.fromEntries(Object.entries({ ...args, ...found.read }).filter(([, value]) => value !== undefined));
        changes.push(found.change);
    }
    return { args, changes };
}

/** How the numbers of a scatter or bubble chart are given: every point is one place in the lists of one series, not a series for each quantity. */
export function pointsShape(type, locale) {
    const bubble = type === 'bubble', example = `series:[{"x":[10,20],"values":[3,5]${bubble ? ',"size":[40,60]' : ''},"text":["A","B"]}]`;
    return locale === 'ko'
        ? `${type} 차트는 재는 양마다 계열을 나누지 않고, 계열 하나에 점마다 x(가로 값), values(세로 값)${bubble ? ', size(원 크기)' : ''}, text(이름)를 같은 순서와 개수로 줍니다. 예: ${example}`
        : `A ${type} chart has no series for each quantity: one series lists, point by point and in the same order and number, x (horizontal), values (vertical)${bubble ? ', size (circle size)' : ''} and text (name). Example: ${example}`;
}
