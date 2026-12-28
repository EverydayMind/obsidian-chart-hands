import { periodBounds, periodKey, periodRangeEnd, PERIOD_RANGE_SEPARATOR } from './period.js';
import { conditionOrder, periodTimes } from './column-order.js';
import { sortedAsMonths } from './two-readings.js';
import { checkDuplicateLabels, checkSeriesInputs } from './chart-builder.js';
import { inspectColumn, inspectColumns, isIdentifierHeader } from './column-roles.js';
import { defaultReduction, displayGroup, highlightIndices } from './chart-facts.js';
import { commonLabelPrefix } from './label-prefix.js';
import { analyzeStates } from './eda-states.js';
import { checkWritten } from './written-check.js';
import { formatAnalysis, formatConditions } from './source-line.js';
import { between, meanOf, minus, sumOf, tidy } from './exact.js';
import { groupSpread } from './group-spread.js';
import { leaveOutCells, rowConditions, testsEveryColumn } from './every-column.js';
import { columnMoneyUnit, columnStatedUnit } from './unit-check.js';
import { sliceColumns, slicesAcross, slicesChange } from './pie-slices.js';
import { readPlainly } from './plain-readings.js';
import { namesForRows } from './row-names.js';
// Small, bounded CSV analysis engine. Analysis results contain no renderer-specific values.
const MAX_ROWS = 100000;
const MAX_COLUMNS = 100;
const MAX_BYTES = 5 * 1024 * 1024;

