import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parse, stringify } from 'yaml';
import { joinDatasets } from '../src/join.js';
import { parseDataset } from '../src/eda.js';
import { readRebuild, rebuildComment } from '../src/note-charts.js';
import buildPlugin from './helpers/build-plugin.js';
import { loadHarness } from './helpers/locale-harness.js';
import { chartBlock } from './helpers/chart-block.js';

const code = buildPlugin();
const left = 'vault/a.csv';
const right = 'vault/b.csv';
const note = 'chart.md';
const join = { path: 'b.csv', on: 'month', right_on: 'period', columns: ['exports'] };
const files = {
    [left]: 'month,price\n2026-01,10USD\n2026-02,11USD\n2026-03,12USD',
    [right]: 'period,exports\n2026.1,20kg\n2026년 3월,40kg\n2026.4,50kg'
};
const args = {
    type: 'combo', style: 'report', source: { path: 'a.csv', labels: 'month', join },
    series: [{ column: 'price', kind: 'bar' }, { column: 'exports', kind: 'line', secondary: true }]
};
const plain = obj => JSON.parse(JSON.stringify(obj));
const text = result => result.content[0].text;
const ok = result => {
    assert.ok(!result.isError, text(result));
    return plain(result.structuredContent);
};
const traces = result => {
    ok(result);
    return parse(chartBlock(result).split('\n').slice(1, -1).join('\n')).data;
};
const provider = (files, locale = 'en') => {
    const { exports } = loadHarness(code, locale, { parse, stringify });
    const entries = Object.keys(files).map(path => ({ path, extension: path.split('.').at(-1) }));
    return exports.createAgentProvider({
        manifest: { id: 'chart-hands', name: 'Chart Hands', version: 'test' },
        app: { vault: {
            getAbstractFileByPath: path => entries.find(entry => entry.path === path),
            getFiles: () => entries,
            cachedRead: async file => files[file.path]
        } },
        ensureLibraries: async () => ({ validate: () => [] })
    }, locale);
};
const merge = (a, b, spec = {}, locale = 'en') => joinDatasets(
    parseDataset(a), typeof b === 'string' ? parseDataset(b) : b,
    { path: right, on: 'key', ...spec }, locale, { leftPath: left, rightPath: right }
);
const assertEvidence = (result, path, paths) => {
    assert.deepEqual(plain(result._meta['dev.agentinterop/resource']), { path, paths });
    assert.deepEqual(plain(result._meta['dev.agentinterop/evidencePaths']), paths);
};

test('join matches month spellings, keeps left order and repeats values for left duplicates', () => {
    const { dataset, info } = merge('month,x\n2026-02,1\n2026-01,2\n2026.1,3', 'period,v,w\n2026년 1월,10,11\n2026.2,20,21',
        { on: 'month', right_on: 'period', columns: ['w', 'v'] });
    assert.deepEqual(dataset.headers, ['month', 'x', 'w', 'v']);
    assert.deepEqual(dataset.rows.map(row => row.slice(2)), [['21', '20'], ['11', '10'], ['11', '10']]);
    assert.equal(info.matchedRows, 3);
    assert.equal(info.right_on, 'period');
});

test('join trims and normalizes text keys without coercing numbers or matching blanks', () => {
    const { dataset, info } = merge('key\n Café \n01\n""', `key,v\n${'Café'.normalize('NFD')},10\n1,20\n,30`);
    assert.deepEqual(dataset.rows, [[' Café ', '10'], ['01', ''], ['', '']]);
    assert.deepEqual(info.unmatched, { count: 2, keys: ['01', ''] });
    assert.deepEqual(info.unmatchedJoined, { count: 2, keys: ['1', ''] });
});

test('join caps unmatched previews at five keys in table order', () => {
    const a = Array.from({ length: 7 }, (_, i) => ` A${i} `);
    const b = Array.from({ length: 8 }, (_, i) => `B${i}`);
    const { info } = merge(`key,x\nshared,0\n${a.map(key => `${key},0`).join('\n')}`,
        `key,y\nshared,1\n${b.map(key => `${key},0`).join('\n')}`);
    assert.deepEqual(info.unmatched, { count: 7, keys: a.slice(0, 5) });
    assert.deepEqual(info.unmatchedJoined, { count: 8, keys: b.slice(0, 5) });
});

