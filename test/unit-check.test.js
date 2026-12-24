'use strict';
const assert = require('node:assert/strict');
const test = require('node:test');
const buildPlugin = require('./helpers/build-plugin');
const unitMeant = require('./helpers/unit-meant');
const { loadHarness } = require('./helpers/locale-harness');

// English in both languages: the text the amounts are written in is not Korean.
const DIVIDE = " To write billions in the note's tables and text and in your answer, divide every value by 10.";
const WHOLE = `Unit: 1 in 반도체수출_억달러 is US$100 million, not US$1 billion. Example: 33.2 → US$3.32 billion, not US$33.2 billion.${DIVIDE}`;
const OTHER = `Unit: 1 in 반도체수출_억달러 is US$100 million, not US$1 billion. HBM(메모리 중) names no unit; if it is the same, 33.2 → US$3.32 billion, not US$33.2 billion.${DIVIDE}`;
const HANGUL = /[가-힣ᄀ-ᇿ㄰-㆏ꥠ-꥿ힰ-퟿]/u;

function createProvider(files, locale = 'ko') {
    const h = loadHarness(buildPlugin(), locale);
    const plugin = {
        manifest: { id: 'chart-hands', name: 'Chart Hands', version: 'test' },
        app: {
            vault: {
                getFiles: () => Object.keys(files).map(p => ({ path: p, extension: p.split('.').pop() })),
                getAbstractFileByPath: p => Object.hasOwn(files, p) ? { path: p, extension: p.split('.').pop() } : null,
                cachedRead: async file => files[file.path]
            }
        }
    };
    return unitMeant(h.exports.createAgentProvider(plugin, locale, { now: () => new Date(2026, 3, 1) }));
}

test('readMoneyUnit reads every currency, scale, coefficient and order, and rejects leftovers', async () => {
    const { readMoneyUnit } = await import('../src/unit-check.js');

    // Every KRW currency.
    for (const [text, hangul] of [['원', true], ['KRW', false], ['krw', false], ['won', false], ['WON', false], ['₩', false]]) {
        assert.deepEqual(readMoneyUnit(text), { factor: 1, currency: 'KRW', hangul }, text);
    }

    // Every USD currency.
    for (const [text, hangul] of [
        ['달러', true], ['미달러', true], ['미국달러', true], ['불', true],
        ['USD', false], ['usd', false], ['US$', false], ['us$', false], ['$', false],
        ['US dollar', false], ['US dollars', false], ['dollar', false], ['dollars', false]
    ]) {
        assert.deepEqual(readMoneyUnit(text), { factor: 1, currency: 'USD', hangul }, text);
    }

    // Every Korean scale.
    const koScales = [
        ['조', 1e12], ['천억', 1e11], ['백억', 1e10], ['십억', 1e9], ['억', 1e8],
        ['천만', 1e7], ['백만', 1e6], ['십만', 1e5], ['만', 1e4], ['천', 1e3]
    ];
    for (const [scale, factor] of koScales) {
        assert.deepEqual(readMoneyUnit(`${scale}원`), { factor, currency: 'KRW', hangul: true }, `${scale}원`);
        assert.deepEqual(readMoneyUnit(`${scale} 달러`), { factor, currency: 'USD', hangul: true }, `${scale} 달러`);
        assert.deepEqual(readMoneyUnit(`${scale}USD`), { factor, currency: 'USD', hangul: true }, `${scale}USD`);
    }

    // Every English scale in both orders and mixed case.
    const enScales = [
        ['trillion', 1e12], ['tn', 1e12], ['billion', 1e9], ['bn', 1e9],
        ['million', 1e6], ['mn', 1e6], ['mil', 1e6], ['thousand', 1e3], ['k', 1e3]
    ];
    for (const [scale, factor] of enScales) {
        assert.deepEqual(readMoneyUnit(`US$ ${scale}`), { factor, currency: 'USD', hangul: false }, `US$ ${scale}`);
        assert.deepEqual(readMoneyUnit(`${scale} US$`), { factor, currency: 'USD', hangul: false }, `${scale} US$`);
        assert.deepEqual(readMoneyUnit(`KRW ${scale.toUpperCase()}`), { factor, currency: 'KRW', hangul: false }, `KRW ${scale}`);
        assert.deepEqual(readMoneyUnit(`${scale} won`), { factor, currency: 'KRW', hangul: false }, `${scale} won`);
    }

    // Same currency on both sides counts as one; different currencies return null.
    assert.deepEqual(readMoneyUnit('US$ billion USD'), { factor: 1e9, currency: 'USD', hangul: false });
    assert.deepEqual(readMoneyUnit('₩ 백만원'), { factor: 1e6, currency: 'KRW', hangul: true });
    assert.equal(readMoneyUnit('US$ billion KRW'), null);
    assert.equal(readMoneyUnit('$ 억원'), null);

    // Coefficients before scale or currency.
    assert.deepEqual(readMoneyUnit('100 million US$'), { factor: 1e8, currency: 'USD', hangul: false });
    assert.deepEqual(readMoneyUnit('US$100 million'), { factor: 1e8, currency: 'USD', hangul: false });
    assert.deepEqual(readMoneyUnit('US$ 100 million'), { factor: 1e8, currency: 'USD', hangul: false });
    assert.deepEqual(readMoneyUnit('100만 달러'), { factor: 1e6, currency: 'USD', hangul: true });
    assert.deepEqual(readMoneyUnit('1,000원'), { factor: 1e3, currency: 'KRW', hangul: true });

    // Texts that must be null.
    for (const bad of ['억', 'billion people', '%', 'HBM(메모리 중)', 'US$ per unit', 'kt', '', '   ', '100', '100 million', '0원']) {
        assert.equal(readMoneyUnit(bad), null, `expected null for ${JSON.stringify(bad)}`);
    }
});

