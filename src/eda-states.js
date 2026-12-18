import { columnFacts, compareNatural, compareText } from './eda.js';
import { periodKey } from './period.js';

function stateHistory(group, entries, periods, positions) {
    const blankPeriods = [], conflicts = [], observations = [];
    const ordered = [...entries].sort(([a], [b]) => positions.get(a) - positions.get(b));
    for (const [period, states] of ordered) {
        if (states.has('')) blankPeriods.push(period);
        const observed = [...states].filter(Boolean);
        if (observed.length > 1) conflicts.push({ period, states: observed });
        if (observed.length === 1) observations.push({ period, state: observed[0] });
    }
    const runs = [], changes = [], missingPeriods = [];
    let previous;
    for (const observation of observations) {
        const { period, state } = observation;
        const gap = previous ? periods.slice(positions.get(previous.period) + 1, positions.get(period)) : [];
        for (const missing of gap) missingPeriods.push(missing);
        if (previous?.state === state) {
            runs.at(-1).to = period;
            runs.at(-1).periods++;
        } else {
            runs.push({ state, from: period, to: period, periods: 1 });
            if (previous) changes.push({ from: previous.state, to: state, lastSeen: previous.period, firstSeen: period, ...(gap.length ? { gap } : {}) });
        }
        previous = observation;
    }
    const first = observations[0] ?? null, last = observations.at(-1) ?? null;
    return { group, first, last, changeCount: changes.length, runs, changes, missingPeriods, conflicts, blankPeriods,
        ...(last && last.period !== periods.at(-1) ? { endsBeforeData: true } : {}) };
}

export function analyzeStates(dataset, spec, [gi, pi, si], locale) {
    const ko = locale === 'ko';
    const limit = spec.limit ?? 20, offset = spec.offset ?? 0;
    if (!Number.isInteger(limit) || limit < 1 || limit > 50) throw new Error(ko
        ? 'states limit은 1~50의 정수여야 합니다.' : 'states limit must be an integer from 1 to 50.');
    if (!Number.isSafeInteger(offset) || offset < 0) throw new Error(ko
        ? 'states offset은 0~9007199254740991의 정수여야 합니다.' : 'states offset must be an integer from 0 to 9007199254740991.');
    const { rows, headers } = dataset;
    const facts = columnFacts(rows, si);
    const distinct = new Set(rows.map(row => row[si].trim()).filter(Boolean));
    const numeric = distinct.size > 0 && facts.invalidRows === 0;
    if (numeric || distinct.size > 20) {
        const example = JSON.stringify({ type: 'pivot', columns: [headers[pi], headers[gi], headers[si]], function: 'mean' });
        const countExample = JSON.stringify({ type: 'pivot', columns: [headers[si], headers[gi]], function: 'count' });
        const reason = distinct.size > 20 ? ko ? ` 서로 다른 상태가 ${distinct.size}개입니다(최대 20개).` : ` Found ${distinct.size} distinct states (maximum 20).` : '';
        throw new Error(ko
            ? `states는 범주 값(단계·상태) 열에 씁니다.${reason} 숫자 열의 기간별 변화는 pivot [기간 열, 집단 열, 값 열] 또는 compare(period)로 볼 수 있습니다. 예: ${numeric ? example : countExample}`
            : `Use states with a category column (stage or status).${reason} Pivot [period, group, value] or compare with period shows changes in a numeric column. Example: ${numeric ? example : countExample}`);
    }
    const byGroup = new Map(), keys = new Map(), canonical = new Map();
    for (const row of rows) {
        const period = row[pi].trim();
        if (period && !keys.has(period)) {
            const key = periodKey(period);
            keys.set(period, key);
            if (!canonical.has(key)) canonical.set(key, period);
        }
    }
    const textOrder = [...keys.values()].some(key => key.startsWith('S:'));
    const periodOf = raw => textOrder ? raw : canonical.get(keys.get(raw));
    const periods = textOrder ? [...keys.keys()].sort(compareNatural)
        : [...canonical.keys()].sort(compareText).map(key => canonical.get(key));
    const positions = new Map(periods.map((period, i) => [period, i]));
    const firstSeen = new Map();
    let excludedRows = 0;
    for (const [i, row] of rows.entries()) {
        const period = periodOf(row[pi].trim()), group = row[gi].trim(), state = row[si].trim();
        if (!group || !period) { excludedRows++; continue; }
        if (!byGroup.has(group)) byGroup.set(group, new Map());
        const byPeriod = byGroup.get(group);
        if (!byPeriod.has(period)) byPeriod.set(period, new Set());
        byPeriod.get(period).add(state);
        if (state) {
            const position = positions.get(period);
            if (!firstSeen.has(state) || position < firstSeen.get(state).position) firstSeen.set(state, { position, i });
        }
    }
    const stateOrder = [...firstSeen.entries()].sort(([, a], [, b]) => a.position - b.position || a.i - b.i).map(([state]) => state);
    const counts = new Map();
    let changedGroups = 0, unchangedGroups = 0;
    const groups = [];
    let i = 0;
    for (const [group, entries] of byGroup) {
        if (i >= offset && i - offset < limit) groups.push(stateHistory(group, entries, periods, positions));
        i++;
        let last, lastPosition = -1;
        const observedStates = new Set();
        for (const [period, states] of entries) {
            const observed = [...states].filter(Boolean);
            if (observed.length !== 1) continue;
            observedStates.add(observed[0]);
            if (positions.get(period) > lastPosition) {
                last = observed[0];
                lastPosition = positions.get(period);
            }
        }
        if (observedStates.size > 1) changedGroups++;
        else if (observedStates.size === 1) unchangedGroups++;
        if (last !== undefined) counts.set(last, (counts.get(last) ?? 0) + 1);
    }
    const next = offset + groups.length;
    return { type: 'states', columns: spec.columns, groups, offset,
        periods: { first: periods[0] ?? null, last: periods.at(-1) ?? null, count: periods.length },
        ...(textOrder ? { periodOrder: 'text' } : {}),
        groupCount: byGroup.size, lastStateCounts: Object.fromEntries(stateOrder.filter(state => counts.has(state)).map(state => [state, counts.get(state)])),
        changedGroups, unchangedGroups, stateOrder, excludedRows,
        ...(next < byGroup.size ? { nextOffset: next } : {}) };
}

