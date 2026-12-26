const EN_MONTHS = {
    jan: '01', january: '01',
    feb: '02', february: '02',
    mar: '03', march: '03',
    apr: '04', april: '04',
    may: '05',
    jun: '06', june: '06',
    jul: '07', july: '07',
    aug: '08', august: '08',
    sep: '09', sept: '09', september: '09',
    oct: '10', october: '10',
    nov: '11', november: '11',
    dec: '12', december: '12'
};
const EN_MONTH_PAT = /(?:january|february|march|april|may|june|july|august|september|october|november|december|sept|jan|feb|mar|apr|jun|jul|aug|sep|oct|nov|dec)/.source;
const EN_MONTH_YEAR_RE = new RegExp(`^(${EN_MONTH_PAT})\\.?(?:\\s+|-)(\\d{4})$`, 'i');
const EN_YEAR_MONTH_RE = new RegExp(`^(\\d{4})(?:\\s+|-)(${EN_MONTH_PAT})\\.?$`, 'i');
const EN_MONTH_ONLY_RE = new RegExp(`^(${EN_MONTH_PAT})\\.?$`, 'i');

export function periodKey(text, { compact = false, weeks = true } = {}) {
    const s = text.trim();
    let m;
    const inYears = year => Number(year) >= 1900 && Number(year) <= 2100;
    // 4521.7 is an amount, not July 4521: the years are those that a year by itself may be.
    const month = (year, value) => (year === '?' || inYears(year)) && Number(value) >= 1 && Number(value) <= 12 ? `M${year}-${value.padStart(2, '0')}` : null;
    const day = (year, mo, date) => {
        const y = Number(year), n = Number(mo), d = Number(date);
        const days = [31, y % 4 === 0 && (y % 100 !== 0 || y % 400 === 0) ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
        return n >= 1 && n <= 12 && d >= 1 && d <= days[n - 1] ? `D${year}-${mo.padStart(2, '0')}-${date.padStart(2, '0')}` : null;
    };
    if ((m = s.match(/^(\d{4})(?:년도?)?$/))) return inYears(m[1]) ? `Y${m[1]}` : `S:${s}`;
    if ((m = s.match(/^(\d{4})[-./](\d{1,2})[-./](\d{1,2})$/)) || (m = s.match(/^(\d{4})년\s*(\d{1,2})월\s*(\d{1,2})일$/)) || (compact && (m = s.match(/^(\d{4})(\d{2})(\d{2})$/)))) return day(m[1], m[2], m[3]) ?? `S:${s}`;
    if ((m = s.match(/^(\d{4})[-./](\d{1,2})$/)) || (m = s.match(/^(\d{4})년\s*(\d{1,2})월$/)) || (compact && (m = s.match(/^(\d{4})(\d{2})$/)))) return month(m[1], m[2]) ?? `S:${s}`;
    if ((m = s.match(EN_MONTH_YEAR_RE))) return `M${m[2]}-${EN_MONTHS[m[1].toLowerCase()]}`;
    if ((m = s.match(EN_YEAR_MONTH_RE))) return `M${m[1]}-${EN_MONTHS[m[2].toLowerCase()]}`;
    if ((m = s.match(/^(\d{4})(?:\s*[- ]\s*|\s*)Q([1-4])$/i)) || (m = s.match(/^(\d{4})(?:년\s*|\s+)([1-4])분기$/))) return `Q${m[1]}-${m[2]}`;
    if ((m = s.match(/^Q([1-4])\s+(\d{4})$/i))) return `Q${m[2]}-${m[1]}`;
    if ((m = s.match(/^(?:Q([1-4])|([1-4])분기)$/i))) return `Q?-${m[1] || m[2]}`;
    if ((m = s.match(/^(\d{1,2})월$/))) return month('?', m[1]) ?? `S:${s}`;
    if ((m = s.match(EN_MONTH_ONLY_RE))) return `M?-${EN_MONTHS[m[1].toLowerCase()]}`;
    if ((m = s.match(/^(?:(\d{4})(?:년)?\s*)?(상반기|하반기)$/))) return `H${m[1] || '?'}-${m[2] === '상반기' ? 1 : 2}`;
    if ((m = s.match(/^(\d{4})(?:\s*[- ]\s*|\s*)H([12])$/i))) return `H${m[1]}-${m[2]}`;
    if ((m = s.match(/^H([12])(?:\s+|-)(\d{4})$/i))) return `H${m[2]}-${m[1]}`;
    if ((m = s.match(/^H([12])$/i))) return `H?-${m[1]}`;
    if (weeks && (m = s.match(/^(\d{4})[- ]?W(\d{1,2})$/i)) && Number(m[2]) >= 1 && Number(m[2]) <= 53) return `W${m[1]}-${m[2].padStart(2, '0')}`;
    return `S:${s}`;
}

function utcDay(year, month, day) {
    const date = new Date(0);
    date.setUTCFullYear(year, month - 1, day);
    return +date;
}

export function periodBounds(key) {
    const match = key.match(/^([YHQMWD])(\d{4})(?:-(\d{1,2}))?(?:-(\d{2}))?$/);
    if (!match) return null;
    const [, kind, year, part, day] = match;
    if (kind === 'W') {
        // Weeks are compared only to weeks, so use their ISO year and number directly.
        const week = Number(year + part);
        return { start: week, end: week };
    }
    const width = { Y: 12, H: 6, Q: 3, M: 1, D: 1 }[kind];
    const month = part ? (+part - 1) * width + 1 : 1;
    const start = utcDay(+year, month, day ? +day : 1);
    return { start, end: day ? start : utcDay(+year, month + width, 0) };
}

const MEETS = { gte: (a, b) => a.start >= b.start, gt: (a, b) => a.start > b.end, lte: (a, b) => a.end <= b.end, lt: (a, b) => a.end < b.start };

/** The first and the last day of a period; its number in the year when the year is missing. */
export function periodEnds(key) {
    if (key[1] === '?') return { start: +key.slice(3), end: +key.slice(3) };
    if (key[0] !== 'W') return periodBounds(key);
    const start = weekStart(+key.slice(1, 5), +key.slice(6));
    return { start, end: start + 6 * 864e5 };
}

/**
 * Whether a period meets a condition that names one: September is within "up to 2026". No period meets a range that
 * has no common order with it, as a month without its year next to a date.
 */
export function periodMeets(op, key, asked) {
    if (['eq', 'ne'].includes(op)) return (key === asked) === (op === 'eq');
    const [yearless, dated] = [key, asked].map(one => one[1] === '?');
    return yearless === dated && (!yearless || key[0] === asked[0]) && MEETS[op](periodEnds(key), periodEnds(asked));
}

/** Monday of an ISO week: January 4 is always in the first one. */
function weekStart(year, week) {
    const fourth = utcDay(year, 1, 4);
    return fourth + ((week - 1) * 7 - (new Date(fourth).getUTCDay() + 6) % 7) * 864e5;
}

const PER_YEAR = { Y: 1, H: 2, Q: 4, M: 12 };

/** Whether a week, month, quarter, half or year is the one right after another. Undefined for days, on some of which nothing is counted, and for other labels. */
export function isNextPeriod(before, after) {
    const [a, b] = [before, after].map(key => key.match(/^([YHQMW])(\d{4}|\?)(?:-(\d{1,2}))?$/));
    if (!a || !b || a[1] !== b[1] || (a[2] === '?') !== (b[2] === '?')) return undefined;
    if (a[1] === 'W') return weekStart(+b[2], +b[3]) - weekStart(+a[2], +a[3]) === 7 * 864e5;
    const width = PER_YEAR[a[1]], part = +(b[3] ?? 1) - +(a[3] ?? 1);
    return a[2] === '?' ? (part + width) % width === 1 % width : (+b[2] - +a[2]) * width + part === 1;
}

/** How many of the periods, given in order and all of one kind, lie in the last so many years, quarters, months or weeks. Null where a period is longer than that. */
export function lastPeriods(keys, count, unit) {
    const parts = keys.map(key => key.match(/^([YHQMWD])(\d{4})(?:-(\d{1,2}))?(?:-(\d{2}))?$/));
    if (!parts.length || parts.some(part => !part) || !(count > 0)) return null;
    const kind = parts[0][1], months = { year: 12, quarter: 3, month: 1 }[unit] * count;
    if (unit === 'week' ? !'WD'.includes(kind) : 12 / (PER_YEAR[kind] ?? 12) > months) return null;
    const starts = parts.map(([key, , year, week]) => kind === 'W' ? weekStart(+year, +week) : periodBounds(key).start);
    const next = new Date(kind === 'W' ? starts.at(-1) + 7 * 864e5 : periodBounds(keys.at(-1)).end + 864e5);
    const from = unit === 'week' ? +next - count * 7 * 864e5 : utcDay(next.getUTCFullYear(), next.getUTCMonth() + 1 - months, next.getUTCDate());
    return starts.filter(start => start >= from).length || null;
}

export function periodRangeEnd(text, firstKey) {
    const key = periodKey(text, { compact: true });
    const year = firstKey.slice(1, 5);
    if (/^[MQH]\?-/.test(key)) return key.replace('?', year);
    if (/^\d{1,2}$/.test(text)) {
        if (firstKey.startsWith('D')) return periodKey(`${firstKey.slice(1, 8)}-${text}`);
        if (firstKey.startsWith('W')) return periodKey(`${year}-W${text}`);
        if (firstKey.startsWith('Q') || firstKey.startsWith('H')) return periodKey(`${year}${firstKey[0]}${Number(text)}`);
        return periodKey(`${year}-${text}`);
    }
    if (/^\d{1,2}[-./]\d{1,2}$/.test(text)) return periodKey(`${year}-${text}`);
    if (/^\d{1,2}월\s*\d{1,2}일$/.test(text)) return periodKey(`${year}년 ${text}`);
    if (/^W\d{1,2}$/i.test(text)) return periodKey(`${year}-${text}`);
    return key;
}

export const PERIOD_RANGE_SEPARATOR = /\s*(?:[~～〜–—]|\.\.)\s*/;
