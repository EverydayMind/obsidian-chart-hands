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
const bundle = new Module(path.join(__dirname, 'selection-context-plugin.js'), module);
bundle.filename = bundle.id; bundle.paths = Module._nodeModulePaths(__dirname);
bundle._compile(require('./helpers/build-plugin')(), bundle.filename);
Module._load = load;
const { createAgentProvider } = bundle.exports;
const run = (csv, locale = 'ko') => {
    const p = createAgentProvider({ manifest: { id: 'chart-hands', name: 'Chart Hands', version: 'test' },
        app: { vault: { getAbstractFileByPath: file => file === 'data.csv' ? { path: file, extension: 'csv' } : null, cachedRead: async () => csv } } }, locale);
    return async analysis => {
        const result = await p.callTool('eda_analyze', { path: 'data.csv', analysis });
        return { text: result.content[0].text, lines: result.content[0].text.split('\n'), data: result.structuredContent, isError: Boolean(result.isError) };
    };
};
const is = (column, value, op = 'eq') => ({ column, op, value });
const COUNTS = '주차,정상,주의,비고\n2026-W50,12,3,\n2026-W51,11,4,설비 점검\n2027-W01,9,6,\n';
const STOCK = `주차,품목,재고일수\n${['2026-W09', '2026-W10', '2026-W11'].flatMap((week, i) => ['가', '나'].map((item, k) => `${week},${item},${40 - i + k * 10}`)).join('\n')}`;
const before = /바로 앞 기간|period before/;

test('one row picked by its period comes with the row of the period before', async () => {
    const ko = run(COUNTS), columns = ['정상', '주의', '비고'];
    const { lines, data } = await ko({ type: 'rows', columns, filter: [is('주차', '2027-W01')] });
    assert.equal(lines[1], '바로 앞 기간(주차 2026-W51)의 행: 정상 11, 주의 4, 비고 설비 점검');
    assert.equal(data.rows.length, 1);
    // A blank cell of that row is left out, and the period itself is not repeated.
    assert.equal((await ko({ type: 'rows', columns: ['주차', ...columns], filter: [is('주차', '2026-W51')] })).lines[1], '바로 앞 기간(주차 2026-W50)의 행: 정상 12, 주의 3');
    assert.equal((await run(COUNTS, 'en')({ type: 'rows', columns: ['정상'], filter: [is('주차', '2026-W51')] })).lines[1], 'The row of the period before (주차 2026-W50): 정상 12');
});

test('the row before keeps the other conditions of the filter', async () => {
    const stock = run(STOCK);
    assert.equal((await stock({ type: 'rows', columns: ['재고일수'], filter: [is('품목', '나'), is('주차', '2026-W10')] })).lines[1], '바로 앞 기간(주차 2026-W09)의 행: 재고일수 50');
    // Written in another way in the filter, the period is the same one.
    assert.equal((await stock({ type: 'rows', columns: ['재고일수'], filter: [is('품목', '가'), is('주차', 'W11', 'contains')] })).lines[1], '바로 앞 기간(주차 2026-W10)의 행: 재고일수 39');
});

test('no row before is given without one period, one row or one row before', async () => {
    const counts = run(COUNTS), stock = run(STOCK);
    for (const [call, analysis] of [
        [counts, { type: 'rows', columns: ['정상'], filter: [is('주차', '2026-W50')] }],
        [counts, { type: 'rows', columns: ['주차'], filter: [is('주차', '2026-W51')] }],
        [counts, { type: 'rows', columns: ['주차', '정상'], filter: [is('비고', '설비 점검')] }],
        [counts, { type: 'rows', columns: ['정상'], filter: [is('주차', '2026-W51', 'gte')] }],
        [counts, { type: 'summary', columns: ['정상'], filter: [is('주차', '2026-W51')] }],
        [counts, { type: 'rows', columns: ['정상'] }],
        [stock, { type: 'rows', columns: ['품목', '재고일수'], filter: [is('주차', '2026-W10')] }],
        [run('주차,품목,값\n2026-W09,가,1\n2026-W09,나,2\n2026-W10,가,3'), { type: 'rows', columns: ['값'], filter: [is('주차', '2026-W10')] }],
        [run('번호,값\n1,5\n2,6'), { type: 'rows', columns: ['값'], filter: [is('번호', '2')] }]
    ]) {
        const { text, isError } = await call(analysis);
        assert.equal(isError, false, text);
        assert.doesNotMatch(text, before, JSON.stringify(analysis));
    }
});

