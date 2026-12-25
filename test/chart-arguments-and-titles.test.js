import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { normalizeChartAnalysis } from '../src/eda.js';
import { periodWords } from '../src/period-words.js';

const require = createRequire(import.meta.url);
const { chartBlock } = require('./helpers/chart-block');
const { assertPlain } = require('./helpers/plain-result');
const { loadHarness } = require('./helpers/locale-harness');
const unitMeant = require('./helpers/unit-meant');
const code = require('./helpers/build-plugin')();
const provider = (files, locale = 'ko') => unitMeant(loadHarness(code, locale).exports.createAgentProvider({
    manifest: { id: 'chart-hands', name: 'Chart Hands', version: 'test' },
    app: { vault: {
        getAbstractFileByPath: path => Object.hasOwn(files, path) ? { path, extension: 'csv' } : null,
        cachedRead: async file => files[file.path]
    } }
}, locale, { now: () => new Date(2026, 11, 23) }));
const plain = value => JSON.parse(JSON.stringify(value));
const ok = result => {
    assert.equal(result.isError, undefined, result.content[0].text);
    assertPlain(result.structuredContent);
    return plain(result.structuredContent);
};
const definition = result => JSON.parse(chartBlock(result).split('\n').slice(1, -1).filter(line => !line.startsWith('#')).join('\n'));
const path = 'data.csv';

test('the recorded pivot normalizes before choosing a chart type and stores clean rebuild arguments', async () => {
    const p = provider({ [path]: '주차,품목,재고일수\n2026-W28,게르마늄,55.1\n2026-W27,게르마늄,34.2' });
    const analysis = { type: 'pivot', columns: ['주차', '품목', '재고일수'], function: 'mean' };
    const series = [{ column: 'value', name: '재고일수(일)' }];
    const clean = await p.callTool('build_chart', { source: { path, analysis }, series, unit: '일' });
    const requested = { source: { path, labels: '주차', analysis: { ...analysis, sort: 'original' } }, series: [{ ...series[0], column: '재고일수' }], unit: '일' };
    const before = structuredClone(requested);
    const built = await p.callTool('build_chart', requested);
    const { normalizedArgs, ...result } = ok(built);
    const { normalizedArgs: cleanArgs, ...cleanResult } = ok(clean);
    assert.deepEqual(result, cleanResult);
    assert.deepEqual(requested, before);
    assert.deepEqual(normalizedArgs, ['source.labels → (dropped)', 'source.analysis.sort → (dropped)', 'series[0].column → value', ...cleanArgs]);
    assert.match(built.content[0].text, /인자를 이렇게 읽었습니다: .*기간은 시간순.*series\[0\]\.column/);
    assert.equal(result.titleDraft, '게르마늄 · 2026년 28주 55.1일로 가장 큼');
});

test('filters merge after inference, duplicates do not exhaust the limit, and guarded arguments stay intact', async () => {
    const p = provider({ [path]: 'group,value\nA,1\nB,2\nC,3' }, 'en');
    const filter = { column: 'group', op: 'ne', value: 'A' };
    const second = { ...filter, value: 'B' };
    const source = { path, x: 'group', filter: [filter, second], analysis: { columns: ['group', 'value'], sort: 'original', filter: [filter, filter, filter] } };
    const result = await p.callTool('build_chart', { type: 'bar', source, series: [{ column: 'value' }] });
    assert.deepEqual(ok(result).source.analysis.filter, [filter, second]);
    assert.deepEqual(definition(result).data[0].y, [3]);
    assert.match(result.content[0].text, /Read the arguments as: .*source\.filter.*source\.x/);
    assert.doesNotMatch(result.content[0].text, /\p{Script=Hangul}/u);
    for (const analysis of [
        { type: 'compare', columns: ['group', 'value'], period: {} },
        { type: 'summary', columns: ['group', 'value'] },
        { type: 'aggregate', columns: ['group', 'value'], function: 'count' },
        { type: 'aggregate', columns: ['group', 'share'], function: 'sum' },
        { type: 'pivot', columns: ['group', 'value'], sort: 'desc' },
        { type: 'aggregate', columns: ['group', 2] }
    ]) {
        const args = { source: { path, analysis }, series: [{ column: analysis.columns.at(-1) }] };
        assert.equal(normalizeChartAnalysis(args).args, args);
    }
    const summary = { source: { path, analysis: { type: 'summary', columns: ['amount'] } }, series: [{ column: 'amount' }] };
    assert.equal(normalizeChartAnalysis(summary).args.series[0].column, 'value');
});

