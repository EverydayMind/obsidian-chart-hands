import { inspectColumn } from './column-roles.js';
import { FILTER_LIMIT, selectRows } from './eda.js';
import { lastPeriods, periodBounds, periodKey, periodRangeEnd } from './period.js';

// One end of a range: 2025.1, 2025.1월, 2025년 1월, 2025년 1 (before ~10월), Jan 2025, 2025년.
const END = /\d{4}[-./]\d{1,2}월?(?![-./]?\d)|\d{4}년\s*\d{1,2}(?:월|(?=\s*[-~～〜–—]\s*\d{1,2}월))|(?:january|february|march|april|may|june|july|august|september|october|november|december|sept|jan|feb|mar|apr|jun|jul|aug|sep|oct|nov|dec)\.?\s+\d{4}|\d{4}년?(?!\d)/.source;
const SEPARATOR = /\s*(?:[-~～〜–—]|\bto\b|부터)\s*/.source, LATER = /|\d{1,2}월/.source;
const RANGE = new RegExp(`(?<!\\d)(${END})${SEPARATOR}(${END}${LATER})`, 'gi');
// 2025년 이후, 2025년부터, since 2025: a start and no end.
const NO_END = /\s*(?:이후|이래|부터|[-~～〜–—]\s*(?:$|[)\]]))/.source;
const OPEN = new RegExp(`(?<!\\d)(${END})${NO_END}|\\b(?:since|from)\\s+(${END})`, 'i');
const YEAR = /(?<!\d)(?:19|20)\d{2}(?!\d)/g;
// The year with nothing that narrows it (2026년 10월, 2026년 3분기, 2026-10) or turns it into a base (2025=100).
const WHOLE_YEAR = /(?<!\d)(?:19|20)\d{2}년?(?!\s*(?:\d|[-./]\d|=|년|[상하]반기|[QH]\d))/i;
const COMPARES = /전년|작년|지난해|대비|비교|동기|동월|기준|현재|\bas of\b|\bvs\b|versus|compar|previous|year[- ]on[- ]year|\byoy\b/i;
// Two periods set against each other: 2026-W44 대비 W45, 9월 vs 10월, 2025-10 → 2026-10.
const WEEK = /\d{4}[- ]?W\d{1,2}|W\d{1,2}/.source;
const AGAINST = /\s*(?:대비|→|⇒|\bvs\b\.?|\bversus\b)\s*/.source;
const QUARTER = /\d{4}년\s*[1-4]분기|\d{4}[- ]?Q[1-4]|Q[1-4]\s+\d{4}/.source;
const WHOLE = /(?![\dA-Za-z]|\s*(?:[QHW]\d|\d{1,2}(?:월|분기)|[상하]반기))/.source;
const PAIR = new RegExp(`(?<![\\dA-Za-z])(${WEEK}|${QUARTER}|${END}${LATER})${AGAINST}(${WEEK}|${QUARTER}|${END}${LATER})${WHOLE}`, 'i');
// A headline that says how much changed, or speaks of a trend, may stand over the whole period.
const SHIFT = /\d\s*[%％]|\d\s*배|증가|감소|상승|하락|늘[어었]|줄[어었]|확대|축소|급[증감등락]|최[대고저소]|increas|decreas|\bris[ei]|\brose\b|\bf[ae]ll|\bgr[eo]w|\bdrop|\bup\b|\bdown\b/i;
const COURSE = /추이|추세|흐름|동향|\btrend/i;
// 최근 1년, last 12 months: counted back from the last period of the data. 최근 1년 새, 최근 3년 평균 speak of something else.
const RECENT = /최근\s*(\d{1,3}|한|두|세)\s*(년|개월|달|분기|주)(?:간|동안|치|의)?(?![가-힣]|\s*(?:새|사이|만에|대비|보다|전|들어|평균|최[대고저소]|누[계적]))|\b(?:last|past|latest|recent|trailing)\s+(\d{1,3}|two|three|six|twelve)\s+(year|quarter|month|week)s\b/i;
const NUMBERS = { 한: 1, 두: 2, 세: 3, two: 2, three: 3, six: 6, twelve: 12 };
const UNITS = { 년: 'year', 개월: 'month', 달: 'month', 분기: 'quarter', 주: 'week' };

/** The key of one end; an end without a year, such as 10월, takes the year of the start. */
function endKey(text, startKey) {
    const plain = text.replace(/^(\d{4})(?:[-./]|년\s*)(\d{1,2})월?$/, '$1-$2');
    const key = startKey ? periodRangeEnd(plain, startKey) : periodKey(plain);
    return periodBounds(key) ? key : null;
}

