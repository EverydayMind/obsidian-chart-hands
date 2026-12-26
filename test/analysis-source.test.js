import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseDataset, resolveChartSource } from '../src/eda.js';
import { buildChartDefinition } from '../src/chart-builder.js';
import { parseStaticChart } from '../src/static-chart.js';
import { createRequire } from 'node:module';
import Module from 'node:module';

const data = parseDataset('부서,실적,목표,연도\nA,95억원,100억원,2025\nA,100억원,100억원,2026\nB,50억원,100억원,2025\nB,60억원,100억원,2026');
const aggregate = { type: 'aggregate', columns: ['부서', '실적'] };
const period = { type: 'compare', columns: ['부서', '실적'], period: { column: '연도', base: '2025', target: '2026' } };
const reference = { type: 'compare', columns: ['부서', '실적', '목표'], filter: [{ column: '연도', op: 'eq', value: '2025' }] };
const resolve = (analysis, type = 'bar', series = [{ column: 'value' }], extra = {}) => resolveChartSource(data, { type, source: { path: 'data.csv', analysis }, series, ...extra }, 'en');

test('aggregate fields, units, shares and invalid fields', () => {
    assert.deepEqual(resolve(aggregate).series[0].values, [195, 110]);
    const share = resolve(aggregate, 'donut', [{ column: 'share' }]);
    assert.equal(share.unit, '%'); assert.equal(share.series[0].quantity, 'share');
    assert.equal(share.series[0].values[0], 195 / 305 * 100);
    assert.throws(() => resolve({ ...aggregate, function: 'mean' }, 'bar', [{ column: 'share' }]), /value/);
    assert.equal(resolve({ ...aggregate, function: 'count' }).unit, undefined);
    const count = resolve({ type: 'aggregate', columns: ['부서'], function: 'count' });
    assert.equal(count.series[0].name, 'Count');
    assert.equal(count.y_title, 'Count');
    assert.throws(() => resolve(aggregate, 'scatter'), /chart type/);
    assert.throws(() => resolve(aggregate, 'bar', [{ column: 'other' }]), /value\(amount\), share\(percentage\)/);
});

test('compare coordinates, axes, waterfall constraints and duplicate labels', () => {
    const combo = resolve(period, 'combo', [{ column: 'base' }, { column: 'target' }]);
    assert.deepEqual(combo.series[0].values, [50, 95]);
    assert.deepEqual(resolve(period, 'barh', [{ column: 'difference' }]).series[0].values, [5, 10]);
    assert.equal(resolve(reference, 'bar', [{ column: 'ratio' }]).series[0].values[0], 95);
    const withTarget = resolve(reference, 'bar', [{ column: 'ratio' }], { target: { value: 95 } });
    assert.equal(buildChartDefinition(withTarget).layout.shapes[0].y0, withTarget.series[0].values[0]);
    assert.throws(() => resolve(reference, 'bar', [{ column: 'value' }, { column: 'ratio' }]), /different units/);
    assert.doesNotThrow(() => resolve(reference, 'bar', [{ column: 'value' }, { column: 'ratio', secondary: true }]));
    assert.doesNotThrow(() => resolve(period, 'waterfall', [{ column: 'difference' }]));
    for (const [spec, field, extra] of [[{ ...period, function: 'mean' }, 'difference', {}], [{ ...period, limit: 1 }, 'difference', {}], [period, 'rate', {}], [period, 'difference', { measure: ['relative', 'relative'] }], [reference, 'difference', {}]]) assert.throws(() => resolve(spec, 'waterfall', [{ column: field }], extra), /waterfall/);
    assert.throws(() => resolveChartSource(data, { type: 'donut', source: { path: 'x', labels: '부서' }, series: [{ column: '실적' }] }, 'en'), /Duplicate/);
    assert.throws(() => buildChartDefinition({ type: 'pie', labels: ['A', 'A'], series: [{ values: [1, 2] }] }, { locale: 'en' }), /Duplicate/);
    assert.doesNotThrow(() => buildChartDefinition({ type: 'scatter', labels: ['A', 'A'], series: [{ x: [1, 2], values: [1, 2] }] }, { locale: 'en' }));
    const long = parseDataset(`g,v\n${'a'.repeat(100)}x,1\n${'a'.repeat(100)}y,2`);
    assert.throws(() => resolveChartSource(long, { type: 'bar', source: { path: 'x', analysis: { type: 'aggregate', columns: ['g', 'v'] } }, series: [{ column: 'value' }] }, 'en'), /Duplicate/);
});

test('one value column with a label column is corrected to a chart without an analysis', () => {
    const one = (source, locale) => resolveChartSource(data, { type: 'bar', source: { path: 'sales.csv', ...source } }, locale);
    const sum = { type: 'aggregate', columns: ['실적'], function: 'sum' };
    assert.throws(() => one({ labels: '부서', analysis: sum }, 'ko'),
        /^Error: 열 하나를 부서별로 그대로 그리려면 source\.analysis를 빼고 이렇게 부르세요: source:\{"path":"sales\.csv","labels":"부서"\},series:\[\{"column":"실적"\}\]\. 부서 하나에 행이 여럿이라 더해야 하면/);
    assert.throws(() => one({ x: '부서', analysis: { ...sum, filter: [{ column: '실적', op: 'gt', value: 1 }] } }, 'en'),
        /leave out source\.analysis: source:\{"path":"sales\.csv","labels":"부서","filter":\[\{"column":"실적","op":"gt","value":1\}\]\},series:\[\{"column":"실적"\}\]\. If one 부서 has several rows/);
    // Counting rows and two columns keep the correction inside the analysis.
    for (const analysis of [{ type: 'aggregate', columns: ['실적'], function: 'count' }, aggregate])
        assert.throws(() => one({ labels: '부서', analysis }, 'ko'), /source\.analysis와 함께 쓸 수 없는 source 키: labels/);
});