export function parseDataset(source) {
    if (typeof source !== 'string' || source.length > MAX_BYTES) throw new Error('CSV must be at most 5 MiB.');
    source = source.replace(/^\uFEFF/, '');
    const rows = []; let row = [], field = '', quoted = false, closed = false;
    for (let i = 0; i < source.length; i++) {
        const c = source[i];
        if (quoted) {
            if (c === '"' && source[i + 1] === '"') { field += '"'; i++; }
            else if (c === '"') { quoted = false; closed = true; }
            else field += c;
        } else if (c === ',' || c === '\n' || c === '\r') {
            row.push(field); field = ''; closed = false;
            if (c !== ',') {
                if (c === '\r' && source[i + 1] === '\n') i++;
                rows.push(row); row = [];
                if (rows.length > MAX_ROWS + 1) throw new Error('CSV exceeds 100000 data rows.');
            }
        } else if (c === '"' && !field && !closed) quoted = true;
        else if (closed || c === '"') throw new Error('Malformed CSV quoting.');
        else field += c;
    }
    if (quoted) throw new Error('Unclosed quoted CSV field.');
    if (field || row.length || closed) { row.push(field); rows.push(row); }
    if (!rows.length) throw new Error('CSV is empty.');
    const headers = rows.shift().map(h => h.trim());
    if (headers.length > MAX_COLUMNS || headers.some(h => !h || h.length > 100 || [...h].some(c => c.charCodeAt(0) < 32)) || new Set(headers).size !== headers.length) throw new Error('CSV requires 1–100 unique, nonempty column names of at most 100 characters.');
    if (rows.some(r => r.length !== headers.length)) throw new Error('CSV rows must have the same number of fields as the header.');
    return { headers, rows };
}
// One fixed collation for tie-breaks and label sorts, so results do not depend on the machine's locale
// (String.prototype.localeCompare without a locale follows the OS: ko-KR and en-US order Hangul and Latin differently).
export const compareText = new Intl.Collator('ko').compare;
export const compareNatural = new Intl.Collator('ko', { numeric: true }).compare;
const missing = value => value.trim() === '';
const TRAILING_BRACKET_RE = /(?:\(([^()]+)\)|\[([^[\]]+)\]|（([^（）]+)）|［([^［］]+)］)$/;
const normUnit = text => String(text).replace(/&#36;/g, '$').replace(/\s+/g, '');
const trailingBracket = text => {
    const match = TRAILING_BRACKET_RE.exec(String(text).trim());
    return match ? (match[1] ?? match[2] ?? match[3] ?? match[4] ?? '').trim() : '';
};
const columnUnitText = name => columnMoneyUnit(name)?.text || columnStatedUnit(name) || '';
const STATE_WORD = /^(?:잠정치?|추정치?|확정치?|예상|전망|계획|실적|누계|합계|평균|provisional|estimated?|forecast|actual|planned?|total|average)$/i;
// The bracket at the end of an axis title, unless it holds a period or a state such as (2025) or (잠정).
export const axisTitleUnit = title => {
    const text = typeof title === 'string' ? trailingBracket(title) : '';
    return text && periodKey(text).startsWith('S:') && !STATE_WORD.test(text) ? text : undefined;
};
const stripColumnUnit = (name, unit) => {
    const trimmed = String(name).trim();
    if (!unit) return trimmed;
    const target = normUnit(unit);
    if (normUnit(trimmed) === target) return trimmed;
    const bracket = trailingBracket(trimmed);
    if (bracket && normUnit(bracket) === target) return trimmed;
    const underscore = trimmed.lastIndexOf('_');
    if (underscore > 0 && normUnit(trimmed.slice(underscore + 1)) === target) {
        const base = trimmed.slice(0, underscore).trim();
        if (base) return base;
    }
    for (let i = trimmed.length - 1; i > 0; i--) {
        if (/\s/.test(trimmed[i]) && normUnit(trimmed.slice(i + 1)) === target) {
            const base = trimmed.slice(0, i).trim();
            if (base) return base;
        }
    }
    return trimmed;
};
const withAxisUnit = (name, unit, locale) => {
    if (!unit) return name;
    const trimmed = String(name).trim();
    const target = normUnit(unit);
    if (normUnit(trimmed) === target) return trimmed;
    const bracket = trailingBracket(trimmed);
    if (bracket && normUnit(bracket) === target) return trimmed;
    if (bracket && columnUnitText(`x(${bracket})`)) {
        const [stated, actual] = [bracket, unit].map(text => columnStatedUnit(`x(${text})`) ?? normUnit(text));
        if (stated === actual) return trimmed;
        // The values are never converted, so the name's own unit cannot be right.
        const base = trimmed.replace(TRAILING_BRACKET_RE, '').trim();
        return base ? withAxisUnit(base, unit, locale) : unit;
    }
    return `${trimmed}${locale !== 'ko' && /[A-Za-z0-9)]$/.test(trimmed) ? ' ' : ''}(${unit})`;
};
const columnAxisTitle = (column, unit, locale) => withAxisUnit(stripColumnUnit(column, unit), unit, locale);
const NUM = '(?:\\d{1,3}(?:,\\d{3})+(?:\\.\\d+)?|\\d+(?:\\.\\d*)?|\\.\\d+)';
const UNIT = /(?:%p|%|백만원|천원|만원|억원|조원|원|달러|개소|건|명|개|회|곳|톤|kg|km|thousand|million|billion|people|units|cases|items|USD|EUR|KRW|JPY|GBP|pcs|bn|mn|pp|K|k|M|B)/.source;
const CUR = /(?:[₩$€¥£]|USD|EUR|KRW|JPY|GBP)/.source;
const PERIOD_UNIT = /개월|월|일|년|주|분기/.source;
const SYM = '[₩$€¥£]';
const SCALE = /(?:thousand|million|billion|bn|mn|K|k|M|B)/.source;
// "$120K" keeps the symbol and the scale as one unit ("$K"); word scales keep their space ("$ million").
const symScale = (sym, scale) => `${sym}${/^[A-Za-z]{2,}$/.test(scale) && !/^(?:bn|mn)$/.test(scale) ? ' ' : ''}${scale}`;
export function parseCell(text) {
    const s = text.trim(), ws = '[ \\t]*';
    let m, sign = '', unit = '', notation;
    if ((m = s.match(/^([+−-]?)(\d{1,3}(?:,\d{3})+(?:\.\d+)?|(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?)$/))) sign = m[1];
    else if ((m = s.match(new RegExp(`^([+\\-−△]?)${ws}(${CUR})${ws}(${NUM})$`)))) { sign = m[1]; unit = m[2]; m = [m[0], sign, m[3]]; }
    else if ((m = s.match(new RegExp(`^([+\\-−△]?)${ws}(${SYM})${ws}(${NUM})${ws}(${SCALE})$`)))) { sign = m[1]; unit = symScale(m[2], m[4]); m = [m[0], sign, m[3]]; }
    else if ((m = s.match(new RegExp(`^\\(${ws}(${SYM})${ws}(${NUM})${ws}(${SCALE})${ws}\\)$`)))) { unit = symScale(m[1], m[3]); m = [m[0], '', m[2]]; notation = '()'; }
    else if ((m = s.match(new RegExp(`^([+\\-−△]?)${ws}(${NUM})${ws}(${UNIT})$`)))) { sign = m[1]; unit = m[3]; }
    else if ((m = s.match(new RegExp(`^(△)${ws}(${NUM})$`)))) sign = m[1];
    else {
        m = s.match(new RegExp(`^(${CUR})?${ws}\\(${ws}(${NUM})${ws}\\)${ws}(${UNIT})?$`));
        if (m && m[1] && m[3]) return null;
        if (m) { unit = m[1] || m[3] || ''; m = [m[0], '', m[2]]; }
        else if ((m = s.match(new RegExp(`^\\(${ws}(${CUR})${ws}(${NUM})${ws}\\)$`)))) { unit = m[1]; m = [m[0], '', m[2]]; }
        else if ((m = s.match(new RegExp(`^\\(${ws}(${NUM})${ws}(${UNIT})${ws}\\)$`)))) { unit = m[2]; m = [m[0], '', m[1]]; }
        else return null;
        notation = '()';
    }
    if (sign === '△') notation = '△';
    const n = Number(m[2].replace(/,/g, '')) * (notation || sign === '-' || sign === '−' ? -1 : 1);
    if (!Number.isFinite(n)) return null;
    return { value: n === 0 ? 0 : n, unit, ...(notation ? { notation } : {}) };
}

export function labelStatesValue(label, value, unit) {
    const numeric = `${NUM}(?:[eE][+-]?\\d+)?`;
    const suffix = `(?:${UNIT}|${PERIOD_UNIT}${unit ? `|${unit.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}` : ''})`;
    const token = new RegExp(`(?<![\\p{L}\\p{N}_,.])(?:[+−-]?(?:${CUR})?[ \\t]*${numeric}(?:[ \\t]*${suffix})?)(?![\\p{L}\\p{N}_%]|[.,]\\d)`, 'gu');
    return [...label.matchAll(token)].some(([text]) => {
        const cell = parseCell(text);
        if (cell) return cell.value === value && (!cell.unit || cell.unit === unit);
        return unit && text.endsWith(unit) && parseCell(text.slice(0, -unit.length))?.value === value;
    });
}
const number = value => parseCell(value)?.value ?? null;
const factsCache = new WeakMap();
export function columnFacts(rows, index) {
    let cache = factsCache.get(rows);
    if (!cache) factsCache.set(rows, cache = new Map());
    if (cache.has(index)) return cache.get(index);
    const cells = rows.map(row => missing(row[index]) ? null : parseCell(row[index]));
    const missingRows = rows.filter(row => missing(row[index])).length;
    const invalidRows = cells.filter((cell, i) => !cell && !missing(rows[i][index])).length;
    const nonzero = new Set(cells.filter(c => c && c.value !== 0).map(c => c.unit));
    const zeroUnits = new Set(cells.filter(c => c && c.value === 0).map(c => c.unit));
    const adopt = nonzero.size === 1 && !nonzero.has('') && [...zeroUnits].every(unit => unit === '' || nonzero.has(unit));
    const units = [...new Set(cells.filter(Boolean).map(c => adopt && c.value === 0 ? [...nonzero][0] : c.unit))];
    const notation = [...new Set(cells.filter(c => c?.notation).map(c => c.notation))];
    const leadingZeros = rows.some((row, i) => cells[i] && /^[^\d.]*0\d/.test(row[index]));
    const facts = { parsed: cells.map(c => c?.value ?? null), invalidRows, missingRows, units, notation, strictNumeric: rows.length > missingRows && !invalidRows && units.length <= 1, leadingZeros };
    cache.set(index, facts); return facts;
}
function checkedFacts(rows, index, name, locale) {
    const facts = columnFacts(rows, index);
    if (facts.units.length > 1) {
        const units = facts.units.map(u => u || (locale === 'ko' ? '단위 없음' : 'no unit')).join(', ');
        throw new Error(locale === 'ko' ? `열 ${name}의 선택된 행에 단위가 섞여 있습니다(${units}). filter로 한 단위의 행만 고르거나 자료를 고치세요.` : `Column ${name} has mixed units in the selected rows (${units}). Use filter to select one unit or correct the data.`);
    }
    return facts;
}
const quantile = (sorted, p) => {
    const x = (sorted.length - 1) * p, lo = Math.floor(x), hi = Math.ceil(x);
    return lo === hi ? sorted[lo] : between(sorted[lo], sorted[hi], x - lo);
};
function summary(values) {
    if (!values.length) return { count: 0 };
    const sorted = [...values].sort((a, b) => a - b);
    // Incremental sample variance; avoid overflow or non-finite JSON.
    let mean = 0, m2 = 0;
    values.forEach((v, i) => { const delta = v - mean; mean += delta / (i + 1); m2 += delta * (v - mean); });
    const finite = n => Number.isFinite(n) ? n : null;
    return { count: values.length, min: sorted[0], q1: finite(quantile(sorted, .25)), median: finite(quantile(sorted, .5)), q3: finite(quantile(sorted, .75)), max: sorted.at(-1), mean: finite(meanOf(values)), stddevSample: values.length > 1 ? finite(Math.sqrt(m2 / (values.length - 1))) : null };
}
export function indexOf(dataset, name, locale = 'en') {
    const index = dataset.headers.indexOf(name);
    if (index < 0 && name === '*') throw new Error(locale === 'ko'
        ? '"*" 조건은 summary 분석(eda_analyze, build_chart의 source.analysis)에서만 씁니다. 여기서는 그 조건을 빼고 부르고, 차트를 만들 때 source.analysis.filter에 넣으세요.'
        : 'A condition on "*" is for a summary analysis only (eda_analyze, or source.analysis of build_chart). Leave it out here, and put it in source.analysis.filter when you build the chart.');
    if (index < 0) throw new Error(locale === 'ko' ? `모르는 열: ${name}. 사용 가능한 열: ${dataset.headers.slice(0, 30).join(', ')}. 이 열 이름 중 하나로 다시 호출하세요.` : `Unknown column: ${name}. Available columns: ${dataset.headers.slice(0, 30).join(', ')}. Use one of these column names.`);
    return index;
}
const summaryNames = new Set(['합계', '총계', '소계', '계', '합', '총합', 'total', 'subtotal', 'grand total', 'sum']);
const summaryLabel = value => String(value).trim().replace(/^(\*\*|__)(.*?)\1$/, '$2').trim();
export const isSummary = value => typeof value === 'string' && summaryNames.has(summaryLabel(value).toLowerCase());
function summaryNotes(dataset, locale, included) {
    const filters = new Set();
    for (const row of included) {
        for (let i = 0; i < row.length; i++) {
            if (!isSummary(row[i])) continue;
            const filter = { column: dataset.headers[i], op: 'ne', value: dataset.originalCells?.get(row)?.[i] ?? row[i] };
            filters.add(JSON.stringify(filter));
            if (filters.size === 3) break;
        }
        if (filters.size === 3) break;
    }
    return [...filters].map(filter => locale === 'ko'
        ? `집계에 합계 행 후보가 포함되었습니다. 빼려면 filter에 ${filter}를 더하세요.`
        : `A possible summary row was included. To exclude it, add ${filter} to filter.`);
}
/** The first and last period of a period column, as written. Without them models narrowed "since 2025" to the year 2025. */
function periodSpan(dataset, index) {
    const { role, period, twoReadings } = inspectColumn(dataset, index);
    if (role !== 'period' || twoReadings || !period.hasYear || period.keyMap.size < 2) return null;
    const sorted = [...period.keyMap].sort((a, b) => compareText(a[1], b[1]));
    return { first: sorted[0][0], last: sorted.at(-1)[0] };
}
export function profile(dataset, from = 0, limit = 10) {
    // Numeric cells cannot match the summary labels.
    const candidates = dataset.rows.flatMap((row, i) => {
        const target = row.findIndex(isSummary);
        if (target < 0) return [];
        const label = summaryLabel(row[target]);
        return [{ rowNumber: i + 1, column: dataset.headers[target], label, ...(dataset.lines ? { line: dataset.lines[i] } : {}) }];
    });
    return { rowCount: dataset.rows.length, columnCount: dataset.headers.length, ...(candidates.length ? { summaryRowCandidates: candidates.slice(0, 10), summaryRowCount: candidates.length } : {}), columns: dataset.headers.slice(from, from + limit).map((name, offset) => {
        const i = from + offset;
        const values = dataset.rows.map(row => row[i]).filter(v => !missing(v));
        const facts = columnFacts(dataset.rows, i), nums = facts.parsed.filter(n => n !== null);
        const numeric = facts.strictNumeric;
        const counts = new Map();
        for (const v of values) counts.set(v, (counts.get(v) || 0) + 1);
        const top = [...counts].sort((a, b) => b[1] - a[1] || compareText(a[0], b[0])).slice(0, 5).map(([value, count]) => ({ value: [...value.slice(0, 80)].map(c => c.charCodeAt(0) < 32 ? ' ' : c).join(''), count }));
        const span = periodSpan(dataset, i);
        return { name, type: numeric ? 'number' : values.length ? 'text' : 'empty', missing: dataset.rows.length - values.length, missingRate: dataset.rows.length ? (dataset.rows.length - values.length) / dataset.rows.length : 0, distinct: counts.size, ...(span ? { period: span } : {}), ...(numeric ? { statistics: summary(nums) } : { top }), ...(facts.units.length === 1 && facts.units[0] ? { unit: facts.units[0] } : {}), ...(facts.notation.length ? { notation: facts.notation } : {}), ...(facts.units.length > 1 ? { mixedUnits: facts.units } : {}), ...(facts.leadingZeros ? { leadingZeros: true } : {}) };
    }) };
}
export const AGGREGATE_FUNCTIONS = ['sum', 'mean', 'count', 'min', 'max', 'median'];
export const AGGREGATE_SORTS = ['desc', 'asc', 'label', 'original'];
const AGGREGATE_DEFAULT_LIMIT = 60;
const AGGREGATE_MAX_LIMIT = 100;
const label = value => [...value.trim().slice(0, 100)].map(c => c.charCodeAt(0) < 32 ? ' ' : c).join('');
const edaError = (locale, ko, en) => new Error(locale === 'ko' ? ko : en);
/**
 * Group rows by one column and reduce a numeric column per group. Rows with a blank group or a non-numeric value are
 * counted, not guessed. With sort label or original, each group also gets its change from the previous group.
 */
function aggregate(dataset, spec, locale, forChart, meanForPercent) {
    const cols = spec.columns;
    let fn = spec.function ?? (cols.length === 2 ? 'sum' : 'count');
    if (!AGGREGATE_FUNCTIONS.includes(fn)) throw edaError(locale,
        `analysis.function은 ${AGGREGATE_FUNCTIONS.join(', ')} 중 하나여야 합니다.`,
        `analysis.function must be one of ${AGGREGATE_FUNCTIONS.join(', ')}.`);
    if (fn !== 'count' && cols.length !== 2) {
        // A chart only: eda_analyze has computed this as summary.
        throw edaError(locale,
            '차트의 aggregate는 [그룹 열, 값 열]이 필요합니다. 열 하나의 합계 값만 필요하면 eda_analyze의 summary를 쓰세요.',
            'Chart aggregate needs [group column, value column]. For a single column total, use eda_analyze summary.');
    }
    const sort = spec.sort ?? 'desc';
    if (!AGGREGATE_SORTS.includes(sort)) throw edaError(locale,
        `analysis.sort는 ${AGGREGATE_SORTS.join(', ')} 중 하나여야 합니다.`,
        `analysis.sort must be one of ${AGGREGATE_SORTS.join(', ')}.`);
    const limit = spec.limit ?? AGGREGATE_DEFAULT_LIMIT;
    if (!Number.isInteger(limit) || limit < 1 || limit > AGGREGATE_MAX_LIMIT) throw edaError(locale,
        `analysis.limit은 1~${AGGREGATE_MAX_LIMIT}의 정수여야 합니다.`,
        `analysis.limit must be an integer from 1 to ${AGGREGATE_MAX_LIMIT}.`);
    const gi = indexOf(dataset, cols[0], locale), vi = cols.length === 2 ? indexOf(dataset, cols[1], locale) : -1;
    const facts = fn === 'count' ? null : checkedFacts(dataset.rows.filter(row => !missing(row[gi])), vi, cols[1], locale);
    const meanNote = percentMeanNote(spec, facts?.units[0], locale, meanForPercent);
    if (meanNote) fn = 'mean';
    const groups = new Map();
    const included = [];
    let excluded = 0, missingGroup = 0;
    for (const row of dataset.rows) {
        if (missing(row[gi])) { missingGroup++; continue; }
        const value = vi < 0 ? null : number(row[vi]);
        if (vi >= 0 && value === null && fn !== 'count') { excluded++; continue; }
        included.push(row);
        const key = row[gi].trim();
        let group = groups.get(key);
        if (!group) groups.set(key, group = { values: [], rows: 0 });
        group.rows++;
        if (value !== null) group.values.push(value);
    }
    const reduce = group => reduceValues(fn, group.values, group.rows);
    let list = [...groups].map(([key, group]) => ({ group: label(key), rows: group.rows, value: reduce(group) }));
    const additive = fn === 'sum' || fn === 'count';
    // From the values and not from the sums of the groups, which hold no more than fifteen or sixteen digits.
    const allValues = [...groups.values()].flatMap(group => group.values), all = { values: allValues, rows: included.length };
    const total = additive ? reduce(all) : null, overall = !additive && allValues.length ? reduce(all) : null;
    if (sort === 'desc') list.sort((a, b) => b.value - a.value || compareText(a.group, b.group));
    else if (sort === 'asc') list.sort((a, b) => a.value - b.value || compareText(a.group, b.group));
    else if (sort === 'label') list.sort((a, b) => compareNatural(a.group, b.group));
    const finite = n => Number.isFinite(n) ? n : null;
    list = list.map((g, i) => {
        const result = { ...g, value: finite(g.value) };
        if (additive) result.share = total ? finite(g.value / total) : null;
        if (sort === 'label' || sort === 'original') {
            const prev = list[i - 1];
            const step = prev ? minus(g.value, prev.value) : NaN;
            result.change = finite(step);
            result.changeRate = prev && prev.value !== 0 ? finite(step / Math.abs(prev.value)) : null;
        }
        return result;
    });
    const shown = list.slice(0, limit), notes = summaryNotes(dataset, locale, included);
    if (meanNote) notes.push(meanNote);
    return { type: 'aggregate', columns: cols, function: fn, sort, totalRows: dataset.rows.length, validRows: dataset.rows.length - excluded - missingGroup,
        excludedRows: excluded, missingGroupRows: missingGroup, groupCount: list.length, truncated: list.length > shown.length,
        ...(list.length > shown.length ? { returnedGroups: shown.length, limit, maxLimit: AGGREGATE_MAX_LIMIT,
            note: list.length <= AGGREGATE_MAX_LIMIT
                ? `Returned the first ${shown.length} of ${list.length} groups. To see all groups, set analysis.limit to ${list.length} (maximum ${AGGREGATE_MAX_LIMIT}).`
                : `Returned the first ${shown.length} of ${list.length} groups. The maximum analysis.limit is ${AGGREGATE_MAX_LIMIT}; use a smaller CSV to see the remaining groups.` } : {}),
        ...(additive ? { total: finite(total) } : { overall: finite(overall) }), ...(facts?.units[0] ? { unit: facts.units[0] } : {}), groups: shown, chart: { labels: shown.map(g => g.group), values: shown.map(g => g.value) }, ...(notes.length ? { notes } : {}) };
}

function reduceValues(fn, values, rows = values.length) {
    if (fn === 'count') return rows;
    if (fn === 'sum') return sumOf(values);
    if (fn === 'mean') return meanOf(values);
    if (fn === 'min') return values.reduce((a, b) => Math.min(a, b), Infinity);
    if (fn === 'max') return values.reduce((a, b) => Math.max(a, b), -Infinity);
    return quantile([...values].sort((a, b) => a - b), .5);
}

const finite = value => Number.isFinite(value) ? value : null;

function chartReduction(spec, unit, path, locale) {
    const fn = spec.function === undefined ? defaultReduction(unit) : spec.function;
    if (!AGGREGATE_FUNCTIONS.includes(fn)) {
        const functions = AGGREGATE_FUNCTIONS.join(', ');
        const example = JSON.stringify({ columns: spec.columns, function: 'mean' });
        throw edaError(locale, `${path}.function: ${functions} 중 하나를 고르세요. 예: ${example}`, `${path}.function: choose ${functions}. Example: ${example}`);
    }
    return fn;
}

export function pivotSizeError(filterPath = 'analysis.filter', locale = 'en') {
    return locale === 'ko'
        ? `피벗이 차트 또는 결과 크기 한도를 넘습니다. ${filterPath}로 행을 줄이세요.`
        : `Pivot exceeds the chart or result size limit. Use ${filterPath} to select fewer rows.`;
}

function pivotSeriesLimitError(columns, seriesCount, seriesLimit, xCount, path, locale) {
    const [first, second, ...rest] = columns;
    const swapped = JSON.stringify([second, first, ...rest]);
    return locale === 'ko'
        ? `피벗 계열(두 번째 열 ${second})이 ${seriesCount}개라 ${seriesLimit}개 한도를 넘습니다. 첫 두 열을 바꾸면 계열이 ${xCount}개입니다: ${path}.columns ${swapped}. 아니면 ${path}.filter로 행을 줄이세요.`
        : `The pivot has ${seriesCount} series (second column ${second}), over the limit of ${seriesLimit}. Swapping the first two columns gives ${xCount} series: ${path}.columns ${swapped}. Or use ${path}.filter to select fewer rows.`;
}

// Ranks columns by value, largest first. Values equal but for the trace of a division share a competition rank
// (1, 2, 2, 4) and keep the columns order; a column without a value has no rank and goes last.
// ranks follow the columns order; ranking lists "column display" in rank order.
const rankKey = tidy;
export function rankOrder(ranks) {
    return ranks.map((_, i) => i).sort((a, b) => (ranks[a] ?? Infinity) - (ranks[b] ?? Infinity) || a - b);
}
function rankColumns(columns, values, strings) {
    const ranks = values.map(value => value === null ? null : 1 + values.filter(other => other !== null && rankKey(other) > rankKey(value)).length);
    const order = rankOrder(ranks);
    return {
        ranks,
        ranking: order.map(i => strings[i] === null ? columns[i] : `${columns[i]} ${strings[i]}`),
        top: order.filter(i => ranks[i] === 1).map(i => columns[i])
    };
}

const textOnly = ({ invalidRows, missingRows }, rowCount) => invalidRows > 0 && invalidRows + missingRows === rowCount;

function rejectTextSummary(spec, facts, rowCount, locale, path) {
    const textColumns = spec.columns.flatMap((name, i) => {
        return textOnly(facts[i], rowCount) ? [{ name, responses: facts[i].invalidRows }] : [];
    });
    if (!textColumns.length) return;
    const grouped = spec.by !== undefined;
    const example = JSON.stringify({
        type: grouped ? 'pivot' : 'aggregate',
        columns: grouped ? [textColumns[0].name, spec.by] : [textColumns[0].name],
        function: 'count',
        ...(spec.filter !== undefined ? { filter: spec.filter } : {})
    });
    const ko = textColumns.map(({ name, responses }) => `${name} 열은 숫자가 아닌 응답(범주) 열이라 summary로 셀 수 없습니다(숫자 값 0개, 응답 ${responses}개).`).join(' ');
    const en = textColumns.map(({ name, responses }) => `${name} (0 numeric values, ${responses} responses)`).join(', ');
    const mixed = facts.some(f => f.parsed.some(value => value !== null));
    const helpKo = grouped
        ? `응답을 ${spec.by} 열의 집단별로 세려면 pivot에 [응답 열, 집단 열]과 function count를 주세요. 집단별 건수와 집단 안 비율이 함께 나옵니다.`
        : '응답별 건수와 비율을 구하려면 aggregate에 [응답 열]과 function count를 주세요.';
    const helpEn = grouped
        ? `To count responses by ${spec.by}, give pivot [response column, group column] and function count. It returns counts and shares within each group.`
        : 'For counts and shares by response, give aggregate [response column] and function count.';
    // The example is taken as it stands, also for a chart with a bar for each group, where the order is the other way round.
    const stack = grouped ? `"analysis":${JSON.stringify({ ...JSON.parse(example), columns: [spec.by, textColumns[0].name] })}, series:[{"column":"share"}], stacked:true` : '';
    throw edaError(locale,
        `${path}.columns: ${ko}${mixed ? ' summary의 columns에서 이 응답 열을 빼세요.' : ''} ${helpKo} 예: ${example}${stack ? `. build_chart로 집단마다 응답 비율을 쌓은 막대를 그릴 때는 순서가 반대입니다: ${stack}` : ''}`,
        `${path}.columns: Summary cannot count these categorical response columns: ${en}.${mixed ? ' Leave these response columns out of summary columns.' : ''} ${helpEn} Example: ${example}${stack ? `. For build_chart with a bar for each group, its response shares stacked, the order is the other way round: ${stack}` : ''}`);
}

function groupedSummary(dataset, spec, locale, path, chartType) {
    const byIndex = indexOf(dataset, spec.by, locale);
    const rows = dataset.rows.filter(row => !missing(row[byIndex]));
    const facts = spec.columns.map(name => checkedFacts(rows, indexOf(dataset, name, locale), name, locale));
    rejectTextSummary(spec, facts, rows.length, locale, path);
    const valued = facts.map(f => f.parsed.some(v => v !== null));
    const units = facts.map(f => f.units[0] ?? '');
    if (new Set(units.filter((_, i) => valued[i])).size > 1) {
        const list = spec.columns.flatMap((name, i) => valued[i] ? [`${name}(${units[i] || (locale === 'ko' ? '단위 없음' : 'no unit')})`] : []).join(', ');
        throw edaError(locale,
            `${path}.columns: summary 열의 단위가 다릅니다(${list}). 같은 단위의 열을 고르세요.`,
            `${path}.columns: summary columns have different units (${list}). Select columns with the same unit.`);
    }
    const unit = units.find((u, i) => valued[i] && u) ?? '';
    const fn = chartReduction(spec, unit, path, locale);
    const names = [...new Set(rows.map(row => row[byIndex].trim()))];
    if (!names.length) throw edaError(locale,
        `${path}.by: by 열 ${spec.by}에 값이 있는 행이 없습니다. ${path}.filter와 by 열을 확인하세요.`,
        `${path}.by: no selected row has a value in the by column ${spec.by}. Check ${path}.filter and the by column.`);
    if (names.length > 12) throw edaError(locale,
        `${path}.by: by 열 ${spec.by}의 그룹이 ${names.length}개입니다. 그룹은 12개까지이므로 ${path}.filter로 그룹을 줄이세요.`,
        `${path}.by: the by column ${spec.by} has ${names.length} groups; at most 12 are allowed. Use ${path}.filter to select fewer groups.`);
    const { role, period } = inspectColumn({ ...dataset, rows }, byIndex, { axis: [dataset.headers[byIndex]] });
    const keys = role === 'period' ? period.keyMap : null;
    names.sort((a, b) => (keys ? compareText(keys.get(a), keys.get(b)) : 0) || compareNatural(a, b));
    const make = indices => {
        const cells = facts.map(f => indices.map(i => f.parsed[i]).filter(v => v !== null));
        return { rows: indices.length, values: cells.map(v => v.length ? finite(reduceValues(fn, v)) : null), counts: cells.map(v => v.length) };
    };
    const members = new Map(names.map(name => [name, []]));
    rows.forEach((row, i) => members.get(row[byIndex].trim()).push(i));
    const groups = names.map(name => ({ group: name, ...make(members.get(name)) }));
    const overall = make(rows.map((_, i) => i));
    const all = [...groups, overall];
    const displayUnit = fn === 'count' ? '' : unit;
    // One decimal count for the whole result: the most any group (or overall) needs to tell its own values apart.
    const averaged = ['mean', 'median'].includes(fn), display = values => ({ rawValues: averaged ? [] : values, averaged, unit: displayUnit });
    const decimals = Math.max(...all.map(g => displayGroup(g.values, display(g.values)).decimals));
    const strings = all.map(g => displayGroup(g.values, { ...display(g.values), minDecimals: decimals, maxDecimals: decimals }).strings);
    all.forEach((g, i) => Object.assign(g, rankColumns(spec.columns, g.values, strings[i])));
    const spread = groupSpread(spec.columns, groups, decimals, displayUnit, fn === 'count' ? 0 : null);
    // Chart names are shortened by label(); build_chart checks them for duplicates (resolveMatrixSource).
    const labelPrefix = commonLabelPrefix(spec.columns);
    const chart = spec.columns.length === 1 && chartType !== 'heatmap'
        ? { labels: groups.map(g => label(g.group)), series: [{ name: label(spec.columns[0]), values: groups.map(g => g.values[0]) }] }
        : { labels: spec.columns.map(name => label(name.slice(labelPrefix.length))), series: groups.map(g => ({ name: label(g.group), values: g.values })) };
    const sameTop = groups.every(g => g.top.join('\u0000') === groups[0].top.join('\u0000'));
    return { type: 'summary', columns: spec.columns, by: spec.by, function: fn, ...(displayUnit ? { unit: displayUnit } : {}), missingGroupRows: dataset.rows.length - rows.length, groups, overall, sameTop, ...(spread ? { spread } : {}), chart, ...(labelPrefix ? { labelPrefix } : {}) };
}

export const pivotSharePercent = share => (share * 100).toFixed(1);

function pivot(dataset, spec, locale, chartType = 'heatmap', path = 'analysis') {
    const [xi, si, vi] = spec.columns.map(column => indexOf(dataset, column, locale));
    if (vi === undefined && spec.function !== 'count') throw edaError(locale,
        `${path}.columns에 [x, series, value]를 주거나 ${path}.function을 count로 지정하세요. 예: ${JSON.stringify(spec.columns)}`,
        `${path}.columns: provide [x, series, value], or use ${path}.function: count with ${JSON.stringify(spec.columns)}.`);
    const matched = dataset.rows.filter(row => !missing(row[xi]) && !missing(row[si]));
    const facts = spec.function === 'count' ? null : checkedFacts(matched, vi, spec.columns[2], locale);
    const unit = facts?.units[0] ?? '';
    const fn = chartReduction(spec, unit, path, locale);
    const xNames = new Set(), cells = new Map();
    matched.forEach((row, i) => {
        const x = row[xi].trim(), series = row[si].trim();
        xNames.add(x);
        if (!cells.has(series)) cells.set(series, new Map());
        const seriesCells = cells.get(series);
        if (!seriesCells.has(x)) seriesCells.set(x, { rows: 0, values: [] });
        const cell = seriesCells.get(x);
        cell.rows++;
        const value = facts?.parsed[i];
        if (value != null) cell.values.push(value);
    });
    const seriesLimit = chartType === 'heatmap' ? 30 : MOST_SERIES;
    const cellLimit = chartType === 'heatmap' ? 1500 : 7500;
    const cellCount = xNames.size * cells.size;
    if (cells.size > seriesLimit || cellCount > cellLimit) {
        const swapFits = xNames.size <= seriesLimit && cellCount <= cellLimit;
        throw new Error(swapFits
            ? pivotSeriesLimitError(spec.columns, cells.size, seriesLimit, xNames.size, path, locale)
            : pivotSizeError(`${path}.filter`, locale));
    }
    const sorted = (names, index) => {
        const { role, period } = inspectColumn({ ...dataset, rows: matched }, index, { axis: [dataset.headers[index]] });
        const keys = role === 'period' ? period.keyMap : null;
        return [...names].sort((a, b) => (keys ? compareText(keys.get(a), keys.get(b)) : 0) || compareText(a, b));
    };
    const xs = sorted(xNames, xi);
    const labels = xs.map(label);
    const series = sorted(cells.keys(), si).map(name => ({ name: label(name), values: xs.map(x => {
        const cell = cells.get(name).get(x);
        return fn === 'count' ? (cell?.rows ?? 0) : cell?.values.length ? finite(reduceValues(fn, cell.values, cell.rows)) : null;
    }) }));
    checkDuplicateLabels(labels, locale);
    checkDuplicateLabels(series.map(entry => entry.name), locale);
    let excluded = {};
    if (fn === 'count') {
        for (const entry of series) {
            const total = sumOf(entry.values);
            const shares = entry.values.map(value => value / total);
            const { ranks, ranking } = rankColumns(labels, entry.values, entry.values.map((value, i) => `${value} (${pivotSharePercent(shares[i])}%)`));
            Object.assign(entry, { total, shares, ranks, ranking });
        }
        excluded = {
            missingAnswerRows: dataset.rows.filter(row => missing(row[xi])).length,
            missingGroupRows: dataset.rows.filter(row => missing(row[si])).length,
            missingBothRows: dataset.rows.filter(row => missing(row[xi]) && missing(row[si])).length
        };
    }
    const notes = summaryNotes(dataset, locale, matched.filter((_, i) => fn === 'count' || facts.parsed[i] !== null));
    return { type: 'pivot', columns: spec.columns, function: fn, ...(unit ? { unit } : {}), excludedRows: dataset.rows.length - matched.length + (facts ? facts.invalidRows + facts.missingRows : 0), ...excluded, chart: { labels, series }, ...(notes.length ? { notes } : {}) };
}

function percentMeanNote(spec, unit, locale, enabled) {
    if (!enabled || spec.function !== undefined || !['%', '%p', 'pp'].includes(unit)) return undefined;
    return locale === 'ko'
        ? `단위가 ${unit}라서 합계 대신 단순 평균을 썼습니다. 합산할 수 있는 비중이면 function에 "sum"을 주세요. 전체 비율은 분자와 분모로 다시 계산해야 합니다.`
        : `Used a simple mean because the unit is ${unit}. For shares that can be added, set function to "sum". An overall ratio needs its numerator and denominator.`;
}

// Two names mean [group, value], unless the first column holds amounts: group names come back in the other period, amounts do not.
function holdsAmounts(rows, sides, index, name, periodCount) {
    if (isIdentifierHeader(name)) return false;
    const facts = columnFacts(rows, index);
    if (facts.leadingZeros || !facts.strictNumeric) return false;
    if (rows.length === periodCount) return new Set(facts.parsed.filter(value => value !== null)).size > 1;
    const names = { a: new Set(), b: new Set() };
    rows.forEach((row, i) => { if (!missing(row[index])) names[sides[i]].add(row[index].trim()); });
    const shared = [...names.a].filter(name => names.b.has(name)).length;
    return shared * 2 < Math.min(names.a.size, names.b.size);
}
const compareShareFields = ['base_share', 'target_share', 'share_change'];
const mixedTotalShareNote = [
    '합계 열(또는 행)이 섞여 있어 비중은 내지 않았습니다. 비중이 필요하면 합계를 빼고 부르세요.',
    'A total column or row is mixed with other groups. Remove the total to calculate shares.'
];

const PERIOD_KINDS = { Y: ['연간', 'yearly'], H: ['반기', 'half-yearly'], Q: ['분기', 'quarterly'], M: ['월간', 'monthly'], W: ['주간', 'weekly'], D: ['일간', 'daily'] };

function comparePeriods(rows, index, period, locale) {
    const keys = new Map(), periods = new Map();
    const rowKeys = rows.map(row => {
        const raw = row[index];
        if (!keys.has(raw)) keys.set(raw, periodKey(raw, { compact: true }));
        const key = keys.get(raw);
        if (!periods.has(key)) periods.set(key, { key, raw, bounds: periodBounds(key) });
        return key;
    });
    const ordered = entries => entries.sort((a, b) => a.bounds.start - b.bounds.start || a.bounds.end - b.bounds.end);
    const describe = entries => ({ count: entries.length, first: entries[0].raw, last: entries.at(-1).raw });
    const span = ({ first, last }) => first === last ? first : `${first}~${last}`;
    const select = (text, side) => {
        const key = periodKey(text, { compact: true });
        if (periods.has(key)) return { key, entries: [periods.get(key)] };
        const ends = text.trim().split(PERIOD_RANGE_SEPARATOR);
        const range = ends.length === 2;
        const firstKey = range ? periodKey(ends[0], { compact: true }) : key;
        const lastKey = range ? periodRangeEnd(ends[1], firstKey) : key;
        const first = periodBounds(firstKey), last = periodBounds(lastKey);
        const weeks = firstKey.startsWith('W') && lastKey.startsWith('W');
        if (!first || !last || (!weeks && [firstKey, lastKey].some(k => k.startsWith('W'))) || (weeks && !range)) return { entries: [] };
        if (range && first.start > last.end) throw edaError(locale,
            `${side}의 기간 범위가 거꾸로입니다(${text}). 앞 기간을 뒤 기간보다 먼저 주세요.`,
            `The ${side} range is reversed (${text}). Put the earlier period first.`);
        const entries = ordered([...periods.values()].filter(({ key, bounds }) => bounds && key.startsWith('W') === weeks && bounds.start >= first.start && bounds.end <= last.end));
        const twice = entries.findIndex(({ bounds }, i) => i && bounds.start <= entries[i - 1].bounds.end);
        if (twice > 0) {
            const both = `${entries[twice - 1].raw}, ${entries[twice].raw}`;
            throw edaError(locale,
                `${side}에 서로 겹치는 기간(${both})이 함께 있어 두 번 더하게 됩니다. filter로 한 종류의 기간만 남기세요.`,
                `${side} covers overlapping periods (${both}), which would be counted twice. Keep one kind of period with filter.`);
        }
        return { entries };
    };
    const base = select(period.base, 'base'), target = select(period.target, 'target');
    if (!base.entries.length || !target.entries.length) {
        const available = [...new Set(rows.map(row => row[index].trim()))].slice(0, 20).join(', ');
        throw edaError(locale,
            `base 또는 target에 해당하는 행이 없습니다. 열의 고유값 앞 20개: ${available}. 이 값으로 period를 다시 지정하세요. 기간 범위 "2025-01~2025-10"이나 더 큰 기간 "2025"도 됩니다.`,
            `No rows match base or target. First 20 distinct values: ${available}. Set period to values from this list. Ranges such as "2025-01~2025-10" and larger periods such as "2025" also work.`);
    }
    const baseKeys = new Set(base.entries.map(({ key }) => key));
    const targetKeys = new Set(target.entries.map(({ key }) => key));
    const overlap = target.entries.filter(({ key }) => baseKeys.has(key));
    if (overlap.length) {
        const shared = span(describe(overlap));
        throw edaError(locale, `base와 target의 기간이 겹칩니다(${shared}). 겹치지 않게 주세요.`, `base and target overlap (${shared}). Choose non-overlapping periods.`);
    }
    const metadata = {
        ...(base.key && !base.key.startsWith('S:') ? { baseKey: base.key } : {}),
        ...(target.key && !target.key.startsWith('S:') ? { targetKey: target.key } : {}),
        ...(base.key && target.key ? {} : { basePeriods: describe(base.entries), targetPeriods: describe(target.entries) })
    };
    let note, suggested = false;
    if (base.entries.length !== target.entries.length) {
        const baseInfo = describe(base.entries), targetInfo = describe(target.entries);
        const kinds = new Set([...base.entries, ...target.entries].map(({ key }) => key[0]));
        const months = kinds.size === 1 && kinds.has('M'), quarters = kinds.size === 1 && kinds.has('Q');
        const count = n => locale === 'ko' ? `${n}${months ? '개월' : quarters ? '개 분기' : '개 기간'}`
            : `${n} ${months ? 'month' : quarters ? 'quarter' : 'period'}${n === 1 ? '' : 's'}`;
        note = locale === 'ko' ? `base는 ${count(baseInfo.count)}(${span(baseInfo)}), target은 ${count(targetInfo.count)}(${span(targetInfo)})입니다.`
            : `base covers ${count(baseInfo.count)} (${span(baseInfo)}), and target covers ${count(targetInfo.count)} (${span(targetInfo)}).`;
        const longerSide = baseInfo.count > targetInfo.count ? 'base' : 'target';
        const [longer, shorter] = longerSide === 'base' ? [base, target] : [target, base];
        const oneYear = ({ entries }) => new Set(entries.map(({ key }) => key.slice(1, 5))).size === 1 && entries[0].bounds;
        if ((months || quarters) && oneYear(base) && oneYear(target)) {
            const year = longer.entries[0].key.slice(1, 5);
            const matching = shorter.entries.map(({ key }) => `${key[0]}${year}${key.slice(5)}`);
            const contiguous = +matching.at(-1).slice(6) - +matching[0].slice(6) + 1 === matching.length;
            if (contiguous && matching.every(key => periods.has(key))) {
                const format = key => months ? key.slice(1) : `${year}Q${key.slice(6)}`;
                const suggestion = `${format(matching[0])}~${format(matching.at(-1))}`;
                note += locale === 'ko' ? ` 같은 ${months ? '달' : '분기'}끼리 견주려면 ${longerSide}를 "${suggestion}"으로 주세요.`
                    : ` To compare the same ${months ? 'months' : 'quarters'}, set ${longerSide} to "${suggestion}".`;
                suggested = true;
            }
        }
    }
    else {
        const kind = ({ entries }) => entries.every(({ key }) => key[0] === entries[0].key[0]) ? PERIOD_KINDS[entries[0].key[0]] : undefined;
        const [baseKind, targetKind] = [kind(base), kind(target)];
        if (baseKind && targetKind && baseKind !== targetKind) {
            const side = ({ entries }, [ko, en]) => {
                const info = describe(entries);
                return locale === 'ko' ? `${ko} ${info.count}개(${span(info)})` : `${info.count} ${en} period${info.count === 1 ? '' : 's'} (${span(info)})`;
            };
            note = locale === 'ko' ? `base는 ${side(base, baseKind)}, target은 ${side(target, targetKind)}로 기간의 종류가 다릅니다.`
                : `base covers ${side(base, baseKind)}, and target covers ${side(target, targetKind)}, so they are different kinds of periods.`;
        }
    }
    return { metadata, note, suggested, periodCount: baseKeys.size + targetKeys.size, sides: rowKeys.map(key => baseKeys.has(key) ? 'a' : targetKeys.has(key) ? 'b' : null) };
}

function wideCompareFacts(rows, cols, indexes, locale) {
    const facts = indexes.map(i => columnFacts(rows, i));
    const textColumns = cols.filter((_, i) => facts[i].invalidRows).join(', ');
    if (textColumns) throw edaError(locale, `값 열이 아닌 열이 있습니다: ${textColumns}. 숫자 열만 주세요.`, `Non-numeric value columns: ${textColumns}. Use numeric columns only.`);
    const differentUnits = names => edaError(locale, `단위가 다른 열이 있습니다: ${names}. 같은 단위의 열끼리 비교하세요.`, `Columns have different units: ${names}. Compare columns with the same unit.`);
    const stated = cols.map(columnStatedUnit);
    if (new Set(stated.filter(Boolean)).size > 1) throw differentUnits(cols.filter((_, i) => stated[i]).join(', '));
    const units = new Set(facts.flatMap(f => f.units));
    if (units.size > 1) {
        const noUnit = locale === 'ko' ? '단위 없음' : 'no unit';
        const names = cols.flatMap((name, i) => facts[i].units.length ? [`${name}(${facts[i].units.map(unit => unit || noUnit).join(', ')})`] : []).join(', ');
        throw differentUnits(names);
    }
    return { facts, unit: [...units][0] ?? '' };
}

function compareShares(groups, fn, unit, mixedTotal) {
    if (fn !== 'sum') return { reason: ['합계를 쓸 때만 비중을 계산합니다.', 'Shares require function: sum.'] };
    if (['%', '%p', 'pp'].includes(unit)) return { reason: ['이미 백분율이나 퍼센트포인트 단위인 값의 비중은 계산하지 않습니다.', 'Shares are unavailable for percent or percentage-point units.'] };
    if (mixedTotal) return { reason: mixedTotalShareNote };
    const negative = ['음수 값이 있어 비중을 계산할 수 없습니다.', 'Shares are unavailable because the selected values include negatives.'];
    const base = [], target = [];
    for (const { a, b } of groups.values()) {
        for (const value of a) {
            if (value < 0) return { reason: negative };
            base.push(value);
        }
        for (const value of b) {
            if (value < 0) return { reason: negative };
            target.push(value);
        }
    }
    if (groups.size < 2) return { reason: ['비중을 계산하려면 그룹이 두 개 이상 필요합니다.', 'Shares require at least two groups.'] };
    const [a, b] = [base, target].map(values => { const sum = sumOf(values); return Number.isFinite(sum) ? sum : null; });
    return { totals: { base: a, target: b } };
}

function compare(dataset, spec, locale, meanForPercent, chartDetails) {
    const fail = (ko, en) => { throw new Error(locale === 'ko' ? ko : en); };
    const example = ' {"type":"compare","columns":["부서","실적"],"period":{"column":"연도","base":"2025","target":"2026"}} / {"type":"compare","columns":["부서","실적","목표"]}';
    const englishExample = ' {"type":"compare","columns":["group","value"],"period":{"column":"year","base":"2025","target":"2026"}} / {"type":"compare","columns":["group","value","plan"]}';
    const wideExample = ' {"type":"compare","columns":["중국","미국","대만"],"period":{"column":"연월","base":"2025-01~2025-10","target":"2026-01~2026-10"}}';
    const englishWideExample = ' {"type":"compare","columns":["China","USA","Taiwan"],"period":{"column":"month","base":"2025-01~2025-10","target":"2026-01~2026-10"}}';
    const periodMode = Object.hasOwn(spec, 'period'), cols = spec.columns;
    const examples = periodMode ? `${wideExample} /${example}` : example;
    const englishExamples = periodMode ? `${englishWideExample} /${englishExample}` : englishExample;
    const invalidColumns = () => fail(`compare의 열 구성이 맞지 않습니다. 예:${examples}`, `Invalid compare columns. Examples:${englishExamples}`);
    if (!validColumns(cols, columnRange('compare', spec))) invalidColumns();
    const p = spec.period;
    if (periodMode && (!p || typeof p !== 'object' || Array.isArray(p) || Object.keys(p).some(k => !['column', 'base', 'target'].includes(k)) || ['column', 'base', 'target'].some(k => typeof p[k] !== 'string' || !p[k].trim()))) fail(`period에는 column, base, target 문자열이 필요합니다. 예:${examples}`, `period requires column, base and target strings. Examples:${englishExamples}`);
    if (periodMode) {
        const repeated = cols.find((name, i) => cols.indexOf(name) !== i);
        if (repeated !== undefined) fail(`columns에 ${repeated} 열이 두 번 있습니다. 열마다 한 번만 주세요.`, `columns lists ${repeated} twice. List each column once.`);
        if (cols.every(name => name === p.column)) invalidColumns();
    }
    let fn = spec.function ?? 'sum';
    let sort = spec.sort ?? 'desc';
    const limit = spec.limit ?? 60;
    if (!['sum', 'mean'].includes(fn)) fail('compare function은 sum 또는 mean이어야 합니다. 예: {"function":"mean"}', 'compare function must be sum or mean. Example: {"function":"mean"}');
    if (!AGGREGATE_SORTS.includes(sort)) fail('compare sort는 desc, asc, label, original 중 하나여야 합니다. 예: {"sort":"desc"}', 'compare sort must be desc, asc, label or original. Example: {"sort":"desc"}');
    if (!Number.isInteger(limit) || limit < 1 || limit > 100) fail('compare limit은 1~100 정수여야 합니다. 예: {"limit":60}', 'compare limit must be an integer from 1 to 100. Example: {"limit":60}');
    if (spec.rank_by !== undefined && !['difference', 'rate', 'ratio'].includes(spec.rank_by)) fail('rank_by는 difference, rate, ratio 중 하나여야 합니다. 예: {"rank_by":"difference"}', 'rank_by must be difference, rate or ratio. Example: {"rank_by":"difference"}');
    const relative = periodMode ? 'rate' : 'ratio', rankedBy = spec.rank_by && spec.rank_by !== 'difference' && !['label', 'original'].includes(sort) ? relative : 'difference';
    const valueCols = periodMode ? cols.filter(name => name !== p.column) : cols;
    const indexes = valueCols.map(c => indexOf(dataset, c, locale));
    const [gi, vi, ri] = indexes;
    const periods = periodMode ? comparePeriods(dataset.rows, indexOf(dataset, p.column, locale), p, locale) : null;
    const rows = periods ? dataset.rows.filter((_, i) => periods.sides[i]) : dataset.rows;
    const sides = periods?.sides.filter(Boolean);
    const amounts = periodMode && cols.length === 2 && indexes.length === 2 && columnFacts(rows, vi).strictNumeric
        && holdsAmounts(rows, sides, gi, valueCols[0], periods.periodCount);
    const wide = periodMode && (cols.length !== 2 || indexes.length !== 2 || amounts);
    const selected = wide ? rows : rows.filter(row => !missing(row[gi]));
    // Listed columns such as stages have an order of their own. Bars of the two sides keep it; a ranking is asked for.
    if (wide && chartDetails?.sidesOnly && spec.sort === undefined && spec.rank_by === undefined && spec.limit === undefined) sort = 'original';
    const wideValues = wide ? wideCompareFacts(selected, valueCols, indexes, locale) : null;
    const vf = wide ? null : checkedFacts(selected, vi, cols[1], locale), rf = periodMode ? null : checkedFacts(selected, ri, cols[2], locale);
    const unit = wideValues?.unit ?? vf.units[0] ?? '', refUnit = rf?.units[0] || '';
    const meanNote = percentMeanNote(spec, unit, locale, meanForPercent);
    if (meanNote) fn = 'mean';
    if (!periodMode && unit !== refUnit) fail(`값 열 ${cols[1]}(${unit || '단위 없음'})과 기준 열 ${cols[2]}(${refUnit || '단위 없음'})의 단위가 다릅니다. 같은 단위의 열을 쓰세요. 단위 환산은 하지 않습니다.`, `Value column ${cols[1]} (${unit || 'no unit'}) and reference column ${cols[2]} (${refUnit || 'no unit'}) have different units. Use columns with the same unit; units are not converted.`);
    const groups = new Map(); let excluded = 0, missingGroup = 0;
    if (wide) {
        const usedRows = new Set();
        wideValues.facts.forEach(({ parsed }, i) => {
            const group = { a: [], b: [], rows: [] };
            parsed.forEach((value, j) => {
                if (value === null) return;
                group[sides[j]].push(value);
                group.rows.push(rows[j]);
                usedRows.add(rows[j]);
            });
            if (group.rows.length) groups.set(valueCols[i], group);
        });
        excluded = rows.length - usedRows.size;
    }
    else for (let i = 0; i < rows.length; i++) {
        const row = rows[i];
        if (missing(row[gi])) { missingGroup++; continue; }
        const value = number(row[vi]), reference = periodMode ? null : number(row[ri]);
        if (value === null || (!periodMode && reference === null)) { excluded++; continue; }
        const name = row[gi].trim();
        if (!groups.has(name)) groups.set(name, { a: [], b: [], rows: [] });
        const g = groups.get(name);
        g.rows.push(row);
        if (periodMode) g[sides[i]].push(value);
        else { g.a.push(value); g.b.push(reference); }
    }
    const onlyA = [], onlyB = [], common = [];
    for (const [name, g] of groups) {
        if (!g.b.length) onlyA.push(label(name)); else if (!g.a.length) onlyB.push(label(name)); else common.push({ name: label(name), ...g });
    }
    const finite = n => Number.isFinite(n) ? n : null;
    const reduce = values => fn === 'sum' ? finite(sumOf(values)) : summary(values).mean ?? null;
    const result = (a, b) => {
        const difference = a === null || b === null ? null : finite(periodMode ? minus(b, a) : minus(a, b));
        const denominator = periodMode ? a : b;
        return { ...(periodMode ? { base: a, target: b } : { value: a, reference: b }), difference, [relative]: difference === null || !denominator ? null : finite(periodMode ? difference / Math.abs(denominator) : a / denominator) };
    };
    const groupNames = [...groups.keys()];
    const mixedTotal = periodMode && groupNames.some(isSummary) && groupNames.some(name => !isSummary(name));
    const shares = periodMode ? compareShares(groups, fn, unit, mixedTotal) : null;
    if (chartDetails) Object.assign(chartDetails, { wide, shareReason: shares?.reason });
    const shareTotals = shares?.totals;
    const list = common.map(g => {
        const entry = { group: g.name, ...result(reduce(g.a), reduce(g.b)) };
        if (shareTotals) {
            const base_share = entry.base !== null && shareTotals.base ? entry.base / shareTotals.base : null;
            const target_share = entry.target !== null && shareTotals.target ? entry.target / shareTotals.target : null;
            Object.assign(entry, { base_share, target_share, share_change: base_share === null || target_share === null ? null : target_share - base_share });
        }
        return entry;
    });
    const zeroBaseCount = periodMode && rankedBy === 'rate' ? list.filter(group => group.base === 0).length : 0;
    if (sort === 'label') list.sort((a, b) => compareNatural(a.group, b.group));
    else if (sort !== 'original') list.sort((a, b) => a[rankedBy] === null ? (b[rankedBy] === null ? compareText(a.group, b.group) : 1) : b[rankedBy] === null ? -1 : (sort === 'desc' ? b[rankedBy] - a[rankedBy] : a[rankedBy] - b[rankedBy]) || compareText(a.group, b.group));
    const allA = common.flatMap(g => g.a), allB = common.flatMap(g => g.b);
    const overall = { ...result(allA.length ? reduce(allA) : null, allB.length ? reduce(allB) : null), method: fn === 'sum' ? 'sum of common groups' : 'mean of rows in common groups' };
    const commonRows = common.flatMap(g => g.rows);
    const shown = list.slice(0, limit), notes = summaryNotes(dataset, locale, wide ? new Set(commonRows) : commonRows);
    if (meanNote) notes.push(meanNote);
    if (spec.rank_by !== undefined && ['label', 'original'].includes(sort)) notes.push(locale === 'ko' ? `sort ${sort}이 순서를 정하므로 rank_by는 쓰지 않았습니다.`
        : `rank_by was not used, because sort ${sort} sets the order.`);
    if (amounts) notes.push(locale === 'ko' ? `${cols[0]} 열은 숫자라서 그룹 이름이 아니라 값 열로 읽었습니다.`
        : `Read ${cols[0]} as a value column, not as group names, because it holds numbers.`);
    if (periods?.note) notes.push(periods.note);
    if (mixedTotal) notes.push(mixedTotalShareNote[locale === 'ko' ? 0 : 1]);
    const fields = periodMode ? ['base', 'target', 'difference', 'rate'] : ['value', 'reference', 'difference', 'ratio'];
    const output = { type: 'compare', mode: periodMode ? 'period' : 'reference', columns: cols, function: fn, ...(periodMode ? { period: p, ...periods.metadata } : {}), ...(unit ? { unit, differenceUnit: unit === '%' ? '%p' : unit } : {}), sort, rankedBy, ...(zeroBaseCount ? { zeroBaseCount } : {}), groups: shown, groupCount: list.length, truncated: list.length > shown.length, ...(list.length > shown.length ? { returnedGroups: shown.length, limit, maxLimit: 100, note: list.length <= 100 ? `Returned the first ${shown.length} of ${list.length} groups. To see all groups, set analysis.limit to ${list.length} (maximum 100).` : `Returned the first ${shown.length} of ${list.length} groups. The maximum analysis.limit is 100; use a smaller CSV to see the remaining groups.` } : {}), overall, ...(shareTotals ? { shareTotals } : {}), ...(onlyA.length ? { onlyInBase: { count: onlyA.length, names: onlyA.slice(0, 20) } } : {}), ...(onlyB.length ? { onlyInTarget: { count: onlyB.length, names: onlyB.slice(0, 20) } } : {}), excludedRows: excluded, missingGroupRows: missingGroup, chart: { labels: shown.map(g => g.group), ...Object.fromEntries(fields.map(field => [field, shown.map(g => g[field])])) }, ...(notes.length ? { notes } : {}) };
    // Not enumerable: the same note is already among the notes of the result.
    if (periods?.note) Object.defineProperty(output, 'unequalPeriods', { value: { note: periods.note, suggested: periods.suggested } });
    return output;
}

export const FILTER_LIMIT = 8;

/** The texts written into one value with a bar between them, and which of them no cell of the column holds. */
export function barTexts(dataset, index, { op, value }) {
    if (op !== 'contains' || !value.includes('|')) return undefined;
    const holds = text => dataset.rows.some(row => row[index].includes(text));
    const texts = [...new Set(value.split('|').map(part => part.trim()).filter(Boolean))];
    // Where a cell holds the value as it is written, the bar is a character of it.
    return texts.length < 2 || holds(value) ? undefined : { texts, missing: texts.filter(text => !holds(text)) };
}

/** The texts of contains "A|B", of which a cell needs one. A list of items with one that the column does not have picks no row, so that nobody takes the rest for all of them. */
export function eitherText(dataset, index, condition) {
    const { texts, missing } = barTexts(dataset, index, condition) ?? {};
    return missing?.length && dataset.rows.some(row => texts.includes(row[index].trim())) ? undefined : texts;
}

/** The conditions in words, with the texts of contains "A|B" as the alternatives that they are. */
export const conditionText = (dataset, filter, locale) => formatConditions(filter?.map?.(condition => {
    const index = dataset.headers.indexOf(condition.column), either = index < 0 ? undefined : eitherText(dataset, index, condition);
    return either ? { ...condition, value: either.join(locale === 'ko' ? ' 또는 ' : ' or ') } : condition;
}), locale);

// Shared by analysis and CSV chart input. Never paginate or shorten cells here.
// Conditions are combined with AND; several eq on one column pick any of those values, because a cell never equals two values.
export function selectRows(dataset, filter, locale = 'en', filterName = 'analysis.filter') {
    const spec = { filter };
    const ko = locale === 'ko' && filterName === 'join.filter';
    const fail = (korean, english) => { throw new Error(ko ? korean : english); };
    let selected = dataset.rows.map((row, i) => ({ row, rowNumber: i + 1, ...(dataset.lines ? { line: dataset.lines[i] } : {}) }));
    if (spec.filter !== undefined) {
        if (!Array.isArray(spec.filter) || spec.filter.length > FILTER_LIMIT) fail(`${filterName}에는 조건을 최대 ${FILTER_LIMIT}개까지 배열로 주세요.`, `${filterName} must be an array of at most ${FILTER_LIMIT} conditions.`);
        const ops = ['eq', 'ne', 'gt', 'gte', 'lt', 'lte', 'prefix', 'contains'];
        const conditions = spec.filter.map((condition, i) => {
            const where = ko ? `${filterName} 조건 ${i + 1}` : `${filterName} condition ${i + 1}`;
            if (!condition || typeof condition !== 'object' || Array.isArray(condition)) fail(`${where}은 객체여야 합니다.`, `${where} must be an object.`);
            const key = Object.keys(condition).find(k => !['column', 'op', 'value'].includes(k));
            if (key !== undefined) fail(`${where}에 알 수 없는 키가 있습니다: ${key}.`, `${where} has unknown key: ${key}.`);
            if (typeof condition.column !== 'string') fail(`${where}의 column은 문자열이어야 합니다.`, `${where} column must be a string.`);
            if (!dataset.headers.includes(condition.column)) {
                try { indexOf(dataset, condition.column, locale); }
                catch (error) { throw new Error(`${where}: ${error.message}`); }
            }
            if (!ops.includes(condition.op)) fail(`${where}의 op ${condition.op}은 사용할 수 없습니다. 가능한 값: ${ops.join(', ')}.`, `${where} has unknown op: ${condition.op}; allowed: ${ops.join(', ')}.`);
            if (typeof condition.value !== 'string') fail(`${where}의 value는 문자열이어야 합니다.`, `${where} value must be a string.`);
            const index = indexOf(dataset, condition.column, locale);
            return { ...condition, index, either: eitherText(dataset, index, condition), meets: conditionOrder(dataset, index, condition.op, condition.value).test };
        });
        conditions.forEach(({ index, op, value }, i) => {
            const target = parseCell(value);
            if (!target?.unit || op === 'prefix' || op === 'contains') return;
            const facts = columnFacts(dataset.rows, index);
            const other = facts.units.find(unit => unit !== target.unit);
            if (other !== undefined) {
                const display = other || (locale === 'ko' ? '단위 없음' : 'no unit');
                throw new Error(locale === 'ko' ? `filter 조건 ${i + 1}: 셀 단위(${display})와 비교값 단위(${target.unit})가 다릅니다. 같은 단위로 쓰거나 단위를 빼세요.` : `filter condition ${i + 1}: cell unit (${display}) differs from comparison unit (${target.unit}). Use the same unit or omit the unit.`);
            }
        });
        const matches = ({ index, op, value, either, meets }, row) => {
            const cell = row[index];
            if (op === 'prefix') return cell.startsWith(value);
            if (op === 'contains') return either ? either.some(part => cell.includes(part)) : cell.includes(value);
            if (missing(cell)) return op === 'ne';
            const met = meets?.(cell);
            if (met !== undefined) return met;
            const a = number(cell), b = number(value);
            const left = a !== null && b !== null ? a : cell.trim();
            const right = a !== null && b !== null ? b : value.trim();
            if (op === 'eq' || op === 'ne') {
                const equals = left === right || dataset.originalCells?.get(row)?.[index] === value.trim();
                return op === 'eq' ? equals : !equals;
            }
            if (op === 'gt') return left > right;
            if (op === 'gte') return left >= right;
            if (op === 'lt') return left < right;
            return left <= right;
        };
        const picks = new Map();
        for (const condition of conditions) if (condition.op === 'eq') picks.set(condition.index, [...(picks.get(condition.index) ?? []), condition]);
        const others = conditions.filter(({ op }) => op !== 'eq');
        selected = selected.filter(({ row }) => others.every(condition => matches(condition, row))
            && [...picks.values()].every(list => list.some(condition => matches(condition, row))));
    }
    return selected;
}

const ANALYSIS_RULES = {
    summary: { keys: ['function', 'by'], min: 1, max: 20 },
    histogram: { keys: ['bins'], min: 1, max: 1 },
    correlation: { keys: ['method'], min: 2, max: 2 },
    aggregate: { keys: ['function', 'sort', 'limit'], min: 1, max: 2 },
    compare: { keys: ['period', 'function', 'sort', 'rank_by', 'limit'], min: 3, max: 3 },
    rows: { keys: ['limit', 'offset', 'sort_by', 'sort'], min: 1, max: 8 },
    pivot: { keys: ['function'], min: 2, max: 3 },
    states: { keys: ['limit', 'offset'], min: 3, max: 3 },
    check: { keys: ['written'], min: 2, max: 20 }
};
export const CHART_ANALYSIS_TYPES = ['aggregate', 'compare', 'summary', 'pivot'];
export const ANALYSIS_TYPES = Object.keys(ANALYSIS_RULES);
/** The dataset with the columns that an analysis uses as amounts, for its conditions. */
export function placedForAnalysis(dataset, { type, columns, period } = {}) {
    const names = Array.isArray(columns) ? columns : [], from = { rows: names.length, states: names.length, aggregate: 1, check: 1, pivot: 2, compare: period === undefined ? 2 : 0 }[type] ?? 0;
    return { ...dataset, places: { amounts: names.slice(from) } };
}
const analysisKeys = type => ['type', 'columns', 'filter', ...ANALYSIS_RULES[type].keys];
const columnRange = (type, spec) => type === 'compare' && Object.hasOwn(spec, 'period') ? { min: 1, max: 20 } : ANALYSIS_RULES[type];
const validColumns = (columns, { min, max }) => Array.isArray(columns) && columns.length >= min && columns.length <= max && columns.every(c => typeof c === 'string');

export function inferAnalysisType(dataset, spec, locale, path = 'analysis', types = ANALYSIS_TYPES) {
    if (!spec || typeof spec !== 'object' || Array.isArray(spec) || spec.type != null) return spec;
    if (Object.hasOwn(spec, 'period') && types.includes('compare')) return { ...spec, type: 'compare' };
    if (Object.hasOwn(spec, 'written') && types.includes('check')) return { ...spec, type: 'check' };
    if (testsEveryColumn(spec.filter)) return { ...spec, type: 'summary' };
    const selected = selectRows(dataset, spec.filter, locale, `${path}.filter`).map(item => item.row);
    const by = dataset.headers.indexOf(spec.by);
    const exampleRows = selected.length ? selected : dataset.rows;
    const groupedRows = by < 0 ? exampleRows : exampleRows.filter(row => !missing(row[by]));
    const compatible = (type, example) => {
        const indexes = Array.isArray(example.columns) ? example.columns.map(column => dataset.headers.indexOf(column)) : [];
        if (!indexes.length || indexes.includes(-1) || !validColumns(example.columns, columnRange(type, example))) return false;
        const facts = i => columnFacts(exampleRows, indexes[i]);
        const fn = example.function;
        const numeric = i => facts(i).strictNumeric;
        switch (type) {
        case 'summary': {
            if (example.by !== undefined && by < 0) return false;
            const rows = example.by === undefined ? exampleRows : groupedRows;
            return indexes.every(index => !textOnly(columnFacts(rows, index), rows.length));
        }
        case 'histogram': return numeric(0);
        case 'correlation': return numeric(0) && numeric(1);
        case 'aggregate': return fn === 'count' || (indexes.length === 1 ? fn === undefined : numeric(1));
        case 'pivot': return fn === 'count' || (indexes.length === 3 && numeric(2));
        case 'compare': return numeric(1) && numeric(2);
        case 'states': return facts(2).invalidRows > 0;
        case 'check': return false; // told by its written values above
        default: return true;
        }
    };
    const candidates = selected.length ? types.filter(type => Object.keys(spec).every(key => analysisKeys(type).includes(key)) && compatible(type, spec)) : [];
    if (candidates.length === 1) return Object.assign({ type: candidates[0] }, spec, { type: candidates[0] });
    // A by column with one answer column reads as a count of answers per group: show it as pivot [answer, group].
    const pivotColumns = by >= 0 && Array.isArray(spec.columns) && spec.columns.length === 1 && spec.columns[0] !== spec.by ? [spec.columns[0], spec.by] : undefined;
    // rows lists cells; it goes last so the analyses come first in the three examples.
    const examples = [...types.filter(type => type !== 'rows'), ...types.filter(type => type === 'rows')].flatMap(type => {
        const example = { type, columns: type === 'pivot' && pivotColumns ? pivotColumns : spec.columns };
        for (const key of ['filter', 'function', 'by', 'period']) {
            if (spec[key] !== undefined && analysisKeys(type).includes(key)) example[key] = spec[key];
        }
        if (type === 'pivot' && pivotColumns && example.function === undefined && textOnly(columnFacts(groupedRows, dataset.headers.indexOf(spec.columns[0])), groupedRows.length)) example.function = 'count';
        return compatible(type, example) ? [JSON.stringify(example)] : [];
    }).slice(0, 3);
    throw edaError(locale,
        `${path}.type이 없어 형식을 정할 수 없습니다(이 키와 열을 받는 형식: ${candidates.join(', ') || '없음'}). type을 넣어 다시 부르세요.${examples.length ? ` 이 열로 부를 수 있는 예: ${examples.join(' / ')}` : ''}`,
        `${path}.type is missing and the type cannot be determined (types accepting these keys and columns: ${candidates.join(', ') || 'none'}). Call again with type.${examples.length ? ` Examples using these columns: ${examples.join(' / ')}` : ''}`);
}

function shortPivotHelp(dataset, spec, locale) {
    const name = spec.columns[0], index = dataset.headers.indexOf(name);
    const ko = locale === 'ko';
    const x = ko ? '<x 열>' : '<x column>';
    const series = ko ? '<계열 열>' : '<series column>';
    const numeric = index >= 0 && columnFacts(dataset.rows, index).strictNumeric;
    const example = { type: 'pivot', columns: numeric ? [x, series, name] : [x, name ?? series], function: numeric ? 'mean' : 'count' };
    const roles = inspectColumns(dataset).map(({ name: column, role }) => ({ column, role }));
    const names = role => roles.filter(entry => entry.role === role).slice(0, 5).map(entry => entry.column).join(', ');
    const periods = names('period'), categories = names('category');
    return ko
        ? ` 예: ${JSON.stringify(example)}.${periods ? ` 기간 열: ${periods}.` : ''}${categories ? ` 범주 열: ${categories}.` : ''}`
        : ` Example: ${JSON.stringify(example)}.${periods ? ` Period columns: ${periods}.` : ''}${categories ? ` Category columns: ${categories}.` : ''}`;
}

export function analyze(dataset, spec, locale = 'ko', { meanForPercent = false, path = 'analysis' } = {}) {
    let normalized = inferAnalysisType(dataset, spec, locale, path, path === 'source.analysis' ? CHART_ANALYSIS_TYPES : ANALYSIS_TYPES);
    // One column without groups: summary holds its total, mean, minimum and maximum, so there is nothing to ask for again.
    if (path === 'analysis' && normalized?.type === 'aggregate' && Array.isArray(normalized.columns) && normalized.columns.length === 1
        && AGGREGATE_FUNCTIONS.includes(normalized.function) && normalized.function !== 'count') {
        const { type, sort, limit, ...rest } = normalized;
        normalized = { type: 'summary', ...rest };
    }
    const typed = normalized;
    // A check compares every written row by its key: the order and the page of the rows call before it change nothing.
    if (normalized?.type === 'check') {
        const { limit, offset, sort, sort_by, ...rest } = normalized;
        normalized = rest;
    }
    const keepsOrder = path === 'analysis' && normalized?.type === 'pivot' && ['label', 'original'].includes(normalized.sort);
    if (keepsOrder) {
        const { sort, ...rest } = normalized;
        normalized = rest;
    }
    const result = analyzeSource(dataset, normalized, locale, undefined, path, meanForPercent);
    if (typed !== spec) result.filled = { 'analysis.type': normalized.type };
    if (keepsOrder) result.notes = [...(result.notes ?? []), locale === 'ko' ? `pivot에는 sort가 없어 뺐습니다(기간은 시간순, 그 밖은 이름순으로 놓습니다).`
        : 'Dropped sort: pivot orders periods chronologically and other labels by name.'];
    return result;
}

function analyzeSource(dataset, spec, locale, ...rest) {
    const [, path = 'analysis'] = rest;
    if (!testsEveryColumn(spec?.filter)) return analyzeRows(dataset, spec, locale, ...rest);
    if (spec.type !== 'summary') throw edaError(locale,
        `filter의 column "*"는 summary에서만 씁니다(columns의 열마다 따로 견줍니다). ${spec.type}에는 열 이름을 주세요.`,
        `A filter column of "*" is for summary only (it tests each of the columns on its own). For ${spec.type}, name a column.`);
    const { filter, ...others } = spec, picked = rowConditions(filter), known = Array.isArray(spec.columns) && spec.columns.every(name => dataset.headers.includes(name));
    const cells = known ? leaveOutCells(dataset, spec.columns, filter, locale, `${path}.filter`) : { dataset, left: {} };
    const result = analyzeRows(cells.dataset, { ...others, ...(picked.length ? { filter: picked } : {}) }, locale, ...rest);
    return Object.assign(result, { filter, leftOutCells: cells.left });
}

function analyzeRows(dataset, spec, locale, chartType, path = 'analysis', meanForPercent = false, chartDetails) {
    if (!spec || typeof spec !== 'object' || Array.isArray(spec)) throw edaError(locale,
        `${path}는 객체여야 합니다.`,
        `${path} must be an object.`);
    const types = path === 'source.analysis' ? CHART_ANALYSIS_TYPES : ANALYSIS_TYPES;
    if (!types.includes(spec.type)) throw edaError(locale,
        `${path}.type은 ${types.join(', ')} 중 하나여야 합니다.`,
        `${path}.type must be one of ${types.join(', ')}.`);
    const keys = analysisKeys(spec.type);
    const invalidKeys = Object.keys(spec).filter(key => !keys.includes(key));
    if (invalidKeys.length) {
        // The call as it came, without those keys: an example with other columns made models give up the rest of a right call.
        const rest = `${path}: ${JSON.stringify(Object.fromEntries(Object.entries(spec).filter(([key]) => keys.includes(key))))}`;
        throw edaError(locale,
            `${spec.type}에 쓸 수 없는 분석 키: ${invalidKeys.join(', ')}. 쓸 수 있는 키: ${keys.join(', ')}. 나머지는 그대로 두고 그 키만 빼서 다시 부르세요. ${rest}`,
            `Unknown or inapplicable analysis key: ${invalidKeys.join(', ')}. ${spec.type} accepts: ${keys.join(', ')}. Keep the rest and call again without it. ${rest}`);
    }
    if (spec.type === 'summary' && Object.hasOwn(spec, 'function') && !AGGREGATE_FUNCTIONS.includes(spec.function)) throw edaError(locale,
        'summary function은 count, sum, mean, min, max, median 중 하나를 쓰거나 생략하세요.',
        'summary function must be one of count, sum, mean, min, max, median, or omitted.');
    const cols = spec.columns;
    const range = columnRange(spec.type, spec);
    if (spec.type === 'compare' && !validColumns(cols, range)) return compare(dataset, spec, locale);
    if (spec.type === 'aggregate' && Array.isArray(cols) && cols.length >= 3) {
        const example = JSON.stringify({ type: 'summary', columns: cols.slice(1), by: cols[0], function: spec.function ?? 'mean' });
        throw edaError(locale,
            `aggregate는 [그룹 열, 값 열] 두 개(count는 그룹 열 하나도 됨)만 받습니다. 여러 값 열을 그룹별로 견주려면 summary에 by를 주세요. 예: ${example}`,
            `aggregate takes only [group column, value column] (count also takes the group column alone). To compare several value columns by group, use summary with by. Example: ${example}`);
    }
    const { min, max } = range;
    if (!validColumns(cols, range)) {
        const help = spec.type === 'pivot' && Array.isArray(cols) && cols.length < min ? shortPivotHelp(dataset, spec, locale) : '';
        throw edaError(locale,
            `${spec.type}의 ${path}.columns에 열 이름을 ${min === max ? min : `${min}~${max}`}개 주세요.${help}`,
            `${spec.type} needs ${min === max ? min : `${min} to ${max}`} column${max === 1 ? '' : 's'} as strings in ${path}.columns.${help}`);
    }
    const indexes = cols.map((column, i) => {
        if (spec.type === 'pivot' || path === 'source.analysis') {
            if (!dataset.headers.includes(column)) throw edaError(locale,
                `${path}.columns[${i}]: 모르는 열 ${column}. 예: ${JSON.stringify(dataset.headers.slice(0, cols.length))}`,
                `${path}.columns[${i}]: ${column}. Example: ${JSON.stringify(dataset.headers.slice(0, cols.length))}`);
        }
        return indexOf(dataset, column, locale);
    });
    if (spec.type === 'summary' && spec.by !== undefined) {
        if (typeof spec.by !== 'string' || !spec.by) throw edaError(locale,
            `${path}.by에는 범주 열 이름을 주세요.`,
            `${path}.by must be a category column name.`);
        indexOf(dataset, spec.by, locale);
        const repeated = cols.find((name, i) => cols.indexOf(name) !== i);
        if (repeated !== undefined) throw edaError(locale,
            `${path}.columns에 ${repeated} 열이 두 번 있습니다. 열마다 한 번만 주세요.`,
            `${path}.columns lists ${repeated} twice. List each column once.`);
        if (cols.includes(spec.by)) throw edaError(locale,
            `by 열 ${spec.by}이(가) ${path}.columns에도 있습니다. columns에서 빼세요.`,
            `The by column ${spec.by} is also in ${path}.columns. Remove it from columns.`);
    }
    const selected = selectRows(placedForAnalysis(dataset, spec), spec.filter, locale, `${path}.filter`);
    const matched = Object.fromEntries((spec.filter ?? []).map(({ column }) => {
        const i = indexOf(dataset, column, locale);
        return [column, selected.length ? { first: selected[0].row[i], last: selected.at(-1).row[i], rows: selected.length } : { rows: 0 }];
    }));
    let result;
    if (spec.type === 'rows') {
        const requestedLimit = spec.limit ?? 50, offset = spec.offset ?? 0;
        if (!Number.isInteger(requestedLimit) || requestedLimit < 1 || requestedLimit > 1000) throw edaError(locale,
            'rows limit은 1~1000의 정수여야 합니다.',
            'rows limit must be an integer from 1 to 1000.');
        const limit = Math.min(requestedLimit, 100);
        if (!Number.isSafeInteger(offset) || offset < 0) throw edaError(locale,
            'rows offset은 0~9007199254740991의 정수여야 합니다.',
            'rows offset must be an integer from 0 to 9007199254740991.');
        if (spec.sort !== undefined && !['asc', 'desc'].includes(spec.sort)) throw edaError(locale, 'rows sort는 asc 또는 desc여야 합니다.', 'rows sort must be asc or desc.');
        if (spec.sort !== undefined && spec.sort_by === undefined) throw new Error(locale === 'ko'
            ? `rows에서 sort를 쓰려면 sort_by에 열 이름을 함께 줄 것. 예: "sort_by":${JSON.stringify(cols[cols.length - 1])},"sort":${JSON.stringify(spec.sort)} (sort는 그대로 두고 sort_by를 더한다)`
            : `To use sort with rows, also provide a column name in sort_by. Example: "sort_by":${JSON.stringify(cols[cols.length - 1])},"sort":${JSON.stringify(spec.sort)} (keep sort as it is and add sort_by)`);
        let sortNote;
        if (spec.sort_by !== undefined) {
            if (typeof spec.sort_by !== 'string') throw edaError(locale, 'rows sort_by에 열 이름을 주세요.', 'rows sort_by must be a column name.');
            const sortIndex = indexOf(dataset, spec.sort_by, locale), direction = spec.sort ?? 'asc';
            const facts = columnFacts(selected.map(item => item.row), sortIndex);
            const numeric = facts.strictNumeric, timeOf = periodTimes({ ...dataset, rows: selected.map(item => item.row) }, sortIndex);
            if (facts.units.length > 1) sortNote = locale === 'ko' ? '단위가 섞여 문자열로 정렬했습니다' : 'Mixed units were sorted as strings';
            const parsed = new Map(selected.map((item, i) => [item, facts.parsed[i]]));
            selected.sort((a, b) => {
                const x = a.row[sortIndex], y = b.row[sortIndex];
                if (missing(x) || missing(y)) return missing(x) === missing(y) ? a.rowNumber - b.rowNumber : missing(x) ? 1 : -1;
                const [at, bt] = [x, y].map(cell => timeOf?.(cell));
                // A total row comes after the periods, also when the latest one is asked for first.
                if (!at !== !bt) return at ? -1 : 1;
                const comparison = at ? at.start - bt.start || at.end - bt.end : numeric ? parsed.get(a) - parsed.get(b) : compareText(x.trim(), y.trim());
                return (direction === 'desc' ? -comparison : comparison) || a.rowNumber - b.rowNumber;
            });
            if (timeOf && inspectColumn({ ...dataset, rows: selected.map(item => item.row) }, sortIndex).twoReadings) {
                sortNote ??= sortedAsMonths(dataset.headers[sortIndex], selected.map(({ row }) => row[sortIndex]), direction === 'desc' ? -1 : 1)?.[locale === 'ko' ? 'ko' : 'en'];
            }
        }
        const page = selected.slice(offset, offset + limit);
        const truncated = offset + page.length < selected.length;
        const sameIn = i => selected.every(({ row }) => row[i] === selected[0].row[i]);
        // Rows picked by a column that was not asked for cannot be told apart without it. A long text column stays out.
        const pickedBy = [...new Set((spec.filter ?? []).map(({ column }) => indexOf(dataset, column, locale)))]
            .filter(i => !indexes.includes(i) && !sameIn(i) && page.every(({ row }) => row[i].length <= 40));
        const held = [...new Set((spec.filter ?? []).filter(({ op }) => op === 'eq').map(({ column }) => indexOf(dataset, column, locale)))].filter(sameIn);
        const names = namesForRows(dataset, selected, page, [...pickedBy, ...indexes], held);
        const added = [...names, ...pickedBy].sort((a, b) => a - b), shown = [...added, ...indexes], named = list => list.map(i => dataset.headers[i]);
        result = { type: 'rows', columns: [...named(added), ...cols], ...(pickedBy.length ? { filterColumns: named(pickedBy) } : {}), ...(names.length ? { nameColumns: named(names) } : {}), ...(spec.sort_by !== undefined ? { sortedBy: spec.sort_by, sort: spec.sort ?? 'asc', order: spec.sort === 'desc' ? 'descending (largest first)' : 'ascending (smallest first)' } : {}), ...(sortNote ? { sortNote } : {}), matchedRows: selected.length, rows: page.map(({ row, rowNumber, line }) => {
            const truncatedColumns = cols.filter((_, j) => row[indexes[j]].length > 200);
            return { rowNumber, ...(line !== undefined ? { line } : {}), values: shown.map(i => row[i].slice(0, 200)), ...(truncatedColumns.length ? { truncatedColumns } : {}) };
        }), truncated, nextOffset: truncated ? offset + page.length : null,
        ...(requestedLimit > 100 ? { limitApplied: 100, note: locale === 'ko' ? '100행까지만 반환합니다. 이어 받으려면 offset에 nextOffset을 주세요.' : 'Returns at most 100 rows. To continue, set offset to nextOffset.' } : {}) };
    } else if (spec.type === 'states') {
        result = analyzeStates({ ...dataset, rows: selected.map(item => item.row) }, spec, indexes, locale);
    } else if (spec.type === 'check') {
        result = checkWritten(dataset, selected.map(item => item.row), spec, indexes, locale);
    } else if (spec.type === 'summary' && spec.by !== undefined) {
        result = groupedSummary({ ...dataset, rows: selected.map(item => item.row) }, spec, locale, path, chartType);
    } else if (spec.type === 'pivot') {
        result = pivot({ ...dataset, rows: selected.map(item => item.row) }, spec, locale, chartType, path);
    } else {
        result = analyzeSelected({ ...dataset, rows: selected.map(item => item.row) }, spec, locale, { selected, fullDataset: dataset, forChart: Boolean(chartType), meanForPercent, path, chartDetails });
    }
    const scope = {};
    if (['summary', 'aggregate', 'compare', 'rows'].includes(spec.type) && spec.filter !== undefined) scope.matched = matched;
    if (spec.type === 'summary' && spec.by === undefined) {
        scope.shareOf = 'sum of the listed columns';
        scope.unlistedNumericColumns = dataset.headers.filter((name, i) => {
            return !cols.includes(name) && columnFacts(dataset.rows, i).strictNumeric;
        });
    }
    const note = spec.type === 'summary' && spec.by === undefined && Object.hasOwn(spec, 'function') ? {
        note: locale === 'ko'
            ? 'summary는 개수, 합계, 평균, 최솟값, 최댓값, 사분위수를 함께 반환하므로 function을 생략할 수 있습니다.'
            : 'summary returns count, sum, mean, min, max and quartiles together; function is not needed.'
    } : {};
    const clean = value => {
        if (typeof value === 'number' && Number.isFinite(value) && !Number.isInteger(value)) {
            const rounded = tidy(value);
            return Number.isFinite(rounded) ? rounded : value;
        }
        if (Array.isArray(value)) return value.map(clean);
        if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([key, entry]) => [key, clean(entry)]));
        return value;
    };
    const output = clean({ ...result, ...scope, totalRows: dataset.rows.length, ...(spec.filter !== undefined ? { filter: spec.filter, filteredRows: selected.length } : {}), ...note });
    if (result.unequalPeriods) Object.defineProperty(output, 'unequalPeriods', { value: result.unequalPeriods });
    return output;
}

