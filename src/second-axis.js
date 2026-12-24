import { isRecord } from './note-charts.js';

const TYPES = ['line', 'area', 'bar', 'combo'];
const plain = value => typeof value === 'string' ? value.trim() : '';
const unitOf = label => (/\(([^()]*)\)\s*$/.exec(label)?.[1] ?? label).replace(/\s+/g, '');
const wordsOf = label => label.replace(/\([^()]*\)/g, ' ').split(/[\s·,/]+/).filter(word => word.length > 1);

// How much more an entry is what the right-hand title says than what the left-hand title says.
function leaning(entry, left, right) {
    const name = plain(entry.name), column = plain(entry.column), text = `${name} ${column}`;
    const units = [unitOf(name), column.split('_').at(-1).replace(/\s+/g, '')];
    const fits = title => title ? wordsOf(title).filter(word => text.includes(word)).length + (units.includes(unitOf(title)) ? 1 : 0) : 0;
    return fits(right) - fits(left);
}

/**
 * The series a right-hand axis title belongs to when no series was put on that axis: the one whose name or unit it repeats,
 * else the only line of a combo. -1 when that leaves a choice, or when the caller set secondary.
 */
export function secondAxisSeries(args) {
    const series = args?.series, right = plain(args?.y2_title);
    if (!right || !TYPES.includes(args.type) || !Array.isArray(series) || series.length < 2 || !series.every(isRecord)
        || series.some(entry => Object.hasOwn(entry, 'secondary'))) return -1;
    const lean = series.map(entry => leaning(entry, plain(args.y_title), right));
    const named = lean.flatMap((value, i) => value > 0 ? [i] : []);
    if (named.length) return named.length === 1 ? named[0] : -1;
    const lines = args.type === 'combo' ? series.flatMap((entry, i) => entry.kind === 'line' ? [i] : []) : [];
    return lines.length === 1 && lean[lines[0]] === 0 ? lines[0] : -1;
}

/** The arguments with that series on the right-hand axis, and how the call was read. */
export function placeSecondAxis(args) {
    const index = secondAxisSeries(args);
    if (index < 0) return { args, changes: [] };
    const entry = args.series[index], name = (plain(entry.name) || plain(entry.column) || `series[${index}]`).slice(0, 60);
    return {
        args: { ...args, series: args.series.map((item, i) => i === index ? { ...item, secondary: true } : item) },
        changes: [{
            entry: `series[${index}].secondary`,
            ko: `y2_title이 있어 series[${index}] "${name}"에 secondary:true를 넣었습니다`,
            en: `put series[${index}] "${name}" on the right-hand axis (secondary:true), because y2_title was given`
        }]
    };
}
