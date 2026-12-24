'use strict';
const assert = require('node:assert/strict');
const test = require('node:test');
const buildPlugin = require('./helpers/build-plugin');
const { loadHarness } = require('./helpers/locale-harness');

const months = (year, count) => Array.from({ length: count }, (_, i) => `${year}-${String(i + 1).padStart(2, '0')}`);
const csv = ['월,국가,수출_억달러', ...[...months(2025, 12), ...months(2026, 10)].flatMap((month, i) => [`${month},미국,${10 + i}`, `${month},대만,${20 + i}`])].join('\n');
const mixed = '기간,매출\n2025,120\n2026-10,12\n2026,130';
const files = { 'export.csv': csv, 'mixed.csv': mixed, 'names.csv': '코드,이름\n미국,아메리카\n대만,타이완' };

function call(locale, name, args) {
    const h = loadHarness(buildPlugin(), locale);
    const find = p => Object.hasOwn(files, p) ? { path: p, extension: 'csv' } : null;
    const vault = { getFiles: () => Object.keys(files).map(find), getAbstractFileByPath: find, cachedRead: async file => files[file.path] };
    return h.exports.createAgentProvider({ manifest: { id: 'chart-hands', name: 'Chart Hands', version: 'test' }, app: { vault } }, locale).callTool(name, args);
}
const compare = (base, target, extra) => ({ type: 'compare', columns: ['국가', '수출_억달러'], period: { column: '월', base, target }, ...extra });
const lines = result => { assert.ok(!result.isError, result.content[0].text); return result.content[0].text.split('\n'); };
const KO = '⚠ 두 기간의 길이가 다릅니다. base는 12개월(2025-01~2025-12), target은 10개월(2026-01~2026-10)입니다. 같은 달끼리 견주려면 base를 "2025-01~2025-10"으로 주세요. 길이가 다른 채로 나온 증감률은 같은 기간 비교가 아닙니다.';
const EN = '⚠ The two periods differ in length. base covers 12 months (2025-01~2025-12), and target covers 10 months (2026-01~2026-10). To compare the same months, set base to "2025-01~2025-10". Rates computed over unequal lengths are not a same-period comparison.';

test('eda_analyze says it in the line after the analysis, and once in the notes', async () => {
    for (const [locale, line] of [['ko', KO], ['en', EN]]) {
        const result = await call(locale, 'eda_analyze', { path: 'export.csv', analysis: compare('2025', '2026') });
        assert.equal(lines(result)[1], line);
        const json = JSON.stringify(result.structuredContent);
        assert.equal(json.split('2025-01~2025-10').length, 2);
        assert.equal(json.includes('unequalPeriods'), false);
        assert.equal(result.structuredContent.notes.length, 1);
    }
});

test('a filled argument or a joined table does not hide the line', async () => {
    const { type, ...untyped } = compare('2025', '2026');
    const filled = lines(await call('ko', 'eda_analyze', { path: 'export.csv', analysis: untyped }));
    assert.match(filled[0], /analysis\.type을 compare로 채웠습니다/);
    assert.equal(filled[2], KO);
    const joined = lines(await call('ko', 'eda_analyze', { path: 'export.csv', join: { path: 'names.csv', on: '국가', right_on: '코드' }, analysis: compare('2025', '2026') }));
    assert.ok(joined.includes(KO), joined.join('\n'));
});

test('build_chart says it beside the checks', async () => {
    const args = { type: 'bar', source: { path: 'export.csv', analysis: compare('2025', '2026') }, series: [{ column: 'rate', name: '증감률' }], y_title: '증감률(%)' };
    for (const [locale, line] of [['ko', KO], ['en', EN]]) assert.equal(lines(await call(locale, 'build_chart', args))[1], line);
});

test('nothing is said when the periods match, and nothing is promised when no range can be named', async () => {
    const same = await call('ko', 'eda_analyze', { path: 'export.csv', analysis: compare('2025-01~2025-10', '2026') });
    assert.doesNotMatch(same.content[0].text, /⚠/);
    const args = { type: 'bar', source: { path: 'export.csv', analysis: compare('2025-01~2025-10', '2026') }, series: [{ column: 'rate' }] };
    assert.doesNotMatch((await call('ko', 'build_chart', args)).content[0].text, /⚠/);
    const uneven = lines(await call('ko', 'eda_analyze', { path: 'export.csv', analysis: compare('2025-03~2025-12', '2026-01') }));
    assert.match(uneven[1], /^⚠ 두 기간의 길이가 다릅니다\./);
});

test('different kinds of periods are told apart even when both hold one row', async () => {
    const analysis = (base, target) => ({ type: 'compare', columns: ['매출'], period: { column: '기간', base, target } });
    assert.equal(lines(await call('ko', 'eda_analyze', { path: 'mixed.csv', analysis: analysis('2025', '2026-10') }))[1],
        '⚠ 두 기간의 길이가 다릅니다. base는 연간 1개(2025), target은 월간 1개(2026-10)로 기간의 종류가 다릅니다.');
    assert.equal(lines(await call('en', 'eda_analyze', { path: 'mixed.csv', analysis: analysis('2025', '2026-10') }))[1],
        '⚠ The two periods differ in length. base covers 1 yearly period (2025), and target covers 1 monthly period (2026-10), so they are different kinds of periods.');
    assert.doesNotMatch((await call('ko', 'eda_analyze', { path: 'mixed.csv', analysis: analysis('2025', '2026') })).content[0].text, /⚠/);
});
