'use strict';
const assert = require('node:assert/strict');
const test = require('node:test');
const buildPlugin = require('./helpers/build-plugin');
const { loadHarness } = require('./helpers/locale-harness');

const code = buildPlugin();
const months = Array.from({ length: 34 }, (_, i) => `${2024 + Math.floor(i / 12)}-${String(i % 12 + 1).padStart(2, '0')}`);
const files = {
    'price.csv': `연월,가격_달러,메모리\n${months.map((month, i) => `${month},${(3 + i / 10).toFixed(1)},${50 + i}`).join('\n')}`,
    // 낸드 has no rows in 2026.
    'items.csv': `연월,품목,수량\n${months.map((month, i) => `${month},DRAM,${i + 1}`).join('\n')}\n${months.slice(0, 24).map((month, i) => `${month},NAND,${i + 1}`).join('\n')}`,
    'years.csv': '연도,매출\n2022,10\n2023,20\n2024,30\n2025,40',
    'months.csv': `월,값\n${['Dec 2025', 'Jan 2026', 'Feb 2026', 'Mar 2026'].map((month, i) => `${month},${i}`).join('\n')}`,
    'blank.csv': '월,값\n2026-01,1\n2026-02,2\n합계,3',
    'quarters.csv': `분기,값\n${['2025-Q2', '2025-Q3', '2025-Q4', '2026-Q1'].map((quarter, i) => `${quarter},${i}`).join('\n')}`,
    'weeks.csv': `주차,정상,관심\n${Array.from({ length: 19 }, (_, i) => `2026-W${27 + i},${170 + i},${40 - i}`).join('\n')}`
};
function provider(locale = 'ko', clock = { at: new Date(2026, 3, 1).getTime() }) {
    const find = path => Object.hasOwn(files, path) ? { path, extension: 'csv' } : null;
    const vault = { getFiles: () => Object.keys(files).map(find), getAbstractFileByPath: find, cachedRead: async file => files[file.path] };
    const tools = loadHarness(code, locale).exports.createAgentProvider({ manifest: { id: 'chart-hands', name: 'Chart Hands', version: 'test' }, app: { vault } }, locale, { now: () => new Date(clock.at) });
    return (args, conversationId = 'one') => tools.callTool('build_chart', args, { caller: { conversationId } });
}
const chart = (title, filter = [{ column: '연월', op: 'prefix', value: '2025' }], source = {}) => ({ type: 'line', title, source: { path: 'price.csv', labels: '연월', ...(filter ? { filter } : {}), ...source }, series: [{ column: '메모리' }] });
const text = result => result.content[0].text;
const asked = result => {
    assert.equal(result.isError, true, text(result).split('\n').slice(0, 3).join('\n'));
    assert.deepEqual(JSON.parse(JSON.stringify(result.structuredContent)), { code: 'INVALID_ARGUMENT', retryable: true });
    return text(result);
};
const built = result => { assert.equal(result.isError, undefined, text(result)); return text(result); };

test('a title that runs past the selected months is asked about with the corrected filter', async () => {
    assert.equal(asked(await provider('ko')(chart('가격과 수출 추이(2025.1~2026.10)'))), '제목의 기간과 그릴 값이 달라 아직 차트를 만들지 않았습니다. title은 2025-01~2026-10인데 source.filter가 고른 연월은 2025-01~2025-12입니다. '
        + 'title의 기간을 그리려면 나머지 인자는 그대로 두고 source.filter를 이렇게 바꿔 다시 부르세요: [{"column":"연월","op":"gte","value":"2025-01"}]. 고른 기간이 맞으면 title을 고치세요. 지금 그대로가 맞으면 같은 호출을 그대로 다시 보내세요. 그러면 차트를 만듭니다.');
    assert.equal(asked(await provider('en')(chart('Price and exports (Jan 2025–Oct 2026)'))), 'The chart is not built yet, because the title names a period that is not drawn: title says 2025-01 to 2026-10, but source.filter selects 2025-01 to 2025-12 of 연월. '
        + 'To draw the period in the title, keep the other arguments and call again with source.filter: [{"column":"연월","op":"gte","value":"2025-01"}]. If the selected period is right, correct the title. If everything is right as it is, send the same call again unchanged, and the chart is built.');
});

