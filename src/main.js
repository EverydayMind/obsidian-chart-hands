import * as obsidian from 'obsidian';
import { FILTER_LIMIT, axisTitleUnit, parseCell, parseDataset, profile, analyze, analysisChartDefaults, inferAnalysisType, normalizeChartAnalysis, defaultAnalysisSeries, itemSeries, pivotItems, comparedItems, missingLabels, missingSeries, sameColumnError, splitItemLists, pivotSharePercent, pivotSizeError, rankOrder, joinedSourceLine, placedForAnalysis, placedForChart, resolveChartSource, validateChartSource, AGGREGATE_FUNCTIONS, AGGREGATE_SORTS, ANALYSIS_TYPES, CHART_ANALYSIS_TYPES } from './eda.js';
import { checkCall, checkCallLine, checkLines } from './written-check.js';
import { containsLines, eitherLines, emptySelectionLines, laterPeriodLines, rangeLines, rowBeforeLine } from './selection-context.js';
import { statesPresentation } from './eda-states.js';
import { splitLines, fenceOpen, fenceClose, tableDataset } from './markdown-table.js';
import { createChartIds } from './chart-ids.js';
import { GUIDE_TOPICS } from './chart-guide.js';
import { CHART_TYPE_NAMES, SINGLE_SERIES_TYPES, buildChartDefinition, checkGivenLists, dropIgnoredKinds, findBuiltTarget, restyleChart, titleText, validateBuildArgs } from './chart-builder.js';
import { compareTraces, isRecord, readRebuild, rebuildComment, snippetEndLine, tracePoints } from './note-charts.js';
import { joinDatasets, validateJoinSpec } from './join.js';
import { analysisPresentation, askedLines, chartDisplay, chartFacts, courseLines, factLines, inFull, isTargetReference, legacyTargetTitle, publicFacts, titleDraft } from './chart-facts.js';
import { aggregateAlongLabels, amountGroups, amountGroupsLine, amountGroupsText } from './amount-groups.js';
import { namesFromHeader } from './column-names.js';
import { averagedPeriodLines } from './averaged-periods.js';
import { inspectColumn } from './column-roles.js';
import { pivotCourseLines, rowsCourseLines } from './course-lines.js';
import { tidy } from './exact.js';
import { spreadLine } from './group-spread.js';
import { oneSliceText, slicesAcross, slicesChange, twiceInSlices } from './pie-slices.js';
import { pointsShape, readPlainly, totalsApart, valuesDrawn } from './plain-readings.js';
import { narrowedChange, titlePeriodGap, titlePeriodQuestion } from './title-period.js';
import { formatConditions } from './source-line.js';
import { placeSecondAxis } from './second-axis.js';
import { contradictingUnitLabels, unitCheckLines, unitQuestion } from './unit-check.js';
import { adviseChart } from './chart-advice.js';
import { SUGGEST_GOALS, suggestChart } from './suggest.js';
import { STATIC_CHART_API, parseStaticChart, renderStaticChart } from './static-chart.js';
import { BLOCK_IMAGE_API, createBlockImageApi, invalidStaticChartMessage } from './block-image.js';
import { emptyChart, emptyChartMessage, toolArgumentHint } from './empty-chart.js';
import { chartCodesQuestion, codesLeftLines, codesLeftRefusal, rowConditions, strayCodeLines } from './every-column.js';
import { joinedCountLines, joinedItems, joinedItemsLine } from './joined-answers.js';
import { captionPlacer, captionsPlacer } from './caption-placement.js';
import { titlePlacer } from './title-placement.js';
import { twoReadingsText } from './two-readings.js';
import { droppedLabelAxes } from './label-guard.js';
import { getLocale, initLocale } from './locale.js';
import { describeAgentAssets, hostSkillStatusLine, readAgentAsset } from './agent-skills.js';
import { blockInsertion, cursorTableFinder } from './data-panel-model.js';
import { chartPanelIcon, createDataView, DATA_VIEW_TYPE, openDataView, entryLabels, markdownLeaf, notifyDataViewUnavailable } from './data-view.js';

// Plotly.js and D3 are bundled into main.js by esbuild, but each import() below becomes a lazy
// module: its code only runs on the first call, so the vault opens without evaluating either.
let Plotly;
let d3Lib;
// This loader is the only publisher of window.Plotly (the build drops Plotly's own write) and
// window.d3, and nothing is published once the plugin is unloaded, so a reload leaves no globals
// that keep this bundle alive. d3 is always returned from the module variable, never read back
// from window.d3.
const loadD3 = async (plugin) => {
    if (plugin.unloaded) {
        throw new Error('Chart Hands is unloaded.');
    }
    if (!d3Lib) {
        d3Lib = await import('d3');
        if (plugin.unloaded) {
            throw new Error('Chart Hands is unloaded.');
        }
    }
    if (typeof window.d3 === 'undefined') {
        window.d3 = d3Lib;
    }
    return d3Lib;
};
const loadPlotly = async (plugin) => {
    if (plugin.unloaded) {
        throw new Error('Chart Hands is unloaded.');
    }
    if (!Plotly) {
        const loaded = await import('plotly.js-dist-min');
        Plotly = loaded.default || loaded;
        if (plugin.unloaded) {
            throw new Error('Chart Hands is unloaded.');
        }
        window.Plotly = Plotly;
    }
    if (typeof Plotly.newPlot !== 'function') {
        throw new Error('Plotly.js loaded, but Plotly.newPlot is unavailable.');
    }
    return Plotly;
};

/*! *****************************************************************************
Copyright (c) Microsoft Corporation.

Permission to use, copy, modify, and/or distribute this software for any
purpose with or without fee is hereby granted.

THE SOFTWARE IS PROVIDED "AS IS" AND THE AUTHOR DISCLAIMS ALL WARRANTIES WITH
REGARD TO THIS SOFTWARE INCLUDING ALL IMPLIED WARRANTIES OF MERCHANTABILITY
AND FITNESS. IN NO EVENT SHALL THE AUTHOR BE LIABLE FOR ANY SPECIAL, DIRECT,
INDIRECT, OR CONSEQUENTIAL DAMAGES OR ANY DAMAGES WHATSOEVER RESULTING FROM
LOSS OF USE, DATA OR PROFITS, WHETHER IN AN ACTION OF CONTRACT, NEGLIGENCE OR
OTHER TORTIOUS ACTION, ARISING OUT OF OR IN CONNECTION WITH THE USE OR
PERFORMANCE OF THIS SOFTWARE.
***************************************************************************** */

function __awaiter(thisArg, _arguments, P, generator) {
    function adopt(value) { return value instanceof P ? value : new P(function (resolve) { resolve(value); }); }
    return new (P || (P = Promise))(function (resolve, reject) {
        function fulfilled(value) { try { step(generator.next(value)); } catch (e) { reject(e); } }
        function rejected(value) { try { step(generator["throw"](value)); } catch (e) { reject(e); } }
        function step(result) { result.done ? resolve(result.value) : adopt(result.value).then(fulfilled, rejected); }
        step((generator = generator.apply(thisArg, _arguments || [])).next());
    });
}

// Width fitting: "shrink" narrows only charts wider than the note, "fill" always uses the
// note width, "off" keeps layout.width (or Plotly's 700px default) whatever the note width.
const FIT_MODES = ['off', 'shrink', 'fill'];
const DEFAULT_SETTINGS = {
    fitWidth: 'shrink',
    keepAspectRatio: true,
    printFit: true
};
// Plotly's values for an unset layout.width / layout.height, and its minimum size.
const PLOTLY_DEFAULT_WIDTH = 700;
const PLOTLY_DEFAULT_HEIGHT = 450;
const PLOTLY_MIN_SIZE = 10;
const RESIZE_DEBOUNCE_MS = 100;
const CHART_CLASS = 'chart-hands-chart';
const PRINT_FIT_CLASS = 'chart-hands-print-fit';
const PLOTLY_STYLE_COPY_ID = 'chart-hands-copied-styles';
let settings = Object.assign({}, DEFAULT_SETTINGS);
// Weak references, so charts drawn through window.renderPlotly (which get no unload hook)
// can still be garbage collected.
const liveCharts = new Set();

const emptyFit = fit => fit === '' || (Object.prototype.toString.call(fit) === '[object Object]' && !Object.keys(fit).length);
const normalizeFit = (fit) => {
    if (fit === undefined || fit === null || emptyFit(fit)) {
        return null;
    }
    // YAML 1.1 parsers read `fit: off` as false.
    if (fit === false) {
        return 'off';
    }
    if (fit === true) {
        return 'fill';
    }
    if (typeof fit === 'string' && FIT_MODES.includes(fit.toLowerCase())) {
        return fit.toLowerCase();
    }
    throw `fit must be one of: ${FIT_MODES.join(', ')}.`;
};
// Plotly writes computed values back into the layout it is given, so every draw gets a copy.
const cloneLayout = (layout) => {
    if (!layout) {
        return {};
    }
    try {
        return structuredClone(layout);
    }
    catch {
        // Layouts built in dataviewjs may hold values structuredClone rejects, such as functions.
        return Object.assign({}, layout);
    }
};
// Returns the size to draw the chart at for the available width, or null to leave it to Plotly.
const computeFitSize = (layout, config, mode, available) => {
    // autosize or a responsive config without a width already asks for the container width.
    const autoWidth = !layout.width && (layout.autosize === true || config.responsive === true);
    const naturalWidth = layout.width || PLOTLY_DEFAULT_WIDTH;
    const naturalHeight = layout.height || PLOTLY_DEFAULT_HEIGHT;
    if (mode === 'off') {
        // Plotly would otherwise autosize to the container now that it is attached before
        // drawing; keep the fixed size charts had before width fitting existed.
        return autoWidth ? null : { width: naturalWidth, height: naturalHeight };
    }
    if (!(available > 0)) {
        return null;
    }
    const width = (mode === 'fill' || autoWidth) ? available : Math.min(naturalWidth, available);
    let height = naturalHeight;
    if (settings.keepAspectRatio && !autoWidth && width < naturalWidth) {
        height = naturalHeight * width / naturalWidth;
    }
    return {
        width: Math.max(PLOTLY_MIN_SIZE, Math.floor(width)),
        height: Math.max(PLOTLY_MIN_SIZE, Math.round(height))
    };
};
// Plotly adds its CSS to the main window with insertRule, but Obsidian copies only the text of
// <style> tags into other windows, including the hidden one "Export to PDF" renders in.
const ensurePlotlyStyles = (doc) => {
    if (!doc || doc === document || !doc.head) {
        return;
    }
    const rules = [];
    document.querySelectorAll('style[id^="plotly.js-style"]').forEach(style => {
        if (style.sheet) {
            Array.from(style.sheet.cssRules).forEach(rule => rules.push(rule.cssText));
        }
    });
    let copy = doc.getElementById(PLOTLY_STYLE_COPY_ID);
    if (!copy) {
        copy = doc.createElement('style');
        copy.id = PLOTLY_STYLE_COPY_ID;
        doc.head.appendChild(copy);
    }
    copy.textContent = rules.join('\n');
};
// Plotly sets the size of the SVG container and the WebGL canvases as inline styles, which a
// stylesheet can only override with !important. Writing them as var(--chart-hands-print-width,
// 700px) keeps the same size on screen, where the variable is unset, and lets the print rules
// in styles.css replace it by defining the variable. Plotly writes plain values again on every
// draw, and syncPrintBox wraps them again after it.
const wrapPrintSize = (el) => {
    ['width', 'height'].forEach(prop => {
        const value = el.style[prop];
        if (value && !value.startsWith('var(')) {
            el.style[prop] = `var(--chart-hands-print-${prop}, ${value})`;
        }
    });
};
const rerenderCharts = () => {
    liveCharts.forEach(ref => {
        const chart = ref.deref();
        if (chart) {
            chart.render().catch(error => console.error(error));
        }
        else {
            liveCharts.delete(ref);
        }
    });
};

class PlotlyChart {
    constructor(el, data, layout, config, fit) {
        this.fit = normalizeFit(fit);
        this.data = data;
        this.layout = cloneLayout(layout);
        // Plotly 4 shows an "Upload to Cloud" button by default; keep it hidden unless asked for.
        this.config = Object.assign({ showSendToCloud: false }, config);
        this.gd = el.ownerDocument.createElement('div');
        this.gd.className = CHART_CLASS;
        el.appendChild(this.gd);
        this.lastWidth = 0;
        this.resizeTimer = null;
        this.observer = null;
        this.stopWatchingWindow = null;
        this.syncPrintBox = this.syncPrintBox.bind(this);
        this.afterPlot = this.afterPlot.bind(this);
        const placeTitle = titlePlacer(this.layout);
        const placeCaptions = captionsPlacer(this.layout);
        const isLive = () => !this.destroyed;
        this.captions = captionPlacer(async () => {
            const titlePlaced = await placeTitle(Plotly, this.gd, isLive);
            const captionsPlaced = await placeCaptions(Plotly, this.gd, isLive);
            return titlePlaced && captionsPlaced;
        });
        this.ref = new WeakRef(this);
        liveCharts.add(this.ref);
        this.observe();
    }
    get mode() {
        return this.fit || settings.fitWidth;
    }
    render() {
        const gd = this.gd;
        const layout = cloneLayout(this.layout);
        if (this.destroyed) {
            return Promise.resolve(gd);
        }
        this.lastWidth = gd.clientWidth;
        const size = computeFitSize(this.layout, this.config, this.mode, this.lastWidth);
        if (size) {
            Object.assign(layout, size);
        }
        return new Promise(resolve => resolve(Plotly.newPlot(gd, this.data, layout, this.config)))
            .then(async () => {
                if (this.destroyed) {
                    // The chart was destroyed while newPlot was running: release what it just made.
                    Plotly.purge(gd);
                    return gd;
                }
                try {
                    const axes = droppedLabelAxes(gd, this.layout);
                    if (axes.length && typeof Plotly.relayout === 'function') {
                        const update = {};
                        for (const axis of axes) {
                            update[`${axis}.type`] = 'category';
                        }
                        await Plotly.relayout(gd, update);
                    }
                }
                catch (error) {
                    console.error(error);
                }
                if (this.destroyed) {
                    Plotly.purge(gd);
                    return gd;
                }
                // newPlot drops earlier listeners, so this is attached again on every draw.
                gd.on('plotly_afterplot', this.afterPlot);
                await this.placeCaptions();
                if (this.destroyed) return gd;
                this.syncPrintBox();
                ensurePlotlyStyles(gd.ownerDocument);
                return gd;
            }, error => {
                // A draw that fails after destroy may still have made something: release it too.
                if (this.destroyed) {
                    try {
                        Plotly.purge(gd);
                    }
                    catch (purgeError) {
                        console.error(purgeError);
                    }
                }
                throw error;
            });
    }
    async placeCaptions() {
        if (this.destroyed) return;
        try {
            await this.captions.run();
        }
        catch (error) { console.error(error); }
    }
    afterPlot() {
        if (this.destroyed) return;
        this.syncPrintBox();
        void this.placeCaptions().then(() => { if (!this.destroyed) this.syncPrintBox(); });
    }
    // Refit after the note's width changed (pane resize, sidebar toggle, ...).
    update() {
        if (this.destroyed) {
            return;
        }
        const gd = this.gd;
        const width = gd.clientWidth;
        // Live Preview can draw a detached block before its title and caption can be measured.
        if (width && gd._fullLayout && this.captions.pending) {
            void this.placeCaptions().then(() => { if (!this.destroyed) this.syncPrintBox(); });
        }
        if (!width || width === this.lastWidth || !gd._fullLayout) {
            return;
        }
        this.lastWidth = width;
        const size = computeFitSize(this.layout, this.config, this.mode, width);
        if (size && (size.width !== gd._fullLayout.width || size.height !== gd._fullLayout.height)) {
            Plotly.relayout(gd, size).catch(error => console.error(error));
        }
    }
    scheduleUpdate() {
        window.clearTimeout(this.resizeTimer);
        // Fit at once when the chart first gets a width, debounce while a pane is being dragged.
        this.resizeTimer = window.setTimeout(() => this.update(), this.lastWidth ? RESIZE_DEBOUNCE_MS : 0);
    }
    observe() {
        const watch = (win) => {
            if (this.observer) {
                this.observer.disconnect();
            }
            const Observer = (win && win.ResizeObserver) || ResizeObserver;
            this.observer = new Observer(() => this.scheduleUpdate());
            this.observer.observe(this.gd);
        };
        watch(this.gd.win);
        // A note can be moved into a popout window; the observer and Plotly's CSS must follow it.
        if (typeof this.gd.onWindowMigrated === 'function') {
            this.stopWatchingWindow = this.gd.onWindowMigrated(win => {
                watch(win);
                ensurePlotlyStyles(win.document);
            });
        }
    }
    // Give each SVG layer a viewBox equal to its drawn size. That changes nothing on screen, but
    // lets styles.css scale the chart down to the page width when printing instead of clipping it.
    syncPrintBox() {
        const gd = this.gd;
        const fullLayout = gd._fullLayout;
        if (!fullLayout) {
            return;
        }
        const { width, height } = fullLayout;
        gd.style.setProperty('--chart-hands-width', `${width}px`);
        gd.style.setProperty('--chart-hands-aspect', `${width} / ${height}`);
        gd.querySelectorAll('.svg-container > .main-svg').forEach(svg => {
            svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
        });
        gd.querySelectorAll('.svg-container, .svg-container .gl-canvas').forEach(wrapPrintSize);
        gd.classList.toggle(PRINT_FIT_CLASS, settings.printFit);
    }
    destroy() {
        if (this.destroyed) {
            return;
        }
        this.destroyed = true;
        liveCharts.delete(this.ref);
        window.clearTimeout(this.resizeTimer);
        if (this.observer) {
            this.observer.disconnect();
        }
        if (typeof this.stopWatchingWindow === 'function') {
            this.stopWatchingWindow();
        }
        try {
            Plotly.purge(this.gd);
        }
        finally {
            this.gd.remove?.();
        }
    }
}

// Render children are wired up here, outside the plugin's onload, so their hooks never close over
// the plugin. Obsidian can keep an unloaded child for a while; once it is unloaded its hook is
// deleted, so that child no longer reaches this bundle.
const trackRenderChild = (children, child, onunload) => {
    child.onunload = () => {
        children.delete(child);
        try {
            onunload();
        }
        finally {
            delete child.onunload;
        }
    };
    children.add(child);
};
const releaseRenderChildren = (children) => {
    for (const child of [...children]) {
        try {
            child.unload();
            // A child that was never loaded does not run its hook when unloaded, so it is run here:
            // the block must still be cancelled. The hook deletes itself, so it never runs twice.
            if (Object.prototype.hasOwnProperty.call(child, 'onunload')) {
                child.onunload();
            }
        }
        catch (error) {
            console.error(error);
        }
        delete child.onunload;
    }
    children.clear();
};
// Lets a static render stop on either the caller's signal or the plugin unloading. Unlike
// AbortSignal.any (Chromium 116+), this also runs on older Obsidian builds, and dispose() removes
// the listeners so a long-lived caller signal does not collect them.
const linkSignals = (signals) => {
    const controller = new AbortController();
    const cleanups = [];
    for (const signal of signals) {
        if (signal.aborted) {
            controller.abort(signal.reason);
            break;
        }
        const onAbort = () => controller.abort(signal.reason);
        signal.addEventListener('abort', onAbort, { once: true });
        cleanups.push(() => signal.removeEventListener('abort', onAbort));
    }
    return { signal: controller.signal, dispose: () => cleanups.forEach(cleanup => cleanup()) };
};

const showError = (el, error, lines = []) => {
    const doc = el.ownerDocument || document;
    let errorDiv = doc.createElement('div');
    errorDiv.textContent = (getLocale() === 'ko' ? '차트를 표시할 수 없습니다: ' : "Couldn't render plot:") + error;
    el.appendChild(errorDiv);
    lines.forEach(line => {
        const hintDiv = doc.createElement('div');
        hintDiv.textContent = line;
        errorDiv.appendChild(hintDiv);
    });
};
// YAML forbids tabs as indentation, but the New Plotly chart template up to 0.9.6 (and
// obsidian-plotly's) indented with them. Such a block is read again with each leading tab as
// two spaces, so charts already in notes keep drawing.
const parseChartYaml = (content) => {
    try {
        return obsidian.parseYaml(content);
    }
    catch (error) {
        if (!/^ *\t/m.test(content)) {
            throw error;
        }
        return obsidian.parseYaml(content.replace(/^[ \t]+/gm, indent => indent.replace(/\t/g, '  ')));
    }
};
const preprocessor = (content, el, ctx, children) => {
    let json;
    let cancelled = false;
    try {
        json = parseChartYaml(content);
    }
    catch (error) {
        const locale = getLocale();
        const hints = syntaxHints(content, locale);
        showError(el, error, hints.map(hint => locale === 'ko' ? `${hint.line}행: ${hint.message}` : `Line ${hint.line}: ${hint.message}`));
        return;
    }
    try {
        validate(json, el);
        const chart = new PlotlyChart(el, json.data, json.layout, json.config, json.fit);
        const child = new obsidian.MarkdownRenderChild(el);
        trackRenderChild(children, child, () => { cancelled = true; chart.destroy(); });
        ctx.addChild(child);
        // Obsidian waits for this promise before "Export to PDF" prints the page.
        return chart.render().catch(error => { if (!cancelled) showError(el, error); });
    }
    catch (error) {
        showError(el, error);
    }
};
const allowValues = ["data", "layout", "config", "fit"];
const validate = (json, el) => {
    if (!json) {
        throw getLocale() === 'ko' ? '이 블록에 유효한 JSON이 있어야 합니다.' : "There should be a valid JSON in this block.";
    }
    Object.keys(json).forEach(key => {
        if (!allowValues.contains(key)) {
            throw getLocale() === 'ko' ? '사용할 수 있는 키는 data, layout, config, fit뿐입니다.' : "The only valid keys are data, layout, config and fit.";
        }
    });
};
// Exposed as window.renderPlotly for dataviewjs. Each call adds a chart to el; the optional
// fit argument overrides the plugin setting. Resolves with the chart div, like Plotly.newPlot.
const renderPlotly = (el, data, layout, config, fit) => {
    return new PlotlyChart(el, data, layout, config, fit).render();
};

