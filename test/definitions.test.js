'use strict';
// What a host sends to the model with every request. The texts are kept short, so what they leave out is checked by the tools themselves.
const assert = require('node:assert/strict');
const test = require('node:test');
const buildPlugin = require('./helpers/build-plugin');
const { loadHarness } = require('./helpers/locale-harness');

const code = buildPlugin();
const files = { 'data.csv': `월,값,다른값\n${Array.from({ length: 12 }, (_, i) => `2026-${String(i + 1).padStart(2, '0')},${i + 1},${20 - i}`).join('\n')}`, 'note.md': '| a | b |\n|---|---|\n| x | 1 |' };
const provider = locale => {
    const find = path => Object.hasOwn(files, path) ? { path, extension: path.split('.').pop() } : null;
    return loadHarness(code, locale).exports.createAgentProvider({ manifest: { id: 'chart-hands', name: 'Chart Hands', version: 'test' }, app: { vault: { getFiles: () => Object.keys(files).map(find), getAbstractFileByPath: find, cachedRead: async file => files[file.path] } } }, locale);
};
const names = (schema, at = '') => [...Object.entries(schema.properties ?? {}).flatMap(([key, value]) => [at + key, ...names(value, `${at}${key}.`)]), ...(schema.items ? names(schema.items, `${at.slice(0, -1)}[].`) : [])];

// A host refuses a name that is not declared, and calls are kept in chats and notes: a name that was ever declared stays.
const condition = at => ['column', 'op', 'value'].map(key => `${at}filter[].${key}`).join(' '), join = 'join join.path join.table join.on join.right_on join.columns join.filter';
const emphasis = 'highlight highlight.labels highlight.top highlight.bottom highlight.below_target highlight.above_target';
const DECLARED = {
    eda_profile: 'path table from',
    eda_analyze: `path table ${join} ${condition('join.')} analysis ${['type', 'columns', 'by', 'filter', 'period', 'period.column', 'period.base', 'period.target', 'rank_by', 'method', 'bins', 'function', 'sort', 'sort_by', 'limit', 'offset', 'written'].map(key => `analysis.${key}`).join(' ')} ${condition('analysis.')}`,
    check_chart: 'source',
    read_charts: 'path from chart compare compare.path compare.table compare.labels compare.columns compare.tolerance',
    get_chart_guide: 'topic',
    build_chart: `type from_chart from_chart.path from_chart.chart title title_from source source.path source.table ${join.split(' ').map(key => `source.${key}`).join(' ')} ${condition('source.join.')} source.analysis ${['type', 'columns', 'by', 'filter', 'function', 'sort', 'limit', 'period', 'period.column', 'period.base', 'period.target', 'rank_by'].map(key => `source.analysis.${key}`).join(' ')} ${condition('source.analysis.')} source.labels source.x source.filter ${condition('source.')} source.sort source.sort.column source.sort.order source.limit labels parents measure series ${['column', 'sizeColumn', 'name', 'values', 'x', 'size', 'text', 'kind', 'secondary'].map(key => `series[].${key}`).join(' ')} x_title y_title y2_title stacked bins range_slider style gauge target target.value target.label target.series ${emphasis} unit caption`,
    suggest_chart: `path table goal request label values reference top filter ${condition('')} period period.column period.base period.target target_value ${emphasis}`
};
// Characters of the definition of a tool as it is sent. A longer text needs a measured reason.
const LONGEST = { ko: { eda_profile: 980, eda_analyze: 4510, check_chart: 660, read_charts: 1270, get_chart_guide: 450, build_chart: 7920, suggest_chart: 2210 }, en: { eda_profile: 980, eda_analyze: 4770, check_chart: 660, read_charts: 1270, get_chart_guide: 450, build_chart: 8220, suggest_chart: 2210 } };

test('every argument that a released version declared is still declared', async () => {
    for (const locale of ['ko', 'en']) for (const { name, inputSchema } of (await provider(locale).describe()).tools) {
        const declared = names(inputSchema);
        assert.deepEqual(DECLARED[name].split(' ').filter(key => !declared.includes(key)), [], `${locale} ${name}`);
    }
});