test('columnMoneyUnit and titleMoneyUnit follow extraction order', async () => {
    const { columnMoneyUnit, titleMoneyUnit } = await import('../src/unit-check.js');

    assert.deepEqual(columnMoneyUnit('반도체수출_억달러'), { factor: 1e8, currency: 'USD', hangul: true, text: '억달러' });
    assert.deepEqual(columnMoneyUnit('수출액(억 달러)'), { factor: 1e8, currency: 'USD', hangul: true, text: '억 달러' });
    assert.deepEqual(columnMoneyUnit('Exports [US$ billion]'), { factor: 1e9, currency: 'USD', hangul: false, text: 'US$ billion' });
    assert.equal(columnMoneyUnit('HBM(메모리 중)'), null);
    assert.equal(columnMoneyUnit('억달러'), null);

    assert.deepEqual(titleMoneyUnit('Exports (US$ billion)'), { factor: 1e9, currency: 'USD', hangul: false, text: 'US$ billion' });
    assert.deepEqual(titleMoneyUnit('Exports (HBM) [US$ million]'), { factor: 1e6, currency: 'USD', hangul: false, text: 'US$ million' });
    assert.deepEqual(titleMoneyUnit('Exports (US$ billion) (est.)'), { factor: 1e9, currency: 'USD', hangul: false, text: 'US$ billion' });
    assert.deepEqual(titleMoneyUnit('Exports, US$ billion'), { factor: 1e9, currency: 'USD', hangul: false, text: 'US$ billion' });
    assert.deepEqual(titleMoneyUnit('US$ billion'), { factor: 1e9, currency: 'USD', hangul: false, text: 'US$ billion' });
    assert.deepEqual(titleMoneyUnit('단위: 억 달러'), { factor: 1e8, currency: 'USD', hangul: true, text: '억 달러' });
    assert.deepEqual(titleMoneyUnit('Unit: KRW trillion'), { factor: 1e12, currency: 'KRW', hangul: false, text: 'KRW trillion' });
    assert.deepEqual(titleMoneyUnit('수출액 (단위: 억 달러)'), { factor: 1e8, currency: 'USD', hangul: true, text: '억 달러' });
    assert.equal(titleMoneyUnit('Exports (billion people)'), null);
});

