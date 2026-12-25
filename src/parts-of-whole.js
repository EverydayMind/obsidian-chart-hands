import { columnFacts } from './eda.js';

// Which column is the whole of which others stands in the numbers: in every row it is their sum. Its name, such as
// "semiconductors", need not say so, and a share over a whole and its parts counts the same amounts twice.
const MOST_COLUMNS = 12, FEWEST_ROWS = 3, ENOUGH_DIGITS = 8;

const decimalsIn = text => /\.(\d+)/.exec(text)?.[1].length ?? 0;

/**
 * The column that is the sum of others in every row that has them all: { whole, parts, rows, everyRow }, or null when the numbers do not say so.
 * Of several the largest whole is taken, with the fewest parts. Written numbers are rounded, so each may be half of its last digit off.
 * A few rows of small numbers fit by chance: the digits that had to agree in all the rows must be enough to rule that out.
 */
export function partsOfWhole(dataset, columns) {
    const indexes = columns.slice(0, MOST_COLUMNS).map(name => dataset.headers.indexOf(name));
    if (indexes.length < 3 || indexes.includes(-1) || dataset.rows.length < FEWEST_ROWS) return null;
    const cells = indexes.map(index => columnFacts(dataset.rows, index).parsed);
    const ulp = 10 ** -Math.min(6, Math.max(...indexes.map(index => Math.max(0, ...dataset.rows.slice(0, 200).map(row => decimalsIn(row[index]))))));
    const has = (row, i) => Number.isFinite(cells[i][row]);
    const off = count => ulp * (count + 1) / 2 + 1e-9;
    const start = dataset.rows.findIndex((_, row) => indexes.every((_index, i) => has(row, i)) && cells.some(column => column[row] !== 0));
    if (start < 0) return null;
    // Every set of columns once, in the first row that has them all; what fits there is checked in the others.
    const sums = [0], found = [];
    for (let set = 1; set < 2 ** indexes.length; set++) {
        const lowest = 31 - Math.clz32(set & -set), parts = indexes.flatMap((_, i) => set >> i & 1 ? [i] : []);
        sums[set] = sums[set & (set - 1)] + cells[lowest][start];
        if (parts.length < 2) continue;
        for (let whole = 0; whole < indexes.length; whole++) {
            if (set >> whole & 1 || Math.abs(cells[whole][start] - sums[set]) > off(parts.length)) continue;
            let digits = 0, rows = 0, size = 0;
            const fits = dataset.rows.every((_, row) => {
                if (!has(row, whole) || !parts.every(i => has(row, i))) return true;
                const value = cells[whole][row];
                rows++;
                size += Math.abs(value);
                digits += Math.max(0, Math.log10(Math.abs(value) / ulp / (parts.length + 1) || 1));
                return Math.abs(value - parts.reduce((sum, i) => sum + cells[i][row], 0)) <= off(parts.length);
            });
            if (fits && rows >= FEWEST_ROWS && digits >= ENOUGH_DIGITS) found.push({ whole, parts, rows, size });
        }
    }
    const [best] = found.sort((a, b) => b.size - a.size || a.parts.length - b.parts.length);
    return best ? { whole: columns[best.whole], parts: best.parts.map(i => columns[i]), rows: best.rows, everyRow: best.rows === dataset.rows.length } : null;
}

export const wholeText = ({ whole, parts, everyRow }, locale) => locale === 'ko' ? `${everyRow ? '모든 행' : '값이 모두 있는 행'}에서 ${whole} = ${parts.join(' + ')}` : `${whole} = ${parts.join(' + ')} in every row${everyRow ? '' : ' that has them all'}`;

/** Whether these columns count an amount twice: the whole with a part of it for sure, all the parts and more when the rest is inside one of them. */
export const countsTwice = ({ whole, parts }, columns) => columns.includes(whole)
    ? parts.some(part => columns.includes(part))
    : columns.length > parts.length && parts.every(part => columns.includes(part));
