import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import vm from 'node:vm';
import { buildChartDefinition, restyleChart } from '../src/chart-builder.js';
import { parseDataset, resolveChartSource } from '../src/eda.js';
import { parseStaticChart } from '../src/static-chart.js';

const require = createRequire(import.meta.url);
const { loadHarness } = require('./helpers/locale-harness');
const buildPlugin = require('./helpers/build-plugin');

function loadRealPlotly() {
    class FakeElement {
        constructor() {
            this.style = { setProperty() {}, removeProperty() {}, getPropertyValue: () => '' };
            this.classList = { add() {}, remove() {}, contains: () => false, toggle() {} };
            this.childNodes = [];
            this.children = [];
            this.sheet = { insertRule() {}, cssRules: [] };
        }
        setAttribute() {}
        setAttributeNS() {}
        removeAttribute() {}
        removeAttributeNS() {}
        getAttribute() { return null; }
        appendChild(child) { this.childNodes.push(child); return child; }
        removeChild(child) { return child; }
        insertBefore(child) { return child; }
        addEventListener() {}
        removeEventListener() {}
        getContext() {
            return {
                measureText: text => ({ width: String(text).length * 7 }),
                fillText() {}, strokeText() {}, save() {}, restore() {}, translate() {}, rotate() {}, scale() {},
                beginPath() {}, closePath() {}, moveTo() {}, lineTo() {}, arc() {}, fill() {}, stroke() {}, clearRect() {},
                getImageData: () => ({ data: new Uint8ClampedArray(4) }), createLinearGradient: () => ({ addColorStop() {} })
            };
        }
        getBoundingClientRect() { return { top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0 }; }
        querySelector() { return null; }
        querySelectorAll() { return []; }
        getElementsByTagName() { return []; }
    }
    const element = () => new FakeElement();
    const head = element();
    const body = element();
    const documentElement = element();
    const document = {
        createElement: element,
        createElementNS: element,
        createTextNode: () => ({ nodeType: 3 }),
        createDocumentFragment: element,
        head,
        body,
        documentElement,
        querySelector: selector => selector === 'head' ? head : selector === 'body' ? body : null,
        querySelectorAll: () => [],
        getElementById: () => null,
        getElementsByTagName: tag => tag === 'head' ? [head] : tag === 'body' ? [body] : [],
        addEventListener() {},
        removeEventListener() {}
    };
    const url = { createObjectURL: () => '', revokeObjectURL() {} };
    const sandbox = {
        console, setTimeout, clearTimeout, setInterval, clearInterval, performance, atob, btoa,
        TextEncoder, TextDecoder, URL: url, Blob,
        Uint8Array, Int8Array, Uint16Array, Int16Array, Int32Array, Uint32Array, Float32Array, Float64Array, ArrayBuffer, DataView,
        navigator: { userAgent: 'node', platform: 'Win32' },
        location: { href: 'http://localhost/', protocol: 'http:', host: 'localhost', pathname: '/' },
        devicePixelRatio: 1,
        document,
        Element: FakeElement,
        HTMLElement: FakeElement,
        SVGElement: FakeElement,
        HTMLCanvasElement: FakeElement,
        Image: FakeElement,
        DOMParser: class { parseFromString() { return document; } },
        MutationObserver: class { observe() {} disconnect() {} },
        matchMedia: () => ({ matches: false, addListener() {}, removeListener() {} }),
        getComputedStyle: () => ({ getPropertyValue: () => '' }),
        addEventListener() {},
        removeEventListener() {},
        requestAnimationFrame: fn => setTimeout(fn, 0),
        cancelAnimationFrame: clearTimeout
    };
    sandbox.window = sandbox;
    sandbox.self = sandbox;
    sandbox.globalThis = sandbox;
    const context = vm.createContext(sandbox);
    const source = fs.readFileSync(require.resolve('plotly.js-dist-min'), 'utf8');
    vm.runInContext(source, context);
    return context.window.Plotly;
}

const months = count => Array.from({ length: count }, (_, i) => `2025-${String(i + 1).padStart(2, '0')}`);

