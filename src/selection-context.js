import { barTexts, eitherText, indexOf, parseCell, selectRows } from './eda.js';
import { conditionOrder } from './column-order.js';
import { inspectColumn } from './column-roles.js';
import { periodBounds } from './period.js';
import { askedColumns } from './row-names.js';
import { formatConditions } from './source-line.js';

// What stands around the rows that a filter leaves: the period before a single row, and why nothing is left.

const LISTED = 8;
const LONG = 40;
/** A cell with more characters is a text, not a name or a period that was written differently. */
const NAME = 200;
const short = value => {
    const text = value.replace(/\s+/gu, ' ').trim(), cut = [...text].slice(0, LONG).join('');
    return cut === text ? text : `${cut}…`;
};
/** The text of a condition as it was given: a blank at its start or end belongs to it. */
const operand = value => {
    const text = [...value.replace(/[\r\n\t]/gu, ' ')];
    return text.length > LONG ? `${text.slice(0, LONG).join('')}…` : text.join('');
};
/** For finding a similar text: no blanks, no capitals, and 'W1' for 'W01'. */
const bare = value => value.replace(/\s/gu, '').toLowerCase().replace(/(^|[^\d.])0+(?=\d)/gu, '$1');
const digit = character => character !== undefined && character >= '0' && character <= '9';
/** Whether a text stands in another one, but not as a piece of a longer number: 'W1' is not in 'W10'. */
function standsIn(part, whole) {
    for (let at = whole.indexOf(part); at >= 0; at = whole.indexOf(part, at + 1)) {
        const end = at + part.length;
        if (!(digit(part[0]) && digit(whole[at - 1])) && !(digit(part[part.length - 1]) && digit(whole[end]))) return true;
    }
    return false;
}

/** The columns among these that hold periods with a year, each with the start of the period a cell names. */
const periodsOf = (dataset, columns) => columns.map(i => ({ i, period: inspectColumn(dataset, i).period }))
    .filter(({ period }) => period?.hasYear)
    .map(({ i, period }) => ({ i, start: cell => periodBounds(period.keyMap.get(cell.trim()) ?? '')?.start }));

/** Whether a column holds parts of a year: months or quarters without their year, or the bare numbers of months, quarters or weeks. */
function dividesYear(dataset, i) {
    const { period } = inspectColumn(dataset, i);
    return period ? !period.hasYear : dataset.rows.every(row => /^\s*(?:0?[1-9]|[1-4]\d|5[0-3])?\s*$/u.test(row[i]));
}

/** The one row of the latest period before this start; nothing when that period has several rows. */
function rowBefore(rows, { i, start }, chosen) {
    let last = -Infinity, found = [];
    for (const { row } of rows) {
        const at = start(row[i]);
        if (at === undefined || at >= chosen || at < last) continue;
        if (at > last) found = [];
        last = at;
        found.push(row);
    }
    return found.length === 1 ? found[0] : undefined;
}

/**
 * A filter that leaves one row of a series picks one period of it. The row of the period before is given with it:
 * a model that had asked for one week made up the values of the week before when its table had a column for them.
 */
export function rowBeforeLine(dataset, result, filter = [], locale) {
    if (result.type !== 'rows' || result.matchedRows !== 1 || result.rows.length !== 1) return '';
    const columnOf = ({ column }) => indexOf(dataset, column, locale), asked = [...new Set(filter.map(columnOf))];
    const series = periodsOf(dataset, asked), chosen = dataset.rows[result.rows[0].rowNumber - 1];
    const periods = new Set(series.map(({ i }) => i)), years = series.some(({ i }) => /^\D*\d{4}\D*$/u.test(chosen[i]));
    // A month or quarter next to a column of years: the period before is not simply the year before.
    if (!series.length || asked.some(i => !periods.has(i) && (years ? dividesYear(dataset, i) : inspectColumn(dataset, i).period))) return '';
    const rows = selectRows(dataset, filter.filter(condition => !periods.has(columnOf(condition))), locale);
    // Two columns of periods (the week and the day it was entered) may name different rows: then none is the one before.
    const found = new Set(series.map(one => { const at = one.start(chosen[one.i]); return at === undefined ? undefined : rowBefore(rows, one, at); }));
    const [row] = found;
    if (found.size !== 1 || !row) return '';
    const ofRow = names => names.map(name => indexOf(dataset, name, locale)).filter(i => !periods.has(i));
    const wanted = ofRow(askedColumns(result)), shown = wanted.filter(i => row[i].trim());
    if (!wanted.length) return '';
    const named = i => `${dataset.headers[i]} ${short(row[i])}`;
    const values = shown.length ? [...ofRow(result.nameColumns ?? []), ...shown].map(named).join(', ') : (locale === 'ko' ? '요청한 열이 모두 빈 칸' : 'the requested columns are blank');
    return locale === 'ko' ? `바로 앞 기간(${named(series[0].i)})의 행: ${values}` : `The row of the period before (${named(series[0].i)}): ${values}`;
}

