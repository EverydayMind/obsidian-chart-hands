import { findTables, fenceClose, fenceOpen } from './markdown-table.js';
import { parseDataset } from './eda.js';

const tr = (locale, ko, en) => locale === 'ko' ? ko : en;
const rawLines = text => text.split(/\r\n|\n|\r/);
const tableEnd = table => table.rows.at(-1)?.line ?? table.startLine + 1;

export function captureTable(text, table) {
    return captureTableLines(rawLines(text), table);
}

function captureTableLines(lines, table) {
    const endLine = tableEnd(table);
    return {
        index: table.index, startLine: table.startLine, endLine, headers: table.headers,
        lines: lines.slice(table.startLine - 1, endLine)
    };
}

export function cursorTableFinder(parse = findTables) {
    let lastText, tables, lines;
    return (editor, locale) => {
        const line = editor.getCursor().line;
        if (!editor.getLine(line)?.includes('|')) return;
        const text = editor.getValue();
        if (text !== lastText) {
            lastText = text;
            lines = undefined;
            try { tables = parse(text, locale); }
            catch { tables = []; }
        }
        const table = tables.find(item => item.startLine <= line + 1 && line + 1 <= tableEnd(item));
        if (table) return { text, table: captureTableLines(lines ??= rawLines(text), table), tables };
    };
}

export function locateTable(text, original, locale) {
    const lines = rawLines(text);
    const matchesAt = start => original.lines.every((line, index) => line === lines[start - 1 + index]);
    let tables;
    try { tables = findTables(text, locale); }
    catch { return { status: 'changed' }; }
    const matches = tables.filter(table => tableEnd(table) - table.startLine + 1 === original.lines.length && matchesAt(table.startLine));
    const same = matches.find(table => table.startLine === original.startLine);
    if (same) return { status: 'same', table: captureTable(text, same) };
    if (matches.length > 1) return { status: 'ambiguous' };
    if (matches.length === 1) return { status: 'moved', table: captureTable(text, matches[0]) };
    return { status: 'changed' };
}

export const DATA_TEXT_LIMIT = 5 * 1024 * 1024;

export function readCsv(text, locale) {
    try { return parseDataset(text); }
    catch (error) {
        const messages = {
            'CSV rows must have the same number of fields as the header.': ['CSV의 칸 수가 머리글과 다른 줄이 있습니다.', 'Some CSV rows have a different number of cells from the header.'],
            'CSV requires 1–100 unique, nonempty column names of at most 100 characters.': ['머리글은 1~100개이며 각각 비지 않고 서로 달라야 합니다. 이름은 100자까지입니다.', 'Use 1–100 unique, nonempty headers of at most 100 characters.'],
            'CSV is empty.': ['CSV에 내용이 없습니다.', 'The CSV is empty.'],
            'Malformed CSV quoting.': ['CSV에서 따옴표의 위치를 확인하세요.', 'Check the placement of quotation marks in the CSV.'],
            'Unclosed quoted CSV field.': ['CSV에 닫히지 않은 따옴표가 있습니다.', 'The CSV contains an unclosed quote.'],
            'CSV exceeds 100000 data rows.': ['CSV는 자료 행 100,000개까지 읽을 수 있습니다.', 'The CSV can have up to 100,000 data rows.']
        };
        const translated = messages[error.message];
        throw new Error(translated ? tr(locale, ...translated) : error.message);
    }
}

export const goalNames = {
    auto: ['자동', 'Automatic'], trend: ['추이', 'Trend'], compare: ['비교', 'Comparison'],
    rank: ['순위', 'Ranking'], share: ['비중', 'Share'], distribution: ['분포', 'Distribution'],
    relationship: ['관계', 'Relationship'], target: ['목표 대비', 'Against a target'],
    change: ['변화', 'Change'], matrix: ['교차', 'Matrix']
};
export const chartNames = {
    line: ['꺾은선', 'Line'], area: ['영역', 'Area'], bar: ['세로 막대', 'Column'], barh: ['가로 막대', 'Bar'],
    combo: ['혼합', 'Combination'], scatter: ['산점도', 'Scatter'], bubble: ['거품', 'Bubble'],
    pie: ['원형', 'Pie'], donut: ['도넛', 'Donut'], treemap: ['트리맵', 'Treemap'], sunburst: ['선버스트', 'Sunburst'],
    waterfall: ['폭포', 'Waterfall'], funnel: ['깔때기', 'Funnel'], histogram: ['히스토그램', 'Histogram'],
    box: ['상자 그림', 'Box plot'], violin: ['바이올린', 'Violin'], heatmap: ['히트맵', 'Heatmap'],
    radar: ['레이더', 'Radar'], indicator: ['지표', 'Indicator']
};
export const aggregateNames = {
    sum: ['합계', 'Sum'], mean: ['평균', 'Mean'], count: ['개수', 'Count'],
    min: ['최솟값', 'Minimum'], max: ['최댓값', 'Maximum'], median: ['중앙값', 'Median']
};
export const localizedName = (names, key, locale) => names[key]?.[locale === 'ko' ? 0 : 1];

