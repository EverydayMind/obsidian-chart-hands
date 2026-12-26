import { columnFacts } from './eda.js';
import { isNextPeriod, periodKey } from './period.js';

const PERIOD_HEADER_RE = /(?:연도|년도|연월|년월|월|주차|분기|반기|기간|시점|일자|날짜|year|month|week|quarter|period|date)$/;
/** 9월, 전월 and 전년동월 name one period, and what stands below them are its amounts. */
const ONE_PERIOD_RE = /(?:\d|[전당금동익])(?:월|분기)$/;
const ID_HEADER_RE = /(?:회차|차수|기수|순번|번호|no|id|코드|code)$/;

const normalizeHeader = (name = '') => String(name).toLowerCase().replace(/\s/g, '');

export function periodHeader(name = '') {
    const header = normalizeHeader(name);
    return PERIOD_HEADER_RE.test(header) && !ONE_PERIOD_RE.test(header);
}

export function isIdentifierHeader(name = '') {
    return ID_HEADER_RE.test(normalizeHeader(name));
}

const YEAR_MONTH_RE = /^\d{4}\.\d{1,2}$/;

/**
 * 2007.3 is an amount and March 2007. Three months that follow one another are months, and so are months in two digits
 * (2007.03). For the others the name of the column decides, and that is for the reader of the names to say.
 */
function readsTwoWays(values, keyMap) {
    if (!values.every(value => YEAR_MONTH_RE.test(value))) return null;
    const keys = [...new Set(keyMap.values())].sort();
    if (keys.length >= 3 && (values.every(value => /\.\d\d$/.test(value)) || keys.every((key, i) => !i || isNextPeriod(keys[i - 1], key)))) return null;
    return { first: keys[0], last: keys.at(-1), count: keys.length, keyMap };
}

/** The reading to begin with, when the call has not placed the column: months are the axis that the other columns leave open. */
function startsAsPeriod(dataset, index, at, { axis = [], amounts = [] }) {
    const { headers, rows } = dataset, placed = name => axis.includes(name) || amounts.includes(name);
    const cells = i => rows.map(row => row[i]?.trim() ?? ''), distinct = i => new Set(cells(i).filter(Boolean)).size;
    const names = headers.flatMap((name, i) => {
        const { role, isIdentifier, twoReadings } = at(i);
        return twoReadings ? axis.includes(name) && i !== index ? [i] : [] : ['category', 'period'].includes(role) && !isIdentifier ? [i] : [];
    });
    // Months repeat for every item, or run from the first row to the last.
    const repeats = i => distinct(i) * 2 <= cells(i).filter(Boolean).length;
    const runs = i => {
        const keys = cells(i).filter(Boolean).map(cell => at(i).period.keyMap.get(cell));
        return keys.length > 2 && [1, -1].some(way => keys.every((key, k) => !k || (key > keys[k - 1] ? 1 : key < keys[k - 1] ? -1 : 0) === way));
    };
    if (!names.length) {
        const open = headers.flatMap((name, i) => at(i).twoReadings && !placed(name) ? [i] : []);
        return (open.find(i => repeats(i) || runs(i)) ?? open[0]) === index;
    }
    if (repeats(index)) return true;
    const tellApart = new Set(rows.map(row => JSON.stringify(names.map(i => row[i]?.trim())))).size === rows.length;
    return !tellApart && runs(index);
}

function settle(dataset, index, at, places) {
    const info = at(index);
    if (!info.twoReadings) return info;
    const name = dataset.headers[index], { axis = [], amounts = [] } = places;
    if (axis.includes(name) || !amounts.includes(name) && startsAsPeriod(dataset, index, at, places)) return info;
    return { ...info, role: 'numeric', unit: info.facts.units[0] || '', period: null };
}

