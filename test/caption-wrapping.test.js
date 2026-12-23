import test from 'node:test';
import assert from 'node:assert/strict';
import { parse } from 'yaml';
import { captionsPlacer, wrapCaption } from '../src/caption-placement.js';
import { createBlockImageApi } from '../src/block-image.js';
import { parseStaticChart, renderStaticChart } from '../src/static-chart.js';

const baseCaption = (text, extra = {}) => ({
    xref: 'paper', yref: 'paper', x: 0, y: -0.2, xanchor: 'left', yanchor: 'top',
    showarrow: false, text, font: { size: 11, color: '#6B7280' }, ...extra
});
const png = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

function tokenCount(text) {
    return (text.match(/&(?:#\d+|#x[\da-f]+|[a-z]+);|./giu) ?? []).length;
}

function fakeChart(layout, width, { charWidth = 10, leftOffset = 50, mismatch = false } = {}) {
    const liveLayout = structuredClone(layout);
    const calls = [];
    const measureLine = line => {
        if (!mismatch) return tokenCount(line) * charWidth;
        // Make Hangul much wider than ASCII relative to the fallback weight ratio so pass 1 overflows line 1.
        const decoded = line.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&#36;/g, '$').replace(/&amp;/g, '&');
        return [...decoded].reduce((sum, ch) => sum + (/[\u1100-\uFFDC]/.test(ch) ? charWidth * 2.2 : charWidth * 0.4), 0);
    };
    const gd = {
        layout: liveLayout,
        _fullLayout: { width, height: 420, _size: { t: 60, h: 270 }, margin: { b: liveLayout.margin?.b ?? 90 } }
    };
    const svg = {
        getBoundingClientRect: () => ({ top: 0, left: 0, bottom: 420, width: gd._fullLayout.width, height: gd._fullLayout.height })
    };
    const annotationEl = index => {
        const lines = () => String(gd.layout.annotations[index]?.text ?? '').split('<br>');
        return {
            getBoundingClientRect: () => {
                const rows = lines();
                const widest = Math.max(...rows.map(measureLine));
                const height = rows.length * 14;
                return { top: 340, left: leftOffset, bottom: 340 + height, width: widest, height };
            },
            querySelectorAll: selector => selector === 'tspan.line' && lines().length > 1
                ? lines().map(row => ({ getBoundingClientRect: () => ({ width: measureLine(row) }) }))
                : [],
            contains: () => false,
            ownerDocument: { defaultView: { getComputedStyle: () => ({}) } }
        };
    };
    gd.querySelector = selector => {
        if (selector === '.svg-container > .main-svg') return svg;
        const match = /\.infolayer \.annotation\[data-index="(\d+)"\]/.exec(selector);
        return match ? annotationEl(Number(match[1])) : null;
    };
    gd.querySelectorAll = () => [];
    const plotly = {
        async relayout(_gd, changes) {
            calls.push(changes);
            for (const [key, value] of Object.entries(changes)) {
                const match = /^annotations\[(\d+)\]\.(.+)$/.exec(key);
                if (match) {
                    const target = gd.layout.annotations[Number(match[1])];
                    if (value === null) delete target[match[2]];
                    else target[match[2]] = value;
                }
                else if (key === 'margin.b') {
                    gd.layout.margin = { ...gd.layout.margin, b: value };
                    gd._fullLayout.margin.b = value;
                }
            }
        }
    };
    return { gd, plotly, calls };
}

test('wrapCaption breaks Korean, English, paths and entities cleanly and caps at 4 lines', () => {
    const width = text => tokenCount(text) * 10;

    // Korean text breaks at the last space in the second half.
    const ko = '자료: 반도체수출.csv · 12행 · 조건 기간 2025-01 이상 · 서로 다른 단위는 비교하지 않았습니다';
    const koWrapped = wrapCaption(ko, 250, width);
    const koLines = koWrapped.split('<br>');
    assert.ok(koLines.length >= 2 && koLines.length <= 4);
    for (const line of koLines.slice(0, -1)) assert.ok(width(line) <= 250, line);
    assert.equal(koLines.join(' ').replace(/\s+/g, ' '), ko.replace(/\s+/g, ' '));

    // English text prefers spaces in the second half.
    const en = 'Source: monthly semiconductor export statistics by major partner country';
    assert.equal(wrapCaption(en, 240, width), 'Source: monthly<br>semiconductor export<br>statistics by major<br>partner country');

    // Path without spaces breaks after '/', '·' or ','.
    const path = 'data/reports/2026/semiconductor/monthly_exports.csv';
    const pathWrapped = wrapCaption(path, 200, width);
    assert.equal(pathWrapped.split('<br>')[0], 'data/reports/2026/');

    const dots = '항목가나다라·항목마바사아·항목자차카타';
    assert.equal(wrapCaption(dots, 100, width).split('<br>')[0], '항목가나다라·');

    const commas = 'alpha,beta,gamma,delta';
    assert.equal(wrapCaption(commas, 120, width).split('<br>')[0], 'alpha,beta,');

    // Long token with no space or separator breaks between characters.
    assert.equal(wrapCaption('abcdefghijklmnop', 60, width), 'abcdef<br>ghijkl<br>mnop');

    // HTML entities count as one character and are never split.
    const entities = 'abc&lt;def&#36;ghi&amp;jkl';
    const entityWrapped = wrapCaption(entities, 60, width);
    assert.equal(entityWrapped, 'abc&lt;de<br>f&#36;ghi&amp;<br>jkl');
    for (const line of entityWrapped.split('<br>')) {
        assert.doesNotMatch(line, /&[^;]*$/);
        assert.doesNotMatch(line, /^[^&]*;/);
    }

    // At most 4 lines: remainder stays on line 4.
    const veryLong = Array.from({ length: 12 }, (_, i) => `word${i}`).join(' ');
    const capped = wrapCaption(veryLong, 100, width);
    assert.equal(capped.split('<br>').length, 4);
    assert.ok(capped.split('<br>')[3].includes('word11'));

    // Unwrappable captions (a tag, $, newline) are left untouched.
    for (const raw of ['<b>bold</b> caption text', 'cost <5 and price> 100 dollars', 'total $100 billion', 'line1\nline2']) {
        assert.equal(wrapCaption(raw, 50, width), raw);
    }
});

test('captionsPlacer wraps, re-measures when still wide, rests on redraw, and restores on resize', async () => {
    const originalText = '자료: 반도체_월별_수출.csv · 12행 · 조건 품목=메모리 · 서로 다른 단위는 함께 그리지 않았습니다';
    const layout = { annotations: [baseCaption(originalText, { align: 'center' })], margin: { b: 90 } };
    const snapshot = structuredClone(layout);
    const { gd, plotly, calls } = fakeChart(layout, 420);
    const place = captionsPlacer(layout);

    assert.equal(await place(plotly, gd), true);
    assert.ok(gd.layout.annotations[0].text.includes('<br>'));
    assert.equal(gd.layout.annotations[0].align, 'left');
    assert.equal(gd.layout.annotations[0].y, 0);
    assert.ok(gd.layout.margin.b >= 90);
    // Stored layout is untouched.
    assert.deepEqual(layout, snapshot);

    // Redraw at the same width does not trigger another relayout (no endless loop).
    const countAfterFirst = calls.length;
    assert.equal(await place(plotly, gd), true);
    assert.equal(calls.length, countAfterFirst);

    // Resize to a different narrow width re-wraps from the original text.
    gd._fullLayout.width = 280;
    assert.equal(await place(plotly, gd), true);
    assert.ok(gd.layout.annotations[0].text.split('<br>').length >= 3);
    assert.equal(gd.layout.annotations[0].align, 'left');

    // Resize wide enough restores original text, original align and smaller margin.b.
    gd._fullLayout.width = 1200;
    assert.equal(await place(plotly, gd), true);
    assert.equal(gd.layout.annotations[0].text, originalText);
    assert.equal(gd.layout.annotations[0].align, 'center');
    assert.equal(gd.layout.margin.b, 90);

    // Stable again at the wide width.
    const countAfterWide = calls.length;
    assert.equal(await place(plotly, gd), true);
    assert.equal(calls.length, countAfterWide);
});

test('captionsPlacer re-breaks on second measurement when a wrapped line is still too wide', async () => {
    const text = '가나다라마바사아자차카타파하 가나다라마바사 ' + 'abcdefghij '.repeat(8).trim();
    const layout = { annotations: [baseCaption(text)], margin: { b: 90 } };
    const { gd, plotly, calls } = fakeChart(layout, 360, { charWidth: 10, leftOffset: 40, mismatch: true });
    const place = captionsPlacer(layout);

    assert.equal(await place(plotly, gd), true);
    const textUpdates = calls.filter(change => Object.hasOwn(change, 'annotations[0].text'));
    assert.ok(textUpdates.length >= 2, 'expected a second break after re-measuring');
    const lines = gd.layout.annotations[0].text.split('<br>');
    assert.ok(lines.length <= 4);
});

test('captionsPlacer guards against empty and non-finite boxes', async () => {
    const layout = { annotations: [baseCaption('Source: long caption text that should wait')], margin: { b: 90 } };
    const { gd, plotly, calls } = fakeChart(layout, 0);
    const place = captionsPlacer(layout);

    assert.equal(await place(plotly, gd), false);
    assert.equal(calls.length, 0);

    gd._fullLayout.width = Number.NaN;
    assert.equal(await place(plotly, gd), false);
    assert.equal(calls.length, 0);

    gd._fullLayout.width = 700;
    gd._fullLayout.height = Number.POSITIVE_INFINITY;
    assert.equal(await place(plotly, gd), false);
    assert.equal(calls.length, 0);
});

test('drawChart wraps long captions in both plotly and chart-hands-static blocks before PNG export', async () => {
    const longCaption = '자료: semiconductor_exports_2026.csv · 12행 · 단위 $100M 기준 · 서로 다른 단위는 함께 표시하지 않았습니다';
    const staticSource = JSON.stringify({ type: 'bar', labels: ['A'], series: [{ values: [1] }], caption: longCaption });

    const makeHost = () => {
        let drawn;
        const document = {
            body: { appendChild() {} },
            defaultView: { setTimeout, clearTimeout, atob: value => Buffer.from(value, 'base64').toString('binary') },
            createElement: () => ({ style: {}, remove() {} })
        };
        const plotly = {
            async newPlot(container, _data, layout) {
                drawn = fakeChart(layout, layout.width || 700, { charWidth: 10, leftOffset: 50 });
                Object.assign(container, drawn.gd);
            },
            relayout: (...args) => drawn.plotly.relayout(...args),
            async toImage() {
                return `data:image/png;base64,${png.toString('base64')}`;
            },
            purge() {}
        };
        return { document, plotly, getDrawn: () => drawn };
    };

    // Static chart: '$' is encoded as '&#36;' and still wraps identically without splitting the entity.
    const staticHost = makeHost();
    await renderStaticChart(staticSource, { document: staticHost.document, loadPlotly: async () => staticHost.plotly });
    const staticText = staticHost.getDrawn().gd.layout.annotations[0].text;
    assert.ok(staticText.includes('<br>'));
    assert.ok(staticText.includes('&#36;'));
    assert.equal(staticHost.getDrawn().gd.layout.annotations[0].align, 'left');
    assert.equal(JSON.parse(staticSource).caption, longCaption);

    // Block image API for plotly block with a long caption (no '$').
    const plainCaption = '자료: semiconductor_exports_2026.csv · 12행 · 억 달러 기준 · 서로 다른 단위는 함께 표시하지 않았습니다';
    const plotlyHost = makeHost();
    const api = createBlockImageApi({
        parseChartYaml: parse,
        parseStaticChart,
        getLocale: () => 'ko',
        document: plotlyHost.document,
        loadPlotly: async () => plotlyHost.plotly
    });
    const plotlyBlock = JSON.stringify({
        data: [{ type: 'bar', x: ['A'], y: [1] }],
        layout: { annotations: [baseCaption(plainCaption)], margin: { b: 90 } }
    });
    await api.render('plotly', plotlyBlock);
    assert.ok(plotlyHost.getDrawn().gd.layout.annotations[0].text.includes('<br>'));
    assert.equal(plotlyHost.getDrawn().gd.layout.annotations[0].align, 'left');
});

test('comparison signs in a source line are plain text, and a tag of its own is left alone', async () => {
    const width = text => text.length * 10;
    const filtered = 'Source: a/long/path/to/some/data.csv · 12 rows · filter revenue > 100, cost < 5';
    assert.equal(wrapCaption(filtered, 300, width).replaceAll('<br>', '').replaceAll(' ', ''), filtered.replaceAll(' ', ''));
    assert.match(wrapCaption(filtered, 300, width), /<br>/);
    const tagged = filtered.replace('data.csv', '<b>data.csv</b>');
    assert.equal(wrapCaption(tagged, 300, width), tagged);
});

test('a resize while the lines are being placed makes the next run start over from the original text', async () => {
    const text = '자료: 반도체_월별_수출.csv · 12행 · 조건 품목=메모리 · 서로 다른 단위는 함께 그리지 않았습니다';
    const layout = { annotations: [baseCaption(text)], margin: { b: 90 } };
    const { gd, plotly } = fakeChart(layout, 320);
    const place = captionsPlacer(layout);
    const relayout = plotly.relayout;
    plotly.relayout = async (...args) => {
        await relayout(...args);
        if (args[1]['margin.b'] !== undefined || args[1]['annotations[0].yshift'] !== undefined) gd._fullLayout.width = 1200;
    };
    await place(plotly, gd);
    assert.match(gd.layout.annotations[0].text, /<br>/);
    await place(plotly, gd);
    assert.equal(gd.layout.annotations[0].text, text);
});
