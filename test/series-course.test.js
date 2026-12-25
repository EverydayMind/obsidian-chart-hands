'use strict';
const assert = require('node:assert/strict');
const test = require('node:test');
const Module = require('node:module');
const path = require('node:path');
const load = Module._load;
Module._load = function (name, ...args) {
    if (name === 'obsidian') return { Plugin: class {}, PluginSettingTab: class {}, Setting: class {}, MarkdownRenderChild: class {}, moment: { locale: () => 'ko' }, parseYaml: text => JSON.parse(text), stringifyYaml: value => JSON.stringify(value, null, 2) + '\n' };
    return load.call(this, name, ...args);
};
const bundle = new Module(path.join(__dirname, 'series-course-plugin.js'), module);
bundle.filename = bundle.id; bundle.paths = Module._nodeModulePaths(__dirname);
bundle._compile(require('./helpers/build-plugin')(), bundle.filename);
Module._load = load;
const { createAgentProvider } = bundle.exports;
const provider = (csv, locale = 'ko') => createAgentProvider({ manifest: { id: 'chart-hands', name: 'Chart Hands', version: 'test' },
    app: { vault: { getAbstractFileByPath: file => file === 'data.csv' ? { path: file, extension: 'csv' } : null, cachedRead: async () => csv } } }, locale);
const analyze = async (csv, analysis, locale) => {
    const result = await provider(csv, locale).callTool('eda_analyze', { path: 'data.csv', analysis });
    assert.ok(!result.isError, result.content[0].text);
    return { text: result.content[0].text, courses: result.content[0].text.split('\n').filter(line => /흐름(\(.* 순\))?: |^Course/.test(line)), data: result.structuredContent };
};
const is = (column, value, op = 'eq') => ({ column, op, value });
const weeks = (values, from = 10) => values.map((value, i) => `2026-W${from + i},${value}`).join('\n');
const STOCK = `주차,재고\n${weeks([52.6, 52.6, 53.3, 53, 51.9, 50.8, 49.3])}\n`;

test('rows of a series come with their steps and longest runs', async () => {
    const analysis = { type: 'rows', columns: ['주차', '재고'] };
    const line = '재고 흐름: 처음부터 마지막까지 2026-W10 52.6 → 2026-W16 49.3, −3.3 (−6.3%) · 최고 53.3(2026-W12), 최저 49.3(2026-W16) · 앞 기간보다 오른 때 1번(2026-W12), 내린 때 4번(2026-W13, 2026-W14, 2026-W15, 2026-W16), 같은 때 1번 · 가장 긴 연속 감소 4번(2026-W12 53.3 → 2026-W16 49.3, −4.0 (−7.5%)), 마지막 기간까지 이어짐';
    assert.deepEqual((await analyze(STOCK, analysis)).courses, [line]);
    // The page that is shown and its order do not change what the whole series does.
    assert.deepEqual((await analyze(STOCK, { ...analysis, limit: 2, sort_by: '재고', sort: 'desc' })).courses, [line]);
    assert.deepEqual((await analyze(STOCK, analysis, 'en')).courses, ['Course of 재고: first to last 2026-W10 52.6 → 2026-W16 49.3, −3.3 (−6.3%) · highest 53.3 (2026-W12), lowest 49.3 (2026-W16) · against the period before up once (2026-W12), down 4 times (2026-W13, 2026-W14, 2026-W15, 2026-W16), unchanged once · longest run of falls: 4 (2026-W12 53.3 → 2026-W16 49.3, −4.0 (−7.5%)), up to the last period']);
});

test('a missing value ends a run, and runs of the same length are counted', async () => {
    const gap = await analyze(`주차,값\n${weeks([1, 2, 3, '', 4, 5, 6, 2])}`, { type: 'rows', columns: ['주차', '값'] });
    assert.deepEqual(gap.courses, ['값 흐름: 처음부터 마지막까지 2026-W10 1 → 2026-W17 2, +1 (+100%) · 최고 6(2026-W16), 최저 1(2026-W10) · 앞 기간보다 오른 때 4번(2026-W11, 2026-W12, 2026-W15, 2026-W16), 내린 때 1번(2026-W17), 바로 앞 기간의 값이 없어 견주지 않은 때 1번(2026-W14) · 가장 긴 연속 증가 2번(2026-W14 4 → 2026-W16 6, +2 (+50%)), 같은 길이가 1번 더 있음']);
    // 0.30000000000000004 is 0.3, and a rise without a fall says so.
    const rising = await analyze(`주차,값\n${weeks([0.1, 0.2, 0.3, 0.30000000000000004, 0.4])}`, { type: 'rows', columns: ['주차', '값'] }, 'en');
    assert.match(rising.courses[0], /up 3 times \(.*\), down never, unchanged once · longest run of rises: 2 /);
});

