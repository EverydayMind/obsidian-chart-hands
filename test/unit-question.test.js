'use strict';
const assert = require('node:assert/strict');
const test = require('node:test');
const buildPlugin = require('./helpers/build-plugin');
const { loadHarness } = require('./helpers/locale-harness');

const code = buildPlugin();
const files = {
    'chips.csv': '연월,반도체수출_억달러,HBM,전년비_%\n2026-01,25.0,20.0,3\n2026-02,33.2,33.2,4',
    'mixed.csv': '연월,수출_억달러,매출_백만원\n2026-01,25.0,100\n2026-02,33.2,500',
    'pairs.csv': '이름,수출_억달러,수입_억달러\nA,10,20\nB,30,40'
};
function provider(locale = 'ko', clock = { at: new Date(2026, 3, 1).getTime() }) {
    const find = path => Object.hasOwn(files, path) ? { path, extension: 'csv' } : null;
    const vault = { getFiles: () => Object.keys(files).map(find), getAbstractFileByPath: find, cachedRead: async file => files[file.path] };
    const tools = loadHarness(code, locale).exports.createAgentProvider({ manifest: { id: 'chart-hands', name: 'Chart Hands', version: 'test' }, app: { vault } }, locale, { now: () => new Date(clock.at) });
    return (args, conversationId = 'one') => tools.callTool('build_chart', args, { caller: { conversationId } });
}
const chips = (args, column = '반도체수출_억달러', extra = {}) => ({ type: 'bar', source: { path: 'chips.csv', labels: '연월' }, series: [{ column, ...extra }], ...args });
const text = result => result.content[0].text;
const asked = result => {
    assert.equal(result.isError, true, text(result).split('\n').slice(0, 3).join('\n'));
    assert.deepEqual(JSON.parse(JSON.stringify(result.structuredContent)), { code: 'INVALID_ARGUMENT', retryable: true });
    return text(result);
};
const built = result => { assert.equal(result.isError, undefined, text(result)); return text(result); };

test('a label with another unit than its column is asked about with the corrected argument', async () => {
    const titled = chips({ title: 'Monthly HBM Exports in 2026 (USD Billion)' }, 'HBM', { name: 'HBM' });
    assert.equal(asked(await provider('ko')(titled)), '단위 표기가 자료와 달라 아직 차트를 만들지 않았습니다. title의 "USD Billion" ↔ 자료의 단위는 억 달러(HBM 열에는 단위가 없어 같은 표의 반도체수출_억달러 열을 따름)입니다. 33.2 = US$3.32 billion입니다. '
        + '고치려면 나머지 인자는 그대로 두고 이렇게 바꿔 다시 부르세요. title: "Monthly HBM Exports in 2026 (US$100 million)". 글에도 US$3.32 billion처럼 쓰세요. 지금 표기가 맞으면 같은 호출을 그대로 다시 보내세요. 그러면 만듭니다.');
    assert.equal(asked(await provider('en')(titled)), 'The chart is not built yet, because a unit label contradicts the data: "USD Billion" in title ↔ the data is in US$100 million (HBM names no unit, so this follows 반도체수출_억달러 in the same table). 33.2 = US$3.32 billion. '
        + 'To correct it, keep the other arguments and call again with title: "Monthly HBM Exports in 2026 (US$100 million)". Write amounts like US$3.32 billion in your text too. If the label is right as it is, send the same call again unchanged, and the chart is built.');
    const korean = asked(await provider('ko')(chips({ y_title: '수출액(조 달러)' })));
    assert.match(korean, /y_title의 "조 달러" ↔ 자료의 단위는 억 달러\(반도체수출_억달러 열\)입니다\. 33\.2 = 33\.2억 달러입니다\..* y_title: "수출액\(억 달러\)"\./);
    assert.match(asked(await provider('en')(chips({ y_title: 'Exports (US$ billion)' }))), /in US\$100 million \(column 반도체수출_억달러\)\..* y_title: "Exports \(US\$100 million\)"\./);
});

test('every place that can carry a unit is read, and one question names them all', async () => {
    const places = [
        [{ y_title: 'Exports, US$ billion' }, 'y_title: "Exports, US$100 million"'],
        [{ title: 'Exports (US$ billion) in 2026' }, 'title: "Exports (US$100 million) in 2026"'],
        [{ title: '반도체 수출 (단위: 백만 달러)' }, 'title: "반도체 수출 (단위: 억 달러)"'],
        [{ caption: '자료: 관세청, 단위: 백만 달러' }, 'caption: "자료: 관세청, 단위: 억 달러"'],
        [{ unit: '조 달러' }, 'unit: "억 달러"']
    ];
    for (const [args, fix] of places) assert.ok(asked(await provider()(chips(args))).includes(`다시 부르세요. ${fix}. 글에도`), JSON.stringify(args));
    assert.ok(asked(await provider()(chips({}, '반도체수출_억달러', { name: 'Chips (USD mn)' }))).includes('series[0].name: "Chips (US$100 million)"'));
    const all = asked(await provider()(chips({ title: 'Exports (US$ billion)', y_title: 'US$ billion', caption: 'Unit: USD mn' })));
    assert.ok(all.includes('y_title·title의 "US$ billion", caption의 "USD mn"'), all);
    assert.ok(all.includes('y_title: "US$100 million", title: "Exports (US$100 million)", caption: "Unit: US$100 million"'), all);
});

