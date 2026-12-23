import { isBuilderCaption } from './chart-builder.js';

const ENTITY_OR_CHAR = /&(?:#\d+|#x[\da-f]+|[a-z]+);|./giu;
const BREAK_AFTER = /^[/·,]$/;
// A tag, MathJax or a line break of its own; a lone comparison sign is plain text.
const UNWRAPPABLE = /<[^<>]*>|[$\r\n]/u;
const NAMED_ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
const RIGHT_PAD = 8;
const MAX_LINES = 4;

const finitePositive = value => typeof value === 'number' && Number.isFinite(value) && value > 0;

function decodeToken(token) {
    if (token.length < 4 || token[0] !== '&' || token[token.length - 1] !== ';') return token;
    const body = token.slice(1, -1);
    if (body[0] === '#') {
        const code = body[1] === 'x' || body[1] === 'X' ? parseInt(body.slice(2), 16) : Number(body.slice(1));
        return Number.isInteger(code) && code >= 0 && code <= 0x10ffff ? String.fromCodePoint(code) : token;
    }
    return NAMED_ENTITIES[body.toLowerCase()] ?? token;
}

const decodeText = value => (value.match(ENTITY_OR_CHAR) ?? []).map(decodeToken).join('');

// Fill each line with as many tokens as fit, keeping HTML entities intact and capping at maxLines.
export function wrapCaption(text, maxWidth, measureWidth, maxLines = MAX_LINES) {
    if (typeof text !== 'string' || !text || UNWRAPPABLE.test(text) || !finitePositive(maxWidth)) return text;
    const tokens = text.match(ENTITY_OR_CHAR) ?? [];
    if (tokens.length < 2) return text;
    const widthOf = slice => measureWidth(slice.join(''));
    if (widthOf(tokens) <= maxWidth) return text;
    const lines = [];
    let start = 0;
    while (start < tokens.length && lines.length < maxLines) {
        if (lines.length === maxLines - 1) {
            const rest = tokens.slice(start).join('').trimStart();
            if (rest) lines.push(rest);
            break;
        }
        const remaining = tokens.slice(start);
        if (widthOf(remaining) <= maxWidth) {
            lines.push(remaining.join(''));
            break;
        }
        let lo = start + 1, hi = tokens.length;
        while (lo < hi) {
            const mid = Math.ceil((lo + hi) / 2);
            if (widthOf(tokens.slice(start, mid)) <= maxWidth) lo = mid;
            else hi = mid - 1;
        }
        const fit = Math.max(start + 1, lo);
        const half = start + Math.floor((fit - start) / 2);
        let space = -1;
        for (let i = Math.min(fit, tokens.length - 1); i >= half; i--) {
            if (/\s/u.test(tokens[i])) { space = i; break; }
        }
        let end, next;
        if (space >= half && space > start) {
            end = space;
            next = space + 1;
            while (next < tokens.length && /\s/u.test(tokens[next])) next++;
        }
        else {
            let separator = -1;
            for (let i = fit - 1; i >= half; i--) {
                if (BREAK_AFTER.test(tokens[i])) { separator = i; break; }
            }
            if (separator >= half) {
                end = separator + 1;
                next = separator + 1;
                while (next < tokens.length && /\s/u.test(tokens[next])) next++;
            }
            else {
                end = fit;
                next = fit;
            }
        }
        lines.push(tokens.slice(start, end).join('').trimEnd());
        start = next;
    }
    return lines.join('<br>');
}

export const captionIndices = layout => (layout?.annotations || []).reduce((indices, annotation, index) => {
    if (isBuilderCaption(annotation)) indices.push(index);
    return indices;
}, []);

export function captionTarget(plotBottom, decorationBottoms, captionHeight, margin) {
    const below = Math.max(0, ...decorationBottoms.map(bottom => bottom - plotBottom));
    return { yshift: -(below + 8), margin: Math.max(margin || 0, below + 8 + captionHeight + 6) };
}

// Rectangles are converted back to Plotly units when a print viewBox scales the SVG.
export function measure(gd, indices) {
    const full = gd._fullLayout;
    const svg = gd.querySelector('.svg-container > .main-svg');
    const rect = svg?.getBoundingClientRect();
    if (!full?._size || !finitePositive(rect?.height) || !finitePositive(full.height)
        || !Number.isFinite(rect.top) || !Number.isFinite(full._size.t) || !Number.isFinite(full._size.h)) return null;
    const scale = full.height / rect.height;
    const bottom = element => (element.getBoundingClientRect().bottom - rect.top) * scale;
    const visible = element => {
        const box = element.getBoundingClientRect();
        const style = element.ownerDocument?.defaultView?.getComputedStyle(element);
        return finitePositive(box?.width) && finitePositive(box?.height) && Number.isFinite(box.bottom)
            && style?.display !== 'none' && style?.visibility !== 'hidden';
    };
    const annotations = indices.map(index => gd.querySelector(`.infolayer .annotation[data-index="${index}"]`)).filter(Boolean);
    const decorations = [...gd.querySelectorAll('.main-svg text, .legend, .rangeslider-container')]
        .filter(element => !element.closest('.hoverlayer') && !annotations.some(annotation => annotation.contains(element)))
        .filter(visible);
    const heights = annotations.filter(visible).map(element => element.getBoundingClientRect().height * scale);
    if (!heights.length) return null;
    return captionTarget(full._size.t + full._size.h, decorations.map(bottom), Math.max(...heights), gd.layout?.margin?.b ?? full.margin?.b ?? 0);
}

function measureCaptionBox(gd, index) {
    const figure = gd.querySelector?.('.svg-container > .main-svg')?.getBoundingClientRect?.();
    const element = gd.querySelector?.(`.infolayer .annotation[data-index="${index}"]`);
    if (!figure || !finitePositive(figure.width) || !finitePositive(figure.height) || !Number.isFinite(figure.left) || !element) return null;
    const box = element.getBoundingClientRect?.();
    if (!box || !finitePositive(box.width) || !finitePositive(box.height) || !Number.isFinite(box.left)) return null;
    const rows = typeof element.querySelectorAll === 'function' ? [...element.querySelectorAll('tspan.line')] : [];
    const rowWidths = rows.map(row => row.getBoundingClientRect?.().width).filter(finitePositive);
    const widest = rowWidths.length ? Math.max(...rowWidths) : box.width;
    const available = figure.width - Math.max(0, box.left - figure.left) - RIGHT_PAD;
    return { figureWidth: figure.width, widest, rowWidths, available, element };
}

function createTextMeasurer(gd, element, text, measuredWidth) {
    const textEl = typeof element.querySelector === 'function' ? (element.querySelector('text') ?? element) : element;
    const style = textEl.ownerDocument?.defaultView?.getComputedStyle?.(textEl);
    const doc = textEl.ownerDocument ?? gd.ownerDocument;
    const ctx = typeof doc?.createElement === 'function' ? doc.createElement('canvas')?.getContext?.('2d') : null;
    if (ctx && typeof ctx.measureText === 'function') {
        if (style?.font) ctx.font = style.font;
        else if (style?.fontSize) ctx.font = `${style.fontStyle || ''} ${style.fontWeight || ''} ${style.fontSize} ${style.fontFamily || 'sans-serif'}`.trim();
        const whole = ctx.measureText(decodeText(text))?.width;
        if (finitePositive(whole)) {
            const scale = measuredWidth / whole;
            return piece => ctx.measureText(decodeText(piece)).width * scale;
        }
    }
    const weight = value => [...decodeText(value)].reduce((sum, ch) => sum + (/[\u1100-\uFFDC]/.test(ch) ? 1 : /[.,\s]/.test(ch) ? 0.3 : 0.58), 0);
    const whole = weight(text);
    const scale = finitePositive(whole) ? measuredWidth / whole : 1;
    return piece => weight(piece) * scale;
}

// Returns false when the chart could not be measured (drawn before it had a size); the caller places it again later.
export async function placeCaptions(plotly, gd, indices, isLive = () => true) {
    if (!indices.length || typeof plotly.relayout !== 'function') return true;
    for (let pass = 0; pass < 3 && isLive(); pass++) {
        const target = measure(gd, indices);
        if (!target) return pass > 0;
        const changes = {};
        for (const index of indices) {
            const annotation = gd.layout?.annotations?.[index];
            if (!annotation) continue;
            if (Math.abs((annotation.y ?? 0) * (gd._fullLayout?._size?.h || 0)) > 1) changes[`annotations[${index}].y`] = 0;
            if (Math.abs((annotation.yshift || 0) - target.yshift) > 1) changes[`annotations[${index}].yshift`] = target.yshift;
        }
        if (target.margin - (gd.layout?.margin?.b ?? gd._fullLayout?.margin?.b ?? 0) > 1) changes['margin.b'] = target.margin;
        if (!Object.keys(changes).length || !isLive()) return true;
        await plotly.relayout(gd, changes);
        if (!isLive()) return true;
    }
    return true;
}

export function captionsPlacer(layout) {
    const indices = captionIndices(layout);
    const entries = indices.map(index => {
        const annotation = layout?.annotations?.[index];
        const text = annotation?.text;
        return {
            index,
            original: text,
            align: annotation?.align,
            wrappable: typeof text === 'string' && !UNWRAPPABLE.test(text)
        };
    });
    const originalBottom = layout?.margin?.b;
    let placed;
    return async (plotly, gd, isLive = () => true) => {
        if (!indices.length || typeof plotly.relayout !== 'function' || !isLive()) return true;
        const full = gd._fullLayout;
        const figure = gd.querySelector?.('.svg-container > .main-svg')?.getBoundingClientRect?.();
        if (!full?._size || !figure || !finitePositive(figure.width) || !finitePositive(figure.height) || !finitePositive(full.height)) return false;
        const currentText = index => gd.layout?.annotations?.[index]?.text;
        const matchesPlaced = placed
            && placed.width === figure.width
            && placed.plotWidth === full.width
            && entries.every(({ index }) => placed.texts.get(index) === currentText(index));
        if (!matchesPlaced) {
            const { width } = figure, plotWidth = full.width;
            const baseBottom = originalBottom ?? placed?.baseBottom ?? full.margin?.b ?? 0;
            const restore = {};
            for (const entry of entries) {
                if (!entry.wrappable) continue;
                const current = currentText(entry.index);
                const lastText = placed?.texts.get(entry.index);
                if (current !== entry.original && current !== lastText) continue;
                if (current !== entry.original) {
                    restore[`annotations[${entry.index}].text`] = entry.original;
                    restore[`annotations[${entry.index}].align`] = entry.align ?? null;
                }
            }
            if (Object.keys(restore).length) {
                const currentBottom = gd.layout?.margin?.b ?? full.margin?.b ?? 0;
                if (Math.abs(currentBottom - baseBottom) > 1) restore['margin.b'] = baseBottom;
                await plotly.relayout(gd, restore);
                if (!isLive()) return true;
            }
            for (const entry of entries) {
                if (!entry.wrappable || currentText(entry.index) !== entry.original) continue;
                const box = measureCaptionBox(gd, entry.index);
                if (!box || !finitePositive(box.available) || box.widest <= box.available + 1) continue;
                const measureWidth = createTextMeasurer(gd, box.element, entry.original, box.widest);
                let targetWidth = box.available;
                let wrapped = wrapCaption(entry.original, targetWidth, measureWidth);
                if (wrapped === entry.original) continue;
                await plotly.relayout(gd, {
                    [`annotations[${entry.index}].text`]: wrapped,
                    [`annotations[${entry.index}].align`]: 'left'
                });
                if (!isLive()) return true;
                for (let retry = 0; retry < 2 && isLive(); retry++) {
                    const check = measureCaptionBox(gd, entry.index);
                    if (!check || !finitePositive(check.available)) break;
                    const lineCount = wrapped.split('<br>').length;
                    const checkedWidth = lineCount >= MAX_LINES
                        ? (check.rowWidths.length >= MAX_LINES ? Math.max(...check.rowWidths.slice(0, MAX_LINES - 1)) : 0)
                        : check.widest;
                    if (checkedWidth <= check.available + 1) break;
                    const nextTarget = targetWidth * (check.available / checkedWidth) * 0.98;
                    if (!finitePositive(nextTarget) || nextTarget >= targetWidth) break;
                    targetWidth = nextTarget;
                    const tighter = wrapCaption(entry.original, targetWidth, measureWidth);
                    if (tighter === wrapped) break;
                    wrapped = tighter;
                    await plotly.relayout(gd, {
                        [`annotations[${entry.index}].text`]: wrapped,
                        [`annotations[${entry.index}].align`]: 'left'
                    });
                    if (!isLive()) return true;
                }
            }
            if (!isLive()) return true;
            const ok = await placeCaptions(plotly, gd, indices, isLive);
            if (!ok) return false;
            // The widths the lines were made for: after a resize in the meantime the next run starts over.
            placed = {
                width,
                plotWidth,
                baseBottom,
                texts: new Map(entries.map(({ index }) => [index, currentText(index)]))
            };
            return true;
        }
        return placeCaptions(plotly, gd, indices, isLive);
    };
}

// Serializes placement for one chart. A redraw that arrives while placement runs (a resize, or placement's own
// relayout) runs placement once more afterwards instead of being dropped, up to three rounds. `pending` stays true
// while the chart has not been measured, so the caller can place it once it gets a size.
export function captionPlacer(place) {
    let running = false, again = false, pending = false;
    return {
        get pending() { return pending; },
        async run() {
            if (running) { again = true; return; }
            running = true;
            try {
                for (let round = 0; round < 3; round++) {
                    again = false;
                    pending = (await place()) === false;
                    if (!again) break;
                }
            }
            finally { running = false; }
        }
    };
}