test('build_chart emits exact mismatch and conversion lines in Korean and English, right after the build line', async () => {
    const csv = '연월,반도체수출_억달러,HBM(메모리 중)\n2026-01,25.0,20.0\n2026-02,33.2,33.2';

    // Line 1: mismatch in ko and en.
    for (const [locale, expected] of [
        ['ko', '단위 확인 필요: y_title의 "US$ billion"이 이 CSV 열 이름의 단위(반도체수출_억달러: 억 달러)와 다릅니다. 1억 달러 = US$0.1 billion이라 억 달러 값 33.2는 US$3.32 billion입니다. 값은 바꾸지 않았습니다.'],
        ['en', 'Check the unit: "US$ billion" in y_title differs from the unit in this CSV\'s column names (반도체수출_억달러: US$100 million). US$100 million = US$0.1 billion, so 33.2 is US$3.32 billion. The values were not changed.']
    ]) {
        const provider = createProvider({ 'semi.csv': csv }, locale);
        const res = await provider.callTool('build_chart', {
            type: 'line',
            title: 'Semiconductor Exports',
            y_title: 'Exports (US$ billion)',
            source: { path: 'semi.csv', labels: '연월' },
            series: [{ column: '반도체수출_억달러', name: 'Semiconductors' }]
        });
        assert.equal(res.isError, undefined);
        const lines = res.content[0].text.split('\n');
        assert.match(lines[0], /^Built/);
        assert.equal(lines[1], expected);
        assert.equal(JSON.stringify(res.structuredContent).includes('단위 확인 필요'), false);
        assert.equal(JSON.stringify(res.structuredContent).includes('Check the unit'), false);
        if (locale === 'en') {
            assert.doesNotMatch(lines[1].replaceAll('반도체수출_억달러', ''), HANGUL);
        }
    }

    // Line 2: own column unit, no Hangul in chart's own texts.
    for (const [locale, expected] of [
        ['ko', WHOLE],
        ['en', WHOLE]
    ]) {
        const provider = createProvider({ 'semi.csv': csv }, locale);
        const res = await provider.callTool('build_chart', {
            type: 'line',
            title: 'Semiconductor Exports',
            y_title: 'Exports',
            source: { path: 'semi.csv', labels: '연월' },
            series: [{ column: '반도체수출_억달러', name: 'Semiconductors' }]
        });
        assert.equal(res.isError, undefined);
        const lines = res.content[0].text.split('\n');
        assert.equal(lines[1], expected);
        if (locale === 'en') {
            assert.doesNotMatch(lines[1].replaceAll('반도체수출_억달러', ''), HANGUL);
        }
    }

    // The nearest English scale above the unit is the one that is mistaken for it; a unit with an English word of its own needs no warning.
    for (const [unit, expected] of [
        ['만달러', 'is US$10 thousand, not US$1 million. Example: 33.2 → US$332 thousand, not US$33.2 million. To write millions in the note\'s tables and text and in your answer, divide every value by 100.'],
        ['백만달러', 'is US$1 million. Example: 33.2 → US$33.2 million.'],
        ['조원', 'is KRW 1 trillion. Example: 33.2 → KRW 33.2 trillion.']
    ]) {
        const res = await createProvider({ 'semi.csv': `연월,수출_${unit}\n2026-01,20\n2026-02,33.2` }).callTool('build_chart', {
            type: 'line', title: 'Exports', source: { path: 'semi.csv', labels: '연월' }, series: [{ column: `수출_${unit}`, name: 'Exports' }]
        });
        assert.equal(res.content[0].text.split('\n')[1], `Unit: 1 in 수출_${unit} ${expected}`);
    }

    // Line 2: unit borrowed from another column (HBM(메모리 중)).
    for (const [locale, expected] of [
        ['ko', OTHER],
        ['en', OTHER]
    ]) {
        const provider = createProvider({ 'semi.csv': csv }, locale);
        const res = await provider.callTool('build_chart', {
            type: 'line',
            title: 'HBM Exports',
            y_title: 'Exports',
            source: { path: 'semi.csv', labels: '연월' },
            series: [{ column: 'HBM(메모리 중)', name: 'HBM' }]
        });
        assert.equal(res.isError, undefined);
        const lines = res.content[0].text.split('\n');
        assert.equal(lines[1], expected);
    }

    // Line 1 with borrowed unit from another column keeps line 1 format naming that column.
    const provider = createProvider({ 'semi.csv': csv }, 'ko');
    const borrowedMismatch = await provider.callTool('build_chart', {
        type: 'line',
        title: 'HBM Exports',
        y_title: 'Exports (US$ billion)',
        source: { path: 'semi.csv', labels: '연월' },
        series: [{ column: 'HBM(메모리 중)', name: 'HBM' }]
    });
    assert.equal(
        borrowedMismatch.content[0].text.split('\n')[1],
        '단위 확인 필요: y_title의 "US$ billion"이 이 CSV 열 이름의 단위(반도체수출_억달러: 억 달러)와 다릅니다. 1억 달러 = US$0.1 billion이라 억 달러 값 33.2는 US$3.32 billion입니다. 값은 바꾸지 않았습니다.'
    );
});