test('Part 2: bar labels strip the unit when the axis title states the exact unit or has no title', () => {
    const labels = months(10);
    const values = [172.4, 158.2, 165.0, 149.8, 181.3, 176.5, 162.1, 155.9, 169.4, 174.0];

    // Exact match in brackets keeps bare numbers.
    const titled = buildChartDefinition({
        type: 'bar', labels, series: [{ values }], unit: '억 달러', y_title: '수출액(억 달러)'
    }, { locale: 'ko' });
    assert.equal(titled.data[0].texttemplate, '%{text}');
    assert.equal(titled.data[0].text[0], '172.4');
    assert.equal(titled.layout.yaxis.title.text, '수출액(억 달러)');

    // Ignores spaces and decodes &#36; (matches static chart encoding).
    const staticBuilt = parseStaticChart(JSON.stringify({
        type: 'bar', labels, series: [{ values }], unit: 'US$ billion', y_title: 'Exports (US$ billion)'
    }), { locale: 'en' });
    assert.equal(staticBuilt.data[0].texttemplate, '%{text}');
    assert.equal(staticBuilt.data[0].text[0], '172.4');

    const compactSpace = buildChartDefinition({
        type: 'bar', labels, series: [{ values }], unit: '억 달러', y_title: '수출액(억달러)'
    }, { locale: 'ko' });
    assert.equal(compactSpace.data[0].text[0], '172.4');

    // Untitled axis writes the unit on that axis even if chart title or series name mentions it.
    const untitledKo = buildChartDefinition({
        type: 'bar', title: '월별 수출(억 달러)', labels, series: [{ name: '반도체(억 달러)', values }], unit: '억 달러'
    }, { locale: 'ko' });
    assert.equal(untitledKo.data[0].text[0], '172.4');
    assert.equal(untitledKo.layout.yaxis.title.text, '단위: 억 달러');

    const untitledEn = buildChartDefinition({
        type: 'bar', title: 'Monthly Exports (US$ billion)', labels, series: [{ values }], unit: 'US$ billion'
    }, { locale: 'en' });
    assert.equal(untitledEn.data[0].text[0], '172.4');
    assert.equal(untitledEn.layout.yaxis.title.text, 'US$ billion');

    // Mismatched unit or untitled brackets drops all labels.
    for (const badTitle of ['수출액', '수출액(달러)', '수출액(백만 달러)']) {
        const dropped = buildChartDefinition({
            type: 'bar', labels, series: [{ values }], unit: '억 달러', y_title: badTitle
        }, { locale: 'ko' });
        assert.equal(dropped.data[0].texttemplate, undefined, badTitle);
        assert.equal(dropped.data[0].text, undefined, badTitle);
    }

    // %p is not %.
    const diffValues = [72.0, -3.9, 15.2, -1.4, 8.8, 12.1, -6.3, 4.5, 9.0, -2.1];
    const wrongPct = buildChartDefinition({
        type: 'bar', labels: months(14), series: [{ values: [...diffValues, 1.1, 2.2, 3.3, 4.4], quantity: 'difference' }],
        unit: '%', y_title: '변화(%)'
    }, { locale: 'ko' });
    assert.equal(wrongPct.data[0].texttemplate, undefined);

    const rightPct = buildChartDefinition({
        type: 'bar', labels: months(14), series: [{ values: [...diffValues, 1.1, 2.2, 3.3, 4.4], quantity: 'difference' }],
        unit: '%', y_title: '변화(%p)'
    }, { locale: 'ko' });
    assert.equal(rightPct.data[0].text[0], '+72.0');
    assert.equal(rightPct.data[0].text[1], '−3.9');

    // Prefix currency unit ($ / US$) keeps signs and strips prefix.
    const usdSigned = buildChartDefinition({
        type: 'bar', labels: months(14), series: [{ values: [...diffValues, 1.1, 2.2, 3.3, 4.4], quantity: 'difference' }],
        unit: 'US$', y_title: 'Delta (US$)'
    }, { locale: 'en' });
    assert.equal(usdSigned.data[0].text[0], '+72.0');
    assert.equal(usdSigned.data[0].text[1], '−3.9');

    // labelHighlighted preserves '' for unchosen bars and strips chosen ones.
    const highlighted = buildChartDefinition({
        type: 'bar',
        labels: months(6),
        series: [
            { name: 'A', values: [172.4, 158.2, 165.0, 149.8, 181.3, 176.5] },
            { name: 'B', values: [120.1, 130.2, 140.3, 150.4, 160.5, 170.6] }
        ],
        highlight: { labels: ['2025-01', '2025-06'] },
        unit: '억 달러',
        y_title: '수출액(억 달러)'
    }, { locale: 'ko' });
    assert.deepEqual(highlighted.data[0].text, ['172.4', '', '', '', '', '176.5']);
    assert.deepEqual(highlighted.data[1].text, ['120.1', '', '', '', '', '170.6']);

    // Combo bar using texttemplate strips the unit from texttemplate.
    const combo = buildChartDefinition({
        type: 'combo', labels, series: [{ kind: 'bar', values }], unit: '억 달러', y_title: '수출액(억 달러)'
    }, { locale: 'ko' });
    assert.equal(combo.data[0].texttemplate, '%{y:,.12~g}');

    // Secondary axis checks yaxis2.
    const secondary = buildChartDefinition({
        type: 'bar', labels, series: [{ values, secondary: true }], unit: '억 달러', y2_title: '보조(억 달러)'
    }, { locale: 'ko' });
    assert.equal(secondary.data[0].text[0], '172.4');

    // Too dense even without unit removes all labels.
    const crowded = buildChartDefinition({
        type: 'bar', labels: months(24), series: [{ values: Array(24).fill(1724.5) }], unit: '억 달러', y_title: '수출액(억 달러)'
    }, { locale: 'ko' });
    assert.equal(crowded.data[0].texttemplate, undefined);
});

