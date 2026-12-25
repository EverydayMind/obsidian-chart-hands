import { chartFacts, courseLines } from './chart-facts.js';
import { inspectColumn } from './column-roles.js';
import { indexOf, parseCell, selectRows } from './eda.js';

// The course of the series that a list of rows or a pivot holds, in the words that charts and aggregates use.

const COLUMNS = 4;
const SERIES = 8;

const lineOf = (labels, entry, labelColumn, unit, locale) =>
    courseLines(chartFacts({ type: 'line', labels, series: [entry], unit }, { labelColumn }), locale, { extremes: true });

/** Rows with one column of periods and one row per period are a series for each of their number columns. */
export function rowsCourseLines(dataset, result, filter, locale) {
    if (result.type !== 'rows' || result.matchedRows < 2) return [];
    const columns = [...new Set(result.columns.map(name => indexOf(dataset, name, locale)))].map(i => ({ i, ...inspectColumn(dataset, i) }));
    const time = columns.find(({ period }) => period?.hasYear);
    if (!time) return [];
    const byKey = new Map();
    for (const { row } of selectRows(dataset, filter, locale)) {
        const key = time.period.keyMap.get(row[time.i].trim());
        if (key === undefined) continue;
        if (byKey.has(key)) return [];
        byKey.set(key, row);
    }
    const rows = [...byKey].sort(([a], [b]) => a < b ? -1 : 1).map(([, row]) => row);
    return columns.filter(({ role }) => role === 'numeric').slice(0, COLUMNS).flatMap(({ i, name, unit }) =>
        lineOf(rows.map(row => row[time.i].trim()), { name, values: rows.map(row => parseCell(row[i])?.value ?? null) }, time.name, unit, locale));
}

/** A pivot over periods holds one series for each entry of its second column. */
export function pivotCourseLines(result, locale) {
    if (result.type !== 'pivot' || !result.chart || result.chart.series.length > SERIES) return [];
    const { labels, series } = result.chart;
    return series.flatMap(({ name, values }) => lineOf(labels, { name, values }, result.columns[0], result.unit ?? '', locale));
}