function matrixFields(spec, chartType) {
    if (spec.type === 'pivot') return spec.function === 'count' ? ['value', 'share'] : ['value'];
    return spec.by !== undefined || chartType === 'indicator' ? ['value'] : ['value', 'share'];
}

function plainObject(value) {
    if (!value || typeof value !== 'object') return false;
    const prototype = Object.getPrototypeOf(value);
    return prototype === null || Object.hasOwn(prototype, 'constructor')
        && typeof prototype.constructor === 'function'
        && Function.prototype.toString.call(prototype.constructor) === Function.prototype.toString.call(Object);
}
const filterObjects = value => Array.isArray(value) && [...value].every(plainObject);
const mergeFilters = (a, b) => [...a, ...b].filter((condition, i, all) => !all.slice(0, i).some(other =>
    ['column', 'op', 'value'].every(key => condition[key] === other[key])));

export function normalizeChartAnalysis(args) {
    const original = args.source?.analysis;
    const changes = [];
    if (!plainObject(original) || !CHART_ANALYSIS_TYPES.includes(original.type)
        || !validColumns(original.columns, columnRange(original.type, original))) return { args, changes };
    const { type, columns } = original;
    const analysis = { ...original };
    const source = { ...args.source, analysis };
    if (filterObjects(source.filter) && (!Object.hasOwn(analysis, 'filter') || filterObjects(analysis.filter))) {
        const filter = mergeFilters(analysis.filter ?? [], source.filter);
        if (filter.length <= FILTER_LIMIT) {
            analysis.filter = filter;
            delete source.filter;
            changes.push({ entry: 'source.filter → source.analysis.filter',
                ko: 'source.filter를 source.analysis.filter에 합쳤습니다(중복 조건은 한 번만 적용)',
                en: 'merged source.filter into source.analysis.filter (duplicate conditions applied once)' });
        }
    }
    for (const key of ['labels', 'x']) {
        if (['aggregate', 'pivot'].includes(type) && source[key] === columns[0]) {
            delete source[key];
            changes.push({ entry: `source.${key} → (dropped)`,
                ko: `source.${key} ${JSON.stringify(columns[0])}는 분석의 범주 열이라 뺐습니다`,
                en: `dropped source.${key} ${JSON.stringify(columns[0])} because the analysis already supplies that category column` });
        }
    }
    // A pivot runs forward along its axis by itself.
    if (type === 'pivot' && plainObject(source.sort) && source.sort.column === columns[0] && [undefined, 'asc'].includes(source.sort.order) && Object.keys(source.sort).every(key => ['column', 'order'].includes(key))) {
        delete source.sort;
        changes.push({ entry: 'source.sort → (dropped)',
            ko: `pivot의 source.sort ${JSON.stringify(columns[0])}은 뺐습니다(가로축은 기간이면 시간순, 그 밖은 이름순입니다)`,
            en: `dropped source.sort ${JSON.stringify(columns[0])} from a pivot (its axis already runs in time order, or by name)` });
    }
    if (type === 'pivot' && ['original', 'label'].includes(analysis.sort)) {
        const sort = JSON.stringify(analysis.sort);
        delete analysis.sort;
        changes.push({ entry: 'source.analysis.sort → (dropped)',
            ko: `pivot의 analysis.sort ${sort}은 뺐습니다(기간은 시간순, 그 밖은 이름순으로 놓습니다)`,
            en: `dropped pivot analysis.sort ${sort} (periods are ordered chronologically and other labels by name)` });
    }
    // An order named by a field of the result is the order of the analysis.
    if (['aggregate', 'compare'].includes(type) && plainObject(source.sort) && Object.keys(source.sort).every(key => ['column', 'order'].includes(key)) && [undefined, 'asc', 'desc'].includes(source.sort.order)) {
        const { column, order = 'desc' } = source.sort, ranked = type === 'compare' && ['difference', 'rate'].includes(column);
        if ((ranked || type === 'aggregate' && column === 'value') && [undefined, order].includes(analysis.sort) && (!ranked || [undefined, column].includes(analysis.rank_by))) {
            delete source.sort;
            Object.assign(analysis, { sort: order }, ranked ? { rank_by: column } : {});
            const moved = ranked ? `sort ${JSON.stringify(order)}, rank_by ${JSON.stringify(column)}` : `sort ${JSON.stringify(order)}`;
            changes.push({ entry: 'source.sort → source.analysis.sort',
                ko: `source.sort는 분석 결과의 순서라 source.analysis로 옮겼습니다: ${moved}`,
                en: `moved source.sort, which orders the result, into source.analysis: ${moved}` });
        }
    }
    const value = type === 'pivot' ? columns[2] : type === 'aggregate' ? columns[1]
        : type === 'summary' && columns.length === 1 ? columns[0] : undefined;
    const chartType = args.type ?? (type === 'summary' && columns.length === 1 && analysis.by === undefined ? 'indicator' : undefined);
    const fields = ['summary', 'pivot'].includes(type) ? matrixFields(analysis, chartType)
        : !analysis.function || analysis.function === 'sum' ? ['value', 'share'] : ['value'];
    let series = args.series;
    if (value !== undefined && analysis.function !== 'count' && !fields.includes(value) && Array.isArray(series)) {
        series = series.map((item, i) => {
            if (!plainObject(item) || item.column !== value) return item;
            const key = `series[${i}].column`, from = JSON.stringify(value);
            changes.push({ entry: `${key} → value`, ko: `${key} ${from} → "value"`, en: `${key} ${from} → "value"` });
            return { ...item, column: 'value' };
        });
    }
    return { args: changes.length ? { ...args, source, ...(Object.hasOwn(args, 'series') ? { series } : {}) } : args, changes };
}

