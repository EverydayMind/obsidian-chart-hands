// How a series goes from one period to the next. A caller that gets the values alone counts the steps by eye:
// thirteen falling weeks were reported as twelve, and a series with three falls as rising all the time.

import { minus, tidy } from './exact.js';
import { isNextPeriod, periodKey } from './period.js';

const POINTS = 5;
const RUN = 2;
const NAMED = 4;

/** The longest unbroken run among the steps of one direction; the latest one where several are as long. */
function longestRun(steps, last) {
    const runs = [];
    for (const at of steps) {
        const run = runs[runs.length - 1];
        if (run?.to === at - 1) run.to = at;
        else runs.push({ from: at - 1, to: at });
    }
    const length = Math.max(0, ...runs.map(run => run.to - run.from));
    const longest = runs.filter(run => run.to - run.from === length);
    const run = longest[longest.length - 1];
    return length < RUN ? undefined : { ...run, length, more: longest.length - 1, toEnd: run.to === last };
}

/** Which periods lie above and below the period before, and the longest run each way. Where the period before is missing or has no value, the two are not compared and a run ends. */
export function seriesCourse(values, labels = []) {
    const up = [], down = [], alone = [], keys = labels.map(label => periodKey(String(label), { compact: true }));
    let points = 0, unchanged = 0, last = -1;
    values.forEach((value, i) => {
        if (!Number.isFinite(value)) return;
        points++;
        last = i;
        if (points === 1) return;
        const before = values[i - 1];
        if (!Number.isFinite(before) || keys.length && isNextPeriod(keys[i - 1], keys[i]) === false) { alone.push(i); return; }
        const step = minus(tidy(value), tidy(before));
        if (step) (step > 0 ? up : down).push(i); else unchanged++;
    });
    return points < POINTS ? undefined : { up, down, unchanged, alone, rise: longestRun(up, last), fall: longestRun(down, last) };
}

const times = (n, ko) => ko ? `${n}번` : n === 0 ? 'never' : n === 1 ? 'once' : `${n} times`;

/** A change and its two ends. Without its own rate, a caller put the rate of another stretch beside it. */
const spanText = ({ from, to, change, rate }) => `${from.label} ${from.display} → ${to.label} ${to.display}, ${change}${rate ? ` (${rate})` : ''}`;

function runText(run, rising, ko) {
    const { length, more, toEnd } = run;
    const span = spanText(run);
    return ko
        ? `가장 긴 연속 ${rising ? '증가' : '감소'} ${length}번(${span})${toEnd ? ', 마지막 기간까지 이어짐' : ''}${more ? `, 같은 길이가 ${more}번 더 있음` : ''}`
        : `longest run of ${rising ? 'rises' : 'falls'}: ${length} (${span})${toEnd ? ', up to the last period' : ''}${more ? `, ${more} more as long` : ''}`;
}

/** From the first period to the last. Told only the change since the lowest value, a caller wrote it beside the first one. */
function wholeText(whole, runs, ko) {
    if (!whole.change || runs.some(run => run?.toEnd && run.from.label === whole.from.label)) return '';
    return `${ko ? '처음부터 마지막까지' : 'first to last'} ${spanText(whole)}`;
}

/** One line about a course whose steps and runs carry the labels and the values as displayed. */
export function courseLine({ whole, up, down, unchanged, alone = [], rise, fall }, { name = '', by, max, min } = {}, locale = 'ko') {
    const ko = locale === 'ko';
    const steps = (labels, korean, english) => {
        const list = labels.length && labels.length <= NAMED ? `(${labels.join(', ')})` : '';
        return ko ? `${korean} 때 ${times(labels.length, ko)}${list}` : `${english} ${times(labels.length, ko)}${list && ` ${list}`}`;
    };
    const parts = [
        whole ? wholeText(whole, [rise, fall], ko) : '',
        max && min ? ko ? `최고 ${max.display}(${max.label}), 최저 ${min.display}(${min.label})` : `highest ${max.display} (${max.label}), lowest ${min.display} (${min.label})` : '',
        `${ko ? '앞 기간보다 ' : 'against the period before '}${[steps(up, '오른', 'up'), steps(down, '내린', 'down'),
            unchanged ? ko ? `같은 때 ${times(unchanged, ko)}` : `unchanged ${times(unchanged, ko)}` : '',
            alone.length ? steps(alone, '바로 앞 기간의 값이 없어 견주지 않은', 'period before missing') : ''].filter(Boolean).join(', ')}`,
        rise && runText(rise, true, ko), fall && runText(fall, false, ko)
    ];
    return `${ko ? `${name ? `${name} ` : ''}흐름${by ? `(${by} 순)` : ''}` : `Course${name ? ` of ${name}` : ''}${by ? ` by ${by}` : ''}`}: ${parts.filter(Boolean).join(' · ')}`.replace(/\p{Cc}/gu, ' ');
}