export function columnSummary(column, locale) {
    const type = {
        number: tr(locale, '숫자', 'Number'),
        text: tr(locale, '글자', 'Text'),
        empty: tr(locale, '빈 열', 'Empty')
    }[column.type] + (column.type === 'number' && column.unit ? ` (${column.unit})` : '');
    const percent = new Intl.NumberFormat(locale, { style: 'percent', maximumFractionDigits: 1 }).format(column.missingRate);
    const cells = [column.name, type, tr(locale, `빈 칸 ${column.missing} (${percent})`, `${column.missing} blank (${percent})`),
        tr(locale, `서로 다른 값 ${column.distinct}`, `${column.distinct} distinct`)];
    const details = column.statistics
        ? ['min', 'median', 'mean', 'max', 'count'].map(key =>
            `${localizedName(aggregateNames, key, locale)} ${column.statistics[key] ?? '—'}`)
        : (column.top ?? []).map(({ value, count }) => tr(locale, `${value} · ${count}개`, `${value} · ${count}`));
    if (column.mixedUnits?.length) {
        const units = column.mixedUnits.map(unit => unit || tr(locale, '단위 없음', 'no unit')).join(', ');
        details.push(tr(locale, `단위가 섞였습니다. ${units}`, `Mixed units. ${units}`));
    }
    if (column.leadingZeros) details.push(tr(locale, '앞자리가 0인 값이 있습니다(코드일 수 있음).', 'Some values have leading zeros and may be codes.'));
    return { cells, text: cells.join(' · '), details };
}

export function profileMarkdown(columns, locale) {
    const headings = tr(locale, ['열', '종류', '빈 칸', '서로 다른 값'], ['Column', 'Type', 'Blank cells', 'Distinct values']);
    const row = cells => '| ' + cells.map(cell => String(cell).replace(/\\/g, '\\\\').replace(/\|/g, '\\|').replace(/[\r\n]+/g, ' ')).join(' | ') + ' |';
    return [row(headings), row(headings.map(() => '---')), ...columns.map(column => row(columnSummary(column, locale).cells))].join('\n');
}

export function needsModel(result, rows, locale) {
    const needs = new Set([...(result.needs ?? []), ...result.candidates.flatMap(candidate => candidate.needs ?? [])]);
    const messages = [];
    if (needs.has('goal')) messages.push(tr(locale, '자료 모양으로 고를 후보가 없습니다. 목적을 고르세요.', 'No candidate fits the data shape. Choose a purpose.'));
    if (needs.has('label')) messages.push(tr(locale, '항목 열을 고르세요.', 'Choose a label column.'));
    if (needs.has('values')) messages.push(tr(locale, '값 열을 고르세요.', 'Choose value columns.'));
    if (needs.has('filter')) messages.push(tr(locale,
        `행이 ${rows}개라 이 목적은 그릴 수 없습니다(200행까지). 다른 목적을 고르거나 표를 줄이세요.`,
        `This purpose can plot up to 200 rows. The data has ${rows} rows. Choose another purpose or shorten the table.`));
    return {
        messages,
        openColumns: needs.has('label') || needs.has('values'),
        aggregate: needs.has('function'),
        periodColumn: needs.has('period.column'),
        periods: needs.has('period.column') || needs.has('period.base') || needs.has('period.target'),
        target: needs.has('target.value')
    };
}