export function defaultAnalysisSeries(args) {
    const spec = args.source?.analysis;
    if (Object.hasOwn(args, 'series')) return;
    // One value per item, of a function that the caller named: a share would have been asked for.
    if (spec?.type === 'aggregate') return spec.function !== undefined && Array.isArray(spec.columns) && spec.columns.length === 2 ? [{ column: 'value' }] : undefined;
    if (!['summary', 'pivot'].includes(spec?.type)) return;
    const fields = matrixFields(spec, args.type);
    if (fields.length === 1) return [{ column: fields[0] }];
}

export function analysisChartDefaults(result, spec) {
    const bars = count => count <= 7 ? 'bar' : 'barh';
    switch (result.type) {
    case 'aggregate':
        if (result.groups.length) return { type: bars(result.groups.length), column: 'value' };
        break;
    case 'compare':
        if (result.groups.length) return result.mode === 'reference' ? { type: 'bar', column: 'ratio' }
            : { type: bars(result.groups.length), column: result.rankedBy === 'rate' ? 'rate' : 'difference' };
        break;
    case 'summary': {
        if (result.by !== undefined) return { type: bars(result.columns.length === 1 ? result.groups.length : result.columns.length), column: 'value' };
        const fn = spec.function ?? defaultReduction(result.unit ?? result.units?.[result.columns[0]] ?? '');
        const stats = result.perColumn?.map(entry => entry.statistics) ?? [result.statistics];
        if (!result.unitMismatch && stats.some(entry => Number.isFinite(entry[fn]))) {
            return { type: result.columns.length === 1 ? 'indicator' : 'bar', column: 'value', function: fn };
        }
        break;
    }
    case 'pivot':
        if (!result.chart.labels.length) break;
        if (result.function === 'count' && result.chart.series.length <= 12 && result.chart.labels.length <= 200) return { type: bars(result.chart.labels.length), column: 'share' };
        return { type: 'heatmap', column: 'value' };
    }
}