test('Part 3: automatic axis titles handle series names, unit suffixes, common brackets, scatter and analyses', () => {
    // Single series with and without series name.
    const dram = parseDataset('월,DRAM_DDR5_16Gb_달러,달러,매출(억원),Price USD,보조_%,순수\n2026-01,4.5,10,100,50,12,5\n2026-02,4.8,12,110,55,14,6');
    const named = resolveChartSource(dram, {
        type: 'line', source: { path: 'd.csv', labels: '월' },
        series: [{ column: 'DRAM_DDR5_16Gb_달러', name: 'DDR5 16Gb 고정거래가' }]
    }, 'ko');
    assert.equal(named.y_title, 'DDR5 16Gb 고정거래가(달러)');

    const unnamed = resolveChartSource(dram, {
        type: 'line', source: { path: 'd.csv', labels: '월' },
        series: [{ column: 'DRAM_DDR5_16Gb_달러' }]
    }, 'ko');
    assert.equal(unnamed.y_title, 'DRAM_DDR5_16Gb(달러)');

    // English keeps space before bracket.
    const enNamed = resolveChartSource(dram, {
        type: 'line', source: { path: 'd.csv', labels: '월' },
        series: [{ column: 'Price USD', name: 'DDR5 price' }], unit: 'USD'
    }, 'en');
    assert.equal(enNamed.y_title, 'DDR5 price (USD)');

    // Space-separated unit stripped when unit comes from args/cells.
    const enStripped = resolveChartSource(dram, {
        type: 'line', source: { path: 'd.csv', labels: '월' },
        series: [{ column: 'Price USD' }], unit: 'USD'
    }, 'en');
    assert.equal(enStripped.y_title, 'Price (USD)');

    // Column that is nothing but a unit stays as it is.
    const bareUnit = resolveChartSource(dram, {
        type: 'line', source: { path: 'd.csv', labels: '월' },
        series: [{ column: '달러' }], unit: '달러'
    }, 'ko');
    assert.equal(bareUnit.y_title, '달러');

    // Already ending with that unit in brackets adds nothing.
    const alreadyBracketed = resolveChartSource(dram, {
        type: 'line', source: { path: 'd.csv', labels: '월' },
        series: [{ column: '매출(억원)' }]
    }, 'ko');
    assert.equal(alreadyBracketed.y_title, '매출(억원)');

    // args.unit applies only to primary axis, not secondary axis.
    const dualAxis = resolveChartSource(dram, {
        type: 'line', source: { path: 'd.csv', labels: '월' }, unit: '억 달러',
        series: [{ column: '순수' }, { column: '보조_%', secondary: true }]
    }, 'ko');
    assert.equal(dualAxis.y_title, '순수(억 달러)');
    assert.equal(dualAxis.y2_title, '보조(%)');

    // Common bracket across multiple series (non-period vs period vs cell unit override).
    const power = parseDataset('연도,필요(GW),확보(GW),부족(GW),계획(2025),실적(2025),출력A(GW),출력B(GW)\n2026,10,8,2,100,90,5kg,6kg');
    const commonBracket = resolveChartSource(power, {
        type: 'bar', source: { path: 'p.csv', labels: '연도' },
        series: [{ column: '필요(GW)' }, { column: '확보(GW)' }, { column: '부족(GW)' }]
    }, 'ko');
    assert.equal(commonBracket.y_title, '값(GW)');

    const commonBracketEn = resolveChartSource(power, {
        type: 'bar', source: { path: 'p.csv', labels: '연도' },
        series: [{ column: '필요(GW)' }, { column: '확보(GW)' }]
    }, 'en');
    assert.equal(commonBracketEn.y_title, 'Value (GW)');

    const periodBracket = resolveChartSource(power, {
        type: 'bar', source: { path: 'p.csv', labels: '연도' },
        series: [{ column: '계획(2025)' }, { column: '실적(2025)' }]
    }, 'ko');
    assert.equal(periodBracket.y_title, '값');

    const cellOverridesBracket = resolveChartSource(power, {
        type: 'bar', source: { path: 'p.csv', labels: '연도' },
        series: [{ column: '출력A(GW)' }, { column: '출력B(GW)' }]
    }, 'ko');
    assert.equal(cellOverridesBracket.y_title, '값(kg)');

    // Scatter and bubble: single series vs multiple series.
    const scatterData = parseDataset('품목,단가_달러,물량_톤,이익_달러,크기\nA,10,20,5,3\nB,15,25,8,4');
    const scatterOne = resolveChartSource(scatterData, {
        type: 'scatter', source: { path: 's.csv', x: '단가_달러' },
        series: [{ column: '물량_톤', name: '출하량' }]
    }, 'ko');
    assert.equal(scatterOne.x_title, '단가(달러)');
    assert.equal(scatterOne.y_title, '출하량(톤)');

    const scatterMany = resolveChartSource(scatterData, {
        type: 'scatter', source: { path: 's.csv', x: '단가_달러' },
        series: [{ column: '물량_톤', name: '출하량' }, { column: '이익_달러', name: '이익' }]
    }, 'ko');
    assert.equal(scatterMany.x_title, '단가(달러)');
    assert.equal(scatterMany.y_title, '물량(톤)');

    // Analyses: aggregate, pivot, grouped summary, compare.
    const sales = parseDataset('연도,지역,매출_달러\n2025,서울,100\n2025,부산,80\n2026,서울,120\n2026,부산,90');
    const agg = resolveChartSource(sales, {
        type: 'bar', source: { path: 's.csv', analysis: { type: 'aggregate', columns: ['지역', '매출_달러'], function: 'sum' } },
        series: [{ column: 'value' }]
    }, 'ko');
    assert.equal(agg.y_title, '매출(달러)');

    const aggShare = resolveChartSource(sales, {
        type: 'bar', source: { path: 's.csv', analysis: { type: 'aggregate', columns: ['지역', '매출_달러'], function: 'sum' } },
        series: [{ column: 'share' }]
    }, 'ko');
    assert.equal(aggShare.y_title, '비중(%)');

    const cmpDiff = resolveChartSource(sales, {
        type: 'bar', source: { path: 's.csv', analysis: { type: 'compare', columns: ['지역', '매출_달러'], period: { column: '연도', base: '2025', target: '2026' } } },
        series: [{ column: 'difference' }]
    }, 'ko');
    assert.equal(cmpDiff.y_title, '증감');

    const cmpTarget = resolveChartSource(sales, {
        type: 'bar', source: { path: 's.csv', analysis: { type: 'compare', columns: ['지역', '매출_달러'], period: { column: '연도', base: '2025', target: '2026' } } },
        series: [{ column: 'base' }, { column: 'target' }]
    }, 'ko');
    assert.equal(cmpTarget.y_title, '매출(달러)');

    const piv = resolveChartSource(sales, {
        type: 'bar', source: { path: 's.csv', analysis: { type: 'pivot', columns: ['연도', '지역', '매출_달러'], function: 'sum' } },
        series: [{ column: 'value' }]
    }, 'ko');
    assert.equal(piv.y_title, '매출(달러)');

    const grpSummary = resolveChartSource(sales, {
        type: 'bar', source: { path: 's.csv', analysis: { type: 'summary', columns: ['매출_달러'], by: '지역', function: 'mean' } },
        series: [{ column: 'value' }]
    }, 'ko');
    assert.equal(grpSummary.y_title, '매출(달러)');
});

