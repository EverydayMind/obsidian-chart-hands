'use strict';
const assert = require('node:assert/strict');
const test = require('node:test');
const buildPlugin = require('./helpers/build-plugin');
const { loadHarness } = require('./helpers/locale-harness');

const code = buildPlugin();
const weeks = Array.from({ length: 5 }, (_, i) => [`2026-0${i < 1 ? 6 : 7}-${['29', '06', '13', '20', '27'][i]}`, `2026-W${27 + i}`]);
const stock = { 구리: [52, 50, 47, 43, 39.5], 니켈: [44, 45, 44.5, 45.5, 46], 아연: [41, 42, 41, 43, 42.5] };
const files = {
    'stock.csv': `주시작일,주차,품목,재고일수\n${weeks.flatMap(([day, week], i) => Object.entries(stock).map(([name, values]) => `${day},${week},${name},${values[i]}`)).join('\n')}`,
    // Two amounts without a week count in the averages as well.
    'undated.csv': `주차,품목,재고일수\n${weeks.flatMap(([, week], i) => Object.entries(stock).map(([name, values]) => `${week},${name},${values[i]}`)).join('\n')}\n,구리,80\n,니켈,90`,
    // Two depots a week: the last value of an item is the mean of the two.
    'depots.csv': `주차,창고,품목,재고일수\n${weeks.flatMap(([, week], i) => Object.entries(stock).flatMap(([name, values]) => [`${week},북,${name},${values[i]}`, `${week},남,${name},${values[i] + 1}`])).join('\n')}`,
    // Projects that each have a date of their own are no series.
    'projects.csv': '사업,분야,착수일,예산\nA,도로,2026-01-05,10\nB,도로,2026-02-10,20\nC,하천,2026-03-02,30\nD,하천,2026-05-20,40\nE,도로,2026-06-30,50',
    'sites.csv': '시설,지역,준공연도,용량\nA,동부,2001,10\nB,동부,2010,20\nC,동부,2024,30',
    'rates.csv': `연월,부서,집행률\n${['2026-01', '2026-02', '2026-03'].flatMap((month, i) => [`${month},총무,${10 * (i + 1)}%`, `${month},기획,${12 * (i + 1)}%`]).join('\n')}`
};
function provider(locale = 'ko') {
    const find = path => Object.hasOwn(files, path) ? { path, extension: 'csv' } : null;
    const vault = { getFiles: () => Object.keys(files).map(find), getAbstractFileByPath: find, cachedRead: async file => files[file.path] };
    return loadHarness(code, locale).exports.createAgentProvider({ manifest: { id: 'chart-hands', name: 'Chart Hands', version: 'test' }, app: { vault } }, locale, { now: () => new Date(2026, 7, 1) });
}
const call = async (locale, name, args) => {
    const result = await provider(locale).callTool(name, args, { caller: { conversationId: 'one' } });
    assert.equal(result.isError, undefined, result.content[0].text);
    return result.content[0].text;
};
const mean = (path, more = {}, columns = ['품목', '재고일수']) => ({ path, analysis: { type: 'aggregate', columns, function: 'mean', ...more } });
const analyze = (args, locale = 'ko') => call(locale, 'eda_analyze', args);
const build = (args, more = {}, locale = 'ko') => call(locale, 'build_chart', { type: 'bar', title: '평균 재고일수', source: args, series: [{ column: 'value' }], ...more });
const line = text => text.split('\n').find(item => /^이 값은|^These values are/.test(item));

test('an average over several periods names them and the value of each group in the last one', async () => {
    const ko = '이 값은 주차 2026-W27~2026-W31(기간 5개)의 평균입니다. 마지막 2026-W31의 값: 구리 39.5, 니켈 46.0, 아연 42.5';
    assert.equal(line(await analyze(mean('stock.csv'))), ko);
    assert.equal(line(await build(mean('stock.csv'))), ko);
    // No group averages less than the line, and one of them is below it by now.
    const charted = await build(mean('stock.csv'), { target: { value: 40, label: '기준선' } });
    assert.match(charted, /^기준선\(40\.0\)보다 낮은 항목: 없음$/m);
    assert.equal(line(charted), `${ko}. 그때 40.0보다 낮은 항목: 구리 39.5`);
    assert.equal(line(await build(mean('stock.csv'), { target: { value: 30 } })), `${ko}. 그때 30.0보다 낮은 항목: 없음`);
    assert.equal(line(await build(mean('stock.csv'), { target: { value: 40 }, title: 'Days of stock' }, 'en')),
        'These values are averages over 5 periods (주차 2026-W27 to 2026-W31). Values in the last one, 2026-W31: 구리 39.5, 니켈 46.0, 아연 42.5. Below 40.0 then: 구리 39.5');
    assert.match(line(await analyze(mean('stock.csv', { function: 'median' }))), /의 중앙값입니다/);
});

test('it follows the condition, the unit and several rows per period', async () => {
    const some = ['구리', '니켈'].map(value => ({ column: '품목', op: 'eq', value }));
    assert.match(line(await analyze(mean('stock.csv', { filter: some }))), /의 값: 구리 39\.5, 니켈 46\.0$/);
    assert.match(line(await analyze(mean('stock.csv', { filter: [{ column: '주차', op: 'lte', value: '2026-W29' }] }))), /2026-W27~2026-W29\(기간 3개\).* 마지막 2026-W29의 값: 구리 47\.0,/);
    assert.match(line(await analyze(mean('depots.csv'))), /마지막 2026-W31의 값: 구리 40\.0, 니켈 46\.5, 아연 43\.0$/);
    assert.match(line(await analyze(mean('rates.csv', {}, ['부서', '집행률']))), /2026-01~2026-03\(기간 3개\)의 평균입니다\. 마지막 2026-03의 값: 기획 36%, 총무 30%$/);
    assert.match(line(await analyze(mean('stock.csv', { filter: [some[0]] }))), /마지막 2026-W31의 값: 구리 39\.5$/);
});

test('it says nothing where no periods were merged, or where each thing has a date of its own', async () => {
    for (const args of [
        mean('stock.csv', { filter: [{ column: '주차', op: 'eq', value: '2026-W31' }] }),
        mean('stock.csv', { function: 'sum' }),
        mean('stock.csv', { function: 'max' }),
        mean('stock.csv', {}, ['주차', '재고일수']),
        mean('undated.csv'),
        mean('projects.csv', {}, ['분야', '예산']),
        mean('projects.csv', { filter: [{ column: '분야', op: 'eq', value: '도로' }] }, ['분야', '예산']),
        mean('sites.csv', {}, ['지역', '용량'])
    ]) assert.equal(line(await analyze(args)), undefined, JSON.stringify(args));
});