test('analysis refusal examples use permitted analysis keys and work when retried', async () => {
    const p = provider({ [path]: 'month,item,amount\n2026-01,A,1\n2026-02,B,2' }, 'en');
    const analysis = { type: 'pivot', columns: ['month', 'item', 'amount'], function: 'mean', sort: 'desc' };
    for (const source of [{ path, analysis, labels: 'item' }, { path, analysis, limit: 1 }, { path, analysis, sort: { column: 'month' } }]) {
        const rejected = await p.callTool('build_chart', { type: 'heatmap', source, series: [{ column: 'unknown' }] });
        assert.equal(rejected.isError, true);
        const [, sourceText, seriesText] = /source:(\{.*\}),series:(\[.*\])/.exec(rejected.content[0].text);
        const example = JSON.parse(sourceText);
        assert.equal(example.analysis.sort, undefined);
        ok(await p.callTool('build_chart', { type: 'heatmap', source: example, series: JSON.parse(seriesText) }));
    }
});

test('scatter and bubble keep row names paired with points and reject a category sort that would cut rows', async () => {
    const p = provider({ [path]: '품목,업계재고일수(10월 연합회 집계),최대국비중_%,size\n갈륨,10,70,3\n게르마늄,20,60,4\n갈륨,30,50,5' });
    for (const type of ['scatter', 'bubble']) {
        const source = { path, labels: '품목', x: '업계재고일수(10월 연합회 집계)', sort: { column: '품목', order: 'asc' } };
        const series = [{ column: '최대국비중_%', text: [' 게르마늄 ', '갈륨', '갈륨'], ...(type === 'bubble' ? { sizeColumn: 'size' } : {}) }];
        for (const limit of [undefined, 3]) {
            const built = await p.callTool('build_chart', { type, source: { ...source, ...(limit === undefined ? {} : { limit }) }, series });
            assert.deepEqual(ok(built).normalizedArgs, ['source.sort → (dropped)', 'series[0].text → source.labels']);
            assert.equal(ok(built).source.sort, undefined);
            const [trace] = definition(built).data;
            assert.deepEqual(trace.text, ['갈륨', '게르마늄', '갈륨']);
            assert.deepEqual(trace.x, [10, 20, 30]);
            assert.deepEqual(trace.y, [70, 60, 50]);
        }
        const cut = await p.callTool('build_chart', { type, source: { ...source, limit: 2 }, series });
        assert.equal(cut.isError, true);
        const [, sourceText, seriesText] = /source:(\{.*\}),series:(\[.*\])/.exec(cut.content[0].text);
        ok(await p.callTool('build_chart', { type, source: JSON.parse(sourceText), series: JSON.parse(seriesText) }));
        // Fewer names than rows are not the rows' own names, even when each of them is one.
        const few = await p.callTool('build_chart', { type, source, series: [{ ...series[0], text: ['갈륨', '갈륨'] }] });
        assert.equal(few.isError, true);
        assert.match(few.content[0].text, /text/);
        for (const names of [[' 갈륨 ', '게르마늄', '갈륨'], ['custom', 'same', 'same']]) {
            const built = await p.callTool('build_chart', { type, source: { ...source, sort: { column: source.x, order: 'asc' } }, series: [{ ...series[0], text: names }] });
            assert.equal(ok(built).normalizedArgs, undefined);
            assert.deepEqual(definition(built).data[0].text, names.map(name => name.trim()));
        }
    }
});

test('period words support year-bearing labels and comparison ranges in both locales', () => {
    for (const [raw, ko, en] of [
        ['2026-10', '2026년 10월', 'Oct 2026'], ['2026-Q3', '2026년 3분기', 'Q3 2026'], ['2026-W45', '2026년 45주', 'W45 2026'],
        ['2026-10-05', '2026년 10월 5일', 'Oct 5, 2026'], ['2026년 상반기', '2026년 상반기', 'H1 2026'], ['2026', '2026년', '2026'],
        ['2026-01~2026-10', '2026년 1~10월', 'Jan–Oct 2026'], ['2025-11～2026-10', '2025년 11월~2026년 10월', 'Nov 2025–Oct 2026'],
        ['2026-Q1〜2026-Q3', '2026년 1~3분기', 'Q1–Q3 2026'], ['2026-W27–W45', '2026년 27~45주', 'W27–W45 2026'],
        ['2024—2026', '2024~2026년', '2024–2026'], ['2026-10-05..06', '2026년 10월 5일~2026년 10월 6일', 'Oct 5, 2026–Oct 6, 2026'],
        ['2025-Q4~2026-01', '2025년 4분기~2026년 1월', 'Q4 2025–Jan 2026']
    ]) {
        assert.equal(periodWords(raw, 'ko'), ko);
        assert.equal(periodWords(raw, 'en'), en);
    }
    for (const raw of ['10월', 'May', 'Q3', 'expert', '2026-02-30', 'A2026']) assert.equal(periodWords(raw, 'en'), null);
});

