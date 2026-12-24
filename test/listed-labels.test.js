import { test } from 'node:test';
import assert from 'node:assert/strict';
import buildPlugin from './helpers/build-plugin.js';
import { loadHarness } from './helpers/locale-harness.js';

const code = buildPlugin();
const months = Array.from({ length: 34 }, (_, i) => `${2024 + Math.floor(i / 12)}-${String(i % 12 + 1).padStart(2, '0')}`);
const files = {
    'price.csv': `연월,가격\n${months.map((month, i) => `${month},${i + 1}`).join('\n')}`,
    'items.csv': `연월,품목,수량\n${months.map((month, i) => `${month},DRAM,${i + 1}`).join('\n')}\n${months.map((month, i) => `${month},NAND,${i + 1}`).join('\n')}`
};
const provider = locale => {
    const find = path => Object.hasOwn(files, path) ? { path, extension: 'csv' } : null;
    const vault = { getFiles: () => Object.keys(files).map(find), getAbstractFileByPath: find, cachedRead: async file => files[file.path] };
    const tools = loadHarness(code, locale).exports.createAgentProvider({ manifest: { id: 'chart-hands', name: 'Chart Hands', version: 'test' }, app: { vault } }, locale);
    return (labels, source = {}, column = '가격') => tools.callTool('build_chart', { type: 'bar', title: 'A', labels, source: { path: 'price.csv', labels: '연월', ...source }, series: [{ column }] });
};
const text = result => result.content[0].text;
const drawn = result => { assert.equal(result.isError, undefined, text(result)); return JSON.parse(result.structuredContent.staticBlock.split('\n')[1]).labels; };

test('months listed beside a file become the condition that selects exactly those months', async () => {
    const ko = provider('ko'), en = provider('en');
    const late = await ko(months.slice(12));
    assert.deepEqual(drawn(late), months.slice(12));
    assert.match(text(late), /인자를 이렇게 읽었습니다: labels의 항목만 고르는 조건을 source\.filter에 넣었습니다: \[\{"column":"연월","op":"gte","value":"2025-01"\}\]\./);
    const early = await en(months.slice(0, 12));
    assert.deepEqual(drawn(early), months.slice(0, 12));
    assert.match(text(early), /Read the arguments as: replaced labels with the source\.filter that selects those entries: \[\{"column":"연월","op":"lte","value":"2024-12"\}\]\./);
    const middle = await en(months.slice(3, 9));
    assert.deepEqual(drawn(middle), months.slice(3, 9));
    assert.match(text(middle), /"op":"gte","value":"2024-04"\},\{"column":"연월","op":"lte","value":"2024-09"\}\]/);
    // The other conditions stay.
    const items = await en(months.slice(12), { path: 'items.csv', filter: [{ column: '품목', op: 'eq', value: 'DRAM' }] }, '수량');
    assert.deepEqual(drawn(items), months.slice(12));
    assert.match(text(items), /\[\{"column":"품목","op":"eq","value":"DRAM"\},\{"column":"연월","op":"gte","value":"2025-01"\}\]/);
});

test('months with a gap, unknown months and months a condition left out are still refused', async () => {
    const call = provider('en');
    for (const [labels, source] of [
        [[...months.slice(0, 3), ...months.slice(5)]], [[months[4]]], [['2027-01', '2027-02']], [[...months.slice(12), '2026-11']],
        [months.slice(12), { filter: [{ column: '연월', op: 'prefix', value: '2025' }] }], [months.slice(12), { limit: 5 }],
        [months.slice(12), { filter: Array(4).fill({ column: '연월', op: 'gte', value: '2024-01' }) }]
    ]) {
        const result = await call(labels, source);
        assert.equal(result.isError, true, JSON.stringify([labels.length, source]));
        assert.match(text(result), /labels cannot be combined with source|labels/);
    }
});
