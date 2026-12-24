import { parseCell } from './eda.js';

const HANGUL = /[가-힣]/;
const EXCLUDED_TYPES = new Set(['scatter', 'bubble', 'histogram', 'box', 'violin']);
const NO_AXIS_TYPES = new Set(['pie', 'donut', 'treemap', 'sunburst', 'radar', 'indicator']);
const COMPARE_UNIT_FIELDS = new Set(['base', 'target', 'value', 'reference', 'difference']);

const CURRENCY_TOKENS = [
    [/미국\s*달러/, 'USD'],
    [/미\s*달러/, 'USD'],
    [/달러/, 'USD'],
    [/불/, 'USD'],
    [/us\s*dollars?/, 'USD'],
    [/dollars?/, 'USD'],
    [/us\s*\$/, 'USD'],
    [/usd/, 'USD'],
    [/\$/, 'USD'],
    [/원/, 'KRW'],
    [/krw/, 'KRW'],
    [/won/, 'KRW'],
    [/₩/, 'KRW']
];

const SCALE_TOKENS = [
    [/천\s*억/, 1e11],
    [/백\s*억/, 1e10],
    [/십\s*억/, 1e9],
    [/천\s*만/, 1e7],
    [/백\s*만/, 1e6],
    [/십\s*만/, 1e5],
    [/조/, 1e12],
    [/억/, 1e8],
    [/만/, 1e4],
    [/천/, 1e3],
    [/trillion/, 1e12],
    [/billion/, 1e9],
    [/million/, 1e6],
    [/thousand/, 1e3],
    [/tn/, 1e12],
    [/bn/, 1e9],
    [/mn/, 1e6],
    [/mil/, 1e6],
    [/k/, 1e3]
];

const CUR_PATTERN = CURRENCY_TOKENS.map(([pattern]) => pattern.source).join('|');
const SCALE_PATTERN = SCALE_TOKENS.map(([pattern]) => pattern.source).join('|');
const NUM_PATTERN = '(?:\\d{1,3}(?:,\\d{3})+|\\d+)(?:\\.\\d+)?';
const MONEY_UNIT_RE = new RegExp(
    `^\\s*(?:(${CUR_PATTERN})\\s*)?(?:(${NUM_PATTERN})\\s*)?(?:(${SCALE_PATTERN})\\s*)?(?:(${CUR_PATTERN})\\s*)?$`,
    'i'
);

const CURRENCY_MATCHERS = CURRENCY_TOKENS.map(([pattern, code]) => [new RegExp(`^(?:${pattern.source})$`, 'i'), code]);
const SCALE_MATCHERS = SCALE_TOKENS.map(([pattern, factor]) => [new RegExp(`^(?:${pattern.source})$`, 'i'), factor]);

const KO_SCALES = [
    [1e12, '조'], [1e11, '천억'], [1e10, '백억'], [1e9, '십억'], [1e8, '억'],
    [1e7, '천만'], [1e6, '백만'], [1e5, '십만'], [1e4, '만'], [1e3, '천'], [1, '']
];
const KO_BASE_SCALES = [
    [1e12, '조'], [1e8, '억'], [1e4, '만'], [1e3, '천'], [1, '']
];
const EN_SCALES = [
    [1e12, 'trillion'], [1e9, 'billion'], [1e6, 'million'], [1e3, 'thousand'], [1, '']
];

const TRAILING_BRACKET_RE = /(?:\(([^()]+)\)|\[([^[\]]+)\]|（([^（）]+)）|［([^［］]+)］)$/;
const ALL_BRACKETS_RE = /\(([^()]+)\)|\[([^[\]]+)\]|（([^（）]+)）|［([^［］]+)］/g;
const UNIT_PREFIX_RE = /^(?:단위|unit)\s*[:：]\s*(.+)$/i;
const UNIT_AFTER_RE = /(?:단위|unit)\s*[:：]\s*([^\n]+)$/i;

