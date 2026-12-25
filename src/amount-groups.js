import { inspectColumn } from './column-roles.js';
import { FILTER_LIMIT, selectRows } from './eda.js';

// aggregate puts together the rows that share a value in its first column, and that value becomes the category. Given
// two columns of amounts, it puts nothing together: the amounts of the first stand where the years should be, and only
// the second is drawn.
const TYPES = ['line', 'area', 'bar', 'barh'];
const record = value => Boolean(value && typeof value === 'object' && !Array.isArray(value));
const oneEach = values => !values.includes('') && new Set(values).size === values.length;

/** What an aggregate of two columns reads, or null when the call is not one. */
function twoColumns(dataset, source) {
    const { type, columns, function: fn, filter } = source.analysis ?? {};
    if (type !== 'aggregate' || fn === 'count' || !Array.isArray(columns) || columns.length !== 2 || columns[0] === columns[1] || !columns.every(name => dataset.headers.includes(name))) return null;
    const roles = dataset.headers.map((_, i) => inspectColumn(dataset, i, { weeks: true })), role = name => roles[dataset.headers.indexOf(name)];
    const filters = [source.filter ?? [], filter ?? []];
    if (role(columns[1]).role !== 'numeric' || !filters.every(Array.isArray)) return null;
    const conditions = filters.flat().filter((item, i, all) => all.findIndex(other => ['column', 'op', 'value'].every(key => other?.[key] === item?.[key])) === i);
    let rows;
    try { rows = selectRows(dataset, conditions).map(({ row }) => row); } catch { return null; }
    const cells = name => rows.map(row => row[dataset.headers.indexOf(name)].trim());
    return rows.length && conditions.length <= FILTER_LIMIT ? { columns, conditions, rows, role, cells, reducer: fn === undefined ? {} : { function: fn }, amounts: role(columns[0]).role === 'numeric' && oneEach(cells(columns[0])) } : null;
}

const names = (series, columns) => Array.isArray(series) && series.length === columns.length && columns.every(name => series.some(entry => record(entry) && entry.column === name));

/** Both columns as series along a label column, in the form of a call. */
function alongCall({ path, table, join, sort, limit }, { columns, conditions }, label, series) {
    return {
        source: { path, ...(table === undefined ? {} : { table }), ...(join === undefined ? {} : { join }), labels: label,
            ...(conditions.length ? { filter: conditions } : {}), ...(sort === undefined ? {} : { sort }), ...(limit === undefined ? {} : { limit }) },
        series: names(series, columns) ? series : columns.map(column => ({ column }))
    };
}

/**
 * An aggregate that comes with a label column besides its own two names the axis itself. Amounts are drawn as a series
 * each along it; the items of a category column as a series each, which is a pivot.
 */
export function aggregateAlongLabels(dataset, { source, series, type }) {
    const label = source.labels ?? source.x, read = TYPES.includes(type) && typeof label === 'string' && dataset.headers.includes(label) ? twoColumns(dataset, source) : null;
    if (!read || read.columns.includes(label)) return null;
    const { columns: [group, value], conditions, role, cells, reducer } = read, labels = cells(label);
    if (read.amounts) {
        if (!oneEach(labels) || series !== undefined && !names(series, read.columns) && !(Array.isArray(series) && series.length === 1 && series[0]?.column === 'value')) return null;
        const dropped = `source.analysis ${JSON.stringify(source.analysis)}`;
        return { ...alongCall(source, read, label, series), change: { entry: 'source.analysis → (dropped)',
            ko: `${group} 열과 ${value} 열은 둘 다 숫자라 ${label}별로 계열 하나씩 그렸습니다(${dropped}는 뺐습니다)`,
            en: `${group} and ${value} are both number columns, so each is drawn as a series by ${label} (dropped ${dropped})` } };
    }
    // Without a function, only rows that stand alone are drawn, so that nothing is added up unseen. Where most of the
    // items have no row at a label, the two columns do not cross, and the call meant something else.
    const groups = cells(group), pairs = labels.map((name, i) => JSON.stringify([name, groups[i]]));
    if (role(group).role !== 'category' || reducer.function === undefined && !oneEach(pairs) || new Set(pairs).size * 2 < new Set(labels).size * new Set(groups).size) return null;
    const { labels: _labels, x: _x, filter: _filter, analysis: _analysis, ...rest } = source;
    const analysis = { type: 'pivot', columns: [label, group, value], ...reducer, ...(conditions.length ? { filter: conditions } : {}) };
    return { source: { ...rest, analysis }, change: { entry: 'source.analysis → pivot',
        ko: `source.labels의 ${label} 열을 가로축으로, ${group} 열의 항목마다 계열 하나로 읽었습니다: source.analysis ${JSON.stringify(analysis)}`,
        en: `read source.labels ${JSON.stringify(label)} as the axis and each item of ${group} as a series: source.analysis ${JSON.stringify(analysis)}` } };
}