test('trend and target titles use words, shared precision, and the caller’s target name in both locales', async () => {
    for (const locale of ['ko', 'en']) {
        const ko = locale === 'ko';
        const p = provider({ [path]: 'month,value\n2026-01,5.20\n2026-09,7.53\n2026-10,7.90' }, locale);
        const call = target => p.callTool('build_chart', { type: 'line', source: { path, labels: 'month' }, series: [{ column: 'value' }], unit: ko ? '달러' : '$', title_from: 'facts', ...(target ? { target } : {}) });
        const trend = await call();
        assert.equal(ok(trend).titleDraft, ko ? '2026년 1~10월 5.20달러→7.90달러(+2.70달러)' : 'Jan–Oct 2026 $5.20→$7.90 ($+2.70)');
        assert.equal(definition(trend).layout.title.text, ok(trend).titleDraft);
        assert.match(ok(trend).factLines[0], /2026-09→2026-10.*\+0\.37/);
        for (const [label, name] of ko ? [[undefined, '목표 8.00달러'], ['8달러 기준', '8달러 기준'], ['손익 기준', '손익 기준(8.00달러)'], ['18달러 기준', '18달러 기준(8.00달러)'], ['8월 목표', '8월 목표(8.00달러)']]
            : [[undefined, 'target $8.00'], ['$8 threshold', '$8 threshold'], ['Break-even', 'Break-even($8.00)']]) {
            const built = await call({ value: 8, ...(label === undefined ? {} : { label }) });
            const { titleDraft, factLines, facts } = ok(built);
            assert.equal(titleDraft, ko ? `2026년 10월 7.90달러, ${name} 대비 −0.10달러` : `Oct 2026 $7.90, $−0.10 vs ${name}`);
            assert.equal(definition(built).layout.title.text, titleDraft);
            assert.equal(facts.series[0].target.label, label);
            assert.ok(factLines[0].startsWith(ko ? `2026-10 7.90달러, ${name} 대비 −0.10달러 · ` : `2026-10 $7.90, $−0.10 vs ${name} · `), factLines[0]);
        }
        const ddr = ok(await call({ value: 5, label: 'DDR5 reference' }));
        assert.match(ddr.titleDraft, /DDR5 reference\(/);
        const percent = ok(await p.callTool('build_chart', { type: 'bar', labels: ['A', 'B'], series: [{ values: [75, 85] }], unit: '%', target: { value: 80, label: ko ? '80% 기준' : '80% threshold' } }));
        assert.equal(percent.titleDraft, ko ? '80% 기준 미달 1/2항목' : '1/2 items below 80% threshold');
    }
});

test('period comparisons title the drawn field, and group comparisons describe both sides', async () => {
    for (const locale of ['ko', 'en']) {
        const ko = locale === 'ko';
        const [a, b] = ko ? ['미국', '기타'] : ['US', 'Other'];
        const p = provider({ [path]: `country,month,amount\n${a},2025-01,100\n${a},2026-01,172\n${b},2025-10,1097\n${b},2026-10,1314` }, locale);
        const analysis = { type: 'compare', columns: ['country', 'amount'], period: { column: 'month', base: '2025-01~2025-10', target: '2026-01~2026-10' } };
        const call = (column, opts = {}, name) => p.callTool('build_chart', { type: 'bar', source: { path, analysis }, series: [{ column, ...(name ? { name } : {}) }], ...opts });
        const rate = ok(await call('rate'));
        assert.equal(rate.titleDraft, ko ? '2026년 1~10월 증감률(2025년 1~10월 대비): 미국 +72.0%로 가장 큼, 전체 +24.1%'
            : 'Jan–Oct 2026 Change rate vs Jan–Oct 2025: US highest at +72.0%, overall +24.1%');
        assert.equal(rate.facts.series[0].field, 'rate');
        for (const key of ['periodLabels', 'callerName']) assert.doesNotMatch(JSON.stringify(rate.facts), new RegExp(key));
        assert.equal(rate.facts.compare.overall.display.target, '1,486');
        const target = ok(await call('target', { unit: ko ? '억 달러' : '$ million' }));
        assert.equal(target.titleDraft, ko ? '2026년 1~10월 1,486억 달러, 2025년 1~10월 대비 +289억 달러(+24.1%)'
            : 'Jan–Oct 2026 $1,486 million, $+289 million vs Jan–Oct 2025 (+24.1%)');
        assert.match(target.factLines[0], ko ? /2026-01~2026-10 1,486억 달러.*\+289억 달러/ : /2026-01~2026-10 \$1,486 million.*\$\+289 million/);
        const share = ok(await call('target_share'));
        assert.match(share.titleDraft, ko ? /^2026년 1~10월 비중: 기타 / : /^Jan–Oct 2026 share: Other /);
        const named = ko ? '2026년 1~10월 구성비' : 'Jan–Oct 2026 contribution';
        assert.ok(ok(await call('target_share', {}, named)).titleDraft.startsWith(`${named}: `));
        assert.doesNotMatch(ok(await call('share_change')).titleDraft, /전체|overall/);
        const groups = provider({ [path]: 'name,group,amount\nA,company,10\nA,expert,5\nB,company,4' }, locale);
        const group = ok(await groups.callTool('build_chart', { type: 'bar', source: { path, analysis: { ...analysis, columns: ['name', 'amount'], period: { column: 'group', base: 'company', target: 'expert' } } }, series: [{ column: 'difference' }] }));
        assert.match(group.titleDraft, ko ? /양쪽 공통 1항목/ : /1 items common to both sides/);
        assert.match(group.factLines[1], ko ? /한쪽에만 있어/ : /present on one side/);
    }
});

test('change titles use the largest decline and fall back to totals for all-zero or missing rates', async () => {
    const analyze = { type: 'compare', columns: ['place', 'amount'], period: { column: 'year', base: '2025', target: '2026' } };
    for (const [a, b, column, name, expected] of [
        [4, 9, 'difference', 'Change vs 2025', '2026 Change vs 2025: A fell most at −6, overall −7'],
        [10, 10, 'rate', undefined, '2026 20, 0 vs 2025 (0%)']
    ]) {
        const p = provider({ [path]: `place,amount,year\nA,10,2025\nB,10,2025\nA,${a},2026\nB,${b},2026` }, 'en');
        const result = ok(await p.callTool('build_chart', { type: 'bar', source: { path, analysis: analyze }, series: [{ column, ...(name ? { name } : {}) }] }));
        assert.equal(result.titleDraft, expected);
    }
    const p = provider({ [path]: 'place,amount,year\nA,0,2025\nB,0,2025\nA,2,2026\nB,3,2026' }, 'en');
    const result = ok(await p.callTool('build_chart', { type: 'bar', source: { path, analysis: analyze }, series: [{ column: 'rate' }] }));
    assert.equal(result.titleDraft, '2026 5, +5 vs 2025 · 2 items shown, 0 items valid');
});

test('titles report only missing values or truncated scopes and retain mixed labels', async () => {
    for (const locale of ['ko', 'en']) {
        const ko = locale === 'ko';
        const [a, b, c] = ko ? ['서울', '부산', '대전'] : ['Seoul', 'Busan', 'Daejeon'];
        const p = provider({ [path]: `name,value\n${a},120\n${b},80\n${c},\n2026-10,70` }, locale);
        const title = async filter => ok(await p.callTool('build_chart', { type: 'bar', source: { path, labels: 'name', ...filter }, series: [{ column: 'value' }], unit: ko ? '억원' : 'USD' })).titleDraft;
        const max = ko ? '서울 120억원으로 가장 큼' : 'Seoul highest at 120 USD';
        assert.equal(await title({ filter: [{ column: 'value', op: 'gte', value: '80' }] }), max);
        assert.equal(await title({ filter: [{ column: 'name', op: 'ne', value: '2026-10' }] }), `${max} · ${ko ? '표시 3항목 중 유효 2항목' : '3 items shown, 2 items valid'}`);
        assert.equal(await title({ limit: 3 }), `${ko ? '표시한 항목 중' : 'of those shown,'} ${max} · ${ko ? '전체 4항목 중 3항목 표시, 유효 2항목' : '3 of 4 items shown, 2 valid'}`);
        const mixed = ok(await p.callTool('build_chart', { type: 'bar', labels: ['2026-10', 'A'], series: [{ values: [2, 1] }] }));
        assert.equal(mixed.titleDraft, ko ? '2026-10 2로 가장 큼' : '2026-10 highest at 2');
        const heat = ok(await provider({ [path]: 'week,item,days\n2026-W28,Germanium,55.1\n2026-W29,Germanium,23.4' }, 'en').callTool('build_chart', { type: 'heatmap', unit: 'days', source: { path, analysis: { type: 'pivot', columns: ['week', 'item', 'days'], function: 'mean' } }, series: [{ column: 'value' }] }));
        assert.equal(heat.titleDraft, 'Germanium · W28 2026 highest at 55.1 days');
    }
});

test('joined money-unit warnings use the original table, including renamed columns', async () => {
    const left = '연월,DRAM_DDR5_16Gb_달러,메모리\n2026-01,7,2\n2026-02,8,3';
    const right = '연월,반도체수출_억달러,메모리\n2026-01,200,75\n2026-02,250,88';
    for (const collision of [false, true]) {
        const p = provider({ [path]: collision ? left : left.replace(',메모리', ',기타'), '파일.csv': right });
        const source = { path, labels: '연월', join: { path: '파일.csv', on: '연월', columns: ['메모리'] } };
        const series = [{ column: 'DRAM_DDR5_16Gb_달러' }, { column: collision ? '메모리 (파일.csv)' : '메모리', secondary: true }];
        const call = async (primary, secondary) => {
            const result = await p.callTool('build_chart', { type: 'combo', source, series, y_title: primary, y2_title: secondary });
            ok(result);
            return result.content[0].text;
        };
        assert.doesNotMatch(await call('가격(달러)', '메모리 수출액(억 달러)'), /단위 확인 필요/);
        assert.match(await call('가격(달러)', '메모리 수출액(달러)'), /단위 확인 필요: y2_title.*반도체수출_억달러/);
        assert.match(await call('가격(억 달러)', '메모리 수출액(억 달러)'), /단위 확인 필요: y_title.*DRAM_DDR5_16Gb_달러/);
    }
});

test('wide period comparisons combine the money units of their original tables', async () => {
    for (const sameUnit of [false, true]) {
        const p = provider({
            [path]: `연월,기준_${sameUnit ? '억달러' : '달러'},왼쪽\n2025-01,7,5\n2026-01,8,6`,
            '파일.csv': '연월,반도체수출_억달러,메모리\n2025-01,200,75\n2026-01,250,88'
        });
        const result = await p.callTool('build_chart', {
            type: 'bar', y_title: '수출액(달러)', series: [{ column: 'target' }],
            source: { path, join: { path: '파일.csv', on: '연월', columns: ['메모리'] },
                analysis: { type: 'compare', columns: ['연월', '왼쪽', '메모리'], period: { column: '연월', base: '2025-01', target: '2026-01' } } }
        });
        ok(result);
        assert.equal(/단위 확인 필요.*기준_억달러/.test(result.content[0].text), sameUnit);
    }
});

test('an axis title states one unit, the one the values have', async () => {
    const title = async (csv, args) => {
        const columns = csv.split('\n')[0].split(',').slice(1);
        const result = await provider({ [path]: csv }).callTool('build_chart', { type: 'bar', title: '제목', style: 'report', source: { path, labels: '월' }, series: columns.map(column => ({ column })), ...args });
        ok(result);
        return definition(result).layout.yaxis.title.text;
    };
    assert.equal(await title('월,수출액(USD)\n1월,$120\n2월,$130'), '수출액(USD)');
    assert.equal(await title('월,매출\n1월,5억원\n2월,6억원', { series: [{ column: '매출', name: '매출(만원)' }] }), '매출(억원)');
    assert.equal(await title('월,매출\n1월,5억원\n2월,6억원', { series: [{ column: '매출', name: '매출(잠정)' }] }), '매출(잠정)(억원)');
    assert.equal(await title('월,계획(잠정),실적(잠정)\n1월,5,6\n2월,6,7', { unit: '억원' }), '값(억원)');
    assert.equal(await title('월,계획(GW),실적(GW)\n1월,5,6\n2월,6,7'), '값(GW)');
});