test('a period that the data leaves out ends a run', async () => {
    const course = async (labels, locale) => (await analyze(`기간,값\n${labels.map((label, i) => `${label},${i + 1}`).join('\n')}`, { type: 'rows', columns: ['기간', '값'] }, locale)).courses[0];
    assert.match(await course(['2026-W01', '2026-W02', '2026-W05', '2026-W06', '2026-W07']), /오른 때 3번\(2026-W02, 2026-W06, 2026-W07\), 내린 때 0번, 바로 앞 기간의 값이 없어 견주지 않은 때 1번\(2026-W05\) · 가장 긴 연속 증가 2번\(2026-W05 3 → 2026-W07 5, /);
    assert.match(await course(['2026-01', '2026-02', '2026-04', '2026-05', '2026-07', '2026-08'], 'en'), /up 3 times \(.*\), down never, period before missing 2 times \(2026-04, 2026-07\)$/);
    // The year ends: week 53 of 2026 is followed by week 1, week 52 of 2025 as well, and the fourth quarter by the first.
    for (const whole of [['2026-W51', '2026-W52', '2026-W53', '2027-W01', '2027-W02'], ['2025-W51', '2025-W52', '2026-W01', '2026-W02', '2026-W03'], ['2025-11', '2025-12', '2026-01', '2026-02', '2026-03'], ['2025-Q3', '2025-Q4', '2026-Q1', '2026-Q2', '2026-Q3'],
        ['2022', '2023', '2024', '2025', '2026'], ['2026-11-05', '2026-11-06', '2026-11-09', '2026-11-10', '2026-11-11']])
        assert.match(await course(whole), /오른 때 4번.*가장 긴 연속 증가 4번/, whole.join());
    assert.match(await course(['2026-W50', '2026-W51', '2026-W52', '2027-W01', '2027-W02']), /견주지 않은 때 1번\(2027-W01\)/, 'week 53 of 2026 is missing');
});

test('a run has its own rate, and none where a percent of the start says nothing', async () => {
    const course = async (values, unit = '') => (await analyze(`주차,값${unit}\n${weeks(values)}`, { type: 'rows', columns: ['주차', `값${unit}`] })).courses[0];
    // The rise and the fall are each measured from their own first period, not from the first of the series.
    const both = await course([10, 20, 40, 30, 15, 12]);
    assert.match(both, /가장 긴 연속 증가 2번\(2026-W10 10 → 2026-W12 40, \+30 \(\+300%\)\)/);
    assert.match(both, /가장 긴 연속 감소 3번\(2026-W12 40 → 2026-W15 12, −28 \(−70%\)\)/);
    for (const values of [[-5, -4, -3, -2, -1], [0, 1, 2, 3, 4], [4, 3, 2, 1, -1]])
        assert.doesNotMatch(await course(values), /%/, values.join());
    assert.match(await course([60, 59, 58, 57, 56], '(%)'), /가장 긴 연속 감소 4번\(2026-W10 60 → 2026-W14 56, −4%p\)/);
});

test('one more in thirteen digits is a rise', async () => {
    const { courses } = await analyze(`주차,값\n${weeks([10000000000000, 10000000000001, 10000000000002, 10000000000002, 10000000000003])}`, { type: 'rows', columns: ['주차', '값'] });
    assert.match(courses[0], /오른 때 3번\(2026-W11, 2026-W12, 2026-W14\), 내린 때 0번, 같은 때 1번/);
});

test('each number column has its course, for the rows that the filter leaves', async () => {
    const wide = `연월,수출,비중,비고\n${[5, 6, 7, 6, 5, 4].map((value, i) => `2026-0${i + 1},${value},${60 - i}%,x`).join('\n')}`;
    const { courses } = await analyze(wide, { type: 'rows', columns: ['연월', '수출', '비중', '비고'], filter: [is('연월', '2026-02', 'gte')] });
    assert.equal(courses.length, 2);
    assert.match(courses[0], /^수출 흐름: 처음부터 마지막까지 2026-02 6 → 2026-06 4, −2 \(−33\.3%\) · 최고 7\(2026-03\), 최저 4\(2026-06\) · 앞 기간보다 오른 때 1번\(2026-03\), 내린 때 3번/);
    assert.match(courses[1], /^비중 흐름: 최고 59%\(2026-02\), 최저 55%\(2026-06\) · .*가장 긴 연속 감소 4번\(2026-02 59% → 2026-06 55%, −4%p\)/);
});

test('rows that are no series have no course', async () => {
    const twice = `주차,품목,값\n${[1, 2, 3, 4, 5].flatMap(i => ['가', '나'].map(item => `2026-W1${i},${item},${i}`)).join('\n')}`;
    for (const [csv, analysis] of [
        [twice, { type: 'rows', columns: ['주차', '값'] }],
        [`주차,값\n${weeks([1, 2, 3, 4])}`, { type: 'rows', columns: ['주차', '값'] }],
        ['월,값\n1월,1\n2월,2\n3월,3\n4월,4\n5월,5', { type: 'rows', columns: ['월', '값'] }],
        ['이름,값\n가,1\n나,2\n다,3\n라,4\n마,5', { type: 'rows', columns: ['이름', '값'] }],
        ['이름,값\n가,1\n나,2\n다,3\n라,4\n마,5', { type: 'aggregate', columns: ['이름', '값'], sort: 'label' }],
        [STOCK, { type: 'aggregate', columns: ['주차', '재고'], sort: 'desc' }]
    ]) {
        const { text, data } = await analyze(csv, analysis);
        assert.doesNotMatch(`${text}\n${(data.factLines ?? []).join('\n')}`, /흐름/);
    }
    assert.equal((await analyze(twice, { type: 'rows', columns: ['주차', '값'], filter: [is('품목', '나')] })).courses.length, 1);
});

test('values asked for without their periods are put in order by a column that has one period in each row', async () => {
    const rows = { type: 'rows', columns: ['재고'] }, line = '재고 흐름(주차 순): 처음부터 마지막까지 2026-W10 52.6 → 2026-W16 49.3, −3.3 (−6.3%) · 최고 53.3(2026-W12), 최저 49.3(2026-W16) · 앞 기간보다 오른 때 1번(2026-W12)';
    assert.ok((await analyze(STOCK, rows)).courses[0].startsWith(line));
    assert.ok((await analyze(STOCK, { ...rows, sort_by: '재고', sort: 'desc', limit: 1 })).courses[0].startsWith(line));
    // A week is told as a week also when the day it began on comes first.
    const both = STOCK.split('\n').filter(Boolean).map((row, i) => `${i ? `2026-03-${String(1 + i * 4).padStart(2, '0')}` : '시작일'},${row}`).join('\n');
    assert.ok((await analyze(both, rows)).courses[0].startsWith(line));
    assert.match((await analyze(both, rows, 'en')).courses[0], /^Course of 재고 by 주차: first to last 2026-W10 52\.6 → .* · highest/);
    const days = step => `날짜,값\n${[1, 2, 3, 2, 1].map((value, i) => `2026-03-${String(1 + i * step).padStart(2, '0')},${value}`).join('\n')}`;
    assert.match((await analyze(days(1), { type: 'rows', columns: ['값'] })).courses[0], /^값 흐름\(날짜 순\): /);
    // Events that happen to have a date each are no series, unless the caller asks for the dates.
    const events = days(1).replace('2026-03-05', '2026-06-05');
    assert.equal((await analyze(events, { type: 'rows', columns: ['값'] })).courses.length, 0);
    assert.equal((await analyze(events, { type: 'rows', columns: ['날짜', '값'] })).courses.length, 1);
});

test('an aggregate over periods and each series of a pivot have a course', async () => {
    const { data } = await analyze(STOCK, { type: 'aggregate', columns: ['주차', '재고'], function: 'mean', sort: 'label' });
    assert.equal(data.factLines.at(-1), '흐름: 처음부터 마지막까지 2026-W10 52.6 → 2026-W16 49.3, −3.3 (−6.3%) · 앞 기간보다 오른 때 1번(2026-W12), 내린 때 4번(2026-W13, 2026-W14, 2026-W15, 2026-W16), 같은 때 1번 · 가장 긴 연속 감소 4번(2026-W12 53.3 → 2026-W16 49.3, −4.0 (−7.5%)), 마지막 기간까지 이어짐');
    assert.equal(data.factLines.filter(line => line.startsWith('최댓값')).length, 1);
    const items = `주차,품목,값\n${[1, 2, 3, 4, 5].flatMap(i => ['가', '나'].map((item, k) => `2026-W1${i},${item},${k ? 9 - i : i}`)).join('\n')}`;
    const { courses } = await analyze(items, { type: 'pivot', columns: ['주차', '품목', '값'], function: 'sum' });
    assert.deepEqual(courses.map(line => line.split(',')[0]), ['가 흐름: 최고 5(2026-W15)', '나 흐름: 최고 8(2026-W11)']);
    assert.match(courses[1], /오른 때 0번, 내린 때 4번/);
    const counted = await analyze(`${items}\n2026-W15,,3`, { type: 'pivot', columns: ['주차', '품목'], function: 'count' });
    assert.equal(counted.courses.length, 2, 'the lines stay when blank rows change the heading');
});

test('a chart tells its caller the course and keeps it out of the note', async () => {
    const call = args => provider(STOCK).callTool('build_chart', args);
    const { content, structuredContent } = await call({ type: 'line', title: '재고', source: { path: 'data.csv', labels: '주차' }, series: [{ column: '재고' }] });
    assert.match(content[0].text, /\n흐름: 처음부터 마지막까지 2026-W10 52\.6 → 2026-W16 49\.3, −3\.3 \(−6\.3%\) · 앞 기간보다 오른 때 1번\(2026-W12\)/);
    assert.doesNotMatch(structuredContent.reportSnippet, /흐름: /);
    assert.ok(structuredContent.factLines.every(line => !line.includes('흐름')));
    assert.ok(structuredContent.facts.series.every(series => !Object.hasOwn(series, 'course')));
    // Only the first series has lines about its highest and lowest value, so the others name them in the course.
    const two = await call({ type: 'line', title: '둘', labels: ['2026-01', '2026-02', '2026-03', '2026-04', '2026-05'], series: [{ name: '가', values: [1, 2, 3, 4, 5] }, { name: '나', values: [5, 4, 6, 3, 2] }] });
    // A run from the first period to the last says that change already.
    assert.match(two.content[0].text, /\n가 흐름: 앞 기간보다 오른 때 4번/);
    assert.match(two.content[0].text, /\n나 흐름: 처음부터 마지막까지 2026-01 5 → 2026-05 2, −3 \(−60%\) · 최고 6\(2026-03\), 최저 2\(2026-05\) · 앞 기간보다/);
});

const SURVEY = '구분,의견,값\n기업,정보 공유 확대,1\n기업,결과 공유,2\n전문가,정보 제공,3\n전문가,비축 확대,4\n기업,,5';

test('several contains on one column are told apart from either of them', async () => {
    const rows = { type: 'rows', columns: ['구분'] }, both = [is('의견', '공유', 'contains'), is('의견', '정보', 'contains')];
    const all = await analyze(SURVEY, { ...rows, filter: both });
    assert.equal(all.data.matchedRows, 1);
    assert.ok(all.text.includes('의견의 contains 조건 2개(\'공유\', \'정보\')를 모두 만족하는 행 1개를 골랐습니다. 하나라도 만족하는 행은 3개이며, 그 행을 고르려면 contains 조건 하나에 value를 "공유|정보"로 줍니다.'));
    assert.ok((await analyze(SURVEY, { ...rows, filter: both }, 'en')).text.includes('Selected the 1 rows whose 의견 holds all of \'공유\', \'정보\'. 3 rows hold at least one of them; to select those, give one contains condition with the value "공유|정보".'));
    // The other conditions hold for both numbers.
    assert.ok((await analyze(SURVEY, { ...rows, filter: [...both, is('구분', '기업')] })).text.includes('하나라도 만족하는 행은 2개'));
    const either = await analyze(SURVEY, { ...rows, filter: [is('의견', '공유 | 정보', 'contains')] });
    assert.equal(either.data.matchedRows, 3);
    assert.ok(either.text.includes("의견에 '공유', '정보' 중 하나라도 든 행을 골랐습니다('공유' 2행, '정보' 2행, 여럿이 든 행도 한 번만 셈)."));
    assert.ok((await analyze(SURVEY, { ...rows, filter: [is('의견', '공유|정보', 'contains')] }, 'en')).text.includes("Selected the rows whose 의견 holds at least one of '공유', '정보' ('공유' in 2, '정보' in 2; a row with several of them counts once)."));
    // A word that nobody wrote is told with its zero; without any row there is nothing to count.
    assert.ok((await analyze(SURVEY, { ...rows, filter: [is('의견', '공유|환율', 'contains')] })).text.includes("('공유' 2행, '환율' 0행, "));
    const none = await analyze(SURVEY, { ...rows, filter: [is('의견', '환율|관세', 'contains')] });
    assert.doesNotMatch(none.text, /하나라도/);
    assert.match(none.text, /의견 열에는 '환율' 글자가 든 값이 없습니다\..*\n의견 열에는 '관세' 글자가 든 값이 없습니다\./);
});

test('a chart says which alternatives it read, and does not draw a list of items without the one that is missing', async () => {
    const build = (value, column = '의견') => provider(SURVEY).callTool('build_chart', { type: 'bar', title: '값', style: 'report', source: { path: 'data.csv', labels: '의견', filter: [is(column, value, 'contains')] }, series: [{ column: '값' }] });
    const words = await build('공유|비축');
    assert.ok(!words.isError, words.content[0].text);
    assert.match(words.content[0].text, /\n의견에 '공유', '비축' 중 하나라도 든 행을 골랐습니다\('공유' 2행, '비축' 1행, /);
    assert.match(words.structuredContent.reportSnippet, /의견에 공유 또는 비축 포함/);
    const items = await build('기업|학계', '구분');
    assert.equal(items.isError, true);
    assert.match(items.content[0].text, /구분 contains "기업\|학계"에 맞는 행이 0개입니다\. 구분의 값: 기업, 전문가/);
    const analysis = await analyze(SURVEY, { type: 'rows', columns: ['값'], filter: [is('구분', '기업|학계', 'contains')] });
    assert.equal(analysis.data.matchedRows, 0);
    assert.match(analysis.text, /구분 열에는 '학계' 글자가 든 값이 없습니다\. 있는 값: 기업, 전문가\./);
});

test('nothing is added where both readings are the same, or the bar is a character of a cell', async () => {
    const rows = { type: 'rows', columns: ['값'] };
    for (const filter of [[is('의견', '확대', 'contains')], [is('의견', '비축', 'contains'), is('의견', '확대', 'contains'), is('값', '4')], [is('의견', '공유', 'contains'), is('구분', '기업', 'contains')]])
        assert.doesNotMatch((await analyze(SURVEY, { ...rows, filter })).text, /하나라도/);
    const bars = await analyze('이름,값\nA|B,1\nA,2\nB,3', { ...rows, filter: [is('이름', 'A|B', 'contains')] });
    assert.deepEqual([bars.data.matchedRows, /하나라도/.test(bars.text)], [1, false]);
    // Two names of items are two eq conditions, unless a further value holds one of them: contains picks it, and says so.
    const names = [is('품목', '가|다', 'contains')], items = await analyze('품목,값\n가,1\n가나,2\n다,3', { ...rows, filter: names });
    assert.equal(items.data.matchedRows, 3);
    assert.match(items.text, /'가' 2행, '다' 1행, .*그 글자가 든 값도 들어 있습니다: '가나'\. 이름이 똑같은 행만 고르려면 값마다 eq 조건/);
    assert.match((await analyze('품목,값\n가,1\n가나,2\n다,3', { ...rows, filter: names }, 'en')).text, /are in it as well: '가나'\. To select only the rows with exactly these names/);
    // A list with a comma is no list of texts, so its names stay exact.
    const mixed = await analyze('품목,값\n가,1\n가나,2\n다,3\n라,4', { ...rows, filter: [is('품목', '가|다,라', 'contains')] });
    assert.equal(mixed.data.matchedRows, 3);
    const exact = await analyze('품목,값\n가,1\n나,2\n다,3', { ...rows, filter: names });
    assert.deepEqual([exact.data.matchedRows, /들어 있습니다/.test(exact.text)], [2, false]);
});
