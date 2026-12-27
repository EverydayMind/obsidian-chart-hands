const RANGE_OPS = new Set(['gt', 'gte', 'lt', 'lte']);

const FUNCTION_WORDS = {
    sum: ['합계', 'sum'],
    mean: ['평균', 'mean'],
    count: ['건수', 'count'],
    min: ['최솟값', 'minimum'],
    max: ['최댓값', 'maximum'],
    median: ['중앙값', 'median']
};

function isYearOrMonth(value) {
    const match = /^(\d{4})(?:[-./](\d{1,2}))?$/.exec(value);
    if (!match) return false;
    const year = Number(match[1]);
    if (year < 1900 || year > 2100) return false;
    if (match[2] === undefined) return true;
    const month = Number(match[2]);
    return month >= 1 && month <= 12;
}

export function formatConditions(conditions, locale = 'ko') {
    if (!Array.isArray(conditions) || !conditions.length) return '';
    const ko = locale === 'ko';
    // "*" tests each of the columns on its own.
    const filter = conditions.map(condition => condition.column === '*' ? { ...condition, column: ko ? '열마다' : 'in each column' } : condition);
    const bounds = new Map();
    for (const condition of filter) {
        if (!RANGE_OPS.has(condition.op)) continue;
        let list = bounds.get(condition.column);
        if (!list) bounds.set(condition.column, list = []);
        list.push(condition);
    }
    const ranges = new Map();
    for (const [column, list] of bounds) {
        if (list.length !== 2) continue;
        const low = list.find(condition => condition.op === 'gte');
        const high = list.find(condition => condition.op === 'lte');
        if (low && high) ranges.set(column, { low: low.value, high: high.value, emitted: false });
    }
    const picked = new Map();
    for (const { column, op, value } of filter) if (op === 'eq') picked.set(column, [...(picked.get(column) ?? []), value]);
    const parts = [];
    for (const { column, op, value } of filter) {
        if (RANGE_OPS.has(op) && ranges.has(column)) {
            const range = ranges.get(column);
            if (!range.emitted) {
                range.emitted = true;
                parts.push(ko ? `${column} ${range.low}~${range.high}` : `${column} ${range.low} to ${range.high}`);
            }
            continue;
        }
        switch (op) {
        case 'eq':
            // Several eq on one column pick any of the values: name them together, once.
            if (picked.has(column)) parts.push(`${column} ${picked.get(column).join(ko ? '·' : ', ')}`);
            picked.delete(column);
            break;
        case 'ne':
            parts.push(ko ? `${column} ${value} 제외` : `${column} not ${value}`);
            break;
        case 'gt':
            parts.push(ko ? `${column} ${value} 초과` : `${column} > ${value}`);
            break;
        case 'gte':
            parts.push(ko ? `${column} ${value} 이상` : `${column} ≥ ${value}`);
            break;
        case 'lt':
            parts.push(ko ? `${column} ${value} 미만` : `${column} < ${value}`);
            break;
        case 'lte':
            parts.push(ko ? `${column} ${value} 이하` : `${column} ≤ ${value}`);
            break;
        case 'prefix':
            parts.push(isYearOrMonth(value)
                ? `${column} ${value}`
                : ko ? `${column} 앞부분 ${value}` : `${column} starting with ${value}`);
            break;
        case 'contains':
            parts.push(ko ? `${column}에 ${value} 포함` : `${column} containing ${value}`);
            break;
        }
    }
    return parts.join(', ');
}

export function formatAnalysis(analysis, locale = 'ko') {
    const ko = locale === 'ko';
    const { type, columns, by, period, wide, countColumns } = analysis;
    const fn = FUNCTION_WORDS[analysis.function]?.[ko ? 0 : 1] ?? analysis.function;
    if (type === 'aggregate') {
        const [group, value] = columns;
        if (analysis.function === 'count' || value === undefined) return ko ? `${group}별 ${fn}` : `${fn} by ${group}`;
        return ko ? `${group}별 ${value} ${fn}` : `${fn} of ${value} by ${group}`;
    }
    if (type === 'compare') {
        if (period) {
            const span = `${period.base}→${period.target}`;
            if (wide) {
                const valueCols = columns.filter(name => name !== period.column);
                const list = valueCols.join(ko ? '·' : ', ');
                return ko ? `${list} ${fn} ${span}` : `${fn} of ${list} ${span}`;
            }
            const [group, value] = columns;
            return ko ? `${group}별 ${value} ${fn} ${span}` : `${fn} of ${value} by ${group} ${span}`;
        }
        const [group, value, reference] = columns;
        return ko ? `${group}별 ${value}·${reference} ${fn}` : `${fn} of ${value} and ${reference} by ${group}`;
    }
    if (type === 'pivot') {
        const [x, series, value] = columns;
        if (analysis.function === 'count' || value === undefined) return ko ? `${x}·${series}별 ${fn}` : `${fn} by ${x} and ${series}`;
        return ko ? `${x}·${series}별 ${value} ${fn}` : `${fn} of ${value} by ${x} and ${series}`;
    }
    if (type === 'summary') {
        const items = countColumns
            ? (ko ? `${columns.length}개 열` : `${columns.length} columns`)
            : columns.join(ko ? '·' : ', ');
        if (by !== undefined) return ko ? `${by}별 ${items} ${fn}` : `${fn} of ${items} by ${by}`;
        return ko ? `${items} ${fn}` : `${fn} of ${items}`;
    }
    return '';
}
