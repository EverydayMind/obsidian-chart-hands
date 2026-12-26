import { inspectColumn } from './column-roles.js';
import { FILTER_LIMIT, parseCell, selectRows } from './eda.js';

export function validateJoinSpec(spec, locale) {
    const ko = locale === 'ko';
    if (!spec || typeof spec !== 'object' || Array.isArray(spec)
        || Object.keys(spec).some(key => !['path', 'table', 'on', 'right_on', 'columns', 'filter'].includes(key))) {
        throw new Error(ko ? 'join은 path, table, on, right_on, columns, filter만 받는 객체입니다.'
            : 'join must be an object with only path, table, on, right_on, columns and filter.');
    }
    if (typeof spec.path !== 'string' || !spec.path.trim() || spec.path.length > 4096) {
        throw new Error(ko ? 'join.path에 1~4096자의 볼트 상대 경로를 주세요.' : 'join.path requires a vault-relative path of 1–4096 characters.');
    }
    if (spec.table !== undefined && (!Number.isInteger(spec.table) || spec.table < 1 || spec.table > 1000)) {
        throw new Error(ko ? 'join.table은 1~1000의 정수여야 합니다.' : 'join.table must be an integer from 1 to 1000.');
    }
    if (typeof spec.on !== 'string' || (spec.right_on !== undefined && typeof spec.right_on !== 'string')) {
        throw new Error(ko ? 'join.on과 선택적 join.right_on에는 키 열 이름을 주세요.' : 'Provide key column names in join.on and optional join.right_on.');
    }
    const { columns } = spec;
    if (columns !== undefined && (!Array.isArray(columns) || columns.length < 1 || columns.length > 20
        || columns.some(name => typeof name !== 'string') || new Set(columns).size !== columns.length)) {
        throw new Error(ko ? 'join.columns에는 서로 다른 열 이름을 1~20개 주세요.' : 'Provide 1–20 distinct column names in join.columns.');
    }
}

const fileCell = (dataset, row, index) => dataset.originalCells?.get(row)?.[index] ?? row[index];
const oneLine = value => value.replace(/\p{Cc}/gu, ' ');

function duplicateHint(dataset, entries, keyIndex) {
    for (const [index, column] of dataset.headers.entries()) {
        if (index === keyIndex || dataset.headers.indexOf(column) !== dataset.headers.lastIndexOf(column)) continue;
        if (inspectColumn({ ...dataset, rows: entries }, index).role !== 'category') continue;
        const values = entries.map(row => row[index].trim()).filter(Boolean);
        const counts = new Map();
        for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1);
        const value = values.find(value => counts.get(value) === 1 && !parseCell(value));
        if (value !== undefined) {
            const filter = [{ column, op: 'eq', value }];
            if (selectRows({ ...dataset, rows: entries }, filter).length === 1) return JSON.stringify(filter);
        }
    }
    return '';
}

