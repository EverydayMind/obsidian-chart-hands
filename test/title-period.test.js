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
    'years.csv': '연도,매출\n2022,10\n2023,20\n2024,30\n2025,40'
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