test('a unit with a number of its own goes to the axis title instead of behind every value', async () => {
    const fix = async args => asked(await provider()(chips(args))).match(/다시 부르세요\. (.*)\. 글에도/)[1];
    assert.equal(await fix({ y_title: 'Exports', unit: 'US$ billion' }), 'y_title: "Exports (US$100 million)", unit: 빼기');
    assert.equal(await fix({ unit: 'US$ billion' }), 'y_title: "US$100 million", unit: 빼기');
    assert.equal(await fix({ y_title: 'US$100 million', unit: 'US$ billion' }), 'unit: 빼기');
    assert.equal(await fix({ y_title: 'US$ billion', unit: 'US$ billion' }), 'y_title: "US$100 million", unit: 빼기');
    assert.equal(await fix({ type: 'barh', unit: 'US$ billion' }), 'x_title: "US$100 million", unit: 빼기');
    assert.equal(await fix({ type: 'pie', title: 'Exports', unit: 'US$ billion' }), 'title: "Exports (US$100 million)", unit: 빼기');
    assert.match(asked(await provider('en')(chips({ unit: 'US$ billion' }))), /y_title: "US\$100 million", unit removed\. Write/);
});

test('amounts, currencies and correct units in a text do not ask', async () => {
    for (const args of [
        { title: '반도체 수출 (108.8억 달러)' }, { title: 'Exports (US$100 million)' }, { title: 'Exports (US$1 billion)' }, { title: 'Exports (US$1 billion goal)' },
        { title: 'Exports (USD)' }, { title: 'Exports in USD Billion' }, { title: '반도체 수출 (억 달러)', y_title: '억 달러' }, { title: '매출 (조원)' }
    ]) assert.doesNotMatch(built(await provider()(chips(args))), /단위 확인 필요/, JSON.stringify(args));
});

test('axes are judged on their own, and a mixed axis does not ask', async () => {
    const mixed = args => ({ type: 'combo', source: { path: 'mixed.csv', labels: '연월' }, series: [{ column: '수출_억달러', kind: 'bar' }, { column: '매출_백만원', kind: 'line', secondary: true }], ...args });
    assert.match(asked(await provider()(mixed({ y_title: '수출(억 달러)', y2_title: '매출(억원)' }))), /y2_title의 "억원" ↔ 자료의 단위는 백만원/);
    built(await provider()(mixed({ title: '수출과 매출 (조 달러)' })));
    const oneAxis = mixed({ y_title: '수출(조 달러)' });
    delete oneAxis.series[1].secondary;
    assert.match(built(await provider()(oneAxis)), /단위 확인 필요: y_title의 "조 달러"/);
    const rate = { type: 'combo', source: { path: 'chips.csv', labels: '연월' }, title: '수출과 증감률 (조 달러)', series: [{ column: '반도체수출_억달러', kind: 'bar' }, { column: '전년비_%', kind: 'line', secondary: true }] };
    assert.match(asked(await provider()(rate)), /title: "수출과 증감률 \(억 달러\)"/);
});

test('the same labels again are meant: the chart is built with the warning', async () => {
    const clock = { at: new Date(2026, 3, 1).getTime() }, call = provider('ko', clock);
    const args = chips({ title: 'Exports (US$ billion)' }, 'HBM');
    asked(await call(args));
    assert.equal(built(await call({ ...args, highlight: { top: 1 } })).split('\n')[1], '단위 확인 필요: title의 "US$ billion"이 이 CSV 열 이름의 단위(반도체수출_억달러: 억 달러)와 다릅니다. 1억 달러 = US$0.1 billion이라 억 달러 값 33.2는 US$3.32 billion입니다. 값은 바꾸지 않았습니다.');
    asked(await call(args, 'two'));
    asked(await call(chips({ title: 'Exports (US$ billion)' })));
    asked(await call({ ...args, title: 'HBM exports (US$ billion)' }));
    built(await call(args));
    clock.at += 31 * 60 * 1000;
    asked(await call(args));
    asked(await provider()(args, undefined));
});

test('a call with another mistake hears about that first', async () => {
    const call = provider(), args = chips({ title: 'Exports (US$ billion)', unit: 'more than twelve letters' });
    assert.doesNotMatch(asked(await call(args)), /단위 표기가/);
    delete args.unit;
    assert.match(asked(await call(args)), /단위 표기가/);
});

test('direct values and distribution charts never ask', async () => {
    const title = 'Exports (US$ billion)';
    built(await provider()({ type: 'bar', title, labels: ['A'], series: [{ name: '수출_억달러', values: [1] }] }));
    built(await provider()({ type: 'scatter', title, source: { path: 'pairs.csv', x: '수출_억달러' }, series: [{ column: '수입_억달러' }] }));
    for (const type of ['histogram', 'box', 'violin']) built(await provider()({ type, title, source: { path: 'pairs.csv' }, series: [{ column: '수출_억달러' }] }));
});
