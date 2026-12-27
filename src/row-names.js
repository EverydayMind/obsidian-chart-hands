import { inspectColumns } from './column-roles.js';

/** Rows to look at, columns to try and to add, the longest cell that still is a name, and what a result shows of a cell. */
const ROWS = 1000, TRIED = 8, ADDED = 3, LONGEST = 40, SHOWN = 200;
/** The share of rows told apart that names them, and the one that is worth having when nothing does. */
const ENOUGH = 0.9, HALF = 0.5;

/**
 * The columns that name the rows of a result when what the caller knows about them does not: the columns on show and
 * the ones that a condition holds at one value. Eight rows of numbers without their names were read as rows of an item
 * that is not in the file, and the highest value alone does not say whose it is.
 */
export function namesForRows(dataset, selected, page, shown, held) {
    if (!page.length) return [];
    // Judged on the table and not on the result: two rows can differ in a state by chance.
    const step = Math.ceil(dataset.rows.length / ROWS), rowOf = ({ row }) => row, onShow = page.map(rowOf);
    const rows = [...new Set([...onShow, ...selected.slice(0, ROWS).map(rowOf), ...dataset.rows.filter((_, i) => i % step === 0)])];
    const columns = inspectColumns({ ...dataset, rows }), isName = i => ['category', 'period'].includes(columns[i].role);
    const cell = (row, i) => { const text = row[i].slice(0, SHOWN).trim(); return columns[i].period?.keyMap.get(text) ?? text; };
    const share = (list, of = rows) => new Set(of.map(row => JSON.stringify(list.map(i => cell(row, i))))).size / of.length;
    /** The column that tells most rows apart next to these; nothing when none tells more than they do. */
    const best = (pool, list, of) => pool.reduce((found, i) => { const told = share([...list, i], of); return told > found.told ? { i, told } : found; }, { told: share(list, of) });
    const free = dataset.headers.flatMap((_, i) => isName(i) && !shown.includes(i) && !held.includes(i) && onShow.some(row => row[i].trim()) && onShow.every(row => row[i].length <= LONGEST) ? [i] : []);
    const [words, codes] = [false, true].map(code => free.filter(i => columns[i].isIdentifier === code).sort((a, b) => columns[b].distinct - columns[a].distinct).slice(0, TRIED).sort((a, b) => a - b));
    const known = [...shown.filter(isName), ...held], before = share(known);
    let names = [], told = before;
    while (told < ENOUGH && names.length < ADDED) {
        const next = best(words, [...known, ...names]);
        if (next.i === undefined) break;
        names.push(next.i);
        told = next.told;
    }
    if (told < ENOUGH) {
        // A code tells what the names leave open. Alone it says little about a row, so the best name stands next to it.
        const coded = codes.map(i => [...names.slice(0, 1), i]).find(list => share([...known, ...list]) >= ENOUGH);
        names = coded ?? (before < HALF && told >= HALF ? names : []);
        if (!coded && !names.length) return [];
    }
    // Rows on show that still look the same get one more column.
    if (names.length < ADDED) names.push(...[words, codes].map(pool => best(pool, [...known, ...names], onShow).i).filter(i => i !== undefined).slice(0, 1));
    return names.sort((a, b) => a - b);
}

/** The columns of a rows result that were asked for, with those of its conditions in front, but without the names added to them. */
export const askedColumns = ({ columns, filterColumns = [], nameColumns = [] }) => [...filterColumns, ...columns.slice(filterColumns.length + nameColumns.length)];
