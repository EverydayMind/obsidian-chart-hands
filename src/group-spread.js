import { differenceText } from './chart-facts.js';
import { minus, tidy } from './exact.js';

// The columns in which the groups lie furthest apart. The lists of two groups are ranked each by its own values, and
// a caller that held them side by side named the second largest difference.

const GROUPS = 4;
const RANKS = 3;
const ITEMS = 5;

export function groupSpread(columns, groups, strings, decimals, unit) {
    if (columns.length < 2 || groups.length < 2 || groups.length > GROUPS) return undefined;
    const gaps = columns.flatMap((column, c) => {
        const items = groups.map((group, g) => ({ group: group.group, value: group.values[c], display: strings[g][c] })).filter(({ value }) => value !== null);
        if (items.length < 2) return [];
        const [highest, lowest] = [(a, b) => b.value > a.value, (a, b) => b.value < a.value].map(better => items.reduce((a, b) => better(a, b) ? b : a));
        const difference = tidy(minus(highest.value, lowest.value));
        return difference > 0 ? [{ column, difference, display: differenceText(difference, unit, decimals).replace(/^\+/, ''), highest, lowest }] : [];
    }).sort((a, b) => b.difference - a.difference);
    const ranked = gaps.map(gap => ({ rank: 1 + gaps.filter(other => other.difference > gap.difference).length, ...gap })).filter(({ rank }) => rank <= RANKS);
    return ranked.length ? ranked.slice(0, ITEMS) : undefined;
}

export function spreadLine(spread, locale) {
    if (!spread) return [];
    const ko = locale === 'ko';
    const items = spread.map(({ rank, column, display, highest, lowest }) => ko
        ? `${rank}위 ${column} ${display}(${highest.group} ${highest.display}, ${lowest.group} ${lowest.display})`
        : `#${rank} ${column} ${display} (${highest.group} ${highest.display}, ${lowest.group} ${lowest.display})`).join(', ');
    return [ko ? `집단 사이 차이가 큰 열(가장 큰 집단 − 가장 작은 집단): ${items}` : `Largest differences between the groups (highest − lowest): ${items}`];
}