test('source conflicts, empty groups, percent differences and static quantities', () => {
    for (const key of ['labels', 'sort', 'limit', 'filter']) assert.throws(() => resolveChartSource(data, { type: 'bar', source: { path: 'x', analysis: aggregate, [key]: 'x' }, series: [{ column: 'value' }] }, 'en'), new RegExp(`${key}.*inside analysis`));
    // F9: error lists actual offending keys and builds example from the call's path and analysis
    assert.throws(
        () => resolveChartSource(data, { type: 'bar', source: { path: 'sales.csv', labels: '부서', sort: { column: '실적' }, analysis: aggregate }, series: [{ column: 'value' }] }, 'ko'),
        /source\.analysis와 함께 쓸 수 없는 source 키: labels, sort\. 범주는 분석 결과의 그룹에서 오고, filter·sort·limit은 analysis 안에 씁니다\. 예: source:\{"path":"sales\.csv","analysis":\{"type":"aggregate","columns":\["부서","실적"\]\}\},series:\[\{"column":"value"\}\]/
    );
    assert.throws(
        () => resolveChartSource(data, { type: 'bar', source: { path: 'sales.csv', labels: '부서', sort: { column: '실적' }, analysis: aggregate }, series: [{ column: 'value' }] }, 'en'),
        /labels, sort.*inside analysis.*source:\{"path":"sales\.csv","analysis":\{"type":"aggregate","columns":\["부서","실적"\]\}\},series:\[\{"column":"value"\}\]/
    );
    assert.throws(() => resolve({ ...aggregate, filter: [{ column: '부서', op: 'eq', value: 'missing' }] }), /no groups/);
    const pct = parseDataset('g,v,p\nA,10%,2025\nA,20%,2026');
    const args = { type: 'barh', source: { path: 'x', analysis: { type: 'compare', columns: ['g', 'v'], period: { column: 'p', base: '2025', target: '2026' } } }, series: [{ column: 'difference' }] };
    assert.equal(resolveChartSource(pct, args, 'en').unit, '%p');
    assert.throws(() => resolveChartSource(pct, { ...args, type: 'waterfall' }, 'en'), /waterfall/);
    const s = resolve(aggregate); assert.doesNotThrow(() => parseStaticChart(JSON.stringify(s)));
    s.series[0].quantity = 'wrong'; assert.throws(() => parseStaticChart(JSON.stringify(s)));
});

test('handler reports analysis provenance and renders a Markdown table static block', async () => {
    const require = createRequire(import.meta.url), load = Module._load;
    const { chartBlock } = require('./helpers/chart-block');
    const yaml = require('yaml');
    Module._load = function (request, ...rest) {
        if (request === 'obsidian') return { Plugin: class {}, PluginSettingTab: class {}, Setting: class {}, MarkdownRenderChild: class {}, moment: { locale: () => 'en' }, parseYaml: yaml.parse, stringifyYaml: yaml.stringify };
        return load.call(this, request, ...rest);
    };
    const bundle = new Module(require.resolve('./helpers/build-plugin.js'));
    bundle.filename = require.resolve('./helpers/build-plugin.js'); bundle.paths = Module._nodeModulePaths(process.cwd());
    bundle._compile(require('./helpers/build-plugin.js')(), bundle.filename); Module._load = load;
    const p = bundle.exports.createAgentProvider({ manifest: { id: 'chart-hands', name: 'Chart Hands', version: 'test' }, app: { vault: {
        getAbstractFileByPath: path => ({ path, extension: 'md' }), cachedRead: async () => '| group | value |\n|---|---|\n| A | 95 |\n| B | 5 |'
    } } }, 'en', { now: () => new Date(2026, 10, 23) });
    const result = await p.callTool('build_chart', { type: 'donut', source: { path: 'data.md', analysis: { type: 'aggregate', columns: ['group', 'value'] } }, series: [{ column: 'share' }] });
    assert.equal(result.isError, undefined);
    assert.deepEqual(result.structuredContent.source.analysis, { type: 'aggregate', columns: ['group', 'value'], function: 'sum' });
    assert.equal(result.structuredContent.source.groupCount, 2);
    assert.match(chartBlock(result), /analysis aggregate group value sum/);
    const frozen = JSON.parse(result.structuredContent.staticBlock.replace(/^```chart-hands-static\n|\n```$/g, ''));
    assert.equal(frozen.series[0].quantity, 'share');
    assert.deepEqual(parseStaticChart(JSON.stringify(frozen)).data[0].values, [95, 5]);
});