/** The result fields with what each one holds: a caller that is shown bare names copies the field of the example. */
function fieldMeanings(fields, spec, locale) {
    const ko = locale === 'ko', counts = spec?.function === 'count' || spec?.type === 'aggregate' && spec.columns?.length === 1;
    const words = {
        value: counts ? ['건수', 'count'] : ['값', 'amount'], share: ['비율', 'percentage'], base: ['앞 기간의 값', 'value of the first period'], target: ['뒤 기간의 값', 'value of the second period'],
        difference: ['증감', 'change'], rate: ['증감률', 'change rate'], reference: ['기준값', 'reference value'], ratio: ['기준 대비 비율', 'ratio to the reference'],
        base_share: ['앞 기간의 비중', 'share in the first period'], target_share: ['뒤 기간의 비중', 'share in the second period'], share_change: ['비중 변화', 'change of the share']
    };
    return fields.map(field => `${field}(${words[field][ko ? 0 : 1]})`).join(', ');
}

function analysisSourceExample(args, locale, resolvedFields) {
    const source = args.source;
    const path = typeof source.path === 'string' && source.path.trim() ? source.path : 'data.csv';
    const isObj = v => Boolean(v && typeof v === 'object' && !Array.isArray(v));
    const hasPlainAnalysis = isObj(source.analysis);
    const analysis = hasPlainAnalysis
        ? Object.fromEntries(Object.entries(source.analysis).filter(([key]) =>
            !CHART_ANALYSIS_TYPES.includes(source.analysis.type) || analysisKeys(source.analysis.type).includes(key)))
        : { type: 'aggregate', columns: locale === 'ko' ? ['<범주 열>', '<값 열>'] : ['<group column>', '<value column>'] };
    const axis = source.labels ?? source.x;
    if (analysis.type === 'pivot' && typeof axis === 'string' && Array.isArray(analysis.columns) && analysis.columns.length < 3) {
        const value = analysis.columns.filter(name => name !== axis);
        if (value.length === 2) analysis.columns = [axis, ...value];
        else if (value.length === 1 && analysis.function !== 'count') analysis.columns = [axis, locale === 'ko' ? '<계열로 나눌 열>' : '<column that splits the series>', value[0]];
    }
    // Two columns make a pivot of counts; any other function needs a value column besides them.
    else if (analysis.type === 'pivot' && Array.isArray(analysis.columns) && analysis.columns.length === 2 && ![undefined, 'count'].includes(analysis.function))
        analysis.columns = [analysis.columns[0], locale === 'ko' ? '<계열로 나눌 열>' : '<column that splits the series>', analysis.columns[1]];
    // One column alone has no groups, so the call as corrected would be refused again.
    if (analysis.type === 'aggregate' && analysis.function !== 'count' && Array.isArray(analysis.columns) && analysis.columns.length === 1)
        analysis.columns = [typeof axis === 'string' && axis !== analysis.columns[0] ? axis : locale === 'ko' ? '<범주 열>' : '<group column>', analysis.columns[0]];
    let filterOverflow = false;
    if (hasPlainAnalysis && Array.isArray(source.filter) && source.filter.length) {
        if (filterObjects(source.filter) && (analysis.filter === undefined || filterObjects(analysis.filter))) {
            const merged = mergeFilters(analysis.filter ?? [], source.filter);
            if (merged.length <= FILTER_LIMIT) analysis.filter = merged;
            else filterOverflow = true;
        }
    }
    const analysisType = analysis.type;
    const chartType = args.type;
    let fields, singleSeries, defaultField, defaultSides;
    if (analysisType === 'summary' || analysisType === 'pivot') {
        fields = matrixFields(analysis, chartType);
        singleSeries = true;
        // Counts of groups of different sizes are compared as shares, which is also what is drawn when the type is left out.
        defaultField = analysisType === 'pivot' && fields.includes('share') ? 'share' : 'value';
    } else if (chartType === 'waterfall') {
        fields = ['difference'];
        singleSeries = true;
        defaultField = 'difference';
    } else if (analysisType === 'aggregate') {
        const cols = Array.isArray(analysis.columns) ? analysis.columns : [];
        const fn = analysis.function ?? (cols.length === 2 ? 'sum' : 'count');
        fields = ['sum', 'count'].includes(fn) ? ['value', 'share'] : ['value'];
        singleSeries = false;
        defaultField = 'value';
    } else if (analysisType === 'compare') {
        const periodMode = Object.hasOwn(analysis, 'period');
        fields = periodMode ? ['base', 'target', 'difference', 'rate', ...compareShareFields] : ['value', 'reference', 'difference', 'ratio'];
        singleSeries = false;
        defaultField = periodMode ? 'target' : 'value';
        // One side alone compares nothing.
        if (SIDE_BY_SIDE_TYPES.includes(chartType)) defaultSides = periodMode ? ['base', 'target'] : ['value', 'reference'];
    } else {
        fields = ['value'];
        singleSeries = true;
        defaultField = 'value';
    }
    fields = resolvedFields ?? fields;
    if (!fields.includes(defaultField)) defaultField = fields[0];
    const cleanSeries = entry => {
        const cleaned = {};
        for (const [k, v] of Object.entries(entry)) {
            if (!['values', 'x', 'size'].includes(k) && v !== undefined) cleaned[k] = v;
        }
        return cleaned;
    };
    const matching = Array.isArray(args.series)
        ? args.series.filter(s => isObj(s) && typeof s.column === 'string' && fields.includes(s.column)).map(cleanSeries)
        : [];
    const series = matching.length ? (singleSeries ? [matching[0]] : matching) : (defaultSides ?? [defaultField]).map(column => ({ column }));
    const demoSource = { path, ...(source.table !== undefined ? { table: source.table } : {}), ...(source.join ? { join: source.join } : {}), analysis };
    const overflowNote = filterOverflow
        ? (locale === 'ko'
            ? ` 조건이 ${FILTER_LIMIT}개를 넘어 합칠 수 없으니 analysis.filter를 ${FILTER_LIMIT}개 이하로 줄이세요.`
            : ` Cannot merge more than ${FILTER_LIMIT} filter conditions; reduce analysis.filter to at most ${FILTER_LIMIT}.`)
        : '';
    return {
        fields,
        text: `source:${JSON.stringify(demoSource)},series:${JSON.stringify(series)}${overflowNote}`
    };
}

/** The numeric column that a corrected example names for this one: itself, or the only one that is written alike, such as stock (days) for stock. */
function numberColumn(name, numeric) {
    if (!numeric.length || numeric.includes(name)) return name;
    const plain = text => String(text ?? '').replace(/[\s_()]/g, '').toLowerCase(), wanted = plain(name);
    const alike = wanted ? numeric.filter(other => plain(other).includes(wanted) || wanted.includes(plain(other))) : [];
    return alike.length === 1 ? alike[0] : undefined;
}

function rawSourceShapeError(dataset, args, locale, role, { points, needsLabels }) {
    const isObj = v => Boolean(v && typeof v === 'object' && !Array.isArray(v));
    const hasTopLabels = Object.hasOwn(args, 'labels');
    const problems = [];
    if (hasTopLabels) {
        problems.push(locale === 'ko'
            ? '최상위 labels는 source와 함께 쓸 수 없습니다(범주 열 이름은 source.labels에 씁니다)'
            : 'top-level labels cannot be combined with source (put the category column name in source.labels)');
    }
    if (!Array.isArray(args.series)) {
        problems.push(locale === 'ko' ? 'series가 없습니다' : 'series is missing');
    } else if (!args.series.length) {
        problems.push(locale === 'ko' ? 'series가 비어 있습니다' : 'series is empty');
    } else {
        args.series.forEach((s, i) => {
            if (!isObj(s)) {
                problems.push(locale === 'ko' ? `series[${i}]가 객체가 아닙니다` : `series[${i}] is not an object`);
                return;
            }
            const directKeys = ['values', 'x', 'size'].filter(k => Object.hasOwn(s, k));
            if (directKeys.length) {
                problems.push(locale === 'ko'
                    ? `series[${i}]에 ${directKeys.join('·')}가 있습니다(source를 쓰면 값 배열 대신 column)`
                    : `series[${i}] has ${directKeys.join('/')} (with source, use column instead of value arrays)`);
            }
        });
    }
    const source = args.source;
    const demoSource = {};
    // What is added to the call comes last. With labels between path and filter the example was copied only up to
    // there and lost the filter and the series: right 1 time of 8, and 8 of 8 with labels at the end.
    for (const key of ['path', 'table', 'join', 'filter', 'sort', 'limit', 'labels', 'x']) {
        if (source[key] !== undefined) demoSource[key] = source[key];
    }
    const numericCols = dataset.headers.filter((_, i) => role(i) === 'numeric');
    // The corrected call is copied as it stands, so it names no column that is missing or holds no numbers.
    for (const key of ['labels', 'x']) {
        if (typeof demoSource[key] !== 'string' || dataset.headers.includes(demoSource[key])) continue;
        problems.push(locale === 'ko' ? `source.${key}의 열 "${demoSource[key]}"이(가) 없습니다` : `source.${key} names "${demoSource[key]}", which is no column`);
        delete demoSource[key];
    }
    if (demoSource.labels === undefined && demoSource.x === undefined && needsLabels) {
        const topLabelCol = typeof args.labels === 'string'
            ? args.labels
            : Array.isArray(args.labels) && args.labels.length === 1 && typeof args.labels[0] === 'string'
                ? args.labels[0]
                : undefined;
        const catIndexes = dataset.headers.map((_, i) => i).filter(i => ['category', 'period'].includes(role(i)));
        const hasUniqueLabels = colIndex => {
            const seen = new Set();
            for (const row of dataset.rows) {
                const name = String(row[colIndex]).slice(0, 100);
                if (seen.has(name)) return false;
                seen.add(name);
            }
            return true;
        };
        const uniqueCatIdx = catIndexes.find(hasUniqueLabels);
        demoSource.labels = (topLabelCol !== undefined && dataset.headers.includes(topLabelCol))
            ? topLabelCol
            : uniqueCatIdx !== undefined
                ? dataset.headers[uniqueCatIdx]
                : catIndexes.length
                    ? dataset.headers[catIndexes[0]]
                    : dataset.headers[0];
    }
    if (points && demoSource.x === undefined && numericCols.length) {
        demoSource.x = numericCols[0];
    }
    const placeholder = locale === 'ko' ? '<그릴 숫자 열 이름>' : '<numeric column to plot>';
    const defaultValueCol = (points ? numericCols[1] : numericCols[0]) ?? numericCols[0] ?? placeholder;
    const defaultSizeCol = numericCols[2] ?? numericCols[0] ?? placeholder;
    const cleanSeries = entry => {
        const cleaned = {};
        for (const [k, v] of Object.entries(entry)) {
            if (!['values', 'x', 'size'].includes(k) && v !== undefined) cleaned[k] = v;
        }
        if (args.type === 'bubble' && cleaned.sizeColumn === undefined) cleaned.sizeColumn = defaultSizeCol;
        return cleaned;
    };
    const kept = (Array.isArray(args.series) ? args.series : []).flatMap((entry, i) => {
        if (!isObj(entry) || typeof entry.column !== 'string') return [];
        const column = numberColumn(entry.column, numericCols);
        if (column !== entry.column) problems.push(dataset.headers.includes(entry.column)
            ? locale === 'ko' ? `series[${i}]의 "${entry.column}"은(는) 숫자 열이 아닙니다` : `series[${i}] names "${entry.column}", which is no numeric column`
            : locale === 'ko' ? `series[${i}]의 열 "${entry.column}"이(가) 없습니다` : `series[${i}] names "${entry.column}", which is no column`);
        return column === undefined ? [] : [cleanSeries({ ...entry, column })];
    });
    const oneRow = !kept.length && ['pie', 'donut'].includes(args.type) && numericCols.length > 1 && (() => {
        try { return selectRows(dataset, source.filter, locale, 'source.filter').length === 1; } catch { return false; }
    })();
    const { columns: slices, note } = oneRow ? sliceColumns(dataset, locale) : { columns: [] };
    const demoSeries = kept.length
        ? kept
        : slices.length ? slices.map(column => ({ column }))
        : [{ column: defaultValueCol, ...(args.type === 'bubble' ? { sizeColumn: defaultSizeCol } : {}) }];
    const kind = dataset.table ? (locale === 'ko' ? '표' : 'table') : 'CSV';
    const columnsText = numericCols.length
        ? (locale === 'ko'
            ? `이 ${kind}의 숫자 열: ${numericCols.join(', ')}.`
            : `Numeric columns in this ${kind}: ${numericCols.join(', ')}.`)
        : (locale === 'ko'
            ? `이 ${kind}에서 숫자 열을 찾지 못했습니다. 열: ${dataset.headers.join(', ')}.`
            : `No numeric column found in this ${kind}. Columns: ${dataset.headers.join(', ')}.`);
    const paren = hasTopLabels
        ? (locale === 'ko' ? '최상위 labels는 빼고 나머지 인자는 그대로' : 'drop top-level labels; other arguments unchanged')
        : (locale === 'ko' ? '나머지 인자는 그대로' : 'other arguments unchanged');
    const why = slices.length ? locale === 'ko' ? `. 남은 행이 하나라 열을 조각으로 넣었습니다. ${note}` : `. One row is left, so its columns are the slices. ${note}` : '';
    const exampleText = `source:${JSON.stringify(demoSource)},series:${JSON.stringify(demoSeries)}${why}`;
    return new Error(locale === 'ko'
        ? `이번 build_chart 호출을 처리하지 않았습니다: ${problems.join('; ')}. source로 ${kind}를 그릴 때 범주 열은 source.labels(또는 source.x)에, 그릴 숫자 열은 series[].column에 줍니다. ${columnsText} 이번 호출을 고친 예(${paren}): ${exampleText}`
        : `This build_chart call was not processed: ${problems.join('; ')}. When charting a ${kind} with source, put the category column in source.labels (or source.x) and the numeric column to plot in series[].column. ${columnsText} This call, corrected (${paren}): ${exampleText}`);
}

export function validateChartSource(args, locale = 'ko') {
    checkSeriesInputs(args.series, locale);
    const fail = (ko, en) => { throw new Error(locale === 'ko' ? ko : en); };
    const errors = [];
    const collect = (ko, en) => errors.push(locale === 'ko' ? ko : en);
    const source = args.source;
    const hasAnalysis = Boolean(source && typeof source === 'object' && !Array.isArray(source) && Object.hasOwn(source, 'analysis'));
    if (!source || typeof source !== 'object' || Array.isArray(source) || typeof source.path !== 'string' || !source.path.trim() || Object.keys(source).some(k => !['path', 'table', 'join', 'labels', 'x', 'filter', 'sort', 'limit', 'analysis'].includes(k))) {
        const example = hasAnalysis ? analysisSourceExample(args, locale).text : 'source:{path:"data.csv",labels:"month"},series:[{column:"value"}]';
        fail(
            `source는 path, table, join, labels, x, filter, sort, limit, analysis만 받는 객체입니다. 예: ${example}`,
            `source must be an object with only path, table, join, labels, x, filter, sort, limit, analysis. Example: ${example}`
        );
    }
    if (hasAnalysis) {
        // One value column next to a label column asks for the values as they are, so the correction leaves the analysis out.
        const { type, columns, filter, function: fn } = source.analysis ?? {}, label = source.labels ?? source.x;
        if (type === 'aggregate' && fn !== 'count' && Array.isArray(columns) && columns.length === 1 && typeof columns[0] === 'string' && typeof label === 'string' && label !== columns[0]) {
            const rest = Object.fromEntries(Object.entries(source).filter(([key]) => !['analysis', 'labels', 'x'].includes(key)));
            const plain = `source:${JSON.stringify({ ...rest, labels: label, ...(filter && !rest.filter ? { filter } : {}) })},series:${JSON.stringify([{ column: columns[0] }])}`;
            fail(`열 하나를 ${label}별로 그대로 그리려면 source.analysis를 빼고 이렇게 부르세요: ${plain}. ${label} 하나에 행이 여럿이라 더해야 하면 labels를 빼고 analysis.columns에 [범주 열, 값 열]을 주세요.`,
                `To chart one column as it is by ${label}, leave out source.analysis: ${plain}. If one ${label} has several rows to add up, leave out labels and give analysis.columns as [category column, value column].`);
        }
        const forbidden = ['labels', 'x', 'sort', 'limit', 'filter'].filter(k => Object.hasOwn(source, k));
        if (forbidden.length) {
            const example = analysisSourceExample(args, locale).text;
            const axis = forbidden.filter(k => ['labels', 'x'].includes(k));
            if (source.analysis?.type === 'pivot' && axis.length === forbidden.length) collect(
                `source.${axis.join(', source.')}: pivot의 가로축은 analysis.columns의 첫 열입니다. columns에 [가로축 열, 계열로 나눌 열, 값 열]을 주고 ${axis.map(k => `source.${k}`).join(', ')}는 빼세요. 예: ${example}`,
                `source.${axis.join(', source.')}: a pivot takes its axis from the first of analysis.columns. Give columns as [axis column, column that splits the series, value column] and leave out ${axis.map(k => `source.${k}`).join(' and ')}. Example: ${example}`);
            else if (['summary', 'pivot'].includes(source.analysis?.type)) {
                // Told only where a filter goes, a model answered a refused limit with a filter.
                const unused = forbidden.filter(k => k !== 'filter').map(k => `source.${k}`).join(', ');
                const ko = [...(unused ? [`${unused}: ${source.analysis.type} 분석에는 없는 설정이니 빼세요.`] : []),
                    ...(forbidden.includes('filter') ? ['source.filter: 조건은 source.analysis.filter에 주세요.'] : [])];
                const en = [...(unused ? [`${unused}: a ${source.analysis.type} analysis has no such setting; leave it out.`] : []),
                    ...(forbidden.includes('filter') ? ['source.filter: put the filter in source.analysis.filter.'] : [])];
                collect(`${ko.join(' ')} 예: ${example}`, `${en.join(' ')} Example: ${example}`);
            }
            else collect(
                `source.analysis와 함께 쓸 수 없는 source 키: ${forbidden.join(', ')}. 범주는 분석 결과의 그룹에서 오고, filter·sort·limit은 analysis 안에 씁니다. 예: ${example}`,
                `source keys cannot be combined with source.analysis: ${forbidden.join(', ')}. Categories come from the analysis groups; put filter, sort and limit inside analysis. Example: ${example}`
            );
        }
    }
    if (source.sort !== undefined && (!source.sort || typeof source.sort !== 'object' || Array.isArray(source.sort) || typeof source.sort.column !== 'string' || !source.sort.column || Object.keys(source.sort).some(k => !['column', 'order'].includes(k)) || (source.sort.order !== undefined && !['desc', 'asc'].includes(source.sort.order)))) collect('source.sort는 column과 선택적 order(desc 또는 asc)가 필요합니다.', 'source.sort requires column and an optional order (desc or asc).');
    if (source.limit !== undefined && (!Number.isInteger(source.limit) || source.limit < 1 || source.limit > 200)) collect('source.limit은 1~200의 정수여야 합니다.', 'source.limit must be an integer from 1 to 200.');
    if (hasAnalysis && (Object.hasOwn(args, 'labels') || !Array.isArray(args.series) || !args.series.length || args.series.some(s => !s || typeof s !== 'object' || ['values', 'x', 'size'].some(k => Object.hasOwn(s, k))))) {
        const { fields, text } = analysisSourceExample(args, locale), meanings = fieldMeanings(fields, source.analysis, locale);
        if (Object.hasOwn(args, 'labels')) collect(
            `범주는 분석 결과에서 오므로 labels를 주지 말고 series[].column에 그릴 결과 필드를 주세요: ${meanings}. 예: ${text}`,
            `Categories come from the analysis result; omit labels and give the result field to draw in series[].column: ${meanings}. Example: ${text}`
        );
        else collect(
            `series[].column에 그릴 결과 필드를 주세요: ${meanings}. 예: ${text}`,
            `Give the result field to draw in series[].column: ${meanings}. Example: ${text}`
        );
    }
    if (errors.length) throw new Error(errors.slice(0, 10).join('\n'));
    return source;
}

export function joinedSourceLine(source, rows, locale, { prefix, detail = '', filter = '' } = {}) {
    const ko = locale === 'ko';
    prefix ??= ko ? '자료: ' : 'Source: ';
    const { join } = source;
    const table = index => index ? ` ${ko ? '표' : 'table'} ${index}` : '';
    const clip = (text, max) => text.length <= max ? text : `${text.slice(0, max - 1)}…`;
    const count = ` · ${rows}${ko ? '행' : ' rows'}`;
    const leftTable = table(source.table), rightTable = table(join.table);
    const joinedConditions = formatConditions(join.filter, locale);
    const rightFilter = joinedConditions ? ` [${clip(joinedConditions, 58)}]` : '';
    const basisGap = ko && rightFilter ? ' ' : '';
    const keyBudget = 200 - prefix.length - leftTable.length - rightTable.length - rightFilter.length
        - basisGap.length - count.length - 3 - (ko ? 5 : 6);
    const key = clip(join.right_on && join.right_on !== join.on ? `${join.on} = ${join.right_on}` : join.on,
        Math.max(60, keyBudget - source.path.length - join.path.length));
    const basis = ko ? `(${key} 기준)` : ` (by ${key})`;
    const budget = keyBudget - key.length;
    const left = clip(source.path, Math.max(budget - join.path.length, Math.floor(budget / 2)));
    const right = clip(join.path, budget - left.length);
    const head = `${prefix}${left}${leftTable} + ${right}${rightTable}${rightFilter}${basisGap}${basis}${count}`;
    const conditions = filter ? ` · ${ko ? '조건' : 'filter'} ${filter}` : '';
    return clip(head + detail + conditions, 200).replace(/\p{Cc}/gu, ' ');
}

