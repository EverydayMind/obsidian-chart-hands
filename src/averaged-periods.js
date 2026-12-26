import { displayGroup } from './chart-facts.js';
import { inspectColumn } from './column-roles.js';
import { analyze, selectRows } from './eda.js';
import { periodKey } from './period.js';

// What an average over several periods does not show. A chart of 19 weeks averaged into one bar per material said that
// none of them was below the line of 40 days, while the last week of one of them was.

const GROUPS = 8;

const daily = (dataset, i) => Number(periodKey(dataset.rows.find(row => row[i].trim())?.[i].trim() ?? '')[0] === 'D');

/** The periods that the groups share: every group has a row in the first and in the last of them. A list of things that each have a date is none. */
function sharedPeriods(dataset, rows, group, value) {
    const own = { ...dataset, rows };
    for (const i of [...dataset.headers.keys()].filter(i => i !== group && i !== value).sort((a, b) => daily(own, a) - daily(own, b))) {
        const { role, period } = inspectColumn(own, i, { amounts: [dataset.headers[value]] });
        if (role !== 'period' || !period?.hasYear) continue;
        // A row without a period counts in the average too, so the periods would not tell all of it.
        if (rows.some(row => !period.keyMap.has(row[i].trim()))) continue;
        const keys = [...period.keyToRaws.keys()].sort();
        if (keys.length < 2) continue;
        const at = key => rows.filter(row => period.keyMap.get(row[i].trim()) === key), groups = list => new Set(list.map(row => row[group].trim()));
        const all = groups(rows), last = at(keys.at(-1));
        if ([at(keys[0]), last].some(list => groups(list).size < all.size)) continue;
        // One group alone shares nothing: its rows are a series when each period has one of them.
        if (all.size < 2 && (keys.length < rows.length || 'DY'.includes(keys[0][0]))) continue;
        const raw = key => period.keyToRaws.get(key)[0];
        return { column: dataset.headers[i], first: raw(keys[0]), last: raw(keys.at(-1)), count: keys.length, rows: last };
    }
    return null;
}

/** Over which periods the groups were averaged, and the value of each group in the last one. */
export function averagedPeriodLines(dataset, result, filter, locale, target) {
    if (result?.type !== 'aggregate' || !['mean', 'median'].includes(result.function) || result.columns.length !== 2) return [];
    const [group, value] = result.columns.map(column => dataset.headers.indexOf(column));
    if (group < 0 || value < 0 || inspectColumn(dataset, group, { axis: [result.columns[0]] }).role === 'period') return [];
    const rows = selectRows(dataset, filter, locale).map(({ row }) => row).filter(row => row[group].trim() && row[value].trim());
    const periods = rows.length ? sharedPeriods(dataset, rows, group, value) : null;
    if (!periods) return [];
    const { column, first, last, count } = periods, unit = result.unit ?? '';
    const latest = analyze({ ...dataset, rows: periods.rows }, { type: 'aggregate', columns: result.columns, function: result.function, limit: 100 }, locale).groups;
    const single = latest.length === periods.rows.length, order = result.groups.map(entry => entry.group);
    const items = latest.filter(entry => order.includes(entry.group) && entry.value !== null).sort((a, b) => order.indexOf(a.group) - order.indexOf(b.group));
    if (!items.length) return [];
    const line = Number.isFinite(target?.value) ? target.value : undefined;
    const { strings } = displayGroup([...items.map(entry => entry.value), ...(line === undefined ? [] : [line])], { unit, averaged: !single, rawValues: single ? items.map(entry => entry.value) : [] });
    const shown = items.map((entry, i) => ({ text: `${entry.group} ${strings[i]}`, below: line !== undefined && entry.value < line }));
    const ko = locale === 'ko', what = result.function === 'mean' ? ko ? '평균' : 'averages' : ko ? '중앙값' : 'medians';
    const list = (entries, more = entries.length - GROUPS) => `${entries.slice(0, GROUPS).map(entry => entry.text).join(', ')}${more > 0 ? ko ? ` 외 ${more}개` : ` and ${more} more` : ''}`;
    const under = shown.filter(entry => entry.below), mark = strings[items.length];
    const compared = line === undefined ? '' : ko ? ` 그때 ${mark}보다 낮은 항목: ${under.length ? list(under) : '없음'}` : `. Below ${mark} then: ${under.length ? list(under) : 'none'}`;
    return [ko ? `이 값은 ${column} ${first}~${last}(기간 ${count}개)의 ${what}입니다. 마지막 ${last}의 값: ${list(shown)}${line === undefined ? '' : '.'}${compared}`
        : `These values are ${what} over ${count} periods (${column} ${first} to ${last}). Values in the last one, ${last}: ${list(shown)}${compared}`];
}