test('the ways people write a range are read, and the corrected filter keeps the other conditions', async () => {
    const fix = async (title, filter, source) => JSON.parse(asked(await provider()(chart(title, filter, source))).match(/다시 부르세요: (\[.*?\])\. 고른/)[1]);
    const from = [{ column: '연월', op: 'gte', value: '2025-01' }];
    for (const title of ['2025년 1월~2026년 10월 추이', "'25.1월~'26.10월 추이", '2025-01 ~ 2026-10', 'January 2025 to October 2026', '2025~2026년 추이', '2025-2026']) assert.deepEqual(await fix(title), from, title);
    assert.deepEqual(await fix('2024.7~2025.6 추이'), [{ column: '연월', op: 'gte', value: '2024-07' }, { column: '연월', op: 'lte', value: '2025-06' }]);
    assert.deepEqual(await fix('2024년 1~10월 추이'), [{ column: '연월', op: 'lte', value: '2024-10' }]);
    const item = { column: '품목', op: 'eq', value: 'DRAM' };
    const dram = { ...chart('DRAM(2025.1~2026.10)', [{ column: '연월', op: 'prefix', value: '2025' }, item]), series: [{ column: '수량' }] };
    dram.source.path = 'items.csv';
    assert.ok(asked(await provider()(dram)).includes(JSON.stringify([item, ...from])));
    const years = { type: 'bar', title: '매출(2022~2025년)', source: { path: 'years.csv', labels: '연도', filter: [{ column: '연도', op: 'gte', value: '2024' }] }, series: [{ column: '매출' }] };
    assert.match(asked(await provider()(years)), /source\.filter를 빼고 다시 부르세요\. 고른 기간이/);
    assert.match(asked(await provider('en')(years)), /call again without source\.filter\. If the selected/);
});

test('the same call again builds the chart, and so does a corrected one', async () => {
    const call = provider(), first = chart('추이(2025.1~2026.10)');
    asked(await call(first));
    assert.match(asked(await call(first, 'two')), /아직 차트를 만들지 않았습니다/, 'another conversation is asked again');
    built(await call(first));
    built(await provider()(chart('추이(2025.1~2026.10)', [{ column: '연월', op: 'gte', value: '2025-01' }])));
    built(await provider()(chart('2025년 추이')));
});

test('a title is not questioned unless the file has the months and the period condition left them out', async () => {
    for (const title of ['추이(2025.1~2025.12)', '2025년 1~12월 추이', '2025년 메모리 수출', '추이(2025.1~2027.3)', '2025년 실적(2026년 10월 기준)', '2026.10~2025.1', undefined]) built(await provider()(chart(title)));
    built(await provider()(chart('추이(2024.1~2026.10)', null)));
    built(await provider()(chart('추이(2024.1~2026.10)', undefined, { filter: [{ column: '메모리', op: 'gte', value: '60' }] })));
    built(await provider()(chart('추이(2024.1~2026.10)', null, { limit: 5 })));
    const nand = { ...chart('NAND(2025.1~2026.10)', [{ column: '연월', op: 'gte', value: '2025-01' }, { column: '품목', op: 'eq', value: 'NAND' }]), series: [{ column: '수량' }] };
    nand.source.path = 'items.csv';
    built(await provider()(nand));
});

const from = month => [{ column: '연월', op: 'gte', value: month }];
const widerFix = message => JSON.parse(message.match(/이렇게 주어 다시 부르세요: (\[.*?\])\. 모두/)[1]);

/** The filter of a chart that was drawn over the period in its title without a question. */
const narrowed = result => JSON.parse(built(result).match(/(?:만 그렸습니다|, the period in the title )\s?\(source\.filter (\[.*?\])\)/)?.[1] ?? 'null');

