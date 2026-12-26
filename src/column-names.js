const record = value => Boolean(value && typeof value === 'object' && !Array.isArray(value));
const letters = name => name.normalize('NFC').toLowerCase().replace(/[^\p{L}\p{N}%]/gu, '');
// Where a call names columns. A join has the names of another file, and the values of a condition are cells.
const NAMING = new Set(['column', 'columns', 'labels', 'x', 'by', 'sort_by']), APART = new Set(['join', 'value', 'written']);
// In series, these are the results of the analysis, whatever the headers are.
const RESULTS = ['value', 'share'];

/**
 * Column names that differ from a header in marks, spaces or case only (필요전력(GW) for 필요전력_GW), read as that header.
 * A name that fits no header or several stays, and the call is refused as before. Null when every name is as written.
 */
export function namesFromHeader(headers, given) {
    const read = new Map();
    const header = name => {
        if (headers.includes(name) || !letters(name)) return name;
        const alike = headers.filter(item => letters(item) === letters(name));
        if (alike.length !== 1) return name;
        read.set(name, alike[0]);
        return alike[0];
    };
    const walk = (value, naming, series) => Array.isArray(value) ? value.map(item => walk(item, naming, series))
        : record(value) ? Object.fromEntries(Object.entries(value).map(([key, item]) => [key, APART.has(key) ? item : walk(item, NAMING.has(key), series || key === 'series')]))
            : naming && typeof value === 'string' && !(series && RESULTS.includes(value)) ? header(value) : value;
    const fitted = walk(given, false, false);
    if (!read.size) return null;
    const pairs = [...read].map(([name, column]) => `${name.trim()} → ${column}`).join(', ');
    return { given: fitted, change: { entry: 'columns', ko: `열 이름을 표에 적힌 대로 읽었습니다: ${pairs}`, en: `read the column names as the table writes them: ${pairs}` } };
}
