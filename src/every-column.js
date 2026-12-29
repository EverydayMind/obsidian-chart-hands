import { formatNumber } from './chart-facts.js';
import { selectRows } from './eda.js';
import { meanOf } from './exact.js';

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
    const tested = filter.filter(everyColumn), left = {}, inUse = new Set(selectRows(dataset, rowConditions(filter), locale, path).map(({ rowNumber }) => rowNumber - 1));
    const failing = columns.map(column => {
        const index = dataset.headers.indexOf(column);
        const kept = new Set(selectRows(dataset, tested.map(condition => ({ ...condition, column })), locale, path).map(({ rowNumber }) => rowNumber - 1));
        const cells = new Set(dataset.rows.flatMap((row, i) => kept.has(i) || !row[index].trim() ? [] : [i]));
        left[column] = [...cells].filter(i => inUse.has(i)).length;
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

/** A 9 that follows 6, 7 and 8 is an answer on the scale, as in a question from 0 to 10. */
const onTheScale = (cells, code) => [1, 2, 3].every(step => cells.includes(String(Number(code) - step)));
/** The condition on every column would take a true answer out of these columns. */
const keepApart = (names, ko) => !names.length ? '' : ko
    ? ` ${names.join(', ')}에서는 그 값이 점수일 수 있으니 그 열은 columns에서 빼고 따로 부르세요.`
    : ` In ${names.join(', ')} that value can be an answer: leave it out of columns and ask for it in a separate call.`;

/** The same condition on several listed columns: a row without one answer goes with its answers to the other questions. */
function droppedAnswersLine(dataset, columns, filter, cell, ko) {
    const tested = filter.filter(({ column, op }) => VALUE_OPS.includes(op) && columns.includes(column));
    for (const { op, value } of tested) {
        const names = [...new Set(tested.filter(other => other.op === op && other.value === value).map(({ column }) => column))];
        if (names.length < 2) continue;
        const kept = names.map(column => new Set(selectRows(dataset, [{ column, op, value }]).map(({ rowNumber }) => rowNumber - 1)));
        const rows = dataset.rows.filter((row, i) => names.some((name, k) => cell(row, name) && !kept[k].has(i)) && names.some((name, k) => cell(row, name) && kept[k].has(i))).length;
        const out = new Set(names.flatMap((name, k) => dataset.rows.flatMap((row, i) => kept[k].has(i) || !cell(row, name) ? [] : [cell(row, name)])));
        if (!rows || out.size > MOST_CODES) continue;
        const instead = JSON.stringify({ column: EVERY_COLUMN, op, value });
        return [ko
            ? `${op} ${value} 조건을 ${names.length}개 열에 함께 걸어, 다른 열에는 답이 있는 행 ${rows}개가 통째로 빠졌습니다. 열마다 따로 빼려면 그 조건들 대신 ${instead}을 주세요.`
            : `The condition ${op} ${value} on ${names.length} columns together dropped ${rows} whole rows that have an answer in another of these columns. To leave the value out of each column on its own, give ${instead} in place of those conditions.`];
    }
    return [];
}

/** One listed column was tested for a code, and the same code is still in the numbers of the others. */
export function codesLeftLines(dataset, { type, columns, filter } = {}, locale) {
    if (type !== 'summary' || !Array.isArray(columns) || columns.length < 2 || !Array.isArray(filter) || testsEveryColumn(filter)) return [];
    const selected = selectRows(dataset, filter, locale), ko = locale === 'ko';
    const cell = (row, column) => row[dataset.headers.indexOf(column)].trim();
    const dropped = droppedAnswersLine(dataset, columns, filter, cell, ko);
    if (dropped.length) return dropped;
    return filter.flatMap(condition => {
        const { column, op, value } = condition;
        if (!VALUE_OPS.includes(op) || !columns.includes(column)) return [];
        const kept = new Set(selectRows(dataset, [condition], locale).map(({ rowNumber }) => rowNumber - 1));
        const codes = [...new Set(dataset.rows.flatMap((row, i) => kept.has(i) || !cell(row, column) ? [] : [cell(row, column)]))];
        if (!codes.length || codes.length > MOST_CODES) return [];
        const scored = columns.filter(name => name !== column && codes.some(code => onTheScale(dataset.rows.map(row => cell(row, name)), code)));
        const others = columns.filter(name => name !== column && !scored.includes(name)).map(name => ({ name, count: selected.filter(({ row }) => codes.includes(cell(row, name))).length })).filter(({ count }) => count);
        if (!others.length) return [];
        const given = `${column} ${op} ${value}`, instead = codes.map(code => JSON.stringify({ column: EVERY_COLUMN, op: 'ne', value: code })).join(', ');
        return [ko
            ? `조건 ${given}는 ${column} 열만 보고 행을 골랐습니다. 그 조건으로 뺀 값(${codes.join(', ')})이 다른 열에는 남아 아래 계산에 들어 있습니다: ${others.map(({ name, count }) => `${name} ${count}개`).join(', ')}. 열마다 따로 빼려면 그 조건 대신 ${instead}을 주세요.${keepApart(scored, ko)}`
            : `The condition ${given} looked at ${column} only. The value it left out, ${codes.join(', ')}, is still in other columns and in the numbers below: ${others.map(({ name, count }) => `${name} ${count}`).join(', ')}. To leave it out of each column on its own, give ${instead} in place of that condition.${keepApart(scored, ko)}`];
    });
}

const CODE_SHAPE = /^-?[89]+$/;
/** The runs of a scale, such as 1 to 5, and the numbers apart from it that look like survey codes, such as 9 or 99. */
function scaleWithCodes(cells) {
    const values = [...new Set(cells)];
    if (values.length > 13 || !values.every(value => /^-?\d{1,3}$/.test(value))) return undefined;
    const sorted = values.sort((a, b) => a - b), start = sorted.findIndex(value => value >= 0);
    let end = start;
    while (end + 1 < sorted.length && sorted[end + 1] - sorted[end] === 1) end += 1;
    const codes = sorted.filter((_, i) => i < start || i > end);
    if (start < 0 || sorted[start] > 1 || end - start < 2 || !codes.length || codes.length > MOST_CODES || !codes.every(code => CODE_SHAPE.test(code))) return undefined;
    return { from: sorted[start], to: sorted[end], codes };
}

/**
 * The scale of a column as the rows in use show it, or else as the whole column does. Among 24 large companies no one
 * had answered 1, so 2 to 5 and 9 was taken for no scale, and an average with the 9s went out without a word. A column
 * can hold several questions, so the scale of the others counts only if the rows in use have answers on it and no others.
 */
function scaleInUse(dataset, name, cells) {
    const inUse = scaleWithCodes(cells);
    if (inUse) return inUse;
    const at = dataset.headers.indexOf(name), whole = scaleWithCodes(dataset.rows.map(row => row[at]?.trim()).filter(Boolean));
    if (!whole) return undefined;
    const codes = whole.codes.filter(code => cells.includes(code)), answers = cells.filter(cell => !codes.includes(cell));
    return codes.length && answers.length && answers.every(cell => Number(cell) >= Number(whole.from) && Number(cell) <= Number(whole.to)) ? { ...whole, codes } : undefined;
}

/** The same average without the code. Told only to leave the code out, a model divided the old sum by the smaller count. */
function averageWithout(codes, cells, median, ko) {
    const left = codes.map(Number), rest = cells.map(Number).filter(cell => !left.includes(cell)).sort((a, b) => a - b), mid = Math.floor(rest.length / 2);
    const value = formatNumber(median ? rest.length % 2 ? rest[mid] : (rest[mid - 1] + rest[mid]) / 2 : meanOf(rest), 2);
    return ko
        ? `${codes.join('·')}${codes.at(-1).endsWith('8') ? '을' : '를'} 뺀 ${median ? '중앙값' : '평균'} ${value}·${rest.length}개`
        : `${median ? 'median' : 'mean'} of the other ${rest.length}: ${value}`;
}

/** Answers on a scale with a number apart from it: the averages below count it in, and the caller tells whether it is a code. */
export function strayCodeLines(dataset, { type, columns, by, filter, function: fn } = {}, locale, inChart = false) {
    const averages = type === 'summary' ? [undefined, 'mean', 'median'].includes(fn) : type === 'aggregate' && ['mean', 'median'].includes(fn);
    const values = !averages || !Array.isArray(columns) ? [] : type === 'summary' ? columns : columns.slice(1), group = type === 'summary' ? by : columns?.[0];
    if (!values.length) return [];
    const ko = locale === 'ko', data = testsEveryColumn(filter) ? leaveOutCells(dataset, values, filter, locale).dataset : dataset;
    const selected = selectRows(data, rowConditions(filter), locale).filter(({ row }) => group === undefined || row[data.headers.indexOf(group)]?.trim());
    const read = values.map(name => ({ name, cells: selected.map(({ row }) => row[data.headers.indexOf(name)]?.trim()).filter(Boolean) }));
    const found = read.flatMap(({ name, cells }) => {
        const scale = scaleInUse(data, name, cells);
        return scale ? [{ name, ...scale, cells }] : [];
    });
    if (!found.length) return [];
    const list = found.map(({ name, from, to, codes, cells }) => {
        const counts = codes.map(code => `${code} × ${cells.filter(cell => cell === code).length}`).join(', ');
        return `${name} (${from}~${to}, ${counts}${group === undefined ? `, ${averageWithout(codes, cells, fn === 'median', ko)}` : ''})`;
    }).join('; ');
    const codes = [...new Set(found.flatMap(entry => entry.codes))], scored = read.filter(({ cells }) => codes.some(code => onTheScale(cells, code))).map(({ name }) => name);
    const instead = codes.map(value => JSON.stringify({ column: type === 'summary' ? EVERY_COLUMN : values[0], op: 'ne', value })).join(', ');
    return [ko
        ? `이어지는 점수와 떨어진 값이 함께 든 열이 있고, ${inChart ? '그릴 평균에는' : '아래 계산에는'} 그 값도 들어 있습니다: ${list}. 무응답 같은 코드라면 ${inChart ? 'source.analysis.filter' : 'filter'}에 ${instead}을 더해 빼세요.${keepApart(scored, ko)}`
        : `Some columns hold a scale and a number apart from it, and the ${inChart ? 'averages to be drawn' : 'numbers below'} count that number in: ${list}. If it is a code such as "no answer", leave it out by adding ${instead} to ${inChart ? 'source.analysis.filter' : 'filter'}.${keepApart(scored, ko)}`];
}

/**
 * A chart of averages that a code went into, or that whole rows were dropped from. The analysis tells of it beside its
 * numbers. A chart was built in silence after the right averages had been worked out, and the report took its numbers.
 */
export function chartCodesQuestion(dataset, analysis, locale) {
    const dropped = codesLeftLines(dataset, analysis, locale), lines = dropped.length ? dropped : strayCodeLines(dataset, analysis, locale, true);
    if (!lines.length) return null;
    return locale === 'ko'
        ? `아직 차트를 만들지 않았습니다. ${lines.join(' ')} 지금 그대로가 맞으면 같은 호출을 그대로 다시 보내세요. 그러면 차트를 만듭니다.`
        : `The chart is not built yet. ${lines.join(' ')} If everything is right as it is, send the same call again unchanged, and the chart is built.`;
}

/**
 * The caller took a code out of one question, and the same number stands apart from the scale of another: an average that
 * counts it in is not what was asked for. Told beside the numbers, the numbers were used all the same, so they are held back.
 */
export function codesLeftRefusal(dataset, { type, columns, by, filter, function: fn } = {}, locale) {
    if (![undefined, 'summary'].includes(type) || ![undefined, 'mean', 'median'].includes(fn) || !Array.isArray(columns) || columns.length < 2 || !Array.isArray(filter)
        || testsEveryColumn(filter) || !columns.every(name => dataset.headers.includes(name))) return undefined;
    const tested = filter.filter(({ column, op }) => VALUE_OPS.includes(op) && columns.includes(column));
    if (!tested.length) return undefined;
    // A row without a group is in no average.
    const ko = locale === 'ko', at = column => dataset.headers.indexOf(column), selected = selectRows(dataset, filter, locale).filter(({ row }) => !dataset.headers.includes(by) || row[at(by)].trim());
    const leftOut = condition => {
        const kept = new Set(selectRows(dataset, [condition], locale).map(({ rowNumber }) => rowNumber - 1));
        return [...new Set(dataset.rows.flatMap((row, i) => kept.has(i) || !row[at(condition.column)].trim() ? [] : [row[at(condition.column)].trim()]))];
    };
    const codes = tested.map(leftOut), known = [...new Set(codes.filter(list => list.length <= MOST_CODES).flat())];
    const cells = name => selected.map(({ row }) => row[at(name)].trim()).filter(Boolean);
    const others = columns.flatMap(name => {
        const left = (scaleInUse(dataset, name, cells(name))?.codes ?? []).filter(code => known.includes(code));
        return left.length ? [{ name, left, count: cells(name).filter(cell => left.includes(cell)).length }] : [];
    });
    if (!others.length) return undefined;
    const left = [...new Set(others.flatMap(entry => entry.left))], used = tested.filter((_, i) => codes[i].length <= MOST_CODES && codes[i].some(code => left.includes(code)));
    const given = used.map(({ column, op, value }) => `${column} ${op} ${value}`).join(', ');
    const scored = columns.filter(name => left.some(code => onTheScale(cells(name), code)));
    const instead = [...new Set(used.map(({ op, value }) => JSON.stringify({ column: EVERY_COLUMN, op, value })))].join(', ');
    return ko
        ? `계산하지 않았습니다. 조건 ${given}는 그 열만 보고 행을 고르므로, 이어지는 점수와 떨어진 값 ${left.join(', ')}가 다른 열에 남아 평균에 들어갑니다: ${others.map(({ name, count }) => `${name} ${count}개`).join(', ')}. 열마다 빼려면 filter에서 그 조건을 ${instead}로 바꾸세요. 그 값도 점수인 열이면 그 열만 따로 부르세요.${keepApart(scored, ko)}`
        : `Not calculated. The condition ${given} looks at its own column when it picks rows, so ${left.join(', ')}, a value apart from the scale, stays in other columns and would be averaged: ${others.map(({ name, count }) => `${name} ${count}`).join(', ')}. To leave it out of each column, replace that condition in filter with ${instead}. For a column in which the value is an answer, make a separate call.${keepApart(scored, ko)}`;
}
