import { test } from 'node:test';
import assert from 'node:assert/strict';
import { analyze, joinedSourceLine, parseDataset } from '../src/eda.js';
import { suggestChart } from '../src/suggest.js';
import { columnStatedUnit, titleMoneyUnit, unitCheckLines } from '../src/unit-check.js';
import buildPlugin from './helpers/build-plugin.js';
import { chartBlock } from './helpers/chart-block.js';
import { loadHarness } from './helpers/locale-harness.js';

const code = buildPlugin();

function provider(files, locale) {
    const entries = Object.keys(files).map(path => ({ path, extension: path.split('.').at(-1) }));
    return loadHarness(code, locale).exports.createAgentProvider({
        manifest: { id: 'chart-hands', name: 'Chart Hands', version: 'test' },
        app: { vault: {
            getAbstractFileByPath: path => entries.find(entry => entry.path === path),
            getFiles: () => entries,
            cachedRead: async file => files[file.path]
        } }
    }, locale, { now: () => new Date(2026, 10, 23) });
}

function compare(csv, base = '2025', target = '2026', locale = 'ko') {
    const dataset = parseDataset(csv);
    const [column, ...columns] = dataset.headers;
    return analyze(dataset, { type: 'compare', columns, sort: 'original', period: { column, base, target } }, locale);
}

const groupValues = result => result.groups.map(({ group, base, target }) => [group, base, target]);

test('wide comparison checks stated header units and ignores unstated units', () => {
    assert.throws(() => compare('연도,중국(억달러),미국(백만달러),대만(억달러),일본\n2025,1,50,1,1\n2026,2,50,1,1'), {
        message: '단위가 다른 열이 있습니다: 중국(억달러), 미국(백만달러), 대만(억달러). 같은 단위의 열끼리 비교하세요.'
    });
    assert.throws(() => compare('연도,매출(억원),영업이익률(%)\n2025,100,5\n2026,120,7'), /단위가 다른 열이 있습니다: 매출\(억원\), 영업이익률\(%\)/);
    assert.throws(() => compare('year,Mass (kg),Count (people),Other\n2025,1,2,3\n2026,2,3,4', '2025', '2026', 'en'), {
        message: 'Columns have different units: Mass (kg), Count (people). Compare columns with the same unit.'
    });
    assert.equal(columnStatedUnit('중국(억달러)'), columnStatedUnit('대만_억달러'));
    for (const letter of ['B', 'M', 'K']) assert.equal(columnStatedUnit(`라인(${letter})`), undefined);
    assert.equal(columnStatedUnit('인원_명'), '명');
    const result = compare('연도,중국(억달러),대만_억달러,라인(B)\n2025,1,2,3\n2026,2,3,4');
    assert.deepEqual(result.shareTotals, { base: 6, target: 9 });
    assert.throws(() => compare('year,Weight A,Weight B,Weight C\n2025,1kg,2%,3kg\n2026,2kg,3%,4kg', '2025', '2026', 'en'), /Weight A\(kg\), Weight B\(%\), Weight C\(kg\)/);
});

test('a column that states billions by one letter does not borrow the money unit of another column', () => {
    const dataset = parseDataset('Year,Revenue (B),Capex (USD million)\n2025,10,300\n2026,12,400');
    const args = { type: 'bar', y_title: 'US$ billion', labels: 'Year', series: [{ name: 'Revenue', column: 'Revenue (B)' }] };
    assert.deepEqual(unitCheckLines(dataset, args, { ...args, labels: ['2025', '2026'], series: [{ name: 'Revenue', values: [10, 12] }] }, 'en'), []);
});