test('Part 4: horizontal bars with negative outside labels pad xaxis via autorangeoptions and pass Plotly validation', async () => {
    const Plotly = loadRealPlotly();
    const mixed = buildChartDefinition({
        type: 'barh',
        labels: ['항목 가나다라', '항목 마바사아', '항목 자차카타', '항목 파하'],
        series: [{ values: [-0.536, -0.12, 0.25, 0.703] }]
    }, { locale: 'ko' });
    const mixedInclude = mixed.layout.xaxis.autorangeoptions?.include;
    assert.ok(Array.isArray(mixedInclude) && mixedInclude.length === 1);
    assert.ok(mixedInclude[0] < -0.6 && mixedInclude[0] > -0.9, `unexpected include: ${mixedInclude[0]}`);
    assert.equal(Plotly.validate(mixed.data, mixed.layout), undefined);

    // check_chart with the real Plotly validator reports no problems.
    const provider = loadHarness(buildPlugin(), 'ko').exports.createAgentProvider({
        manifest: { id: 'chart-hands', name: 'Chart Hands', version: 'test' },
        ensureLibraries: async () => Plotly,
        app: { vault: {} }
    }, 'ko');
    const checked = await provider.callTool('check_chart', { source: JSON.stringify({ data: mixed.data, layout: mixed.layout }) });
    assert.equal(checked.structuredContent.valid, true);
    assert.equal(checked.structuredContent.problems, 0);

    // All-negative barh also pads the left edge.
    const allNeg = buildChartDefinition({
        type: 'barh',
        labels: ['항목 A', '항목 B', '항목 C'],
        series: [{ values: [-0.536, -0.32, -0.15] }]
    }, { locale: 'ko' });
    const negInclude = allNeg.layout.xaxis.autorangeoptions?.include;
    assert.ok(Array.isArray(negInclude) && negInclude[0] < -0.536);
    assert.equal(Plotly.validate(allNeg.data, allNeg.layout), undefined);

    // All-positive barh, stacked barh, vertical bar, and barh with dropped labels need no autorangeoptions.
    const allPos = buildChartDefinition({ type: 'barh', labels: ['A', 'B'], series: [{ values: [1, 2] }] });
    assert.equal(allPos.layout.xaxis.autorangeoptions, undefined);

    const stacked = buildChartDefinition({
        type: 'barh', stacked: true, labels: ['A', 'B'],
        series: [{ name: 'S1', values: [-5, 3] }, { name: 'S2', values: [-2, 4] }]
    });
    assert.equal(stacked.layout.xaxis.autorangeoptions, undefined);

    const vertical = buildChartDefinition({ type: 'bar', labels: ['A', 'B'], series: [{ values: [-0.536, 0.703] }] });
    assert.equal(vertical.layout.xaxis.autorangeoptions, undefined);

    const manyRows = Array.from({ length: 45 }, (_, i) => `R${i}`);
    const noLabels = buildChartDefinition({
        type: 'barh', labels: manyRows, series: [{ values: manyRows.map((_, i) => i - 20) }]
    });
    assert.equal(noLabels.data[0].texttemplate, undefined);
    assert.equal(noLabels.layout.xaxis.autorangeoptions, undefined);

    // Restyling via from_chart applies and updates autorangeoptions for horizontal bars with negative labels.
    const existing = {
        data: [{ type: 'bar', orientation: 'h', x: [-0.536, 0.703], y: ['항목 가나다라', '항목 마바사아'], text: ['−0.536', '0.703'], texttemplate: '%{text}', textposition: 'outside' }],
        layout: { yaxis: { type: 'category' } }
    };
    const report = restyleChart(existing, { style: 'report' }, 'ko');
    assert.ok(report.layout.xaxis.autorangeoptions?.include[0] < -0.6);
    assert.equal(Plotly.validate(report.data, report.layout), undefined);

    const slides = restyleChart(report, { style: 'slides' }, 'ko');
    assert.equal(slides.layout.xaxis.autorangeoptions.include.length, 1);
    assert.ok(slides.layout.xaxis.autorangeoptions.include[0] < report.layout.xaxis.autorangeoptions.include[0]);
    assert.equal(Plotly.validate(slides.data, slides.layout), undefined);
});