/** How often a column holds each of its values. */
function valueCounts(dataset, index) {
    const counts = new Map();
    for (const row of dataset.rows) {
        const held = row[index].trim();
        if (held) counts.set(held, (counts.get(held) ?? 0) + 1);
    }
    return counts;
}

const NONE = {
    ko: { eq: (column, value) => `${column} 열에 '${value}' 값이 없습니다.`, contains: (column, value) => `${column} 열에는 '${value}' 글자가 든 값이 없습니다.`, prefix: (column, value) => `${column} 열에는 앞부분이 '${value}'인 값이 없습니다.` },
    en: { eq: (column, value) => `Column ${column} has no '${value}'.`, contains: (column, value) => `Column ${column} has no value containing '${value}'.`, prefix: (column, value) => `Column ${column} has no value starting with '${value}'.` }
};

/** What a column holds in place of a value that no row has: the values with that text in them, or else its range or its values. */
function insteadLine(dataset, index, counts, { op, value }, locale) {
    const ko = locale === 'ko', values = [...counts.keys()], asked = bare(value), { role } = inspectColumn(dataset, index);
    const says = NONE[ko ? 'ko' : 'en'][op], range = () => formatConditions([{ column: dataset.headers[index], op, value: operand(value) }], locale);
    const none = says ? says(dataset.headers[index], operand(value)) : ko ? `${range()}에 맞는 값이 없습니다.` : `No value meets ${range()}.`;
    const list = (items, text) => items.slice(0, LISTED).map(text).join(', ') + (items.length > LISTED ? ko ? ` 외 ${items.length - LISTED}가지` : ` and ${items.length - LISTED} more` : '');
    // '99' is not similar to 99100: numbers are answered with their range.
    const near = !says || role === 'numeric' || asked.length > NAME ? [] : values.filter(held => { if (held.length > NAME) return false; const text = bare(held); return standsIn(asked, text) || (text.length > 1 && standsIn(text, asked)); });
    if (near.length) {
        const found = list(near, held => ko ? `${short(held)}(${counts.get(held)}행)` : `${short(held)} (${counts.get(held)} row${counts.get(held) > 1 ? 's' : ''})`);
        return ko ? `${none} 비슷한 값: ${found}.` : `${none} Similar values: ${found}.`;
    }
    if (!values.length) return ko ? `${none} 이 열은 모두 비어 있습니다.` : `${none} The column is empty.`;
    const [period] = periodsOf(dataset, [index]);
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
    const alone = filter.map(condition => ({ condition, rows: selectRows(dataset, [condition], locale).length })), held = new Map();
    const heldBy = index => held.get(index) ?? held.set(index, valueCounts(dataset, index)).get(index);
    // A caption may write a period that is only the beginning of a value like the value itself; here the two differ.
    const named = ({ column, op, value }) => op === 'prefix' ? locale === 'ko' ? `${column} 앞부분 ${operand(value)}` : `${column} starting with ${operand(value)}` : formatConditions([{ column, op, value: operand(value) }], locale);
    const counts = alone.map(({ condition, rows }) => `${named(condition)} → ${rows}`).join(', ');
    return [
        ...(alone.length > 1 ? [locale === 'ko' ? `조건마다 따로 맞는 행 수: ${counts}.` : `Rows that match each condition by itself: ${counts}.`] : []),
        ...alone.filter(({ condition, rows }) => !rows && condition.op !== 'ne' && condition.value.trim()).slice(0, 3)
            .flatMap(({ condition }) => {
                const index = indexOf(dataset, condition.column, locale), missing = barTexts(dataset, index, condition)?.missing ?? [condition.value];
                return missing.slice(0, 3).map(value => insteadLine(dataset, index, heldBy(index), { ...condition, value }, locale));
            })
    ];
}

const OTHERS = 5;

/**
 * What a range over numbers or periods did that its text does not say. Rows whose cell is neither, as 미정, are left out:
 * they are named, except for a total row. And where a column can hold months or amounts (2007.10) and the call does not
 * say which, the rows that the other reading would pick are given.
 */
