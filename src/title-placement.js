// Keep encoded literal text intact when splitting a static title.
export function splitTitle(text) {
    const characters = text.match(/&(?:#\d+|#x[\da-f]+|[a-z]+);|./giu) ?? [];
    if (characters.length < 2) return null;
    const middle = characters.length / 2;
    let space = -1;
    characters.forEach((character, i) => {
        if (i > 0 && i < characters.length - 1 && /\s/u.test(character)
            && (space === -1 || Math.abs(i - middle) < Math.abs(space - middle))) space = i;
    });
    const index = space === -1 ? Math.floor(middle) : space;
    const left = characters.slice(0, index).join('').trimEnd();
    const right = characters.slice(index + (space === -1 ? 0 : 1)).join('').trimStart();
    return left && right ? `${left}<br>${right}` : null;
}

function measureTitle(gd) {
    const figure = gd.querySelector?.('.svg-container > .main-svg')?.getBoundingClientRect();
    const title = gd.querySelector?.('.g-gtitle .gtitle');
    if (!figure?.width || !title) return null;
    const box = title.getBoundingClientRect();
    if (!box.width || !box.height) return null;
    const rows = [...title.querySelectorAll('tspan.line')];
    const widest = rows.length ? Math.max(...rows.map(row => row.getBoundingClientRect().width)) : box.width;
    const width = figure.width - Math.max(0, box.left - figure.left);
    // Once centered or right-aligned text moves as it wraps, its total width is the comparison.
    const available = gd._fullLayout.title?.xanchor === 'left' ? width : figure.width;
    return { figureWidth: figure.width, widest, available, height: box.height };
}

export function titlePlacer(layout) {
    const original = layout?.title?.text;
    const wrapped = typeof original === 'string' && !/[<>$\r\n]/u.test(original) ? splitTitle(original) : null;
    const originalSize = layout?.title?.font?.size;
    const originalTop = layout?.margin?.t;
    let placed;
    return async (plotly, gd, isLive = () => true) => {
        if (!wrapped || typeof plotly.relayout !== 'function' || !isLive()) return true;
        let measurement = measureTitle(gd);
        if (!measurement) return false;
        const current = gd.layout?.title?.text;
        if (current !== wrapped && current !== original) return true;
        const full = gd._fullLayout;
        if (placed?.width === measurement.figureWidth && placed.plotWidth === full.width
            && placed.text === current && placed.size === full.title?.font?.size) return true;
        const size = originalSize ?? placed?.baseSize ?? full.title?.font?.size ?? 18;
        const top = originalTop ?? placed?.baseTop ?? full.margin?.t ?? 0;
        const pad = full.title?.xanchor === 'left' && !layout.title.pad?.l ? { 'title.pad.l': 8 } : {};
        if (current === wrapped || (Object.keys(pad).length && !gd.layout.title.pad?.l)) {
            await plotly.relayout(gd, { ...pad, 'title.text': original, 'title.font.size': size, 'margin.t': top });
            if (!isLive()) return true;
            measurement = measureTitle(gd);
            if (!measurement) return false;
        }
        if (measurement.widest > measurement.available + 1) {
            const scale = (gd._fullLayout.width || measurement.figureWidth) / measurement.figureWidth;
            // One more title line plus a gap: an auto-placed title sits in the middle of the top margin, so half of it clears a legend placed above the plot.
            await plotly.relayout(gd, { 'title.text': wrapped, 'margin.t': top + Math.ceil(measurement.height * scale) + 16 });
            if (!isLive()) return true;
            const lines = measureTitle(gd);
            if (lines && lines.widest > lines.available + 1) {
                await plotly.relayout(gd, { 'title.font.size': Math.max(1, size - 2) });
                if (!isLive()) return true;
            }
        }
        placed = { width: measurement.figureWidth, plotWidth: gd._fullLayout.width, text: gd.layout.title.text, size: gd._fullLayout.title?.font?.size, baseSize: size, baseTop: top };
        return true;
    };
}