test('a chart draws the period in its title when the call selects none itself, and says so', async () => {
    const first = chart('2026년 월별 반도체 수출', null), result = await provider()(first);
    assert.match(built(result), /^인자를 이렇게 읽었습니다: title의 기간 2026-01~2026-10만 그렸습니다\(source\.filter \[\{"column":"연월","op":"gte","value":"2026-01"\}\]\)\. 연월 2024-01~2026-10를 모두 그리려면 title의 기간을 고쳐 다시 부르세요\.$/m);
    assert.equal(result.structuredContent.source.rows, 10);
    assert.match(result.structuredContent.staticBlock, /"labels":\["2026-01",/);
    // The filter goes into the note, where the chart can be drawn again from the file.
    assert.match(result.structuredContent.reportSnippet, /filter 연월 gte 2026-01/);
    assert.match(built(await provider('en')(chart('Monthly HBM exports, 2026', null))), /^Read the arguments as: drew only 2026-01 to 2026-10, the period in the title \(source\.filter \[\{"column":"연월","op":"gte","value":"2026-01"\}\]\); to draw all of 연월 2024-01 to 2026-10, correct the period in the title and call again\.$/m);
    // The same call again, and one for slides, give the same chart: a repeated call is no request for all of it.
    const call = provider();
    for (const args of [first, first, { ...first, style: 'slides' }]) assert.equal((await call(args)).structuredContent.source.rows, 10);
    for (const done of [chart('2026년 월별 반도체 수출', from('2026-01')), chart('2024년 이후 월별 반도체 수출', null)]) assert.equal(narrowed(await provider()(done)), null);
});

test('a chart whose own condition begins before the title does is asked about once', async () => {
    const call = provider(), first = chart('2026년 월별 반도체 수출', from('2025-06'));
    assert.equal(asked(await call(first)), '제목의 기간보다 넓게 그리게 되어 아직 차트를 만들지 않았습니다. title은 2026-01~2026-10인데 그릴 연월은 2025-06~2026-10입니다. '
        + 'title의 기간만 그리려면 나머지 인자는 그대로 두고 source.filter를 이렇게 주어 다시 부르세요: [{"column":"연월","op":"gte","value":"2026-01"}]. 모두 그리는 것이 맞으면 title의 기간을 고치세요. 지금 그대로가 맞으면 같은 호출을 그대로 다시 보내세요. 그러면 차트를 만듭니다.');
    assert.equal((await call(first)).structuredContent.source.rows, 17);
    assert.match(asked(await provider('en')(chart('Monthly HBM exports, 2026', from('2025-06')))), /^The chart is not built yet, because it would draw more than the period in its title: title says 2026-01 to 2026-10, but the chart would draw 2025-06 to 2026-10 of 연월\. .*call again with source\.filter: \[\{"column":"연월","op":"gte","value":"2026-01"\}\]\. If all of it/);
    // What came before may be the point of a headline about a change.
    for (const title of ['2026년 메모리 수출 급증', '2025년 이후 두드러진 증가', 'Memory exports rise since 2025']) asked(await provider()(chart(title, null)));
});

test('the latest so many periods are counted back from the last one in the file', async () => {
    const rows = async (title, filter = null, more = {}) => {
        const result = await provider()({ ...chart(title, filter), ...more });
        built(result);
        return result.structuredContent.source.rows;
    };
    for (const title of ['최근 1년 메모리 수출 추이', '최근 12개월간 수출', '최근 1년의 월별 수출', 'Exports, last 12 months', 'Memory over the past twelve months']) assert.equal(await rows(title), 12, title);
    assert.equal(await rows('최근 6개월 수출'), 6);
    assert.equal(await rows('최근 2년 수출'), 24);
    assert.equal(await rows('최근 두 분기 수출'), 6);
    // One period more is drawn on purpose, and more than that is asked about when the call selected it.
    assert.equal(await rows('최근 1년 수출', from('2025-10')), 13);
    asked(await provider()(chart('최근 1년 수출', from('2025-01'))));
    for (const title of ['최근 1년 새 두 배가 된 수출', '최근 3년 평균과 견준 수출', '최근 1년 최고치를 넘은 수출', '최근 수출 추이', '최근 5년 수출', '최근 8주 수출']) assert.equal(await rows(title), 34, title);
    const weeks = title => ({ title, source: { path: 'weeks.csv', labels: '주차' }, series: [{ column: '정상' }] });
    assert.equal(await rows(undefined, null, weeks('최근 8주 품목 수')), 8);
    assert.equal(await rows(undefined, null, weeks('최근 3개월 품목 수')), 13);
    assert.equal(await rows(undefined, null, weeks('최근 1년 품목 수')), 19);
    const years = title => ({ title, source: { path: 'years.csv', labels: '연도' }, series: [{ column: '매출' }] });
    assert.equal(await rows(undefined, null, years('최근 2년 매출')), 2);
    assert.equal(await rows(undefined, null, years('최근 6개월 매출')), 4);
});

test('a range, an open start and a single year each say where the chart begins', async () => {
    for (const title of ['가격과 수출 추이(2025~2026)', '추이(2025.1~2026.10)', '2025년 이후 추이', '2025년 1월부터의 추이', '추이(2025-01~)', 'Exports since 2025', 'Exports from Jan 2025']) assert.deepEqual(narrowed(await provider()(chart(title, null))), from('2025-01'), title);
    assert.deepEqual(widerFix(asked(await provider()(chart('추이(2025.1~2026.10)', from('2024-12'))))), from('2025-01'), 'a condition that starts too early is replaced');
    assert.deepEqual(narrowed(await provider()(chart('2025년 월별 수출', null))), [...from('2025-01'), { column: '연월', op: 'lte', value: '2025-12' }]);
    const dram = { ...chart('2026년 DRAM 수량', [{ column: '품목', op: 'eq', value: 'DRAM' }]), series: [{ column: '수량' }] };
    dram.source.path = 'items.csv';
    assert.deepEqual(narrowed(await provider()(dram)), [{ column: '품목', op: 'eq', value: 'DRAM' }, ...from('2026-01')]);
});

test('a year that is not the extent of the chart is not questioned', async () => {
    for (const title of ['월별 수출, 2026년 10월 사상 최대', '월별 수출(2025.1=100)', '월별 수출(2025=100)', '2026년 3분기까지의 월별 수출', '2026년 상반기 이후 수출', '2026년 수출, 전년과 비교', '월별 수출(2026년 기준)', '2025년과 2026년 수출', 'Exports through 2026 Q3', '월별 수출']) built(await provider()(chart(title, null)));
    built(await provider()(chart('2027년 전망', null)));
    built(await provider()(chart('2026년 월별 수출', null, { limit: 12 })));
    const years = title => ({ type: 'bar', title, source: { path: 'years.csv', labels: '연도' }, series: [{ column: '매출' }] });
    built(await provider()(years('매출, 2025년 40으로 최대')));
    assert.deepEqual(narrowed(await provider()(years('매출(2024~2025년)'))), [{ column: '연도', op: 'gte', value: '2024' }]);
});

test('a title that sets two periods against each other: those two are drawn, or asked about when the call selected more', async () => {
    const weeks = (title, source = {}) => ({ type: 'bar', title, source: { path: 'weeks.csv', labels: '주차', ...source }, series: [{ column: '정상' }, { column: '관심' }] });
    const last = [{ column: '주차', op: 'gte', value: '2026-W44' }];
    const call = provider(), first = weeks('조기경보 단계별 품목 수: 2026-W44 대비 W45', { filter: [{ column: '주차', op: 'prefix', value: '2026-W4' }] });
    const message = asked(await call(first));
    assert.match(message, /title은 2026-W44~2026-W45인데 그릴 주차은 2026-W40~2026-W45입니다/);
    assert.deepEqual(widerFix(message), last);
    built(await call(first));
    built(await provider()(weeks('W44 대비 W45', { filter: last })));
    for (const title of ['품목 수, W44 → W45', '품목 수 (2026-W44 vs. 2026-W45)']) assert.deepEqual(narrowed(await provider()(weeks(title))), last, title);
    // Two periods that are not neighbours are named one by one.
    const two = ['2025-10', '2026-10'].map(value => ({ column: '연월', op: 'eq', value })), apart = await provider()(chart('메모리 가격: 2025-10 대비 2026-10', null));
    assert.match(built(apart), /title의 기간 2025-10, 2026-10만 그렸습니다/);
    assert.deepEqual(narrowed(apart), two);
    assert.equal(apart.structuredContent.source.rows, 2);
    const more = asked(await provider()(chart('메모리 가격: 2025-10 대비 2026-10', from('2025-10'))));
    assert.match(more, /title은 2025-10, 2026-10인데/);
    assert.deepEqual(widerFix(more), two);
    assert.match(built(await provider('en')(weeks('Items by stage, 2026-W40 vs 2026-W45'))), /drew only 2026-W40, 2026-W45, the period in the title/);
    assert.match(asked(await provider('en')(weeks('Items by stage, 2026-W40 vs 2026-W45', { filter: [{ column: '주차', op: 'gte', value: '2026-W40' }] }))), /title says 2026-W40, 2026-W45, but/);
});

test('the filter for two periods selects them whatever the spelling, and whole period words are compared', async () => {
    const on = (path, labels, title) => ({ type: 'bar', title, source: { path, labels }, series: [{ column: '값' }] });
    // Conditions compare periods and not their text, in which Feb 2026 stands before Jan 2026.
    const fix = narrowed(await provider()(on('months.csv', '월', 'Jan 2026 vs Feb 2026')));
    assert.deepEqual(fix, [['gte', 'Jan 2026'], ['lte', 'Feb 2026']].map(([op, value]) => ({ column: '월', op, value })));
    built(await provider()({ ...on('months.csv', '월', 'Jan 2026 vs Feb 2026'), source: { path: 'months.csv', labels: '월', filter: fix } }));
    for (const title of ['Q3 2025 vs Q4 2025', '2025년 3분기 대비 2025년 4분기']) assert.match(built(await provider()(on('quarters.csv', '분기', title))), /title의 기간 2025-Q3~2025-Q4만 그렸습니다/, title);
    const weeks = title => ({ type: 'bar', title, source: { path: 'weeks.csv', labels: '주차' }, series: [{ column: '정상' }] });
    for (const title of ['코드 W44 vs W450', '모델 W44 vs W45X', '품목 수 추이 2026-W30 → 2026-W45', 'Trend 2026-W30 → 2026-W45']) built(await provider()(weeks(title)));
    const last = [{ column: '주차', op: 'gte', value: '2026-W44' }], forties = [{ column: '주차', op: 'gte', value: '2026-W40' }];
    assert.deepEqual(narrowed(await provider()(weeks('비율(%) W44 대비 W45'))), last);
    // Asked again when the chart asked for is another one, and also when limit cuts nothing.
    const call = provider(), some = (source = {}) => ({ ...weeks('W44 대비 W45'), source: { path: 'weeks.csv', labels: '주차', filter: forties, ...source } });
    asked(await call(some()));
    asked(await call(some({ limit: 100 })));
    built(await call(some()));
    // A list cut to more than the two holds only the two as well; one cut to the two is left alone.
    const latest = limit => ({ ...weeks('W44 대비 W45'), source: { path: 'weeks.csv', labels: '주차', sort: { column: '주차', order: 'desc' }, limit } });
    assert.deepEqual(narrowed(await provider()(latest(3))), last);
    assert.equal(narrowed(await provider()(latest(2))), null);
    // A total among the months is drawn when no filter is given, so the months are named.
    const total = await provider()({ ...on('blank.csv', '월', '2026-01 vs 2026-02'), source: { path: 'blank.csv', labels: '월', filter: [{ column: '월', op: 'eq', value: '2026-01' }] } });
    built(total);
});

test('a headline about the change between two periods, or two that do not fit one entry each, is not questioned', async () => {
    for (const title of ['메모리 2025-10 대비 2026-10 24% 증가', '2025년 대비 2026년 2배로 늘었다', '9월 대비 10월 수출', '2027-01 대비 2027-02 수출', '2025년과 2026년 수출']) built(await provider()(chart(title, null)));
});