test('period comparison groups identifiers and repeated group values, and sums varying amounts', () => {
    assert.deepEqual(groupValues(compare('연도,부서코드,실적\n2025,101,100\n2026,101,110')), [['101', 100, 110]]);
    const codes = compare('연도,상품코드,매출\n2025,101,5\n2025,102,6\n2025,103,7\n2026,101,8\n2026,104,9\n2026,105,10');
    assert.deepEqual(groupValues(codes), [['101', 5, 8]]);
    assert.deepEqual(codes.onlyInTarget, { count: 2, names: ['104', '105'] });
    assert.deepEqual(groupValues(compare('연도,부서,실적\n2025,001,100\n2025,002,200\n2026,001,110\n2026,003,330')), [['001', 100, 110]]);
    assert.deepEqual(groupValues(compare('연월,부서,실적\n2025-01,101,5\n2025-02,101,6\n2026-01,101,7\n2026-02,101,8')), [['101', 11, 15]]);
    assert.deepEqual(groupValues(compare('연월,구역,실적\n2025-01,2,5\n2025.1,3,6\n2026-01,2,7\n2026.1,4,8')), [['2', 5, 7]]);
    assert.deepEqual(groupValues(compare('연월,경보단계,판매량\n2025-01,2,5\n2025-02,3,6\n2026-01,2,7\n2026-02,4,8')), [['경보단계', 5, 6], ['판매량', 11, 15]]);
    const wide = compare('연도,중국,미국\n2025,101,100\n2026,120,110');
    assert.deepEqual(groupValues(wide), [['중국', 101, 120], ['미국', 100, 110]]);
    assert.match(wide.notes[0], /^중국 열은 숫자라서/);
});

test('title money units keep thousands separators inside coefficients', () => {
    for (const [title, factor, currency, unit] of [
        ['단위: 1,500원', 1500, 'KRW', '1,500원'],
        ['단위: 1,000달러', 1000, 'USD', '1,000달러'],
        ['매출, 1,234,567원', 1234567, 'KRW', '1,234,567원'],
        ['매출, 억원', 1e8, 'KRW', '억원'],
        ['Sales 2025, USD', 1, 'USD', 'USD']
    ]) {
        assert.deepEqual(titleMoneyUnit(title), { factor, currency, hangul: /[가-힣]/.test(unit), text: unit });
    }
});

test('joined filters appear in chart captions and provenance in both locales', async () => {
    for (const [locale, left, right, key, currency, value, caption, provenance] of [
        ['ko', '수출.csv', '환율.csv', '연월', '통화', '수출', '자료: ', '수출.csv + 환율.csv [통화 USD] (연월 기준) · 2행'],
        ['en', 'exports.csv', 'rates.csv', 'month', 'currency', 'exports', 'Source: ', 'exports.csv + rates.csv [currency USD] (by month) · 2 rows']
    ]) {
        const result = await provider({
            [left]: `${key},${value}\n2026-01,12\n2026-02,17`,
            [right]: `${key},${currency},rate\n2026-01,USD,1500\n2026-01,EUR,1700\n2026-02,USD,1400`
        }, locale).callTool('build_chart', {
            type: 'bar', style: 'report',
            source: {
                path: left, labels: key,
                join: { path: right, on: key, filter: [{ column: currency, op: 'eq', value: 'USD' }] }
            },
            series: [{ column: value }]
        });
        assert.ok(!result.isError, result.content[0].text);
        assert.equal(JSON.parse(result.structuredContent.staticBlock.split('\n')[1]).caption, caption + provenance);
        assert.equal(chartBlock(result).split('\n')[1], `# chart-hands source: ${provenance} · built 2026-11-23`);
    }
});

test('joined filters retain the table number and closing bracket when paths are clipped', () => {
    const source = { path: '수출.csv', join: { path: '환율.md', table: 2, on: '연월' } };
    assert.equal(joinedSourceLine(source, 22, 'ko'), '자료: 수출.csv + 환율.md 표 2(연월 기준) · 22행');
    assert.equal(joinedSourceLine(source, 22, 'en'), 'Source: 수출.csv + 환율.md table 2 (by 연월) · 22 rows');
    const filter = [{ column: '통화', op: 'eq', value: 'X'.repeat(80) }];
    const line = joinedSourceLine({
        path: '가'.repeat(160), join: { ...source.join, path: '나'.repeat(160), filter }
    }, 22, 'ko');
    assert.equal(line.length, 200);
    assert.match(line, /가… \+ 나+… 표 2 \[통화 X{54}…\] \(연월 기준\) · 22행$/);
});