/** An aggregate whose groups are amounts, a different one in every row, in a table with a column that could group them. */
export function amountGroups(dataset, source) {
    const read = record(source) ? twoColumns(dataset, source) : null, given = read && (source.labels ?? source.x);
    if (!read?.amounts || read.rows.length < 3 || given === read.columns[0]) return null;
    // A running number names the rows without saying what they are.
    const labels = dataset.headers.filter(name => ['period', 'category'].includes(read.role(name).role) && !read.role(name).isIdentifier && new Set(read.cells(name).filter(Boolean)).size > 1);
    const alone = labels.filter(name => oneEach(read.cells(name))), candidates = alone.length ? alone : labels;
    const label = labels.includes(given) ? given : candidates.find(name => read.role(name).role === 'period') ?? candidates[0];
    return label === undefined ? null : { ...read, label, given: given !== undefined, alone: alone.includes(label) };
}

/**
 * The question before such a chart is drawn. Both readings stand side by side, each with its call: told only what is
 * wrong and how to mend it, a model gave up the axis that the user had asked for by name.
 * A call that names an axis or two series cannot be drawn as it is, so there is nothing to repeat.
 */
export function amountGroupsText({ source, series, type }, found, locale) {
    if (![...TYPES, 'combo'].includes(type)) return null;
    const { columns: [group, value], cells, label, alone, conditions, reducer } = found, ko = locale === 'ko';
    const repeatable = !found.given && !(Array.isArray(series) && series.some(entry => entry?.column === group)), sample = cells(group).slice(0, 3).join(', ');
    const form = call => `source:${JSON.stringify(call.source)},series:${JSON.stringify(call.series)}`, filter = conditions.length ? { filter: conditions } : {};
    const both = form(alongCall(source, found, label, series)), across = form(alongCall(source, { ...found, columns: [value] }, group));
    const grouped = `source.analysis:${JSON.stringify({ type: 'aggregate', columns: [label, value], ...reducer, ...filter })}`;
    const lines = ko ? [
        `아직 차트를 만들지 않았습니다. aggregate의 첫 열은 범주가 되는데 ${group} 열은 행마다 값이 다른 숫자라 묶이는 행이 없습니다. 사용자가 바란 차트를 골라, 나머지 인자는 그대로 두고 이렇게 바꿔 다시 부르세요.`,
        alone ? `- ${label}별로 ${group} 열과 ${value} 열을 함께 보는 차트: ${both}` : `- ${label}별로 묶은 차트(값 열은 하나만): ${grouped}${found.given ? '. source의 labels와 x는 뺍니다' : ''}`,
        `- ${group} 열의 숫자(${sample} …)를 범주 자리에 놓고 ${value} 열 하나를 보는 차트: ${across}`
    ] : [
        `The chart is not built yet. The first column of an aggregate becomes the categories, and ${group} is a number column that differs in every row, so no rows are put together. Choose the chart that the user asked for, keep the other arguments and call again with it.`,
        alone ? `- ${group} and ${value} together, by ${label}: ${both}` : `- grouped by ${label}, with one value column: ${grouped}${found.given ? '. Leave out labels and x of source' : ''}`,
        `- ${value} alone, with the numbers of ${group} (${sample} …) as the categories: ${across}`
    ];
    return { text: lines.join('\n'), repeatable };
}

/** What eda_analyze says of such a result. */
export function amountGroupsLine({ columns, label, alone, rows }, locale) {
    const [group, value] = columns, count = rows.length, ko = locale === 'ko';
    const next = alone ? ko ? `${label}별 값은 type rows에 columns ${JSON.stringify([label, ...columns])}로` : `For the values by ${label} use type rows with columns ${JSON.stringify([label, ...columns])}`
        : ko ? `${label}별로 묶으려면 columns ${JSON.stringify([label, value])}로` : `To group by ${label} use columns ${JSON.stringify([label, value])}`;
    return ko ? `${group} 열은 행마다 값이 다른 숫자라 묶인 행이 없습니다(${count}행이 ${count}그룹). ${next}, 열마다의 합계·평균은 type summary에 columns ${JSON.stringify(columns)}로 봅니다.`
        : `${group} is a number column that differs in every row, so no rows were put together (${count} rows, ${count} groups). ${next}; for the total and mean of each column use type summary with columns ${JSON.stringify(columns)}.`;
}