function sameFactor(a, b) {
    return Math.abs(a - b) <= Math.max(Math.abs(a), Math.abs(b), 1) * 1e-9;
}

function lookupCurrency(token) {
    if (!token) return null;
    for (const [re, code] of CURRENCY_MATCHERS) {
        if (re.test(token)) return code;
    }
    return null;
}

function lookupScale(token) {
    if (!token) return 1;
    for (const [re, factor] of SCALE_MATCHERS) {
        if (re.test(token)) return factor;
    }
    return null;
}

function parseMoneyUnit(text) {
    if (typeof text !== 'string') return null;
    const trimmed = text.trim();
    if (!trimmed) return null;
    const match = MONEY_UNIT_RE.exec(trimmed);
    if (!match) return null;
    const [, c1, numText, scaleText, c2] = match;
    const cur1 = lookupCurrency(c1);
    const cur2 = lookupCurrency(c2);
    if (!cur1 && !cur2) return null;
    if (cur1 && cur2 && cur1 !== cur2) return null;
    const scale = lookupScale(scaleText);
    if (scale === null) return null;
    const coeff = numText ? Number(numText.replace(/,/g, '')) : 1;
    if (!Number.isFinite(coeff) || coeff <= 0) return null;
    const factor = Number((coeff * scale).toPrecision(12));
    if (!Number.isFinite(factor) || factor <= 0) return null;
    return {
        factor,
        currency: cur1 || cur2,
        hangul: HANGUL.test(trimmed),
        scale,
        counted: Boolean(numText)
    };
}

export function readMoneyUnit(text) {
    const parsed = parseMoneyUnit(text);
    if (!parsed) return null;
    return { factor: parsed.factor, currency: parsed.currency, hangul: parsed.hangul };
}

function bracketContent(match) {
    return (match[1] ?? match[2] ?? match[3] ?? match[4] ?? '').trim();
}

function columnUnitSuffixes(name) {
    if (typeof name !== 'string') return [];
    const trimmed = name.trim();
    const suffixes = [];
    const bracket = TRAILING_BRACKET_RE.exec(trimmed);
    if (bracket) suffixes.push(bracketContent(bracket));
    const underscore = trimmed.lastIndexOf('_');
    if (underscore >= 0) suffixes.push(trimmed.slice(underscore + 1).trim());
    return suffixes;
}

export function columnMoneyUnit(name) {
    for (const text of columnUnitSuffixes(name)) {
        const unit = readMoneyUnit(text);
        if (unit) return { ...unit, text };
    }
    return null;
}

function moneyDetail(candidate, labelled = false) {
    const text = candidate.trim();
    const parsed = parseMoneyUnit(text);
    return parsed ? { ...parsed, text, labelled } : null;
}

function bracketMoneyDetail(text) {
    const brackets = [...text.matchAll(ALL_BRACKETS_RE)];
    for (let i = brackets.length - 1; i >= 0; i--) {
        const inner = bracketContent(brackets[i]);
        const prefixed = UNIT_PREFIX_RE.exec(inner);
        const found = prefixed ? moneyDetail(prefixed[1], true) : moneyDetail(inner);
        if (found) return found;
    }
    return null;
}

function labelledMoneyDetail(text) {
    const after = UNIT_AFTER_RE.exec(text);
    return after && moneyDetail(after[1], true);
}

function titleMoneyDetail(title) {
    if (typeof title !== 'string') return null;
    const trimmed = title.trim();
    if (!trimmed) return null;
    const bracket = bracketMoneyDetail(trimmed);
    if (bracket) return bracket;
    const comma = [...trimmed.matchAll(/(?<!\d),|,(?!\d{3}(?!\d))|，/g)].at(-1)?.index ?? -1;
    if (comma >= 0) {
        const found = moneyDetail(trimmed.slice(comma + 1));
        if (found) return found;
    }
    return moneyDetail(trimmed) ?? labelledMoneyDetail(trimmed);
}