function parseSourceSeriesExample(message) {
    const start = message.indexOf('source:{');
    assert.notEqual(start, -1, `Missing source:{ example in: ${message}`);
    const rest = message.slice(start);
    const marker = ',series:[';
    const split = rest.indexOf(marker);
    assert.notEqual(split, -1, `Missing ,series:[ example in: ${message}`);
    const source = JSON.parse(rest.slice('source:'.length, split));
    let i = split + ',series:'.length, depth = 0, inStr = false, esc = false;
    for (; i < rest.length; i++) {
        const ch = rest[i];
        if (inStr) {
            if (esc) esc = false;
            else if (ch === '\\') esc = true;
            else if (ch === '"') inStr = false;
        } else {
            if (ch === '"') inStr = true;
            else if (ch === '[') depth++;
            else if (ch === ']') { depth--; if (depth === 0) { i++; break; } }
        }
    }
    const series = JSON.parse(rest.slice(split + ',series:'.length, i));
    return { source, series };
}

function loadProviderFactory() {
    const require = createRequire(import.meta.url), load = Module._load;
    const yaml = require('yaml');
    Module._load = function (request, ...rest) {
        if (request === 'obsidian') return { Plugin: class {}, PluginSettingTab: class {}, Setting: class {}, MarkdownRenderChild: class {}, moment: { locale: () => 'ko' }, parseYaml: yaml.parse, stringifyYaml: yaml.stringify };
        return load.call(this, request, ...rest);
    };
    const bundle = new Module(require.resolve('./helpers/build-plugin.js'));
    bundle.filename = require.resolve('./helpers/build-plugin.js'); bundle.paths = Module._nodeModulePaths(process.cwd());
    bundle._compile(require('./helpers/build-plugin.js')(), bundle.filename); Module._load = load;
    return { createAgentProvider: bundle.exports.createAgentProvider, yaml, chartBlock: require('./helpers/chart-block').chartBlock };
}