test('KRW conversion, coefficient axis formatting, Hangul axis formatting and significant digits', async () => {
    const csv = '연월,매출_백만원\n2026-01,100\n2026-02,33.2';
    const ko = createProvider({ 'rev.csv': csv }, 'ko');
    const koRes = await ko.callTool('build_chart', {
        type: 'bar',
        y_title: 'Revenue (KRW billion)',
        source: { path: 'rev.csv', labels: '연월' },
        series: [{ column: '매출_백만원', name: 'Revenue' }]
    });
    assert.equal(
        koRes.content[0].text.split('\n')[1],
        '단위 확인 필요: y_title의 "KRW billion"이 이 CSV 열 이름의 단위(매출_백만원: 백만원)와 다릅니다. 1백만원 = KRW 0.001 billion이라 백만원 값 33.2는 KRW 0.0332 billion입니다. 값은 바꾸지 않았습니다.'
    );

    const en = createProvider({ 'rev.csv': csv }, 'en');
    const enRes = await en.callTool('build_chart', {
        type: 'bar',
        y_title: 'Revenue (KRW billion)',
        source: { path: 'rev.csv', labels: '연월' },
        series: [{ column: '매출_백만원', name: 'Revenue' }]
    });
    assert.equal(
        enRes.content[0].text.split('\n')[1],
        'Check the unit: "KRW billion" in y_title differs from the unit in this CSV\'s column names (매출_백만원: KRW million). KRW 1 million = KRW 0.001 billion, so 33.2 is KRW 0.0332 billion. The values were not changed.'
    );

    // Axis unit with coefficient (US$ 100 million) writes with plain scale (US$3,320 million).
    const coeffCsv = '연월,수출_십억달러\n2026-01,1\n2026-02,3.32';
    const coeffProvider = createProvider({ 'c.csv': coeffCsv }, 'en');
    const coeffRes = await coeffProvider.callTool('build_chart', {
        type: 'line',
        y_title: 'Exports (US$ 100 million)',
        source: { path: 'c.csv', labels: '연월' },
        series: [{ column: '수출_십억달러', name: 'Exports' }]
    });
    assert.match(coeffRes.content[0].text.split('\n')[1], /US\$1,000 million, so 3\.32 is US\$3,320 million\./);

    // Hangul axis formatting: 조원 (no space before 원) and 억 달러 (space before 달러).
    const krwTril = createProvider({ 't.csv': '연월,매출_억원\n2026-01,1000\n2026-02,33200' }, 'ko');
    const trilRes = await krwTril.callTool('build_chart', {
        type: 'bar',
        y_title: '매출 (조원)',
        source: { path: 't.csv', labels: '연월' },
        series: [{ column: '매출_억원' }]
    });
    assert.match(trilRes.content[0].text.split('\n')[1], /1억원 = 0\.0001조원이라 억원 값 33,200은 3\.32조원입니다\./);

    const usdEok = createProvider({ 'u.csv': '연월,수출_백만달러\n2026-01,10\n2026-02,3320' }, 'ko');
    const eokRes = await usdEok.callTool('build_chart', {
        type: 'bar',
        y_title: '수출 (억 달러)',
        source: { path: 'u.csv', labels: '연월' },
        series: [{ column: '수출_백만달러' }]
    });
    assert.match(eokRes.content[0].text.split('\n')[1], /1백만 달러 = 0\.01억 달러라 백만 달러 값 3,320은 33\.2억 달러입니다\./);

    // Example value needing more than 4 significant digits keeps all its digits.
    const precise = createProvider({ 'p.csv': '연월,수출_억달러\n2026-01,12345' }, 'en');
    const preciseRes = await precise.callTool('build_chart', {
        type: 'bar',
        y_title: 'Exports (US$ billion)',
        source: { path: 'p.csv', labels: '연월' },
        series: [{ column: '수출_억달러' }]
    });
    assert.match(preciseRes.content[0].text.split('\n')[1], /so 12,345 is US\$1,234\.5 billion\./);
});