export function joinDatasets(left, right, spec, locale, names) {
    validateJoinSpec(spec, locale);
    const ko = locale === 'ko';
    const { on, right_on: rightOn = on } = spec;
    const problems = [];
    const findColumn = (dataset, column, argument) => {
        const index = dataset.headers.indexOf(column);
        const duplicate = index >= 0 && index !== dataset.headers.lastIndexOf(column);
        if (index < 0 || duplicate) {
            const problem = duplicate ? (ko ? '중복된 열' : 'Ambiguous column') : (ko ? '모르는 열' : 'Unknown column');
            problems.push(`${argument}: ${problem} ${column}. ${ko ? '사용 가능한 열' : 'Available columns'}: ${dataset.headers.join(', ')}.`);
        }
        return index;
    };
    const leftIndex = findColumn(left, on, 'join.on');
    const rightIndex = findColumn(right, rightOn, 'join.right_on');
    const columns = spec.columns ?? right.headers.filter(name => name !== rightOn);
    const indexes = [...new Set(columns)].map(column => {
        if (column === rightOn) problems.push(ko ? `join.columns에 붙이는 표의 키 열 ${column}을 넣을 수 없습니다.`
            : `join.columns cannot include the joined table's key column ${column}.`);
        return findColumn(right, column, 'join.columns');
    });
    if (Array.isArray(spec.filter) && spec.filter.length <= FILTER_LIMIT) {
        spec.filter.forEach((condition, i) => {
            if (typeof condition?.column === 'string') findColumn(right, condition.column, `join.filter[${i}].column`);
        });
    }
    if (problems.length) throw new Error(problems.join('\n'));

    const rightRows = selectRows(right, spec.filter, locale, 'join.filter').map(({ row }) => row);
    const leftRole = inspectColumn(left, leftIndex, { axis: [left.headers[leftIndex]] });
    const rightRole = inspectColumn({ ...right, rows: rightRows }, rightIndex, { axis: [right.headers[rightIndex]] });
    const periods = leftRole.role === 'period' && rightRole.role === 'period';
    const keyFor = (row, index, role) => {
        const value = row[index].trim();
        return periods ? role.period.keyMap.get(value) ?? '' : value.normalize('NFC');
    };
    const byKey = new Map();
    for (const row of rightRows) {
        const key = keyFor(row, rightIndex, rightRole);
        if (!key) continue;
        if (!byKey.has(key)) byKey.set(key, []);
        byKey.get(key).push(row);
    }
    const duplicates = [...byKey.values()].filter(entries => entries.length > 1);
    if (duplicates.length) {
        const keys = duplicates.slice(0, 5).map(entries => {
            const key = oneLine(fileCell(right, entries[0], rightIndex));
            return ko ? `${key}(${entries.length}행)` : `${key} (${entries.length} rows)`;
        }).join(', ');
        const extra = duplicates.length - 5;
        const more = extra > 0 ? (ko ? ` … 외 ${extra}개` : ` … and ${extra} more`) : '';
        const hint = duplicateHint(right, duplicates[0], rightIndex);
        throw new Error(ko
            ? `join: ${names.rightPath}의 ${rightOn}에 같은 키가 여러 행입니다: ${keys}${more}. join.filter로 키마다 한 행만 남기세요.${hint ? ` 예: "filter":${hint}.` : ''}`
            : `join: ${rightOn} in ${names.rightPath} has duplicate keys: ${keys}${more}. Use join.filter to leave one row per key.${hint ? ` Example: "filter":${hint}.` : ''}`);
    }

    const usedNames = new Set([...left.headers, ...columns]);
    const basename = names.rightPath.split('/').at(-1);
    const table = right.table?.index;
    const tableSuffix = table ? `${basename}, ${ko ? '표' : 'table'} ${table}` : basename;
    const added = columns.map(column => {
        if (!left.headers.includes(column)) return column;
        let name = `${column} (${basename})`;
        if (usedNames.has(name) || (table && names.leftPath === names.rightPath)) name = `${column} (${tableSuffix})`;
        const stem = name;
        for (let i = 2; usedNames.has(name); i++) name = `${stem} (${i})`;
        usedNames.add(name);
        return name;
    });
    const matched = new Set();
    const unmatched = { count: 0, keys: [] };
    const unmatchedJoined = { count: 0, keys: [] };
    const addUnmatched = (summary, dataset, row, index) => {
        summary.count++;
        if (summary.keys.length < 5) summary.keys.push(fileCell(dataset, row, index));
    };
    const originalCells = new Map();
    const rows = left.rows.map(row => {
        const other = byKey.get(keyFor(row, leftIndex, leftRole))?.[0];
        if (other) matched.add(other);
        else addUnmatched(unmatched, left, row, leftIndex);
        const joined = [...row, ...indexes.map(i => other?.[i] ?? '')];
        if (left.originalCells?.has(row) || right.originalCells?.has(other)) {
            originalCells.set(joined, [
                ...row.map((_, i) => fileCell(left, row, i)),
                ...indexes.map(i => other ? fileCell(right, other, i) : '')
            ]);
        }
        return joined;
    });
    if (!matched.size) {
        const first = (dataset, rows, index) => JSON.stringify(rows.slice(0, 3).map(row => fileCell(dataset, row, index)));
        const a = first(left, left.rows, leftIndex), b = first(right, rightRows, rightIndex);
        const differentRoles = (leftRole.role === 'period') !== (rightRole.role === 'period');
        const periodColumn = leftRole.role === 'period' ? 'join.on' : 'join.right_on';
        throw new Error(ko
            ? `join: 맞는 키가 없습니다. 이 표의 첫 키: ${a}, 붙이는 표의 첫 키: ${b}.${differentRoles ? ` ${periodColumn}만 기간 열입니다.` : ''}`
            : `join: no keys matched. First keys in this table: ${a}; first keys in the joined table: ${b}.${differentRoles ? ` Only ${periodColumn} is a period column.` : ''}`);
    }
    for (const row of rightRows) {
        if (!matched.has(row)) addUnmatched(unmatchedJoined, right, row, rightIndex);
    }
    return {
        dataset: { ...left, headers: [...left.headers, ...added], rows, originalCells, columnOrigins: [
            ...left.headers.map((column, i) => left.columnOrigins?.[i] ?? { column, headers: left.headers }),
            ...indexes.map(i => right.columnOrigins?.[i] ?? { column: right.headers[i], headers: right.headers })
        ] },
        info: { path: names.rightPath, ...(table ? { table } : {}), on, ...(spec.right_on !== undefined ? { right_on: rightOn } : {}),
            columns: added, rows: rows.length, matchedRows: rows.length - unmatched.count, unmatched, unmatchedJoined }
    };
}