export function candidateModel(candidate, locale) {
    const { built, build, failure } = candidate;
    const source = built?.source;
    const analysis = source?.analysis ?? build?.source?.analysis;
    const group = ['aggregate', 'compare', 'pivot'].includes(analysis?.type) ? analysis.columns[0] : undefined;
    const label = analysis?.by ?? group ?? build?.source?.labels ?? build?.source?.x;
    const values = analysis?.columns ?? build?.series?.flatMap(series => [series.column, series.sizeColumn].filter(Boolean)) ?? [];
    const columns = [...new Set(values)].filter(value => value !== label).join(', ');
    const details = [
        [label, columns].filter(Boolean).join(' → '),
        localizedName(aggregateNames, analysis?.function, locale),
        source && tr(locale, `쓴 행 ${source.rows}개`, `${source.rows} rows used`)
    ].filter(Boolean);
    let reason;
    if (failure?.code === 'NO_VALID_DATA') reason = tr(locale, '유효한 값이 없습니다.', 'There are no valid values to plot.');
    else if (failure?.code === 'INVALID_CHART') reason = tr(locale, `차트 검사에서 ${failure.problems}건을 확인했습니다.`, `Chart validation reported ${failure.problems} findings.`);
    else if (failure?.code === 'RESULT_TOO_LARGE') reason = tr(locale, '자료가 차트 크기 한도를 넘습니다.', 'The data exceeds the chart size limit.');
    else if (failure?.code === 'INTERNAL') reason = tr(locale, '차트를 준비하지 못했습니다. 다시 실행하세요.', 'The chart could not be prepared. Run again.');
    else if (failure) reason = failure.message;
    return { name: localizedName(chartNames, candidate.type, locale), details, reason };
}

export function chartMarkdown(built, format, locale) {
    if (!built) return {};
    const facts = built.factLines?.map(line => `- ${line}`).join('\n');
    if (format !== 'static') return { text: built.reportSnippet ?? [built.block, facts].filter(Boolean).join('\n\n') };
    if (!built.staticBlock) return { reason: built.staticBlockMissing === 'too_long'
        ? tr(locale, '자료가 커서 그림 차트로 만들 수 없습니다.', 'The data is too large for an image chart.')
        : tr(locale, '그림 차트로 만들 수 없는 차트입니다.', 'This chart is unavailable as an image chart.') };
    const snippet = built.reportSnippet?.split('\n');
    const end = snippet?.findIndex((line, index) => index > 0 && line === '```') ?? -1;
    const after = end >= 0 ? snippet.slice(end + 1).join('\n').trimStart() : '';
    return { text: [built.staticBlock, after || facts].filter(Boolean).join('\n\n') };
}

export const blockInsertion = (block, lineText = '', ch = 0, nextLineText) => {
    const line = typeof lineText === 'string' ? lineText : '';
    const offset = typeof ch === 'number' ? ch : 0;
    const before = line.slice(0, offset);
    const after = line.slice(offset);
    const prefix = /\S/.test(before) ? '\n\n' : '';
    const hasAfterText = /\S/.test(after);
    const hasNextLineText = typeof nextLineText === 'string' && /\S/.test(nextLineText);
    const suffix = hasAfterText || hasNextLineText ? '\n\n' : '\n';
    return `${prefix}${block}${suffix}`;
};

export function noteInsertion(text, cursor, markdown, locale, table) {
    const lines = rawLines(text);
    let { line, ch } = cursor;
    const after = end => { line = end; ch = lines[end].length; };
    if (table) after(table.endLine - 1);
    else {
        let first = 0;
        if (lines[0].replace(/^\uFEFF/, '') === '---') {
            const end = lines.indexOf('---', 1);
            if (end < 0) return;
            if (line <= end) after(end);
            first = end + 1;
        }
        let fence = null;
        for (let i = first; i < lines.length && (i <= line || fence); i++) {
            if (fence) {
                if (fenceClose(lines[i], fence.fence)) {
                    if (line <= i) after(i);
                    fence = null;
                }
            } else fence = fenceOpen(i === 0 ? lines[i].replace(/^\uFEFF/, '') : lines[i]);
        }
        if (fence) return;
        if (lines[line]?.includes('|')) {
            const containing = findTables(text, locale).find(item => item.startLine <= line + 1 && line + 1 <= tableEnd(item));
            if (containing) after(tableEnd(containing) - 1);
        }
    }
    if (!lines[line]?.trim()) ch = 0;
    const insertion = blockInsertion(markdown, lines[line], ch, lines[line + 1]);
    return { position: { line, ch }, text: insertion, firstLine: line + (insertion.startsWith('\n\n') ? 2 : 0) };
}