test('disagreeing columns, different currency, other unit suffixes, computed fields, Hangul same-unit and excluded types emit nothing', async () => {
    // Disagreeing money unit columns -> HBM gets nothing.
    const disagree = createProvider({ 'd.csv': '연월,수출_억달러,수입_백만달러,HBM(메모리 중)\n2026-01,10,20,30' }, 'ko');
    const dRes = await disagree.callTool('build_chart', {
        type: 'bar',
        y_title: 'Exports (US$ billion)',
        source: { path: 'd.csv', labels: '연월' },
        series: [{ column: 'HBM(메모리 중)' }]
    });
    assert.doesNotMatch(dRes.content[0].text, /단위 확인 필요|단위 환산/);

    // Different currency between column (KRW) and axis (USD) -> nothing.
    const diffCur = createProvider({ 'cur.csv': '연월,매출_백만원\n2026-01,100' }, 'en');
    const curRes = await diffCur.callTool('build_chart', {
        type: 'bar',
        title: 'Revenue',
        y_title: 'Revenue (US$ billion)',
        source: { path: 'cur.csv', labels: '연월' },
        series: [{ column: '매출_백만원', name: 'Revenue' }]
    });
    assert.doesNotMatch(curRes.content[0].text, /Check the unit|Unit:/);

    // Other known eda.js unit suffixes (_%, (명), _톤) do not borrow money units.
    const otherSuffix = createProvider({ 's.csv': '연월,반도체수출_억달러,비중_%,인원(명),물량_톤,셀비율\n2026-01,10,50,100,20,40%' }, 'ko');
    for (const column of ['비중_%', '인원(명)', '물량_톤', '셀비율']) {
        const res = await otherSuffix.callTool('build_chart', {
            type: 'bar',
            y_title: 'Value (US$ billion)',
            source: { path: 's.csv', labels: '연월' },
            series: [{ column }]
        });
        assert.doesNotMatch(res.content[0].text, /단위 확인 필요|단위 환산/, column);
    }

    // Computed fields (rate, ratio, share, base_share, target_share, share_change), counts and summary emit nothing.
    const compCsv = '연도,구분,반도체수출_억달러,목표_억달러\n2025,A,10,12\n2025,B,20,25\n2026,A,15,16\n2026,B,30,28';
    const compProvider = createProvider({ 'cmp.csv': compCsv }, 'ko');
    for (const args of [
        { type: 'bar', y_title: 'Rate (US$ billion)', source: { path: 'cmp.csv', analysis: { type: 'compare', columns: ['구분', '반도체수출_억달러'], period: { column: '연도', base: '2025', target: '2026' } } }, series: [{ column: 'rate' }] },
        { type: 'bar', y_title: 'Share (US$ billion)', source: { path: 'cmp.csv', analysis: { type: 'compare', columns: ['구분', '반도체수출_억달러'], period: { column: '연도', base: '2025', target: '2026' } } }, series: [{ column: 'base_share' }] },
        { type: 'bar', y_title: 'Share (US$ billion)', source: { path: 'cmp.csv', analysis: { type: 'compare', columns: ['구분', '반도체수출_억달러'], period: { column: '연도', base: '2025', target: '2026' } } }, series: [{ column: 'target_share' }] },
        { type: 'bar', y_title: 'Share (US$ billion)', source: { path: 'cmp.csv', analysis: { type: 'compare', columns: ['구분', '반도체수출_억달러'], period: { column: '연도', base: '2025', target: '2026' } } }, series: [{ column: 'share_change' }] },
        { type: 'bar', y_title: 'Ratio (US$ billion)', source: { path: 'cmp.csv', analysis: { type: 'compare', columns: ['구분', '반도체수출_억달러', '목표_억달러'] } }, series: [{ column: 'ratio' }] },
        { type: 'bar', y_title: 'Share (US$ billion)', source: { path: 'cmp.csv', analysis: { type: 'aggregate', columns: ['구분', '반도체수출_억달러'], function: 'sum' } }, series: [{ column: 'share' }] },
        { type: 'bar', y_title: 'Count (US$ billion)', source: { path: 'cmp.csv', analysis: { type: 'aggregate', columns: ['구분'], function: 'count' } }, series: [{ column: 'value' }] },
        { type: 'bar', y_title: 'Count (US$ billion)', source: { path: 'cmp.csv', analysis: { type: 'pivot', columns: ['연도', '구분'], function: 'count' } }, series: [{ column: 'value' }] },
        { type: 'bar', y_title: 'Summary (US$ billion)', source: { path: 'cmp.csv', analysis: { type: 'summary', columns: ['반도체수출_억달러', '목표_억달러'] } }, series: [{ column: 'value' }] }
    ]) {
        const res = await compProvider.callTool('build_chart', args);
        assert.equal(res.isError, undefined, JSON.stringify(args));
        assert.doesNotMatch(res.content[0].text, /단위 확인 필요|단위 환산/, JSON.stringify(args));
    }

    // Aggregate sum, pivot sum, and compare value/target/difference DO emit the line.
    for (const args of [
        { type: 'bar', y_title: 'Exports (US$ billion)', source: { path: 'cmp.csv', analysis: { type: 'aggregate', columns: ['구분', '반도체수출_억달러'], function: 'sum' } }, series: [{ column: 'value' }] },
        { type: 'bar', y_title: 'Exports (US$ billion)', source: { path: 'cmp.csv', analysis: { type: 'pivot', columns: ['연도', '구분', '반도체수출_억달러'], function: 'sum' } }, series: [{ column: 'value' }] },
        { type: 'bar', y_title: 'Exports (US$ billion)', source: { path: 'cmp.csv', analysis: { type: 'compare', columns: ['구분', '반도체수출_억달러'], period: { column: '연도', base: '2025', target: '2026' } } }, series: [{ column: 'target' }] },
        { type: 'bar', y_title: 'Exports (US$ billion)', source: { path: 'cmp.csv', analysis: { type: 'compare', columns: ['구분', '반도체수출_억달러', '목표_억달러'] } }, series: [{ column: 'difference' }] }
    ]) {
        const res = await compProvider.callTool('build_chart', args);
        assert.equal(res.isError, undefined, JSON.stringify(args));
        assert.match(res.content[0].text, /단위 확인 필요/, JSON.stringify(args));
    }

    // Excluded chart types: scatter, bubble, histogram, box, violin.
    const distCsv = '이름,수출_억달러,수입_억달러,규모_억달러\nA,10,20,5\nB,30,40,8';
    const distProvider = createProvider({ 'dist.csv': distCsv }, 'ko');
    for (const args of [
        { type: 'scatter', y_title: 'Imports (US$ billion)', source: { path: 'dist.csv', x: '수출_억달러' }, series: [{ column: '수입_억달러' }] },
        { type: 'bubble', y_title: 'Imports (US$ billion)', source: { path: 'dist.csv', x: '수출_억달러' }, series: [{ column: '수입_억달러', sizeColumn: '규모_억달러' }] },
        { type: 'histogram', x_title: 'Exports (US$ billion)', source: { path: 'dist.csv' }, series: [{ column: '수출_억달러' }] },
        { type: 'box', y_title: 'Exports (US$ billion)', source: { path: 'dist.csv' }, series: [{ column: '수출_억달러' }] },
        { type: 'violin', y_title: 'Exports (US$ billion)', source: { path: 'dist.csv' }, series: [{ column: '수출_억달러' }] }
    ]) {
        const res = await distProvider.callTool('build_chart', args);
        assert.equal(res.isError, undefined, args.type);
        assert.doesNotMatch(res.content[0].text, /단위 확인 필요|단위 환산/, args.type);
    }

    // Chart with Hangul text and the same unit emits nothing.
    const hangulSame = createProvider({ 'h.csv': '연월,반도체수출_억달러\n2026-01,33.2' }, 'ko');
    const hRes = await hangulSame.callTool('build_chart', {
        type: 'line',
        title: '반도체 수출 추이',
        y_title: '수출액 (억 달러)',
        source: { path: 'h.csv', labels: '연월' },
        series: [{ column: '반도체수출_억달러', name: '반도체' }]
    });
    assert.doesNotMatch(hRes.content[0].text, /단위 확인 필요|단위 환산/);

    // A chart without any text of its own says nothing about its language.
    const bare = await hangulSame.callTool('build_chart', { type: 'line', source: { path: 'h.csv', labels: '연월' }, series: [{ column: '반도체수출_억달러' }] });
    assert.doesNotMatch(bare.content[0].text, /단위 확인 필요|단위 환산/);
});