const basicPlotlyChart = [
    '```plotly',
    'data:',
    '  - x: [0, 1, 2]',
    '    y: [0, 1, 0]',
    '```'
].join('\n');
const NEW_PLOTLY_CHART_NAME = () => getLocale() === 'ko' ? '새 Plotly 차트' : "New Plotly chart";
const INSERT_PLOTLY_CHART_NAME = () => getLocale() === 'ko' ? 'Plotly 차트 삽입' : 'Insert Plotly chart';
// Ensure fenced blocks start on their own line and stay separated from surrounding paragraphs or headings.
const insertChartBlock = (editor, block) => {
    const doc = typeof editor.getDoc === 'function' ? editor.getDoc() : editor;
    const cursor = doc.getCursor();
    const hasPos = cursor && typeof cursor.line === 'number';
    const line = hasPos ? cursor.line : 0;
    const ch = hasPos && typeof cursor.ch === 'number' ? cursor.ch : 0;
    const getLine = typeof editor.getLine === 'function' ? n => editor.getLine(n) : typeof doc.getLine === 'function' ? n => doc.getLine(n) : null;
    const lineCount = typeof editor.lineCount === 'function' ? editor.lineCount() : typeof doc.lineCount === 'function' ? doc.lineCount() : 0;
    const lineText = getLine ? getLine(line) : '';
    const nextLineText = getLine && line + 1 < lineCount ? getLine(line + 1) : undefined;
    const insertion = blockInsertion(block, lineText, ch, nextLineText);
    doc.replaceRange(insertion, cursor);
    const setCursor = typeof editor.setCursor === 'function' ? pos => editor.setCursor(pos) : typeof doc.setCursor === 'function' ? pos => doc.setCursor(pos) : null;
    if (setCursor && hasPos) {
        const prefixLines = insertion.startsWith('\n\n') ? 2 : 0;
        const lines = block.split('\n');
        const dataIndex = lines.findIndex((text, index) => index > 0 && /x\s*:/.test(text));
        if (dataIndex !== -1) {
            setCursor({ line: line + prefixLines + dataIndex, ch: lines[dataIndex].length });
        }
    }
};
const newPlotlyChart = (editor) => {
    insertChartBlock(editor, basicPlotlyChart);
};
const dataviewjsPlotlyChart = [
    '```dataviewjs',
    '// Load the bundled libraries before using D3 or Plotly directly.',
    'const { d3 } = await window.loadPlotlyLibraries();',
    '',
    '//Replace this block with any example from plotly.com',
    '//NOTE: `Plotly.newPlot` won\'t work here, use `window.renderPlotly` instead',
    'var data = [',
    '{x:[0,1,2,3,4,5,6,7,8,9],y:[4,4,2,2,3,3,2,2,4,4]},',
    '{x:[0,1,2,3,4,5,6,7,8,9],y:[3,3,1,1,2,2,1,1,3,3]}',
    '];',
    'var layout = {};',
    'var config = {};',
    '',
    'window.renderPlotly(this.container, data, layout, config)',
    '```'
].join('\n');
const NEW_PLOTLY_CHART_BY_DATAVIEWJS_NAME = () => getLocale() === 'ko' ? '새 Plotly 차트 (Dataviewjs)' : "New Plotly chart (Dataviewjs)";
const isDataviewEnabled = (app) => {
    const plugins = app?.plugins;
    if (!plugins) return false;
    try {
        if (typeof plugins.enabledPlugins?.has === 'function') {
            return plugins.enabledPlugins.has('dataview');
        }
    }
    catch { /* Fall back to loaded plugin instances when enabledPlugins is inaccessible. */ }
    return Boolean(plugins.plugins?.dataview);
};
const dataviewGuideStatus = (app, locale) => {
    const enabled = isDataviewEnabled(app);
    let javascript = null;
    try {
        const setting = app?.plugins?.plugins?.dataview?.settings?.enableDataviewJs;
        if (typeof setting === 'boolean') javascript = setting;
    }
    catch { /* The plugin may be reloading when the guide is called. */ }
    const ko = locale === 'ko';
    const state = ko ? ['꺼짐', '켜짐'] : ['off', 'on'];
    const queries = javascript === null ? (ko ? '확인할 수 없음' : 'unknown') : state[Number(javascript)];
    const effect = !enabled || javascript === false
        ? (ko ? ' — dataviewjs 블록은 코드로만 보입니다.' : ' — dataviewjs blocks appear as code.')
        : '';
    const line = ko
        ? `지금 상태: Dataview ${state[Number(enabled)]} · JavaScript 쿼리 ${queries}${effect}`
        : `Current status: Dataview ${state[Number(enabled)]} · JavaScript queries ${queries}${effect}`;
    return { status: { enabled, javascript }, line };
};
const newPlotlyChartByDataviewjs = (editor, app) => {
    insertChartBlock(editor, dataviewjsPlotlyChart);
    if (!isDataviewEnabled(app)) {
        new obsidian.Notice(getLocale() === 'ko' ? '이 블록은 Dataview 플러그인이 켜져 있어야 그려집니다. 지금은 코드만 보입니다.' : 'This block renders only when the Dataview plugin is enabled. For now it shows as code.');
    }
};
// Agent facade (agentinterop v1). An agent host discovers this object on the plugin instance under
// AGENT_CAPABILITY_PROVIDER and calls describe()/callTool(). It knows nothing about any particular
// host. The tools only inspect chart definitions: they never draw into a note or change a file.
const AGENT_CAPABILITY_PROVIDER = Symbol.for('dev.agentinterop.capability-provider');
const PROVIDERS_CHANGED_EVENT = 'agentinterop:providers-changed';
const AGENT_MAX_RESULT_CHARS = 8000;
const DATA_MAX_RESULT_CHARS = 16000;
const AGENT_PAGE_CHARS = 6000;
const AGENT_MAX_CHARTS = 20;
const AGENT_MAX_PROBLEMS = 12;
// Notes are .md, like most of a vault, so no tool is in the core group: a host shows them
// only when the request mentions one of these.
const AGENT_KEYWORDS = ['plotly', 'chart', 'graph', 'plot', 'visuali', 'diagram', 'histogram', 'heatmap', 'treemap', 'sankey', 'dashboard',
    '차트', '그래프', '도표', '시각화', '파이', '막대', '분포', '히트맵', '산점도', '대시보드'];
// Keep EDA discovery focused on analysis and relevant charts: inheriting every chart keyword
// exceeds Verbex's 32-keyword descriptor limit and hides all tools from the provider.
const EDA_KEYWORDS = [
    'eda', 'data', 'csv', 'statistics', 'correlation', 'dataset', 'aggregate',
    '데이터', '분석', '통계', '집계', '합계', '평균', '상관', '분포', '추이', '인사이트', '계산', '누계',
    'chart', 'graph', 'plot', 'visuali', 'histogram', 'heatmap', 'dashboard',
    '차트', '그래프', '시각화', '히트맵', '산점도', '대시보드'
];
const agentMeta = (effect, maxResultChars = AGENT_MAX_RESULT_CHARS) => ({
    'dev.agentinterop/effect': effect,
    'dev.agentinterop/group': 'chart',
    'dev.agentinterop/resourceTypes': ['.md'],
    'dev.agentinterop/keywords': AGENT_KEYWORDS,
    'dev.agentinterop/maxResultChars': maxResultChars
});
const edaMeta = () => ({ ...agentMeta('read', DATA_MAX_RESULT_CHARS), 'dev.agentinterop/group': 'data', 'dev.agentinterop/resourceTypes': ['.csv'], 'dev.agentinterop/keywords': EDA_KEYWORDS });
const GUIDE_TOPIC_NAMES = Object.keys(GUIDE_TOPICS);
// Both readings side by side: with one of them alone, models took "from 2025" for the year 2025, or the other way round.
const filterOpDescription = locale => locale === 'ko' ? 'prefix "2025" = 2025년만. gte "2025-01" = 2025년부터 끝까지.' : 'prefix "2025" = 2025 only. gte "2025-01" = from 2025 to the end.';
// The definitions go to the model with every request, so they keep each argument's name and only the words needed to choose it.
// The limits of the values are checked where the arguments are read, with a message that says what to change.
const PATH_TEXT = 'Vault-relative path of a CSV or a Markdown note with a table.';
const TABLE_TEXT = 'Markdown note: which table, default 1.';
const FILTER_OPS = ['eq', 'ne', 'gt', 'gte', 'lt', 'lte', 'prefix', 'contains'];
const filterSchema = (description, opDescription) => ({
    type: 'array', ...(description ? { description } : {}), items: {
        type: 'object', additionalProperties: false, required: ['column', 'op', 'value'], properties: {
            column: { type: 'string' }, op: { type: 'string', ...(opDescription ? { description: opDescription } : {}), enum: FILTER_OPS }, value: { type: 'string' }
        }
    }
});
const periodSchema = (required, description) => ({
    type: 'object', additionalProperties: false, required, ...(description ? { description } : {}),
    properties: { column: { type: 'string' }, base: { type: 'string' }, target: { type: 'string' } }
});
const highlightSchema = description => ({
    type: 'object', additionalProperties: false, ...(description ? { description } : {}),
    properties: { labels: { type: 'array', items: { type: 'string' } }, top: { type: 'integer' }, bottom: { type: 'integer' }, below_target: { type: 'boolean' }, above_target: { type: 'boolean' } }
});
const joinSchema = locale => ({
    type: 'object', additionalProperties: false, required: ['path', 'on'],
    description: locale === 'ko'
        ? '다른 CSV나 노트 표의 열을 키가 같은 행에 붙입니다. 예: {"path":"b.csv","on":"연월","columns":["가격"]}.'
        : 'Adds columns of another CSV or note table to the rows with the same key. Example: {"path":"b.csv","on":"month","columns":["price"]}.',
    properties: {
        path: { type: 'string' }, table: { type: 'integer' }, on: { type: 'string' },
        right_on: { type: 'string', description: locale === 'ko' ? '붙이는 표의 키 열(이름이 다를 때).' : 'Key column of the joined table, if named differently.' },
        columns: { type: 'array', items: { type: 'string' } },
        filter: filterSchema(locale === 'ko' ? '붙이는 표에서 키마다 한 행만 남길 조건.' : 'Leaves one row per key in the joined table.')
    }
});
const createAgentTools = (locale) => {
const period = locale === 'en' ? 'year_month' : '연월';
const comparePeriodDescription = locale === 'ko'
    ? 'base·target: 기간 값, 범위("2025-01~2025-10"), 월별 행의 "2025".'
    : 'base, target: a period, a range ("2025-01~2025-10") or "2025" over monthly rows.';
const tools = [
    {
        name: 'eda_profile', title: 'Profile a CSV dataset',
        description: 'Read a vault CSV and infer columns, missing rates, distinct counts, frequent values and numeric descriptive statistics. Blank or whitespace-only cells are missing; a numeric column needs every nonblank value to be a number in one unit (1,234, 12%, ₩5, △5 negative; a unitless 0 takes the column unit). Returns ten columns per page. CSV must have unique headers and at most 100000 rows, 100 columns and 5 MiB. Does not modify files or load Plotly.',
        inputSchema: { type: 'object', additionalProperties: false, required: ['path'], properties: {
            path: { type: 'string', description: PATH_TEXT },
            table: { type: 'integer', description: TABLE_TEXT },
            from: { type: 'integer', minimum: 1, description: '1-based first column of this page; defaults to 1. When more columns remain, the result gives nextFrom: call again with from set to it.' }
        } }, annotations: { readOnlyHint: true }, _meta: edaMeta()
    },
    {
        name: 'eda_analyze', title: 'Analyze a CSV dataset',
        description: `summary: stats and shares for 1–20 numeric columns, ranked by function when they share a unit; with by (a category column), the function's value for each column in each group, ranked within each group (e.g. mean rating per respondent type). aggregate groups by columns[0], reduces columns[1] (sum, mean, count, min, max, median); count may omit columns[1]. For mean/min/max/median overall reduces all matching rows. Sort label or original for change from the previous group. pivot: [x, series, value?]; count may omit value and returns shares and ranks within each series. states: [group, period, state] shows how each group's category changed across periods. rows: paginated cells and row numbers. check: finds the values of a document, slide or web page (written) that differ from this data. Period filter: {"column":"${period}","op":"gte","value":"2025-01"}.`,
        inputSchema: { type: 'object', additionalProperties: false, required: ['path', 'analysis'], properties: {
            path: { type: 'string', description: PATH_TEXT },
            table: { type: 'integer', description: TABLE_TEXT },
            join: joinSchema(locale),
            analysis: { type: 'object', additionalProperties: false, required: ['columns'], properties: {
                type: { type: 'string', enum: ANALYSIS_TYPES, description: locale === 'ko' ? 'compare: 두 기간(period)을 견줍니다. 열은 [그룹, 값], 또는 그룹마다 따로 있는 값 열들. period가 없으면 [그룹, 값, 기준값]. states: [집단, 기간, 상태]. check: [키, 값…]과 written. histogram: 열 하나. correlation: 열 둘.' : 'compare: two periods (period) side by side; columns [group, value], or the value columns when each group is its own column. Without period, [group, value, reference]. states: [group, period, state]. check: [key, value…] with written. histogram: one column. correlation: two.' },
                columns: { type: 'array', items: { type: 'string' } },
                by: { type: 'string', description: 'summary only: category column; ranks the listed columns within each group.' },
                filter: filterSchema('All must hold; several eq on one column, or one contains "A|B", pick any of those values. summary: column "*" tests each of columns on its own, e.g. to leave out a no-answer code.', filterOpDescription(locale)),
                period: periodSchema(['column', 'base', 'target'], comparePeriodDescription),
                rank_by: { type: 'string', enum: ['difference', 'rate', 'ratio'], description: 'compare: what to rank by; not with sort label or original.' },
                method: { type: 'string', enum: ['pearson'] },
                bins: { type: 'integer', description: 'histogram, default 10.' },
                function: { type: 'string', enum: AGGREGATE_FUNCTIONS, description: 'aggregate or pivot reducer; in summary, the value that ranks and charts the columns.' },
                sort: { type: 'string', enum: AGGREGATE_SORTS, description: 'aggregate, compare: desc (default), asc, label, original (keeps the given order, e.g. stages). rows: only with sort_by, asc (default) or desc.' },
                sort_by: { type: 'string', description: 'rows: column to sort by.' },
                limit: { type: 'integer', description: 'aggregate: default 60, maximum 100 groups. rows: default 50, maximum 100. states: default 20, maximum 50 groups.' },
                offset: { type: 'integer', description: 'rows, states: rows or groups to skip.' },
                written: { type: 'array', description: 'check only. The values as they stand in the document, one array per row in the order of columns; columns[0] is the key (period, item). "" for a cell that is not written.', items: { type: 'array', items: { type: 'string' } } }
            } }
        } }, annotations: { readOnlyHint: true }, _meta: edaMeta()
    },

    {
        name: 'check_chart',
        title: 'Check a Plotly chart',
        description: 'Check plotly YAML/JSON syntax, top-level keys and Plotly attributes. Reports problems and optional presentation advice. Call before writing a hand-edited block.',
        inputSchema: {
            type: 'object',
            additionalProperties: false,
            required: ['source'],
            properties: {
                source: { type: 'string', minLength: 1, maxLength: 20000, description: 'The content that goes inside a plotly code block, with or without the plotly fence lines: YAML with data: and layout: each starting its own line (use \\n in this string), or one JSON object such as {"data":[…],"layout":{…}}. Do not join keys with commas on one line.' }
            }
        },
        annotations: { readOnlyHint: true },
        _meta: agentMeta('pure')
    },
    {
        name: 'read_charts',
        title: 'Read the charts in a note',
        description: 'List and check the plotly and chart-hands-static blocks in a note, with line ranges and, for plotly, rebuild arguments. To verify numbers against source data, pass chart and compare; do not compare by eye. Dataviewjs charts are counted. Up to 20 per page.',
        inputSchema: {
            type: 'object',
            additionalProperties: false,
            required: ['path'],
            properties: {
                path: { type: 'string', description: 'Vault-relative path of a Markdown note.' },
                from: { type: 'integer', description: 'First chart to list, default 1.' },
                chart: { type: 'integer', minimum: 1, description: '1-based chart number.' },
                compare: { type: 'object', additionalProperties: false, required: ['path', 'labels'], description: 'With chart, compare raw values to a CSV or Markdown table.', properties: {
                    path: { type: 'string', description: 'Vault-relative data path.' },
                    table: { type: 'integer', description: 'Markdown table number, default 1.' },
                    labels: { type: 'string', description: 'Label column.' },
                    columns: { type: 'array', minItems: 1, items: { type: 'string' }, description: 'Numeric columns in trace order. Omit only for unique trace-name matches.' },
                    tolerance: { type: 'number', minimum: 0, description: 'Absolute tolerance, default 0.' }
                } }
            }
        },
        annotations: { readOnlyHint: true },
        _meta: agentMeta('read')
    },
    {
        name: 'get_chart_guide',
        title: 'Plotly chart writing guide',
        description: 'Plotly authoring guide. Use basics for syntax, report for facts and export, and dataviewjs for live charts.',
        inputSchema: {
            type: 'object',
            additionalProperties: false,
            properties: {
                topic: { type: 'string', enum: GUIDE_TOPIC_NAMES, description: 'Guide topic. Defaults to basics.' }
            }
        },
        annotations: { readOnlyHint: true },
        _meta: agentMeta('pure')
    },
    {
        name: 'build_chart',
        title: 'Build a Plotly chart block',
        description: (locale === 'ko'
            ? 'CSV의 값을 그릴 때는 값을 옮겨 적지 말고, source에 path와 labels(범주·기간 열 이름)와 필요한 filter·sort·limit을, series[]에 column을 준다. 예: {"type":"line","source":{"path":"a.csv","labels":"연월","filter":[{"column":"품목","op":"eq","value":"DRAM"}]},"series":[{"column":"수출액"}]}. '
            : 'To plot values from a CSV, do not copy the numbers: put path, labels (the name of the category or period column) and any filter, sort or limit inside source, and column in series[]. Example: {"type":"line","source":{"path":"a.csv","labels":"month","filter":[{"column":"item","op":"eq","value":"DRAM"}]},"series":[{"column":"sales"}]}. ')
            + 'Build a plotly block and check it against Plotly\'s schema. Raw sources read 1–200 rows after filtering and sorting. Blanks are gaps. Insert reportSnippet or block with host editing tools; in a note an agent will export to HWPX, insert staticBlock instead (it also renders in notes; create_deck takes it as slides[].chart).',
        inputSchema: {
            type: 'object',
            additionalProperties: false,
            properties: {
                type: { type: 'string', enum: CHART_TYPE_NAMES, description: locale === 'ko' ? 'source.analysis가 있으면 생략할 수 있습니다(eda_analyze의 chartArgs와 같은 유형).' : 'May be omitted with source.analysis (the type in the chartArgs of eda_analyze).' },
                from_chart: { type: 'object', additionalProperties: false, required: ['path', 'chart'], description: 'Edit an existing chart using style, target, title or caption.', properties: {
                    path: { type: 'string', description: 'Vault-relative note path.' },
                    chart: { type: 'integer', minimum: 1, description: '1-based chart number.' }
                } },
                title: { type: 'string', maxLength: 200 },
                title_from: { type: 'string', enum: ['facts'], description: 'facts: use the returned titleDraft as the chart title.' },
                source: { type: 'object', additionalProperties: false, required: ['path'], properties: {
                    path: { type: 'string', description: PATH_TEXT },
                    table: { type: 'integer', description: TABLE_TEXT },
                    join: joinSchema(locale),
                    analysis: { type: 'object', additionalProperties: false, required: ['columns'], description: locale === 'ko' ? 'eda_analyze가 준 chartArgs를 그대로 쓰세요. series[].column은 결과 필드입니다. aggregate·summary·pivot: value(값·건수), share(비율; aggregate는 합계·건수, pivot은 건수일 때. by와 indicator에는 없음). by나 pivot [가로축, 계열, 값?]이면 계열은 하나만 줍니다. compare: base와 target(두 기간의 값), difference, rate, value, reference, ratio, base_share, target_share, share_change.' : 'Use the chartArgs of eda_analyze as they are. series[].column is a result field. aggregate, summary, pivot: value (value or count), share (aggregate: of sums and counts, pivot: of counts; not with by or an indicator); with by or pivot [x, series, value?] give one series. compare: base and target (the values of both periods), difference, rate, value, reference, ratio, base_share, target_share, share_change.', properties: {
                        type: { type: 'string', enum: CHART_ANALYSIS_TYPES }, columns: { type: 'array', items: { type: 'string' } }, by: { type: 'string' }, filter: filterSchema(),
                        function: { type: 'string', enum: AGGREGATE_FUNCTIONS }, sort: { type: 'string', enum: AGGREGATE_SORTS }, limit: { type: 'integer' },
                        period: periodSchema(['column', 'base', 'target']), rank_by: { type: 'string', enum: ['difference', 'rate', 'ratio'] }
                    } },
                    labels: { type: 'string', description: 'Category column, or point names for scatter and bubble.' },
                    x: { type: 'string', description: 'scatter, bubble only: the x column (y: series[].column, point names: source.labels). No top-level x.' },
                    filter: filterSchema(undefined, filterOpDescription(locale)),
                    sort: { type: 'object', additionalProperties: false, required: ['column'], properties: { column: { type: 'string' }, order: { type: 'string', enum: ['desc', 'asc'], description: 'Default desc for numbers, asc for periods. desc with limit takes the latest periods.' } } },
                    limit: { type: 'integer', description: 'Rows kept after filter and sort.' }
                } },
                labels: { type: 'array', items: { type: 'string', maxLength: 100 }, description: 'Without source: category, stage, slice or node names, heatmap columns or radar axes.' },
                parents: { type: 'array', items: { type: 'string' }, description: 'treemap, sunburst: the parent of each label, "" at the top.' },
                measure: { type: 'array', items: { type: 'string', enum: ['relative', 'total', 'absolute'] }, description: 'waterfall, per label: absolute (a starting level), relative (a change, the default) or total (the level reached so far, whatever value is given).' },
                series: {
                    type: 'array',
                    minItems: 1,
                    maxItems: 12,
                    description: 'What to draw. With source: one entry per column, [{"column":"…"}].',
                    items: {
                        type: 'object',
                        additionalProperties: false,
                        properties: {
                            column: { type: 'string', description: 'Only with source: a numeric column, or a result field of analysis.' },
                            sizeColumn: { type: 'string', description: 'bubble with source: size column.' },
                            name: { type: 'string', maxLength: 100 },
                            values: { type: 'array', items: { type: 'number' }, description: 'Only without source: per label or x; raw for histogram, box, violin. Indicator: [value, reference?].' },
                            x: { type: 'array', items: { type: 'number' }, description: 'scatter, bubble: the x value of each point; y goes in values.' },
                            size: { type: 'array', items: { type: 'number' }, description: 'bubble: the size of each point.' },
                            text: { type: 'array', items: { type: 'string' }, description: 'scatter, bubble: the name of each point.' },
                            kind: { type: 'string', enum: ['bar', 'line', 'area'], description: 'combo: default bar for the first series, line for the others.' },
                            secondary: { type: 'boolean', description: 'Right-hand axis, for a different unit.' }
                        }
                    }
                },
                x_title: { type: 'string', maxLength: 100, description: 'Include the unit.' },
                y_title: { type: 'string', maxLength: 100, description: 'Include the unit.' },
                y2_title: { type: 'string', maxLength: 100, description: 'Right-hand axis. Include the unit.' },
                stacked: { type: 'boolean', description: 'Stack the bar, area or histogram series. A pivot share then adds up to 100% within each bar.' },
                bins: { type: 'integer', description: 'histogram.' },
                range_slider: { type: 'boolean', description: 'A slider under a long x axis.' },
                style: { type: 'string', enum: ['clean', 'plain', 'report', 'print', 'slides'] },
                gauge: { type: 'boolean', description: 'Same as type gauge.' },
                target: { type: 'object', additionalProperties: false, required: ['value'], description: 'Indicator reference or axis target line.', properties: { value: { type: 'number' }, label: { type: 'string', maxLength: 100 }, series: { type: 'integer', minimum: 0 } } },
                highlight: highlightSchema('Bars to color: labels (names on the axis; the column names when one row is drawn), a rank or a side of the target.'),
                unit: { type: 'string', maxLength: 12 },
                caption: { type: 'string', maxLength: 200, description: 'Source line below the chart.' }
            }
        },
        annotations: { readOnlyHint: true },
        _meta: { ...agentMeta('read', DATA_MAX_RESULT_CHARS), 'dev.agentinterop/resourceTypes': ['.csv'] }
    },
    {
        name: 'suggest_chart',
        title: 'Suggest chart types for a dataset',
        description: 'Suggest chart types for a goal from the data\'s shape: trend, compare, rank, share, distribution, relationship, target, change or matrix. Reads a vault CSV or Markdown table, classifies columns (period, category, numeric with unit), and returns up to three candidates with reasons, cautions and arguments for build_chart. needs lists missing inputs such as a target value or the periods to compare.',
        inputSchema: {
            type: 'object',
            additionalProperties: false,
            required: ['path'],
            properties: {
                path: { type: 'string', description: PATH_TEXT },
                table: { type: 'integer', description: TABLE_TEXT },
                goal: { type: 'string', enum: SUGGEST_GOALS, description: 'Charting goal. Optional when request states one.' },
                request: { type: 'string', maxLength: 500, description: 'The user\'s words: goal, periods, target value and highlight are read from them.' },
                label: { type: 'string', description: 'Category or period column.' },
                values: { type: 'array', items: { type: 'string' }, description: 'Numeric columns.' },
                reference: { type: 'string', description: 'target goal: column to compare with.' },
                top: { type: 'integer', description: 'rank goal, default 10.' },
                filter: filterSchema(),
                period: periodSchema(['base', 'target'], 'change or compare goal.'),
                target_value: { type: 'number', description: 'Value of the target line.' },
                highlight: highlightSchema()
            }
        },
        annotations: { readOnlyHint: true },
        _meta: edaMeta()
    }
];
if (locale === 'en') {
    const translations = {
        '차트': 'chart', '그래프': 'graph', '도표': 'diagram', '시각화': 'visualization', '파이': 'pie', '막대': 'bar',
        '분포': 'distribution', '히트맵': 'heatmap', '산점도': 'scatterplot', '대시보드': 'dashboard',
        '데이터': 'data', '분석': 'analysis', '통계': 'statistics', '집계': 'aggregate', '합계': 'sum',
        '평균': 'average', '상관': 'correlation', '추이': 'trend', '인사이트': 'insight', '계산': 'calculation', '누계': 'cumulative'
    };
    for (const tool of tools) {
        tool._meta['dev.agentinterop/keywords'] = [...new Set(tool._meta['dev.agentinterop/keywords'].map(keyword => translations[keyword] || keyword))];
    }
}
return tools;
};
const AGENT_INSTRUCTIONS = 'For CSV or Markdown-table data use eda_profile for schema, units and missingness, then eda_analyze: summary for one overall total or average of a column (with filter for a period), summary with by to compare several columns across groups, aggregate for one value per group (shares, top groups), compare for two periods or a value against its plan, pivot count [answer, group] for shares and ranks per group, states [group, period, state] for each group\'s stage changes over periods, histogram, Pearson correlation, rows; quote its computed numbers instead of doing arithmetic yourself. Use filter to select rows and rows to inspect paginated cells. Column meanings and units are not in the CSV: before reading values as amounts or ratios, check the notes the host lists as mentioning the file. Interpret excluded rows and undefined correlations. A chart is a plotly fenced block of YAML or JSON with only data, layout, config and fit as top-level keys. Quote colours ("#2563EB") and date-like strings; use no functions or variables. Write titles as objects: title: {text: "..."}. suggest_chart picks chart types for the question from the data; for a report chart call get_chart_guide report. Use Plotly\'s advanced types (heatmap, box, violin, treemap, sunburst, sankey, waterfall, funnel, candlestick, polar, contour, 3D, maps, subplots); call get_chart_guide when unsure. For values from a vault CSV, use build_chart with source; never copy the numbers by hand. Write a block yourself only for types build_chart lacks. build_chart checks the blocks it builds; run check_chart on any block you write or edit yourself, and fix every problem it reports; advice items are optional notes. Insert the block with the host\'s note-editing tools: none of these tools edits a note or draws a chart. read_charts lists and checks the chart blocks already in a note. The check verifies the definition against Plotly\'s rules, not its appearance on screen.';
const DATA_RESULT_CHARS = 15000;
const PROFILE_RESULT_CHARS = 9000;
const resultLength = (content, structuredContent) => [...content.map(item => item.text), JSON.stringify(structuredContent)].join('\n').length;