test('the names of the outermost points fit inside the plot', () => {
    const scatter = (names, x = [36, 50, 71]) => buildChartDefinition({ type: 'scatter', sourcePointLabels: true, series: [{ values: [44, 60, 46], x, text: names }] }, { locale: 'ko' });
    const { include } = scatter(['제논', '형석', '실리콘 웨이퍼(300mm)']).layout.xaxis.autorangeoptions;
    assert.equal(include.length, 1);
    assert.ok(include[0] > 73 && include[0] < 80, String(include));
    const both = scatter(['고순도 석영 모래와 부품', 'B', '실리콘 웨이퍼(300mm)']);
    assert.equal(both.layout.xaxis.autorangeoptions.include.length, 2);
    assert.equal(loadRealPlotly().validate(both.data, both.layout), undefined);
    for (const definition of [scatter(['A', 'B', 'C']), scatter(['실리콘 웨이퍼(300mm)', 'B', 'C'], [5, 5, 5]),
        buildChartDefinition({ type: 'scatter', series: [{ values: [1, 2], x: [1, 2] }] })]) assert.equal(definition.layout.xaxis?.autorangeoptions, undefined);
});

test('padding counts only what is drawn and keeps close coordinates apart', () => {
    const names = ['항목 가나다라', '항목 마바사아'];
    const bar = (x, extra = {}) => ({ type: 'bar', orientation: 'h', x, y: names, text: x.map(String), texttemplate: '%{text}', textposition: 'outside', ...extra });
    const report = data => restyleChart({ data, layout: { yaxis: { type: 'category' } } }, { style: 'report' }, 'ko').layout.xaxis.autorangeoptions?.include;
    assert.deepEqual(report([bar([-5, 3]), bar([1000000, 1100000], { visible: 'legendonly' })]), report([bar([-5, 3])]));
    // The target line is part of the range the padding is worked out for.
    const withTarget = restyleChart({ data: [bar([-5, 3])], layout: { yaxis: { type: 'category' } } }, { style: 'report', target: { value: 40 } }, 'ko');
    assert.ok(withTarget.layout.xaxis.autorangeoptions.include[0] < report([bar([-5, 3])])[0]);

    const far = buildChartDefinition({ type: 'scatter', sourcePointLabels: true, series: [{ values: [1, 2], x: [953540, 953541], text: ['긴 지점 이름 하나입니다', '긴 지점 이름 둘입니다'] }] }, { locale: 'ko' });
    const [low, high] = far.layout.xaxis.autorangeoptions.include;
    assert.ok(low < 953540 && low > 953539 && high > 953541 && high < 953542, `${low} ${high}`);
});

test('a unit leaves the bar values only when the axis title shows it and every trace on the axis has it', () => {
    const labels = Array.from({ length: 15 }, (_, i) => `항목 ${i + 1}`);
    const bars = title => buildChartDefinition({ type: 'bar', labels, unit: 'kg', y_title: title, series: [{ name: '중량', values: labels.map((_, i) => 1234 + i) }] }, { locale: 'ko' });
    assert.ok(bars('중량(kg)').data[0].texttemplate);
    assert.equal(bars('<a href="https://example.org/Mass_(kg)">중량</a>').data[0].texttemplate, undefined);

    const months = labels.slice(0, 7);
    const mixed = buildChartDefinition({
        type: 'combo', style: 'print', labels: months, unit: '%', highlight: { labels: [months[2]] },
        series: [
            { name: '증감 가', type: 'bar', quantity: 'difference', values: months.map((_, i) => 12.3 + i) },
            { name: '증감 나', type: 'bar', quantity: 'difference', values: months.map((_, i) => 13.3 + i) },
            { name: '비율', type: 'line', values: months.map((_, i) => 45 + i) }
        ]
    }, { locale: 'ko' });
    assert.notEqual(mixed.layout.yaxis?.title?.text, '단위: %p');
});