export function rangeLines(dataset, filter, locale, filterName) {
    const conditions = Array.isArray(filter) ? filter : [], ko = locale === 'ko', columns = new Map();
    for (const condition of conditions) if (['gt', 'gte', 'lt', 'lte'].includes(condition.op)) {
        const index = indexOf(dataset, condition.column, locale);
        columns.set(index, [...(columns.get(index) ?? []), condition]);
    }
    return [...columns].flatMap(([index, ranges]) => {
        const name = dataset.headers[index], range = formatConditions(ranges.map(condition => ({ ...condition, value: operand(condition.value) })), locale), lines = [];
        const others = conditions.filter(condition => !ranges.includes(condition));
        const orders = ranges.map(({ op, value }) => conditionOrder(dataset, index, op, value).leftOut?.() ?? { cells: [] }), out = [...new Set(orders.flatMap(({ cells }) => cells))];
        if (out.length) {
            const held = new Map(), period = orders.some(order => order.period);
            for (const { row } of selectRows(dataset, others, locale, filterName)) held.set(row[index].trim(), (held.get(row[index].trim()) ?? 0) + 1);
            const lost = out.filter(cell => held.has(cell)), more = lost.length - OTHERS;
            const named = lost.slice(0, OTHERS).map(cell => ko ? `'${short(cell)}'(${held.get(cell)}행)` : `'${short(cell)}' (${held.get(cell)} row${held.get(cell) > 1 ? 's' : ''})`).join(', ') + (more > 0 ? ko ? ` 외 ${more}가지` : ` and ${more} more` : '');
            if (lost.length) lines.push(ko ? `${range} 조건은 ${period ? '기간으로' : '수로'} 읽을 수 없는 값의 행을 뺐습니다: ${named}.`
                : `The condition ${range} left out the rows whose value is no ${period ? 'period' : 'number'}: ${named}.`);
        }
        const amounts = dataset.places?.amounts ?? [];
        if (!amounts.includes(name) && inspectColumn(dataset, index).twoReadings) {
            const [months, numbers] = [dataset, { ...dataset, places: { amounts: [...amounts, name] } }].map(read => new Set(selectRows(read, filter, locale, filterName).map(({ row }) => row)));
            const differ = [...new Set([...months].filter(row => !numbers.has(row)).concat([...numbers].filter(row => !months.has(row))).map(row => row[index].trim()))];
            if (differ.length) lines.push(ko ? `${name} 열의 값은 수로도 연월로도 읽힙니다. ${range} 조건은 연월로 견주어 ${months.size}행을 골랐습니다. 수로 견주면 ${numbers.size}행입니다(갈리는 값: ${differ.slice(0, OTHERS).join(', ')}).`
                : `The values of ${name} can be numbers or months. ${range} was compared as months and picked ${months.size} rows; compared as numbers it would be ${numbers.size} (they differ in ${differ.slice(0, OTHERS).join(', ')}).`);
        }
        return lines;
    });
}

/**
 * A year or a month taken by its text ends with it. Where a column of periods goes on after the last of several that were
 * taken so, that is said with the condition that takes them all: "from 2025" given as the text 2025 left out all of 2026
 * without a word of it. A text that is no period, as the Q1 of every year, has no such condition, and nothing is said.
 */
export function laterPeriodLines(dataset, filter, locale, filterName) {
    const conditions = (Array.isArray(filter) ? filter : []).map(condition => ({ condition, index: indexOf(dataset, condition.column, locale) }));
    const alone = conditions.filter(({ condition, index }) => condition.op === 'prefix' && conditions.filter(other => other.index === index).length === 1);
    const select = given => selectRows(dataset, given, locale, filterName);
    let chosen;
    return alone.flatMap(({ condition, index }) => {
        const [period] = periodsOf(dataset, [index]);
        if (!period) return [];
        /** The periods of these rows as they are written, from the first to the last. */
        const written = rows => {
            const starts = new Map();
            for (const { row } of rows) {
                const cell = row[index].trim();
                if (!starts.has(cell)) starts.set(cell, period.start(cell));
            }
            return [...starts].filter(([, start]) => start !== undefined).sort((a, b) => a[1] - b[1]);
        };
        chosen ??= select(conditions.map(item => item.condition));
        const taken = written(chosen);
        if (taken.length < 2) return [];
        const whole = { ...condition, op: 'gte' }, [last, until] = taken.at(-1);
        let open;
        try { open = written(select(conditions.map(item => item.condition === condition ? whole : item.condition))); } catch { return []; }
        // The open range is what was taken and later periods. Another spelling of a period that was taken is no later one.
        const names = new Set(taken.map(([cell]) => cell)), more = open.filter(([cell]) => !names.has(cell));
        if (!more.length || open.length - more.length !== taken.length || more.some(([, start]) => start <= until)) return [];
        const name = dataset.headers[index], end = more.at(-1)[0];
        return [locale === 'ko' ? `${name}은(는) ${short(last)}까지만 골랐습니다. 자료는 ${short(end)}까지 있고, 끝까지 고르는 조건은 ${JSON.stringify(whole)}입니다.`
            : `${name} was selected only up to ${short(last)}. The data goes on to ${short(end)}; the condition ${JSON.stringify(whole)} selects all of it to the end.`];
    });
}