test('barh, secondary, unit argument, Markdown table, deduplication and unchanged chart output', async () => {
    const csv = '구분,반도체수출_억달러,매출_백만원,추가_억달러\nA,20,100,15\nB,33.2,500,25';
    const provider = createProvider({ 'multi.csv': csv }, 'ko');

    // barh reads x_title.
    const barh = await provider.callTool('build_chart', {
        type: 'barh',
        x_title: 'Exports (US$ billion)',
        source: { path: 'multi.csv', labels: '구분' },
        series: [{ column: '반도체수출_억달러' }]
    });
    assert.match(barh.content[0].text.split('\n')[1], /^단위 확인 필요: x_title의 "US\$ billion"이/);

    // secondary reads y2_title; at most two lines in series order, deduplicated per pair.
    const combo = await provider.callTool('build_chart', {
        type: 'combo',
        y_title: 'Exports (US$ billion)',
        y2_title: 'Revenue (KRW billion)',
        source: { path: 'multi.csv', labels: '구분' },
        series: [
            { column: '반도체수출_억달러', kind: 'bar' },
            { column: '추가_억달러', kind: 'bar' },
            { column: '매출_백만원', kind: 'line', secondary: true }
        ]
    });
    const comboLines = combo.content[0].text.split('\n');
    assert.match(comboLines[1], /^단위 확인 필요: y_title의 "US\$ billion"이.*반도체수출_억달러/);
    assert.match(comboLines[2], /^단위 확인 필요: y2_title의 "KRW billion"이.*매출_백만원/);
    assert.doesNotMatch(comboLines.slice(3).join('\n'), /단위 확인 필요|단위 환산/);

    // unit argument fallback when axis title has no money unit.
    const unitRes = await provider.callTool('build_chart', {
        type: 'bar',
        y_title: 'Exports',
        unit: 'US$ billion',
        source: { path: 'multi.csv', labels: '구분' },
        series: [{ column: '반도체수출_억달러' }]
    });
    assert.match(unitRes.content[0].text.split('\n')[1], /^단위 확인 필요: unit의 "US\$ billion"이/);

    // Markdown table says "이 표" / "this table".
    const md = '| 연월 | 반도체수출_억달러 |\n|---|---|\n| 2026-01 | 25.0 |\n| 2026-02 | 33.2 |\n';
    const mdKo = await createProvider({ 'report.md': md }, 'ko').callTool('build_chart', {
        type: 'line',
        y_title: 'Exports (US$ billion)',
        source: { path: 'report.md', labels: '연월' },
        series: [{ column: '반도체수출_억달러' }]
    });
    assert.match(mdKo.content[0].text.split('\n')[1], /이 표 열 이름의 단위/);

    const mdEn = await createProvider({ 'report.md': md }, 'en').callTool('build_chart', {
        type: 'line',
        y_title: 'Exports (US$ billion)',
        source: { path: 'report.md', labels: '연월' },
        series: [{ column: '반도체수출_억달러' }]
    });
    assert.match(mdEn.content[0].text.split('\n')[1], /in this table's column names/);

    // The built chart itself is completely unchanged (values are never scaled or modified).
    const chartWithMismatch = await provider.callTool('build_chart', {
        type: 'line',
        title: 'Semiconductor Exports',
        y_title: 'Exports (US$ billion)',
        source: { path: 'multi.csv', labels: '구분' },
        series: [{ column: '반도체수출_억달러', name: 'Exports' }]
    });
    const chartWithoutUnitCol = await createProvider({ 'plain.csv': '구분,반도체수출\nA,20\nB,33.2' }, 'ko').callTool('build_chart', {
        type: 'line',
        title: 'Semiconductor Exports',
        y_title: 'Exports (US$ billion)',
        source: { path: 'plain.csv', labels: '구분' },
        series: [{ column: '반도체수출', name: 'Exports' }]
    });
    const blockA = JSON.parse(chartWithMismatch.structuredContent.reportSnippet.split('\n').filter(l => !l.startsWith('```') && !l.startsWith('#')).join('\n').split('\n\n')[0]);
    const blockB = JSON.parse(chartWithoutUnitCol.structuredContent.reportSnippet.split('\n').filter(l => !l.startsWith('```') && !l.startsWith('#')).join('\n').split('\n\n')[0]);
    assert.deepEqual(blockA, blockB);
    assert.deepEqual(blockA.data[0].y, [20, 33.2]);
});

test('build_chart descriptions stay within 1,024 chars and examples parse as JSON and pass argument checks', async () => {
    const { validateBuildArgs } = await import('../src/chart-builder.js');
    const { validateChartSource } = await import('../src/eda.js');

    for (const locale of ['ko', 'en']) {
        const provider = createProvider({
            'a.csv': locale === 'ko'
                ? '연월,품목,수출액\n2026-01,DRAM,10\n2026-02,DRAM,20\n2026-02,NAND,5'
                : 'month,item,sales\n2026-01,DRAM,10\n2026-02,DRAM,20\n2026-02,NAND,5'
        }, locale);
        const descriptor = await provider.describe();
        const buildTool = descriptor.tools.find(tool => tool.name === 'build_chart');
        assert.ok(buildTool, locale);
        assert.ok(buildTool.description.length <= 1024, `${locale} description length ${buildTool.description.length} exceeds 1024`);
        if (locale === 'en') {
            assert.doesNotMatch(buildTool.description, HANGUL);
        }
        const match = /(?:예|Example):\s*(\{.+?\})\./.exec(buildTool.description);
        assert.ok(match, `${locale} description missing JSON example`);
        const exampleArgs = JSON.parse(match[1]);
        validateBuildArgs(exampleArgs, locale);
        validateChartSource(exampleArgs, locale);
        const built = await provider.callTool('build_chart', exampleArgs);
        assert.equal(built.isError, undefined, `${locale} example failed build_chart: ${built.content?.[0]?.text}`);
        assert.equal(built.structuredContent.valid, true);
    }
});
