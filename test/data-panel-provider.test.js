import { test } from 'node:test';
import assert from 'node:assert/strict';
import buildPlugin from './helpers/build-plugin.js';
import { loadHarness } from './helpers/locale-harness.js';
import { tableDataset } from '../src/markdown-table.js';

const path = 'folder/data.md';
const table = '| month | value |\n|---|---|\n| 2025-01 | 1 |\n| 2025-02 | 3 |';
const text = '| ignored |\n|---|\n\n' + table;
const { exports } = loadHarness(buildPlugin(), 'en');
const plain = value => JSON.parse(JSON.stringify(value));

test('person suggestions retain the checked builds and use a single supplied dataset', async () => {
    let reads = 0;
    const manifest = { id: 'chart-hands', name: 'Chart Hands', version: 'test' };
    const plugin = { manifest, app: { vault: {
        getAbstractFileByPath: name => name === path ? { path, extension: 'md' } : null,
        cachedRead: async () => { reads++; return text; }
    } } };
    const provider = exports.createAgentProvider(plugin, 'en', { now: () => new Date(2026, 0, 1) });
    const args = { goal: 'trend', label: 'month', values: ['value'] };
    const snapshot = { path, dataset: tableDataset(text, 2) };
    const person = await provider.suggestForPerson(snapshot, args);
    assert.equal(reads, 0);
    assert.ok(person.candidates.some(candidate => candidate.built));
    const agent = (await provider.callTool('suggest_chart', { path, table: 2, ...args })).structuredContent;
    assert.deepEqual(plain(person.candidates.map(x => x.build)), plain(agent.candidates.map(x => x.build)));
    for (const candidate of person.candidates.filter(x => x.built)) {
        const saved = await provider.callTool('build_chart', candidate.build);
        assert.deepEqual(plain(candidate.built), plain(saved.structuredContent));
    }
    const descriptor = await provider.describe();
    assert.ok(!JSON.stringify(descriptor).includes('ForPerson'));
    assert.equal((await provider.callTool('suggestForPerson')).structuredContent.code, 'UNKNOWN_TOOL');
});

test('person profile reads all columns and reports overflow with the engine line numbers', () => {
    const provider = exports.createAgentProvider({ manifest: {} }, 'en');
    const dataset = tableDataset(table + '\n| Total | 4 | extra |');
    const result = provider.profileForPerson({ path, dataset });
    assert.equal(result.rowIssueCount, 1);
    assert.deepEqual(plain(result.rowIssues), [{ line: 5, expected: 2, actual: 3 }]);
    assert.equal(result.summaryRowCandidates[0].line, 5);
    assert.equal(result.columns.length, 2);
    assert.equal(result.overflow.line, 5);
});

test('the person can choose an aggregation when the recommendation engine cannot infer one', async () => {
    const provider = exports.createAgentProvider({ manifest: {} }, 'en');
    const dataset = tableDataset('| month | distance |\n|---|---|\n| 2025-01 | 2km |\n| 2025-01 | 4km |\n| 2025-02 | 7km |');
    const snapshot = { path, dataset };
    const request = { goal: 'trend', label: 'month', values: ['distance'] };
    const noChoice = await provider.suggestForPerson(snapshot, request);
    assert.deepEqual(plain(noChoice.needs), ['function']);
    for (const fn of ['sum', 'mean']) {
        const result = await provider.suggestForPerson(snapshot, { ...request, function: fn });
        assert.ok(result.candidates[0].built);
        assert.equal(result.candidates[0].built.source.analysis.function, fn);
    }
});
