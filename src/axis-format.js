const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
const DAY = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const DATETIME = /^\d{4}-\d{2}-\d{2}[ Tt]\d{1,2}:\d{2}/;
const YEAR = /^(?:19|20)\d{2}$|^2100$/;
const NUMBER = /^[-+]?(?:\d[\d,]*(?:\.\d*)?|\.\d+)(?:[eE][-+]?\d+)?$/;
const DATE = /^(?:-?\d{4}|\d{2})-\d{1,2}(?:-\d{1,2}(?:[ Tt]\d.*)?)?$/;
// A numeric axis would place 2025.10 on 2025.1.
const DOTTED_MONTH = /^(?:\d{4}|\d{2})\.(?:0?[1-9]|1[0-2])$/;
const MONTH_STEPS = [1, 2, 3, 6, 12, 24, 60, 120];
const MAX_TICKS = 13;
const MAX_DAY_TICKS = 9;
const DAY_MS = 86400000;

// Plotly strips this punctuation when testing numeric strings.
const bare = label => label.trim().replace(/^[$%#'",\s]+|[$%#'",\s]+$/g, '');
const isNumber = label => NUMBER.test(bare(label));
export const looksNumeric = label => isNumber(label) || DATE.test(label.trim());

const gcd = (a, b) => (b ? gcd(b, a % b) : a);
const pad = value => String(value).padStart(2, '0');
const oneWay = values => (values.every((value, i) => !i || value > values[i - 1]) ? 1
    : values.every((value, i) => !i || value < values[i - 1]) ? -1 : 0);
const gapsOf = values => {
    const sorted = [...values].sort((a, b) => a - b);
    return sorted.slice(1).map((value, i) => value - sorted[i]);
};
const monthIndex = label => Number(label.slice(0, 4)) * 12 + Number(label.slice(5, 7)) - 1;
const monthDate = (index, day) => `${Math.floor(index / 12)}-${pad(index % 12 + 1)}-${pad(day)}`;
const monthEdge = index => (Number.isInteger(index) ? monthDate(index, 1) : monthDate(Math.floor(index), 16));
const dayNumber = label => Date.UTC(+label.slice(0, 4), +label.slice(5, 7) - 1, +label.slice(8, 10)) / DAY_MS;

function monthTicks(first, last, unit, korean) {
    const step = [unit, ...MONTH_STEPS].find(n => n % unit === 0 && (last - first) / n < MAX_TICKS)
        ?? unit * Math.ceil(((last - first) / unit + 1) / MAX_TICKS);
    let start = first;
    for (let index = first; index < first + step; index += unit) {
        if (index % step === 0) {
            start = index;
            break;
        }
    }
    const yearOnly = step % 12 === 0 && start % 12 === 0;
    return {
        tick0: monthDate(start, 1),
        dtick: `M${step}`,
        tickformat: yearOnly ? (korean ? '%Y년' : '%Y') : korean ? '%-m월\n%Y년' : '%b\n%Y'
    };
}

function monthAxis(labels, korean) {
    const index = labels.map(monthIndex), first = Math.min(...index), last = Math.max(...index), gaps = gapsOf(index);
    // Bars use the narrowest gap as their width.
    const half = Math.min(...gaps) / 2;
    return {
        type: 'date',
        range: [monthEdge(first - half), monthEdge(last + half)],
        ...monthTicks(first, last, gaps.reduce(gcd, 0), korean),
        hoverformat: korean ? '%Y년 %-m월' : '%b %Y'
    };
}

function dayAxis(labels, korean) {
    const days = labels.map(dayNumber), first = Math.min(...days), last = Math.max(...days), gaps = gapsOf(days), unit = Math.min(...gaps);
    const label = labels[days.indexOf(first)];
    const axis = { type: 'date', hoverformat: korean ? '%Y년 %-m월 %-d일' : '%b %-d, %Y' };
    if (last - first > 200) {
        return { ...axis, ...monthTicks(monthIndex(label), monthIndex(labels[days.indexOf(last)]), 1, korean) };
    }
    axis.tickformat = korean ? '%-m월 %-d일\n%Y년' : '%b %-d\n%Y';
    if (gaps.some(gap => gap % unit)) return axis;
    const every = Math.ceil(((last - first) / unit + 1) / MAX_DAY_TICKS);
    return { ...axis, tick0: label, dtick: unit * every * DAY_MS };
}

function numberAxis(values, year) {
    const first = Math.min(...values), last = Math.max(...values), unit = gapsOf(values).reduce(gcd, 0);
    const every = Math.ceil(((last - first) / unit + 1) / MAX_TICKS);
    return { type: 'linear', tick0: first, dtick: unit * every, ...(year ? { tickformat: 'd' } : {}) };
}

export function labelAxis(labels, { bars = false, ordered = false, korean = false } = {}) {
    if (!labels.some(looksNumeric)) return null;
    const category = { type: 'category' };
    // A single numeric or date coordinate gives a bar no usable gap for its width.
    if (ordered || labels.length < 2 || new Set(labels).size < labels.length) return category;
    if (labels.every(label => MONTH.test(label))) return oneWay(labels.map(monthIndex)) ? monthAxis(labels, korean) : category;
    if (labels.every(label => DAY.test(label))) return oneWay(labels.map(dayNumber)) ? dayAxis(labels, korean) : category;
    if (labels.every(label => DATETIME.test(label))) return oneWay(labels.map(label => Date.parse(label))) ? null : category;
    if (!labels.every(isNumber) || labels.every(label => DOTTED_MONTH.test(label))) return category;
    const values = labels.map(label => Number(bare(label).replace(/,/g, ''))), direction = oneWay(values);
    if (!direction) return category;
    if (labels.every(label => YEAR.test(label))) {
        // Years listed newest first still read left to right.
        const gaps = gapsOf(values);
        return direction > 0 && (bars || gaps.every(gap => gap === gaps[0])) ? category : numberAxis(values, true);
    }
    if (bars) return category;
    return values.every(Number.isInteger) ? numberAxis(values, false) : null;
}