function countPivotLines(result, locale) {
    const ko = locale === 'ko';
    const { labels, series } = result.chart;
    const lines = series.slice(0, 8).map(({ name, values, ranks, shares, total }) => {
        const ordered = rankOrder(ranks).filter(i => values[i] > 0);
        const shown = ordered.filter(i => ranks[i] <= 3).slice(0, 5);
        const lastRank = ranks[shown.at(-1)];
        const omittedTies = ordered.slice(shown.length).filter(i => ranks[i] === lastRank).length;
        const items = shown.map((i, j) => {
            const separator = j === 0 ? '' : ranks[i] === ranks[shown[j - 1]] ? ' · ' : ', ';
            const percent = pivotSharePercent(shares[i]);
            return separator + (ko ? `${ranks[i]}위 ${labels[i]} ${values[i]}건(${percent}%)` : `#${ranks[i]} ${labels[i]} ${values[i]} (${percent}%)`);
        }).join('');
        return (ko ? `${name}(${total}행): ` : `${name} (${total} rows): `) + items + (omittedTies
            ? ko ? ` 외 공동 ${omittedTies}개` : ` and ${omittedTies} more tied` : '');
    });
    if (series.length > 8) lines[7] += ko ? ` · 나머지 ${series.length - 8}개 집단은 chart.series에 있습니다.` : ` · The other ${series.length - 8} groups are in chart.series.`;
    return lines;
}

