import { isSummary, parseCell } from './eda.js';
import { inspectColumn, isIdentifierHeader, periodHeader } from './column-roles.js';
import { periodEnds, periodKey, periodMeets } from './period.js';

// The order in which the cells of a column stand. Periods are compared as periods: as text October (2026-10, 10월) stands
// before September (2026-9, 9월), and as a number 2007.10 is 2007.1. Codes are compared as they are written.

const number = text => parseCell(text)?.value ?? null;
const isPeriod = key => !key.startsWith('S:');
const TIME_RE = /[ T](\d{1,2}):(\d{2})(?::(\d{2}(?:\.\d+)?))?(Z|[+-]\d{2}:?\d{2})?$/;
/** What statistics write behind a period that is not final: 2026-10(잠정), 2026.10p, 2026-10*. */
const REMARK_RE = /\s*(?:\([^()]*\)|\*+|(?:잠정|추정|확정|속보|예상|전망)치?)$|(\d)\s?[per]$/i;
const ORDER = { eq: (a, b) => a === b, ne: (a, b) => a !== b, gt: (a, b) => a > b, gte: (a, b) => a >= b, lt: (a, b) => a < b, lte: (a, b) => a <= b };
/** A month, quarter or half without its year, written with the number alone. */
const ALONE = { M: n => `${n}월`, Q: n => `Q${n}`, H: n => `H${n}` };

/** Reads cells as periods, a day with its time as the day. With `remarks` a remark behind the period is no part of it. */
function periodReader(dataset, index, remarks) {
    const compact = periodHeader(dataset.headers[index]), keys = new Map();
    const read = text => {
        const plain = text.trim().replace(TIME_RE, ''), key = periodKey(plain, { compact });
        return isPeriod(key) || !remarks ? key : periodKey(plain.replace(REMARK_RE, '$1'), { compact });
    };
    return text => { if (!keys.has(text)) keys.set(text, read(text)); return keys.get(text); };
}

/** A day with its time, in milliseconds. NaN for other texts. */
function momentOf(text, zoned) {
    const time = text.trim().match(TIME_RE), day = time ? periodKey(text.trim().slice(0, time.index)) : '';
    if (!day.startsWith('D')) return NaN;
    const [, hours, minutes, seconds = 0, zone = 'Z'] = time, [sign, h, m] = zone === 'Z' ? ['+', 0, 0] : [zone[0], zone.slice(1, 3), zone.slice(-2)];
    return periodEnds(day).start + (+hours * 3600 + minutes * 60 + +seconds - (zoned ? (sign === '-' ? -1 : 1) * (h * 3600 + m * 60) : 0)) * 1000;
}

const hasZone = text => Boolean(text.trim().match(TIME_RE)?.[4]);
const heldValues = (dataset, index) => [...new Set(dataset.rows.map(row => row[index].trim()))].filter(text => text && !isSummary(text));

/** How the numbers of a column read: as periods (2007.10 is October), as amounts, or either way. What the call uses as amounts is amounts. */
function readingOfNumbers(dataset, index, held, read) {
    const name = dataset.headers[index];
    if (dataset.places?.amounts.includes(name)) return 'amounts';
    if (periodHeader(name)) {
        // A 0 in a column of months is no month. 3, 12 and 24 below 기간 are how long something takes.
        const numbers = held.filter(text => number(text) !== null);
        return numbers.filter(text => isPeriod(read(text))).length * 2 > numbers.length ? 'periods' : 'amounts';
    }
    const { role, twoReadings } = inspectColumn({ ...dataset, rows: dataset.rows.filter(row => number(row[index]) !== null) }, index, { axis: [name] });
    return role !== 'period' ? 'amounts' : twoReadings ? 'either' : 'periods';
}

/**
 * How a condition compares the cells of a column. `test` is undefined, or answers undefined, where the texts are compared
 * as they are. In a range over numbers or periods, a cell that is neither has no place and is left out, and a value that
 * is neither meets nothing. `dataset.places.amounts` names the columns that the call uses as amounts.
 */