// In a title, a caption or a name, a number makes an amount and a bare currency only names the currency.
function textMoneyDetail(text) {
    if (typeof text !== 'string') return null;
    const detail = bracketMoneyDetail(text) ?? labelledMoneyDetail(text);
    return detail && (detail.labelled || !detail.counted && detail.scale !== 1) ? detail : null;
}

export function titleMoneyUnit(title) {
    const detail = titleMoneyDetail(title);
    if (!detail) return null;
    return { factor: detail.factor, currency: detail.currency, hangul: detail.hangul, text: detail.text };
}

function isKnownEdaUnit(text) {
    if (!text || readMoneyUnit(text)) return false;
    return Boolean(parseCell(`1 ${text}`)?.unit || parseCell(`${text} 1`)?.unit);
}

function hasOtherUnitSuffix(name) {
    return columnUnitSuffixes(name).some(isKnownEdaUnit);
}

// The unit a column name states, as comparable text. One letter, as in Line (B), names the column.
export function columnStatedUnit(name) {
    const money = columnMoneyUnit(name);
    if (money) return `${money.currency}:${money.factor}`;
    return columnUnitSuffixes(name).find(text => !/^[a-z]$/i.test(text) && isKnownEdaUnit(text));
}

function tableMoneyUnit(headers, excludeNames) {
    let found = null;
    for (const header of headers) {
        if (excludeNames.has(header)) continue;
        const unit = columnMoneyUnit(header);
        if (!unit) continue;
        if (!found) {
            found = { column: header, unit };
        }
        else if (found.unit.currency !== unit.currency || !sameFactor(found.unit.factor, unit.factor)) {
            return null;
        }
    }
    return found;
}

function columnOrigin(dataset, column) {
    return dataset.columnOrigins?.[dataset.headers.indexOf(column)] ?? { column, headers: dataset.headers ?? [] };
}

function resolveColumnMoneyUnit(name, dataset, cellUnit) {
    const { column: columnName, headers } = columnOrigin(dataset, name);
    if (cellUnit) {
        const parsed = readMoneyUnit(cellUnit);
        return parsed ? { column: columnName, unit: parsed, fromOther: false } : null;
    }
    const own = columnMoneyUnit(columnName);
    if (own) return { column: columnName, unit: own, fromOther: false };
    if (hasOtherUnitSuffix(columnName)) return null;
    const other = tableMoneyUnit(headers, new Set([columnName]));
    if (!other) return null;
    return { column: other.column, unit: other.unit, fromOther: true };
}

function resolveWideCompareMoneyUnit(valueCols, dataset, cellUnit) {
    if (cellUnit) {
        const parsed = readMoneyUnit(cellUnit);
        return parsed ? { column: columnOrigin(dataset, valueCols[0]).column, unit: parsed, fromOther: false } : null;
    }
    const byTable = new Map();
    for (const name of valueCols) {
        const { column, headers } = columnOrigin(dataset, name);
        if (!byTable.has(headers)) byTable.set(headers, []);
        byTable.get(headers).push(column);
    }
    let found = null;
    for (const [headers, columns] of byTable) {
        const stated = [];
        for (const column of columns) {
            const unit = columnMoneyUnit(column);
            if (unit) stated.push({ column, unit, fromOther: false });
            else if (hasOtherUnitSuffix(column)) return null;
        }
        const other = stated.length ? null : tableMoneyUnit(headers, new Set(columns));
        for (const candidate of other ? [{ ...other, fromOther: true }] : stated) {
            if (found && (found.unit.currency !== candidate.unit.currency || !sameFactor(found.unit.factor, candidate.unit.factor))) return null;
            if (!found || found.fromOther && !candidate.fromOther) found = candidate;
        }
    }
    return found;
}

function significantDigits(value) {
    if (!Number.isFinite(value) || value === 0) return 1;
    const [coeff] = Math.abs(Number(value.toPrecision(12))).toExponential().split('e');
    return coeff.replace('.', '').replace(/0+$/, '').length || 1;
}