test('WP-1: analysis source rejection examples round-trip through build_chart with matching values', async () => {
    const { createAgentProvider, yaml, chartBlock } = loadProviderFactory();
    const files = {
        'sales.csv': '부서,실적,목표,연도\nA,95억원,100억원,2025\nA,100억원,100억원,2026\nB,50억원,100억원,2025\nB,60억원,100억원,2026',
        'notes.md': [
            '| 부서 | 실적 |',
            '|---|---|',
            '| X | 1 |',
            '',
            '| 부서 | 실적 | 목표 | 연도 |',
            '|---|---|---|---|',
            '| A | 10 | 20 | 2025 |',
            '| A | 30 | 20 | 2026 |',
            '| B | 40 | 50 | 2025 |'
        ].join('\n')
    };
    const makeProvider = locale => createAgentProvider({
        manifest: { id: 'chart-hands', name: 'Chart Hands', version: 'test' },
        app: { vault: {
            getAbstractFileByPath: p => Object.hasOwn(files, p) ? { path: p, extension: p.split('.').pop() } : null,
            cachedRead: async f => files[f.path]
        } }
    }, locale, { now: () => new Date(2026, 10, 23) });

    const traceValues = built => {
        const def = yaml.parse(chartBlock(built).replace(/^```plotly\n|\n```$/g, ''));
        return def.data.map(trace => trace.type === 'pie' ? trace.values : trace.type === 'indicator' ? [trace.value] : trace.orientation === 'h' ? trace.x : trace.y);
    };

    const cases = [
        {
            name: 'aggregate omitted function + share series with redundant labels', normalized: 'source.labels → (dropped)',
            bad: { type: 'donut', source: { path: 'sales.csv', labels: '부서', analysis: { type: 'aggregate', columns: ['부서', '실적'] } }, series: [{ column: 'share', name: '비중' }] },
            expected: { type: 'donut', source: { path: 'sales.csv', analysis: { type: 'aggregate', columns: ['부서', '실적'] } }, series: [{ column: 'share', name: '비중' }] }
        },
        {
            name: 'aggregate mean replaces share with value (forbidden labels)',
            bad: { type: 'bar', source: { path: 'sales.csv', labels: '부서', analysis: { type: 'aggregate', columns: ['부서', '실적'], function: 'mean' } }, series: [{ column: 'share' }] },
            expected: { type: 'bar', source: { path: 'sales.csv', analysis: { type: 'aggregate', columns: ['부서', '실적'], function: 'mean' } }, series: [{ column: 'value' }] }
        },
        {
            name: 'compare without period preserves secondary series (forbidden sort)',
            bad: { type: 'bar', source: { path: 'sales.csv', sort: { column: '실적' }, analysis: { type: 'compare', columns: ['부서', '실적', '목표'], filter: [{ column: '연도', op: 'eq', value: '2025' }] } }, series: [{ column: 'value' }, { column: 'ratio', secondary: true }] },
            expected: { type: 'bar', source: { path: 'sales.csv', analysis: { type: 'compare', columns: ['부서', '실적', '목표'], filter: [{ column: '연도', op: 'eq', value: '2025' }] } }, series: [{ column: 'value' }, { column: 'ratio', secondary: true }] }
        },
        {
            name: 'compare with period shows both periods when series is empty',
            bad: { type: 'bar', source: { path: 'sales.csv', analysis: period }, series: [] },
            expected: { type: 'bar', source: { path: 'sales.csv', analysis: period }, series: [{ column: 'base' }, { column: 'target' }] }
        },
        {
            name: 'compare period + waterfall replaces caller target with difference',
            bad: { type: 'waterfall', source: { path: 'sales.csv', labels: '부서', analysis: period }, series: [{ column: 'target' }] },
            expected: { type: 'waterfall', source: { path: 'sales.csv', analysis: period }, series: [{ column: 'difference' }] }
        },
        {
            name: 'summary + pie keeps first valid field only (forbidden filter merged)',
            bad: { type: 'pie', source: { path: 'sales.csv', filter: [{ column: '연도', op: 'eq', value: '2025' }], analysis: { type: 'summary', columns: ['실적', '목표'] } }, series: [{ column: 'share' }, { column: 'value' }] },
            expected: { type: 'pie', source: { path: 'sales.csv', analysis: { type: 'summary', columns: ['실적', '목표'], filter: [{ column: '연도', op: 'eq', value: '2025' }] } }, series: [{ column: 'share' }] }
        },
        {
            name: 'summary + indicator replaces share with value (missing series)',
            bad: { type: 'indicator', source: { path: 'sales.csv', analysis: { type: 'summary', columns: ['실적'] } }, series: [] },
            expected: { type: 'indicator', source: { path: 'sales.csv', analysis: { type: 'summary', columns: ['실적'] } }, series: [{ column: 'value' }] }
        },
        {
            name: 'summary + indicator with forbidden filter and share series',
            bad: { type: 'indicator', source: { path: 'sales.csv', filter: [{ column: '연도', op: 'eq', value: '2026' }], analysis: { type: 'summary', columns: ['실적'] } }, series: [{ column: 'share' }] },
            expected: { type: 'indicator', source: { path: 'sales.csv', analysis: { type: 'summary', columns: ['실적'], filter: [{ column: '연도', op: 'eq', value: '2026' }] } }, series: [{ column: 'value' }] }
        },
        {
            name: 'pivot + bar merges source.filter and keeps value field',
            bad: { type: 'bar', source: { path: 'sales.csv', filter: [{ column: '부서', op: 'eq', value: 'A' }], analysis: { type: 'pivot', columns: ['연도', '부서', '실적'] } }, series: [{ column: 'share' }] },
            expected: { type: 'bar', source: { path: 'sales.csv', analysis: { type: 'pivot', columns: ['연도', '부서', '실적'], filter: [{ column: '부서', op: 'eq', value: 'A' }] } }, series: [{ column: 'value' }] }
        },
        {
            name: 'caller series with CSV column name instead of analysis field',
            bad: { type: 'bar', source: { path: 'sales.csv', labels: '부서', analysis: { type: 'aggregate', columns: ['부서', '실적'] } }, series: [{ column: '중국' }] },
            expected: { type: 'bar', source: { path: 'sales.csv', analysis: { type: 'aggregate', columns: ['부서', '실적'] } }, series: [{ column: 'value' }] }
        },
        {
            name: 'top-level labels with source.analysis does not recommend labels',
            bad: { type: 'bar', labels: ['A', 'B'], source: { path: 'sales.csv', analysis: { type: 'aggregate', columns: ['부서', '실적'] } }, series: [{ column: 'value' }] },
            expected: { type: 'bar', source: { path: 'sales.csv', analysis: { type: 'aggregate', columns: ['부서', '실적'] } }, series: [{ column: 'value' }] }
        },
        {
            name: 'series with values array only under source.analysis',
            bad: { type: 'bar', source: { path: 'sales.csv', analysis: { type: 'aggregate', columns: ['부서', '실적'] } }, series: [{ values: [1, 2] }] },
            expected: { type: 'bar', source: { path: 'sales.csv', analysis: { type: 'aggregate', columns: ['부서', '실적'] } }, series: [{ column: 'value' }] }
        },
        {
            name: 'unknown key in source with source.analysis',
            bad: { type: 'bar', source: { path: 'sales.csv', extra: 1, analysis: { type: 'aggregate', columns: ['부서', '실적'] } }, series: [{ column: 'value' }] },
            expected: { type: 'bar', source: { path: 'sales.csv', analysis: { type: 'aggregate', columns: ['부서', '실적'] } }, series: [{ column: 'value' }] }
        },
        {
            name: 'source.filter appended after existing analysis.filter', normalized: 'source.filter → source.analysis.filter',
            bad: { type: 'bar', source: { path: 'sales.csv', filter: [{ column: '부서', op: 'eq', value: 'A' }], analysis: { type: 'aggregate', columns: ['부서', '실적'], filter: [{ column: '연도', op: 'eq', value: '2025' }] } }, series: [{ column: 'value' }] },
            expected: { type: 'bar', source: { path: 'sales.csv', analysis: { type: 'aggregate', columns: ['부서', '실적'], filter: [{ column: '연도', op: 'eq', value: '2025' }, { column: '부서', op: 'eq', value: 'A' }] } }, series: [{ column: 'value' }] }
        },
        {
            name: 'second Markdown table preserves table: 2 and filter', normalized: 'source.filter → source.analysis.filter',
            bad: { type: 'bar', source: { path: 'notes.md', table: 2, filter: [{ column: '연도', op: 'eq', value: '2025' }], analysis: { type: 'aggregate', columns: ['부서', '실적'] } }, series: [{ column: 'value' }] },
            expected: { type: 'bar', source: { path: 'notes.md', table: 2, analysis: { type: 'aggregate', columns: ['부서', '실적'], filter: [{ column: '연도', op: 'eq', value: '2025' }] } }, series: [{ column: 'value' }] }
        }
    ];

    for (const locale of ['ko', 'en']) {
        const p = makeProvider(locale);
        for (const c of cases) {
            const rejected = await p.callTool('build_chart', c.bad);
            if (c.normalized) {
                assert.equal(rejected.isError, undefined, rejected.content[0].text);
                assert.ok(rejected.structuredContent.normalizedArgs.includes(c.normalized));
                assert.deepEqual(traceValues(rejected), traceValues(await p.callTool('build_chart', c.expected)));
                continue;
            }
            assert.equal(rejected.isError, true, `${locale} ${c.name}: expected rejection`);
            assert.equal(rejected.structuredContent.code, 'INVALID_ARGUMENT', `${locale} ${c.name}`);
            const msg = rejected.content[0].text;
            const { source, series } = parseSourceSeriesExample(msg);
            assert.deepEqual(source, c.expected.source, `${locale} ${c.name}: example source`);
            assert.deepEqual(series, c.expected.series, `${locale} ${c.name}: example series`);
            const roundTripped = await p.callTool('build_chart', { type: c.bad.type, source, series });
            assert.equal(roundTripped.isError, undefined, `${locale} ${c.name}: round-trip failed: ${roundTripped.content[0].text}`);
            assert.equal(roundTripped.structuredContent.valid, true, `${locale} ${c.name}`);
            const direct = await p.callTool('build_chart', c.expected);
            assert.equal(direct.isError, undefined, `${locale} ${c.name}: direct failed`);
            assert.deepEqual(traceValues(roundTripped), traceValues(direct), `${locale} ${c.name}: values match`);
        }

        // 501 wording check for analysis path
        const missingSeries = await p.callTool('build_chart', { type: 'bar', source: { path: 'sales.csv', analysis: aggregate }, series: [] });
        assert.match(missingSeries.content[0].text, locale === 'ko'
            ? /series\[\]\.column에 그릴 결과 필드를 주세요: value\(값\), share\(비율\)\./
            : /Give the result field to draw in series\[\]\.column: value\(amount\), share\(percentage\)\./);
        assert.doesNotMatch(missingSeries.content[0].text, /\blabels\b/);

        // Filter overflow (>8 combined): do not merge, append guidance
        const filters = Array.from({ length: 9 }, (_, i) => ({ column: '연도', op: 'ne', value: String(2000 + i) }));
        const overflow = await p.callTool('build_chart', {
            type: 'bar',
            source: { path: 'sales.csv', filter: filters.slice(6), analysis: { type: 'aggregate', columns: ['부서', '실적'], filter: filters.slice(0, 6) } },
            series: [{ column: 'value' }]
        });
        assert.equal(overflow.isError, true);
        const overflowParsed = parseSourceSeriesExample(overflow.content[0].text);
        assert.equal(overflowParsed.source.analysis.filter.length, 6, `${locale} overflow does not merge`);
        assert.match(overflow.content[0].text, locale === 'ko'
            ? /조건이 8개를 넘어 합칠 수 없으니 analysis\.filter를 8개 이하로 줄이세요\./
            : /Cannot merge more than 8 filter conditions; reduce analysis\.filter to at most 8\./);

        // Non-plain-object analysis produces placeholder example without throwing
        const nonObj = await p.callTool('build_chart', { type: 'bar', source: { path: '', analysis: null, labels: '부서' }, series: [{ column: 'value' }] });
        assert.equal(nonObj.isError, true);
        const nonObjParsed = parseSourceSeriesExample(nonObj.content[0].text);
        assert.deepEqual(nonObjParsed.source, {
            path: 'data.csv',
            analysis: { type: 'aggregate', columns: locale === 'ko' ? ['<범주 열>', '<값 열>'] : ['<group column>', '<value column>'] }
        });

        // Negative: incompatible chart type (line + summary) — following example still rejected by resolver with allowed types
        const badType = await p.callTool('build_chart', {
            type: 'line',
            source: { path: 'sales.csv', labels: '부서', analysis: { type: 'summary', columns: ['실적', '목표'] } },
            series: [{ column: 'value' }]
        });
        assert.equal(badType.isError, true);
        const badTypeEx = parseSourceSeriesExample(badType.content[0].text);
        const retried = await p.callTool('build_chart', { type: 'line', ...badTypeEx });
        assert.equal(retried.isError, true);
        assert.match(retried.content[0].text, /pie, donut, bar, barh, funnel, treemap, indicator/);

        // Negative: non-array source.filter (string / object) produces clean rejection without merging
        for (const badFilter of ['2025', { column: '연도', op: 'eq', value: '2025' }]) {
            const res = await p.callTool('build_chart', {
                type: 'bar',
                source: { path: 'sales.csv', filter: badFilter, analysis: { type: 'aggregate', columns: ['부서', '실적'] } },
                series: [{ column: 'value' }]
            });
            assert.equal(res.isError, true);
            const ex = parseSourceSeriesExample(res.content[0].text);
            assert.equal(ex.source.analysis.filter, undefined);
        }

        // Non-analysis unknown-key source path wording remains unchanged; empty series now uses WP-7 data-aware diagnostics
        const rawUnknownKey = await p.callTool('build_chart', { type: 'bar', source: { path: 'sales.csv', labels: '부서', extra: 1 }, series: [{ column: '실적' }] });
        assert.equal(rawUnknownKey.content[0].text, locale === 'ko'
            ? 'source는 path, table, join, labels, x, filter, sort, limit, analysis만 받는 객체입니다. 예: source:{path:"data.csv",labels:"month"},series:[{column:"value"}]'
            : 'source must be an object with only path, table, join, labels, x, filter, sort, limit, analysis. Example: source:{path:"data.csv",labels:"month"},series:[{column:"value"}]');
        const rawMissingSeries = await p.callTool('build_chart', { type: 'bar', source: { path: 'sales.csv', labels: '부서' }, series: [] });
        assert.equal(rawMissingSeries.content[0].text, locale === 'ko'
            ? '이번 build_chart 호출을 처리하지 않았습니다: series가 비어 있습니다. source로 CSV를 그릴 때 범주 열은 source.labels(또는 source.x)에, 그릴 숫자 열은 series[].column에 줍니다. 이 CSV의 숫자 열: 실적, 목표. 이번 호출을 고친 예(나머지 인자는 그대로): source:{"path":"sales.csv","labels":"부서"},series:[{"column":"실적"}]'
            : 'This build_chart call was not processed: series is empty. When charting a CSV with source, put the category column in source.labels (or source.x) and the numeric column to plot in series[].column. Numeric columns in this CSV: 실적, 목표. This call, corrected (other arguments unchanged): source:{"path":"sales.csv","labels":"부서"},series:[{"column":"실적"}]');
    }
});

