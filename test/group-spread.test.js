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
const bundle = new Module(path.join(__dirname, 'group-spread-plugin.js'), module);
bundle.filename = bundle.id; bundle.paths = Module._nodeModulePaths(__dirname);
bundle._compile(require('./helpers/build-plugin')(), bundle.filename);
Module._load = load;
const spread = async (csv, analysis, locale = 'ko') => {
    const provider = bundle.exports.createAgentProvider({ manifest: { id: 'chart-hands', name: 'Chart Hands', version: 'test' },
        app: { vault: { getAbstractFileByPath: file => file === 'data.csv' ? { path: file, extension: 'csv' } : null, cachedRead: async () => csv } } }, locale);
    const result = await provider.callTool('eda_analyze', { path: 'data.csv', analysis: { type: 'summary', by: '구분', ...analysis } });
    assert.ok(!result.isError, result.content[0].text);
    return { line: result.content[0].text.split('\n').find(line => /^집단 사이|^Largest differences/.test(line)), data: result.structuredContent.spread };
};
const SURVEY = '구분,가격,인력,보조금\n기업,5,4,2\n기업,4,4,3\n전문가,5,2,4\n전문가,5,3,5\n';

test('the columns in which two groups differ most are named with both values', async () => {
    const analysis = { columns: ['가격', '인력', '보조금'], function: 'mean' }, { line, data } = await spread(SURVEY, analysis);
    assert.equal(line, '집단 사이 차이가 큰 열(가장 큰 집단 − 가장 작은 집단): 1위 보조금 2.00(전문가 4.50, 기업 2.50), 2위 인력 1.50(기업 4.00, 전문가 2.50), 3위 가격 0.50(전문가 5.00, 기업 4.50)');
    assert.deepEqual(data.map(({ rank, column, difference }) => [rank, column, difference]), [[1, '보조금', 2], [2, '인력', 1.5], [3, '가격', 0.5]]);
    assert.equal((await spread(SURVEY, analysis, 'en')).line, 'Largest differences between the groups (highest − lowest): #1 보조금 2.00 (전문가 4.50, 기업 2.50), #2 인력 1.50 (기업 4.00, 전문가 2.50), #3 가격 0.50 (전문가 5.00, 기업 4.50)');
});

test('three groups, equal differences, rates and missing values', async () => {
    const rates = '구분,A,B,C,D\n가,10%,20%,5%,\n나,30%,40%,5%,7%\n다,15%,25%,5%,\n';
    const { line, data } = await spread(rates, { columns: ['A', 'B', 'C', 'D'] });
    // C is the same everywhere, and D has a value in one group only.
    assert.deepEqual(data.map(({ rank, column, display, highest, lowest }) => [rank, column, display, highest.group, lowest.group]), [[1, 'A', '20.0%p', '나', '가'], [1, 'B', '20.0%p', '나', '가']]);
    assert.match(line, /1위 A 20\.0%p\(나 30\.0%, 가 10\.0%\), 1위 B 20\.0%p\(나 40\.0%, 가 20\.0%\)$/);
});

test('the difference as written is that of the two values as written', async () => {
    const line = async (csv, analysis) => (await spread(csv, { columns: ['X', 'Y'], function: 'median', ...analysis })).line;
    assert.match(await line('구분,X,Y\nA,100.4,200\nB,99.6,200\n'), /: 1위 X 0\.8\(A 100\.4, B 99\.6\)$/);
    // 4.045 − 3.344 is 0.701: with two decimals 4.05 − 3.34 would be 0.71.
    assert.match(await line('구분,X,Y\nA,4.045,1.01\nB,3.344,1.01\n'), /1위 X 0\.701\(A 4\.045, B 3\.344\)$/);
    assert.match(await line('구분,X,Y\nA,1000.5,1\nB,2000.25,3\n', { function: 'sum' }), /1위 X 999\.75\(B 2,000\.25, A 1,000\.50\), 2위 Y 2\.00\(B 3\.00, A 1\.00\)$/);
});

test('a count of zero is a value, and a difference that no number holds is left out', async () => {
    assert.match((await spread('구분,X,Y\nA,,1\nB,4,1\nB,5,1\n', { columns: ['X', 'Y'], function: 'count' })).line, /1위 X 2\(B 2, A 0\), 2위 Y 1\(B 2, A 1\)$/);
    assert.match((await spread('구분,X,Y\nA,-1e308,1\nB,1e308,2\n', { columns: ['X', 'Y'], function: 'sum' })).line, /: 1위 Y /);
});

test('one column, one group or equal groups have no such line', async () => {
    assert.deepEqual(await spread(SURVEY, { columns: ['가격'] }), { line: undefined, data: undefined });
    assert.equal((await spread(SURVEY, { columns: ['가격', '인력'], filter: [{ column: '구분', op: 'eq', value: '기업' }] })).line, undefined);
    assert.equal((await spread('구분,A,B\n가,1,2\n나,1,2\n', { columns: ['A', 'B'] })).line, undefined);
    const five = `구분,A,B\n${['가', '나', '다', '라', '마'].map((name, i) => `${name},${i},${i * 2}`).join('\n')}\n`;
    assert.equal((await spread(five, { columns: ['A', 'B'] })).line, undefined);
    assert.match((await spread(five, { columns: ['A', 'B'], filter: [{ column: '구분', op: 'ne', value: '마' }] })).line, /1위 B 6\.00\(라 6\.00, 가 0\.00\), 2위 A 3\.00/);
});