class AgentToolError extends Error {
    constructor(code, message, retryable) {
        super(message);
        this.code = code;
        this.retryable = retryable === true;
    }
}
const agentClip = (value, max) => {
    const text = String(value === undefined || value === null ? '' : value).replace(/\s+/g, ' ').trim();
    return text.length <= max ? text : `${text.slice(0, max - 1)}…`;
};
const TRACE_LENGTH_KEYS = ['x', 'y', 'z', 'values', 'labels', 'r', 'theta', 'a', 'lat', 'lon', 'locations', 'open', 'dimensions'];
const describeTrace = (trace) => {
    if (!trace || typeof trace !== 'object' || Array.isArray(trace)) {
        return '(not an object)';
    }
    const type = typeof trace.type === 'string' ? trace.type : 'scatter';
    const key = TRACE_LENGTH_KEYS.find(name => Array.isArray(trace[name]));
    const name = typeof trace.name === 'string' && trace.name ? ` "${agentClip(trace.name, 30)}"` : '';
    return `${type}${name}${key ? ` ${trace[key].length} points` : ''}`;
};
const REMOVED_TRACE_TYPES = {
    scattermapbox: 'scattermap', choroplethmapbox: 'choroplethmap', densitymapbox: 'densitymap', heatmapgl: 'heatmap', pointcloud: 'scattergl'
};
const sameLength = (arrays) => arrays.every(array => Array.isArray(array) && array.length === arrays[0].length);
// Data shapes that the advanced trace types need and Plotly.validate does not check.
const lintTrace = (trace, where, add) => {
    const type = trace.type;
    if (Object.prototype.hasOwnProperty.call(REMOVED_TRACE_TYPES, type)) {
        add(`${where}: type ${type} does not exist in this Plotly version; use ${REMOVED_TRACE_TYPES[type]}${type.endsWith('mapbox') ? ' with layout.map instead of layout.mapbox' : ''}.`);
    }
    if ((type === 'treemap' || type === 'sunburst' || type === 'icicle') && !trace.ids) {
        if (!Array.isArray(trace.labels) || !Array.isArray(trace.parents) || trace.labels.length !== trace.parents.length) {
            add(`${where}: a ${type} needs labels and parents arrays of the same length ("" for a top-level item).`);
        }
        else if (trace.parents.some(parent => parent !== '' && !trace.labels.includes(parent))) {
            add(`${where}: every parent must be one of the labels or "".`);
        }
    }
    if (type === 'sankey') {
        const link = trace.link || {};
        const nodes = trace.node && Array.isArray(trace.node.label) ? trace.node.label.length : 0;
        if (!sameLength([link.source, link.target, link.value])) {
            add(`${where}: a sankey needs link.source, link.target and link.value arrays of the same length.`);
        }
        else if (nodes && [...link.source, ...link.target].some(node => !Number.isInteger(node) || node < 0 || node >= nodes)) {
            add(`${where}: link.source and link.target must be 0-based indexes into node.label (0 to ${nodes - 1}).`);
        }
    }
    if ((type === 'candlestick' || type === 'ohlc') && !sameLength([trace.open, trace.high, trace.low, trace.close])) {
        add(`${where}: a ${type} needs open, high, low and close arrays of the same length.`);
    }
    if (type === 'waterfall' && Array.isArray(trace.measure)) {
        const values = trace.orientation === 'h' ? trace.x : trace.y;
        if (Array.isArray(values) && values.length !== trace.measure.length) {
            add(`${where}: measure has ${trace.measure.length} items but there are ${values.length} values.`);
        }
    }
    if (['heatmap', 'contour', 'surface'].includes(type) && Array.isArray(trace.z) && trace.z.length && !Array.isArray(trace.z[0])
        && (type === 'surface' || !Array.isArray(trace.x) || !Array.isArray(trace.y))) {
        add(`${where}: z must be a list of rows (a list of lists).`);
    }
};
// Mistakes that parse fine but draw nothing useful, found from the source text and parsed value.
const LINT_MAX_FINDINGS = 8;
const UNQUOTED_HEX = /(?::|-|\[|,)\s*#[0-9a-fA-F]{3,8}\s*(?:[,\]}]|$)/;
const sourceLines = function* (source) {
    let scalarIndent = null;
    for (const [index, line] of source.split(/\r?\n/).entries()) {
        if (!line.trim()) continue;
        const indent = /^ */.exec(line)[0].length;
        if (scalarIndent !== null && indent > scalarIndent) continue;
        scalarIndent = null;
        yield { line, number: index + 1 };
        const block = /^( *)(?:- +)*(?:[^#]+?: +)?[|>](?:[1-9][+-]?|[+-][1-9]?)? *(?:#.*)?$/.exec(line);
        if (block) scalarIndent = /^(?: *- +)* */.exec(line)[0].length;
    }
};
const unquotedColor = line => {
    const match = UNQUOTED_HEX.exec(line);
    if (!match) return false;
    const hash = match.index + match[0].indexOf('#');
    let quote = '';
    for (let i = 0; i < hash; i++) {
        const char = line[i];
        if (quote === '"' && char === '\\') i++;
        else if (quote && char === quote) quote = '';
        else if (!quote && (char === '"' || char === "'")) quote = char;
        else if (!quote && char === '#' && (i === 0 || /\s/.test(line[i - 1]))) return false;
    }
    return !quote;
};
const syntaxHints = (source, locale) => {
    const hints = [];
    const lines = source.split(/\r\n|\r|\n/);
    const candidates = [];
    lines.forEach((line, index) => {
        const match = /(?:^\s*-\s+|:\s+)(['"])/.exec(line);
        if (!match) return;
        const opening = match[1];
        const start = match.index + match[0].length;
        const end = line.search(/\s*$/) - 1;
        if (end < start || line[end] !== (opening === "'" ? '"' : "'")) return;
        for (let i = start; i < end; i++) {
            if (line[i] !== opening) continue;
            if (opening === "'" && line[i + 1] === "'") { i++; continue; }
            if (opening === '"') {
                let slashes = 0;
                for (let j = i - 1; j >= start && line[j] === '\\'; j--) slashes++;
                if (slashes % 2) continue;
            }
            return;
        }
        candidates.push({ index, end, opening });
    });
    if (candidates.length) {
        const corrected = lines.slice();
        for (const { index, end, opening } of candidates) corrected[index] = corrected[index].slice(0, end) + opening + corrected[index].slice(end + 1);
        try {
            parseChartYaml(corrected.join('\n'));
            for (const { index, opening } of candidates) {
                const fixed = agentClip(corrected[index].trim(), 160);
                hints.push({ line: index + 1, code: 'QUOTE_MISMATCH', message: opening === "'"
                    ? (locale === 'ko' ? `작은따옴표(')로 연 값을 큰따옴표(")로 닫았습니다. 같은 따옴표로 닫으세요: ${fixed}` : `A value opened with a single quote (') ends with a double quote ("). Close it with the same quote: ${fixed}`)
                    : (locale === 'ko' ? `큰따옴표(")로 연 값을 작은따옴표(')로 닫았습니다. 같은 따옴표로 닫으세요: ${fixed}` : `A value opened with a double quote (") ends with a single quote ('). Close it with the same quote: ${fixed}`) });
            }
        }
        catch { /* A partial repair is not a reliable hint. */ }
    }
    for (const { line, number } of sourceLines(source)) {
        const key = /^(?:"([^"]+)" *:|'([^']+)' *:(?=\s|$)|([\p{L}_][\p{L}\p{N}_. -]*) *:(?=\s|$))/u.exec(line)?.slice(1).find(Boolean)?.trim();
        const hint = (code, ko, en) => hints.push({ line: number, code, message: locale === 'ko' ? ko : en });
        if (unquotedColor(line)) hint('UNQUOTED_HEX', '색상값을 따옴표로 감싸세요.', 'Quote the color value.');
        if (hints.length < LINT_MAX_FINDINGS && key && !allowValues.includes(key)) {
            hint('UNKNOWN_TOP_LEVEL_KEY', '최상위 키는 data, layout, config, fit만 쓸 수 있습니다.', 'Top-level keys must be data, layout, config or fit.');
        }
        if (hints.length < LINT_MAX_FINDINGS && /^ *\t/.test(line)) hint('TAB_INDENT', '들여쓰기에 탭 대신 공백을 쓰세요.', 'Indent with spaces instead of tabs.');
        if (hints.length >= LINT_MAX_FINDINGS) break;
    }
    return hints;
};
const looksLikeScript = (text) => /\$\{|=>|^\s*function\b/.test(text);
const lintChart = (source, json, problems) => {
    const findings = [];
    const add = (message) => {
        if (findings.length < LINT_MAX_FINDINGS) {
            findings.push(message);
        }
    };
    for (const { line, number } of sourceLines(source)) {
        if (unquotedColor(line)) add(`Line ${number}: unquoted colour. YAML reads # as a comment, so the value becomes null. Write it in quotes, e.g. color: "#2563EB".`);
    }
    const hexFound = findings.length > 0;
    const walk = (value, path, depth) => {
        if (depth > 12 || findings.length >= LINT_MAX_FINDINGS) {
            return;
        }
        if (value instanceof Date) {
            add(`${path} is a Date value. Quote date-like strings so they stay strings.`);
        }
        else if (typeof value === 'string') {
            if (looksLikeScript(value)) {
                add(`${path} looks like JavaScript. Only static values are allowed.`);
            }
        }
        else if (Array.isArray(value)) {
            value.slice(0, 500).forEach((item, index) => walk(item, `${path}[${index}]`, depth + 1));
        }
        else if (value && typeof value === 'object') {
            Object.keys(value).forEach(key => {
                if (value[key] === null && /colou?r$/i.test(key) && !hexFound) {
                    add(`${path}.${key} is empty (null). Was a colour written without quotes?`);
                }
                walk(value[key], `${path}.${key}`, depth + 1);
            });
        }
    };
    walk(json, '$', 0);
    if (Array.isArray(json.data)) {
        const traces = json.data.filter(trace => trace && typeof trace === 'object');
        traces.forEach((trace, index) => {
            // With a grid z (heatmap, contour, surface) x labels the columns and y the rows.
            const grid = Array.isArray(trace.z) && Array.isArray(trace.z[0]);
            if (!grid && Array.isArray(trace.x) && Array.isArray(trace.y) && trace.x.length !== trace.y.length) {
                add(`Trace ${index + 1}: x has ${trace.x.length} points but y has ${trace.y.length}.`);
            }
            if (trace.type === 'pie' && (!Array.isArray(trace.values) || !Array.isArray(trace.labels))) {
                add(`Trace ${index + 1}: a pie needs both labels and values arrays.`);
            }
            lintTrace(trace, `Trace ${index + 1}`, add);
        });
        const layout = json.layout && typeof json.layout === 'object' ? json.layout : null;
        if (layout) {
            Object.keys(layout).filter(key => key === 'title' || /^(?:[xy]axis\d*|scene\d*|polar\d*|ternary\d*)$/.test(key)).forEach(key => {
                const owner = key === 'title' ? layout : layout[key];
                if (owner && typeof owner.title === 'string') {
                    add(`layout.${key === 'title' ? '' : `${key}.`}title is a plain string, which this Plotly version does not show. Write title: {text: "..."}.`);
                }
            });
        }
        (Array.isArray(layout?.shapes) ? layout.shapes : []).forEach((shape, index) => {
            if (!shape || typeof shape !== 'object' || shape.visible === false || shape.type !== 'line') return;
            // Plotly puts a missing pair of ends at a quarter and three quarters of the axis, so the line stops short.
            for (const [ends, other, ref] of [['x', 'y', 'xref'], ['y', 'x', 'yref']]) {
                const has = axis => [`${axis}0`, `${axis}1`].map(key => shape[key] !== undefined && shape[key] !== null);
                if (shape[`${ends}sizemode`] !== 'pixel' && !has(ends).some(Boolean) && has(other).every(Boolean)) {
                    add(`layout.shapes[${index}] has no ${ends}0 and ${ends}1, so it is drawn only over the middle half of the chart. For the full ${ends === 'x' ? 'width' : 'height'} set ${ref}: paper, ${ends}0: 0, ${ends}1: 1.`);
                }
            }
        });
        if (layout && layout.barmode && traces.length && !traces.some(trace => trace.type === 'bar' || trace.type === 'histogram')) {
            add('layout.barmode only affects bar and histogram traces, and there are none.');
        }
    }
    problems.push(...findings);
};
// Plotly.validate reports every args value of a button or slider step as reset, although Plotly
// uses those values as written.
const isMenuArgsIssue = (issue) => Boolean(issue && issue.code === 'dynamic' && Array.isArray(issue.path)
    && (issue.path[0] === 'updatemenus' || issue.path[0] === 'sliders') && issue.path[4] === 'args');
// The same rules the code block processor applies, plus Plotly's own schema check.
const analyzeChart = (source, locale = getLocale(), plotly = Plotly) => {
    const result = { problems: [], advice: [], traces: [], title: '' };
    let json;
    try {
        json = parseChartYaml(source);
    }
    catch (error) {
        result.problems.push(`Cannot parse as YAML/JSON: ${agentClip(error && error.message ? error.message : error, 300)}`);
        const hints = syntaxHints(source, locale);
        if (hints.length) result.hints = hints;
        return result;
    }
    if (!json || typeof json !== 'object' || Array.isArray(json)) {
        result.problems.push('The block content must be an object with the keys data, layout, config and fit.');
        return result;
    }
    const unknown = Object.keys(json).filter(key => !allowValues.includes(key));
    if (unknown.length) {
        result.problems.push(`Unsupported top-level keys: ${unknown.map(key => agentClip(key, 40)).join(', ')}. Only data, layout, config and fit are allowed; any other key stops the chart from drawing.${unknown.includes('frames') ? ' Animations (frames) are not available; use layout.sliders or layout.updatemenus.' : ''}`);
    }
    try { normalizeFit(json.fit); }
    catch (error) { result.problems.push(String(error)); }
    if (json.data === undefined || json.data === null) {
        result.problems.push('data is missing. Put the list of traces in data.');
    }
    else if (!Array.isArray(json.data)) {
        result.problems.push('data must be a list of traces.');
    }
    else {
        result.traces = json.data.map(describeTrace);
        if (!json.data.length) {
            result.problems.push('data is empty.');
        }
    }
    if (json.layout !== undefined && json.layout !== null && (typeof json.layout !== 'object' || Array.isArray(json.layout))) {
        result.problems.push('layout must be an object.');
    }
    else if (json.layout && json.layout.title) {
        result.title = agentClip(typeof json.layout.title === 'string' ? json.layout.title : json.layout.title.text, 80);
    }
    lintChart(source, json, result.problems);
    const toolArguments = toolArgumentHint(json, locale).trim();
    // A problem of a trace already says which values it lacks.
    if (emptyChart(json) && !result.problems.some(problem => problem.startsWith('Trace '))) result.problems.push(emptyChartMessage(json, locale));
    else if (toolArguments) result.problems.push(toolArguments);
    Object.defineProperty(result, 'data', { value: json.data });
    const validator = plotly && typeof plotly.validate === 'function' ? plotly : null;
    if (validator && Array.isArray(json.data)
        && (!json.layout || (typeof json.layout === 'object' && !Array.isArray(json.layout)))) {
        try {
            // Plotly.validate returns undefined when there is nothing to report.
            const issues = (validator.validate(json.data, json.layout || {}) || []).filter(issue => !isMenuArgsIssue(issue));
            issues.forEach(issue => result.problems.push(agentClip(issue && issue.msg ? issue.msg : issue, 300)));
        }
        catch (error) {
            result.problems.push(`Plotly check failed: ${agentClip(error && error.message ? error.message : error, 200)}`);
        }
    }
    result.advice = adviseChart(json, locale);
    if (emptyFit(json.fit)) result.advice.unshift(locale === 'ko' ? '빈 fit을 지우세요.' : 'Remove the empty fit value.');
    return result;
};
const unequalPeriodLines = ({ unequalPeriods } = {}, locale) => {
    if (!unequalPeriods) return [];
    const { note, suggested } = unequalPeriods;
    return [locale === 'ko'
        ? `⚠ 두 기간의 길이가 다릅니다. ${note}${suggested ? ' 길이가 다른 채로 나온 증감률은 같은 기간 비교가 아닙니다.' : ''}`
        : `⚠ The two periods differ in length. ${note}${suggested ? ' Rates computed over unequal lengths are not a same-period comparison.' : ''}`];
};
const stripPlotlyFence = (source) => {
    const raw = String(source);
    const lines = splitLines(raw).map(line => line.text);
    let start = 0, end = lines.length - 1;
    while (start <= end && !lines[start].trim()) start++;
    while (end >= start && !lines[end].trim()) end--;
    if (start >= end) return raw;
    const open = fenceOpen(lines[start]);
    if (!open || (open.info.split(/\s/)[0] || '').toLowerCase() !== 'plotly') return raw;
    if (!fenceClose(lines[end], open.fence)) return raw;
    return lines.slice(start + 1, end).join('\n');
};
const problemLines = (problems) => {
    const lines = problems.slice(0, AGENT_MAX_PROBLEMS).map(problem => `  - ${problem}`);
    if (problems.length > AGENT_MAX_PROBLEMS) {
        lines.push(`  - … ${problems.length - AGENT_MAX_PROBLEMS} more problems`);
    }
    return lines;
};
const hintLines = (chart, locale) => (chart.hints ?? []).map(
    ({ line, message }) => locale === 'ko' ? `  - ${line}줄: ${message}` : `  - Line ${line}: ${message}`
);
const adviceLines = (advice, locale) => advice.length
    ? [
        locale === 'ko'
            ? '참고(사용자에게 알릴 선택 사항입니다. 차트는 완성됐으니 이것만을 위해 다시 만들거나 다시 검사하지 마세요):'
            : 'Advice (optional notes for the user; the chart is complete — do not rebuild or re-check just to clear them):',
        ...advice.map(item => `  - ${item}`)
    ]
    : [];
const PROVENANCE_PREFIX = '# chart-hands source:';
const extractProvenance = (source) => {
    const first = String(source).split(/\r?\n/).find(line => line.trim() !== '');
    if (!first) return '';
    const trimmed = first.trim();
    return trimmed.startsWith(PROVENANCE_PREFIX) ? trimmed.slice(PROVENANCE_PREFIX.length).trim() : '';
};
const extractStaticCaption = (source) => {
    if (typeof source !== 'string' || source.length > 200000) return '';
    try {
        const parsed = JSON.parse(source);
        if (isRecord(parsed) && typeof parsed.caption === 'string') {
            return agentClip(parsed.caption, 200);
        }
    }
    catch { /* Ignore invalid JSON when reading a static block caption. */ }
    return '';
};
const analyzeStaticChart = (source, locale = getLocale()) => {
    try {
        const definition = parseStaticChart(source, { encodeText: false, locale });
        const title = definition.layout?.title
            ? agentClip(typeof definition.layout.title === 'string' ? definition.layout.title : definition.layout.title.text, 80)
            : '';
        return {
            problems: [],
            advice: [],
            traces: Array.isArray(definition.data) ? definition.data.map(describeTrace) : [],
            title
        };
    }
    catch {
        return { problems: [invalidStaticChartMessage(locale, source)], advice: [], traces: [], title: '' };
    }
};
// Fenced blocks whose language is "plotly" or "chart-hands-static", with the 1-based line range of the fence.
const findChartBlocks = (markdown) => {
    const lines = splitLines(markdown).map(line => line.text);
    const charts = [];
    let dataview = 0;
    for (let index = 0; index < lines.length; index++) {
        const open = fenceOpen(lines[index]);
        if (!open) {
            continue;
        }
        const fence = open.fence;
        const language = (open.info.split(/\s/)[0] || '').toLowerCase();
        const body = [];
        const startLine = index + 1;
        let closed = false;
        for (index++; index < lines.length; index++) {
            if (fenceClose(lines[index], fence)) {
                closed = true;
                break;
            }
            body.push(lines[index]);
        }
        if (language === 'plotly' || language === 'chart-hands-static') {
            const endLine = Math.min(index + 1, lines.length);
            const snippet = { startLine, endLine: closed ? snippetEndLine(lines, endLine) : endLine };
            charts.push({ language, startLine, endLine, snippet, closed, source: body.join('\n') });
        }
        else if (language === 'dataviewjs' && body.some(line => line.includes('renderPlotly'))) {
            dataview++;
        }
    }
    return { charts, dataview };
};
const normalizeAgentPath = (value) => {
    const raw = typeof value === 'string' ? value.trim().replace(/\\/g, '/') : '';
    const parts = raw.split('/');
    if (!raw || /^(?:[A-Za-z]:|\/)/.test(raw) || [...raw].some(char => char.charCodeAt(0) < 32) || parts.includes('..')) {
        throw new AgentToolError('INVALID_ARGUMENT', 'path must be a vault-relative path.', true);
    }
    const path = parts.filter(part => part && part !== '.').join('/');
    if (!path) throw new AgentToolError('INVALID_ARGUMENT', 'path must be a vault-relative path.', true);
    return path;
};
const chartResource = (path, paths) => {
    const evidence = [...new Set(paths)].filter(source => source !== path);
    return {
        'dev.agentinterop/resource': { path, ...(evidence.length ? { paths: evidence } : {}) },
        ...(evidence.length ? { 'dev.agentinterop/evidencePaths': evidence } : {})
    };
};
const sourceEvidence = source => [source.path, ...(source.join ? [source.join.path] : [])];
const rebuildTooLong = locale => locale === 'ko'
    ? '다시 만들기 정보가 길어 차트에 넣지 못했습니다. 자료가 바뀌면 build_chart를 새로 부르세요.'
    : 'The rebuild information was too long to store in the chart. If the data changes, call build_chart again.';
const joinResultLine = (info, locale) => {
    const ko = locale === 'ko';
    const key = info.right_on && info.right_on !== info.on ? `${info.on} = ${info.right_on}` : info.on;
    const path = info.path + (info.table ? ` ${ko ? '표' : 'table'} ${info.table}` : '');
    const line = ko
        ? `이어 붙임: ${path}를 ${key}로 이어 ${info.rows}행 중 ${info.matchedRows}행이 맞았습니다. 붙은 열: ${info.columns.join(', ') || '(없음)'}.`
        : `Joined: ${path} by ${key}; ${info.matchedRows} of ${info.rows} rows matched. Added columns: ${info.columns.join(', ') || '(none)'}.`;
    if (!info.unmatched.count && !info.unmatchedJoined.count) return line;
    const side = ({ count, keys }) => {
        if (!count) return ko ? '0행' : '0 rows';
        const extra = count - keys.length;
        const values = keys.map(key => key.trim() ? key : (ko ? '(빈 키)' : '(blank key)')).join(', ');
        const more = extra ? (ko ? ` 외 ${extra}개` : ` and ${extra} more`) : '';
        return ko ? `${count}행(${values}${more})` : `${count} ${count === 1 ? 'row' : 'rows'} (${values}${more})`;
    };
    return (line + (ko ? ` 짝이 없는 키: 이 표 ${side(info.unmatched)}, 붙인 표 ${side(info.unmatchedJoined)}.`
        : ` Keys without a partner: this table ${side(info.unmatched)}, joined table ${side(info.unmatchedJoined)}.`)).replace(/\p{Cc}/gu, ' ');
};
const comparisonSummary = (traces, locale) => {
    const points = traces.reduce((sum, trace) => sum + trace.compared, 0);
    const differences = traces.reduce((sum, trace) => sum + trace.mismatchCount, 0);
    const chartOnly = traces.reduce((sum, trace) => sum + trace.chartOnly.count, 0);
    const dataOnly = traces.reduce((sum, trace) => sum + trace.dataOnly.count, 0);
    const sample = traces.find(trace => trace.mismatches.length)?.mismatches[0];
    const preview = sample ? (locale === 'ko'
        ? `: ${agentClip(sample.label, 100)} 차트 ${sample.chart}, 자료 ${sample.data}`
        : `: ${agentClip(sample.label, 100)} chart ${sample.chart}, data ${sample.data}`) : '';
    return locale === 'ko'
        ? `${traces.length}계열 · 비교 ${points}점 · 다른 값 ${differences}개${preview} · 차트에만 ${chartOnly}개 · 자료에만 ${dataOnly}개`
        : `${traces.length} trace(s) · ${points} compared · ${differences} different${preview} · ${chartOnly} chart-only · ${dataOnly} data-only`;
};
const factsFromDefinition = (definition, target, rebuild, targetUnit = '', beforeLimit, averaged = ['mean', 'median'].includes(rebuild?.source.analysis?.function), full = false) => definition.data.flatMap((trace, index) => {
    const type = trace.type === 'bar' && trace.orientation === 'h' ? 'barh' : trace.type ?? 'scatter';
    let [labels, values] = tracePoints(trace);
    if (['histogram', 'box', 'violin'].includes(type)) values = trace.y ?? trace.x;
    if (type === 'indicator') values = [trace.value, ...(Number.isFinite(trace.delta?.reference) ? [trace.delta.reference] : [])];
    if (type === 'heatmap' && Array.isArray(trace.z) && trace.z.length && trace.z.every(row => Array.isArray(row) && row.every(v => v === null || Number.isFinite(v)))) {
        const columns = Array.isArray(trace.x) && trace.x.length === trace.z[0].length ? trace.x : trace.z[0].map((_, i) => i);
        return [{ trace: index + 1, ...chartFacts({ type, labels: columns, series: trace.z.map((row, i) => ({ values: row, name: trace.y?.[i] })) }) }];
    }
    if (trace.z !== undefined || type === 'heatmap') return [];
    if (!Array.isArray(values) || !values.some(Number.isFinite) || !values.every(value => value === null || Number.isFinite(value))) return [];
    const points = type === 'scatter' && Array.isArray(trace.x) && trace.x.length === values.length && trace.x.every(Number.isFinite);
    const factType = type === 'scatter' && !points ? 'line' : type;
    if (!Array.isArray(labels) || labels.length !== values.length) labels = values.map((_, i) => String(i + 1));
    // Each trace is read alone, so the title of its own value axis stands for both sides.
    const axis = type === 'barh' ? trace.xaxis ?? 'x' : trace.yaxis ?? 'y';
    const args = { type: factType, labels, series: [{ values, name: trace.name, ...(points ? { x: trace.x } : {}) }],
        [type === 'barh' ? 'x_title' : 'y_title']: titleText(definition.layout?.[`${axis[0]}axis${axis.slice(1)}`]?.title) };
    if (target && index === (target.series ?? 0)) {
        args.target = { ...target, series: 0 };
        if (targetUnit) args.unit = targetUnit;
    }
    const analysis = rebuild?.source.analysis;
    const reversed = type === 'barh' && Boolean(rebuild?.source.sort || analysis && analysis.sort !== 'original');
    if (reversed) {
        args.labels = [...labels].reverse();
        args.series[0].values = [...values].reverse();
    }
    const meta = rebuild ? {
        labelColumn: analysis?.type === 'summary' ? (analysis.columns?.length === 1 ? analysis.by : '')
            : rebuild.source.labels ?? analysis?.columns?.[0] ?? (points ? undefined : rebuild.source.x),
        beforeLimit,
        valueSorted: ['compare', 'aggregate', 'summary'].includes(analysis?.type) && !['label', 'original'].includes(analysis.sort)
            || rebuild.source.sort !== undefined && rebuild.source.sort.column !== (rebuild.source.labels ?? rebuild.source.x)
    } : undefined;
    if (args.target && !points && !['indicator', 'histogram', 'box', 'violin'].includes(factType)) {
        const axis = trace.yaxis ?? 'y';
        const sameAxis = definition.data.flatMap((other, i) => {
            if (trace === other || (other.yaxis ?? 'y') !== axis) return [];
            const [labels, values] = tracePoints(other);
            // The rows of a sorted horizontal chart are stored from the bottom up, in every trace alike.
            const read = list => reversed && Array.isArray(list) ? [...list].reverse() : list;
            return Array.isArray(values) ? [{ name: other.name, labels: read(labels), values: read(values), quantity: readQuantity(i) }] : [];
        });
        function readQuantity(i) {
            const field = rebuild?.series[analysis?.type === 'pivot' ? 0 : i]?.column;
            if (analysis?.type === 'compare') return ['rate', 'ratio', 'difference', 'share_change', 'base_share', 'target_share'].includes(field)
                ? field === 'share_change' ? 'difference' : field : 'value';
            return analysis && field === 'share' ? 'share' : 'value';
        }
        args.series[0].quantity = readQuantity(index);
        args.calculatedValues = Boolean(analysis) && (averaged || !full);
        args.averaged = averaged;
        const displays = chartDisplay({ ...args, series: [...args.series, ...sameAxis] });
        args.stacked = definition.layout?.barmode === 'stack' || trace.stackgroup !== undefined;
        const others = target.series !== undefined ? [] : sameAxis.flatMap((other, i) => Array.isArray(other.labels) && other.labels.length === other.values.length ? [{ ...other, strings: displays[i + 1].strings }] : []);
        return [{ trace: index + 1, ...chartFacts(args, { ...meta, displays, sameAxis: others, shared: sameAxis.length > 0 }) }];
    }
    return [{ trace: index + 1, ...chartFacts(args, meta) }];
});
const factTitle = draft => {
    if (!draft) return undefined;
    const title = draft.replace(/\p{Cc}/gu, ' ');
    return title.length > 200 ? `${title.slice(0, 199)}…` : title;
};
const createAgentProvider = (plugin, locale = getLocale(), { now = () => new Date() } = {}) => {
    const chartIds = plugin.chartIds ?? createChartIds();
    const descriptor = {
        provider: {
            id: plugin.manifest.id,
            name: plugin.manifest.name,
            version: plugin.manifest.version,
            description: 'Analyze CSV data and build, check and read Plotly charts'
        },
        instructions: AGENT_INSTRUCTIONS,
        tools: createAgentTools(locale)
    };
    let disposed = false;
    const csvCandidates = (path, sameFolderOnly = false) => {
        const folder = path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '';
        const files = (plugin.app.vault.getFiles?.() ?? []).filter(f => f.extension?.toLowerCase() === 'csv');
        const nearby = files.filter(f => (f.path.includes('/') ? f.path.slice(0, f.path.lastIndexOf('/')) : '') === folder);
        const stem = path.split('/').pop().replace(/\.[^.]*$/, '').normalize('NFC').toLowerCase();
        const parts = [...new Set(Array.from({ length: Math.max(0, stem.length - 2) }, (_, i) => stem.slice(i, i + 3)))];
        const score = f => {
            const name = f.path.split('/').pop().replace(/\.[^.]*$/, '').normalize('NFC').toLowerCase();
            return parts.filter(part => name.includes(part)).length;
        };
        const candidates = nearby.length || sameFolderOnly ? nearby : files.filter(f => score(f) > 0);
        return candidates.map(f => ({ path: f.path, score: score(f) })).sort((a, b) => b.score - a.score || (a.path < b.path ? -1 : a.path > b.path ? 1 : 0)).slice(0, 5).map(f => f.path);
    };
    const candidateText = (paths) => locale === 'ko'
        ? ` CSV 후보: ${paths.length ? paths.join(', ') : '(없음)'}. 후보의 path로 다시 호출하세요.`
        : ` CSV candidates: ${paths.length ? paths.join(', ') : '(none)'}. Call again with a candidate path.`;
    // Files whose values a host reads with another tool. No change of the other arguments makes them a source.
    const notASource = (ext) => {
        if (ext === 'base') return new AgentToolError('UNSUPPORTED_FORMAT', locale === 'ko' ? 'Bases 파일(.base)은 Chart Hands가 읽는 자료가 아닙니다. 호스트의 render_base로 Base를 렌더링하고(그룹 합계는 summaries로), 그 수를 labels와 series 값으로 넘기세요.' : "Bases files (.base) are not a data source for Chart Hands. Render the Base with the host's render_base (with summaries for group totals), then pass the numbers as labels and series values.", false);
        if (['xlsx', 'xlsm', 'xls', 'ods'].includes(ext)) return new AgentToolError('UNSUPPORTED_FORMAT', locale === 'ko' ? `엑셀 파일(.${ext})은 Chart Hands가 읽는 자료가 아닙니다. 엑셀을 읽는 도구로 필요한 시트의 값을 읽거나 집계한 뒤, 그 수를 build_chart의 labels와 series 값으로 넘기세요.` : `Excel files (.${ext}) are not a data source for Chart Hands. Read or aggregate the sheet you need with a tool that reads workbooks, then pass the numbers to build_chart as labels and series values.`, false);
        return null;
    };
    // Checked before the arguments are: an argument error that quotes the workbook path back sent models round in circles.
    const refuseSourcePaths = (name, args) => {
        const paths = [['', args.source?.path], ['join.path: ', args.source?.join?.path], ['join.path: ', args.join?.path], ['', args.compare?.path]];
        if (['eda_profile', 'eda_analyze', 'suggest_chart'].includes(name)) paths.push(['', args.path]);
        for (const [where, path] of paths) {
            const refused = typeof path === 'string' ? notASource((/\.([^./\\]+)$/.exec(path.trim())?.[1] ?? '').toLowerCase()) : null;
            if (refused) throw where ? new AgentToolError(refused.code, where + refused.message, refused.retryable) : refused;
        }
    };
    const readDataset = async (rawPath, table, allowOverflow = false) => {
        let path = normalizeAgentPath(rawPath);
        const vault = plugin.app.vault;
        let file = vault.getAbstractFileByPath(path);
        if (!path.includes('/')) {
            const folded = path.normalize('NFC').toLowerCase();
            const matches = (vault.getFiles?.() ?? []).filter(item => item.path.split('/').at(-1).normalize('NFC').toLowerCase() === folded);
            if (matches.length > 1) throw new AgentToolError('NOT_FOUND', `File name is ambiguous: ${path}.` + candidateText(matches.map(item => item.path).sort().slice(0, 5)), true);
            if (matches.length === 1 && file?.path !== matches[0].path) file = matches[0];
        }
        if (!file || !file.extension) throw new AgentToolError('NOT_FOUND', `File not found in the vault: ${path}` + candidateText(csvCandidates(path)), true);
        path = file.path;
        const ext = file.extension.toLowerCase();
        try {
            const refused = notASource(ext);
            if (refused) throw refused;
            if (!['csv', 'md'].includes(ext)) {
                const candidates = csvCandidates(path, true);
                throw new AgentToolError('UNSUPPORTED_FORMAT', (locale === 'ko' ? 'CSV 파일(.csv) 또는 표가 있는 Markdown 노트(.md)만 분석할 수 있습니다.' : 'Only CSV files (.csv) or Markdown notes (.md) containing tables can be analyzed.') + (locale === 'ko' ? ` 이 폴더의 CSV(같은 자료일 때만 쓰세요): ${candidates.length ? candidates.join(', ') : '(없음)'}.` : ` CSV files in this folder (use one only if it holds the same data): ${candidates.length ? candidates.join(', ') : '(none)'}.`), true);
            }
            if (ext === 'csv' && table !== undefined && table !== 1) throw new AgentToolError('INVALID_ARGUMENT', locale === 'ko' ? 'table은 Markdown 노트(.md)에만 씁니다.' : 'table is only for Markdown notes (.md).', true);
            if (file.stat && file.stat.size > 5 * 1024 * 1024) throw new AgentToolError('INVALID_ARGUMENT', ext === 'csv' ? 'CSV must be at most 5 MiB.' : 'Markdown must be at most 5 MiB.', true);
            const text = await plugin.app.vault.cachedRead(file);
            if (ext === 'md' && text.length > 5 * 1024 * 1024) throw new Error('Markdown must be at most 5 MiB.');
            const dataset = ext === 'csv' ? parseDataset(text) : tableDataset(text, table, locale);
            if (!allowOverflow && dataset.overflow) {
                const { line, expected, actual } = dataset.overflow;
                throw new Error(locale === 'ko'
                    ? `표 ${dataset.table.index}의 ${line}줄에 칸이 ${actual}개인데 머리글은 ${expected}열입니다. 넘친 칸의 값이 빠지므로 계산하지 않았습니다. 칸 안의 | 는 \\| 로 적거나 열을 맞춘 뒤 다시 부르세요.`
                    : `Line ${line} of table ${dataset.table.index} has ${actual} cells but the header has ${expected} columns. Nothing was calculated because the extra cells would be dropped. Escape | inside a cell as \\| or fix the columns, then call again.`);
            }
            return { path, dataset };
        }
        catch (error) {
            const toolError = error instanceof AgentToolError ? error : new AgentToolError('INVALID_ARGUMENT', error.message + (ext === 'md' && /no pipe tables|파이프 표가 없습니다/.test(error.message) ? candidateText(csvCandidates(path, true)) : ''), true);
            toolError.datasetPath = path;
            throw toolError;
        }
    };
    const readSource = async ({ path: rawPath, table, join }) => {
        const left = await readDataset(rawPath, table);
        if (join === undefined) return left;
        let right;
        try {
            validateJoinSpec(join, locale);
            right = await readDataset(join.path, join.table);
        }
        catch (error) {
            const toolError = new AgentToolError(error.code ?? 'INVALID_ARGUMENT',
                error instanceof AgentToolError ? `join.path: ${error.message}` : error.message, error.retryable ?? true);
            toolError.resourceMeta = chartResource(left.path, error.datasetPath ? [error.datasetPath] : []);
            throw toolError;
        }
        const resource = chartResource(left.path, [right.path]);
        try {
            const { dataset, info } = joinDatasets(left.dataset, right.dataset, join, locale, { leftPath: left.path, rightPath: right.path });
            return { path: left.path, dataset, info, resource, join: { ...join, path: right.path, ...(info.table ? { table: info.table } : {}) } };
        }
        catch (error) {
            const toolError = new AgentToolError('INVALID_ARGUMENT', error.message, true);
            toolError.resourceMeta = resource;
            throw toolError;
        }
    };
    const readNoteCharts = async rawPath => {
        const path = normalizeAgentPath(rawPath);
        const file = plugin.app.vault.getAbstractFileByPath(path);
        if (!file || typeof file.extension !== 'string') {
            throw new AgentToolError('NOT_FOUND', `Note not found in the vault: ${path}`, true);
        }
        if (file.extension.toLowerCase() !== 'md') {
            throw new AgentToolError('UNSUPPORTED_FORMAT', 'Only Markdown notes (.md) can be read.');
        }
        return { path: file.path, ...findChartBlocks(await plugin.app.vault.cachedRead(file)) };
    };
    const chartAt = (found, index) => {
        if (!Number.isInteger(index) || index < 1 || index > found.charts.length) {
            throw new AgentToolError('INVALID_ARGUMENT', locale === 'ko'
                ? `chart에 실제 차트 번호를 주세요. 차트 수 ${found.charts.length}개.`
                : `chart must identify an existing chart. The note has ${found.charts.length} chart(s).`, true);
        }
        return found.charts[index - 1];
    };
    const closedChart = block => {
        if (!block.closed) throw new AgentToolError('INVALID_ARGUMENT', locale === 'ko' ? '차트 펜스를 먼저 닫으세요.' : 'Close the chart fence first.', true);
        if (block.language === 'chart-hands-static') {
            try {
                return parseStaticChart(block.source, { encodeText: false, locale });
            }
            catch {
                throw new AgentToolError('INVALID_ARGUMENT', invalidStaticChartMessage(locale, block.source), true);
            }
        }
        try {
            const definition = parseChartYaml(block.source);
            if (isRecord(definition) && Array.isArray(definition.data) && definition.data.length && definition.data.every(isRecord)
                && (definition.layout == null || isRecord(definition.layout))
                && Object.keys(definition).every(key => allowValues.includes(key))) return definition;
        }
        catch { /* Report the repair path for any parse failure. */ }
        throw new AgentToolError('INVALID_ARGUMENT', locale === 'ko' ? '차트 정의를 읽을 수 없습니다. check_chart로 검사하세요.' : 'Cannot read the chart definition. Run check_chart.', true);
    };
    const chartValidator = async () => {
        const loaded = await plugin.ensureLibraries?.();
        return typeof Plotly?.validate === 'function' ? Plotly : typeof loaded?.validate === 'function' ? loaded : null;
    };
    const editExistingChart = async args => {
        if (Object.hasOwn(args, 'source') || Object.hasOwn(args, 'join') || Object.hasOwn(args, 'labels') || args.series?.some?.(series => series && Object.hasOwn(series, 'values'))) {
            throw new AgentToolError('INVALID_ARGUMENT', locale === 'ko'
                ? 'from_chart와 함께 source, labels, series[].values를 쓸 수 없습니다.'
                : 'from_chart cannot be combined with source, labels or series[].values.', true);
        }
        const found = await readNoteCharts(args.from_chart?.path);
        const block = chartAt(found, args.from_chart?.chart);
        if (block.language === 'chart-hands-static') {
            const chartNumber = args.from_chart.chart;
            const caption = extractStaticCaption(block.source);
            const base = locale === 'ko'
                ? `차트 ${chartNumber}(${block.startLine}-${block.endLine}줄)는 chart-hands-static 블록이라 from_chart로 고치지 않습니다. build_chart에 source와 원하는 설정을 주어 다시 만들고, 그 블록 전체를 새 staticBlock으로 바꾸세요.`
                : `Chart ${chartNumber} (lines ${block.startLine}-${block.endLine}) is a chart-hands-static block, which from_chart does not edit. Call build_chart with source and the settings you want, then replace the whole block with the new staticBlock.`;
            const suffix = caption
                ? (locale === 'ko' ? ` 블록에 적힌 출처: "${agentClip(caption, 120)}"` : ` Source written in the block: "${agentClip(caption, 120)}"`)
                : '';
            throw new AgentToolError('INVALID_ARGUMENT', base + suffix, true);
        }
        let definition = closedChart(block);
        const provenance = extractProvenance(block.source);
        const { rebuild, version } = readRebuild(block.source, normalizeAgentPath, locale, definition.data);
        const notes = [];
        let editedArgs = args, unit = rebuild?.unit ?? '';
        let replacement, units;
        const current = typeof definition.layout?.title === 'string' ? definition.layout.title : definition.layout?.title?.text;
        if (args.target !== undefined || args.style !== undefined && rebuild?.target) {
            const targetTrace = definition.data[rebuild?.target?.series ?? 0];
            const axis = rebuild?.type === 'barh' || targetTrace?.orientation === 'h' ? 'xaxis' : `yaxis${targetTrace?.yaxis === 'y2' ? '2' : ''}`;
            const axisTitle = definition.layout?.[axis]?.title;
            const axisUnit = axisTitleUnit(typeof axisTitle === 'string' ? axisTitle : axisTitle?.text);
            const titleUnits = [];
            if (rebuild?.title_from === 'facts' && typeof current === 'string') {
                const targetName = /^(?:.*(?:, | · ))?(.+?) (?:대비|미달) | (?:below|vs) (.+?)(?: · |$)/.exec(current);
                const text = targetName?.[1] ?? targetName?.[2] ?? '';
                const value = text.replace(/^(?:목표|target) /, '');
                const cell = parseCell(/\(([^()]*)\)$/.exec(value)?.[1] ?? value);
                if (cell) titleUnits.push(cell.unit);
                const gap = / 대비 (.+?)(?: · |$)|, (.+?) vs /.exec(current);
                const gapCell = gap && parseCell(gap[1] ?? gap[2]);
                if (gapCell) titleUnits.push(gapCell.unit === '%p' ? '%' : gapCell.unit);
            }
            const annotations = definition.layout?.annotations;
            units = new Set(rebuild?.unit !== undefined ? [rebuild.unit] : [axisUnit, ...titleUnits, ''].filter(value => value !== undefined));
            if (rebuild?.unit === undefined && rebuild?.target && Array.isArray(annotations)) {
                for (const annotation of annotations) {
                    const value = /^(?:목표|Target) (.+)$/.exec(annotation?.text)?.[1];
                    const cell = value ? parseCell(value) : null;
                    if (cell && cell.value === rebuild.target.value) units.add(cell.unit);
                }
            }
            replacement = findBuiltTarget(definition, rebuild, units);
            unit = replacement?.unit ?? rebuild?.unit ?? axisUnit ?? titleUnits[0] ?? '';
        }
        if (args.target !== undefined) {
            if (!replacement) notes.push(locale === 'ko' ? '옛 목표선이 남아 있을 수 있습니다.' : 'The old target line may still be present.');
            if (!rebuild && definition.data.some(trace => trace.type === 'bar' && Array.isArray(trace.marker?.color))) {
                notes.push(locale === 'ko'
                    ? '막대 강조가 이전 목표 기준일 수 있습니다. 그림을 확인하세요.'
                    : 'The bar emphasis may still follow the previous target. Check the chart.');
            }
            if (args.title === undefined && rebuild?.title_from === 'facts' && rebuild.target && Number.isFinite(args.target?.value)) {
                const several = definition.data.length > 1;
                const limitText = / · (?:전체 ([\d,]+)(?:항목|곳) 중 [\d,]+(?:항목|곳) 표시|[\d,]+ of ([\d,]+) items shown)(?:, [^·]+)?$/.exec(current);
                const beforeLimit = limitText ? Number((limitText[1] ?? limitText[2]).replace(/,/g, '')) : undefined;
                const targetFact = (target, ownUnit, averaged) => factsFromDefinition(definition, target, rebuild, ownUnit, beforeLimit, averaged)
                    .find(fact => fact.trace === (target.series ?? 0) + 1);
                // Without a function in the saved arguments the data decided between a sum and a mean.
                const reductions = rebuild.source.analysis && rebuild.source.analysis.function === undefined ? [false, true] : [undefined];
                const generated = [...new Set([unit, ...units])].flatMap(candidate => reductions.map(averaged => [candidate, averaged])).find(([candidate, averaged]) => {
                    const oldFacts = targetFact(rebuild.target, candidate, averaged);
                    return oldFacts && ['ko', 'en'].some(lang => [several, false].some(named =>
                        [titleDraft(oldFacts, lang, named), legacyTargetTitle(oldFacts, lang, named)].some(draft => draft && current === factTitle(draft))));
                });
                if (generated) {
                    unit = generated[0];
                    const nextFacts = targetFact(args.target, ...generated);
                    const title = nextFacts && factTitle(titleDraft(nextFacts, locale, several));
                    if (title) editedArgs = { ...args, title };
                    else notes.push(locale === 'ko' ? '새 목표로 제목을 만들 수 없습니다. 제목을 확인하세요.' : 'Could not generate a title for the new target. Check the title.');
                }
            }
            notes.push(locale === 'ko'
                ? '차트 아래 사실 줄은 이전 목표 기준일 수 있습니다. factLines와 대조해 고치세요.'
                : 'The fact lines below the chart may still use the previous target. Check them against factLines and update them.');
        }
        try { definition = restyleChart(definition, editedArgs, locale, { replacement, unit, previousStyle: rebuild?.style, highlight: rebuild?.highlight }); }
        catch (error) { throw new AgentToolError('INVALID_ARGUMENT', error.message, true); }
        let recipe = '';
        if (rebuild) {
            let updated = { ...rebuild };
            for (const key of ['style', 'target', 'title', 'caption']) if (args[key] !== undefined) updated[key] = args[key];
            if (args.title !== undefined) delete updated.title_from;
            try {
                const rebuildIgnored = validateBuildArgs(updated, locale);
                updated = dropIgnoredKinds(updated, rebuildIgnored);
                recipe = rebuildComment(updated, version === 'v2');
                if (!recipe) notes.push(rebuildTooLong(locale));
            }
            catch { /* The source builder cannot express every permitted edit to a Plotly definition. */ }
        }
        const body = [provenance && `${PROVENANCE_PREFIX} ${provenance}`, recipe, obsidian.stringifyYaml(definition).trimEnd()].filter(Boolean).join('\n');
        const chart = analyzeChart(body, locale, await chartValidator());
        const facts = factsFromDefinition(definition, args.target, args.target === undefined ? undefined : rebuild, unit, undefined, undefined, true);
        const ignoredArgs = Object.keys(args).filter(key => !['from_chart', 'style', 'target', 'title', 'caption'].includes(key));
        const text = [
            chart.problems.length
                ? `${chart.problems.length} problem(s) found in the built chart:`
                : locale === 'ko'
                    ? `고친 차트 블록을 만들고 검사했습니다. 노트에는 아직 적용되지 않았습니다. 노트의 ${block.startLine}~${block.endLine}줄을 block으로 바꾸세요. 편집 도구가 줄 번호를 받으면 옛 블록은 옮겨 적지 말고 줄 번호로 가리키세요.`
                    : `Built and checked the edited chart block. It is not in the note yet: replace lines ${block.startLine}–${block.endLine} of the note with block. If the editing tool takes line numbers, point at the old block by them instead of copying it.`,
            ...problemLines(chart.problems), ...hintLines(chart, locale), ...adviceLines(chart.advice, locale), ...notes
        ].join('\n');
        const result = {
            content: [{ type: 'text', text }],
            structuredContent: {
                valid: chart.problems.length === 0, problems: chart.problems.length,
                ...(chart.advice.length ? { advice: chart.advice } : {}),
                ignoredArgs, replaces: { startLine: block.startLine, endLine: block.endLine },
                staticBlockMissing: 'unsupported', facts: facts.map(publicFacts), factLines: facts.flatMap(fact => factLines(fact, locale, definition.data.length > 1)),
                block: `\`\`\`plotly\n${body}\n\`\`\``
            },
            _meta: chartResource(found.path, rebuild ? sourceEvidence(rebuild.source) : [])
        };
        if (resultLength(result.content, result.structuredContent) > DATA_RESULT_CHARS) {
            throw new AgentToolError('RESULT_TOO_LARGE', locale === 'ko' ? '차트 블록이 결과 한도를 넘습니다.' : 'The chart block exceeds the result size limit.', true);
        }
        return result;
    };
    const handlers = {
        eda_profile: async (args) => {
            const { path, dataset } = await readDataset(args.path, args.table, true);
            const from = args.from === undefined ? 1 : args.from;
            if (!Number.isInteger(from) || from < 1 || from > dataset.headers.length) throw new AgentToolError('INVALID_ARGUMENT', 'from must identify a column, starting at 1.', true);
            const result = profile(dataset, from - 1, 40);
            if (dataset.table) {
                result.table = dataset.table;
                result.rowIssueCount = dataset.irregularRows;
                result.rowIssues = dataset.rowIssues;
            }
            result.from = from;
            const joined = [];
            for (const column of result.columns.filter(({ top }) => top)) {
                const index = dataset.headers.indexOf(column.name), found = joinedItems(dataset.rows.map(row => row[index]));
                if (!found) continue;
                // The most frequent whole cells were copied into reports as the counts of the items.
                delete column.top;
                column.itemCounts = found.items;
                joined.push([column.name, joinedItemsLine(column.name, found, locale)]);
            }
            const prefix = dataset.table ? (locale === 'ko' ? `표 ${dataset.table.index}(${path}, ${dataset.table.startLine}줄)` : `Table ${dataset.table.index} in ${path} (line ${dataset.table.startLine})`) : `CSV ${path}`;
            let diagnostics = '';
            const readings = result.columns.filter(({ period, statistics }) => !period && statistics?.min > 1900 && statistics.max < 2101)
                .map(({ name }) => inspectColumn(dataset, dataset.headers.indexOf(name))).filter(({ twoReadings }) => twoReadings);
            if (result.rowIssueCount) {
                const details = result.rowIssues.map(({ line, expected, actual }) => locale === 'ko'
                    ? `${line}줄 ${actual}칸(예상 ${expected}칸)`
                    : `line ${line} has ${actual} cells (expected ${expected})`).join(', ');
                diagnostics = locale === 'ko' ? `\n열 수가 맞지 않는 행 ${result.rowIssueCount}개. ${details}.` : `\n${result.rowIssueCount} rows have a different number of cells. ${details}.`;
            }
            for (;;) {
                result.to = from + result.columns.length - 1;
                result.complete = result.to === result.columnCount;
                if (!result.complete) result.nextFrom = result.to + 1;
                const text = locale === 'ko' ? `${prefix}: ${result.rowCount}행, ${result.columnCount}열. 열 ${from}~${result.to}을 반환했습니다.` : `${prefix}: ${result.rowCount} rows, ${result.columnCount} columns. Returned columns ${from}–${result.to}.`;
                const open = readings.filter(({ name }) => result.columns.some(column => column.name === name)).slice(0, 3).map(column => `\n${twoReadingsText(column, locale)}`).join('');
                const several = joined.filter(([name]) => result.columns.some(column => column.name === name)).slice(0, 5).map(([, line]) => `\n${line}`).join('');
                const content = [{ type: 'text', text: text + diagnostics + open + several }];
                if (resultLength(content, result) <= PROFILE_RESULT_CHARS) return { content, structuredContent: result, _meta: { 'dev.agentinterop/resource': { path } } };
                const first = result.columns[0];
                if (result.columns.length > 1) result.columns.pop();
                else if (first.top?.length) {
                    first.top.pop();
                    first.topOmitted = 'too_long';
                } else throw new AgentToolError('RESULT_TOO_LARGE', locale === 'ko'
                    ? '열 하나의 프로필이 결과 크기 한도를 넘습니다.' : 'The profile for one column exceeds the result size limit.', true);
            }
        },
        eda_analyze: async (args) => {
            const { path, dataset, info, join, resource = chartResource(path, []) } = await readSource(args);
            const named = namesFromHeader(dataset.headers, { analysis: args.analysis });
            if (named) args = { ...args, ...named.given };
            const lists = splitItemLists(dataset, args.analysis?.filter);
            if (lists) args = { ...args, analysis: { ...args.analysis, filter: lists.filter } };
            let result;
            try { result = analyze(dataset, args.analysis, locale, { meanForPercent: true }); }
            catch (error) {
                const toolError = new AgentToolError('INVALID_ARGUMENT', error.message, true);
                if (info) toolError.resourceMeta = resource;
                throw toolError;
            }
            const analysis = { ...args.analysis, type: result.type, function: result.function ?? args.analysis?.function }, refusal = codesLeftRefusal(dataset, analysis, locale);
            if (refusal) throw new AgentToolError('INVALID_ARGUMENT', refusal, true);
            const source = { path, ...(dataset.table ? { table: dataset.table.index } : {}), ...(join ? { join } : {}) };
            if (dataset.table) result.table = dataset.table;
            if (info) result.join = info;
            const prefix = dataset.table ? (locale === 'ko' ? `표 ${dataset.table.index}(${path}, ${dataset.table.startLine}줄)` : `Table ${dataset.table.index} in ${path} (line ${dataset.table.startLine})`) : `CSV ${path}`;
            const selected = locale === 'ko' ? `${prefix}: ${result.type} 분석, 전체 ${result.totalRows}행 중 ${result.filteredRows ?? result.totalRows}행을 선택했습니다.` : `${prefix}: ${result.type} analysis selected ${result.filteredRows ?? result.totalRows} of ${result.totalRows} rows.`;
            const picked = rowConditions(args.analysis.filter);
            const equals = (picked ?? []).filter(({ op }) => op === 'eq').map(({ column }) => column), read = placedForAnalysis(dataset, args.analysis);
            const anyOf = new Set(equals).size < equals.length ? [locale === 'ko' ? `같은 열의 eq 여러 개는 그중 하나와 같은 행을 고릅니다: ${formatConditions(args.analysis.filter, locale)}.`
                : `Several eq on one column select rows with any of those values: ${formatConditions(args.analysis.filter, locale)}.`] : [];
            const left = codesLeftLines(dataset, analysis, locale), codes = left.length ? left : strayCodeLines(dataset, analysis, locale);
            const text = [selected, ...[named, lists].filter(Boolean).map(({ change }) => `${change[locale === 'ko' ? 'ko' : 'en']}.`), ...anyOf, ...codes, ...joinedCountLines(dataset, analysis, locale), ...containsLines(read, result, picked, locale), ...rangeLines(read, picked, locale), ...laterPeriodLines(read, picked, locale), ...emptySelectionLines(read, result, picked, locale), rowBeforeLine(read, result, picked, locale), ...unequalPeriodLines(result, locale)].filter(Boolean).join('\n');
            const filled = result.filled ? args.analysis.type === 'aggregate' ? locale === 'ko'
                ? '열 하나뿐이라 그룹별 aggregate 대신 summary로 계산했습니다. 그룹별 값이면 columns에 [그룹 열, 값 열]을 주세요.\n'
                : 'Computed as summary instead of aggregate, because there is one column and no group column. For values per group, give columns as [group column, value column].\n'
                : locale === 'ko'
                ? `analysis.type을 ${result.type}로 채웠습니다(이 키와 열을 받는 형식이 하나뿐입니다).\n`
                : `Filled analysis.type as ${result.type} (the only type that accepts these keys and columns).\n` : '';
            const heading = (detail = '') => {
                if (!info) return filled + text + detail;
                const line = joinResultLine(info, locale);
                return filled ? `${filled}${line}\n${text}${detail}` : `${text}${detail}\n${line}`;
            };
            const content = [{ type: 'text', text: heading() }];
            if (result.type === 'states') {
                for (;;) {
                    content[0].text = `${heading()}\n${statesPresentation(result, dataset, locale)}`;
                    if (resultLength(content, result) <= DATA_RESULT_CHARS) return { content, structuredContent: result, _meta: resource };
                    if (result.groups.length <= 1) throw new AgentToolError('RESULT_TOO_LARGE', locale === 'ko'
                        ? 'states 결과가 크기 한도(15,000자)를 넘습니다. analysis.filter로 기간을 줄이세요.'
                        : 'The states result exceeds the size limit (15,000 characters). Use analysis.filter to select fewer periods.', true);
                    result.groups.pop();
                    result.nextOffset = result.offset + result.groups.length;
                }
            }
            if ((result.filterColumns || result.nameColumns) && resultLength(content, result) > DATA_RESULT_CHARS) {
                const added = (result.filterColumns?.length ?? 0) + (result.nameColumns?.length ?? 0);
                result.columns.splice(0, added);
                for (const row of result.rows) row.values.splice(0, added);
                delete result.filterColumns;
                delete result.nameColumns;
            }
            if (result.type === 'check') content[0].text += `\n${checkLines(result, locale).join('\n')}`;
            const addWhileRoom = lines => { for (const line of lines) if (resultLength(content, result) + line.length < DATA_RESULT_CHARS) content[0].text += `\n${line}`; };
            const amounts = result.type === 'aggregate' ? amountGroups(dataset, { analysis: args.analysis }) : null;
            addWhileRoom([...(amounts ? [amountGroupsLine(amounts, result, locale)] : []), ...averagedPeriodLines(dataset, result, picked, locale), ...rowsCourseLines(dataset, result, picked, locale)]);
            if (result.type === 'rows') {
                const call = checkCall(dataset, result, args.analysis.filter, locale);
                const line = call && `\n${checkCallLine(call, locale)}`;
                if (line && resultLength(content, result) + line.length <= DATA_RESULT_CHARS) content[0].text += line;
            }
            const spec = { ...args.analysis, type: result.type };
            if (['label', 'original'].includes(result.sort)) delete spec.rank_by;
            const chartDefaults = analysisChartDefaults(result, spec);
            if (result.type === 'compare' && ['desc', 'asc'].includes(result.sort) && args.analysis.rank_by && args.analysis.rank_by !== result.rankedBy) {
                content[0].text += locale === 'ko' ? `\nrank_by 요청 ${args.analysis.rank_by} → 적용 ${result.rankedBy} (${result.mode === 'period' ? '기간 비교' : '기준값 비교'}).` : `\nrank_by requested ${args.analysis.rank_by} → applied ${result.rankedBy} (${result.mode} comparison).`;
            }
            if (['aggregate', 'compare'].includes(result.type)) {
                Object.assign(result, analysisPresentation(result, locale));
                if (chartDefaults && !amounts) {
                    result.chartArgs = {
                        type: chartDefaults.type,
                        style: 'report',
                        source: { ...source, analysis: { ...spec, function: result.function } },
                        series: [{ column: chartDefaults.column }],
                        ...(result.mode === 'reference' && isTargetReference(result.columns[2]) ? { target: { value: 100 } } : {})
                    };
                    content[0].text += `\n${locale === 'ko' ? '이 결과를 차트로 그리려면 chartArgs를 그대로 build_chart에 주세요.' : 'To chart this result, pass chartArgs to build_chart as it is.'}`;
                }
                if (resultLength(content, result) > DATA_RESULT_CHARS) {
                    delete result.display;
                    result.displayOmitted = 'too_long';
                    if (resultLength(content, result) > DATA_RESULT_CHARS) {
                        delete result.chart;
                        result.chartOmitted = 'too_long';
                        if (resultLength(content, result) > DATA_RESULT_CHARS) {
                            throw new AgentToolError('RESULT_TOO_LARGE', 'The analysis result is too large. Reduce analysis.limit (maximum 100) or use a smaller dataset.', true);
                        }
                    }
                }
            }
            const grouped = result.type === 'summary' && result.by !== undefined;
            if (grouped) {
                // Grouped summary: fact lines (at most 8) in the text, its own size trimming, chartArgs for build_chart.
                const ko = locale === 'ko';
                const none = ko ? '값 없음' : 'no values';
                const placed = g => rankOrder(g.ranks).map((i, k) => ({ name: result.columns[i], rank: g.ranks[i], text: g.ranking[k] }));
                const topText = g => placed(g).filter(e => e.rank === 1).map(e => e.text).join(' · ') || none;
                const topDisplays = g => placed(g).filter(e => e.rank === 1).map(e => e.text.slice(e.name.length + 1)).join('·') || none;
                const ranked = g => placed(g).filter(e => e.rank !== null && e.rank <= 3).slice(0, 5).map(e => ko ? `${e.rank}위 ${e.text}` : `#${e.rank} ${e.text}`).join(', ') || none;
                const oneLine = value => String(value).replace(/\s+/gu, ' ').trim();
                const groups = result.groups;
                const lines = [];
                if (result.columns.length === 1 && groups.length > 1) {
                    // One measure: rank the groups by it (largest first, competition ranks, blanks last).
                    const column = result.columns[0];
                    // Ties are values equal but for the trace of a division, the rule grouped ranks use (rankColumns).
                    const value = g => g.values[0] === null ? null : tidy(g.values[0]);
                    const order = groups.map((g, i) => i).filter(i => value(groups[i]) !== null)
                        .sort((a, b) => value(groups[b]) - value(groups[a]) || a - b);
                    const rankOf = new Map();
                    order.forEach((i, k) => rankOf.set(i, k > 0 && value(groups[i]) === value(groups[order[k - 1]]) ? rankOf.get(order[k - 1]) : k + 1));
                    const items = order.slice(0, 8).map((i, k) => {
                        const separator = k === 0 ? '' : rankOf.get(i) === rankOf.get(order[k - 1]) ? ' · ' : ', ';
                        return separator + (ko ? `${rankOf.get(i)}위 ${groups[i].group} ${topDisplays(groups[i])}` : `#${rankOf.get(i)} ${groups[i].group} ${topDisplays(groups[i])}`);
                    }).join('');
                    const rest = Math.max(0, order.length - 8);
                    const blank = groups.filter(g => value(g) === null).map(g => g.group);
                    lines.push((ko ? `집단별 ${column} 순위(큰 값부터): ` : `Groups ranked by ${column} (largest first): `) + (items || none)
                        + (rest ? ko ? ` · 나머지 ${rest}개 집단은 groups에 있습니다.` : ` · The other ${rest} groups are in groups.` : '')
                        + (blank.length ? ko ? ` · 값 없음: ${blank.slice(0, 5).join(', ')}${blank.length > 5 ? ` 외 ${blank.length - 5}개` : ''}` : ` · No values: ${blank.slice(0, 5).join(', ')}${blank.length > 5 ? ` and ${blank.length - 5} more` : ''}` : ''));
                    lines.push(ko ? `전체(${result.overall.rows}행): ${column} ${topDisplays(result.overall)}` : `Overall (${result.overall.rows} rows): ${column} ${topDisplays(result.overall)}`);
                    const sizes = groups.slice(0, 8).map(g => ko ? `${g.group} ${g.rows}행` : `${g.group} ${g.rows} rows`).join(', ');
                    lines.push((ko ? '집단 크기: ' : 'Group sizes: ') + sizes);
                } else if (groups.length === 1) lines.push(ko ? `${groups[0].group}의 1위: ${topText(groups[0])}` : `Top in ${groups[0].group}: ${topText(groups[0])}`);
                else if (result.sameTop) {
                    const names = placed(groups[0]).filter(e => e.rank === 1).map(e => e.name).join(' · ') || none;
                    const values = groups.map(g => `${g.group} ${topDisplays(g)}`).join(', ');
                    lines.push(ko ? `모든 집단의 1위: ${names} (${values})` : `Top in every group: ${names} (${values})`);
                } else {
                    const tops = groups.map(g => `${g.group} ${topText(g)}`).join(', ');
                    lines.push(ko ? `집단별 1위가 다릅니다: ${tops}` : `Top differs by group: ${tops}`);
                }
                if (result.columns.length > 1 || groups.length === 1) {
                    lines.push(ko ? `전체(${result.overall.rows}행): ${ranked(result.overall)}` : `Overall (${result.overall.rows} rows): ${ranked(result.overall)}`);
                    lines.push(...spreadLine(result.spread, locale));
                    for (const g of groups.slice(0, 6)) lines.push(ko ? `${g.group}(${g.rows}행): ${ranked(g)}` : `${g.group} (${g.rows} rows): ${ranked(g)}`);
                    if (groups.length > 6) lines[lines.length - 1] += ko ? ` · 나머지 ${groups.length - 6}개 그룹은 groups에 있습니다.` : ` · The other ${groups.length - 6} groups are in groups.`;
                }
                if (result.missingGroupRows) content[0].text = heading(ko ? ` by 열(${oneLine(result.by)})이 빈 ${result.missingGroupRows}행은 뺐습니다.` : ` Excluded ${result.missingGroupRows} rows with a blank ${oneLine(result.by)}.`);
                result.chartArgs = {
                    type: chartDefaults.type, style: 'report',
                    source: { ...source, analysis: { type: 'summary', columns: spec.columns, by: spec.by, function: result.function, ...(spec.filter !== undefined ? { filter: spec.filter } : {}) } },
                    series: [{ column: chartDefaults.column }]
                };
                content[0].text += `\n${lines.map(oneLine).join('\n')}\n${ko ? '이 결과를 차트로 그리려면 chartArgs를 그대로 build_chart에 주세요.' : 'To chart this result, pass chartArgs to build_chart as it is.'}`;
                if (resultLength(content, result) > DATA_RESULT_CHARS) {
                    delete result.chart;
                    result.chartOmitted = 'too_long';
                }
                // ranking keeps each value as displayed, so values go before the ranking is cut to names.
                if (resultLength(content, result) > DATA_RESULT_CHARS) {
                    for (const g of [...result.groups, result.overall]) delete g.values;
                    result.valuesOmitted = 'too_long';
                }
                if (resultLength(content, result) > DATA_RESULT_CHARS) {
                    for (const g of [...result.groups, result.overall]) g.ranking = rankOrder(g.ranks).map(i => result.columns[i]);
                    result.rankingValuesOmitted = 'too_long';
                }
                if (resultLength(content, result) > DATA_RESULT_CHARS) throw new AgentToolError('RESULT_TOO_LARGE', ko
                    ? '결과가 크기 한도(15,000자)를 넘습니다. analysis.filter로 그룹을 줄이거나 columns를 줄이세요.'
                    : 'The result exceeds the size limit (15,000 characters). Use analysis.filter to select fewer groups, or list fewer columns.', true);
            }
            if (chartDefaults && !grouped && ['summary', 'pivot'].includes(result.type)) {
                result.chartArgs = {
                    type: chartDefaults.type, style: 'report',
                    source: { ...source, analysis: { type: spec.type, columns: spec.columns, function: result.function ?? chartDefaults.function, ...(spec.filter !== undefined ? { filter: spec.filter } : {}) } },
                    series: [{ column: chartDefaults.column }]
                };
            }
            if (result.type === 'pivot' && result.function === 'count') {
                const ko = locale === 'ko';
                if (result.excludedRows) content[0].text = heading(ko
                    ? ` 응답 또는 집단이 빈 ${result.excludedRows}행을 뺐습니다(빈 응답 ${result.missingAnswerRows}행, 빈 집단 ${result.missingGroupRows}행, 둘 다 빈 행 ${result.missingBothRows}개).`
                    : ` Excluded ${result.excludedRows} rows with a blank response or group (${result.missingAnswerRows} blank responses, ${result.missingGroupRows} blank groups, ${result.missingBothRows} blank in both).`);
                const lines = countPivotLines(result, locale);
                if (lines.length) content[0].text += `\n${lines.join('\n')}`;
                for (const field of ['ranking', 'shares', 'ranks']) {
                    if (resultLength(content, result) <= DATA_RESULT_CHARS) break;
                    for (const entry of result.chart.series) delete entry[field];
                    (result.chart.omittedSeriesFields ??= []).push(field);
                }
            }
            addWhileRoom(pivotCourseLines(result, locale));
            if (result.type === 'summary' && !grouped && resultLength(content, result) > DATA_RESULT_CHARS) {
                const statsList = result.perColumn ? result.perColumn.map(entry => entry.statistics) : [result.statistics];
                let droppedLabels = false;
                for (const stats of statsList) {
                    if (stats?.minAt?.label || stats?.maxAt?.label) droppedLabels = true;
                    if (stats?.minAt && Object.hasOwn(stats.minAt, 'label')) delete stats.minAt.label;
                    if (stats?.maxAt && Object.hasOwn(stats.maxAt, 'label')) delete stats.maxAt.label;
                }
                if (droppedLabels) content[0].text += locale === 'ko' ? '\n결과 크기 한도로 minAt·maxAt의 label을 생략했습니다.' : '\nOmitted minAt and maxAt labels due to the result size limit.';
                if (resultLength(content, result) > DATA_RESULT_CHARS) {
                    let droppedExtremes = false;
                    for (const stats of statsList) {
                        if (stats && Object.hasOwn(stats, 'minAt')) { delete stats.minAt; droppedExtremes = true; }
                        if (stats && Object.hasOwn(stats, 'maxAt')) { delete stats.maxAt; droppedExtremes = true; }
                    }
                    if (droppedExtremes) {
                        if (droppedLabels) content[0].text = content[0].text.slice(0, content[0].text.lastIndexOf('\n'));
                        content[0].text += locale === 'ko' ? '\n결과 크기 한도로 minAt·maxAt을 생략했습니다.' : '\nOmitted minAt and maxAt due to the result size limit.';
                        const omitNote = locale === 'ko'
                            ? '결과 크기 한도로 minAt·maxAt을 생략했습니다.'
                            : 'Omitted minAt and maxAt to stay within the result size limit.';
                        result.note = result.note ? `${result.note} ${omitNote}` : omitNote;
                    }
                }
            }
            if (result.type === 'summary' && resultLength(content, result) > DATA_RESULT_CHARS) throw new AgentToolError('RESULT_TOO_LARGE', locale === 'ko'
                ? 'summary 결과가 크기 한도(15,000자)를 넘습니다. columns를 줄이거나 analysis.filter로 행을 줄이세요.'
                : 'The summary result exceeds the size limit (15,000 characters). List fewer columns, or use analysis.filter to select fewer rows.', true);
            if (result.type === 'pivot' && resultLength(content, result) > DATA_RESULT_CHARS) throw new AgentToolError('RESULT_TOO_LARGE', pivotSizeError('analysis.filter', locale), true);
            return { content, structuredContent: result, _meta: resource };
        },
        get_chart_guide: (args) => {
            const topic = args.topic === undefined ? 'basics' : args.topic;
            if (!Object.prototype.hasOwnProperty.call(GUIDE_TOPICS, topic)) {
                throw new AgentToolError('INVALID_ARGUMENT', `topic must be one of: ${GUIDE_TOPIC_NAMES.join(', ')}.`, true);
            }
            const others = GUIDE_TOPIC_NAMES.filter(name => name !== topic).join(', ');
            const dataview = topic === 'dataviewjs' ? dataviewGuideStatus(plugin.app, locale) : null;
            return Promise.resolve({
                content: [{ type: 'text', text: `${dataview ? dataview.line + '\n\n' : ''}${GUIDE_TOPICS[topic]}\n\nOther topics: ${others}.` }],
                structuredContent: { topic, topics: GUIDE_TOPIC_NAMES, ...(dataview ? { dataview: dataview.status } : {}) }
            });
        },
        build_chart: (args, ctx) => buildChart(args, undefined, ctx ?? {}),
        check_chart: (args) => __awaiter(void 0, void 0, void 0, function* () {
            const validator = yield chartValidator();
            const chart = analyzeChart(stripPlotlyFence(args.source), locale, validator);
            const summary = `traces: ${chart.traces.length}${chart.traces.length ? `(${agentClip(chart.traces.join(', '), 400)})` : ''}${chart.title ? ` · title "${chart.title}"` : ''}`;
            const lines = chart.problems.length
                ? [`${chart.problems.length} problem(s) · ${summary}`, ...problemLines(chart.problems)]
                : [`No problems · ${summary}`];
            lines.push(...hintLines(chart, locale), ...adviceLines(chart.advice, locale));
            return {
                content: [{ type: 'text', text: lines.join('\n') }],
                structuredContent: { valid: chart.problems.length === 0, problems: chart.problems.length, traces: chart.traces.length, ...(chart.advice.length ? { advice: chart.advice } : {}), ...(chart.hints ? { hints: chart.hints } : {}) }
            };
        }),
        read_charts: async (args) => {
            const found = await readNoteCharts(args.path);
            const { path } = found;
            const total = found.charts.length;
            const single = args.chart !== undefined;
            const selected = single ? chartAt(found, args.chart) : null;
            const from = single ? args.chart : args.from ?? 1;
            if (!Number.isInteger(from) || from < 1 || from > Math.max(total, 1)) {
                throw new AgentToolError('INVALID_ARGUMENT', `from must be between 1 and ${Math.max(total, 1)}.`, true);
            }
            let validator;
            const getValidator = async () => {
                if (validator === undefined) validator = await chartValidator();
                return validator;
            };
            let compare;
            if (args.compare !== undefined) {
                if (!selected || !isRecord(args.compare)) throw new AgentToolError('INVALID_ARGUMENT', locale === 'ko' ? 'compare에는 chart 번호와 자료 설정을 주세요.' : 'compare requires a chart number and data settings.', true);
                const definition = closedChart(selected);
                const data = await readDataset(args.compare.path, args.compare.table);
                try {
                    compare = { path: data.path, ...(data.dataset.table ? { table: data.dataset.table.index } : {}), traces: compareTraces(definition.data, data.dataset, args.compare, locale) };
                }
                catch (error) {
                    const toolError = new AgentToolError('INVALID_ARGUMENT', error.message, true);
                    toolError.resourceMeta = chartResource(path, [data.path]);
                    throw toolError;
                }
            }
            const lines = [];
            const sources = [];
            const advice = [];
            const items = [];
            const evidence = compare ? [compare.path] : [];
            const staticCount = found.charts.filter(block => block.language === 'chart-hands-static').length;
            const plotlyCount = total - staticCount;
            // Which call goes with which request: without it an edit adds a second chart, and with the edit alone an added chart overwrites one.
            const fromChart = `from_chart:{"path":${JSON.stringify(path)},"chart":${locale === 'ko' ? '번호' : 'number'}}`;
            const how = plotlyCount ? [locale === 'ko'
                ? `새 차트를 넣어 달라는 요청이면 build_chart에 source를 주어 새로 만들고 말한 자리에 넣으세요. 이미 있는 plotly 차트를 고쳐 달라는 요청이면 source 없이 build_chart에 ${fromChart}와 바꿀 title·target·caption·style만 주세요. 바꿀 줄 번호도 함께 돌려줍니다.`
                : `When asked to add a chart, build a new one with source in build_chart and put it at the named place. When asked to change a plotly chart that is here, call build_chart without source, with ${fromChart} and only the title, target, caption or style to change. It also returns the lines to replace.`] : [];
            let size = how.join('').length;
            let next = from;
            let withProblems = 0;
            while (next <= total && next - from < (single ? 1 : AGENT_MAX_CHARTS)) {
                const block = found.charts[next - 1];
                const isStatic = block.language === 'chart-hands-static';
                const chart = isStatic
                    ? analyzeStaticChart(block.source, locale)
                    : analyzeChart(block.source, locale, await getValidator());
                const provenance = isStatic ? extractStaticCaption(block.source) : extractProvenance(block.source);
                const item = {
                    chart: next, language: block.language, startLine: block.startLine, endLine: block.endLine, closed: block.closed,
                    snippet: block.snippet, ...(isStatic ? { rebuild: null } : readRebuild(block.source, normalizeAgentPath, locale, chart.data)),
                    ...(chart.hints ? { hints: chart.hints } : {}),
                    ...(chart.advice.length ? { advice: chart.advice } : {})
                };
                const entry = [
                    `Chart ${next} · lines ${block.startLine}-${block.endLine}${isStatic ? ' · chart-hands-static' : ''}${block.closed ? '' : ' · no closing fence'} · traces: ${chart.traces.length}${chart.traces.length ? `(${agentClip(chart.traces.join(', '), 200)})` : ''}${chart.title ? ` · title "${chart.title}"` : ''}${provenance ? ` · source "${agentClip(provenance, 120)}"` : ''} · ${chart.problems.length ? `${chart.problems.length} problem(s)` : 'no problems'}${chart.advice.length ? ` · ${chart.advice.length} advice` : ''}`,
                    ...problemLines(chart.problems),
                    ...hintLines(chart, locale)
                ].join('\n');
                // Stop before the page budget so the host never cuts a chart in half; always return one.
                const entrySize = entry.length + JSON.stringify(item).length + provenance.length + 80;
                if (next > from && size + entrySize > AGENT_PAGE_CHARS) break;
                items.push(item);
                if (item.rebuild) evidence.push(...sourceEvidence(item.rebuild.source));
                lines.push(entry);
                size += entrySize;
                if (chart.problems.length) {
                    withProblems++;
                }
                if (provenance) {
                    sources.push({ chart: next, source: provenance });
                }
                if (chart.advice.length) {
                    advice.push({ chart: next, count: chart.advice.length });
                }
                next++;
            }
            const complete = single || next > total;
            const countSummary = staticCount
                ? `${total} chart(s): ${plotlyCount} plotly, ${staticCount} chart-hands-static`
                : `${total} plotly chart(s)`;
            const text = [
                ...(compare ? [
                    locale === 'ko' ? '원자료 열과 같은 값을 그린 차트에만 뜻이 있습니다.' : 'This comparison is meaningful for charts that plot the original column values.',
                    comparisonSummary(compare.traces, locale)
                ] : []),
                `Note ${path} · ${countSummary}${total ? ` · showing ${from}-${next - 1}` : ''}${found.dataview ? ` · ${found.dataview} dataviewjs chart block(s), not checked` : ''}`,
                ...how,
                ...lines,
                ...(complete ? [] : [`… continue with from=${next} (${total - next + 1} more chart(s))`])
            ].join('\n');
            const result = {
                content: [{ type: 'text', text }],
                structuredContent: Object.assign(
                    { charts: total, from, to: next - 1, withProblems, dataviewBlocks: found.dataview, complete, items },
                    complete ? {} : { nextFrom: next },
                    sources.length ? { sources } : {},
                    advice.length ? { advice } : {},
                    compare ? { compare } : {}
                ),
                _meta: chartResource(path, evidence)
            };
            if (compare && resultLength(result.content, result.structuredContent) > AGENT_MAX_RESULT_CHARS) {
                const samples = compare.traces.map(trace => trace.mismatches);
                let limit = 50;
                do {
                    limit = Math.floor(limit / 2);
                    compare.traces.forEach((trace, i) => { trace.mismatches = samples[i].slice(0, limit); });
                } while (limit && resultLength(result.content, result.structuredContent) > AGENT_MAX_RESULT_CHARS);
            }
            if (resultLength(result.content, result.structuredContent) > AGENT_MAX_RESULT_CHARS) {
                throw new AgentToolError('RESULT_TOO_LARGE', locale === 'ko'
                    ? '차트 읽기 결과가 문자 한도를 넘습니다.' : 'The chart read exceeds the result size limit.', true);
            }
            return result;
        },
        suggest_chart: async (args) => {
            const { path, dataset } = await readDataset(args.path, args.table);
            let result;
            try { result = suggestChart(dataset, { ...args, path }, locale); }
            catch (error) { throw new AgentToolError('INVALID_ARGUMENT', error.message, true); }
            if (dataset.table) result.table = dataset.table;
            for (const candidate of result.candidates) {
                if (!candidate.build) continue;
                try {
                    const built = await handlers.build_chart(candidate.build);
                    const validCount = built.structuredContent?.facts?.scope?.valid ?? 0;
                    if (!built.structuredContent?.valid || validCount < 1) {
                        delete candidate.build;
                        candidate.failure = {
                            code: built.structuredContent?.valid ? 'NO_VALID_DATA' : 'INVALID_CHART',
                            message: built.structuredContent?.valid
                                ? (locale === 'ko' ? '유효한 관측값이 없습니다.' : 'No valid observations to plot.')
                                : `${built.structuredContent?.problems ?? 0} problem(s) found in the built chart.`
                        };
                    }
                }
                catch (error) {
                    delete candidate.build;
                    candidate.failure = {
                        code: error instanceof AgentToolError ? error.code : 'INTERNAL',
                        message: error?.message || String(error)
                    };
                }
            }
            const types = result.candidates.map(c => c.type).join(', ') || (locale === 'ko' ? '없음' : 'none');
            const extra = [];
            if (result.confirm?.length) extra.push(`confirm: ${result.confirm.map(c => c.field).join(', ')}`);
            const needsFields = [...new Set([...(result.needs ?? []), ...result.candidates.flatMap(c => c.needs ?? [])])];
            if (needsFields.length) extra.push(`needs: ${needsFields.join(', ')}`);
            const summaryLine = result.overview
                ? `${result.notes?.[0] ?? ''} · ${locale === 'ko' ? `후보: ${types}` : `candidates: ${types}`}${extra.length ? ` · ${extra.join(' · ')}` : ''}`
                : locale === 'ko'
                    ? `목적 ${result.goal ?? '미정'} · 후보: ${types}${extra.length ? ` · ${extra.join(' · ')}` : ''}`
                    : `Goal ${result.goal ?? 'unset'} · candidates: ${types}${extra.length ? ` · ${extra.join(' · ')}` : ''}`;
            const dropped = result.inferredFilter?.dropped ?? [];
            const droppedLine = dropped.length ? (locale === 'ko' ? '적용하지 않은 추론 조건: ' : 'Inferred conditions not applied: ') + dropped.map(({ condition, reason }) =>
                `${JSON.stringify(condition)} (${reason === 'limit' ? (locale === 'ko' ? `조건 상한 ${FILTER_LIMIT}개` : `${FILTER_LIMIT}-condition limit`) : (locale === 'ko' ? '합치면 0행' : 'combined result has 0 rows')})`).join('; ') : null;
            const { readings = [] } = result;
            delete result.readings;
            const text = [summaryLine, ...result.candidates.map(c => `${c.type}: ${c.why}`), ...(droppedLine ? [droppedLine] : []), ...readings].join('\n');
            const content = [{ type: 'text', text }];
            while (resultLength(content, result) > DATA_RESULT_CHARS) {
                let index = -1;
                for (let i = result.candidates.length - 1; i >= 0; i--) {
                    if (result.candidates[i].build) { index = i; break; }
                }
                if (index < 0) {
                    throw new AgentToolError('RESULT_TOO_LARGE', locale === 'ko'
                        ? '추천 결과가 15,000자를 넘습니다. filter로 행 수를 줄이거나 열을 지정하세요.'
                        : 'Suggestion result exceeds 15,000 characters. Use filter or specify columns.', true);
                }
                delete result.candidates[index].build;
                result.candidates[index].buildOmitted = 'too_long';
            }
            return { content, structuredContent: result, _meta: { 'dev.agentinterop/resource': { path } } };
        }
    };
    // The questions of the last half hour. The same labels or title again mean that they are meant.
    const askedQuestions = new Map();
    const firstQuestion = key => {
        const at = now().getTime();
        for (const [asked, time] of askedQuestions) if (at - time > 30 * 60 * 1000) askedQuestions.delete(asked);
        if (askedQuestions.has(key)) return false;
        askedQuestions.set(key, at);
        if (askedQuestions.size > 50) askedQuestions.delete(askedQuestions.keys().next().value);
        return true;
    };
    // ctx is given when an agent calls; only an agent is asked back.
    async function buildChart({ title_from: titleFrom, ...args }, snapshot, ctx) {
        if (Object.hasOwn(args, 'from_chart')) return editExistingChart({ ...args, ...(titleFrom === undefined ? {} : { title_from: titleFrom }) });
        if (Object.hasOwn(args, 'join')) {
            throw new AgentToolError('INVALID_ARGUMENT', locale === 'ko' ? 'build_chart에는 join을 source.join에 주세요.' : 'Provide join in source.join for build_chart.', true);
        }
        if (titleFrom !== undefined && titleFrom !== 'facts') {
            throw new AgentToolError('INVALID_ARGUMENT', locale === 'ko' ? 'title_from은 facts만 받습니다.' : 'title_from only accepts facts.', true);
        }
        const alias = args.type === 'gauge' ? ['type gauge → indicator'] : [];
        if (alias.length) args = { ...args, type: 'indicator', gauge: true };
        try { checkGivenLists(args, locale); }
        catch (error) { throw new AgentToolError('INVALID_ARGUMENT', error.message, true); }
        const filled = {};
        const missingType = () => {
            const example = JSON.stringify(Object.assign({ type: 'bar' }, args, { type: 'bar' }));
            return new AgentToolError('INVALID_ARGUMENT', locale === 'ko'
                ? `type이 없습니다. 차트 유형을 type에 주세요: ${CHART_TYPE_NAMES.join(', ')}. 예: ${example}`
                : `type is missing. Set type to a chart type: ${CHART_TYPE_NAMES.join(', ')}. Example: ${example}`, true);
        };
        let input;
        let changes;
        // What the arguments leave out or run together is read from the data, when it allows one reading only.
        const lists = [args.source?.filter, args.source?.analysis?.filter].map(filter => Array.isArray(filter) && filter.some(item => /[|,]/.test(item?.value))), split = [];
        const readable = isRecord(args.source) && typeof args.source.path === 'string' && args.source.path.trim() && !Object.hasOwn(args, 'labels');
        if (readable && lists.some(Boolean)) {
            input ??= snapshot ?? await readSource(args.source);
            const own = lists[0] && splitItemLists(input.dataset, args.source.filter);
            const inner = lists[1] && splitItemLists(input.dataset, args.source.analysis.filter);
            if (own || inner) args = { ...args, source: { ...args.source, ...(own ? { filter: own.filter } : {}), ...(inner ? { analysis: { ...args.source.analysis, filter: inner.filter } } : {}) } };
            split.push(...[own, inner].filter(Boolean).map(({ change }) => change));
        }
        if (ctx && readable && isRecord(args.source.analysis) && [args.source.filter, args.source.analysis.filter].some(Array.isArray)) {
            input ??= snapshot ?? await readSource(args.source);
            let refusal;
            // Conditions beside the analysis go into it.
            const filter = [args.source.filter, args.source.analysis.filter].flatMap(list => Array.isArray(list) ? list : []);
            try { refusal = codesLeftRefusal(input.dataset, { ...args.source.analysis, filter }, locale); } catch { /* The analysis itself tells what is wrong with the conditions. */ }
            if (refusal) throw new AgentToolError('INVALID_ARGUMENT', refusal, true);
        }
        let amounts = null;
        if (readable && args.source.analysis?.type === 'aggregate') {
            input ??= snapshot ?? await readSource(args.source);
            const named = namesFromHeader(input.dataset.headers, { source: args.source, ...(Array.isArray(args.series) ? { series: args.series } : {}) });
            if (named) {
                args = { ...args, ...named.given };
                split.push(named.change);
            }
            const { change, ...read } = aggregateAlongLabels(input.dataset, args) ?? {};
            if (change) {
                args = { ...args, ...read };
                split.push(change);
            } else if (ctx) {
                const found = amountGroups(input.dataset, args.source);
                amounts = found && amountGroupsText(args, found, locale);
                if (amounts && !amounts.repeatable) throw new AgentToolError('INVALID_ARGUMENT', amounts.text, true);
            }
        }
        const requestedAnalysis = args.source?.analysis;
        if (requestedAnalysis && (args.type == null || requestedAnalysis.type == null)) {
            input ??= snapshot ?? await readSource(args.source);
            try {
                const spec = inferAnalysisType(input.dataset, requestedAnalysis, locale, 'source.analysis', CHART_ANALYSIS_TYPES);
                if (spec !== requestedAnalysis) {
                    args.source = { ...args.source, analysis: spec };
                    filled['analysis.type'] = spec.type;
                }
                ({ args, changes } = normalizeChartAnalysis(args));
                if (args.type == null) {
                    const analysis = args.source.analysis;
                    const result = analyze(input.dataset, analysis, locale, { path: 'source.analysis', meanForPercent: true });
                    const defaults = analysisChartDefaults(result, analysis);
                    if (defaults) args.type = filled.type = defaults.type;
                }
            } catch (error) {
                const toolError = new AgentToolError('INVALID_ARGUMENT', error.message, true);
                toolError.resourceMeta = input.resource ?? chartResource(input.path, []);
                throw toolError;
            }
        } else ({ args, changes } = normalizeChartAnalysis(args));
        if (args.type == null) throw missingType();
        if (readable && ['analysis', 'labels', 'x'].every(key => !Object.hasOwn(args.source, key))) {
            input ??= snapshot ?? await readSource(args.source);
            const named = missingLabels(input.dataset, args);
            if (named) {
                args = { ...args, source: { ...args.source, labels: named.column } };
                changes.push(named.change);
            }
        }
        if (readable && args.series === undefined && !Object.hasOwn(args.source, 'analysis')) {
            input ??= snapshot ?? await readSource(args.source);
            const drawn = missingSeries(input.dataset, args);
            if (drawn) {
                args = { ...args, series: drawn.series };
                changes.push(drawn.change);
            }
        }
        changes.push(...split);
        const defaultSeries = defaultAnalysisSeries(args);
        if (defaultSeries) args.series = defaultSeries;
        if (defaultSeries) filled.series = defaultSeries;
        if (ctx) {
            const placed = placeSecondAxis(args);
            args = placed.args;
            changes.push(...placed.changes);
        }
        const ignoreTitleFrom = titleFrom === 'facts' && args.title !== undefined;
        // labels names the categories outright, so it wins over rank selectors given beside it.
        const h = args.highlight;
        const droppedHighlight = h && typeof h === 'object' && !Array.isArray(h) && Object.hasOwn(h, 'labels') ? Object.keys(h).filter(k => ['top', 'bottom', 'below_target', 'above_target'].includes(k)) : [];
        if (droppedHighlight.length) args = { ...args, highlight: Object.fromEntries(Object.entries(h).filter(([k]) => !droppedHighlight.includes(k))) };
        let definition;
        let source;
        let provenance;
        let recipe;
        let joinInfo;
        let resource;
        let table;
        let ignoredArgs;
        let factsMeta;
        let normalizedArgs;
        let resolvedBasename;
        let rankNote;
        let unitLines = [];
        let selectionLines = [];
        const questions = [];
        let periodLines = [], averagedLines = [];
        let limitArg = 'labels·series';
        if (!Object.hasOwn(args, 'source')) {
            const plain = readPlainly(args);
            args = plain.args;
            changes.push(...plain.changes);
        }
        const validationArgs = args.source && Array.isArray(args.series)
            ? { ...args, series: args.series.map(s => isRecord(s) ? { ...s, sizeColumn: undefined } : s) }
            : args;
        try { ignoredArgs = validateBuildArgs(validationArgs, locale); }
        catch (error) { throw new AgentToolError('INVALID_ARGUMENT', error.message, true); }
        args = dropIgnoredKinds(args, ignoredArgs);
        if (ignoreTitleFrom) ignoredArgs.push('title_from');
        ignoredArgs.push(...droppedHighlight.map(k => `highlight.${k}`));
        if (Object.hasOwn(args, 'source')) {
            try { validateChartSource(args, locale); }
            catch (error) { throw new AgentToolError('INVALID_ARGUMENT', error.message, true); }
            const { path, dataset, info, join, resource: sourceResource } = input ?? snapshot ?? await readSource(args.source);
            table = dataset;
            joinInfo = info;
            resource = sourceResource ?? chartResource(path, []);
            resolvedBasename = path !== normalizeAgentPath(args.source.path);
            const items = itemSeries(dataset, args, locale, { stored: !ctx }) ?? pivotItems(dataset, args, locale) ?? comparedItems(dataset, args, locale);
            if (items) {
                const { change, ...read } = items;
                args = { ...args, ...read };
                changes.push(change);
            }
            // A chart already stored in a note is rebuilt as it was.
            const twice = ctx ? sameColumnError(args, locale) : null;
            if (twice) throw new AgentToolError('INVALID_ARGUMENT', twice.message, true);
            let requestedSource = { ...args.source, path, ...(join ? { join, ...(dataset.table ? { table: dataset.table.index } : {}) } : {}) };
            if (isRecord(requestedSource.analysis) && requestedSource.analysis.type !== undefined) {
                requestedSource.analysis = { type: requestedSource.analysis.type, ...requestedSource.analysis };
            }
            args.source = requestedSource;
            let callerArgs = { ...args, title_from: ignoreTitleFrom ? undefined : titleFrom };
            const resolveSource = given => {
                try { return resolveChartSource(dataset, given, locale); }
                catch (error) {
                    const toolError = new AgentToolError('INVALID_ARGUMENT', error.message, true);
                    toolError.resourceMeta = resource;
                    throw toolError;
                }
            };
            const given = args;
            args = resolveSource(given);
            const periodGap = ctx ? titlePeriodGap(dataset, callerArgs, args, locale) : null;
            if (periodGap?.narrow) {
                requestedSource = { ...requestedSource, filter: periodGap.filter };
                callerArgs = { ...callerArgs, source: requestedSource };
                args = resolveSource({ ...given, source: requestedSource });
                changes.push(narrowedChange(periodGap));
            }
            const listed = args.analysisResult?.type === 'compare' && args.analysisResult.sort === 'original';
            recipe = rebuildComment(listed ? { ...callerArgs, source: { ...callerArgs.source, analysis: { ...callerArgs.source.analysis, sort: 'original' } } } : callerArgs, Boolean(args.analysisResult?.basePeriods));
            unitLines = unitCheckLines(dataset, callerArgs, args, locale);
            const conditions = [[requestedSource.filter, 'source.filter'], [rowConditions(requestedSource.analysis?.filter), 'source.analysis.filter']];
            const read = placedForChart(dataset, { ...args, source: requestedSource });
            selectionLines = [eitherLines, rangeLines, laterPeriodLines].flatMap(lines => conditions.flatMap(([filter, name]) => lines(read, filter, locale, name)));
            const askOnce = (key, message) => questions.push(() => {
                if (!firstQuestion(JSON.stringify([ctx.caller?.conversationId, path, ...key]))) return;
                const toolError = new AgentToolError('INVALID_ARGUMENT', message, true);
                toolError.resourceMeta = resource;
                throw toolError;
            });
            const unitLabels = ctx ? contradictingUnitLabels(dataset, callerArgs, args) : [];
            if (unitLabels.length) askOnce([callerArgs.series.map(entry => entry?.column), unitLabels.map(({ arg, label }) => [arg, label])], unitQuestion(unitLabels, callerArgs, locale));
            const sliceNames = args.analysisResult?.type === 'summary' ? args.analysisResult.columns : args.drawnRows ? callerArgs.series.map(entry => entry.column) : null;
            const twiceDrawn = ctx ? twiceInSlices(args.type, dataset, sliceNames, args.analysisResult, locale) : null;
            if (twiceDrawn) askOnce(['slices', sliceNames], twiceDrawn);
            const averaged = ctx && args.analysisResult ? { type: args.analysisResult.type, function: args.analysisResult.function, columns: args.analysisResult.columns, by: args.analysisResult.by,
                filter: [requestedSource.filter, requestedSource.analysis?.filter].flatMap(list => Array.isArray(list) ? list : []) } : null;
            const codes = averaged && chartCodesQuestion(dataset, averaged, locale);
            if (codes) askOnce(['codes', averaged], codes);
            if (amounts) askOnce(['amount-groups', ctx.caller?.turnId, callerArgs.source.analysis.columns], amounts.text);
            if (periodGap && !periodGap.narrow) askOnce(['title-period', callerArgs.title, callerArgs.source], titlePeriodQuestion(periodGap, locale));
            periodLines = unequalPeriodLines(args.analysisResult, locale);
            averagedLines = averagedPeriodLines(dataset, args.analysisResult, rowConditions(requestedSource.analysis?.filter), locale, args.target);
            if (ctx && args.analysisResult) averagedLines.push(...joinedCountLines(dataset, { type: args.analysisResult.type, function: args.analysisResult.function, columns: args.analysisResult.columns,
                filter: [requestedSource.filter, requestedSource.analysis?.filter].flatMap(list => Array.isArray(list) ? list : []) }, locale));
            normalizedArgs = args.normalizedArgs;
            changes.push(...(args.argumentChanges ?? []));
            const requestedRank = requestedSource.analysis?.rank_by;
            if (args.analysisResult?.type === 'compare' && ['desc', 'asc'].includes(args.analysisResult.sort) && requestedRank && requestedRank !== args.analysisResult.rankedBy) {
                const applied = args.analysisResult.rankedBy;
                rankNote = locale === 'ko' ? `rank_by 요청 ${requestedRank} → 적용 ${applied} (${args.analysisResult.mode === 'period' ? '기간 비교' : '기준값 비교'}).` : `rank_by requested ${requestedRank} → applied ${applied} (${args.analysisResult.mode} comparison).`;
            }
            const matrix = ['summary', 'pivot'].includes(args.analysisResult?.type);
            limitArg = args.analysisResult ? matrix ? 'source.analysis.filter' : 'source.analysis.limit' : 'source.limit';
            factsMeta = {
                labelColumn: args.labelColumn ?? requestedSource.labels,
                beforeLimit: args.beforeLimit,
                valueSorted: args.valueSorted,
                sortOrder: args.sortOrder,
                sortedSeries: requestedSource.sort ? callerArgs.series.findIndex(entry => entry.column === requestedSource.sort.column) : -1,
                xUnit: args.sourceUnits?.[requestedSource.x],
                pointColumns: ['scatter', 'bubble'].includes(args.type) ? callerArgs.series.map(({ column, sizeColumn }) => [requestedSource.x, column, sizeColumn]) : undefined,
                sizeUnits: callerArgs.series.map(({ sizeColumn }) => args.sourceUnits?.[sizeColumn])
            };
            const labels = args.labels ?? args.series[0].x ?? [];
            const bounds = args.horizontalReversed ? { first: labels.at(-1), last: labels[0] } : { first: labels[0], last: labels.at(-1) };
            source = { path, ...(dataset.table ? { table: dataset.table } : {}), rows: args.drawnRows ?? args.series[0].values.length, labels: labels.length ? bounds : {}, ...(args.sourceUnits ? { units: args.sourceUnits } : {}), ...(args.sortOrder ? { sort: requestedSource.sort } : {}), ...('limit' in requestedSource ? { limit: requestedSource.limit } : {}) };
            if (args.analysisResult) {
                const r = args.analysisResult;
                source.analysis = { type: r.type, columns: r.columns, ...(r.by !== undefined ? { by: r.by } : {}), function: r.function, ...(r.period ? { period: r.period } : {}), ...(r.filter ? { filter: r.filter } : {}) };
                if (r.labelPrefix) source.labelPrefix = r.labelPrefix;
                if (!matrix) Object.assign(source, { excludedRows: r.excludedRows, groupCount: r.groupCount, truncated: r.truncated }, ...(r.onlyInBase ? [{ onlyInBase: { count: r.onlyInBase.count } }] : []), ...(r.onlyInTarget ? [{ onlyInTarget: { count: r.onlyInTarget.count } }] : []));
            }
            const date = now();
            const day = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
            const details = [`# chart-hands source: ${path}${dataset.table ? ` table ${dataset.table.index}` : ''}`, `rows ${source.rows} of ${dataset.rows.length}`];
            if (!joinInfo && requestedSource.filter?.length) details.push(`filter ${requestedSource.filter.map(f => `${f.column} ${f.op} ${f.value}`).join('; ')}`);
            if (args.sortOrder) details.push(`sort ${requestedSource.sort.column} ${args.sortOrder}`);
            if (requestedSource.limit !== undefined) details.push(`limit ${requestedSource.limit}`);
            if (source.analysis) { const a = source.analysis; details.push(`analysis ${a.type} ${a.columns.join(' ')}${a.by !== undefined ? ` by ${a.by}` : ''} ${a.function}${a.period ? ` ${a.period.base}→${a.period.target}` : ''}`); }
            if (!joinInfo && matrix && source.analysis.filter?.length) details.push(`filter ${source.analysis.filter.map(f => `${f.column} ${f.op} ${f.value}`).join('; ')}`);
            details.push(`built ${day}`);
            const line = details.join(' · ').replace(/\p{Cc}/gu, ' ');
            if (joinInfo) {
                const filter = (source.analysis?.filter ?? requestedSource.filter)?.map(f => `${f.column} ${f.op} ${f.value}`).join('; ');
                provenance = joinedSourceLine(requestedSource, source.rows, locale, { prefix: `${PROVENANCE_PREFIX} `, detail: ` · ${details.slice(2).join(' · ')}`, filter });
            }
            else provenance = !matrix && !resolvedBasename && line.length > 300 ? `${line.slice(0, 299)}…` : line;
        } else if (Array.isArray(args.series) && args.series.some(s => s && (Object.hasOwn(s, 'column') || Object.hasOwn(s, 'sizeColumn')))) {
            const shape = ['scatter', 'bubble'].includes(args.type) && pointsShape(args.type, locale);
            throw new AgentToolError('INVALID_ARGUMENT', locale === 'ko' ? `series[].column/sizeColumn에는 source가 필요합니다. 예: source:{path:"data.csv",labels:"month"},series:[{column:"value"}]. 직접 입력하려면 ${shape ? `column과 sizeColumn을 빼세요. ${shape}` : 'column 대신 values:[1,2]를 주세요.'}`
                : `series[].column/sizeColumn requires source. Example: source:{path:"data.csv",labels:"month"},series:[{column:"value"}]. For direct input ${shape ? `leave out column and sizeColumn. ${shape}` : 'use values:[1,2] instead of column.'}`, true);
        } else if (!Array.isArray(args.series) || !args.series.length || args.series.some(s => !s || !Array.isArray(s.values) || !s.values.length)) {
            const shape = ['scatter', 'bubble'].includes(args.type) ? pointsShape(args.type, locale) : locale === 'ko' ? '예: labels:["A"],series:[{values:[1]}].' : 'Example: labels:["A"],series:[{values:[1]}].';
            throw new AgentToolError('INVALID_ARGUMENT', locale === 'ko' ? `source가 없으면 각 series에 values 숫자 배열이 필요합니다. ${shape} CSV는 source와 series[].column을 주세요.`
                : `Without source each series requires a numeric values array. ${shape} For CSV use source and series[].column.`, true);
        }
        const across = slicesAcross(args);
        if (across) {
            changes.push(slicesChange(args.labels[0], across.labels));
            args = { ...args, ...across };
        }
        const oneSlice = ctx ? oneSliceText(args, table, locale) : '';
        if (oneSlice) {
            const toolError = new AgentToolError('INVALID_ARGUMENT', oneSlice, true);
            toolError.resourceMeta = resource;
            throw toolError;
        }
        let apart;
        try {
            definition = buildChartDefinition(args, { locale });
            // The totals of a waterfall are told and stored as they are drawn. What was given for them is compared first.
            apart = totalsApart(args, locale);
            const drawn = valuesDrawn(args);
            if (drawn !== args.series) {
                args.series = drawn;
                definition = buildChartDefinition(args, { locale });
            }
        }
        catch (error) {
            throw new AgentToolError('INVALID_ARGUMENT', error.message, true);
        }
        for (const question of questions) question();
        const facts = chartFacts(args, factsMeta);
        const draft = titleDraft(facts, locale);
        // The title speaks of the values as the labels show them.
        const told = inFull(args) === args ? facts : chartFacts(inFull(args), { ...factsMeta, exact: true });
        // A stack of shares is told bar by bar: each whole with its parts.
        const lines = args.stacks ? [...askedLines(told, locale), ...countPivotLines(args.stacks, locale)] : factLines(told, locale);
        if (titleFrom === 'facts' && !ignoreTitleFrom) {
            if (!draft) throw new AgentToolError('INVALID_ARGUMENT', locale === 'ko' ? 'facts로 만들 제목이 없습니다: 유효한 값이 없습니다. title을 주세요.' : 'No title template is available from facts. Supply a title.', true);
            args.title = factTitle(draft);
            definition = buildChartDefinition(args, { locale });
        }
        // Compact JSON keeps large raw bar arrays within the same result budget without dropping data points.
        const compact = source && !source.analysis && ['bar', 'barh'].includes(args.type) && args.series.length === 1 && source.rows > 40;
        const body = compact ? JSON.stringify(definition) : obsidian.stringifyYaml(definition).trimEnd();
        const yaml = [provenance, recipe, body].filter(Boolean).join('\n');
        const validator = await chartValidator();
        const chart = analyzeChart(yaml, locale, validator);
        const { gauge, ...staticArgs } = args;
        if (args.type === 'indicator' && args.target) {
            delete staticArgs.target;
            staticArgs.series = [{ ...args.series[0], values: [args.series[0].values[0], args.target.value] }];
        }
        const staticSource = JSON.stringify(staticArgs);
        let staticBlock, chartId;
        try {
            if (staticSource.length <= 2000) {
                parseStaticChart(staticSource, { locale });
                staticBlock = `\`\`\`chart-hands-static\n${staticSource}\n\`\`\``;
                chartId = chartIds.add(staticSource);
            }
        }
        catch { /* The interactive chart can support inputs that the static renderer cannot. */ }
        const staticBlockMissing = staticBlock ? undefined : staticSource.length > 2000 ? 'too_long' : 'unsupported';
        const notes = [];
        if (source && !recipe) notes.push(rebuildTooLong(locale));
        notes.push(...apart);
        if (gauge && staticBlock) {
            const gap = args.target !== undefined || args.series[0].values.length > 1;
            notes.push(locale === 'ko' ? `staticBlock에는 계기판이 없고 숫자${gap ? '와 목표 차이' : ''}만 그려집니다. 계기판을 남기려면 HWPX로 내보낼 노트에도 staticBlock 대신 reportSnippet을 넣으세요.`
                : `staticBlock has no dial, only the number${gap ? ' and its gap to the target' : ''}. To keep the dial, insert reportSnippet in place of staticBlock, also in a note to export to HWPX.`);
        }
        if (SINGLE_SERIES_TYPES.includes(args.type) && Array.isArray(args.series) && args.series.length > 1) {
            const [first, ...others] = args.series.map((entry, i) => entry.name || `#${i + 1}`);
            notes.push(locale === 'ko' ? `${args.type}에는 계열 하나만 들어갑니다. 첫 계열(${first})만 그렸고 ${others.join(', ')}은(는) 그리지 않았습니다.`
                : `A ${args.type} chart shows one series: only the first (${first}) is drawn, not ${others.join(', ')}.`);
        }
        const reduce = source ? `${limitArg}을` : 'labels·series 값 개수를';
        const reduceEn = source ? limitArg : 'the number of labels and series values';
        const nextStep = (snippet) => {
            // G4 (0.11.2): an explicit next action; without it small models showed the chart in the reply and stopped.
            // The export choice is available only when staticBlock exists.
            return staticBlock
                ? locale === 'ko'
                    ? `다음 단계: 노트에 넣으라는 요청이면 편집 도구로 그 노트에 넣으세요. 그 노트를 HWPX로 내보낼 계획이면 staticBlock을, 아니면 ${snippet}을 넣습니다. 답에만 보인 차트는 노트에 저장되지 않습니다.`
                    : `Next: if the user asked for the chart in a note, insert it into that note with an edit tool: staticBlock if that note will be exported to HWPX, otherwise ${snippet}. A chart shown only in the reply is not saved.`
                : locale === 'ko'
                    ? `다음 단계: 노트에 넣으라는 요청이면 편집 도구로 ${snippet}을 그 노트에 넣으세요. 답에만 보인 차트는 노트에 저장되지 않습니다.`
                    : `Next: if the user asked for the chart in a note, insert ${snippet} into that note with an edit tool; a chart shown only in the reply is not saved.`;
        };
        const staticUse = snippet => `renders in notes too; put it in place of ${snippet} in a note an agent will export to HWPX; for PPTX pass chartId instead, to create_deck as slides[].chart`;
        const missingStaticLine = snippet => locale === 'ko'
            ? `staticBlock을 만들지 못했습니다(${staticBlockMissing === 'too_long' ? 'JSON이 2,000자를 넘음' : '지원하지 않는 입력'}). HWPX로 내보낼 노트에는 ${snippet}을 넣고 check_export로 그림이 되는지 확인하세요. PPTX의 create_deck에 쓰려면 ${staticBlockMissing === 'too_long' ? `${reduce} 줄여` : '지원하는 입력으로'} 다시 만드세요.`
            : `Could not make staticBlock (${staticBlockMissing === 'too_long' ? 'JSON exceeds 2,000 characters' : 'unsupported input'}). Insert ${snippet} in the note for HWPX and run check_export to see if it can be drawn as an image. For PPTX create_deck, ${staticBlockMissing === 'too_long' ? `reduce ${reduceEn} and build again` : 'build again with supported input'}.`;
        const filledKeys = ['analysis.type', 'type', 'series'].filter(key => Object.hasOwn(filled, key));
        let fillLine;
        if (filled.type || filled['analysis.type']) {
            const ko = locale === 'ko';
            const keys = { 'analysis.type': 'analysis.type을', type: 'type을', series: 'series를' };
            const parts = filledKeys.map(key => {
                const value = key === 'series' ? JSON.stringify(filled[key]) : filled[key];
                return ko ? `${keys[key]} ${value}로` : `${key} as ${value}`;
            });
            fillLine = ko ? `${parts.join(', ')} 채웠습니다.`
                : `Filled ${parts.length > 1 ? `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}` : parts[0]}.`;
        } else if (defaultSeries) fillLine = locale === 'ko' ? 'series를 [{column:"value"}]로 채웠습니다.' : 'Filled series with [{column:"value"}].';
        const appliedArgs = [
            ...alias,
            ...(normalizedArgs ?? []),
            ...changes.map(change => change.entry),
            ...(filled['analysis.type'] ? [`source.analysis.type → ${filled['analysis.type']}`] : []),
            ...(filled.type ? [`type → ${filled.type}`] : [])
        ];
        const textLines = [
            ...(fillLine ? [fillLine] : []),
            ...(resolvedBasename ? [`${locale === 'ko' ? '자료' : 'Source'}: ${source.path}`] : []),
            chart.problems.length
                ? `${chart.problems.length} problem(s) found in the built chart:`
                : validator
                    ? "Built and checked a plotly block against Plotly's schema: no problems."
                    : 'Built a plotly block. Basic checks found no problems; call check_chart for full Plotly schema validation.',
            ...unitLines,
            ...periodLines,
            ...problemLines(chart.problems),
            ...adviceLines(chart.advice, locale),
            ...notes,
            ...(rankNote ? [rankNote] : []),
            ...(normalizedArgs?.includes('source.x → source.labels') ? [locale === 'ko' ? 'source.x 요청 → source.labels 적용 (범주 열 별칭).' : 'source.x requested → source.labels applied (category column alias).'] : []),
            ...(changes.length ? [`${locale === 'ko' ? '인자를 이렇게 읽었습니다' : 'Read the arguments as'}: ${changes.map(change => change[locale === 'ko' ? 'ko' : 'en']).join('; ')}.`] : []),
            ...(ignoredArgs.length ? [`${locale === 'ko' ? '쓰이지 않아 무시한 인자' : 'Ignored unused arguments'}: ${ignoredArgs.join(', ')}`] : []),
            ...selectionLines,
        ];
        const exportLine = snippet => staticBlock
            ? locale === 'ko'
                ? 'staticBlock도 노트에서 차트로 그려집니다. HWPX로 내보낼 노트에는 staticBlock을 넣으세요. 짧아서 그대로 옮기기 쉽습니다. plotly 블록도 HWPX Exporter가 그림으로 담습니다(check_export로 확인). PPTX의 create_deck·check_deck에는 차트 내용을 옮겨 적지 않고 번호만 줍니다: slides[].chart = "' + chartId + '". 노트에는 번호가 아니라 블록을 넣습니다.'
                : 'staticBlock also renders as a chart in notes. In a note that will be exported to HWPX insert staticBlock: it is short and easy to copy exactly. HWPX Exporter also draws plotly blocks as images (check_export tells which). For PPTX, give create_deck or check_deck the id only, without copying the chart: slides[].chart = "' + chartId + '". A note takes the block, not the id.'
            : missingStaticLine(snippet);
        const resultText = snippet => [...textLines, exportLine(snippet), ...lines, ...averagedLines, ...courseLines(told, locale), nextStep(snippet)].join('\n');
        let block = `\`\`\`plotly\n${yaml}\n\`\`\``;
        if (joinInfo) textLines.splice(1, 0, joinResultLine(joinInfo, locale));
        const sourcePrefix = locale === 'ko' ? '자료: ' : 'Source: ';
        const caption = source ? args.caption ?? args.sourceCaption : undefined;
        const reportSnippet = [block, ...(lines.length ? [lines.map(line => `- ${line}`).join('\n')] : []), ...(caption ? [caption.startsWith(sourcePrefix) ? caption : `${sourcePrefix}${caption}`] : [])].join('\n\n');
        const result = {
            content: [{ type: 'text', text: resultText('reportSnippet') }],
            structuredContent: { valid: chart.problems.length === 0, problems: chart.problems.length, ...(chart.advice.length ? { advice: chart.advice } : {}), ...(staticBlock ? { chartId, staticBlock, staticBlockUse: staticUse('reportSnippet') } : { staticBlockMissing }), ...(ignoredArgs.length ? { ignoredArgs } : {}), ...(appliedArgs.length ? { normalizedArgs: appliedArgs } : {}), ...(Object.keys(filled).length ? { filled } : {}), ...(source ? { source } : {}), ...(source?.labelPrefix ? { labelPrefix: source.labelPrefix } : {}), facts: publicFacts(told), ...(draft ? { titleDraft: draft } : {}), factLines: lines, reportSnippet },
            ...(resource ? { _meta: resource } : {})
        };
        if (joinInfo) result.structuredContent.join = joinInfo;
        if (source?.analysis?.type === 'pivot' && resultLength(result.content, result.structuredContent) > DATA_RESULT_CHARS) {
            const compactYaml = [provenance, recipe, JSON.stringify(definition)].filter(Boolean).join('\n');
            const compactBlock = `\`\`\`plotly\n${compactYaml}\n\`\`\``;
            result.structuredContent.reportSnippet = compactBlock + reportSnippet.slice(block.length);
            block = compactBlock;
        }
        if (resultLength(result.content, result.structuredContent) > DATA_RESULT_CHARS) {
            if (source?.analysis?.type === 'pivot') throw new AgentToolError('RESULT_TOO_LARGE', pivotSizeError('source.analysis.filter', locale), true);
            result.content[0].text = resultText('block');
            if (staticBlock) result.structuredContent.staticBlockUse = staticUse('block');
            delete result.structuredContent.reportSnippet;
            Object.assign(result.structuredContent, { block, snippetOmitted: 'too_long' });
            result.content[0].text += `\n${block}`;
            const length = resultLength(result.content, result.structuredContent);
            if (length > DATA_RESULT_CHARS) throw new AgentToolError('RESULT_TOO_LARGE', locale === 'ko' ? `${length}자: ${reduce} 줄이세요.` : `${length} characters: reduce ${reduceEn}.`, true);
        }
        return result;
    }
    const profileForPerson = ({ dataset }) => ({
        ...profile(dataset, 0, dataset.headers.length),
        rowIssueCount: dataset.irregularRows ?? 0,
        rowIssues: dataset.rowIssues ?? [],
        overflow: dataset.overflow
    });
    const suggestForPerson = async (snapshot, { function: aggregate, ...args } = {}, current = () => true) => {
        const { path, dataset } = snapshot;
        const result = suggestChart(dataset, { ...args, path, ...(dataset.table ? { table: dataset.table.index } : {}) }, locale, {
            byShape: true, aggregate: ['sum', 'mean'].includes(aggregate) ? aggregate : undefined
        });
        for (const candidate of result.candidates) {
            if (!current()) break;
            if (!candidate.build) continue;
            try {
                const built = (await buildChart(candidate.build, snapshot)).structuredContent;
                if (!built.valid || !(built.facts?.scope?.valid > 0)) {
                    candidate.failure = { code: built.valid ? 'NO_VALID_DATA' : 'INVALID_CHART', problems: built.problems };
                } else {
                    candidate.built = built;
                }
            }
            catch (error) {
                candidate.failure = { code: error instanceof AgentToolError ? error.code : 'INTERNAL', message: error?.message };
            }
        }
        return result;
    };
    return {
        protocol: 'agentinterop',
        profileForPerson,
        suggestForPerson,
        protocolVersion: 1,
        describe: () => Promise.resolve(descriptor),
        // Host-only members (host-capabilities-v1): own data properties, so a host reads them without running code.
        describeAssets: () => {
            if (disposed) throw new Error('The plugin has been unloaded.');
            return describeAgentAssets();
        },
        readAsset: request => {
            if (disposed) throw new Error('The plugin has been unloaded.');
            return readAgentAsset(request);
        },
        callTool: (name, args, ctx) => __awaiter(void 0, void 0, void 0, function* () {
            try {
                if (disposed) {
                    throw new AgentToolError('DISPOSED', 'The plugin has been unloaded.');
                }
                if (!Object.prototype.hasOwnProperty.call(handlers, name)) {
                    throw new AgentToolError('UNKNOWN_TOOL', `Unknown tool: ${name}`);
                }
                refuseSourcePaths(name, args || {});
                const result = yield handlers[name](args || {}, ctx);
                if (ctx && ctx.signal && ctx.signal.aborted) {
                    throw new AgentToolError('CANCELLED', 'The call was cancelled.');
                }
                return result;
            }
            catch (error) {
                const known = error instanceof AgentToolError;
                const code = known ? error.code : 'INTERNAL';
                const retryable = known && error.retryable;
                return {
                    isError: true,
                    content: [{ type: 'text', text: known ? error.message : `Tool error: ${error && error.message ? error.message : error}` }],
                    structuredContent: { code, retryable },
                    _meta: { 'dev.agentinterop/error': { code, retryable }, ...(known ? error.resourceMeta : {}) }
                };
            }
        }),
        dispose: () => { disposed = true; }
    };
};

class ChartHandsSettingTab extends obsidian.PluginSettingTab {
    constructor(app, plugin) {
        super(app, plugin);
        this.plugin = plugin;
    }
    display() {
        const { containerEl } = this;
        const ko = getLocale() === 'ko';
        containerEl.empty();
        const introEl = containerEl.createDiv({ cls: 'setting-item-description' });
        introEl.createEl('p', { text: ko
            ? `차트를 넣으려면 노트에서 명령 팔레트의 "${NEW_PLOTLY_CHART_NAME()}"를 실행하거나, 편집기에서 오른쪽 클릭 › "${INSERT_PLOTLY_CHART_NAME()}"을 고르세요.`
            : `To add a chart, run "${NEW_PLOTLY_CHART_NAME()}" from the command palette in a note, or right-click in the editor and choose "${INSERT_PLOTLY_CHART_NAME()}".` });
        introEl.createEl('p', { text: ko
            ? 'plotly 코드 블록 안의 data·layout을 고치면 바로 다시 그려집니다.'
            : 'Edit data and layout inside the plotly code block and the chart redraws.' });
        introEl.createEl('p', { text: hostSkillStatusLine(this.app, getLocale()) });
        new obsidian.Setting(containerEl)
            .setName(ko ? '차트 너비 맞추기' : 'Fit chart width')
            .setDesc(ko ? '차트를 노트 너비에 맞춥니다. 코드 블록에 "fit: off", "fit: shrink" 또는 "fit: fill"을 추가하여 해당 차트의 설정을 바꿀 수 있습니다.' : 'Fit charts to the note width. Add "fit: off", "fit: shrink" or "fit: fill" to a code block to override this for that chart.')
            .addDropdown(dropdown => dropdown
            .addOption('shrink', ko ? '더 넓을 때만 축소' : 'Shrink only when wider')
            .addOption('fill', ko ? '항상 너비에 맞추기' : 'Always fill the width')
            .addOption('off', ko ? '끄기 (원래 크기)' : 'Off (original size)')
            .setValue(settings.fitWidth)
            .onChange(value => this.plugin.updateSetting('fitWidth', value)));
        new obsidian.Setting(containerEl)
            .setName(ko ? '축소할 때 가로세로 비율 유지' : 'Keep aspect ratio when shrinking')
            .setDesc(ko ? '너비와 함께 높이도 조절합니다. 끄면 높이는 설정된 값으로 유지됩니다.' : 'Scale the height along with the width. When off, the height stays as set.')
            .addToggle(toggle => toggle
            .setValue(settings.keepAspectRatio)
            .onChange(value => this.plugin.updateSetting('keepAspectRatio', value)));
        new obsidian.Setting(containerEl)
            .setName(ko ? 'PDF로 내보낼 때 페이지 너비에 맞추기' : 'Fit the page width when exporting to PDF')
            .setDesc(ko ? 'PDF로 내보내거나 인쇄할 때 페이지보다 넓은 차트를 페이지 너비로 축소하여 잘리지 않게 합니다.' : 'Scale charts wider than the page down to the page width when exporting to PDF or printing, so they are not clipped.')
            .addToggle(toggle => toggle
            .setValue(settings.printFit)
            .onChange(value => this.plugin.updateSetting('printFit', value)));
    }
}
class ChartHandsPlugin extends obsidian.Plugin {
    onload() {
        return __awaiter(this, void 0, void 0, function* () {
            initLocale();
            this.unloaded = false;
            this.renderChildren = new Set();
                        this.librariesPromise = null;
            this.layoutReady = new Promise(resolve => {
                this.resolveLayoutReady = resolve;
                this.app.workspace.onLayoutReady(resolve);
            });
            yield this.loadSettings();
            if (this.unloaded) {
                return;
            }
            this.loadLibrariesApi = () => {
                if (this.unloaded) {
                    return Promise.reject(new Error('Chart Hands is unloaded.'));
                }
                if (!this.bothLibrariesPromise) {
                    this.bothLibrariesPromise = Promise.all([this.ensureLibraries(), loadD3(this)])
                        .then(([plotly, d3]) => {
                            if (this.unloaded) {
                                throw new Error('Chart Hands is unloaded.');
                            }
                            return { Plotly: plotly, d3 };
                        })
                        .catch(error => { this.bothLibrariesPromise = null; throw error; });
                }
                return this.bothLibrariesPromise;
            };
            window.loadPlotlyLibraries = this.loadLibrariesApi;
            this.renderApi = async (...args) => {
                if (this.unloaded) {
                    throw new Error('Chart Hands is unloaded.');
                }
                await this.ensureLibraries();
                if (this.unloaded) {
                    throw new Error('Chart Hands is unloaded.');
                }
                return renderPlotly(...args);
            };
            window.renderPlotly = this.renderApi;
            this.registerMarkdownCodeBlockProcessor('chart-hands-static', async (content, el, ctx) => {
                if (this.unloaded) return;
                let cancelled = false;
                const child = new obsidian.MarkdownRenderChild(el);
                let chart;
                trackRenderChild(this.renderChildren, child, () => { cancelled = true; chart?.destroy(); });
                ctx.addChild(child);
                try {
                    const definition = parseStaticChart(content, { locale: getLocale() });
                    await this.ensureLibraries();
                    if (cancelled || this.unloaded) return;
                    chart = new PlotlyChart(el, definition.data, definition.layout, definition.config);
                    await chart.render();
                }
                catch (error) { if (!cancelled && !this.unloaded) showError(el, error); }
            });
                        this.registerMarkdownCodeBlockProcessor('plotly', async (content, el, ctx) => {
                if (this.unloaded) return;
                // A note may close while the libraries are loading.
                let cancelled = false;
                const child = new obsidian.MarkdownRenderChild(el);
                trackRenderChild(this.renderChildren, child, () => { cancelled = true; });
                ctx.addChild(child);
                try {
                    await this.ensureLibraries();
                    if (!cancelled && !this.unloaded) return preprocessor(content, el, ctx, this.renderChildren);
                }
                catch (error) {
                    if (!cancelled && !this.unloaded) showError(el, error);
                }
            });
            this.addCommand({
                id: "add-plotly-example",
                name: NEW_PLOTLY_CHART_NAME(),
                editorCallback: (editor, view) => newPlotlyChart(editor)
            });
            this.addCommand({
                id: "add-plotly-dataviewjs-example",
                name: NEW_PLOTLY_CHART_BY_DATAVIEWJS_NAME(),
                editorCallback: (editor, view) => newPlotlyChartByDataviewjs(editor, this.app)
            });
            const { workspace } = this.app;
            const findCursorTable = cursorTableFinder();
            const tableTarget = (editor, info) => {
                if (!(info instanceof obsidian.MarkdownView) || !(info.file instanceof obsidian.TFile)) return;
                const captured = findCursorTable(editor, getLocale());
                if (captured) return { file: info.file, leaf: info.leaf, table: captured.table.index, captured: { ...captured, editor } };
            };
            let opening = 0;
            const open = (section, target) => {
                const request = ++opening;
                const current = () => request === opening && !this.unloaded;
                void openDataView(workspace, section, target, current).catch(() => {
                    if (current()) notifyDataViewUnavailable();
                });
            };
            const remember = leaf => {
                if (markdownLeaf(leaf, undefined, true)) this.lastNoteLeaf = leaf;
            };
            const rememberActive = () => remember(workspace.getActiveViewOfType(obsidian.MarkdownView)?.leaf);
            this.registerEvent(workspace.on('active-leaf-change', remember));
            this.registerEvent(workspace.on('file-open', rememberActive));
            const labels = entryLabels();
            const addDataItems = (menu, getTarget, titles = labels) => {
                for (const section of ['profile', 'chart']) {
                    menu.addItem(item => item.setTitle(titles[section]).setIcon(chartPanelIcon()).onClick(() => open(section, getTarget())));
                }
            };
            this.addCommand({
                id: 'profile-table-at-cursor',
                name: labels.profileCommand,
                editorCheckCallback: (checking, editor, info) => {
                    const target = tableTarget(editor, info);
                    if (!target) return false;
                    if (!checking) open('profile', target);
                    return true;
                }
            });
            this.addCommand({
                id: 'chart-table-at-cursor',
                name: labels.chartCommand,
                editorCheckCallback: (checking, editor, info) => {
                    const target = tableTarget(editor, info);
                    if (!target) return false;
                    if (!checking) open('chart', target);
                    return true;
                }
            });
            this.registerEvent(workspace.on('editor-menu', (menu, editor, info) => {
                menu.addItem(item => item
                    .setTitle(INSERT_PLOTLY_CHART_NAME())
                    .setIcon(typeof obsidian.getIcon === 'function' && !obsidian.getIcon('bar-chart-3') ? 'bar-chart' : 'bar-chart-3')
                    .onClick(() => newPlotlyChart(editor)));
                const target = tableTarget(editor, info);
                if (target) addDataItems(menu, () => target);
            }));
            this.registerEvent(workspace.on('file-menu', (menu, file) => {
                if (!(file instanceof obsidian.TFile)) return;
                const extension = file.extension.toLowerCase();
                if (extension === 'csv') addDataItems(menu, () => ({ file }));
                if (extension === 'md' && this.app.metadataCache?.getFileCache(file)?.sections?.some(section => section.type === 'table')) {
                    addDataItems(menu, () => {
                        const view = workspace.getActiveViewOfType(obsidian.MarkdownView);
                        const target = view?.file === file && view.editor && tableTarget(view.editor, view);
                        return target || { file, table: 1 };
                    }, { profile: labels.profileNote, chart: labels.chartNote });
                }
            }));
            this.addSettingTab(new ChartHandsSettingTab(this.app, this));
            // Self-exposed chart tools (agentinterop v1). An agent host finds the provider under the Symbol.
            this.chartIds = createChartIds();
            this.agentProvider = createAgentProvider(this);
            const dataViewHost = { provider: this.agentProvider, format: 'interactive', lastNote: () => this.lastNoteLeaf };
            this.registerView(DATA_VIEW_TYPE, leaf => createDataView(leaf, dataViewHost));
            Object.defineProperty(this, AGENT_CAPABILITY_PROVIDER, { value: this.agentProvider, configurable: true, enumerable: false, writable: false });
            Object.defineProperty(this, STATIC_CHART_API, { value: Object.freeze({
                protocol: 'chart-hands-static', version: 1,
                render: async (source, signal) => {
                    if (this.unloaded) throw new Error('Chart Hands is unloaded.');
                    // The generation signal aborts a running render when the plugin unloads.
                    this.abortController ??= new AbortController();
                    const linked = linkSignals(signal ? [signal, this.abortController.signal] : [this.abortController.signal]);
                    try {
                        return await renderStaticChart(this.chartIds.resolve(source, getLocale()), { document, loadPlotly: () => loadPlotly(this), signal: linked.signal, locale: getLocale() });
                    }
                    finally {
                        linked.dispose();
                    }
                }
            }), configurable: true, enumerable: false, writable: false });
            const blockImage = createBlockImageApi({
                parseChartYaml, parseStaticChart, getLocale,
                document: typeof document === 'undefined' ? undefined : document, loadPlotly: () => loadPlotly(this)
            });
            Object.defineProperty(this, BLOCK_IMAGE_API, { value: Object.freeze({
                ...blockImage,
                render: async (language, source, signal) => {
                    this.abortController ??= new AbortController();
                    if (this.unloaded) this.abortController.abort();
                    const linked = linkSignals(signal ? [signal, this.abortController.signal] : [this.abortController.signal]);
                    try {
                        return await blockImage.render(language, source, linked.signal);
                    }
                    finally {
                        linked.dispose();
                    }
                }
            }), configurable: true, enumerable: false, writable: false });
            this.app.workspace.onLayoutReady(() => {
                if (!this.unloaded) {
                    rememberActive();
                    this.app.workspace.trigger(PROVIDERS_CHANGED_EVENT);
                }
            });
        });
    }
    ensureLibraries() {
        if (this.unloaded) return Promise.reject(new Error('Chart Hands is unloaded.'));
        if (!this.librariesPromise) {
            this.librariesPromise = (async () => {
                await this.layoutReady;
                if (this.unloaded) throw new Error('Chart Hands is unloaded.');
                const notice = new obsidian.Notice(getLocale() === 'ko' ? 'Chart Hands: Plotly와 D3를 불러오는 중…' : 'Chart Hands: loading Plotly and D3…', 0);
                this.loadingNotice = notice;
                try {
                    // Yield once so the ready layout and loading notice can be painted.
                    await new Promise(resolve => window.setTimeout(resolve, 0));
                    await loadPlotly(this);
                    if (this.unloaded) throw new Error('Chart Hands is unloaded.');
                    this.Plotly = Plotly;
                    return Plotly;
                }
                catch (error) {
                    if (!this.unloaded) new obsidian.Notice((getLocale() === 'ko' ? 'Chart Hands: Plotly를 불러오지 못했습니다. 다음 사용 시 다시 시도합니다.' : 'Chart Hands: could not load Plotly. It will retry on next use.') + `
${error.message}`, 8000);
                    throw error;
                }
                finally {
                    notice.hide();
                    this.loadingNotice = null;
                }
            })().catch(error => {
                this.librariesPromise = null;
                throw error;
            });
        }
        return this.librariesPromise;
    }
    loadSettings() {
        return __awaiter(this, void 0, void 0, function* () {
            settings = Object.assign({}, DEFAULT_SETTINGS, yield this.loadData());
            if (!FIT_MODES.contains(settings.fitWidth)) {
                settings.fitWidth = DEFAULT_SETTINGS.fitWidth;
            }
        });
    }
    updateSetting(key, value) {
        settings[key] = value;
        rerenderCharts();
        return this.saveData(settings);
    }
    onunload() {
        this.unloaded = true;
        this.lastNoteLeaf = undefined;
        for (const { view } of this.app.workspace.getLeavesOfType(DATA_VIEW_TYPE)) {
            if (view instanceof obsidian.ItemView && view.getViewType() === DATA_VIEW_TYPE) view.dispose();
        }
        this.resolveLayoutReady();
        if (this.abortController) this.abortController.abort();
        if (this.loadingNotice) this.loadingNotice.hide();
        if (window.renderPlotly === this.renderApi) delete window.renderPlotly;
        if (window.loadPlotlyLibraries === this.loadLibrariesApi) delete window.loadPlotlyLibraries;
        if (Plotly && window.Plotly === Plotly) delete window.Plotly;
        if (d3Lib && window.d3 === d3Lib) delete window.d3;
        if (this.agentProvider) {
            this.agentProvider.dispose();
            this.agentProvider = undefined;
        }
        delete this[AGENT_CAPABILITY_PROVIDER];
        delete this[STATIC_CHART_API];
        delete this[BLOCK_IMAGE_API];
        this.app.workspace.trigger(PROVIDERS_CHANGED_EVENT);
        if (this.renderChildren) releaseRenderChildren(this.renderChildren);
        liveCharts.forEach(ref => {
            const chart = ref.deref();
            if (chart) {
                // One chart failing to clean up must not keep the others alive.
                try {
                    chart.destroy();
                }
                catch (error) {
                    console.error(error);
                }
            }
        });
        liveCharts.clear();
    }
}


export default ChartHandsPlugin;
// For tests outside Obsidian; Obsidian itself only uses the default export.
export { blockInsertion, createAgentProvider, hostSkillStatusLine, DATA_RESULT_CHARS, isDataviewEnabled };
export { getLocale, resolveLocale, setLocaleForTests } from './locale.js';