function describeStateGroup(group, last, ko) {
    const range = (from, to) => from === to ? from : ko ? `${from}~${to}` : `${from}–${to}`;
    const segments = group.runs.flatMap((run, i) => {
        const gap = group.changes[i - 1]?.gap;
        const span = range(run.from, run.to);
        const state = group.runs.length === 1 ? ko ? `${run.state} 그대로` : `${run.state} unchanged` : run.state;
        const description = ko ? `${state}(${span}, ${run.periods}개 기간)` : `${state} (${span}, ${run.periods} periods)`;
        if (!gap) return [description];
        const missing = range(gap[0], gap.at(-1));
        return [ko ? `[${missing} 관측 없음]` : `[no observation ${missing}]`, description];
    });
    const details = [];
    if (group.conflicts.length) {
        const list = group.conflicts.map(({ period, states }) => `${period} ${states.join('·')}`).join(', ');
        details.push(ko ? `같은 기간 상충: ${list}` : `conflicting states in the same period: ${list}`);
    }
    if (group.blankPeriods.length) details.push(ko ? `빈 상태: ${group.blankPeriods.join(', ')}` : `blank states: ${group.blankPeriods.join(', ')}`);
    if (group.endsBeforeData) details.push(ko
        ? `마지막 관측 ${group.last.period}, 자료 마지막 기간 ${last}에는 관측 없음`
        : `last observed ${group.last.period}, no observation in the final data period ${last}`);
    const history = segments.join(' → ') || (ko ? '관측 없음' : 'no observations');
    return `${group.group}: ${history}${details.map(detail => ` (${detail})`).join('')}`;
}

export function statesPresentation(result, dataset, locale) {
    const ko = locale === 'ko';
    const { periods, groups, groupCount, lastStateCounts, stateOrder, changedGroups, unchangedGroups, excludedRows, offset, nextOffset } = result;
    const range = periods.count ? `${periods.first}${ko ? '~' : '–'}${periods.last}` : '—';
    const lines = [ko
        ? `기간 ${range}(${periods.count}개), 집단 ${groupCount}개. 상태는 자료에 나타난 차례로 적었습니다(높낮이는 자료에 없음).`
        : `Periods ${range} (${periods.count}), ${groupCount} groups. States are listed in order of appearance. The data provides no severity ranking.`];
    if (result.periodOrder === 'text') lines.push(ko ? '기간으로 읽히지 않는 값이 있어 기간을 글자의 자연 순서로 정렬했습니다.' : 'Some values could not be read as periods, so periods were sorted in natural text order.');
    for (const group of groups.slice(0, 8)) lines.push(describeStateGroup(group, periods.last, ko));
    if (groups.length > 8) lines.push(ko ? `나머지 ${groups.length - 8}개 집단은 groups에 있습니다.` : `The other ${groups.length - 8} groups on this page are in groups.`);
    const counts = stateOrder.filter(state => Object.hasOwn(lastStateCounts, state)).map(state => `${state} ${lastStateCounts[state]}`).join(', ') || '—';
    lines.push(ko
        ? `마지막 관측 상태별 집단 수: ${counts}. 바뀐 집단 ${changedGroups}개, 그대로 ${unchangedGroups}개.`
        : `Groups by last observed state: ${counts}. Changed: ${changedGroups}, unchanged: ${unchangedGroups}.`);
    if (excludedRows) lines.push(ko ? `집단 또는 기간이 빈 ${excludedRows}행을 뺐습니다.` : `Excluded ${excludedRows} rows with a blank group or period.`);
    if (nextOffset !== undefined) lines.push(ko
        ? `집단 ${offset + 1}~${nextOffset}을 돌려줬습니다. 나머지는 offset ${nextOffset}으로 이어서 받으세요.`
        : `Returned groups ${offset + 1}–${nextOffset}. Continue with offset ${nextOffset}.`);
    const numeric = dataset.headers.filter((_, i) => columnFacts(dataset.rows, i).strictNumeric);
    if (numeric.length) {
        const [group, period] = result.columns;
        const example = JSON.stringify({ type: 'pivot', columns: [period, group, ko ? '<값 열>' : '<value column>'], function: 'mean' });
        const names = numeric.slice(0, 6).join(', ');
        const rest = numeric.length - 6;
        lines.push(ko
            ? `숫자 열의 기간별 변화를 차트로 그리려면 eda_analyze에 ${example}를 주고 그 chartArgs를 build_chart에 줍니다. 숫자 열: ${names}${rest > 0 ? ` 외 ${rest}개` : ''}.`
            : `To chart changes in a numeric column over time, give eda_analyze ${example} and pass its chartArgs to build_chart. Numeric columns: ${names}${rest > 0 ? ` and ${rest} more` : ''}.`);
    }
    return lines.join('\n');
}