test('WP-7: raw source shape diagnostics, examples, round-trips, resource metadata and error order', async () => {
    const { createAgentProvider } = loadProviderFactory();
    const files = {
        'd15.csv': 'item,score,other\nA,10,1\nB,30,2\nC,20,3',
        'dup-cat.csv': 'group,month,value\nA,2025-01,10\nA,2025-02,20\nB,2025-03,30',
        'all-num.csv': 'a,b,c\n1,10,100\n2,20,200\n3,30,300',
        'text-only.csv': 'item,group\nA,X\nB,Y',
        'quoted.csv': 'cat,"val""1",other\nA,10,1\nB,20,2',
        'nested/sub.csv': 'month,revenue,cost\n2025-01,100,60\n2025-02,120,70',
        'tables.md': [
            '| first_cat | first_val |',
            '|---|---|',
            '| X | 1 |',
            '',
            '| second_cat | second_val | second_extra |',
            '|---|---|---|',
            '| P | 15 | 5 |',
            '| Q | 25 | 8 |'
        ].join('\n'),
        'view.base': 'views: []'
    };
    const makeProvider = locale => createAgentProvider({
        manifest: { id: 'chart-hands', name: 'Chart Hands', version: 'test' },
        app: { vault: {
            getFiles: () => Object.keys(files).map(p => ({ path: p, extension: p.split('.').pop() })),
            getAbstractFileByPath: p => Object.hasOwn(files, p) ? { path: p, extension: p.split('.').pop() } : null,
            cachedRead: async f => files[f.path]
        } }
    }, locale, { now: () => new Date(2026, 10, 23) });

    for (const locale of ['ko', 'en']) {
        const p = makeProvider(locale);

        // 1. d15 shape: source:{path, sort, x} + omitted series (bar & line) -> keeps x alias, fills first numeric col, round-trips
        for (const type of ['bar', 'line']) {
            const bad = { type, source: { path: 'd15.csv', sort: { column: 'score', order: 'desc' }, x: 'item' } };
            const res = await p.callTool('build_chart', bad);
            assert.equal(res.isError, true);
            assert.equal(res.structuredContent.code, 'INVALID_ARGUMENT');
            assert.equal(res.structuredContent.retryable, true);
            const msg = res.content[0].text;
            assert.match(msg, locale === 'ko' ? /이 CSV의 숫자 열: score, other\./ : /Numeric columns in this CSV: score, other\./);
            assert.match(msg, locale === 'ko' ? /이번 호출을 고친 예\(나머지 인자는 그대로\):/ : /This call, corrected \(other arguments unchanged\):/);
            const { source, series } = parseSourceSeriesExample(msg);
            assert.deepEqual(source, { path: 'd15.csv', x: 'item', sort: { column: 'score', order: 'desc' } });
            assert.deepEqual(series, [{ column: 'score' }]);
            const ok = await p.callTool('build_chart', { type, source, series });
            assert.equal(ok.isError, undefined, ok.content[0].text);
            assert.equal(ok.structuredContent.valid, true);
        }

        // 2. Top-level labels:["<col>"], labels:"<col>" or the categories of the rows only repeat source, and the chart is built
        const plain = await p.callTool('build_chart', { type: 'bar', source: { path: 'd15.csv', labels: 'item' }, series: [{ column: 'other', name: 'Other' }] });
        const items = plain.structuredContent.source.rows;
        const { labels: categories } = JSON.parse(plain.structuredContent.staticBlock.split('\n')[1]);
        assert.equal(categories.length, items);
        for (const [labels, source] of [[['item'], {}], ['item', {}], [['item'], { labels: 'item' }], [[...categories].reverse(), { labels: 'item' }]]) {
            const res = await p.callTool('build_chart', { type: 'bar', labels, source: { path: 'd15.csv', ...source }, series: [{ column: 'other', name: 'Other' }] });
            assert.equal(res.isError, undefined, res.content[0].text);
            assert.equal(res.structuredContent.staticBlock, plain.structuredContent.staticBlock);
            assert.match(res.content[0].text, locale === 'ko' ? /labels(?: "item"는 열 이름이라 source\.labels로 읽었습니다|는 source\.labels 열의 항목과 같아 뺐습니다)/ : /read labels "item" as source\.labels|dropped labels, because they are the entries/);
        }
        for (const labels of [categories.slice(1), ['other'], ['missing']]) {
            const res = await p.callTool('build_chart', { type: 'bar', labels, source: { path: 'd15.csv', labels: 'item' }, series: [{ column: 'other' }] });
            assert.equal(res.isError, true, JSON.stringify(labels));
        }

        // 3. Category column fallback: multi-value labels -> unique category col (skips dup), missing single label -> unique cat col, no cat role -> first col
        const multiLabels = await p.callTool('build_chart', {
            type: 'bar', labels: ['A', 'B', 'C'], source: { path: 'dup-cat.csv' }, series: [{ column: 'value' }]
        });
        assert.deepEqual(parseSourceSeriesExample(multiLabels.content[0].text).source, { path: 'dup-cat.csv', labels: 'month' });

        const unknownSingle = await p.callTool('build_chart', {
            type: 'bar', labels: ['missing_col'], source: { path: 'dup-cat.csv' }, series: [{ column: 'value' }]
        });
        assert.deepEqual(parseSourceSeriesExample(unknownSingle.content[0].text).source, { path: 'dup-cat.csv', labels: 'month' });

        const noCatRole = await p.callTool('build_chart', {
            type: 'bar', source: { path: 'all-num.csv' }
        });
        assert.deepEqual(parseSourceSeriesExample(noCatRole.content[0].text).source, { path: 'all-num.csv', labels: 'a' });

        // 4. Series with values only -> problem wording + default series; multiple problems -> exact order and '; ' separator
        const valuesOnly = await p.callTool('build_chart', {
            type: 'bar', source: { path: 'd15.csv', labels: 'item' }, series: [{ values: [1, 2, 3] }]
        });
        assert.equal(valuesOnly.isError, true);
        assert.match(valuesOnly.content[0].text, locale === 'ko'
            ? /series\[0\]에 values가 있습니다\(source를 쓰면 값 배열 대신 column\)/
            : /series\[0\] has values \(with source, use column instead of value arrays\)/);
        assert.deepEqual(parseSourceSeriesExample(valuesOnly.content[0].text).series, [{ column: 'score' }]);

        const multiProblems = await p.callTool('build_chart', {
            type: 'scatter', labels: ['A'], source: { path: 'all-num.csv' }, series: [{ values: [1], x: [1] }]
        });
        assert.equal(multiProblems.isError, true);
        assert.match(multiProblems.content[0].text, locale === 'ko'
            ? /최상위 labels는 source와 함께 쓸 수 없습니다\(범주 열 이름은 source\.labels에 씁니다\); series\[0\]에 values·x가 있습니다\(source를 쓰면 값 배열 대신 column\)/
            : /top-level labels cannot be combined with source \(put the category column name in source\.labels\); series\[0\] has values\/x \(with source, use column instead of value arrays\)/);

        // 5. scatter (x + second numeric col) and bubble (default sizeColumn, and kept series supplemented with sizeColumn)
        const scatter = await p.callTool('build_chart', { type: 'scatter', source: { path: 'all-num.csv' } });
        assert.deepEqual(parseSourceSeriesExample(scatter.content[0].text), {
            source: { path: 'all-num.csv', x: 'a' }, series: [{ column: 'b' }]
        });
        const bubbleDefault = await p.callTool('build_chart', { type: 'bubble', source: { path: 'all-num.csv' } });
        assert.deepEqual(parseSourceSeriesExample(bubbleDefault.content[0].text), {
            source: { path: 'all-num.csv', x: 'a' }, series: [{ column: 'b', sizeColumn: 'c' }]
        });
        const bubbleKept = await p.callTool('build_chart', {
            type: 'bubble', labels: ['A'], source: { path: 'all-num.csv', x: 'a' }, series: [{ column: 'b', name: 'B' }]
        });
        assert.deepEqual(parseSourceSeriesExample(bubbleKept.content[0].text), {
            source: { path: 'all-num.csv', x: 'a' }, series: [{ column: 'b', name: 'B', sizeColumn: 'c' }]
        });

        // 6. No numeric columns -> placeholder and full column list
        const noNumeric = await p.callTool('build_chart', { type: 'bar', source: { path: 'text-only.csv' } });
        assert.equal(noNumeric.isError, true);
        assert.match(noNumeric.content[0].text, locale === 'ko'
            ? /이 CSV에서 숫자 열을 찾지 못했습니다\. 열: item, group\./
            : /No numeric column found in this CSV\. Columns: item, group\./);
        assert.deepEqual(parseSourceSeriesExample(noNumeric.content[0].text).series, [
            { column: locale === 'ko' ? '<그릴 숫자 열 이름>' : '<numeric column to plot>' }
        ]);

        // 7. Markdown table:2 -> table wording, preserves table:2, round-trips reading table 2
        const mdTable = await p.callTool('build_chart', { type: 'bar', source: { path: 'tables.md', table: 2 } });
        assert.equal(mdTable.isError, true);
        const mdMsg = mdTable.content[0].text;
        assert.match(mdMsg, locale === 'ko'
            ? /source로 표를 그릴 때.*이 표의 숫자 열: second_val, second_extra\./
            : /When charting a table with source.*Numeric columns in this table: second_val, second_extra\./);
        const mdEx = parseSourceSeriesExample(mdMsg);
        assert.deepEqual(mdEx, {
            source: { path: 'tables.md', table: 2, labels: 'second_cat' },
            series: [{ column: 'second_val' }]
        });
        const mdOk = await p.callTool('build_chart', { type: 'bar', ...mdEx });
        assert.equal(mdOk.isError, undefined, mdOk.content[0].text);
        assert.equal(mdOk.structuredContent.source.table.index, 2);

        // 8. Basename resolved to subfolder -> example path and error _meta resource path are resolved path; unknown column too
        const resolvedShape = await p.callTool('build_chart', { type: 'bar', source: { path: 'sub.csv' } });
        assert.equal(resolvedShape.isError, true);
        assert.equal(parseSourceSeriesExample(resolvedShape.content[0].text).source.path, 'nested/sub.csv');
        assert.deepEqual(resolvedShape._meta['dev.agentinterop/resource'], { path: 'nested/sub.csv' });
        const resolvedUnknownCol = await p.callTool('build_chart', {
            type: 'bar', source: { path: 'sub.csv', labels: 'month' }, series: [{ column: 'missing' }]
        });
        assert.equal(resolvedUnknownCol.isError, true);
        assert.deepEqual(resolvedUnknownCol._meta['dev.agentinterop/resource'], { path: 'nested/sub.csv' });

        // 9. Quoted column name escaping + English Hangul purity
        const quoted = await p.callTool('build_chart', { type: 'bar', source: { path: 'quoted.csv', labels: 'cat' } });
        assert.equal(quoted.isError, true);
        assert.deepEqual(parseSourceSeriesExample(quoted.content[0].text).series, [{ column: 'val"1' }]);
        if (locale === 'en') {
            assert.doesNotMatch(quoted.content[0].text, /[가-힣]/);
            assert.doesNotMatch(noNumeric.content[0].text, /[가-힣]/);
            assert.doesNotMatch(mdMsg, /[가-힣]/);
        }

        // 10. Missing file + omitted series -> NOT_FOUND; .base + omitted series -> UNSUPPORTED_FORMAT
        const notFound = await p.callTool('build_chart', { type: 'bar', source: { path: 'absent.csv' } });
        assert.equal(notFound.isError, true);
        assert.equal(notFound.structuredContent.code, 'NOT_FOUND');
        const baseFile = await p.callTool('build_chart', { type: 'bar', source: { path: 'view.base' } });
        assert.equal(baseFile.isError, true);
        assert.equal(baseFile.structuredContent.code, 'UNSUPPORTED_FORMAT');
    }
});

