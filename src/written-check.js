import { columnFacts, parseCell, selectRows } from './eda.js';
import { isIdentifierHeader, periodHeader } from './column-roles.js';
import { periodKey } from './period.js';

// analysis.type check: values written elsewhere (a document, a slide, a web page) against the rows of the dataset.

export const WRITTEN_ROW_LIMIT = 200;
const LISTED = 10;
const LISTED_CELLS = 40;
const CALL_ROWS = 15;
const OPEN = '…';
const plain = text => text.normalize('NFC').replace(/\s+/gu, ' ').trim();
const keyOf = text => periodKey(plain(text), { weeks: true });
const NUMBER = /[+\-−△▲▽▼]?[ \t]*(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?/gu;

// "28.3억 달러" and "+24.1% 증가" hold one number each; the unit is the column's own.
function writtenNumber(text) {
    const cell = parseCell(text);
    if (cell) return { value: cell.value, text };
    const found = [...text.matchAll(NUMBER)].map(([match]) => match.trim());
    if (found.length !== 1) return null;
    const value = parseCell(found[0].replace(/^▲[ \t]*/u, '+').replace(/^[▽▼][ \t]*/u, '-'))?.value;
    return value === undefined ? null : { value, text: found[0] };
}
const decimals = text => /\.(\d+)/u.exec(text)?.[1].length ?? 0;
const same = (a, b) => Number(a.toPrecision(12)) === Number(b.toPrecision(12));

function compareCell(written, data, numeric) {
    if (!numeric) return plain(written) === plain(data) ? { result: 'same' } : { result: 'different' };
    const number = writtenNumber(written), stored = parseCell(data);
    if (!number || !stored) return { result: 'unreadable' };
    if (same(number.value, stored.value)) return { result: 'same' };
    const places = decimals(number.text);
    if (same(number.value, Number(stored.value.toFixed(Math.min(places, 20))))) return { result: 'same', rounded: true };
    return { result: 'different', ...(same(Math.abs(number.value), Math.abs(stored.value)) ? { signOnly: true } : {}) };
}

/** A column whose values tell the rows of one key apart, with the last of them: the filter that leaves one row. */
function tellApart(dataset, rows, indexes) {
    for (const [i, name] of dataset.headers.entries()) {
        if (indexes.includes(i)) continue;
        const values = rows.map(row => plain(row[i]));
        if (values.every(Boolean) && new Set(values).size === rows.length && values.every(value => keyOf(value) !== `S:${value}`)) return { name, first: values[0], last: values.at(-1) };
    }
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
    if (written.every(row => row.slice(1).every(cell => ['', OPEN].includes(plain(cell))))) {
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
    const numeric = indexes.map(i => columnFacts(rows, i).strictNumeric);
    const different = [], unreadable = [], notInData = [], seen = new Set();
    let compared = 0, rounded = 0;
    for (const cells of written) {
        const key = keyOf(cells[0]), row = byKey.get(key)?.[0];
        if (!row) { notInData.push(plain(cells[0])); continue; }
        seen.add(key);
        for (let i = 1; i < width; i++) {
            const text = plain(cells[i]);
            if (!text || text === OPEN) continue;
            const data = plain(row[indexes[i]]), found = compareCell(text, data, numeric[i]);
            compared++;
            if (found.rounded) rounded++;
            const entry = { key: plain(cells[0]), column: spec.columns[i], written: text, data };
            if (found.result === 'different') different.push({ ...entry, ...(found.signOnly ? { signOnly: true } : {}) });
            else if (found.result === 'unreadable') unreadable.push(entry);
        }
    }
    const rest = [...byKey].filter(([key]) => !seen.has(key)).map(([, [row]]) => plain(row[indexes[0]]));
    return {
        type: 'check', columns: spec.columns, compared, same: compared - different.length - unreadable.length, ...(rounded ? { rounded } : {}),
        differences: different.length, different: different.slice(0, LISTED_CELLS),
        ...(unreadable.length ? { unreadableCells: unreadable.length, unreadable: unreadable.slice(0, LISTED) } : {}),
        ...(notInData.length ? { notInData: { count: notInData.length, first: notInData.slice(0, LISTED) } } : {}),
        ...(rest.length ? { notWritten: { count: rest.length, first: rest.slice(0, LISTED) } } : {})
    };
}

/** The check call for the rows a rows result shows, with the written values left open.
 * Undefined where one column does not name each of them. */
export function checkCall(dataset, result, filter = [], locale) {
    if (result.truncated || !result.rows.length || result.rows.length > CALL_ROWS) return undefined;
    const rows = result.rows.map(({ rowNumber }) => dataset.rows[rowNumber - 1]);
    const numeric = name => columnFacts(rows, dataset.headers.indexOf(name)).strictNumeric && !periodHeader(name) && !isIdentifierHeader(name);
    const key = result.columns.find(name => !numeric(name)), values = result.columns.filter(numeric);
    if (key === undefined || !values.length) return undefined;
    const rest = filter.filter(({ column }) => column !== key), at = dataset.headers.indexOf(key);
    const all = selectRows(dataset, rest.length ? rest : undefined, locale).map(({ row }) => keyOf(row[at])), keys = rows.map(row => keyOf(row[at]));
    if (keys.some(name => name === 'S:' || all.filter(other => other === name).length !== 1)) return undefined;
    return { type: 'check', columns: [key, ...values], written: rows.map(row => [plain(row[at]), ...values.map(() => OPEN)]), ...(rest.length ? { filter: rest } : {}) };
}

export const checkCallLine = (call, locale) => locale === 'ko'
    ? `문서·슬라이드에 적힌 값이 이 자료와 맞는지 확인하는 중이면 눈으로 대조하지 말고, ${OPEN} 자리에 그 문서에 적힌 값을 그대로 넣어 eda_analyze를 부릅니다(path는 그대로). 다른 값만 돌려줍니다. analysis: ${JSON.stringify(call)}`
    : `If you are checking values written in a document or slide against this data, do not compare by eye: put the values as they are written there in place of ${OPEN} and call eda_analyze with the same path. It returns only the values that differ. analysis: ${JSON.stringify(call)}`;

export function checkLines(result, locale) {
    const ko = locale === 'ko', key = result.columns[0], { compared, same: equal, rounded, differences, different, unreadable = [], unreadableCells = 0, notInData, notWritten } = result;
    const cell = ({ key: name, column, written, data, signOnly }) => ko
        ? `- ${name} · ${column}: 적힌 값 ${written}, 자료 ${data || '빈칸'}${signOnly ? ' (부호만 다름)' : ''}`
        : `- ${name} · ${column}: written ${written}, data ${data || 'blank'}${signOnly ? ' (only the sign differs)' : ''}`;
    const more = count => count > 0 ? [ko ? `- 외 ${count}개` : `- and ${count} more`] : [];
    const names = ({ count, first }) => `${first.join(', ')}${count > first.length ? ' …' : ''}`;
    return [
        ko ? `적힌 값 ${compared}개를 대조했습니다: 같음 ${equal}개${rounded ? `(그중 반올림하면 같음 ${rounded}개)` : ''}, 다름 ${differences}개.`
            : `Compared ${compared} written values: ${equal} the same${rounded ? ` (${rounded} of them after rounding)` : ''}, ${differences} different.`,
        ...different.map(cell), ...more(differences - different.length),
        ...(unreadableCells ? [ko ? `숫자로 읽지 못해 대조하지 않은 값 ${unreadableCells}개:` : `${unreadableCells} values not compared, because they do not read as one number:`, ...unreadable.map(cell), ...more(unreadableCells - unreadable.length)] : []),
        ...(notInData ? [ko ? `자료에 없는 ${key} ${notInData.count}개: ${names(notInData)}` : `${notInData.count} ${key} not in the data: ${names(notInData)}`] : []),
        ...(notWritten ? [ko ? `자료에만 있는 ${key} ${notWritten.count}개: ${names(notWritten)}` : `${notWritten.count} ${key} only in the data: ${names(notWritten)}`] : [])
    ];
}
