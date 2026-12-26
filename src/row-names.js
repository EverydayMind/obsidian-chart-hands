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
    const step = Math.ceil(dataset.rows.length / ROWS), rowOf = ({ row }) => row;
    const rows = [...new Set([...page.map(rowOf), ...selected.slice(0, ROWS).map(rowOf), ...dataset.rows.filter((_, i) => i % step === 0)])];
    const columns = inspectColumns({ ...dataset, rows }), isName = i => ['category', 'period'].includes(columns[i].role);
    const share = list => new Set(rows.map(row => JSON.stringify(list.map(i => row[i].slice(0, SHOWN).trim())))).size / rows.length;
    const known = [...shown.filter(isName), ...held], before = share(known);
    if (before >= ENOUGH) return [];
    const free = dataset.headers.flatMap((_, i) => isName(i) && !shown.includes(i) && !held.includes(i) && page.some(({ row }) => row[i].trim()) && page.every(({ row }) => row[i].length <= LONGEST) ? [i] : [])
        .sort((a, b) => columns[b].distinct - columns[a].distinct).slice(0, TRIED).sort((a, b) => a - b);
    const words = free.filter(i => !columns[i].isIdentifier), names = [];
    let told = before;
    while (told < ENOUGH && names.length < ADDED) {
        let best;
        for (const i of words) {
            const next = share([...known, ...names, i]);
            if (next > told) { told = next; best = i; }
        }
        if (best === undefined) break;
        names.push(best);
    }
    // A code tells what the names leave open. Alone it says little about a row, so the best name stands next to it.
    const coded = told < ENOUGH && free.filter(i => columns[i].isIdentifier).map(i => [...names.slice(0, 1), i]).find(list => share([...known, ...list]) >= ENOUGH);
    const added = coded || (told >= ENOUGH || (before < HALF && told >= HALF) ? names : []);
    return added.sort((a, b) => a - b);
}

/** The columns of a rows result that were asked for, with those of its conditions in front, but without the names added to them. */
export const askedColumns = ({ columns, filterColumns = [], nameColumns = [] }) => [...filterColumns, ...columns.slice(filterColumns.length + nameColumns.length)];