test('the definitions stay within the size they were cut to', async () => {
    for (const locale of ['ko', 'en']) for (const { name, description, inputSchema } of (await provider(locale).describe()).tools) {
        const size = JSON.stringify({ name, description, parameters: inputSchema }).length;
        assert.ok(size <= LONGEST[locale][name], `${locale} ${name}: ${size} characters`);
    }
});

test('a value beyond a limit that the definitions do not state is refused with the limit', async () => {
    const many = (count, value = i => `c${i}`) => Array.from({ length: count }, (_, i) => value(i)), nine = many(9, i => ({ column: '월', op: 'ne', value: `20${10 + i}-01` }));
    const eda = (analysis, rest = {}) => ['eda_analyze', { path: 'data.csv', ...rest, analysis: { type: 'summary', columns: ['값'], ...analysis } }];
    const chart = (source, rest = {}) => ['build_chart', { type: 'bar', source: { path: 'data.csv', labels: '월', ...source }, series: [{ column: '값' }], ...rest }];
    const direct = args => ['build_chart', { type: 'bar', labels: ['a', 'b'], series: [{ values: [1, 2] }], ...args }];
    const joined = rest => ({ join: { path: 'data.csv', on: '월', ...rest } });
    const cases = [
        [['eda_profile', { path: '' }], /path/], [['eda_profile', { path: 'note.md', table: 0 }], /table/], [['eda_profile', { path: 'note.md', table: 2 }], /table/],
        [eda({}, joined({ path: '' })), /join\.path/], [eda({}, joined({ columns: [] })), /20/], [eda({}, joined({ columns: many(21) })), /20/], [eda({}, joined({ filter: nine })), /8/], [eda({}, joined({ table: 0 })), /1000/],
        [eda({ columns: [] }), /20/], [eda({ columns: many(21) }), /20/], [eda({ filter: nine }), /8/], [eda({ type: 'histogram', bins: 51 }), /50/], [eda({ type: 'histogram', bins: 0 }), /50/],
        [eda({ type: 'rows', limit: 1001 }), /1000/], [eda({ type: 'rows', limit: 0 }), /1000/], [eda({ type: 'rows', offset: -1 }), /offset/],
        [eda({ type: 'check', columns: ['월', '값'], written: [] }), /200/], [eda({ type: 'check', columns: ['월', '값'], written: many(201, () => ['2026-01', '1']) }), /200/], [eda({ type: 'check', columns: ['월', '값'], written: [['2026-01']] }), /written/],
        [chart({ filter: nine }), /8/], [chart({ limit: 0 }), /200/], [chart({ limit: 201 }), /200/],
        [['build_chart', { type: 'bar', source: { path: 'data.csv', analysis: { type: 'aggregate', columns: ['월', '값'], limit: 101 } }, series: [{ column: 'value' }] }], /100/],
        [direct({ labels: many(201), series: [{ values: many(201, i => i) }] }), /200/], [direct({ type: 'treemap', parents: many(201, () => '') }), /200/], [direct({ type: 'waterfall', measure: many(201, () => 'relative') }), /200/],
        [direct({ series: [{ values: [] }] }), /values/], [direct({ type: 'histogram', labels: undefined, bins: 201 }), /200/], [['build_chart', { type: 'bubble', series: [{ x: [1], values: [1], size: [-1] }] }], /size/],
        ...[{ labels: [] }, { labels: many(51, () => 'a') }, { top: 0 }, { top: 51 }, { bottom: 51 }].map(highlight => [direct({ highlight }), /highlight/]),
        [['suggest_chart', { path: 'data.csv', goal: 'rank', top: 51 }], /50/], [['suggest_chart', { path: 'data.csv', goal: 'rank', values: many(13) }], /12/], [['suggest_chart', { path: 'data.csv', goal: 'rank', filter: nine }], /8/], [['suggest_chart', { path: 'data.csv', goal: 'rank', highlight: { top: 0 } }], /highlight/]
    ];
    for (const locale of ['ko', 'en']) {
        const tools = provider(locale);
        for (const [[name, args], says] of cases) {
            const { isError, structuredContent, content } = await tools.callTool(name, args, { caller: { conversationId: 'limits' } }), told = `${locale} ${name} ${JSON.stringify(args).slice(0, 120)}: ${content[0].text}`;
            assert.equal(isError, true, told);
            assert.notEqual(structuredContent.code, 'INTERNAL', told);
            assert.match(content[0].text, says, told);
        }
    }
});
