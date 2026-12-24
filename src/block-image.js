import { captionsPlacer } from './caption-placement.js';
import { droppedLabelAxes } from './label-guard.js';
import { emptyChart, emptyChartMessage, staticChartHint, toolArgumentHint } from './empty-chart.js';
import { titlePlacer } from './title-placement.js';

export const BLOCK_IMAGE_API = Symbol.for('dev.chart-hands.block-image-v1');
export const invalidStaticChartMessage = (locale, source) => (locale === 'ko'
    ? '잘못되었거나 지원하지 않는 chart-hands-static 데이터입니다.'
    : 'Invalid or unsupported chart-hands-static data.') + (typeof source === 'string' ? staticChartHint(source, locale) : '');
const LANGUAGES = Object.freeze(['plotly', 'chart-hands-static']);
const CONFIG = { staticPlot: true, responsive: false, displayModeBar: false, showSendToCloud: false, typesetMath: false };
// These trace modules are present in the pinned Plotly bundle and do not require WebGL or maps.
const SVG_TYPES = new Set([
    'scatter', 'bar', 'waterfall', 'funnel', 'funnelarea', 'pie', 'sunburst', 'treemap', 'icicle', 'histogram',
    'histogram2d', 'histogram2dcontour', 'box', 'violin', 'heatmap', 'contour', 'scatterpolar', 'barpolar',
    'scatterternary', 'scattersmith', 'candlestick', 'ohlc', 'indicator', 'sankey', 'table', 'parcats',
    'carpet', 'contourcarpet', 'scattercarpet'
]);
const TOP_KEYS = new Set(['data', 'layout', 'config', 'fit']);
const UNSAFE_KEYS = new Set(['images', 'geo', 'map', 'mapbox', 'scene', 'updatemenus', 'sliders', 'geojson', 'topojsonURL']);
const PROTOTYPE_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const PNG_PREFIX = 'data:image/png;base64,';
const PNG_SIGNATURE = [137, 80, 78, 71, 13, 10, 26, 10];
const MAX_PNG_BYTES = 8 * 1024 * 1024;
const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', '#36': '$' };
const oneLine = text => text.replace(/[\s\u0085]+/gu, ' ').trim().slice(0, 200);
const isRecord = value => value !== null && typeof value === 'object' && Object.prototype.toString.call(value) === '[object Object]';