/** Top-level labels that only repeat what source says: the name of its category column, the categories of its rows, or an unbroken stretch of them. */
function repeatedLabels(dataset, { labels, series, source }, locale) {
    if (labels === undefined || source.x !== undefined || !Array.isArray(series) || !series.length
        || !series.every(s => plainObject(s) && typeof s.column === 'string' && !['values', 'x', 'size'].some(key => Object.hasOwn(s, key)))) return null;
    const column = Array.isArray(labels) && labels.length === 1 ? labels[0] : labels;
    if (typeof column === 'string') {
        if (!dataset.headers.includes(column) || (source.labels ?? column) !== column) return null;
        const name = JSON.stringify(column);
        return { column, change: { entry: 'labels → source.labels', ko: `labels ${name}는 열 이름이라 source.labels로 읽었습니다`, en: `read labels ${name} as source.labels, because it names a column` } };
    }
    if (!Array.isArray(labels) || !dataset.headers.includes(source.labels) || source.limit !== undefined) return null;
    const index = dataset.headers.indexOf(source.labels), text = values => JSON.stringify(values.map(value => String(value).trim()).sort());
    const entries = filter => selectRows(dataset, filter, locale, 'source.filter').map(({ row }) => row[index]), all = entries(source.filter);
    if (text(labels) !== text(all)) {
        // A stretch of the entries, such as the months from 2025-01 on, is a condition when that condition selects exactly these.
        const ends = labels.length > 1 && all.every(value => /^\d{4}\b/.test(String(value).trim())) ? [labels[0], labels.at(-1)].map(value => String(value).trim()) : [];
        const picks = filter => { try { return text(entries(filter)) === text(labels); } catch { return false; } };
        const [from, to] = ends.map((value, i) => ({ column: source.labels, op: ['gte', 'lte'][i], value }));
        const filter = [[from], [to], [from, to]].map(added => [...source.filter ?? [], ...added]).find(item => ends.length && item.length <= FILTER_LIMIT && picks(item));
        return filter ? { column: source.labels, filter, change: { entry: 'labels → source.filter', ko: `labels의 항목만 고르는 조건을 source.filter에 넣었습니다: ${JSON.stringify(filter)}`,
            en: `replaced labels with the source.filter that selects those entries: ${JSON.stringify(filter)}` } } : null;
    }
    return { column: source.labels, change: { entry: 'labels → (dropped)', ko: 'labels는 source.labels 열의 항목과 같아 뺐습니다', en: 'dropped labels, because they are the entries of the source.labels column' } };
}

const ITEM_SERIES_TYPES = ['line', 'area', 'bar', 'barh'];

const picksRows = (dataset, condition, index) => {
    // Names of items are told apart before the bar is read as "or".
    if (condition.op === 'contains') return dataset.rows.some(row => row[index].includes(condition.value));
    try { return selectRows(dataset, [condition]).length > 0; } catch { return true; }
};

/** Names written into one value, such as A|B|C or "A, B", when each is an item of the column and the value as written picks no row (1,000 picks 1000). */
export function splitItemLists(dataset, filter) {
    if (!filterObjects(filter)) return null;
    const lists = [];
    const split = filter.flatMap(condition => {
        const { column, op, value } = condition, index = dataset.headers.indexOf(column);
        if (index < 0 || !['eq', 'contains'].includes(op) || typeof value !== 'string' || !/[|,]/.test(value) || filter.some(other => other !== condition && other.column === column)) return [condition];
        const cells = new Set(dataset.rows.map(row => row[index].trim())), items = [...new Set(value.split(/[|,]/).map(item => item.trim()).filter(Boolean))];
        if (items.length < 2 || !items.every(item => cells.has(item)) || picksRows(dataset, condition, index)) return [condition];
        // contains "A|B" picks AX as well; only where there is no such cell the names say the same. A list with a comma is not read that way.
        if (op === 'contains' && !value.includes(',') && [...cells].some(cell => !items.includes(cell) && items.some(item => cell.includes(item)))) return [condition];
        lists.push(`${column} ${JSON.stringify(value)}`);
        return items.map(item => ({ column, op: 'eq', value: item }));
    });
    return lists.length && split.length <= FILTER_LIMIT ? { filter: split, change: { entry: 'filter → eq',
        ko: `filter 값 하나에 항목 이름이 여럿이라 항목마다 eq 조건 하나로 나누었습니다: ${lists.join('; ')}`,
        en: `split a filter value that names several items into one eq condition each: ${lists.join('; ')}` } } : null;
}

const seriesColumns = series => (Array.isArray(series) ? series : []).flatMap(entry => [entry?.column, entry?.sizeColumn].filter(name => typeof name === 'string'));

/** The category column when source.labels is missing: the only column that holds no numbers, when it names each of the drawn rows once. */
export function missingLabels(dataset, { source, type, series }) {
    if (![...ITEM_SERIES_TYPES, 'combo', 'pie', 'donut'].includes(type) || ['analysis', 'labels', 'x'].some(key => Object.hasOwn(source, key))) return null;
    const [index, ...others] = inspectColumns(dataset, { amounts: seriesColumns(series) }).flatMap(({ role }, i) => ['category', 'period'].includes(role) ? [i] : []);
    if (index === undefined || others.length) return null;
    let names;
    try { names = selectRows(dataset, source.filter).map(({ row }) => row[index].trim()); } catch { return null; }
    if (!names.length || names.includes('') || new Set(names).size < names.length) return null;
    const column = dataset.headers[index];
    return { column, change: { entry: `source.labels ← ${column}`,
        ko: `source.labels가 없어 하나뿐인 범주 열을 썼습니다: ${column}`,
        en: `source.labels was missing, so the only category column is used: ${column}` } };
}

/** The column to draw when series is missing: the one number column that the title names, or the only one there is. */
export function missingSeries(dataset, args) {
    const { source, series, type, title, y_title: yTitle } = args;
    if (series !== undefined || !ITEM_SERIES_TYPES.includes(type) || Object.hasOwn(source, 'analysis') || !dataset.headers.includes(source.labels)) return null;
    const numeric = inspectColumns(dataset, { axis: [source.labels] }).flatMap(({ name, role }) => name !== source.labels && role === 'numeric' ? [name] : []);
    const plain = text => String(text ?? '').replace(/\s/g, ''), words = `${title ?? ''}\n${yTitle ?? ''}`;
    // rate is not named by Corporate: a name that begins or ends in a Latin letter or a digit must stand as a word.
    const spelled = name => new RegExp(`${/^[\dA-Za-z]/.test(name) ? '(?:^|[^\\dA-Za-z])' : ''}${[...name].map(char => char.replace(/[\\^$.*+?()[\]{}|/-]/g, '\\$&')).join('\\s*')}${/[\dA-Za-z]$/.test(name) ? '(?![\\dA-Za-z])' : ''}`, 'm');
    const named = numeric.filter(name => plain(name) && spelled(plain(name)).test(words));
    const whole = named.filter(name => !named.some(other => other !== name && plain(other).includes(plain(name))));
    const [column] = whole.length === 1 ? whole : numeric.length === 1 ? numeric : [];
    return column === undefined ? null : { series: [{ column }], change: { entry: 'series',
        ko: whole.length === 1 ? `series가 없어 제목에 나온 숫자 열을 그렸습니다: ${column}` : `series가 없어 하나뿐인 숫자 열을 그렸습니다: ${column}`,
        en: whole.length === 1 ? `series was missing, so the number column named in the title is drawn: ${column}` : `series was missing, so the only number column is drawn: ${column}` } };
}
const oneRowEach = (rows, ...indexes) => new Set(rows.map(row => JSON.stringify(indexes.map(i => row[i].trim())))).size === rows.length;

const eachOf = (column, names) => names.map(value => ({ column, op: 'eq', value }));
/** A condition that names one of these items. contains means so only where no eq on that column says which items are wanted. */
const picks = (item, names, filter) => names.includes(String(item.value).trim())
    && (item.op === 'eq' || item.op === 'contains' && !filter.some(other => other.column === item.column && other.op === 'eq'));
/** The chart must show the rows found for the names and no others: 01 also equals 1, and a row without a label is left out. */
const drawsOnly = (dataset, args, locale, names, points) => {
    try {
        const drawn = resolveChartSource(dataset, args, locale).series;
        return drawn.length === names.length && drawn.every(entry => names.includes(entry.name))
            && (points === undefined || drawn.reduce((sum, entry) => sum + entry.values.filter(Number.isFinite).length, 0) === points);
    } catch { return false; }
};

/** Several series on a pivot's value, each named after an item of its series column, ask for those items only. */
export function pivotItems(dataset, args, locale) {
    const { source, series } = args, spec = source?.analysis;
    if (!plainObject(spec) || spec.type !== 'pivot' || spec.filter !== undefined && !filterObjects(spec.filter) || !Array.isArray(series) || series.length < 2
        || !series.every(s => plainObject(s) && s.column === series[0].column && typeof s.name === 'string' && Object.keys(s).every(key => ['column', 'name'].includes(key)))) return null;
    const names = series.map(s => s.name.trim()), column = spec.columns?.[1], split = dataset.headers.indexOf(column);
    const rest = (spec.filter ?? []).filter((item, _i, all) => item.column !== column || !picks(item, names, all));
    if (split < 0 || new Set(names).size !== names.length || rest.some(item => item.column === column && item.op === 'eq')) return null;
    let rows;
    try { rows = selectRows(dataset, rest, locale, 'source.analysis.filter'); } catch { return null; }
    if (!names.every(name => rows.some(({ row }) => row[split].trim() === name))) return null;
    const filter = mergeFilters(rest, eachOf(column, names));
    if (filter.length > FILTER_LIMIT) return null;
    const { series: _index, ...target } = args.target ?? {};
    const read = { source: { ...source, analysis: { ...spec, filter } }, series: [{ column: series[0].column }], ...(args.target ? { target } : {}) };
    if (!drawsOnly(dataset, { ...args, ...read }, locale, names)) return null;
    return { ...read, change: { entry: 'series → source.analysis.filter',
        ko: `계열 이름(${names.join(', ')})이 ${column} 열의 항목이라 그 항목만 골랐습니다: source.analysis.filter ${JSON.stringify(filter)}`,
        en: `the series names ${names.join(', ')} are items of ${column}, so only those items are drawn: source.analysis.filter ${JSON.stringify(filter)}` } };
}

const SIDE_BY_SIDE_TYPES = ['bar', 'barh', 'line', 'area', 'radar'];

/** A comparison of two periods whose series name the compared columns or groups, not fields of the result, asks for the two periods side by side for each of them. */
export function comparedItems(dataset, args, locale) {
    const { source, series, type } = args, spec = source?.analysis;
    // On top of each other they would be parts of a period, which is another chart.
    if (!plainObject(spec) || spec.type !== 'compare' || !Object.hasOwn(spec, 'period') || !SIDE_BY_SIDE_TYPES.includes(type) || args.stacked || !Array.isArray(series) || !series.length
        || !series.every(entry => plainObject(entry) && typeof entry.column === 'string' && Object.keys(entry).every(key => ['column', 'name'].includes(key)))) return null;
    const named = series.map(entry => entry.column), sides = [{ column: 'base' }, { column: 'target' }];
    if (named.some(name => ['base', 'target', 'difference', 'rate', ...compareShareFields].includes(name)) || new Set(named).size !== named.length) return null;
    const details = { sidesOnly: true };
    let result;
    try { result = analyzeSource(dataset, spec, locale, type, 'analysis', false, details); } catch { return null; }
    const groups = result.groups.map(({ group }) => group);
    const all = groups.length === named.length && named.every(name => groups.includes(name));
    if (!all && (details.wide || named.length !== 1 || named[0] !== spec.columns[1])) return null;
    const beside = ['bar', 'barh'].includes(type) ? ['나란히', 'side by side'] : ['계열 둘로', 'as two series'];
    const unused = series.filter(entry => typeof entry.name === 'string' && entry.name.trim() && entry.name.trim() !== entry.column).map(entry => entry.name.trim());
    return { series: sides, change: { entry: 'series → base, target',
        ko: `series에 적은 ${named.join(', ')}은(는) 비교하는 항목이라, 항목마다 두 기간(${spec.period.base}, ${spec.period.target})의 값을 ${beside[0]} 그렸습니다${unused.length ? `(series[].name ${unused.join(', ')}은(는) 쓰지 않았습니다)` : ''}. 증감이나 증감률을 그리려면 series[].column에 difference나 rate를 주세요`,
        en: `${named.join(', ')} in series are what is compared, so the values of both periods (${spec.period.base}, ${spec.period.target}) are drawn ${beside[1]} for each${unused.length ? ` (series[].name ${unused.join(', ')} is not used)` : ''}. For the change or the change rate give difference or rate in series[].column` } };
}

/**
 * Several series on one value column, each named after an item of one category column, ask for one series per item.
 * So does one series over a filter that lists several items, when the labels repeat for them.
 * That is a pivot. It is read only when every point is a single row, so nothing is added up or averaged unseen.
 */
export function itemSeries(dataset, args, locale, { stored = false } = {}) {
    const { source, series, type } = args;
    if (!ITEM_SERIES_TYPES.includes(type) || !plainObject(source) || !Array.isArray(series) || !series.length || typeof source.labels !== 'string'
        || ['analysis', 'x', 'limit'].some(key => Object.hasOwn(source, key)) || Object.hasOwn(args, 'labels')
        || !series.every(s => plainObject(s) && s.column === series[0].column && Object.keys(s).every(key => ['column', 'name'].includes(key)))) return null;
    const equal = series.length === 1 && filterObjects(source.filter) ? source.filter.filter(item => item.op === 'eq' && typeof item.value === 'string') : [];
    const listed = equal.find((item, i) => equal.some((other, j) => j > i && other.column === item.column))?.column;
    if (listed === undefined ? series.length < 2 || !series.every(s => typeof s.name === 'string') : equal.some(item => item.value.trim() === series[0].name?.trim?.())) return null;
    const names = listed === undefined ? series.map(s => s.name.trim()) : [...new Set(equal.filter(item => item.column === listed).map(item => item.value.trim()))];
    const [label, value] = [source.labels, series[0].column].map(name => dataset.headers.indexOf(name));
    if (label < 0 || value < 0 || names.includes('') || new Set(names).size !== names.length) return null;
    // A pivot runs forward in time by itself, so only that order can be left out.
    if (source.sort !== undefined && !(plainObject(source.sort) && source.sort.column === source.labels && [undefined, 'asc'].includes(source.sort.order)
        && inspectColumn(dataset, label, { axis: [source.labels] }).role === 'period')) return null;
    const select = filter => { try { return selectRows(dataset, filter, locale, 'source.filter').map(({ row }) => row); } catch { return []; } };
    const holds = (rows, i) => names.every(name => rows.some(row => row[i].trim() === name));
    const columns = dataset.headers.map((_, i) => i).filter(i => i !== label && i !== value && (listed === undefined || dataset.headers[i] === listed));
    let rows = select(source.filter), found = columns.filter(i => holds(rows, i)), narrowed = false, kept = source.filter;
    if (!found.length) {
        // The filter picks one item and the series name others of the same column: every line would show the picked one.
        // A chart in a note stays as it was drawn, and an item picked but not named leaves the question open.
        if (stored || (source.filter ?? []).some(item => item.op === 'eq' && !names.includes(item.value.trim()) && holds(dataset.rows, dataset.headers.indexOf(item.column)))) return null;
        const others = i => (source.filter ?? []).filter(item => item.column !== dataset.headers[i] || !(item.op === 'eq' || picks(item, names, source.filter)));
        found = columns.filter(i => others(i).length < (source.filter?.length ?? 0) && holds(select(others(i)), i));
        if (found.length === 1) kept = others(found[0]);
        rows = select(kept);
        narrowed = true;
    }
    if (found.length !== 1) return null;
    const [split] = found, column = dataset.headers[split], picked = rows.filter(row => names.includes(row[split].trim()));
    // Labels that do not repeat already make a chart, and it is not ours to change.
    if (!narrowed && oneRowEach(rows, label) || !oneRowEach(picked, label, split)) return null;
    let filter = mergeFilters((kept ?? []).filter(item => item.column !== column || item.op !== 'eq'), eachOf(column, names));
    // Too many items for the filter: only when they are all the items there are does the pivot show the same without it.
    if (filter.length > FILTER_LIMIT) {
        if (picked.length !== rows.length) return null;
        filter = source.filter ?? [];
    }
    const { labels, filter: _filter, sort: _sort, ...rest } = source;
    const analysis = { type: 'pivot', columns: [labels, column, series[0].column], ...(filter.length ? { filter } : {}) };
    // Every series lies on one axis, so the line is the same for all of them, and a pivot has one entry in series.
    const { series: _index, ...target } = args.target ?? {};
    const read = { source: { ...rest, analysis }, series: [{ column: 'value' }], ...(args.target ? { target } : {}) };
    if (!drawsOnly(dataset, { ...args, ...read }, locale, names, picked.filter(row => !missing(row[value])).length)) return null;
    return { ...read, change: { entry: 'series → source.analysis',
        ko: listed === undefined ? `계열 이름(${names.join(', ')})이 ${column} 열의 항목이라 항목마다 계열 하나로 나누었습니다: source.analysis ${JSON.stringify(analysis)}`
            : `${labels} 하나에 ${column} 항목마다 행이 따로 있어 항목마다 계열 하나로 나누었습니다(${names.join(', ')}): source.analysis ${JSON.stringify(analysis)}`,
        en: listed === undefined ? `the series names ${names.join(', ')} are items of ${column}, so each item became a series: source.analysis ${JSON.stringify(analysis)}`
            : `each ${labels} has a row for every ${column}, so each item became a series (${names.join(', ')}): source.analysis ${JSON.stringify(analysis)}` } };
}

/** Two series of one column draw the same values twice, whatever their names say. */
export function sameColumnError(args, locale) {
    const { source, series, type } = args;
    if (!plainObject(source) || !Array.isArray(series)) return null;
    const { type: analysis, columns = [], function: given, filter: within } = source.analysis ?? {}, aggregate = analysis === 'aggregate';
    if (!aggregate && (Object.hasOwn(source, 'analysis') || !ITEM_SERIES_TYPES.includes(type))) return null;
    // An aggregate has one value for each group: another axis draws the same ones again. Bars with a line over them may be meant, unless their names tell them apart.
    const same = (a, b) => a?.column === b.column && (!aggregate ? Boolean(a.secondary) === Boolean(b.secondary) : type !== 'combo' || Boolean(a.name && b.name) && a.name !== b.name);
    const alike = series.findIndex((s, i) => plainObject(s) && typeof s.column === 'string' && series.slice(0, i).some(other => same(other, s)));
    if (alike < 0) return null;
    const { column } = series[alike], first = series.findIndex(s => same(s, series[alike]));
    const { path, table, join, filter = within, labels } = source;
    // An aggregate has a column of items and one of values already; what it lacks is the axis. A pivot has another default than its sum.
    const [items, values] = aggregate ? columns : [undefined, column], reduce = aggregate ? given ?? (columns.length === 2 ? 'sum' : 'count') : undefined;
    const pivot = split => `source:${JSON.stringify({ path, ...(table === undefined ? {} : { table }), ...(join ? { join } : {}), analysis: { type: 'pivot', columns: [labels ?? split[0], items ?? split[1], ...(reduce === 'count' ? [] : [values])], ...(reduce ? { function: reduce } : {}), ...(filter ? { filter } : {}) } })},series:[{"column":"value"}]`;
    return new Error(locale === 'ko'
        ? `series[${first}]과 series[${alike}]의 열이 같아(${column}) 같은 값이 두 번 그려집니다. name은 이름만 바꾸고 행을 고르지 않습니다. 계열마다 다른 숫자 열을 주거나, 항목마다 계열 하나로 나누려면 이렇게 부르세요: ${pivot(['<가로축 열>', '<계열로 나눌 열>'])}. 일부 항목만 그리려면 filter에 항목마다 eq 조건을 하나씩 줍니다.`
        : `series[${first}] and series[${alike}] use the same column ${column}, so the same values would be drawn twice. name only labels a series and selects no rows. Give each series its own number column, or split one column by item: ${pivot(['<axis column>', '<column that splits the series>'])}. For some of the items only, give one eq condition for each in filter.`);
}

/** Rows that share a label because another column tells them apart: say which column, and how to chart it. */
function splitLabelsHint(dataset, args, rows, labelsIndex, role, locale) {
    const { source, series, type } = args;
    if (!ITEM_SERIES_TYPES.includes(type) || source.labels === undefined) return '';
    const used = new Set([source.labels, ...series.map(s => s.column)]);
    const split = dataset.headers.findIndex((name, i) => !used.has(name) && role(i) === 'category' && oneRowEach(rows, labelsIndex, i));
    if (split < 0) return '';
    const column = dataset.headers[split], items = [...new Set(rows.map(row => row[split].trim()))];
    const { labels, filter, sort, limit, ...rest } = source;
    const eq = { column, op: 'eq', value: items[0] };
    // Items that the caller already picked stay; otherwise the first two stand for the ones to draw.
    const own = items.length <= 12 && (filter ?? []).some(item => item.column === column), conditions = own ? filter : [...(filter ?? []).filter(item => item.column !== column), eq, { ...eq, value: items[1] }];
    if (conditions.length > FILTER_LIMIT) return '';
    const pivot = `source:${JSON.stringify({ ...rest, analysis: { type: 'pivot', columns: [labels, column, series[0].column], filter: conditions } })},series:[{"column":"value"}]`;
    return locale === 'ko'
        ? ` ${labels} 하나에 ${column}마다 행이 따로 있습니다(${column} ${items.length}개). 항목마다 계열 하나로 그리려면 filter에 그릴 항목을 모두 적습니다: ${pivot}. 항목 하나만 그리려면 source.filter에 ${JSON.stringify(eq)}를 주세요.`
        : ` Each ${labels} has a separate row for every ${column} (${items.length} in all). For one series per item, list every item to draw in filter: ${pivot}. For a single item, put ${JSON.stringify(eq)} in source.filter.`;
}

/** Where a column stands in a chart call says whether its values are the axis or amounts. */
function chartPlaces({ type, source, series }) {
    const points = ['scatter', 'bubble'].includes(type), axis = points ? [] : [source.labels ?? source.x];
    return { axis, amounts: [...seriesColumns(series), ...(points ? [source.x] : [])].filter(name => !axis.includes(name)) };
}
/** The dataset with the columns that a chart uses as amounts, for its conditions. */
export const placedForChart = (dataset, args) => args.source.analysis ? placedForAnalysis(dataset, args.source.analysis) : { ...dataset, places: chartPlaces(args) };