test('a filter value that no row has is answered with the similar values', async () => {
    const week = await run(COUNTS)({ type: 'rows', columns: ['정상'], filter: [is('주차', 'W51')] });
    assert.equal(week.data.filteredRows, 0);
    assert.deepEqual(week.lines.slice(1), ["주차 열에 'W51' 값이 없습니다. 비슷한 값: 2026-W51(1행)."]);
    assert.deepEqual((await run(COUNTS, 'en')({ type: 'summary', columns: ['정상'], filter: [is('주차', 'w51')] })).lines.slice(1), ["Column 주차 has no 'w51'. Similar values: 2026-W51 (1 row)."]);
});

test('without a similar value the column shows what it holds', async () => {
    const stock = run(STOCK);
    const item = await stock({ type: 'rows', columns: ['재고일수'], filter: [is('주차', '2026-W10'), is('품목', '다')] });
    assert.deepEqual(item.lines.slice(1), ['조건마다 따로 맞는 행 수: 주차 2026-W10 → 2, 품목 다 → 0.', "품목 열에 '다' 값이 없습니다. 있는 값: 가, 나."]);
    const months = Array.from({ length: 12 }, (_, i) => `2026-${String(i + 1).padStart(2, '0')}`);
    const long = `연월,값,메모\n${[...months].reverse().map((month, i) => `${month},${i * 5},`).join('\n')}`;
    const many = run(long), english = run(long, 'en');
    assert.equal((await many({ type: 'rows', columns: ['값'], filter: [is('연월', '2027-01')] })).lines[1], "연월 열에 '2027-01' 값이 없습니다. 있는 값: 2026-01~2026-12(12가지).");
    assert.equal((await many({ type: 'rows', columns: ['연월'], filter: [is('값', '7')] })).lines[1], "값 열에 '7' 값이 없습니다. 있는 값: 0~55(12가지).");
    assert.equal((await many({ type: 'rows', columns: ['연월'], filter: [is('메모', '확인')] })).lines[1], "메모 열에 '확인' 값이 없습니다. 이 열은 모두 비어 있습니다.");
    assert.equal((await english({ type: 'rows', columns: ['값'], filter: [is('연월', '2027-01')] })).lines[1], "Column 연월 has no '2027-01'. It holds 12 values from 2026-01 to 2026-12.");
    const names = `이름,값\n${Array.from({ length: 10 }, (_, i) => `부서${'가나다라마바사아자차'[i]},${i}`).join('\n')}`;
    assert.equal((await run(names)({ type: 'rows', columns: ['값'], filter: [is('이름', '총무')] })).lines[1], "이름 열에 '총무' 값이 없습니다. 있는 값: 부서가, 부서나, 부서다, 부서라, 부서마, 부서바, 부서사, 부서아 외 2가지.");
});

test('conditions that match only apart are counted, and a check names nothing the data does not hold', async () => {
    const stock = run(STOCK);
    assert.deepEqual((await stock({ type: 'rows', columns: ['재고일수'], filter: [is('품목', '가'), is('재고일수', '45', 'gt')] })).lines.slice(1), ['조건마다 따로 맞는 행 수: 품목 가 → 3, 재고일수 45 초과 → 3.']);
    const check = await stock({ type: 'check', columns: ['품목', '재고일수'], written: [['가', '40']], filter: [is('주차', 'W09')] });
    assert.match(check.text, /비슷한 값: 2026-W09\(2행\)\./);
    assert.match(check.text, /자료에 없는 품목 1개: 가\.$/m);
    assert.doesNotMatch((await stock({ type: 'rows', columns: ['재고일수'], filter: [is('품목', '가')] })).text, /값이 없습니다|따로 맞는/);
});