function plainTitle(layout) {
    const title = typeof layout?.title === 'string' ? layout.title : layout?.title?.text;
    if (typeof title !== 'string') return {};
    const text = oneLine(title.replace(/<br(?:\s[^<>]*|\/)?>/gi, ' ').replace(/<\/?[a-z][^<>]*>/gi, '')
        .replace(/&(amp|lt|gt|quot|#36);/g, (_, entity) => ENTITIES[entity]));
    return text ? { title: text } : {};
}

// Plotly decodes numeric entities before assigning inline SVG styles.
const decodeStyle = text => text.replace(/&#(x[\da-f]+|\d+);|&amp;/gi, (match, number) => {
    if (!number) return '&';
    const code = number[0].toLowerCase() === 'x' ? parseInt(number.slice(1), 16) : Number(number);
    return code <= 0x10ffff ? String.fromCodePoint(code) : match;
});
const resourceStyle = /(?:url|(?:-webkit-)?image-set|image|src|var|attr)\s*\(|\\|\/\*/i;

function checkText(text, key, refuseKey) {
    if (/(?:family|colors?|colorscale|colorway|shadow|href)$/i.test(key) && resourceStyle.test(decodeStyle(text))) refuseKey(key);
    // Use Plotly's tag and quoted-attribute boundaries so even styles on <b> or <a> are checked.
    for (const [tag] of text.matchAll(/<[^<>]*>/g)) {
        const style = tag.match(/(?:^|[\s"'])style\s*=\s*(?:"([^"]*)"|'([^']*)')/i);
        if (style && resourceStyle.test(decodeStyle(style[1] ?? style[2]))) refuseKey('style');
        if (tag.includes('%{')) refuseKey('markup');
    }
}

function parsePlotly(source, parseChartYaml, locale) {
    const refuse = (ko, en) => { throw new Error(locale === 'ko' ? ko : en); };
    const refuseKey = (key, hint = '') => {
        const name = locale === 'ko' ? key : key.replace(/[^ -~]/g, '?');
        const end = hint && '.';
        refuse(`plotly에서 지원하지 않는 키: ${name}${end}${hint}`, `Unsupported plotly key: ${name}${end}${hint}`);
    };
    let chart;
    try { chart = parseChartYaml(source); }
    catch { refuse('plotly YAML 또는 JSON을 읽을 수 없습니다.', 'Invalid plotly YAML or JSON.'); }
    if (!isRecord(chart)) refuse('plotly 블록은 객체여야 합니다.', 'The plotly block must be an object.');
    for (const key of Object.keys(chart)) if (!TOP_KEYS.has(key)) refuseKey(key, toolArgumentHint(chart, locale));
    if (!Array.isArray(chart.data) || chart.data.length < 1 || chart.data.length > 30) {
        refuse('data에는 트레이스가 1~30개 있어야 합니다.', 'data must contain 1 to 30 traces.');
    }
    for (const trace of chart.data) {
        if (!isRecord(trace)) refuse('data의 트레이스는 객체여야 합니다.', 'Each trace in data must be an object.');
        const type = Object.hasOwn(trace, 'type') ? trace.type : 'scatter';
        if (!SVG_TYPES.has(type)) {
            const name = typeof type === 'string' && /^[a-z0-9_-]+$/i.test(type) ? ` (${type.slice(0, 120)})` : '';
            refuse(`plotly에서 지원하지 않는 트레이스 type${name}`, `Unsupported plotly trace type${name}`);
        }
    }
    let values = 0, placements = 0, nodes = 0;
    const visit = (value, depth, chartContent, inData, inArray, key = '') => {
        if (depth > 20) refuse('plotly의 깊이가 20을 넘습니다.', 'Plotly depth exceeds 20.');
        // Bound expansion of YAML aliases before handing the result to Plotly's deep copy.
        if (++nodes > 200000) refuse('plotly의 YAML 별칭을 펼친 결과가 너무 큽니다.', 'Expanded plotly YAML aliases are too large.');
        if (Array.isArray(value)) return value.map(item => visit(item, depth + 1, chartContent, inData, inArray || depth > 1, key));
        if (isRecord(value)) {
            if (chartContent && Object.hasOwn(value, 'dtype') && Object.hasOwn(value, 'bdata')) refuseKey('bdata');
            const copy = {};
            for (const [name, item] of Object.entries(value)) {
                if (PROTOTYPE_KEYS.has(name) || chartContent && (
                    UNSAFE_KEYS.has(name) || /^(?:geo|map|mapbox|scene)\d+$/.test(name)
                    || name === 'source' && typeof item === 'string'
                )) refuseKey(name);
                if (chartContent && Array.isArray(item) && (name === 'annotations' || name === 'shapes')) {
                    placements += item.length;
                    if (placements > 200) refuse('annotations와 shapes의 합계가 200개를 넘습니다.', 'annotations and shapes total more than 200 items.');
                }
                const checked = visit(item, depth + 1, chartContent, inData, inArray, name);
                if (chartContent && name === 'source' && typeof checked === 'string') refuseKey(name);
                if (chartContent) copy[name] = checked;
            }
            return copy;
        }
        // YAML parsers can resolve timestamp scalars to Date objects.
        if (Object.prototype.toString.call(value) === '[object Date]') value = value.toISOString();
        if (value !== null && !['string', 'number', 'boolean'].includes(typeof value)) {
            refuse('plotly 값은 일반 YAML 또는 JSON 값이어야 합니다.', 'Plotly values must use plain YAML or JSON types.');
        }
        if (inData && inArray && ++values > 10000) refuse('data의 배열 값이 10,000개를 넘습니다.', 'Arrays in data contain more than 10,000 values.');
        if (chartContent && typeof value === 'string') checkText(value, key, refuseKey);
        return value;
    };
    const definition = { data: visit(chart.data, 1, true, true, false) };
    for (const key of ['layout', 'config', 'fit']) {
        if (!Object.hasOwn(chart, key)) continue;
        const value = visit(chart[key], 1, key === 'layout', false, false, key);
        if (key === 'layout' && isRecord(value)) definition.layout = value;
    }
    definition.layout ??= {};
    if (emptyChart(definition)) {
        throw Object.assign(new Error(emptyChartMessage(definition, locale)), { empty: true });
    }
    return definition;
}

function imageSize(layout, language) {
    if (language === 'chart-hands-static') return { width: 700, height: 420 };
    const size = (value, min, max, fallback) => Number.isFinite(value) ? Math.max(min, Math.min(max, value)) : fallback;
    return { width: size(layout.width, 300, 1400, 700), height: size(layout.height, 200, 1000, 450) };
}

function prepareLayout(definition, language) {
    const { layout, data } = definition;
    Object.assign(layout, imageSize(layout, language));
    if (typeof layout.title === 'string') layout.title = { text: layout.title };

    for (const current of [layout, layout.template?.layout]) {
        if (!isRecord(current)) continue;
        delete current.autosize;
        delete current.transition;
        for (const [key, axis] of Object.entries(current)) {
            if (/^xaxis\d*$/.test(key) && isRecord(axis)) {
                delete axis.rangeslider;
                delete axis.rangeselector;
            }
        }
    }
    // Financial traces request a slider even when the layout doesn't specify one.
    for (const trace of data) {
        if (trace.type !== 'candlestick' && trace.type !== 'ohlc') continue;
        const axis = /^x(?:[2-9]|[1-9]\d+)?$/.test(trace.xaxis) ? trace.xaxis.slice(1) : '';
        const key = `xaxis${axis}`;
        layout[key] = { ...layout[key], rangeslider: { visible: false } };
    }
    for (const key of ['paper_bgcolor', 'plot_bgcolor']) {
        const color = layout[key] ?? layout.template?.layout?.[key];
        if (typeof color !== 'string' || !color.trim() || /^(?:transparent|#[\da-f]{3}0|#[\da-f]{6}00)$/i.test(color.trim())
            || /(?:\/|^(?:rgba|hsla)\([^,]+,[^,]+,[^,]+,)\s*[+-]?(?:0+(?:\.0*)?|\.0+)%?\s*\)$/i.test(color)) layout[key] = '#FFFFFF';
    }
    return layout;
}

function prepareText(value) {
    // Links in a PNG are only text. Escape partial tags so interpolated text
    // cannot assemble a new styled tag out of separate input strings.
    if (typeof value === 'string') return value.split(/(<[^<>]*>)/g).map((part, i) =>
        i % 2 ? part.replace(/^<\/?a(?:[\s/][^<>]*)?>$/i, '') : part.replace(/</g, '&lt;')).join('');
    if (value && typeof value === 'object') for (const key of Object.keys(value)) value[key] = prepareText(value[key]);
    return value;
}

export function createBlockImageApi({ parseChartYaml, parseStaticChart, getLocale, document, loadPlotly }) {
    let tail = Promise.resolve();
    const inspect = (language, source, locale) => {
        if (!LANGUAGES.includes(language)) throw new Error(locale === 'ko' ? '지원하지 않는 차트 블록 언어입니다.' : 'Unsupported chart block language.');
        if (typeof source !== 'string' || source.length > 200000) {
            throw new Error(locale === 'ko' ? '소스는 200,000자 이하의 텍스트여야 합니다.' : 'Source must be text of at most 200,000 characters.');
        }
        let definition;
        if (language === 'chart-hands-static') {
            try { definition = parseStaticChart(source, { locale }); }
            catch { throw new Error(invalidStaticChartMessage(locale, source)); }
        }
        else definition = parsePlotly(source, parseChartYaml, locale);
        return { definition, title: plainTitle(definition.layout) };
    };
    const checked = (language, source, locale) => {
        try {
            const { definition, title } = inspect(language, source, locale);
            return { result: { ok: true, ...title, ...imageSize(definition.layout, language) }, definition, title };
        }
        catch (error) {
            return { result: { ok: false, reason: oneLine(String(error?.message ?? error)), ...(error?.empty ? { empty: true } : {}) } };
        }
    };
    return Object.freeze({
        protocol: 'chart-hands-block-image',
        version: 1,
        languages: LANGUAGES,
        check(language, source) { return checked(language, source, getLocale()).result; },
        async render(language, source, signal) {
            const locale = getLocale();
            const { result, definition, title } = checked(language, source, locale);
            if (!result.ok) throw new Error(result.reason);
            signal?.throwIfAborted();
            const previous = tail;
            let release;
            const slot = new Promise(resolve => { release = resolve; });
            tail = previous.then(() => slot);
            try {
                await waitFor(previous, signal);
                if (language === 'plotly') prepareText(definition);
                const layout = prepareLayout(definition, language);
                const { width, height } = layout;
                const bytes = await drawChart({ ...definition, layout: structuredClone(layout) }, {
                    document, loadPlotly, signal, layout, width, height, config: { ...CONFIG },
                    scale: 2.5, retryScale: 1.5, byteLimit: MAX_PNG_BYTES,
                    timeoutError: locale === 'ko' ? '차트 그림을 만드는 시간이 초과되었습니다.' : 'Chart image rendering timed out.',
                    imageError: locale === 'ko' ? '잘못된 차트 PNG입니다.' : 'Invalid chart PNG.',
                    sizeError: locale === 'ko' ? '차트 PNG가 8 MiB를 넘습니다.' : 'Chart PNG exceeds 8 MiB.'
                });
                return { bytes, width, height, ...title };
            }
            finally { release(); }
        }
    });
}

// Keep the caller responsive even if Plotly or its loader never settles.
function waitFor(promise, signal, timerOptions) {
    return new Promise((resolve, reject) => {
        let done = false;
        const finish = (callback, value) => {
            if (done) return;
            done = true;
            if (timerOptions) timerOptions.timers.clearTimeout(timer);
            signal?.removeEventListener('abort', aborted);
            callback(value);
        };
        const aborted = () => finish(reject, signal.reason ?? new Error('Chart rendering cancelled.'));
        const timer = timerOptions?.timers.setTimeout(() => finish(reject, new Error(timerOptions.timeoutError)), Math.max(0, (timerOptions?.deadline ?? 0) - Date.now()));
        signal?.addEventListener('abort', aborted, { once: true });
        if (signal?.aborted) aborted();
        Promise.resolve(promise).then(value => finish(resolve, value), error => finish(reject, error));
    });
}

export async function drawChart(definition, {
    document, loadPlotly, signal, layout, width, height, config, scale, retryScale,
    timeoutMs = 30000, timeoutError = 'Static chart rendering timed out.',
    imageError = 'Invalid chart image.', sizeError, urlLimit = Infinity, byteLimit = Infinity
}) {
    const placeTitle = titlePlacer(definition.layout);
    const placeCaptions = captionsPlacer(definition.layout);
    const deadline = Date.now() + timeoutMs;
    const timers = document?.defaultView;
    if (!timers) throw new Error('Static chart requires a window.');
    const timerOptions = { timers, deadline, timeoutError };
    const assertLive = () => {
        signal?.throwIfAborted();
        if (Date.now() >= deadline) throw new Error(timeoutError);
        return true;
    };
    assertLive();
    const plotly = await waitFor(loadPlotly(), signal, timerOptions);
    assertLive();
    const container = document.createElement('div');
    Object.assign(container.style, { position: 'fixed', left: '-10000px', top: '0', width: `${width}px`, height: `${height}px`, pointerEvents: 'none' });
    const purge = () => { try { plotly.purge(container); } catch { /* Plotly may not have finished initializing. */ } };
    const waitForStage = async operation => {
        let pending = true;
        const tracked = Promise.resolve(operation).then(value => { pending = false; return value; }, error => { pending = false; throw error; });
        try { return await waitFor(tracked, signal, timerOptions); }
        catch (error) {
            // A cancelled Plotly operation can still initialize resources after the caller returns.
            if (pending) void tracked.then(purge, purge);
            throw error;
        }
    };
    const place = async operation => {
        try { await waitForStage(operation()); }
        catch (error) {
            assertLive();
            console.error(error);
        }
        assertLive();
    };
    const image = async imageScale => {
        const url = await waitForStage(plotly.toImage(container, { format: 'png', width, height, scale: imageScale }));
        assertLive();
        if (typeof url !== 'string' || !url.startsWith(PNG_PREFIX) || url.length > urlLimit) throw new Error(imageError);
        const binary = timers.atob(url.slice(PNG_PREFIX.length));
        assertLive();
        if (PNG_SIGNATURE.some((value, index) => binary.charCodeAt(index) !== value)) throw new Error(imageError);
        if (binary.length > byteLimit) return null;
        const bytes = Uint8Array.from(binary, char => char.charCodeAt(0));
        assertLive();
        return bytes;
    };
    try {
        document.body.appendChild(container);
        await waitForStage(plotly.newPlot(container, definition.data, layout, config));
        assertLive();
        if (typeof plotly.relayout === 'function') {
            await place(() => {
                const axes = droppedLabelAxes(container, definition.layout);
                if (axes.length) return plotly.relayout(container, Object.fromEntries(axes.map(axis => [`${axis}.type`, 'category'])));
            });
            if (container._fullLayout && typeof container.querySelector === 'function') {
                await place(() => placeTitle(plotly, container, assertLive));
                await place(() => placeCaptions(plotly, container, assertLive));
            }
        }
        const bytes = await image(scale) ?? await image(retryScale);
        if (!bytes) throw new Error(sizeError);
        return bytes;
    }
    finally {
        try { purge(); } finally { container.remove(); }
    }
}