export function conditionOrder(dataset, index, op, value) {
    const ranged = ['gt', 'gte', 'lt', 'lte'].includes(op);
    if (!ranged && !['eq', 'ne'].includes(op) || isIdentifierHeader(dataset.headers[index])) return {};
    const read = periodReader(dataset, index, ranged), limit = number(value), part = /^\s*\d{1,2}\s*$/.test(value), timed = TIME_RE.test(value.trim());
    let asked = read(value), values, reading, ordered, nothing;
    const held = () => (values ??= heldValues(dataset, index)), reads = () => (reading ??= readingOfNumbers(dataset, index, held(), read));
    if (part) {
        // 09 is September where the months stand without their year.
        const kinds = [...new Set(held().map(read).filter(isPeriod).map(key => key.slice(0, 2)))];
        if (kinds.length === 1 && kinds[0][1] === '?') asked = periodKey(ALONE[kinds[0][0]](+value));
    }
    const period = isPeriod(asked), alike = cell => [cell, value].every(text => /^\d+$/.test(text.trim())) && cell.trim().length === value.trim().length;
    const asPeriod = cell => {
        const key = period && !alike(cell) ? read(cell) : 'S:';
        if (!isPeriod(key)) return undefined;
        if (timed) {
            // A day is not the same as a moment of it.
            if (!TIME_RE.test(cell.trim())) return ranged ? periodMeets(op, key, asked) : undefined;
            const zoned = [cell, value].every(hasZone), [at, bound] = [cell, value].map(text => momentOf(text, zoned));
            return Number.isNaN(at + bound) ? undefined : ORDER[op](at, bound);
        }
        if (limit !== null && number(cell) !== null && (reads() === 'amounts' || reads() === 'either' && key[0] !== asked[0])) return undefined;
        return periodMeets(op, key, asked);
    };
    if (!ranged) return period ? { test: asPeriod } : {};
    const known = new Map();
    const place = cell => {
        const amount = limit === null ? null : number(cell);
        // 09 is no month of 202608 and 202609, and as a number it is below them all.
        return asPeriod(cell) ?? (amount === null || part && reads() === 'periods' ? undefined : ORDER[op](amount, limit));
    };
    const met = cell => { if (!known.has(cell)) known.set(cell, place(cell)); return known.get(cell); };
    const inOrder = () => {
        if (ordered === undefined) {
            // One Apr beside Pending and Review is a word. A value with a number in it asks for an order.
            const fit = held().filter(text => met(text) !== undefined).length;
            ordered = fit > 1 || fit > 0 && (/\d/.test(value) || fit === held().length);
        }
        return ordered;
    };
    return {
        test: cell => {
            if (inOrder()) return met(cell) ?? false;
            nothing ??= held().length > 0 && held().every(text => number(text) !== null || isPeriod(read(text)));
            return nothing ? false : undefined;
        },
        leftOut: () => ({ period, cells: inOrder() ? held().filter(text => met(text) === undefined) : [] })
    };
}

/** Where the cells of a column of periods stand in time. Undefined for other columns, and for periods without a common order (9월 and 2026-09). */
export function periodTimes(dataset, index) {
    if (isIdentifierHeader(dataset.headers[index])) return undefined;
    const read = periodReader(dataset, index, true), held = heldValues(dataset, index), periods = held.filter(text => isPeriod(read(text)));
    if (periods.length < 2 && periods.length < held.length || !periods.length) return undefined;
    if (new Set(periods.map(text => read(text)[1] === '?' ? read(text).slice(0, 2) : 'dated')).size > 1) return undefined;
    if (periods.some(text => number(text) !== null) && readingOfNumbers(dataset, index, held, read) === 'amounts') return undefined;
    return cell => {
        const key = read(cell), at = momentOf(cell, hasZone(cell));
        return !isPeriod(key) ? undefined : Number.isNaN(at) ? periodEnds(key) : { start: at, end: at };
    };
}
