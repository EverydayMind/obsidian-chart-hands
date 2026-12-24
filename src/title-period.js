import { inspectColumn } from './column-roles.js';
import { selectRows } from './eda.js';
import { periodBounds, periodKey, periodRangeEnd } from './period.js';

// One end of a range: 2025.1, 2025.1월, 2025년 1월, 2025년 1 (before ~10월), Jan 2025, 2025년.
const END = /\d{4}[-./]\d{1,2}월?(?![-./]?\d)|\d{4}년\s*\d{1,2}(?:월|(?=\s*[-~～〜–—]\s*\d{1,2}월))|(?:january|february|march|april|may|june|july|august|september|october|november|december|sept|jan|feb|mar|apr|jun|jul|aug|sep|oct|nov|dec)\.?\s+\d{4}|\d{4}년?(?!\d)/.source;
const SEPARATOR = /\s*(?:[-~～〜–—]|\bto\b|부터)\s*/.source, LATER = /|\d{1,2}월/.source;
const RANGE = new RegExp(`(?<!\\d)(${END})${SEPARATOR}(${END}${LATER})`, 'gi');

/** The key of one end; an end without a year, such as 10월, takes the year of the start. */
function endKey(text, startKey) {
    const plain = text.replace(/^(\d{4})(?:[-./]|년\s*)(\d{1,2})월?$/, '$1-$2');
    const key = startKey ? periodRangeEnd(plain, startKey) : periodKey(plain);
    return periodBounds(key) ? key : null;
}

/**
 * A title that names a period range whose first or last part is in the file but was left out by a condition on the category column.
 * Returns null unless the title, the file and the condition all say so.
 */
export function titlePeriodGap(dataset, callerArgs, resolvedArgs, locale) {
    const { source, title } = callerArgs;
    const column = resolvedArgs.labelColumn, index = dataset.headers.indexOf(column);
    if (typeof title !== 'string' || source.analysis || source.limit !== undefined || index < 0 || !Array.isArray(resolvedArgs.labels)
        || !source.filter?.some(condition => condition.column === column)) return null;
    const { role, period } = inspectColumn(dataset, index, { weeks: true });
    if (role !== 'period' || !period?.hasYear) return null;
    const spans = values => values.map(raw => ({ raw, bounds: periodBounds(period.keyMap.get(raw) ?? '') })).filter(({ bounds }) => bounds).sort((a, b) => a.bounds.start - b.bounds.start);
    const others = source.filter.filter(condition => condition.column !== column), distinct = values => spans([...new Set(values.map(value => String(value).trim()))]);
    // What the other conditions leave: a month that they left out is not the period condition's doing.
    const all = distinct(selectRows(dataset, others.length ? others : undefined, locale, 'source.filter').map(({ row }) => row[index])), drawn = distinct(resolvedArgs.labels);
    if (!all.length || !drawn.length) return null;
    const within = (list, { start, end }) => list.filter(({ bounds }) => bounds.start >= start && bounds.end <= end);
    for (const [, from, to] of title.replace(/['’‘](\d{2})(?=[-./년])/g, '20$1').matchAll(RANGE)) {
        const first = endKey(from), last = first && endKey(to, first);
        if (!first || !last) continue;
        const start = periodBounds(first), end = periodBounds(last);
        if (start.start > end.start) continue;
        const missing = [start, end].filter(bounds => within(all, bounds).length && !within(drawn, bounds).length);
        if (!missing.length) continue;
        const wanted = within(all, { start: start.start, end: end.end });
        const conditions = [
            ...(wanted[0] === all[0] ? [] : [{ column, op: 'gte', value: wanted[0].raw }]),
            ...(wanted.at(-1) === all.at(-1) ? [] : [{ column, op: 'lte', value: wanted.at(-1).raw }])
        ];
        return {
            column, wanted: [wanted[0].raw, wanted.at(-1).raw], drawn: [drawn[0].raw, drawn.at(-1).raw],
            filter: [...others, ...conditions]
        };
    }
    return null;
}

/** The question for a caller whose title and filter disagree: the corrected filter first, then the other two ways out. */
export function titlePeriodQuestion({ column, wanted, drawn, filter }, locale) {
    const range = ([first, last]) => first === last ? first : locale === 'ko' ? `${first}~${last}` : `${first} to ${last}`;
    return locale === 'ko'
        ? `제목의 기간과 그릴 값이 달라 아직 차트를 만들지 않았습니다. title은 ${range(wanted)}인데 source.filter가 고른 ${column}은 ${range(drawn)}입니다. title의 기간을 그리려면 나머지 인자는 그대로 두고 source.filter를 ${filter.length ? '이렇게 바꿔' : '빼고'} 다시 부르세요${filter.length ? `: ${JSON.stringify(filter)}` : ''}. 고른 기간이 맞으면 title을 고치세요. 지금 그대로가 맞으면 같은 호출을 그대로 다시 보내세요. 그러면 차트를 만듭니다.`
        : `The chart is not built yet, because the title names a period that is not drawn: title says ${range(wanted)}, but source.filter selects ${range(drawn)} of ${column}. To draw the period in the title, keep the other arguments and call again ${filter.length ? `with source.filter: ${JSON.stringify(filter)}` : 'without source.filter'}. If the selected period is right, correct the title. If everything is right as it is, send the same call again unchanged, and the chart is built.`;
}