test('read_charts compares both funnel orientations and tree traces with original data', async () => {
    const labels = ['Applied', 'Accepted'], values = [100, 70];
    const traces = [
        { type: 'funnel', x: values, y: labels },
        { type: 'funnel', orientation: 'v', x: labels, y: values },
        { type: 'treemap', labels, values, parents: ['', 'Applied'] },
        { type: 'sunburst', labels, values, parents: ['', 'Applied'] },
        { type: 'bar', orientation: 'h', x: values, y: labels },
        { type: 'pie', labels, values }
    ];
    const path = 'chart.md', csv = 'stages.csv';
    const p = provider({
        [path]: ['```plotly', JSON.stringify({ data: traces }), '```'].join('\n'),
        [csv]: 'Stage,Count\nApplied,100\nAccepted,71'
    }, 'en');
    const result = await p.callTool('read_charts', {
        path, chart: 1, compare: { path: csv, labels: 'Stage', columns: traces.map(() => 'Count') }
    });
    assert.ok(!result.isError, result.content[0].text);
    const comparisons = result.structuredContent.compare.traces;
    assert.equal(comparisons.length, traces.length);
    for (const trace of comparisons) {
        assert.equal(trace.compared, 2);
        assert.equal(trace.mismatchCount, 1);
        assert.deepEqual(JSON.parse(JSON.stringify(trace.mismatches)), [{ label: 'Accepted', chart: 70, data: 71 }]);
    }
});

test('heatmap keeps a named category pair and still skips redundant period or fallback axes', () => {
    const categories = parseDataset('지역,지점,상품,판매량\n서울,강남,가,1\n서울,강남,나,2\n부산,해운대,가,3\n부산,해운대,나,4');
    const columns = (data, request) => suggestChart(data, { request }, 'ko').candidates.find(candidate => candidate.type === 'heatmap')?.build.source.analysis.columns;
    const [x, y, value] = columns(categories, '지역×지점별 판매량 히트맵');
    assert.deepEqual(new Set([x, y]), new Set(['지역', '지점']));
    assert.equal(value, '판매량');
    assert.deepEqual(columns(categories, '지역별 판매량 히트맵'), ['지역', '상품', '판매량']);
    const weekly = parseDataset('주시작일,주차,지점,상품,판매량\n2026-01-05,2026-W02,강남,가,1\n2026-01-05,2026-W02,강남,나,2\n2026-01-12,2026-W03,해운대,가,3\n2026-01-12,2026-W03,해운대,나,4');
    for (const axis of ['주시작일', '지점']) {
        const [period, category, sales] = columns(weekly, `주차×${axis}별 판매량 히트맵`);
        assert.ok(['주차', '주시작일'].includes(period));
        assert.deepEqual([category, sales], ['상품', '판매량']);
    }
});

test('bare range ends follow the starting period and reject invalid dates and units', () => {
    const daily = 'Date,Count\n2025-01-01,1\n2025-01-10,2\n2025-01-11,4\n2025-10-31,8\n2026-01-01,16';
    assert.equal(compare(daily, '2025-01-01~10', '2026').overall.base, 3);
    assert.throws(() => compare(daily, '2025-01-01~40', '2026'), /base 또는 target에 해당하는 행이 없습니다/);
    const weekly = 'Week,Count\n2025-W10,1\n2025-W12,2\n2025-W13,4\n2026-W10,8';
    assert.equal(compare(weekly, '2025-W10~12', '2026-W10').overall.base, 3);
    assert.throws(() => compare(weekly, '2025-W10~54', '2026-W10'), /base 또는 target에 해당하는 행이 없습니다/);
    const quarterly = 'Quarter,Count\n2025Q1,1\n2025Q2,2\n2025Q3,4\n2025Q4,8\n2026Q1,16';
    assert.equal(compare(quarterly, '2025Q1~3', '2026Q1').overall.base, 7);
    assert.throws(() => compare(quarterly, '2025Q1~7', '2026Q1', 'en'), /No rows match base or target/);
    const halves = 'Half,Count\n2025H1,1\n2025H2,2\n2026H1,4';
    assert.equal(compare(halves, '2025H1~2', '2026H1').overall.base, 3);
    assert.throws(() => compare(halves, '2025H1~3', '2026H1'), /base 또는 target에 해당하는 행이 없습니다/);
    const monthly = 'Month,Count\n2025-01,1\n2025-02,2\n2025-03,4\n2026-01,8';
    for (const base of ['2025-01~02', '2025~2']) assert.equal(compare(monthly, base, '2026').overall.base, 3);
});