// Resolve trusted CSV cells into the builder's ordinary data shape.
export function resolveChartSource(dataset, args, locale = 'ko') {
    const fail = (ko, en) => { throw new Error(locale === 'ko' ? ko : en); };
    const source = validateChartSource(args, locale);
    if (Object.hasOwn(source, 'analysis')) {
        const result = resolveAnalysisSource(dataset, args, locale);
        return orderHorizontal(result, result.analysisResult?.sort !== 'original');
    }
    const points = ['scatter', 'bubble'].includes(args.type);
    const needsLabels = ['bar', 'barh', 'line', 'area', 'combo', 'pie', 'donut', 'funnel', 'treemap', 'sunburst', 'waterfall', 'heatmap', 'radar'].includes(args.type);
    const repeated = needsLabels ? repeatedLabels(dataset, args, locale) : null;
    if (repeated) {
        const { labels, ...rest } = args;
        const resolved = resolveChartSource(dataset, { ...rest, source: { ...source, labels: repeated.column, ...(repeated.filter ? { filter: repeated.filter } : {}) } }, locale);
        resolved.argumentChanges.unshift(repeated.change);
        return resolved;
    }
    const places = chartPlaces({ ...args, source });
    let roles;
    const role = i => (roles ??= inspectColumns(dataset, places))[i].role;
    if (Object.hasOwn(args, 'labels') || !Array.isArray(args.series) || !args.series.length || args.series.some(s => !s || typeof s !== 'object' || Array.isArray(s) || ['values', 'x', 'size'].some(k => Object.hasOwn(s, k)))) {
        throw rawSourceShapeError(dataset, args, locale, role, { points, needsLabels });
    }
    const alias = needsLabels && source.labels === undefined && source.x !== undefined;
    const labelColumn = alias ? source.x : source.labels;
    if (source.x !== undefined && !points && !alias) fail('source.x는 scatter와 bubble에만 씁니다. 범주 열은 source.labels를 쓰세요.', 'source.x is only for scatter and bubble; use source.labels for categories.');
    if (args.type !== 'bubble' && args.series.some(s => s.sizeColumn !== undefined)) fail('sizeColumn은 bubble에만 씁니다.', 'sizeColumn is only for bubble.');
    let selected = selectRows({ ...dataset, places }, source.filter, locale, 'source.filter');
    const selectedRows = selected.map(item => item.row), units = Object.create(null);
    const selectedDataset = { ...dataset, rows: selectedRows };
    const example = where => {
        const categorical = dataset.headers.filter((_, i) => ['category', 'period'].includes(role(i)));
        const numeric = dataset.headers.filter((_, i) => role(i) === 'numeric');
        const demoSource = { path: source.path, ...(source.table ? { table: source.table } : {}), ...(source.join ? { join: source.join } : {}) };
        const demoSeries = { column: numeric[points ? 1 : 0] ?? numeric[0] ?? dataset.headers[0] };
        // The example is copied as it stands: what was right in the call stays in it.
        const own = (points ? [] : args.series.flatMap(({ column: name, ...rest }) => { const column = numberColumn(name, numeric); return column === undefined ? [] : [{ column, ...rest }]; }))
            .filter(({ column }, i, all) => all.findIndex(entry => entry.column === column) === i);
        if (source.filter?.length) demoSource.filter = source.filter;
        if (source.sort && dataset.headers.includes(source.sort.column)) demoSource.sort = source.sort;
        if (source.limit !== undefined) demoSource.limit = source.limit;
        if (needsLabels) demoSource.labels = where !== 'source.labels' && dataset.headers.includes(labelColumn) ? labelColumn : categorical[0] ?? dataset.headers[0];
        if (points) demoSource.x = numeric[0] ?? dataset.headers[0];
        if (args.type === 'bubble') demoSeries.sizeColumn = numeric[2] ?? numeric[0] ?? dataset.headers[0];
        if (where === 'source.sort.column') {
            const orderColumn = dataset.headers.find((_, i) => role(i) === 'period') ?? numeric[0];
            delete demoSource.sort;
            if (orderColumn) demoSource.sort = { ...source.sort, column: orderColumn };
        }
        return { categories: categorical.join(', '), input: `source:${JSON.stringify(demoSource)},series:${JSON.stringify(own.length ? own : [demoSeries])}` };
    };
    const sourceColumn = (name, where, numeric = false) => {
        if (!dataset.headers.includes(name)) {
            const { categories, input } = example(where);
            const hint = where === 'source.labels' && categories ? categories : dataset.headers.join(', ');
            if (name === undefined) fail(`${where}에 CSV 열 이름을 주세요. 열: ${hint}. 예: ${input}`, `Provide a CSV column name in ${where}. Columns: ${hint}. Example: ${input}`);
            fail(`${where}: 모르는 열 ${name}. 열: ${hint}. 예: ${input}`, `${where}: Unknown column ${name}. Columns: ${hint}. Example: ${input}`);
        }
        const i = indexOf(dataset, name, locale);
        if (numeric) {
            const facts = columnFacts(selectedRows, i);
            if (facts.invalidRows) {
                const { input } = example(where);
                fail(`${where} ${name}: 숫자가 아닌 값이 있습니다. 숫자 열을 선택하세요. 예: ${input}`, `${where} ${name}: contains non-numeric values. Choose a numeric column. Example: ${input}`);
            }
            try { checkedFacts(selectedRows, i, name, locale); }
            catch (error) { fail(`${where}: ${error.message} 예: ${example(where).input}`, `${where}: ${error.message} Example: ${example(where).input}`); }
            if (facts.units[0]) units[name] = facts.units[0];
        }
        return i;
    };
    // Validate whole filtered columns before limiting the output rows.
    const labelsIndex = needsLabels || source.labels !== undefined ? sourceColumn(labelColumn, alias ? 'source.x' : 'source.labels') : undefined;
    const xIndex = points ? sourceColumn(source.x, 'source.x', true) : undefined;
    const seriesIndexes = args.series.map((entry, i) => ({
        value: sourceColumn(entry.column, `series[${i}].column`, true),
        size: args.type === 'bubble' ? sourceColumn(entry.sizeColumn, `series[${i}].sizeColumn`, true) : undefined
    }));
    const changes = [];
    let sortOrder, valueSorted = false;
    if (source.sort) {
        const i = sourceColumn(source.sort.column, 'source.sort.column');
        const { role: sortRole, period, twoReadings } = inspectColumn(selectedDataset, i, places);
        // Where the call leaves it open, 2007.10 beside 2007.3 is October: amounts would hold other digits as well.
        const keyMap = (period ?? (places.amounts.includes(source.sort.column) ? null : twoReadings))?.keyMap;
        const columnKind = sortRole === 'empty' ? role(i) : keyMap ? 'period' : sortRole;
        if (!['period', 'numeric', 'empty'].includes(columnKind)) {
            // Names given in the sorted order would land on the wrong points, unless they can be matched with source.labels.
            const rowNames = labelsIndex === undefined ? undefined : selected.map(({ row }) => row[labelsIndex].trim()).sort();
            const misplaced = args.series.some(({ text }) => Array.isArray(text) && text.length === selected.length
                && !(rowNames && text.map(name => String(name).trim()).sort().every((name, j) => name === rowNames[j])));
            if (!points || misplaced || (source.limit ?? selected.length) < selected.length) {
                const { input } = example('source.sort.column');
                fail(`source.sort.column ${source.sort.column}: 값 순서는 숫자 열, 시간 순서는 기간 열을 쓰세요. 예: ${input}`, `source.sort.column ${source.sort.column}: use a numeric column for value order or a period column for chronological order. Example: ${input}`);
            }
            const column = JSON.stringify(source.sort.column);
            changes.push({ entry: 'source.sort → (dropped)',
                ko: `source.sort의 ${column} 열은 숫자나 기간이 아니고 남길 행도 달라지지 않아 정렬을 생략했습니다`,
                en: `skipped source.sort on ${column} because the column is neither numeric nor a period and all selected rows are shown` });
        } else {
            valueSorted = columnKind === 'numeric';
            if (valueSorted) sourceColumn(source.sort.column, 'source.sort.column', true);
            sortOrder = source.sort.order ?? (columnKind === 'period' ? 'asc' : 'desc');
            const direction = sortOrder === 'asc' ? 1 : -1;
            const value = row => missing(row[i]) ? null : keyMap ? keyMap.get(row[i].trim()) : number(row[i]);
            selected.sort((a, b) => {
                const av = value(a.row), bv = value(b.row);
                return av === null ? (bv === null ? 0 : 1) : bv === null ? -1 : direction * (keyMap ? compareText(av, bv) : av - bv);
            });
            const asMonths = twoReadings && keyMap && !places.axis.includes(source.sort.column) ? sortedAsMonths(source.sort.column, selected.map(({ row }) => row[i]), direction) : null;
            if (asMonths) changes.push({ entry: 'source.sort', ...asMonths });
        }
    }
    if (source.limit !== undefined) {
        const cut = source.limit < selected.length;
        selected = selected.slice(0, source.limit);
        // Newest first with a limit is how the latest periods are picked, not a wish for an axis that runs backwards.
        // Values that the caller lined up with the rows (measure of a waterfall, text) keep their order.
        if (cut && selected.length > 1 && sortOrder === 'desc' && !valueSorted && source.sort.column === labelColumn
            && ['line', 'area', 'bar', 'combo'].includes(args.type) && !args.series.some(entry => entry.text !== undefined)) {
            selected.reverse();
            changes.push({ entry: 'source.sort → asc',
                ko: `가장 최근 ${selected.length}개를 골라 시간 순으로 그렸습니다`,
                en: `picked the latest ${selected.length} and drew them in time order` });
        }
    }
    if (!selected.length && source.filter?.length) {
        const shown = value => value.length > 40 ? `${value.slice(0, 39)}…` : value;
        // Several eq on one column are alternatives, so an item without rows is to blame only when all of them have none.
        const together = condition => condition.op === 'eq' ? source.filter.filter(other => other.op === 'eq' && other.column === condition.column) : [condition];
        const empty = source.filter.filter(condition => !selectRows(dataset, together(condition), locale, 'source.filter').length).slice(0, 2).map(({ column, op, value }) => {
            const items = [...new Set(dataset.rows.map(row => row[indexOf(dataset, column, locale)].trim()).filter(Boolean))];
            const list = `${items.slice(0, 10).map(shown).join(', ')}${items.length > 10 ? locale === 'ko' ? ` 외 ${items.length - 10}개` : ` and ${items.length - 10} more` : ''}`;
            return locale === 'ko' ? `${column} ${op} ${JSON.stringify(value)}에 맞는 행이 0개입니다. ${column}의 값: ${list}` : `${column} ${op} ${JSON.stringify(value)} matches 0 rows. Values of ${column}: ${list}`;
        });
        fail(`source.filter에 맞는 행이 없습니다. ${empty.length ? `${empty.join('. ')}. 값 하나에 항목 하나만 쓰고, 항목이 여럿이면 같은 열의 eq 조건을 항목마다 하나씩 주세요.` : '조건을 모두 함께 만족하는 행이 0개입니다.'}`,
            `No row matches source.filter. ${empty.length ? `${empty.join('. ')}. Write one item per value; for several items give one eq condition on the column for each.` : 'No row meets all the conditions together.'}`);
    }
    if (!selected.length || selected.length > 200) fail('source의 결과는 1~200행이어야 합니다. source.filter 또는 source.limit을 고치세요.', 'source must match 1–200 rows. Change source.filter or source.limit.');
    args.series.forEach((entry, i) => {
        if (entry.text !== undefined && entry.text.length !== selected.length) {
            const example = `source:${JSON.stringify({ path: 'data.csv', ...(points ? { x: source.x ?? 'x' } : {}), labels: source.labels ?? 'name' })}`;
            fail(`series[${i}].text의 이름 ${entry.text.length}개가 점 ${selected.length}개와 맞지 않습니다. 열에서 점 이름을 가져오려면 series[].text를 빼고 source.labels에 그 열을 주세요. 예: ${example}. 몇 점에만 이름을 붙이려면 나머지에는 ""를 주세요.`,
                `series[${i}].text has ${entry.text.length} label(s) for ${selected.length} points. To name points from a column, omit series[].text and set source.labels to that column, e.g. ${example}. To name only some points, give "" for the others.`);
        }
    });
    const column = (i, numeric = false) => selected.map(({ row }) => numeric ? number(row[i]) : row[i]);
    const resolved = { ...args };
    delete resolved.source;
    const sourceLabels = labelsIndex === undefined ? undefined : column(labelsIndex);
    if (sourceLabels && !points) resolved.labels = sourceLabels;
    if (needsLabels) {
        try { checkDuplicateLabels(resolved.labels, locale); }
        catch (error) {
            const hint = splitLabelsHint(dataset, args, selectedRows, labelsIndex, role, locale);
            if (!hint) throw error;
            const twice = String(resolved.labels.find((name, i) => resolved.labels.indexOf(name) !== i)).slice(0, 100);
            fail(`범주 이름이 겹칩니다: ${twice}.${hint}`, `Duplicate category name: ${twice}.${hint}`);
        }
    }
    const x = points ? column(xIndex, true) : undefined;
    const pointLabels = points && sourceLabels ? sourceLabels.map(label) : undefined;
    const names = pointLabels && sourceLabels.map(value => value.trim());
    const sortedNames = names && [...names].sort();
    const normalize = (s, max) => { const v = String(s).replace(/\p{Cc}/gu, ' '); return v.length > max ? `${v.slice(0, max - 1)}…` : v; };
    resolved.series = args.series.map(({ column: name, sizeColumn, ...rest }, i) => {
        const { value, size } = seriesIndexes[i];
        if (pointLabels && Array.isArray(rest.text) && rest.text.every(value => typeof value === 'string')) {
            const trimmed = rest.text.map(value => value.trim());
            if (trimmed.length === names.length && [...trimmed].sort().every((name, j) => name === sortedNames[j])) {
                if (trimmed.some((name, j) => name !== names[j])) {
                    const key = `series[${i}].text`;
                    changes.push({ entry: `${key} → source.labels`,
                        ko: `${key}의 이름 순서가 행 순서와 달라 source.labels에서 점 이름을 가져왔습니다`,
                        en: `used point names from source.labels because ${key} listed the same names in a different order` });
                }
                delete rest.text;
            }
        }
        return { ...rest, ...(args.series.length > 1 && rest.name === undefined ? { name: normalize(name, 100) } : {}), values: column(value, true), ...(points ? { x } : {}), ...(size !== undefined ? { size: column(size, true) } : {}), ...(pointLabels && rest.text === undefined ? { text: pointLabels } : {}) };
    });
    const seriesUnits = args.series.map(s => units[s.column] || '');
    for (const secondary of [false, true]) {
        const entries = args.series.filter(s => Boolean(s.secondary) === secondary);
        if (new Set(entries.map(s => units[s.column] || '')).size > 1) fail(`같은 축에 단위가 다른 계열: ${entries.map(s => `${s.column}(${units[s.column] || '단위 없음'})`).join(', ')} — 하나를 secondary로 옮기세요.`, `Series on the same axis have different units: ${entries.map(s => `${s.column}(${units[s.column] || 'no unit'})`).join(', ')}; move one to secondary.`);
    }
    if (args.unit !== undefined) for (const s of args.series) if (units[s.column] && units[s.column] !== args.unit) fail(`unit "${args.unit}"이 열 ${s.column}의 단위 "${units[s.column]}"과 다릅니다. 표시 단위만 바꾸는 환산은 하지 않습니다.`, `unit "${args.unit}" differs from column ${s.column} unit "${units[s.column]}"; units are not converted.`);
    if (args.unit === undefined && new Set(seriesUnits).size === 1 && seriesUnits[0]) resolved.unit = seriesUnits[0];
    const axisTitle = (entries, primary) => {
        const first = entries[0];
        if (entries.length === 1 || points) {
            const unit = units[first.column] || columnUnitText(first.column) || (primary ? args.unit || '' : '');
            const named = entries.length === 1 && typeof first.name === 'string' && first.name.trim();
            return normalize(named ? withAxisUnit(named, unit, locale) : columnAxisTitle(first.column, unit, locale), 100);
        }
        const brackets = entries.map(s => trailingBracket(s.column));
        const sharedBracket = brackets[0] && brackets.every(b => b === brackets[0]) && periodKey(brackets[0]).startsWith('S:') ? brackets[0] : '';
        const suffixes = entries.map(s => s.column.includes('_') ? s.column.slice(s.column.lastIndexOf('_') + 1) : '');
        // A shared ending such as "_2026" or "_Q3" is a period, not a unit.
        const shared = suffixes[0] && suffixes.every(s => s === suffixes[0]) && !/^(?:\d|[QW]\d)/i.test(suffixes[0]) ? suffixes[0] : '';
        const written = [sharedBracket, shared].filter(Boolean);
        const unit = units[first.column] || written.find(text => columnUnitText(`x(${text})`)) || (primary && args.unit) || written[0];
        return normalize(withAxisUnit(locale === 'ko' ? '값' : 'Value', unit, locale), 100);
    };
    if (!['pie', 'donut', 'treemap', 'sunburst', 'radar', 'indicator', 'funnel', 'heatmap'].includes(args.type)) {
        const key = ['barh', 'histogram'].includes(args.type) ? 'x_title' : 'y_title';
        const primary = args.series.filter(s => !s.secondary);
        if (!resolved[key]) resolved[key] = axisTitle(primary.length ? primary : [args.series[0]], primary.length > 0);
        const secondary = args.series.filter(s => s.secondary);
        if (secondary.length && !resolved.y2_title) resolved.y2_title = axisTitle(secondary, false);
        if (['scatter', 'bubble'].includes(args.type) && !resolved.x_title) {
            const xUnit = units[source.x] || columnUnitText(source.x);
            resolved.x_title = normalize(columnAxisTitle(source.x, xUnit, locale), 100);
        }
    }
    const slices = slicesAcross(resolved);
    if (slices) {
        changes.push(slicesChange(resolved.labels[0], slices.labels));
        Object.assign(resolved, slices);
    }
    const plain = readPlainly(resolved, { columns: args.series.map(entry => entry.column), labelColumn });
    // The labels are column names then, and one row is drawn.
    const turned = Boolean(slices) || plain.args.labels !== resolved.labels;
    for (const key of Object.keys(resolved)) if (!Object.hasOwn(plain.args, key)) delete resolved[key];
    Object.assign(resolved, plain.args);
    changes.push(...plain.changes);
    const filter = conditionText(dataset, source.filter, locale);
    const sourceCaption = source.join ? joinedSourceLine(source, selected.length, locale, { filter })
        : normalize(`${locale === 'ko' ? '자료' : 'Source'}: ${source.path}${dataset.table ? ` ${locale === 'ko' ? '표' : 'table'} ${dataset.table.index}` : ''} · ${selected.length}${locale === 'ko' ? '행' : ' rows'}${filter ? ` · ${locale === 'ko' ? '조건' : 'filter'} ${filter}` : ''}`, 200);
    if (args.caption === undefined && ['report', 'print', 'slides'].includes(args.style)) resolved.caption = sourceCaption;
    Object.defineProperties(resolved, {
        sourceCaption: { value: sourceCaption },
        seriesUnits: { value: seriesUnits },
        // The columns of the one row are on the axis then, and all of them are drawn.
        beforeLimit: { value: turned ? resolved.labels.length : selectedRows.length },
        labelColumn: { value: turned ? '' : labelColumn },
        ...(turned ? { drawnRows: { value: 1 } } : {}),
        sortOrder: { value: sortOrder },
        valueSorted: { value: valueSorted },
        normalizedArgs: { value: alias ? ['source.x → source.labels'] : [] },
        argumentChanges: { value: changes }
    });
    if (Object.keys(units).length) Object.defineProperty(resolved, 'sourceUnits', { value: { ...units } });
    return orderHorizontal(resolved, Boolean(source.sort));
}

function orderHorizontal(resolved, ordered) {
    if (resolved.type === 'barh' && ordered) {
        const highlight = resolved.highlight;
        const key = Object.keys(highlight ?? {})[0];
        const rank = highlight?.[key];
        const ranked = resolved.series.length === 1 && Object.keys(highlight ?? {}).length === 1 && ['top', 'bottom'].includes(key) && Number.isInteger(rank) && rank >= 1 && rank <= 50;
        const selectedLabels = () => highlightIndices(highlight, resolved.labels, resolved.series[0].values).map(i => resolved.labels[i]);
        const selected = ranked ? selectedLabels() : [];
        resolved.labels.reverse();
        for (const entry of resolved.series) entry.values.reverse();
        Object.defineProperty(resolved, 'horizontalReversed', { value: true });
        // Keep the original tie-break when reversing the trace and freezing its input.
        if (selected.length && selectedLabels().some(name => !selected.includes(name))) {
            resolved.highlight = { labels: selected };
            Object.defineProperty(resolved, 'originalHighlight', { value: highlight });
        }
    }
    return resolved;
}

const WIDE_CHARACTER = /[\u1100-\u11ff\u2e80-\ua4cf\uac00-\ud7a3\uf900-\ufaff\ufe30-\ufe4f\uff00-\uff60\uffe0-\uffe6]/u;
const captionUnits = text => [...text].reduce((units, character) => units + (WIDE_CHARACTER.test(character) ? 2 : 1), 0);

const MOST_STACKS_TOLD = 8, MOST_SERIES = 12;
/** The other way round each item on the axis is a series, and a chart has only so many. */
const wholesChange = ([axis, split], items) => ({ entry: 'share → of each stack',
    ko: `누적이라서 비율은 ${axis}마다 합이 100%가 되게 계산했습니다${items > MOST_SERIES ? '' : `. ${split}마다 합이 100%인 그래프로 바꾸려면 source.analysis.columns를 ${JSON.stringify([split, axis])} 순서로 주세요`}`,
    en: `stacked, so the shares add up to 100% for each ${axis}${items > MOST_SERIES ? '' : `. For a chart in which each ${split} adds up to 100%, give source.analysis.columns as ${JSON.stringify([split, axis])}`}` });