test('WP-7 direct-call shapes blocked by host schema (empty, non-array, non-object series)', async () => {
    const { createAgentProvider } = loadProviderFactory();
    const csv = 'item,score\nA,10\nB,20';
    for (const locale of ['ko', 'en']) {
        const p = createAgentProvider({
            manifest: { id: 'chart-hands', name: 'Chart Hands', version: 'test' },
            app: { vault: {
                getFiles: () => [{ path: 'd15.csv', extension: 'csv' }],
                getAbstractFileByPath: path => path === 'd15.csv' ? { path, extension: 'csv' } : null,
                cachedRead: async () => csv
            } }
        }, locale, { now: () => new Date(2026, 10, 23) });
        for (const [badSeries, koPat, enPat] of [
            [[], /series가 비어 있습니다/, /series is empty/],
            [{}, /series가 없습니다/, /series is missing/],
            ['v', /series가 없습니다/, /series is missing/],
            [[null], /series\[0\]가 객체가 아닙니다/, /series\[0\] is not an object/],
            [[[]], /series\[0\]가 객체가 아닙니다/, /series\[0\] is not an object/]
        ]) {
            const res = await p.callTool('build_chart', { type: 'bar', source: { path: 'd15.csv', labels: 'item' }, series: badSeries });
            assert.equal(res.isError, true);
            assert.equal(res.structuredContent.code, 'INVALID_ARGUMENT');
            assert.equal(res.structuredContent.retryable, true);
            assert.match(res.content[0].text, locale === 'ko' ? koPat : enPat);
        }
    }
});

