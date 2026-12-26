import { chartFacts, courseLines } from './chart-facts.js';
import { inspectColumn } from './column-roles.js';
import { indexOf, parseCell, selectRows } from './eda.js';
import { periodBounds, periodKey } from './period.js';
import { askedColumns } from './row-names.js';

// The course of the series that a list of rows or a pivot holds, in the words that charts and aggregates use.

const COLUMNS = 4;
const SERIES = 8;
/** Days between two rows that still make a series of dates, and not a list of events that each have one. */
const STEP = 7;

const lineOf = (labels, entry, labelColumn, unit, locale, by) =>
    courseLines(chartFacts({ type: 'line', labels, series: [entry], unit }, { labelColumn }), locale, { extremes: true, by });

/** 1 for a column of days: weeks and months come first, as they are what a series is told in. */
const namesDays = (dataset, i) => Number(periodKey(dataset.rows.find(row => row[i].trim())?.[i].trim() ?? '')[0] === 'D');

/** The rows in the order of a column of periods that have a year, when each period has one row. */
function inOrder(dataset, rows, i, close = false) {
    const dated = rows.map(({ row }) => row).filter(row => row[i].trim()), cells = dated.map(row => row[i].trim());
    if (cells.length < 2 || new Set(cells).size < cells.length) return undefined;
    const { period } = inspectColumn(dataset, i);
    if (!period?.hasYear) return undefined;
    const keyed = dated.map((row, at) => ({ row, key: period.keyMap.get(cells[at]) })).sort((a, b) => a.key < b.key ? -1 : 1);
    if (keyed.some(({ key }, at) => at && key === keyed[at - 1].key)) return undefined;
    const start = ({ key }) => periodBounds(key).start / 864e5;
    if (close && keyed.some((entry, at) => at && entry.key[0] === 'D' && start(entry) - start(keyed[at - 1]) > STEP)) return undefined;
    return keyed.map(({ row }) => row);
}

/**
 * Rows with one row per period are a series for each of their number columns. The column of the periods may be missing
 * from the request: a caller that asked for the values alone counted thirteen falling weeks as twelve.
 */
export function rowsCourseLines(dataset, result, filter, locale) {
    if (result.type !== 'rows' || result.matchedRows < 2) return [];
    const wanted = [...new Set(askedColumns(result).map(name => indexOf(dataset, name, locale)))];
    const numbers = wanted.map(i => ({ i, ...inspectColumn(dataset, i) })).filter(({ role }) => role === 'numeric').slice(0, COLUMNS);
    if (!numbers.length) return [];
    const selected = selectRows(dataset, filter, locale), asked = wanted.filter(i => inspectColumn(dataset, i).period?.hasYear);
    const time = asked.length ? asked[0] : [...dataset.headers.keys()].filter(i => !wanted.includes(i)).sort((a, b) => namesDays(dataset, a) - namesDays(dataset, b)).find(i => inOrder(dataset, selected, i, true));
    const rows = time === undefined ? undefined : inOrder(dataset, selected, time);
    if (!rows) return [];
    return numbers.flatMap(({ i, name, unit }) => lineOf(rows.map(row => row[time].trim()), { name, values: rows.map(row => parseCell(row[i])?.value ?? null) },
        dataset.headers[time], unit, locale, asked.length ? undefined : dataset.headers[time]));
}

/** A pivot over periods holds one series for each entry of its second column. */
export function pivotCourseLines(result, locale) {
    if (result.type !== 'pivot' || !result.chart || result.chart.series.length > SERIES) return [];
    const { labels, series } = result.chart;
    return series.flatMap(({ name, values }) => lineOf(labels, { name, values }, result.columns[0], result.unit ?? '', locale));
}