function formatSignificant(value, sig = 4) {
    if (!Number.isFinite(value) || value === 0) return '0';
    const sign = value < 0 ? '-' : '';
    const abs = Math.abs(value);
    const cleaned = Number(abs.toPrecision(Math.min(12, Math.max(1, sig))));
    if (cleaned === 0) return '0';
    const [coeff, expText] = cleaned.toExponential().split('e');
    const exp = Number(expText);
    const digits = coeff.replace('.', '');
    let intPart;
    let fracPart;
    if (exp < 0) {
        intPart = '0';
        fracPart = '0'.repeat(-exp - 1) + digits;
    }
    else if (exp + 1 >= digits.length) {
        intPart = digits + '0'.repeat(exp + 1 - digits.length);
        fracPart = '';
    }
    else {
        intPart = digits.slice(0, exp + 1);
        fracPart = digits.slice(exp + 1);
    }
    fracPart = fracPart.replace(/0+$/, '');
    const grouped = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    return `${sign}${grouped}${fracPart ? `.${fracPart}` : ''}`;
}

function koreanSuffix(scaleWord, currency) {
    if (currency === 'KRW') return `${scaleWord}원`;
    return scaleWord ? `${scaleWord} 달러` : '달러';
}

function koreanUnitName(unit) {
    for (const [scale, word] of KO_SCALES) {
        if (sameFactor(unit.factor, scale)) return koreanSuffix(word, unit.currency);
    }
    const [scale, word] = KO_BASE_SCALES.find(([s]) => unit.factor >= s * (1 - 1e-9)) ?? [1, ''];
    return `${formatSignificant(unit.factor / scale, 4)}${koreanSuffix(word, unit.currency)}`;
}

function koreanUnitOne(unit) {
    const name = koreanUnitName(unit);
    return /^\d/.test(name) ? name : `1${name}`;
}

function englishAmount(value, scaleWord, currency, sig = 4) {
    const sign = value < 0 ? '-' : '';
    const num = formatSignificant(Math.abs(value), sig);
    const prefix = currency === 'USD' ? 'US$' : 'KRW ';
    return `${sign}${prefix}${num}${scaleWord ? ` ${scaleWord}` : ''}`;
}

function englishUnitName(unit) {
    const [scale, word] = EN_SCALES.find(([s]) => unit.factor >= s * (1 - 1e-9)) ?? [1, ''];
    const coeff = unit.factor / scale;
    if (sameFactor(coeff, 1)) {
        if (!word) return unit.currency === 'USD' ? 'US$' : 'KRW';
        return `${unit.currency === 'USD' ? 'US$' : 'KRW'} ${word}`;
    }
    return englishAmount(coeff, word, unit.currency, 4);
}

function englishUnitOne(unit) {
    const [scale, word] = EN_SCALES.find(([s]) => unit.factor >= s * (1 - 1e-9)) ?? [1, ''];
    return englishAmount(unit.factor / scale, word, unit.currency, 4);
}

function formatAxisAmount(rawAmount, axisDetail, sig = 4) {
    if (axisDetail.hangul) {
        const [, word] = KO_SCALES.find(([s]) => sameFactor(axisDetail.scale, s)) ?? [1, ''];
        return `${formatSignificant(rawAmount / axisDetail.scale, sig)}${koreanSuffix(word, axisDetail.currency)}`;
    }
    const [, word] = EN_SCALES.find(([s]) => sameFactor(axisDetail.scale, s)) ?? [1, ''];
    return englishAmount(rawAmount / axisDetail.scale, word, axisDetail.currency, sig);
}

function formatFreeAmount(rawAmount, currency, sig = 4) {
    const abs = Math.abs(rawAmount);
    const [scale, word] = abs === 0
        ? [1, '']
        : EN_SCALES.find(([s]) => abs >= s * (1 - 1e-9)) ?? [1, ''];
    return englishAmount(rawAmount / scale, word, currency, sig);
}