/** A column with its role. `axis` and `amounts` name the columns that the call has placed itself. */
export function inspectColumn(dataset, index, { weeks = true, ...places } = {}) {
    const seen = new Map();
    const at = i => { if (!seen.has(i)) seen.set(i, classify(dataset, i, weeks)); return seen.get(i); };
    return settle(dataset, index, at, places);
}

export function inspectColumns(dataset, places = {}) {
    const all = dataset.headers.map((_, i) => classify(dataset, i, true));
    return all.map((_, i) => settle(dataset, i, j => all[j], places));
}

function classify(dataset, index, weeks) {
    const name = dataset.headers[index] ?? '';
    const rows = dataset.rows;
    const rawValues = [];
    const seen = new Map();
    for (const row of rows) {
        const value = row[index]?.trim() ?? '';
        if (!value) continue;
        rawValues.push(value);
        seen.set(value, (seen.get(value) || 0) + 1);
    }
    const distinctValues = [...seen.keys()];
    if (!rawValues.length) {
        return {
            name, role: 'empty', unit: '', distinct: 0, distinctValues,
            missingRows: rows.length, facts: columnFacts(rows, index),
            isIdentifier: false, period: null
        };
    }
    const facts = columnFacts(rows, index);
    const hasPeriodHeader = periodHeader(name);
    const identifier = isIdentifierHeader(name) || facts.leadingZeros;
    if (identifier) {
        return {
            name, role: 'category', unit: '', distinct: distinctValues.length, distinctValues,
            missingRows: facts.missingRows, facts, isIdentifier: true, period: null
        };
    }

    // Check period classification (S1 + S1' + R4).
    const keyMap = new Map();
    const keyToRaws = new Map();
    let allPeriod = true;
    let unitKind = null;
    let hasYear = false;
    let hasNoYear = false;
    for (const value of distinctValues) {
        if (!hasPeriodHeader && /^\d+$/.test(value)) {
            allPeriod = false;
            break;
        }
        const key = periodKey(value, { compact: hasPeriodHeader, weeks });
        if (key.startsWith('S:')) {
            allPeriod = false;
            break;
        }
        const kind = key[0];
        if (unitKind === null) unitKind = kind;
        else if (unitKind !== kind) {
            allPeriod = false;
            break;
        }
        const yearKnown = key[1] !== '?';
        if (yearKnown) hasYear = true;
        else hasNoYear = true;
        keyMap.set(value, key);
        if (!keyToRaws.has(key)) keyToRaws.set(key, []);
        keyToRaws.get(key).push(value);
    }

    const mixedYear = allPeriod && hasYear && hasNoYear;
    const validPeriod = allPeriod && !mixedYear && (hasPeriodHeader || hasYear);
    let mixedNotation = null;
    if (allPeriod) {
        for (const raws of keyToRaws.values()) {
            if (raws.length > 1) {
                mixedNotation = raws.slice(0, 2);
                break;
            }
        }
    }

    if (validPeriod) {
        const twoReadings = hasPeriodHeader ? null : readsTwoWays(distinctValues, keyMap);
        return {
            name, role: 'period', unit: '', distinct: distinctValues.length, distinctValues,
            missingRows: facts.missingRows, facts, isIdentifier: false, ...(twoReadings ? { twoReadings } : {}),
            period: { unit: unitKind, hasYear, mixedYear: false, mixedNotation, keyMap, keyToRaws }
        };
    }

    if (facts.strictNumeric) {
        return {
            name, role: 'numeric', unit: facts.units[0] || '', distinct: distinctValues.length, distinctValues,
            missingRows: facts.missingRows, facts, isIdentifier: false, period: null
        };
    }

    return {
        name, role: 'category', unit: '', distinct: distinctValues.length, distinctValues,
        missingRows: facts.missingRows, facts, isIdentifier: false,
        period: mixedYear ? { unit: unitKind, hasYear: false, mixedYear: true, mixedNotation, keyMap, keyToRaws } : null
    };
}

export function columnRole(dataset, index) {
    return inspectColumn(dataset, index).role;
}
