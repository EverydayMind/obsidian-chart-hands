import { columnFacts, parseCell, selectRows } from './eda.js';
import { isIdentifierHeader, periodHeader } from './column-roles.js';
import { periodBounds, periodKey } from './period.js';
import { fixed, tidy } from './exact.js';
import { askedColumns } from './row-names.js';

// analysis.type check: values written elsewhere (a document, a slide, a web page) against the rows of the dataset.

export const WRITTEN_ROW_LIMIT = 200;
const LISTED = 10;
const LISTED_CELLS = 40;
const CALL_ROWS = 15;
/** A text column with longer values holds remarks, not values that a document repeats. */
const SHORT_TEXT = 20;
const LONG_KEY = 40;
const OPEN = '…';
/** How a document or a caller marks a cell without a value. */
const DASH = /^[-‐‑‒–—―−]+$/u;
const holdsNothing = text => !text || text === OPEN || DASH.test(text);
const plain = text => text.normalize('NFC').replace(/\s+/gu, ' ').trim();
const isPeriod = text => !periodKey(plain(text), { weeks: true }).startsWith('S:');
/** Spaces and capitals do not make another name. */
const keyOf = text => {
    const key = periodKey(plain(text), { weeks: true });
    return key.startsWith('S:') ? key.replace(/\s/gu, '').toLowerCase().replace(/^s:/u, 'S:') : key;
};
const NUMBER = /[+\-−△▲▽▼]?[ \t]*(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?/gu;

// "28.3억 달러" and "+24.1% 증가" hold one number each; the unit is the column's own.
function writtenNumber(text) {
    const cell = parseCell(text);
    if (cell) return { value: cell.value, text, unit: cell.unit };
    const found = [...text.matchAll(NUMBER)];
    if (found.length !== 1) return null;
    const [match] = found, digits = match[0].trim().replace(/^▲[ \t]*/u, '+').replace(/^[▽▼][ \t]*/u, '-');
    const value = parseCell(digits)?.value;
    if (value === undefined) return null;
    const next = /^[ \t]*[^\s\d.,()]+/u.exec(text.slice(match.index + match[0].length))?.[0] ?? '';
    const unsigned = !/^[+\-−△]/u.test(digits) && /\p{L}/u.test(text);
    return { value, text: digits, unit: parseCell(digits + next)?.unit ?? '', ...(unsigned ? { unsigned } : {}) };
}
const decimals = text => /\.(\d+)/u.exec(text)?.[1].length ?? 0;
const same = (a, b) => tidy(a) === tidy(b);
const roundTo = (value, places) => Number(fixed(value, places));

/** `signed`: the column holds negative values, so that the direction of a value matters. */
function compareCell(written, data, { numeric, signed }) {
    if (!numeric) return { result: keyOf(written) === keyOf(data) ? 'same' : 'different' };
    const number = writtenNumber(written), stored = parseCell(data);
    if (!number || !stored) return { result: 'unreadable' };
    const agree = (a, b) => same(a, b) || same(a, roundTo(b, decimals(number.text)));
    const size = agree(Math.abs(number.value), Math.abs(stored.value));
    // "1.5% 감소", "3 lower": the direction stands in the words, and reading them is left to the reader.
    if (size && signed && number.unsigned) return { result: 'worded' };
    if (!agree(number.value, stored.value)) return { result: 'different', ...(size ? { signOnly: true } : {}) };
    if (number.unit && stored.unit && number.unit.replace(/\s/gu, '') !== stored.unit.replace(/\s/gu, '')) return { result: 'unit' };
    return { result: 'same', ...(same(number.value, stored.value) ? {} : { rounded: true }) };
}

/** A column whose values tell the rows of one key apart, with the last of them: the filter that leaves one row. */
function tellApart(dataset, rows, indexes) {
    for (const [i, name] of dataset.headers.entries()) {
        if (indexes.includes(i)) continue;
        const values = rows.map(row => plain(row[i]));
        if (values.every(Boolean) && new Set(values).size === rows.length && values.every(isPeriod)) return { name, first: values[0], last: values.at(-1) };
    }
}

/**
 * The keys of the data that the document does not hold. Named are the periods between its first and its last one, and
 * the items when it lists at least half of them; a document rarely repeats the whole dataset, so the others are counted.
 */
function leftOut(byKey, seen) {
    const rest = [...byKey.keys()].filter(key => !seen.has(key)), bounds = [...seen].map(periodBounds);
    let named = seen.size * 2 >= byKey.size ? rest : [];
    if (seen.size && bounds.every(Boolean) && new Set([...byKey.keys()].map(key => key[0])).size === 1) {
        const from = Math.min(...bounds.map(({ start }) => start)), to = Math.max(...bounds.map(({ end }) => end));
        named = rest.filter(key => { const own = periodBounds(key); return own && own.start >= from && own.end <= to; });
    }
    return { named, others: rest.length - named.length };
}

export function checkWritten(dataset, rows, spec, indexes, locale) {
    const fail = (ko, en) => { throw new Error(locale === 'ko' ? ko : en); };
    const width = spec.columns.length;
    // Only the key comes from the data: an example with its values would be copied and found equal.
    const example = JSON.stringify({ type: 'check', columns: spec.columns, written: [spec.columns.map((_, i) => i ? locale === 'ko' ? '적힌 값' : 'written value' : rows[0]?.[indexes[0]] ?? '…')] });
    const written = spec.written;
    if (!Array.isArray(written) || !written.length || written.length > WRITTEN_ROW_LIMIT
        || written.some(row => !Array.isArray(row) || row.length !== width || row.some(cell => typeof cell !== 'string'))) {
        fail(`check에는 문서에 적힌 값을 written에 행마다 columns 순서대로 문자열 ${width}개씩 주세요(최대 ${WRITTEN_ROW_LIMIT}행, 적히지 않은 칸은 ""). 예: ${example}`,
            `check needs the values as written in the document in written: per row ${width} strings in the order of columns (at most ${WRITTEN_ROW_LIMIT} rows, "" for a cell that is not written). Example: ${example}`);
    }
    if (written.every(row => row.slice(1).every(cell => holdsNothing(plain(cell))))) {
        fail(`written에 문서에 적힌 값이 없습니다. 키 다음 칸에 그 문서에 적힌 값을 그대로 넣으세요. 예: ${example}`,
            `written holds no values. Put the values as written in the document after the key of each row. Example: ${example}`);
    }
    const byKey = new Map();
    for (const row of rows) {
        const key = keyOf(row[indexes[0]]);
        byKey.set(key, [...(byKey.get(key) ?? []), row]);
    }
    const crowded = written.map(([key]) => key).find(key => (byKey.get(keyOf(key))?.length ?? 0) > 1);
    if (crowded !== undefined) {
        const matches = byKey.get(keyOf(crowded)), apart = tellApart(dataset, matches, indexes);
        const filter = apart ? JSON.stringify({ column: apart.name, op: 'eq', value: apart.last }) : '';
        fail(`${spec.columns[0]} ${plain(crowded)}의 행이 자료에 ${matches.length}개 있어 어느 행과 맞출지 정할 수 없습니다. filter로 한 행만 남기세요.${apart ? ` ${apart.name} 열이 서로 다릅니다(${apart.first}~${apart.last}). 예: ${filter}` : ''}`,
            `${spec.columns[0]} ${plain(crowded)} has ${matches.length} rows in the data, so the row to compare with is not clear. Leave one row with filter.${apart ? ` They differ in ${apart.name} (${apart.first}–${apart.last}). Example: ${filter}` : ''}`);
    }
    const kinds = indexes.map(i => columnFacts(rows, i)).map(({ strictNumeric, parsed }) => ({ numeric: strictNumeric, signed: parsed.some(value => value < 0) }));
    const different = [], units = [], worded = [], unreadable = [], notInData = [], seen = new Set();
    let compared = 0, rounded = 0, dashes = 0;
    for (const cells of written) {
        const key = keyOf(cells[0]), row = byKey.get(key)?.[0];
        if (!row) { notInData.push(plain(cells[0])); continue; }
        seen.add(key);
        for (let i = 1; i < width; i++) {
            const text = plain(cells[i]);
            const data = plain(row[indexes[i]]);
            if (holdsNothing(text)) {
                if (DASH.test(text) && !holdsNothing(data)) dashes++;
                continue;
            }
            const found = compareCell(text, data, kinds[i]);
            compared++;
            if (found.rounded) rounded++;
            const entry = { key: plain(cells[0]), column: spec.columns[i], written: text, data };
            if (found.result === 'different') different.push({ ...entry, ...(found.signOnly ? { signOnly: true } : {}) });
            else if (found.result === 'unit') units.push(entry);
            else if (found.result === 'worded') worded.push(entry);
            else if (found.result === 'unreadable') unreadable.push(entry);
        }
    }
    const name = key => plain(byKey.get(key)[0][indexes[0]]), { named, others } = leftOut(byKey, seen);
    return {
        type: 'check', columns: spec.columns, compared, same: compared - different.length - units.length - worded.length - unreadable.length, ...(rounded ? { rounded } : {}),
        differences: different.length, different: different.slice(0, LISTED_CELLS),
        ...(units.length ? { unitCells: units.length, units: units.slice(0, LISTED) } : {}),
        ...(worded.length ? { wordedCells: worded.length, worded: worded.slice(0, LISTED) } : {}),
        ...(unreadable.length ? { unreadableCells: unreadable.length, unreadable: unreadable.slice(0, LISTED) } : {}),
        ...(dashes ? { dashCells: dashes } : {}),
        ...(notInData.length ? { notInData: { count: notInData.length, first: notInData.slice(0, LISTED), dataHas: [...byKey.keys()].slice(0, 3).map(name) } } : {}),
        ...(named.length ? { notWritten: { count: named.length, first: named.slice(0, LISTED).map(name) } } : {}),
        ...(others ? { moreInData: others } : {})
    };
}

/** The check call for the rows a rows result shows, with the written values left open; of a long result, for its last row.
 * Undefined where no column names each row. */
export function checkCall(dataset, result, filter = [], locale) {
    if (!result.rows.length) return undefined;
    const at = name => dataset.headers.indexOf(name), all = result.rows.map(({ rowNumber }) => dataset.rows[rowNumber - 1]);
    const texts = name => all.map(row => plain(row[at(name)]));
    const numeric = name => columnFacts(all, at(name)).strictNumeric && !periodHeader(name) && !isIdentifierHeader(name);
    const fixed = filter.filter(({ op }) => op === 'eq').map(({ column }) => column);
    const others = name => filter.filter(({ column }) => column !== name);
    // Rows of one week are told apart by their item, also when the week is the first column.
    const names = name => {
        const conditions = others(name), index = at(name), counts = new Map();
        if (texts(name).some(text => !text || text.length > LONG_KEY)) return false;
        for (const { row } of selectRows(dataset, conditions.length ? conditions : undefined, locale)) counts.set(keyOf(row[index]), (counts.get(keyOf(row[index])) ?? 0) + 1);
        return all.every(row => counts.get(keyOf(row[index])) === 1);
    };
    const label = result.columns.filter(name => !numeric(name));
    const key = [...label.filter(name => !isIdentifierHeader(name)), ...label.filter(isIdentifierHeader), ...fixed].find(names);
    // A stage or a state is a value of the row as well; a remark is not.
    const state = name => !fixed.includes(name) && !isIdentifierHeader(name) && texts(name).every(text => text && text.length <= SHORT_TEXT && !isPeriod(text))
        && new Set(dataset.rows.map(row => plain(row[at(name)]))).size * 2 <= dataset.rows.length;
    const values = askedColumns(result).filter(name => name !== key && (numeric(name) || state(name)));
    if (key === undefined || !values.some(numeric)) return undefined;
    const rows = all.length > CALL_ROWS ? all.slice(-1) : all, rest = others(key);
    return { type: 'check', columns: [key, ...values], written: rows.map(row => [plain(row[at(key)]), ...values.map(() => OPEN)]), ...(rest.length ? { filter: rest } : {}) };
}

export const checkCallLine = (call, locale) => locale === 'ko'
    ? `문서·슬라이드에 적힌 값이 이 자료와 맞는지 확인하는 중이면 다음 호출로 대조합니다. 눈으로 대조하면 다른 값을 빠뜨립니다. 문서에 있는 행마다 한 줄씩 ${OPEN} 자리에 그 문서에 적힌 값을 그대로 넣어 eda_analyze를 부릅니다(path는 그대로). 다른 값만 돌려줍니다. analysis: ${JSON.stringify(call)}`
    : `If you are checking whether values written in a document or on a slide agree with this data, compare them with the next call; comparing by eye misses values that differ. Give one line per row of the document, put the values as they are written there in place of ${OPEN} and call eda_analyze with the same path. It returns only the values that differ. analysis: ${JSON.stringify(call)}`;

export function checkLines(result, locale) {
    const ko = locale === 'ko', key = result.columns[0], { compared, same: equal, rounded, differences, different, unitCells = 0, units = [], wordedCells = 0, worded = [], unreadable = [], unreadableCells = 0, dashCells, notInData, notWritten, moreInData } = result;
    const cell = ({ key: name, column, written, data, signOnly }) => ko
        ? `- ${name} · ${column}: 적힌 값 ${written}, 자료 ${data || '빈칸'}${signOnly ? ' (부호만 다름)' : ''}`
        : `- ${name} · ${column}: written ${written}, data ${data || 'blank'}${signOnly ? ' (only the sign differs)' : ''}`;
    const more = count => count > 0 ? [ko ? `- 외 ${count}개` : `- and ${count} more`] : [];
    const names = ({ count, first }) => `${first.join(', ')}${count > first.length ? ' …' : ''}`;
    return [
        ko ? `적힌 값 ${compared}개를 대조했습니다: 같음 ${equal}개${rounded ? `(그중 반올림하면 같음 ${rounded}개)` : ''}, 다름 ${differences}개.`
            : `Compared ${compared} written values: ${equal} the same${rounded ? ` (${rounded} of them after rounding)` : ''}, ${differences} different.`,
        ...different.map(cell), ...more(differences - different.length),
        ...(unitCells ? [ko ? `숫자는 같지만 단위가 다르게 적힌 값 ${unitCells}개:` : `${unitCells} values with the same number and another unit:`, ...units.map(cell), ...more(unitCells - units.length)] : []),
        ...(wordedCells ? [ko ? `크기는 같고 부호 없이 글자를 붙여 적은 값 ${wordedCells}개입니다. 그 글이 자료의 부호와 맞는지 읽어 확인하세요:` : `${wordedCells} values of the same size, written with words and without a sign. Read whether the words agree with the sign in the data:`, ...worded.map(cell), ...more(wordedCells - worded.length)] : []),
        ...(unreadableCells ? [ko ? `숫자로 읽지 못해 대조하지 않은 값 ${unreadableCells}개:` : `${unreadableCells} values not compared, because they do not read as one number:`, ...unreadable.map(cell), ...more(unreadableCells - unreadable.length)] : []),
        ...(dashCells ? [ko ? `줄표로 적힌 칸 ${dashCells}개는 대조하지 않았습니다.` : `${dashCells} cells written as a dash were not compared.`] : []),
        ...(notInData ? [(ko ? `자료에 없는 ${key} ${notInData.count}개: ${names(notInData)}.` : `${notInData.count} ${key} not in the data: ${names(notInData)}.`)
            + (notInData.dataHas.length ? ko ? ` 자료에는 ${notInData.dataHas.join(', ')}처럼 적혀 있습니다.` : ` The data has ${notInData.dataHas.join(', ')}.` : '')] : []),
        ...(notWritten ? [ko ? `자료에만 있는 ${key} ${notWritten.count}개: ${names(notWritten)}` : `${notWritten.count} ${key} only in the data: ${names(notWritten)}`] : []),
        ...(moreInData ? [ko ? `적히지 않은 ${key} ${moreInData}개가 자료에 더 있습니다.` : `The data has ${moreInData} more ${key} ${moreInData === 1 ? 'entry that is' : 'entries that are'} not written.`] : [])
    ];
}
