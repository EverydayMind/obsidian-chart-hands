import { isBuilderCaption } from './chart-builder.js';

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
    if (!full?._size || !rect?.height || !full.height) return null;
    const scale = full.height / rect.height;
    const bottom = element => (element.getBoundingClientRect().bottom - rect.top) * scale;
    const visible = element => {
        const box = element.getBoundingClientRect();
        const style = element.ownerDocument?.defaultView?.getComputedStyle(element);
        return box.width > 0 && box.height > 0 && style?.display !== 'none' && style?.visibility !== 'hidden';
    };
    const annotations = indices.map(index => gd.querySelector(`.infolayer .annotation[data-index="${index}"]`)).filter(Boolean);
    const decorations = [...gd.querySelectorAll('.main-svg text, .legend, .rangeslider-container')]
        .filter(element => !element.closest('.hoverlayer') && !annotations.some(annotation => annotation.contains(element)))
        .filter(visible);
    const heights = annotations.filter(visible).map(element => element.getBoundingClientRect().height * scale);
    if (!heights.length) return null;
    return captionTarget(full._size.t + full._size.h, decorations.map(bottom), Math.max(...heights), gd.layout?.margin?.b ?? full.margin?.b ?? 0);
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
