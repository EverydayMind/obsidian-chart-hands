import { columnFacts, placedForAnalysis, selectRows } from './eda.js';
import { rowConditions } from './every-column.js';

const SEPARATORS = [';', '|', ','], MOST_ITEMS = 30, LONGEST_CELL = 500, TOLD = 15;
const short = text => [...text].length > 80 ? `${[...text].slice(0, 79).join('')}…` : text;
const itemsOf = (cell, separator) => [...new Set(cell.split(separator).map(part => part.trim()).filter(Boolean))];

function countItems(cells, separator) {
    const counts = new Map();
    for (const cell of cells) for (const item of itemsOf(cell, separator)) counts.set(item, (counts.get(item) ?? 0) + 1);
    return counts;
}

/**
 * A question with several choices is stored as "email;website" in one cell. Counted cell by cell, "email" means "email
 * and nothing else". The cells hold lists when the same few items come back in more combinations than there are items.
 */
function listSeparator(cells) {
    const filled = cells.map(cell => cell.trim()).filter(Boolean), whole = new Set(filled);
    // Choices are short; a long cell is a text.
    if (filled.some(cell => cell.length > LONGEST_CELL)) return undefined;
    return SEPARATORS.find(separator => {
        const joined = filled.filter(cell => cell.includes(separator));
        // "Kim, Alex" has a comma in every cell.
        if (joined.length < 2 || separator === ',' && joined.length === filled.length) return false;
        const items = new Set();
        for (const cell of whole) {
            for (const item of itemsOf(cell, separator)) items.add(item);
            if (items.size > MOST_ITEMS) return false;
        }
        // With a second separator in the items, their counts would not be the counts of the choices.
        if (items.size < 2 || items.size >= whole.size || [...items].some(item => SEPARATORS.slice(0, 2).some(other => item.includes(other)))) return false;
        return [...countItems(filled, separator).values()].every(count => count >= 2);
    });
}

/** `cells` tell whether the column holds lists; `counted` are the cells of the rows that are counted. */
export function joinedItems(cells, counted = cells) {
    const separator = listSeparator(cells);
    if (!separator) return undefined;
    const filled = counted.filter(cell => cell.trim());
    if (!filled.length) return undefined;
    return { separator, rows: filled.length, items: [...countItems(filled, separator)].sort((a, b) => b[1] - a[1]).slice(0, TOLD).map(([value, count]) => ({ value: short(value), count })), more: countItems(filled, separator).size > TOLD };
}

export function joinedItemsLine(name, { separator, rows, items, more }, locale) {
    const list = items.map(({ value, count }) => `${value} ${count}`).join(', ') + (more ? ', …' : '');
    return locale === 'ko'
        ? `${name} 열에는 한 칸에 여러 항목이 "${separator}"로 이어져 있습니다. 항목마다 센 수: ${list}(값이 있는 ${rows}행, 한 행이 여러 항목에 들어감). 칸 전체로 센 수는 그 항목만 든 행의 수입니다.`
        : `${name} holds several items in one cell, joined by "${separator}". Counted item by item: ${list} (${rows} rows with a value; a row counts for each of its items). Counted by whole cell, a number means the rows that hold that item alone.`;
}

/** Rows counted by such a column: the counts of the whole cells are not the counts of the items. */
export function joinedCountLines(dataset, { type, columns, filter, function: fn } = {}, locale) {
    if (!['aggregate', 'pivot'].includes(type) || fn !== 'count' || !Array.isArray(columns)) return [];
    // An aggregate groups by its first column. A pivot counts the rows that have a value in both.
    const names = columns.slice(0, type === 'pivot' ? 2 : 1), at = names.map(name => dataset.headers.indexOf(name));
    if (at.includes(-1)) return [];
    const selected = selectRows(placedForAnalysis(dataset, { type, columns }), rowConditions(filter), locale).map(({ row }) => row).filter(row => at.every(index => row[index].trim()));
    return names.flatMap((name, i) => {
        if (columnFacts(dataset.rows, at[i]).strictNumeric) return [];
        const joined = joinedItems(dataset.rows.map(row => row[at[i]]), selected.map(row => row[at[i]]));
        return joined ? [joinedItemsLine(name, joined, locale)] : [];
    });
}