function hasBatchim(text) {
    const cleaned = String(text).trim().replace(/["')\]）］]+$/, '');
    if (!cleaned) return false;
    const ch = cleaned[cleaned.length - 1];
    const code = ch.charCodeAt(0);
    if (code >= 0xAC00 && code <= 0xD7A3) return (code - 0xAC00) % 28 !== 0;
    if (ch >= '0' && ch <= '9') return '013678'.includes(ch);
    if (ch === '₩') return true;
    const lower = cleaned.toLowerCase();
    return /(?:trillion|billion|million|won|tn|bn|mn|mil)$/.test(lower);
}

function lastFiniteValue(seriesList) {
    for (const entry of seriesList) {
        const values = entry?.values;
        if (!Array.isArray(values)) continue;
        for (let i = values.length - 1; i >= 0; i--) {
            if (Number.isFinite(values[i])) return values[i];
        }
    }
    return null;
}

// The chart has texts of its own, and none of them is Korean.
function hasOnlyForeignTexts(callerArgs) {
    const texts = [
        callerArgs.title,
        callerArgs.x_title,
        callerArgs.y_title,
        callerArgs.y2_title,
        callerArgs.unit,
        ...(callerArgs.series ?? []).map(entry => entry?.name)
    ].filter(text => typeof text === 'string' && text.trim());
    return texts.length > 0 && !texts.some(text => HANGUL.test(text));
}

const axisTitleArg = (type, secondary) => NO_AXIS_TYPES.has(type) ? undefined
    : secondary ? 'y2_title' : (type === 'barh' || type === 'funnel') ? 'x_title' : 'y_title';

function resolveAxisUnit(callerArgs, secondary) {
    const axisArg = axisTitleArg(callerArgs.type, secondary);
    const fromAxis = axisArg && titleMoneyDetail(callerArgs[axisArg]);
    if (fromAxis) return { argName: axisArg, detail: fromAxis };
    const fromUnit = titleMoneyDetail(callerArgs.unit);
    if (fromUnit) return { argName: 'unit', detail: fromUnit };
    return null;
}

// One item per series of the call. colInfo is null when the unit of its values is not known;
// notMoney tells the ones that surely hold something else, such as a rate.
function seriesItems(dataset, callerArgs, resolvedArgs) {
    const analysis = resolvedArgs.analysisResult;
    const callerSeries = Array.isArray(callerArgs.series) ? callerArgs.series : [];
    const resolvedSeries = Array.isArray(resolvedArgs.series) ? resolvedArgs.series : [];
    const item = (entry, values, seriesCol, colInfo, notMoney) => {
        const example = lastFiniteValue(values);
        return { seriesCol, colInfo: example === null ? null : colInfo, secondary: Boolean(entry?.secondary), example, notMoney };
    };
    const columnItem = (entry, values, col, cellUnit) => {
        const colInfo = typeof col === 'string' ? resolveColumnMoneyUnit(col, dataset, cellUnit) : null;
        const notMoney = !colInfo && typeof col === 'string' && Boolean(cellUnit || hasOtherUnitSuffix(columnOrigin(dataset, col).column));
        return item(entry, values, col, colInfo, notMoney);
    };
    if (!analysis) {
        return callerSeries.map((entry, i) => columnItem(entry, [resolvedSeries[i]], entry?.column, resolvedArgs.sourceUnits?.[entry?.column] || ''));
    }
    if (analysis.type === 'summary' || analysis.function === 'count') return [];
    if (analysis.type === 'pivot') {
        const entry = callerSeries[0];
        return entry?.column === 'value' ? [columnItem(entry, resolvedSeries, analysis.columns[2], analysis.unit || '')] : [];
    }
    if (analysis.type === 'aggregate') {
        return callerSeries.map((entry, i) => entry?.column === 'value'
            ? columnItem(entry, [resolvedSeries[i]], analysis.columns[1], resolvedArgs.sourceUnits?.value || analysis.unit || '')
            : item(entry, [resolvedSeries[i]], entry?.column, null, true));
    }
    if (analysis.type === 'compare') {
        const periodCol = analysis.period?.column;
        const valueCols = analysis.mode === 'period'
            ? analysis.columns.filter(name => name !== periodCol)
            : analysis.columns;
        const isWide = analysis.mode === 'period' && (
            valueCols.length !== 2 || (analysis.groups?.length > 0 && analysis.groups.every(g => valueCols.includes(g.group)))
        );
        return callerSeries.map((entry, i) => {
            const field = entry?.column, values = [resolvedSeries[i]];
            if (!COMPARE_UNIT_FIELDS.has(field)) return item(entry, values, field, null, true);
            const cellUnit = resolvedArgs.sourceUnits?.[field] || analysis.unit || '';
            if (isWide) return item(entry, values, valueCols[0], resolveWideCompareMoneyUnit(valueCols, dataset, cellUnit), false);
            const seriesCol = field === 'reference' ? analysis.columns[2] : analysis.columns[1];
            const own = columnItem(entry, values, seriesCol, cellUnit);
            // Both columns must have the same unit, so either one can state it.
            return own.colInfo || own.example === null || analysis.mode !== 'reference' ? own
                : { ...own, colInfo: resolveWideCompareMoneyUnit(analysis.columns.slice(1), dataset, cellUnit) };
        });
    }
    return [];
}

const contradicts = (detail, { colInfo }) => detail.currency === colInfo.unit.currency && !sameFactor(detail.factor, colInfo.unit.factor);

// The first item when the unit of every item is known and the same.
function commonUnit(items) {
    const [first] = items;
    return first?.colInfo && items.every(({ colInfo }) => colInfo && colInfo.unit.currency === first.colInfo.unit.currency
        && sameFactor(colInfo.unit.factor, first.colInfo.unit.factor)) ? first : null;
}

/** The texts of a chart call that surely name another money unit than the data they stand for. */
export function contradictingUnitLabels(dataset, callerArgs, resolvedArgs) {
    if (!dataset || !callerArgs || !resolvedArgs || EXCLUDED_TYPES.has(callerArgs.type)) return [];
    const items = seriesItems(dataset, callerArgs, resolvedArgs), found = [];
    const add = (arg, label, detail, item) => {
        if (detail && item && contradicts(detail, item)) found.push({ arg, label, detail, item });
    };
    const axes = [false, true].map(secondary => items.filter(item => item.secondary === secondary));
    axes.forEach((axisItems, i) => {
        const arg = axisTitleArg(callerArgs.type, i === 1);
        if (arg) add(arg, callerArgs[arg], titleMoneyDetail(callerArgs[arg]), commonUnit(axisItems));
    });
    const whole = commonUnit(axes.filter(axisItems => !axisItems.every(item => item.notMoney)).flat());
    add('unit', callerArgs.unit, titleMoneyDetail(callerArgs.unit), whole);
    for (const arg of ['title', 'caption']) add(arg, callerArgs[arg], textMoneyDetail(callerArgs[arg]), whole);
    items.forEach((item, i) => {
        const name = callerArgs.series[i]?.name;
        if (item.colInfo) add(`series[${i}].name`, name, textMoneyDetail(name), item);
    });
    return found;
}

function correctedLabel({ label, detail, item }) {
    const unit = detail.hangul ? koreanUnitName(item.colInfo.unit) : englishUnitName(item.colInfo.unit);
    const at = label.lastIndexOf(detail.text);
    return { unit, text: label.slice(0, at) + unit + label.slice(at + detail.text.length) };
}

function unitCorrections(labels, callerArgs) {
    const fixes = new Map(labels.map(label => [label.arg, correctedLabel(label)]));
    const unit = fixes.get('unit');
    // Behind a value, a unit with a number of its own reads as another amount.
    const drop = Boolean(unit && (/\d/.test(unit.text) || unit.text.length > 12));
    if (drop) {
        fixes.delete('unit');
        const { item } = labels.find(({ arg }) => arg === 'unit');
        const arg = axisTitleArg(callerArgs.type, item.secondary) ?? 'title', text = callerArgs[arg];
        if (!fixes.has(arg) && !titleMoneyDetail(text)) fixes.set(arg, { text: text ? `${text} (${unit.unit})` : unit.unit });
    }
    return { fixes: [...fixes].map(([arg, { text }]) => `${arg}: ${JSON.stringify(text)}`), drop };
}

/** Asks for the unit before a chart is built whose labels contradict its data. */
export function unitQuestion(labels, callerArgs, locale) {
    const { detail, item: { seriesCol, colInfo, example } } = labels[0];
    const texts = new Map();
    for (const label of labels) texts.set(label.detail.text, [...(texts.get(label.detail.text) ?? []), label.arg]);
    const { fixes, drop } = unitCorrections(labels, callerArgs);
    const value = formatSignificant(example, Math.max(4, significantDigits(example)));
    const korean = koreanUnitName(colInfo.unit);
    const amount = detail.hangul && !/^\d/.test(korean) ? `${value}${korean}`
        : formatFreeAmount(example * colInfo.unit.factor, colInfo.unit.currency, Math.max(4, significantDigits(example)));
    if (locale === 'ko') {
        const written = [...texts].map(([text, args]) => `${args.join('·')}의 "${text}"`).join(', ');
        const origin = colInfo.fromOther ? `${seriesCol} 열에는 단위가 없어 같은 표의 ${colInfo.column} 열을 따름` : `${colInfo.column} 열`;
        return `단위 표기가 자료와 달라 아직 차트를 만들지 않았습니다. ${written} ↔ 자료의 단위는 ${korean}(${origin})입니다. ${value} = ${amount}입니다. `
            + `고치려면 나머지 인자는 그대로 두고 이렇게 바꿔 다시 부르세요. ${[...fixes, ...(drop ? ['unit: 빼기'] : [])].join(', ')}. 글에도 ${amount}처럼 쓰세요. `
            + '지금 표기가 맞으면 같은 호출을 그대로 다시 보내세요. 그러면 만듭니다.';
    }
    const written = [...texts].map(([text, args]) => `"${text}" in ${args.join(', ')}`).join('; ');
    const origin = colInfo.fromOther ? `${seriesCol} names no unit, so this follows ${colInfo.column} in the same table` : `column ${colInfo.column}`;
    return `The chart is not built yet, because a unit label contradicts the data: ${written} ↔ the data is in ${englishUnitName(colInfo.unit)} (${origin}). ${value} = ${amount}. `
        + `To correct it, keep the other arguments and call again with ${[...fixes, ...(drop ? ['unit removed'] : [])].join(', ')}. Write amounts like ${amount} in your text too. `
        + 'If the label is right as it is, send the same call again unchanged, and the chart is built.';
}

function mismatchLine(item, axis, isTable, locale) {
    const { colInfo, example } = item;
    const { column: colName, unit: colUnit } = colInfo;
    const { argName, detail: axisDetail } = axis;
    const sig = Math.max(4, significantDigits(example));
    const oneInAxis = formatAxisAmount(colUnit.factor, axisDetail, 4);
    const exampleStr = formatSignificant(example, sig);
    const exampleInAxis = formatAxisAmount(example * colUnit.factor, axisDetail, sig);
    if (locale === 'ko') {
        const sourceText = isTable ? '이 표' : '이 CSV';
        const colNameKo = koreanUnitName(colUnit);
        const colOneKo = koreanUnitOne(colUnit);
        const pAxis = hasBatchim(axisDetail.text) ? '이' : '가';
        const pRate = hasBatchim(oneInAxis) ? '이라' : '라';
        const pVal = hasBatchim(exampleStr) ? '은' : '는';
        return `단위 확인 필요: ${argName}의 "${axisDetail.text}"${pAxis} ${sourceText} 열 이름의 단위(${colName}: ${colNameKo})와 다릅니다. ${colOneKo} = ${oneInAxis}${pRate} ${colNameKo} 값 ${exampleStr}${pVal} ${exampleInAxis}입니다. 값은 바꾸지 않았습니다.`;
    }
    const sourceText = isTable ? 'this table' : 'this CSV';
    const colNameEn = englishUnitName(colUnit);
    const colOneEn = englishUnitOne(colUnit);
    return `Check the unit: "${axisDetail.text}" in ${argName} differs from the unit in ${sourceText}'s column names (${colName}: ${colNameEn}). ${colOneEn} = ${oneInAxis}, so ${exampleStr} is ${exampleInAxis}. The values were not changed.`;
}

/**
 * How to write a column's values in a text that is not Korean. English in both languages, as the text it is for:
 * models copied the bare numbers next to "billion" when the line only said what 1 in the column is.
 */
function conversionLine(item) {
    const { seriesCol, colInfo, example } = item;
    const { column: colName, unit: { factor, currency }, fromOther } = colInfo;
    const sig = Math.max(4, significantDigits(example));
    const [scale, word] = EN_SCALES.findLast(([s]) => s >= factor * (1 - 1e-9)) ?? [factor, ''];
    const divisor = scale / factor, wrong = !sameFactor(divisor, 1);
    const line = `Unit: 1 in ${colName} is ${englishUnitOne(colInfo.unit)}${wrong ? `, not ${englishAmount(1, word, currency, 4)}` : ''}. `
        + `${fromOther ? `${seriesCol} names no unit; if it is the same, ` : 'Example: '}${formatSignificant(example, sig)} → ${formatFreeAmount(example * factor, currency, sig)}`
        + `${wrong ? `, not ${englishAmount(example, word, currency, sig)}` : ''}.`;
    return wrong ? `${line} To write ${word}s in the note's tables and text and in your answer, divide every value by ${formatSignificant(divisor, 4)}.` : line;
}

export function unitCheckLines(dataset, callerArgs, resolvedArgs, locale = 'ko') {
    if (!dataset || !callerArgs || !resolvedArgs || EXCLUDED_TYPES.has(callerArgs.type)) return [];
    const items = seriesItems(dataset, callerArgs, resolvedArgs).filter(item => item.colInfo);
    if (!items.length) return [];
    const labels = contradictingUnitLabels(dataset, callerArgs, resolvedArgs).filter(({ arg }) => /^(?:title|caption|series)/.test(arg));
    const foreignTexts = hasOnlyForeignTexts(callerArgs);
    const isTable = Boolean(dataset.table);
    const seen = new Set();
    const lines = [];
    for (const item of items) {
        if (lines.length >= 2) break;
        const { colInfo, secondary } = item;
        const axis = resolveAxisUnit(callerArgs, secondary);
        if (axis && axis.detail.currency !== colInfo.unit.currency) continue;
        const pairKey = `${colInfo.unit.currency}:${colInfo.unit.factor}|${axis ? `${axis.detail.currency}:${axis.detail.factor}` : 'none'}`;
        if (seen.has(pairKey)) continue;
        if (axis && !sameFactor(axis.detail.factor, colInfo.unit.factor)) {
            seen.add(pairKey);
            lines.push(mismatchLine(item, axis, isTable, locale));
        }
        else if (foreignTexts && colInfo.unit.hangul && !labels.length) {
            seen.add(pairKey);
            lines.push(conversionLine(item));
        }
    }
    for (const { arg, detail, item } of labels) {
        const { currency, factor } = item.colInfo.unit;
        const pairKey = `${currency}:${factor}|${detail.currency}:${detail.factor}`;
        if (lines.length >= 2 || seen.has(pairKey)) continue;
        seen.add(pairKey);
        lines.push(mismatchLine(item, { argName: arg, detail }, isTable, locale));
    }
    return lines;
}
