// How a series goes from one period to the next. A caller that gets the values alone counts the steps by eye:
// thirteen falling weeks were reported as twelve, and a series with three falls as rising all the time.

const POINTS = 5;
const RUN = 2;
const NAMED = 4;

// 49.999999999999 is 50 that a division left a trace on.
const same = (a, b) => a === b || Math.abs(a - b) <= 5e-13 * Math.max(Math.abs(a), Math.abs(b));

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

/** Which periods lie above and below the period before, and the longest run each way. A period without a value ends a run. */
export function seriesCourse(values) {
    const up = [], down = [];
    let points = 0, unchanged = 0, last = -1;
    values.forEach((value, i) => {
        if (!Number.isFinite(value)) return;
        points++;
        last = i;
        const before = values[i - 1];
        if (!i || !Number.isFinite(before)) return;
        if (same(value, before)) unchanged++;
        else (value > before ? up : down).push(i);
    });
    return points < POINTS ? undefined : { up, down, unchanged, rise: longestRun(up, last), fall: longestRun(down, last) };
}

const times = (n, ko) => ko ? `${n}번` : n === 0 ? 'never' : n === 1 ? 'once' : `${n} times`;

function runText({ from, to, change, length, more, toEnd }, rising, ko) {
    const span = `${from.label} ${from.display} → ${to.label} ${to.display}, ${change}`;
    return ko
        ? `가장 긴 연속 ${rising ? '증가' : '감소'} ${length}번(${span})${toEnd ? ', 마지막 기간까지 이어짐' : ''}${more ? `, 같은 길이가 ${more}번 더 있음` : ''}`
        : `longest run of ${rising ? 'rises' : 'falls'}: ${length} (${span})${toEnd ? ', up to the last period' : ''}${more ? `, ${more} more as long` : ''}`;
}

/** One line about a course whose steps and runs carry the labels and the values as displayed. */
export function courseLine({ up, down, unchanged, rise, fall }, { name = '', by, max, min } = {}, locale = 'ko') {
    const ko = locale === 'ko';
    const steps = (labels, korean, english) => {
        const list = labels.length && labels.length <= NAMED ? `(${labels.join(', ')})` : '';
        return ko ? `${korean} 때 ${times(labels.length, ko)}${list}` : `${english} ${times(labels.length, ko)}${list && ` ${list}`}`;
    };
    const parts = [
        max && min ? ko ? `최고 ${max.display}(${max.label}), 최저 ${min.display}(${min.label})` : `highest ${max.display} (${max.label}), lowest ${min.display} (${min.label})` : '',
        `${ko ? '앞 기간보다 ' : 'against the period before '}${[steps(up, '오른', 'up'), steps(down, '내린', 'down'),
            unchanged ? ko ? `같은 때 ${times(unchanged, ko)}` : `unchanged ${times(unchanged, ko)}` : ''].filter(Boolean).join(', ')}`,
        rise && runText(rise, true, ko), fall && runText(fall, false, ko)
    ];
    return `${ko ? `${name ? `${name} ` : ''}흐름${by ? `(${by} 순)` : ''}` : `Course${name ? ` of ${name}` : ''}${by ? ` by ${by}` : ''}`}: ${parts.filter(Boolean).join(' · ')}`.replace(/\p{Cc}/gu, ' ');
}
