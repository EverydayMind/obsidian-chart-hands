import { selectRows } from './eda.js';

/** In a condition of a summary, the column name that stands for each of the listed columns on its own. */
export const EVERY_COLUMN = '*';
const everyColumn = condition => condition?.column === EVERY_COLUMN;
/** The conditions that pick rows. */
export const rowConditions = filter => Array.isArray(filter) && filter.some(everyColumn) ? filter.filter(condition => !everyColumn(condition)) : filter;
export const testsEveryColumn = filter => Array.isArray(filter) && filter.some(everyColumn);

/**
 * A survey writes 9 for "no answer" in each question. A condition on one question picks rows, so the 9 of the other
 * questions stays, and conditions on all of them drop whole rows with their valid answers. A condition on "*" leaves
 * out cells: in each listed column, those that do not meet it count as blank.
 */
export function leaveOutCells(dataset, columns, filter, locale, path) {
    const tested = filter.filter(everyColumn), left = {};
    const failing = columns.map(column => {
        const index = dataset.headers.indexOf(column);
        const kept = new Set(selectRows(dataset, tested.map(condition => ({ ...condition, column })), locale, path).map(({ rowNumber }) => rowNumber - 1));
        const cells = new Set(dataset.rows.flatMap((row, i) => kept.has(i) || !row[index].trim() ? [] : [i]));
        left[column] = cells.size;
        return { index, cells };
    });
    const originalCells = dataset.originalCells ? new Map(dataset.originalCells) : undefined;
    const rows = dataset.rows.map((row, i) => {
        const blank = failing.filter(({ cells }) => cells.has(i));
        if (!blank.length) return row;
        const copy = [...row];
        for (const { index } of blank) copy[index] = '';
        const original = originalCells?.get(row);
        if (original) originalCells.set(copy, original.map((cell, index) => blank.some(entry => entry.index === index) ? '' : cell));
        return copy;
    });
    return { dataset: { ...dataset, rows, ...(originalCells ? { originalCells } : {}) }, left };
}

const VALUE_OPS = ['ne', 'lt', 'lte', 'gt', 'gte'];
/** Codes are few. Many different values left out by a condition are a range of amounts. */
const MOST_CODES = 2;

/** One listed column was tested for a code, and the same code is still in the numbers of the others. */
export function codesLeftLines(dataset, { type, columns, filter } = {}, locale) {
    if (type !== 'summary' || !Array.isArray(columns) || columns.length < 2 || !Array.isArray(filter) || testsEveryColumn(filter)) return [];
    const selected = selectRows(dataset, filter, locale), ko = locale === 'ko';
    const cell = (row, column) => row[dataset.headers.indexOf(column)].trim();
    return filter.flatMap(condition => {
        const { column, op, value } = condition;
        if (!VALUE_OPS.includes(op) || !columns.includes(column)) return [];
        const kept = new Set(selectRows(dataset, [condition], locale).map(({ rowNumber }) => rowNumber - 1));
        const codes = [...new Set(dataset.rows.flatMap((row, i) => kept.has(i) || !cell(row, column) ? [] : [cell(row, column)]))];
        if (!codes.length || codes.length > MOST_CODES) return [];
        const others = columns.filter(name => name !== column).map(name => ({ name, count: selected.filter(({ row }) => codes.includes(cell(row, name))).length })).filter(({ count }) => count);
        if (!others.length) return [];
        const given = `${column} ${op} ${value}`, instead = codes.map(code => JSON.stringify({ column: EVERY_COLUMN, op: 'ne', value: code })).join(', ');
        return [ko
            ? `조건 ${given}는 ${column} 열만 보고 행을 골랐습니다. 그 조건으로 뺀 값(${codes.join(', ')})이 다른 열에는 남아 아래 계산에 들어 있습니다: ${others.map(({ name, count }) => `${name} ${count}개`).join(', ')}. 열마다 따로 빼려면 그 조건 대신 ${instead}을 주세요.`
            : `The condition ${given} looked at ${column} only. The value it left out, ${codes.join(', ')}, is still in other columns and in the numbers below: ${others.map(({ name, count }) => `${name} ${count}`).join(', ')}. To leave it out of each column on its own, give ${instead} in place of that condition.`];
    });
}