test('a pivot or a summary says to leave out a limit or a sort, and where only a filter goes', () => {
    const pivot = { type: 'pivot', columns: ['연도', '부서', '실적'] };
    const refused = (source, locale) => {
        try { resolveChartSource(data, { type: 'line', source: { path: 'data.csv', analysis: pivot, ...source }, series: [{ column: 'value' }] }, locale); } catch (error) { return error.message; }
        return '';
    };
    const limit = refused({ limit: 200 }, 'ko');
    assert.match(limit, /source\.limit: pivot 분석에는 없는 설정이니 빼세요\. 예: source:\{"path":"data\.csv","analysis":\{"type":"pivot"/);
    assert.doesNotMatch(limit, /analysis\.filter/);
    assert.match(refused({ limit: 5, sort: { column: '실적' } }, 'en'), /source\.sort, source\.limit: a pivot analysis has no such setting; leave it out\. Example: /);
    const filter = [{ column: '부서', op: 'eq', value: 'A' }];
    assert.match(refused({ filter }, 'ko'), /(^|\s)source\.filter: 조건은 source\.analysis\.filter에 주세요\. 예: /);
    assert.match(refused({ filter, limit: 5 }, 'ko'), /source\.limit: pivot 분석에는 없는 설정이니 빼세요\. source\.filter: 조건은 source\.analysis\.filter에 주세요\. 예: /);
});