const within = (list, { start, end }) => list.filter(({ bounds }) => bounds.start >= start && bounds.end <= end);
const fullYears = title => title.replace(/['’‘](\d{2})(?=[-./년])/g, '20$1');

/** The ranges that a title names, first and last period each. */
function titleRanges(title) {
    return [...title.matchAll(RANGE)].flatMap(([, from, to]) => {
        const first = endKey(from), last = first && endKey(to, first);
        if (!first || !last) return [];
        const start = periodBounds(first), end = periodBounds(last);
        return start.start > end.start ? [] : [{ start, end }];
    });
}

/**
 * What the title says the chart covers: its one range, the latest so many periods, a start without an end, or a single
 * whole year over finer periods. `sure`: nothing else than this can be meant, so that it can be drawn without a question.
 */
function titleSpan(title, all) {
    const ranges = titleRanges(title);
    if (ranges.length) return ranges.length === 1 ? { start: ranges[0].start.start, end: ranges[0].end.end, sure: true } : null;
    const recent = title.match(RECENT);
    if (recent) {
        const count = recent[1] ?? recent[3].toLowerCase(), unit = UNITS[recent[2]] ?? recent[4].toLowerCase();
        const latest = lastPeriods(all.map(({ key }) => key), NUMBERS[count] ?? Number(count), unit);
        // One more is often drawn on purpose: the same month of the year before.
        return latest && all.length > latest + 1 ? { start: all.at(-latest).bounds.start, end: all.at(-1).bounds.end, spare: all.at(-latest - 1), sure: true } : null;
    }
    // "2025년 이후 급증" may show what came before.
    const sure = !SHIFT.test(title);
    const open = title.match(OPEN), first = open && endKey(open[1] ?? open[2]);
    if (first) return { start: periodBounds(first).start, end: Infinity, sure };
    const years = title.match(YEAR);
    if (years?.length !== 1 || !WHOLE_YEAR.test(title) || COMPARES.test(title)) return null;
    const year = periodBounds(`Y${years[0]}`);
    // Among yearly values one year is a highlight (a peak in 2030), not the extent.
    return all.some(({ bounds }) => bounds.end - bounds.start >= year.end - year.start) ? null : { ...year, sure };
}

/** The entries of the two periods that the title sets against each other, or null. An end without a year must fit one entry only. */
function titlePair(title, all) {
    const match = COURSE.test(title) || SHIFT.test(title) ? null : title.match(PAIR);
    if (!match) return null;
    const entries = (text, startKey) => {
        const bounds = periodBounds(endKey(text, startKey) ?? '');
        if (bounds) return within(all, bounds);
        const same = all.filter(({ raw }) => new RegExp(`(?<!\\d)0?${text.replace(/월$/, '').replace(/^W0?/i, 'W0?')}$`, 'i').test(raw));
        return same.length === 1 ? same : [];
    };
    const first = entries(match[1]), second = first.length ? entries(match[2], periodKey(first[0].raw)) : [];
    return second.length && !second.some(entry => first.includes(entry)) ? [first, second] : null;
}

/**
 * A title that names other periods than the chart draws: the first or last part of its range is in the file but was left out by a
 * condition on the category column, the chart begins before the title does, or it draws more than the two periods that the title compares.
 * Returns null unless the title, the file and the selection all say so. `narrow` tells that the call selected no periods itself and that
 * the title leaves no doubt: the caller can draw what the title says.
 */
export function titlePeriodGap(dataset, callerArgs, resolvedArgs, locale) {
    const { source, title } = callerArgs;
    const column = resolvedArgs.labelColumn, index = dataset.headers.indexOf(column);
    if (typeof title !== 'string' || source.analysis || index < 0 || !Array.isArray(resolvedArgs.labels)
) return null;
    // A cut list leaves periods out on purpose. Two periods set against each other are still the only two to draw.
    const cut = source.limit !== undefined && resolvedArgs.beforeLimit > resolvedArgs.labels.length;
    const { role, period } = inspectColumn(dataset, index, { axis: [column] });
    if (role !== 'period' || !period?.hasYear) return null;
    const spans = values => values.map(raw => ({ raw, key: period.keyMap.get(raw), bounds: periodBounds(period.keyMap.get(raw) ?? '') })).filter(({ bounds }) => bounds).sort((a, b) => a.bounds.start - b.bounds.start);
    const others = (source.filter ?? []).filter(condition => condition.column !== column), distinct = values => spans([...new Set(values.map(value => String(value).trim()))]);
    // What the other conditions leave: a month that they left out is not the period condition's doing.
    const all = distinct(selectRows(dataset, others.length ? others : undefined, locale, 'source.filter').map(({ row }) => row[index])), drawn = distinct(resolvedArgs.labels);
    if (!all.length || !drawn.length) return null;
    // Some notations have no order (a month without its year, a week next to a month), so a filter is offered only after it picked these periods.
    // A row without a period, such as a total, is drawn as well: a filter that leaves it out is better.
    const picks = (filter, wanted, strict) => {
        const names = new Set(wanted.map(({ raw }) => raw));
        const found = new Set(selectRows(dataset, filter.length ? filter : undefined, locale, 'source.filter').map(({ row }) => String(row[index]).trim()).filter(raw => strict || all.some(entry => entry.raw === raw)));
        return found.size === names.size && [...found].every(raw => names.has(raw));
    };
    const gap = (wanted, more) => {
        const ends = [
            ...others,
            ...(wanted[0] === all[0] ? [] : [{ column, op: 'gte', value: wanted[0].raw }]),
            ...(wanted.at(-1) === all.at(-1) ? [] : [{ column, op: 'lte', value: wanted.at(-1).raw }])
        ];
        const each = [...others, ...wanted.map(({ raw }) => ({ column, op: 'eq', value: raw }))];
        const fits = strict => [ends, each].find(item => item.length <= FILTER_LIMIT && picks(item, wanted, strict)), filter = fits(true) ?? fits(false);
        if (!filter) return null;
        return { column, wanted: [wanted[0].raw, wanted.at(-1).raw], drawn: [drawn[0].raw, drawn.at(-1).raw], ...more, ...(filter === each && wanted.length > 1 ? { listed: wanted.map(({ raw }) => raw) } : {}), filter };
    };
    const named = fullYears(title), own = (source.filter?.length ?? 0) > others.length;
    if (!cut && own) {
        for (const { start, end } of titleRanges(named)) {
            if ([start, end].some(bounds => within(all, bounds).length && !within(drawn, bounds).length)) return gap(within(all, { start: start.start, end: end.end }));
        }
    }
    const pair = titlePair(named, all), compared = pair?.flat();
    if (pair && pair.every(entries => entries.some(({ raw }) => drawn.some(entry => entry.raw === raw))) && drawn.some(({ raw }) => !compared.some(entry => entry.raw === raw))) {
        const question = gap(all.filter(entry => compared.includes(entry)), { wider: true, narrow: !own });
        if (question) return question;
    }
    const span = cut ? null : titleSpan(named, all);
    // Only what comes before the title's start: later values are often the point of a title that names a start or a target year.
    const early = span ? drawn.filter(({ raw, bounds }) => bounds.end < span.start && raw !== span.spare?.raw) : [];
    if (!early.length || !within(drawn, span).length) return null;
    return gap(within(all, span), { wider: true, narrow: !own && span.sure });
}

const rangeOf = ([first, last], locale) => first === last ? first : locale === 'ko' ? `${first}~${last}` : `${first} to ${last}`;

/** What is said about a chart that was drawn over the title's period alone. */
export function narrowedChange({ column, wanted, drawn, filter, listed }) {
    const periods = locale => listed?.join(', ') ?? rangeOf(wanted, locale), condition = JSON.stringify(filter);
    return {
        entry: `source.filter → ${periods('en')} (title)`,
        ko: `title의 기간 ${periods('ko')}만 그렸습니다(source.filter ${condition}). ${column} ${rangeOf(drawn, 'ko')}를 모두 그리려면 title의 기간을 고쳐 다시 부르세요`,
        en: `drew only ${periods('en')}, the period in the title (source.filter ${condition}); to draw all of ${column} ${rangeOf(drawn, 'en')}, correct the period in the title and call again`
    };
}

/** The question for a caller whose title and filter disagree: the corrected filter first, then the other two ways out. */
export function titlePeriodQuestion({ column, wanted, drawn, filter, wider, listed }, locale) {
    const range = ends => rangeOf(ends, locale);
    if (wider) return locale === 'ko'
        ? `제목의 기간보다 넓게 그리게 되어 아직 차트를 만들지 않았습니다. title은 ${listed?.join(', ') ?? range(wanted)}인데 그릴 ${column}은 ${range(drawn)}입니다. title의 기간만 그리려면 나머지 인자는 그대로 두고 source.filter를 이렇게 주어 다시 부르세요: ${JSON.stringify(filter)}. 모두 그리는 것이 맞으면 title의 기간을 고치세요. 지금 그대로가 맞으면 같은 호출을 그대로 다시 보내세요. 그러면 차트를 만듭니다.`
        : `The chart is not built yet, because it would draw more than the period in its title: title says ${listed?.join(', ') ?? range(wanted)}, but the chart would draw ${range(drawn)} of ${column}. To draw only the period in the title, keep the other arguments and call again with source.filter: ${JSON.stringify(filter)}. If all of it belongs in the chart, correct the period in the title. If everything is right as it is, send the same call again unchanged, and the chart is built.`;
    return locale === 'ko'
        ? `제목의 기간과 그릴 값이 달라 아직 차트를 만들지 않았습니다. title은 ${range(wanted)}인데 source.filter가 고른 ${column}은 ${range(drawn)}입니다. title의 기간을 그리려면 나머지 인자는 그대로 두고 source.filter를 ${filter.length ? '이렇게 바꿔' : '빼고'} 다시 부르세요${filter.length ? `: ${JSON.stringify(filter)}` : ''}. 고른 기간이 맞으면 title을 고치세요. 지금 그대로가 맞으면 같은 호출을 그대로 다시 보내세요. 그러면 차트를 만듭니다.`
        : `The chart is not built yet, because the title names a period that is not drawn: title says ${range(wanted)}, but source.filter selects ${range(drawn)} of ${column}. To draw the period in the title, keep the other arguments and call again ${filter.length ? `with source.filter: ${JSON.stringify(filter)}` : 'without source.filter'}. If the selected period is right, correct the title. If everything is right as it is, send the same call again unchanged, and the chart is built.`;
}