/** That contains "A|B" picked the rows with one of the texts, and how many hold each of them. */
export function eitherLines(dataset, filter, locale, filterName) {
    return (Array.isArray(filter) ? filter : []).flatMap(condition => {
        const index = indexOf(dataset, condition.column, locale), either = eitherText(dataset, index, condition);
        const rows = either ? selectRows(dataset, filter, locale, filterName) : [];
        if (!rows.length) return [];
        const counts = either.map(text => ({ text: operand(text), n: rows.filter(({ row }) => row[index].includes(text)).length }));
        // Where the texts are names of items, AX comes along with A|B, and a caller that meant the names alone must see it.
        const cells = [...new Set(rows.map(({ row }) => row[index].trim()))], others = either.some(text => cells.includes(text)) ? cells.filter(cell => !either.includes(cell)) : [];
        const named = others.slice(0, OTHERS).map(cell => `'${operand(cell)}'`).join(', '), more = others.length - OTHERS;
        const extra = !others.length ? '' : locale === 'ko' ? ` 이름이 똑같지는 않지만 그 글자가 든 값도 들어 있습니다: ${named}${more > 0 ? ` 외 ${more}개` : ''}. 이름이 똑같은 행만 고르려면 값마다 eq 조건을 하나씩 줍니다.`
            : ` Other values that hold one of the texts are in it as well: ${named}${more > 0 ? ` and ${more} more` : ''}. To select only the rows with exactly these names, give one eq condition for each.`;
        return [(locale === 'ko' ? `${condition.column}에 ${counts.map(({ text }) => `'${text}'`).join(', ')} 중 하나라도 든 행을 골랐습니다(${counts.map(({ text, n }) => `'${text}' ${n}행`).join(', ')}, 여럿이 든 행도 한 번만 셈).`
            : `Selected the rows whose ${condition.column} holds at least one of ${counts.map(({ text }) => `'${text}'`).join(', ')} (${counts.map(({ text, n }) => `'${text}' in ${n}`).join(', ')}; a row with several of them counts once).`) + extra];
    });
}

/**
 * Several contains on one column leave the rows that hold all of the texts. A caller that wanted the rows with one of
 * them took the 9 rows of "both" for the 16 of "either", so both numbers are given, and how to select the others.
 */
export function containsLines(dataset, result, filter = [], locale) {
    const ko = locale === 'ko', texts = new Map(), lines = eitherLines(dataset, filter, locale);
    for (const condition of filter) if (condition.op === 'contains') {
        const index = indexOf(dataset, condition.column, locale);
        texts.set(index, [...(texts.get(index) ?? []), condition]);
    }
    for (const [index, conditions] of texts) {
        const values = [...new Set(conditions.map(({ value }) => value))];
        if (values.length < 2 || values.some(value => !value.trim() || value.includes('|'))) continue;
        const rest = selectRows(dataset, filter.filter(condition => !conditions.includes(condition)), locale);
        const any = rest.filter(({ row }) => values.some(value => row[index].includes(value))).length, all = result.filteredRows;
        if (any === all) continue;
        const named = values.map(value => `'${operand(value)}'`).join(', '), column = dataset.headers[index], value = JSON.stringify(values.join('|'));
        lines.push(ko ? `${column}의 contains 조건 ${values.length}개(${named})를 모두 만족하는 행 ${all}개를 골랐습니다. 하나라도 만족하는 행은 ${any}개이며, 그 행을 고르려면 contains 조건 하나에 value를 ${value}로 줍니다.`
            : `Selected the ${all} rows whose ${column} holds all of ${named}. ${any} rows hold at least one of them; to select those, give one contains condition with the value ${value}.`);
    }
    return lines;
}