function resolveMatrixSource(dataset, args, locale) {
    const fail = (ko, en) => { throw edaError(locale, ko, en); };
    const spec = args.source.analysis;
    const isPivot = spec.type === 'pivot';
    const grouped = spec.type === 'summary' && spec.by !== undefined;
    const path = 'source.analysis';
    const types = isPivot || grouped ? ['bar', 'barh', 'line', 'area', 'heatmap'] : ['pie', 'donut', 'bar', 'barh', 'funnel', 'treemap', 'indicator'];
    if (!types.includes(args.type)) fail(
        `${path}.type ${spec.type}: 차트 유형은 ${types.join(', ')} 중 하나여야 합니다.`,
        `${path}.type ${spec.type}: chart type must be one of ${types.join(', ')}.`);
    const fields = matrixFields(spec, args.type);
    const groupCategories = grouped && spec.columns?.length === 1 && args.type !== 'heatmap';
    if (args.series.length !== 1 || !fields.includes(args.series[0].column)) {
        const example = analysisSourceExample(args, locale).text;
        fail(`series: ${spec.type}에는 column이 ${fields.join(' 또는 ')}인 계열 하나를 주세요. 예: ${example}`,
            `series: ${spec.type} needs one series with column ${fields.join(' or ')}. Example: ${example}`);
    }
    const { column, ...entry } = args.series[0];
    let result, labels, series, unit, stackedChange, stacks;
    if (isPivot || grouped) {
        result = analyzeSource(dataset, spec, locale, args.type, path);
        ({ labels, series } = result.chart);
        if (!labels.length) fail(
            `${path}.filter: 피벗에 범주가 없습니다. x와 계열 열이 비어 있지 않은 행을 고르세요.`,
            `${path}.filter: pivot returned no categories. Select rows with nonblank x and series columns.`);
        if (grouped) {
            checkDuplicateLabels(labels, locale);
            checkDuplicateLabels(series.map(entry => entry.name), locale);
        }
        unit = column === 'share' ? '%' : result.unit ?? '';
        // Parts on top of each other add up to a whole, so their shares are of the bar. Shares of different wholes add up to nothing.
        const wholes = isPivot && column === 'share' && args.stacked === true ? labels.map((_, i) => sumOf(series.map(item => item.values[i]))) : null;
        series = series.map(({ name, values, shares }) => ({ ...entry, name, values: column === 'share' ? (wholes ? values.map((value, i) => value / wholes[i]) : shares).map(value => value * 100) : values, quantity: column }));
        if (wholes) {
            stackedChange = wholesChange(spec.columns, labels.length);
            // What is said of such a chart is said of each bar with its parts, which is the same count with the columns the other way round.
            if (labels.length <= MOST_STACKS_TOLD) stacks = analyzeSource(dataset, { ...spec, columns: [spec.columns[1], spec.columns[0]] }, locale, 'heatmap', path);
        }
    } else {
        const min = args.type === 'indicator' ? 1 : 2;
        const max = args.type === 'indicator' ? 1 : ['bar', 'barh'].includes(args.type) ? 20 : 8;
        if (!Array.isArray(spec.columns) || spec.columns.length < min || spec.columns.length > max || spec.columns.some(name => typeof name !== 'string') || new Set(spec.columns).size !== spec.columns.length) {
            const count = min === max ? min : `${min}–${max}`;
            const example = JSON.stringify(dataset.headers.slice(0, min));
            fail(`${path}.columns: summary에 서로 다른 열 이름을 ${count}개 주세요. 예: ${example}`,
                `${path}.columns: summary needs ${count} distinct columns. Example: ${example}`);
        }
        if (spec.function !== undefined) chartReduction(spec, undefined, path, locale);
        const stats = analyzeSource(dataset, spec, locale, undefined, path);
        if (stats.unitMismatch) fail(
            `${path}.columns: summary 열의 단위가 다릅니다(${stats.unitMismatch.join(', ')}). 같은 단위의 열을 고르세요.`,
            `${path}.columns: summary columns have different units (${stats.unitMismatch.join(', ')}). Select columns with the same unit.`);
        const sourceUnit = stats.unit ?? stats.units?.[spec.columns[0]] ?? '';
        const fn = chartReduction(spec, sourceUnit, path, locale);
        const values = (stats.perColumn?.map(item => item.statistics) ?? [stats.statistics]).map(row => row[fn] ?? null);
        let shares;
        if (column === 'share') {
            const total = sumOf(values);
            if (values.some(value => value < 0) || !Number.isFinite(total) || total <= 0) fail(
                'series[0].column share는 음수가 없고 합계가 양수인 summary 값에만 쓸 수 있습니다. column을 value로 바꾸세요.',
                'series[0].column share needs nonnegative summary values with a positive total. Use column value instead.');
            shares = values.map(value => value === null ? null : value / total);
        }
        const prefix = commonLabelPrefix(spec.columns);
        labels = spec.columns.map(name => label(name.slice(prefix.length)));
        series = [{ ...entry, ...(args.type === 'indicator' ? { name: entry.name ?? labels[0] } : {}), quantity: column, values: shares ? shares.map(value => value === null ? null : value * 100) : values }];
        unit = column === 'share' ? '%' : fn === 'count' ? '' : sourceUnit;
        result = { type: 'summary', columns: spec.columns, function: fn, filteredRows: stats.filteredRows ?? stats.totalRows, filter: spec.filter, ...(prefix ? { labelPrefix: prefix } : {}) };
    }
    if (unit && args.unit !== undefined && args.unit !== unit) fail(
        `unit ${args.unit}은 원자료 단위 ${unit}와 다릅니다. 원자료 단위를 쓰세요.`,
        `unit ${args.unit} differs from ${unit}; use the source unit.`);
    const resolved = { ...args, series, ...(args.type === 'indicator' ? {} : { labels: [...labels] }) };
    if (result.labelPrefix && Array.isArray(args.highlight?.labels)) {
        const original = new Map(spec.columns.map((name, i) => [name, labels[i]]));
        resolved.highlight = { ...args.highlight, labels: args.highlight.labels.map(name => labels.includes(name) ? name : original.get(name) ?? name) };
    }
    if (['mean', 'median'].includes(result.function)) resolved.averaged = true;
    delete resolved.source;
    if (args.type === 'treemap') resolved.parents = labels.map(() => '');
    if (unit && args.unit === undefined) resolved.unit = unit;
    if ((isPivot && args.type !== 'heatmap') || groupCategories) {
        const horizontal = args.type === 'barh';
        const category = groupCategories ? spec.by : spec.columns[0];
        const rawColumn = column !== 'share' && result.function !== 'count';
        const value = column === 'share' ? (locale === 'ko' ? '집단 안 비율' : 'Share within group')
            : groupCategories ? spec.columns[0] : result.function === 'count' ? (locale === 'ko' ? '건수' : 'Count') : spec.columns[2];
        const valueUnit = rawColumn ? (unit || columnUnitText(value) || args.unit || '') : unit;
        resolved[horizontal ? 'y_title' : 'x_title'] ??= label(category);
        resolved[horizontal ? 'x_title' : 'y_title'] ??= label(rawColumn ? columnAxisTitle(value, valueUnit, locale) : withAxisUnit(value, valueUnit, locale));
    }
    const conditions = conditionText(dataset, spec.filter, locale);
    const filter = conditions ? ` · ${locale === 'ko' ? '조건' : 'filter'} ${conditions}` : '';
    const table = dataset.table ? ` ${locale === 'ko' ? '표' : 'table'} ${dataset.table.index}` : '';
    const head = `${locale === 'ko' ? '자료' : 'Source'}: ${args.source.path}${table}`;
    const base = { type: spec.type, columns: spec.columns, ...(grouped ? { by: spec.by } : {}), function: result.function };
    const namedAnalysis = ` · ${formatAnalysis(base, locale)}`;
    const named = `${namedAnalysis}${filter}`;
    // A list of summary columns may exceed the width of an unwrapped caption. Use a count
    // in that case and keep the measure name for a single-column summary.
    const useCount = spec.type === 'summary' && !groupCategories && captionUnits(head + named) > 96;
    const analysis = useCount ? ` · ${formatAnalysis({ ...base, countColumns: true }, locale)}` : namedAnalysis;
    const short = `${analysis}${filter}`;
    let sourceCaption = head + short;
    if (spec.type === 'summary' && sourceCaption.length > 200) sourceCaption = `${head.slice(0, Math.max(0, 199 - short.length))}…${short}`;
    sourceCaption = args.source.join
        ? joinedSourceLine(args.source, result.filteredRows ?? result.totalRows, locale, { detail: analysis, filter: conditions })
        : sourceCaption.replace(/\p{Cc}/gu, ' ').slice(0, 200);
    if (args.caption === undefined && ['report', 'print', 'slides'].includes(args.style)) resolved.caption = sourceCaption;
    Object.defineProperties(resolved, {
        sourceCaption: { value: sourceCaption },
        analysisResult: { value: result },
        calculatedValues: { value: true },
        argumentChanges: { value: stackedChange ? [stackedChange] : [] },
        ...(stacks ? { stacks: { value: stacks } } : {}),
        labelColumn: { value: groupCategories ? spec.by : isPivot ? spec.columns[0] : '' }
    });
    return resolved;
}

function resolveAnalysisSource(dataset, args, locale) {
    const fail = (ko, en) => { throw new Error(locale === 'ko' ? ko : en); };
    const spec = args.source.analysis;
    if (['summary', 'pivot'].includes(spec?.type)) return resolveMatrixSource(dataset, args, locale);
    if (!spec || !['aggregate', 'compare'].includes(spec.type)) fail('source.analysis.type은 aggregate, compare, summary, pivot 중 하나여야 합니다.', 'source.analysis.type must be aggregate, compare, summary or pivot.');
    if (!['bar', 'barh', 'line', 'area', 'combo', 'pie', 'donut', 'funnel', 'radar', 'heatmap', 'waterfall'].includes(args.type)) fail('이 차트 유형에는 source.analysis를 쓸 수 없습니다.', 'This chart type does not support source.analysis.');
    const chartDetails = { sidesOnly: args.type !== 'barh' && args.series.every(s => ['base', 'target'].includes(s.column)) };
    const result = analyzeSource(dataset, spec, locale, args.type, 'analysis', false, chartDetails);
    if (result.mode === 'period' && chartDetails.shareReason && args.series.some(s => compareShareFields.includes(s.column))) throw edaError(locale, ...chartDetails.shareReason);
    if (!result.groups.length) fail('분석 결과에 그룹이 없습니다.', 'The analysis returned no groups.');
    const labels = result.groups.map(g => g.group);
    checkDuplicateLabels(labels, locale);
    const fields = result.type === 'aggregate' ? (['sum', 'count'].includes(result.function) ? ['value', 'share'] : ['value'])
        : result.mode === 'period' ? ['base', 'target', 'difference', 'rate', ...(result.shareTotals ? compareShareFields : [])] : ['value', 'reference', 'difference', 'ratio'];
    if (args.series.some(s => !fields.includes(s.column))) {
        const example = analysisSourceExample(args, locale, fields).text, meanings = fieldMeanings(fields, spec, locale);
        fail(`series[].column은 결과 필드 중 하나여야 합니다: ${meanings}. 예: ${example}`,
            `series[].column must be one of the result fields: ${meanings}. Example: ${example}`);
    }
    if (args.type === 'waterfall' && (result.mode !== 'period' || result.function !== 'sum' || ['%', '%p', 'pp'].includes(result.unit) || result.truncated || args.series.length !== 1 || args.series[0].column !== 'difference' || Object.hasOwn(args, 'measure'))) fail('waterfall은 더할 수 있는 증감(합계 기준, 잘리지 않은 결과)에만 씁니다. 평균이나 비율의 변화는 barh로 그리세요.', 'Use waterfall only for additive changes (sum, untruncated results). Use barh for changes in averages or ratios.');
    const percentFields = ['share', 'rate', 'ratio', 'base_share', 'target_share'];
    const unitFor = field => percentFields.includes(field) ? '%' : field === 'share_change' || (field === 'difference' && result.unit === '%') ? '%p' : result.function === 'count' ? '' : result.unit || '';
    const names = { value: result.type === 'aggregate' && result.function === 'count' ? (locale === 'ko' ? '건수' : 'Count') : spec.columns[1] || spec.columns[0], base: spec.period?.base, target: spec.period?.target, difference: locale === 'ko' ? '증감' : 'Change', rate: locale === 'ko' ? '증감률' : 'Change rate', ratio: locale === 'ko' ? '기준 대비' : 'Ratio to reference', reference: spec.columns[2], share: locale === 'ko' ? '비중' : 'Share' };
    if (result.shareTotals) Object.assign(names, {
        base_share: `${spec.period.base} ${locale === 'ko' ? '비중' : 'share'}`,
        target_share: `${spec.period.target} ${locale === 'ko' ? '비중' : 'share'}`,
        share_change: locale === 'ko' ? '비중 변화' : 'Share change'
    });
    const normalize = (v, max) => { const s = String(v).replace(/\p{Cc}/gu, ' '); return s.length > max ? `${s.slice(0, max - 1)}…` : s; };
    const units = Object.fromEntries(fields.map(f => [f, unitFor(f)]));
    for (const secondary of [false, true]) {
        const entries = args.series.filter(s => Boolean(s.secondary) === secondary);
        if (new Set(entries.map(s => units[s.column])).size > 1) fail(`같은 축에 단위가 다른 계열: ${entries.map(s => `${s.column}(${units[s.column] || '단위 없음'})`).join(', ')} — 하나를 secondary로 옮기세요.`, `Series on the same axis have different units: ${entries.map(s => `${s.column}(${units[s.column] || 'no unit'})`).join(', ')}; move one to secondary.`);
    }
    for (const s of args.series) if (args.unit !== undefined && units[s.column] && args.unit !== units[s.column]) fail(`unit이 ${s.column}의 단위와 다릅니다.`, `unit differs from ${s.column} unit; units are not converted.`);
    const quantityFor = field => ({ base_share: 'share', target_share: 'share', share_change: 'difference' })[field]
        ?? (['share', 'rate', 'ratio', 'difference'].includes(field) ? field : 'value');
    const resolved = { ...args, labels, series: args.series.map(({ column, ...rest }) => ({ ...rest, name: rest.name ?? normalize(names[column], 100), quantity: quantityFor(column), values: result.groups.map(g => g[column] === null ? null : percentFields.includes(column) || column === 'share_change' ? g[column] * 100 : g[column]) })) };
    if (['mean', 'median'].includes(result.function)) resolved.averaged = true;
    delete resolved.source;
    const seriesUnits = args.series.map(s => units[s.column]);
    if (args.unit === undefined && new Set(seriesUnits).size === 1 && seriesUnits[0]) resolved.unit = seriesUnits[0];
    const periodValue = chartDetails.wide ? (locale === 'ko' ? '값' : 'Value') : names.value;
    const axis = (entries, primary) => {
        const s = entries[0];
        const isColumnField = (s.column === 'value' && !(result.type === 'aggregate' && result.function === 'count'))
            || s.column === 'reference'
            || (['base', 'target'].includes(s.column) && !chartDetails.wide);
        const raw = ['base', 'target'].includes(s.column) ? periodValue : names[s.column];
        if (!isColumnField) return normalize(withAxisUnit(raw, units[s.column], locale), 100);
        const unit = units[s.column] || columnUnitText(raw) || (primary ? args.unit || '' : '');
        const named = entries.length === 1 && typeof s.name === 'string' && s.name.trim();
        return normalize(named ? withAxisUnit(named, unit, locale) : columnAxisTitle(raw, unit, locale), 100);
    };
    if (!['pie', 'donut', 'radar', 'funnel', 'heatmap'].includes(args.type)) {
        const key = args.type === 'barh' ? 'x_title' : 'y_title';
        const primary = args.series.filter(s => !s.secondary);
        if (!resolved[key]) resolved[key] = axis(primary.length ? primary : [args.series[0]], primary.length > 0);
        const secondary = args.series.filter(s => s.secondary);
        if (secondary.length && !resolved.y2_title) resolved.y2_title = axis(secondary, false);
    }
    const summary = formatAnalysis({
        type: result.type,
        columns: result.columns,
        function: result.function,
        ...(result.period ? { period: result.period } : {}),
        ...(chartDetails.wide ? { wide: true } : {})
    }, locale);
    const filter = conditionText(dataset, spec.filter, locale);
    const sourceCaption = args.source.join
        ? joinedSourceLine(args.source, result.filteredRows ?? result.totalRows, locale, { detail: ` · ${summary}`, filter })
        : normalize(`${locale === 'ko' ? '자료' : 'Source'}: ${args.source.path}${dataset.table ? ` ${locale === 'ko' ? '표' : 'table'} ${dataset.table.index}` : ''} · ${result.filteredRows ?? result.totalRows}${locale === 'ko' ? '행' : ' rows'}${filter ? ` · ${locale === 'ko' ? '조건' : 'filter'} ${filter}` : ''} · ${summary}`, 200);
    if (args.caption === undefined && ['report', 'print', 'slides'].includes(args.style)) resolved.caption = sourceCaption;
    Object.defineProperties(resolved, {
        sourceCaption: { value: sourceCaption },
        seriesUnits: { value: seriesUnits },
        seriesFields: { value: args.series.map(s => s.column) },
        callerSeriesNames: { value: args.series.map(s => Boolean(s.name)) },
        analysisResult: { value: result },
        calculatedValues: { value: true },
        sourceUnits: { value: Object.fromEntries(args.series.map(s => [s.column, units[s.column]])) }
    });
    return resolved;
}

function summaryLabelCandidates(fullDataset, describedCol) {
    const periods = [], categories = [], identifiers = [];
    for (const [i, info] of inspectColumns(fullDataset, { amounts: [describedCol] }).entries()) {
        if (info.name === describedCol) continue;
        if (info.role === 'period') periods.push(i);
        else if (info.role === 'category') (info.isIdentifier ? identifiers : categories).push(i);
    }
    return [...periods, ...categories, ...identifiers];
}

function summaryExtremes(parsed, selected, headers, labelCandidates) {
    let minVal = Infinity, maxVal = -Infinity;
    let minIdx = -1, maxIdx = -1;
    let minCount = 0, maxCount = 0;
    for (let i = 0; i < parsed.length; i++) {
        const v = parsed[i];
        if (v === null) continue;
        if (minIdx === -1 || v < minVal) { minVal = v; minIdx = i; minCount = 1; }
        else if (v === minVal) minCount++;
        if (maxIdx === -1 || v > maxVal) { maxVal = v; maxIdx = i; maxCount = 1; }
        else if (v === maxVal) maxCount++;
    }
    if (minIdx === -1) return {};
    const describe = (idx, count) => {
        const item = selected[idx];
        const entry = { rowNumber: item.rowNumber };
        if (item.line !== undefined) entry.line = item.line;
        for (const c of labelCandidates) {
            const value = label(item.row[c]).trim();
            if (value) { entry.label = { column: headers[c], value }; break; }
        }
        if (count >= 2) entry.tiedRows = count;
        return entry;
    };
    return { minAt: describe(minIdx, minCount), maxAt: describe(maxIdx, maxCount) };
}

function analyzeSelected(dataset, spec, locale, { selected, fullDataset = dataset, forChart = false, meanForPercent = false, path = 'analysis', chartDetails } = {}) {
    if (spec.type === 'compare') return compare(dataset, spec, locale, meanForPercent, chartDetails);
    if (spec.type === 'aggregate') {
        if (!Array.isArray(spec.columns) || spec.columns.length < 1 || spec.columns.length > 2 || spec.columns.some(c => typeof c !== 'string')) throw new Error('aggregate needs [group column, value column].');
        if (spec.method !== undefined || spec.bins !== undefined) throw new Error('method and bins do not apply to aggregate.');
        return aggregate(dataset, spec, locale, forChart, meanForPercent);
    }
    if ((spec.type !== 'summary' && spec.function !== undefined) || spec.sort !== undefined || spec.limit !== undefined) throw new Error('function, sort and limit apply only to aggregate.');
    const cols = spec.columns;
    if (!Array.isArray(cols) || (spec.type === 'summary' ? cols.length < 1 || cols.length > 20 : cols.length !== (spec.type === 'correlation' ? 2 : 1)) || cols.some(c => typeof c !== 'string')) throw new Error('summary needs one to twenty columns; histogram needs one; correlation needs two.');
    if (spec.method !== undefined && (spec.type !== 'correlation' || spec.method !== 'pearson')) throw edaError(locale,
        'correlation method는 pearson만 지원합니다.',
        'Only Pearson correlation is supported.');
    if (spec.bins !== undefined && (spec.type !== 'histogram' || !Number.isInteger(spec.bins) || spec.bins < 1 || spec.bins > 50)) throw edaError(locale,
        'histogram bins는 1~50의 정수여야 합니다.',
        'Histogram bins must be an integer from 1 to 50.');
    const indexes = cols.map(c => indexOf(dataset, c, locale));
    const facts = indexes.map((index, i) => checkedFacts(dataset.rows, index, cols[i], locale));
    if (spec.type === 'summary') rejectTextSummary(spec, facts, dataset.rows.length, locale, path);
    if (spec.type === 'summary' && cols.length > 1) {
        const rowItems = selected ?? dataset.rows.map((row, i) => ({ row, rowNumber: i + 1, ...(dataset.lines ? { line: dataset.lines[i] } : {}) }));
        const perColumn = indexes.map((index, i) => {
            const values = facts[i].parsed.filter(value => value !== null);
            const statistics = summary(values);
            if (values.length) { const sum = sumOf(values); statistics.sum = Number.isFinite(sum) ? sum : null; }
            Object.assign(statistics, summaryExtremes(facts[i].parsed, rowItems, fullDataset.headers, summaryLabelCandidates(fullDataset, cols[i])));
            return { column: cols[i], excludedRows: dataset.rows.length - values.length, statistics };
        });
        const total = sumOf(perColumn.map(entry => entry.statistics.sum === null ? Infinity : entry.statistics.sum ?? 0));
        const mismatch = new Set(facts.map(f => f.units[0] || '')).size > 1;
        const sumTotal = !mismatch && Number.isFinite(total) ? total : null;
        const shares = mismatch ? null : perColumn.map(({ column, statistics }) => {
            const sum = statistics.sum === undefined ? 0 : statistics.sum;
            const share = sum !== null && sumTotal !== null && sumTotal !== 0 ? sum / sumTotal : null;
            return { column, sum, share: Number.isFinite(share) && share !== null ? share : null };
        });
        const units = Object.fromEntries(cols.flatMap((name, i) => facts[i].units[0] ? [[name, facts[i].units[0]]] : []));
        const notes = summaryNotes(dataset, locale, dataset.rows.filter((_, i) => facts.some(column => column.parsed[i] !== null)));
        const fn = spec.function ?? defaultReduction(facts[0].units[0] ?? '');
        const values = perColumn.map(item => item.statistics[fn] ?? null);
        // Same unit: rank the columns by the reducer that build_chart would chart (function or the unit default).
        const ranked = !mismatch && AGGREGATE_FUNCTIONS.includes(fn) ? (() => {
            const displayUnit = fn === 'count' ? '' : (facts[0].units[0] ?? '');
            const averaged = ['mean', 'median'].includes(fn);
            const strings = displayGroup(values, { rawValues: averaged ? [] : values, averaged, unit: displayUnit }).strings;
            const { ranks, ranking, top } = rankColumns(cols, values, strings);
            return { rankedBy: fn, ranking, ranks, top };
        })() : {};
        const labelPrefix = commonLabelPrefix(cols);
        const chart = labelPrefix && !mismatch && values.some(Number.isFinite)
            ? { labelPrefix, chart: { labels: cols.map(name => label(name.slice(labelPrefix.length))), series: [{ values }] } } : {};
        return { type: 'summary', columns: cols, totalRows: dataset.rows.length, perColumn, sumTotal, shareOf: 'sum of the listed columns', shares, ...ranked, ...chart, ...(Object.keys(units).length ? { units } : {}), ...(mismatch ? { unitMismatch: cols.map((name, i) => `${name}(${facts[i].units[0] || (locale === 'ko' ? '단위 없음' : 'no unit')})`) } : {}), ...(notes.length ? { notes } : {}) };
    }
    let excluded = 0;
    const pairs = [];
    for (const row of dataset.rows) {
        const nums = indexes.map(i => number(row[i]));
        if (nums.some(n => n === null)) excluded++; else pairs.push(nums);
    }
    if (spec.type === 'summary') {
        const rowItems = selected ?? dataset.rows.map((row, i) => ({ row, rowNumber: i + 1, ...(dataset.lines ? { line: dataset.lines[i] } : {}) }));
        const values = pairs.map(p => p[0]);
        const statistics = summary(values);
        if (values.length) { const sum = sumOf(values); statistics.sum = Number.isFinite(sum) ? sum : null; }
        Object.assign(statistics, summaryExtremes(facts[0].parsed, rowItems, fullDataset.headers, summaryLabelCandidates(fullDataset, cols[0])));
        const notes = summaryNotes(dataset, locale, dataset.rows.filter((_, i) => facts[0].parsed[i] !== null));
        return { type: 'summary', columns: cols, totalRows: dataset.rows.length, excludedRows: excluded, statistics, ...(facts[0].units[0] ? { unit: facts[0].units[0] } : {}), ...(notes.length ? { notes } : {}) };
    }
    if (spec.type === 'histogram') {
        const values = pairs.map(p => p[0]);
        const base = { type: 'histogram', columns: cols, totalRows: dataset.rows.length, validRows: values.length, excludedRows: excluded, bins: [] };
        if (!values.length) return base;
        let min = Infinity, max = -Infinity;
        for (const v of values) { min = Math.min(min, v); max = Math.max(max, v); }
        if (min === max) { base.bins.push({ lower: min, upper: max, count: values.length }); return base; }
        const count = spec.bins || 10;
        // Weighted interpolation avoids overflow for ranges crossing zero.
        const edge = i => min * (1 - i / count) + max * (i / count);
        base.bins = Array.from({ length: count }, (_, i) => ({ lower: edge(i), upper: edge(i + 1), count: 0 }));
        for (const v of values) {
            let i = 0;
            while (i < count - 1 && v >= base.bins[i].upper) i++;
            base.bins[i].count++;
        }
        return base;
    }
    let mx = 0, my = 0, sx = 0, sy = 0, co = 0;
    pairs.forEach(([x, y], i) => { const dx = x - mx, dy = y - my; mx += dx / (i + 1); my += dy / (i + 1); sx += dx * (x - mx); sy += dy * (y - my); co += dx * (y - my); });
    const r = co / Math.sqrt(sx * sy);
    return { type: 'correlation', columns: cols, method: 'pearson', totalRows: dataset.rows.length, validPairs: pairs.length, excludedRows: excluded, correlation: pairs.length >= 2 && sx > 0 && sy > 0 && Number.isFinite(r) ? Math.max(-1, Math.min(1, r)) : null };
}