test('join applies its right filter before matching and diagnoses duplicate keys even for equal values', () => {
    const a = 'key,v\nA,1\nB,2';
    const b = 'key,v,product\nA,9,DDR5\nA,9,DDR4\nB,8,DDR5';
    assert.throws(() => merge(a, b, { columns: ['v'] }), /A \(2 rows\).*join\.filter.*"column":"product".*"value":"DDR5"/);
    assert.throws(() => merge(a, b, { columns: ['v'] }, 'ko'), /A\(2행\).*join\.filter.*예:/);
    assert.throws(() => merge(a, 'key,v\nA,9\nA,9'), error => /duplicate keys/.test(error.message) && !/Example/.test(error.message));
    const { dataset, info } = merge(a, b, { columns: ['v'], filter: [{ column: 'product', op: 'eq', value: 'DDR5' }] });
    assert.deepEqual(info.columns, ['v (b.csv)']);
    assert.deepEqual(dataset.rows, [['A', '1', '9'], ['B', '2', '8']]);
    const collision = merge('key,v,v (b.csv)\nA,1,3', 'key,v\nA,9');
    assert.deepEqual(collision.info.columns, ['v (b.csv) (2)']);
});

test('join reports missing or ambiguous column references together and explains incompatible period columns', () => {
    assert.throws(() => merge('key,x\nA,1', 'key,v\nA,9', {
        on: 'absent-left', right_on: 'absent-right', columns: ['absent-value'],
        filter: [{ column: 'absent-filter', op: 'eq', value: 'X' }]
    }), /join\.on:.*key, x[\s\S]*join\.right_on:.*key, v[\s\S]*join\.columns:[\s\S]*join\.filter\[0\]\.column:/);
    const duplicate = { headers: ['key', 'v', 'v', 'other'], rows: [['A', '1', '2', '3']] };
    assert.throws(() => merge('key\nA', duplicate), /join.columns: Ambiguous column v/);
    assert.deepEqual(merge('key\nA', duplicate, { columns: ['other'] }).dataset.rows, [['A', '3']]);
    assert.throws(() => merge('key\nA', 'key,v\nA,9', { columns: ['key'] }), /cannot include/);
    assert.throws(() => merge('month\n2026-01', 'other,v\nJanuary,1', { on: 'month', right_on: 'other' }),
        /no keys matched.*2026-01.*January.*Only join.on is a period column/);
});

