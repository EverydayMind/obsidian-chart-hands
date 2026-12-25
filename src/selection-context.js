import { indexOf, parseCell, selectRows } from './eda.js';
import { inspectColumn } from './column-roles.js';
import { periodBounds } from './period.js';
import { formatConditions } from './source-line.js';

// What stands around the rows that a filter leaves: the period before a single row, and why nothing is left.

const LISTED = 8;
const LONG = 40;
const short = value => {
    const text = value.replace(/\s+/gu, ' ').trim(), cut = [...text].slice(0, LONG).join('');
    return cut === text ? text : `${cut}…`;
};
const bare = value => value.replace(/\s/gu, '').toLowerCase();

/** The columns among these that hold periods with a year, each with the start of the period a cell names. */
const periodsOf = (dataset, columns) => columns.map(i => ({ i, period: inspectColumn(dataset, i).period }))
    .filter(({ period }) => period?.hasYear)
    .map(({ i, period }) => ({ i, start: cell => periodBounds(period.keyMap.get(cell.trim()) ?? '')?.start }));

/**
 * A filter that leaves one row of a series picks one period of it. The row of the period before is given with it:
 * a model that had asked for one week made up the values of the week before when its table had a column for them.
 */
export function rowBeforeLine(dataset, result, filter = [], locale) {
    if (result.type !== 'rows' || result.matchedRows !== 1 || result.rows.length !== 1) return '';
    const columnOf = ({ column }) => indexOf(dataset, column, locale);
    const [series, ...others] = periodsOf(dataset, [...new Set(filter.map(columnOf))]);
    const start = series?.start(dataset.rows[result.rows[0].rowNumber - 1][series.i]);
    if (start === undefined) return '';
    const periods = new Set([series, ...others].map(({ i }) => i));
    let last = -Infinity, rows = [];
    for (const { row } of selectRows(dataset, filter.filter(condition => !periods.has(columnOf(condition))), locale)) {
        const at = series.start(row[series.i]);
        if (at === undefined || at >= start || at < last) continue;
        if (at > last) rows = [];
        last = at;
        rows.push(row);
    }
    if (rows.length !== 1) return '';
    const [row] = rows, shown = result.columns.map(name => indexOf(dataset, name, locale)).filter(i => !periods.has(i) && row[i].trim());
    if (!shown.length) return '';
    const named = i => `${dataset.headers[i]} ${short(row[i])}`, values = shown.map(named).join(', ');
    return locale === 'ko' ? `바로 앞 기간(${named(series.i)})의 행: ${values}` : `The row of the period before (${named(series.i)}): ${values}`;
}

/** What a column holds in place of a value that no row has: the values with that text in them, or else its range or its values. */
function insteadLine(dataset, index, value, locale) {
    const ko = locale === 'ko', counts = new Map();
    for (const row of dataset.rows) {
        const held = row[index].trim();
        if (held) counts.set(held, (counts.get(held) ?? 0) + 1);
    }
    const values = [...counts.keys()], asked = bare(value);
    const none = ko ? `${dataset.headers[index]} 열에 '${short(value)}' 값이 없습니다.` : `Column ${dataset.headers[index]} has no '${short(value)}'.`;
    const list = (items, text) => items.slice(0, LISTED).map(text).join(', ') + (items.length > LISTED ? ko ? ` 외 ${items.length - LISTED}가지` : ` and ${items.length - LISTED} more` : '');
    const near = asked ? values.filter(held => bare(held).includes(asked) || (bare(held).length > 1 && asked.includes(bare(held)))) : [];
    if (near.length) {
        const found = list(near, held => ko ? `${short(held)}(${counts.get(held)}행)` : `${short(held)} (${counts.get(held)} row${counts.get(held) > 1 ? 's' : ''})`);
        return ko ? `${none} 비슷한 값: ${found}.` : `${none} Similar values: ${found}.`;
    }
    if (!values.length) return ko ? `${none} 이 열은 모두 비어 있습니다.` : `${none} The column is empty.`;
    const { role } = inspectColumn(dataset, index), [period] = periodsOf(dataset, [index]);
    const at = period ? period.start : role === 'numeric' ? held => parseCell(held).value : undefined;
    if (at && values.length > LISTED) {
        const first = values.reduce((a, b) => at(b) < at(a) ? b : a), last = values.reduce((a, b) => at(b) > at(a) ? b : a);
        return ko ? `${none} 있는 값: ${short(first)}~${short(last)}(${values.length}가지).` : `${none} It holds ${values.length} values from ${short(first)} to ${short(last)}.`;
    }
    return ko ? `${none} 있는 값: ${list(values, short)}.` : `${none} It holds: ${list(values, short)}.`;
}

/** Why a filter leaves no row: how many rows each condition picks by itself, and what the column holds instead. */
export function emptySelectionLines(dataset, result, filter = [], locale) {
    if (!filter.length || result.filteredRows !== 0 || !dataset.rows.length) return [];
    const alone = filter.map(condition => ({ condition, rows: selectRows(dataset, [condition], locale).length }));
    const counts = alone.map(({ condition, rows }) => `${formatConditions([condition], locale)} → ${rows}`).join(', ');
    return [
        ...(alone.length > 1 ? [locale === 'ko' ? `조건마다 따로 맞는 행 수: ${counts}.` : `Rows that match each condition by itself: ${counts}.`] : []),
        ...alone.filter(({ condition, rows }) => !rows && condition.op === 'eq').slice(0, 3)
            .map(({ condition }) => insteadLine(dataset, indexOf(dataset, condition.column, locale), condition.value, locale))
    ];
}
