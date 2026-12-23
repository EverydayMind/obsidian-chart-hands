import { periodKey, periodRangeEnd, PERIOD_RANGE_SEPARATOR } from './period.js';

const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const dateParts = key => /^([YMDQHW])(\d{4})(?:-(\d{1,2}))?(?:-(\d{2}))?$/.exec(key)?.slice(1);

export function periodWords(text, locale) {
    if (typeof text !== 'string') return null;
    const ko = locale === 'ko';
    const ends = text.trim().split(PERIOD_RANGE_SEPARATOR);
    if (ends.length > 2) return null;
    const firstKey = periodKey(ends[0], { compact: true });
    const first = dateParts(firstKey);
    if (!first) return null;
    const part = (kind, value) => kind === 'M' || kind === 'D' ? months[+value - 1] : `${kind}${value}`;
    const full = ([kind, year, value, day]) => {
        if (kind === 'Y') return ko ? `${year}년` : year;
        if (kind === 'D') return ko ? `${year}년 ${+value}월 ${+day}일` : `${part(kind, value)} ${+day}, ${year}`;
        if (!ko) return `${part(kind, value)} ${year}`;
        const half = +value === 1 ? '상반기' : '하반기';
        return `${year}년 ${kind === 'H' ? half : `${+value}${{ M: '월', Q: '분기', W: '주' }[kind]}`}`;
    };
    if (ends.length === 1) return full(first);
    const lastKey = periodRangeEnd(ends[1], firstKey);
    const last = dateParts(lastKey);
    if (!last) return null;
    if (firstKey === lastKey) return full(first);
    const [kind, year, a] = first;
    const [lastKind, lastYear, b] = last;
    const separator = ko ? '~' : '–';
    if (kind === 'Y' && lastKind === 'Y') return `${year}${separator}${lastYear}${ko ? '년' : ''}`;
    if (kind === lastKind && year === lastYear && ['M', 'Q', 'W'].includes(kind)) {
        return ko ? `${year}년 ${+a}~${+b}${{ M: '월', Q: '분기', W: '주' }[kind]}` : `${part(kind, a)}–${part(kind, b)} ${year}`;
    }
    return `${full(first)}${separator}${full(last)}`;
}