test('build_chart joins two files for a combo chart, including a gap and both evidence paths', async () => {
    const result = await provider(files).callTool('build_chart', args);
    const data = ok(result);
    assert.deepEqual(traces(result).map(trace => trace.y), [[10, 11, 12], [20, null, 40]]);
    assert.equal(traces(result)[1].yaxis, 'y2');
    assert.equal(text(result).split('\n')[1], 'Joined: vault/b.csv by month = period; 2 of 3 rows matched. Added columns: exports. Keys without a partner: this table 1 row (2026-02), joined table 1 row (2026.4).');
    assert.doesNotMatch(text(result), /\p{Script=Hangul}/u);
    assert.match(data.reportSnippet, /\nSource: vault\/a.csv \+ vault\/b.csv \(by month = period\) · 3 rows$/);
    assert.match(chartBlock(result), /# chart-hands build v2: /);
    assertEvidence(result, left, [right]);
    const filtered = await provider(files).callTool('build_chart', {
        ...args, source: { ...args.source, filter: [{ column: 'exports', op: 'gt', value: '10' }], sort: { column: 'exports' }, limit: 1 }
    });
    assert.deepEqual(traces(filtered).map(trace => trace.y), [[12], [40]]);
});

test('same-note tables get a localized name suffix and the source snippet is read back', async () => {
    const path = 'tables.md';
    const markdown = '| key | v |\n| --- | --- |\n| A | 1 |\n\n| key | v | tag |\n| --- | --- | --- |\n| A | 2 | **X** |';
    for (const locale of ['ko', 'en']) {
        const column = locale === 'ko' ? 'v (tables.md, 표 2)' : 'v (tables.md, table 2)';
        const result = await provider({ [path]: markdown }, locale).callTool('build_chart', {
            type: 'bar', source: { path, join: { path, table: 2, on: 'key' }, labels: 'tag',
                filter: [{ column: 'tag', op: 'eq', value: '**X**' }] }, series: [{ column }]
        });
        const built = ok(result);
        assert.deepEqual(traces(result)[0].y, [2]);
        assert.deepEqual(built.join.columns, [column, 'tag']);
        assert.match(text(result).split('\n')[1], locale === 'ko' ? /^이어 붙임:.*표 2/ : /^Joined:.*table 2/);
        const read = await provider({ [note]: built.reportSnippet + '\n\nOther text' }, locale).callTool('read_charts', { path: note });
        assert.equal(ok(read).items[0].snippet.endLine, built.reportSnippet.split('\n').length);
        assert.equal(ok(read).items[0].rebuild.source.join.table, 2);
        assertEvidence(read, note, [path]);
    }
});

test('eda_analyze round-trips aggregate, reference compare, summaries and pivot through build_chart', async () => {
    const p = provider({ [left]: 'key,group,value\nA,One,6\nB,Two,8', [right]: 'key,reference,group2\nA,3,X\nB,2,Y' });
    const cases = [
        [{ type: 'aggregate', columns: ['group', 'reference'] }, [3, 2]],
        [{ type: 'compare', columns: ['group', 'value', 'reference'], sort: 'original' }, [200, 400]],
        [{ type: 'summary', columns: ['reference'] }, [2.5]],
        [{ type: 'summary', columns: ['reference'], by: 'group2' }, [3, 2]],
        [{ type: 'pivot', columns: ['group', 'group2', 'reference'], function: 'sum' }, null]
    ];
    for (const [analysis, values] of cases) {
        const joined = await p.callTool('eda_analyze', { path: 'a.csv', join: { path: 'b.csv', on: 'key' }, analysis });
        const result = ok(joined);
        assertEvidence(joined, left, [right]);
        assert.equal(result.join.matchedRows, 2);
        assert.equal(result.chartArgs.source.join.path, right);
        assert.match(text(joined).split('\n')[1], /^Joined:/);
        const built = await p.callTool('build_chart', result.chartArgs);
        const data = traces(built);
        if (values) assert.deepEqual(data[0].y ?? [data[0].value], values);
        const flat = provider({ [left]: 'key,group,value,reference,group2\nA,One,6,3,X\nB,Two,8,2,Y' });
        const { join: ignored, ...source } = result.chartArgs.source;
        assert.ok(ignored);
        assert.deepEqual(data, traces(await flat.callTool('build_chart', { ...result.chartArgs, source })));
    }
});

test('joined v2 recipes survive from_chart title, style, target and caption edits', async () => {
    const initial = { type: 'line', source: args.source, series: [{ column: 'price' }], target: { value: 15 } };
    const built = await provider(files).callTool('build_chart', initial);
    const p = provider({ [note]: chartBlock(built) });
    const read = await p.callTool('read_charts', { path: note });
    assertEvidence(read, note, [left, right]);
    const rebuild = ok(read).items[0].rebuild;
    assert.deepEqual(rebuild.source.join, { ...join, path: right });
    const edited = await p.callTool('build_chart', {
        from_chart: { path: note, chart: 1 }, title: 'Edited', style: 'print', target: { value: 14 }, caption: 'Updated'
    });
    assertEvidence(edited, note, [left, right]);
    assert.deepEqual(traces(edited)[0].y, traces(built)[0].y);
    const updated = ok(await provider({ [note]: chartBlock(edited) }).callTool('read_charts', { path: note })).items[0].rebuild;
    assert.deepEqual(updated, { ...rebuild, title: 'Edited', style: 'print', target: { value: 14 }, caption: 'Updated' });
    const refused = await p.callTool('build_chart', { from_chart: { path: note, chart: 1 }, source: args.source });
    assert.match(text(refused), /cannot be combined with source/);
});

test('ordinary recipes preserve their v1 bytes and newer period compare forms use v2', async () => {
    const ordinary = { type: 'line', source: { path: left, labels: 'month' }, series: [{ column: 'price' }] };
    const v1 = '# chart-hands build v1: ' + JSON.stringify(ordinary);
    assert.equal(rebuildComment(ordinary), v1);
    assert.ok(chartBlock(await provider(files).callTool('build_chart', ordinary)).split('\n').includes(v1));
    const monthly = 'month,group,v,w,z\n2025-01,A,2,4,6\n2025-01,B,3,4,6\n2025-02,B,3,4,6\n2026-01,A,4,5,7\n2026-01,B,6,5,7\n2026-02,B,6,5,7';
    const p = provider({ [left]: monthly });
    for (const [columns, base, target, field, version] of [
        [['group', 'v'], '2025-01', '2026-01', 'difference', 'v1'],
        [['v', 'w', 'z'], '2025-01', '2026-01', 'difference', 'v2'],
        [['group', 'v'], '2025-01~2025-02', '2026-01~2026-02', 'difference', 'v2'],
        [['group', 'v'], '2025', '2026', 'difference', 'v2'],
        [['group', 'v'], '2025Q1', '2026Q1', 'difference', 'v2'],
        [['group', 'v'], '2025-01', '2026-01', 'base_share', 'v2'],
        [['group', 'v'], '2025-01', '2026-01', 'target_share', 'v2'],
        [['group', 'v'], '2025-01', '2026-01', 'share_change', 'v2']
    ]) {
        const result = await p.callTool('build_chart', { type: 'bar', source: { path: left,
            analysis: { type: 'compare', columns, period: { column: 'month', base, target } } }, series: [{ column: field }] });
        ok(result);
        assert.match(chartBlock(result), new RegExp(`# chart-hands build ${version}: `));
    }
    const yearly = await provider({ [left]: 'year,group,v\n2025,A,2\n2026,A,3' }).callTool('build_chart', {
        type: 'bar', source: { path: left, analysis: { type: 'compare', columns: ['group', 'v'], period: { column: 'year', base: '2025', target: '2026' } } }, series: [{ column: 'difference' }]
    });
    ok(yearly);
    assert.match(chartBlock(yearly), /# chart-hands build v1: /);
});

test('v2 keeps recipes through 1200 characters and reports oversized recipes in both locales', async () => {
    const path = `${'folder/'.repeat(170)}b.csv`;
    const source = { ...args.source, join: { ...join, path } };
    const oversized = { ...args, source, title: 'Title' };
    const exact = { ...args, source: { ...source, join: { ...source.join, path: '' } } };
    exact.source.join.path = 'x'.repeat(1200 - JSON.stringify(exact).length);
    const marker = rebuildComment(exact);
    assert.equal(marker.split(': ')[1].length, 1200);
    assert.ok(readRebuild(marker, value => value, 'en').rebuild);
    assert.equal(readRebuild(marker.slice(0, -1) + ' }', value => value, 'en').rebuild, null);
    for (const locale of ['ko', 'en']) {
        const result = await provider({ ...files, [path]: files[right] }, locale).callTool('build_chart', oversized);
        assert.doesNotMatch(chartBlock(result), /# chart-hands build/);
        assert.match(text(result), locale === 'ko' ? /다시 만들기 정보가 길어/ : /rebuild information was too long/);
        const caption = ok(result).reportSnippet.split('\n').at(-1);
        const provenance = chartBlock(result).split('\n')[1];
        for (const line of [caption, provenance]) {
            assert.ok(line.length <= 200);
            assert.match(line, /vault\/a.csv \+ folder\/.*….*3/);
        }
    }
});

test('join validates its closed schema and uses normal dataset errors and evidence', async () => {
    const p = provider({ ...files, 'unsupported.base': '', 'overflow.md': '| period | value |\n| --- | --- |\n| 2026-01 | 1 | more |' });
    const desc = await p.describe();
    const build = desc.tools.find(tool => tool.name === 'build_chart').inputSchema.properties.source.properties.join;
    const eda = desc.tools.find(tool => tool.name === 'eda_analyze').inputSchema.properties.join;
    for (const schema of [build, eda]) {
        assert.equal(schema.additionalProperties, false);
        assert.deepEqual(plain(schema.required), ['path', 'on']);
        assert.equal(schema.properties.filter.items.additionalProperties, false);
    }
    const run = (spec, extra) => p.callTool('build_chart', { ...args, source: { ...args.source, join: spec }, ...extra });
    assert.equal(ok(await run(join)).valid, true);
    assert.match(text(await run({ ...join, extra: true })), /^join must be an object/);
    assert.match(text(await run({ ...join, columns: ['exports', 'exports'] })), /distinct column names/);
    assert.match(text(await run(join, { labels: ['A'] })), /top-level labels cannot be combined with source/);
    assert.match(text(await run(join, { series: [{ values: [1] }] })), /with source, use column instead of value arrays/);
    const missing = await run({ ...join, path: 'missing.csv' });
    assert.equal(ok(await run(join)).join.path, right);
    assert.equal(missing.structuredContent.code, 'NOT_FOUND');
    assert.match(text(missing), /^join.path: File not found/);
    assert.match(text(await run({ ...join, path: 'unsupported.base' })), /^join.path: Bases files/);
    assert.match(text(await run({ ...join, path: 'overflow.md' })), /^join.path: Line 3 of table 1/);
    assertEvidence(await run({ ...join, columns: ['missing'] }), left, [right]);
    const badAnalysis = await p.callTool('eda_analyze', { path: left, join, analysis: { type: 'summary', columns: ['missing'] } });
    assertEvidence(badAnalysis, left, [right]);
});
