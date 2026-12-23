// Finds category labels that Plotly threw away: with no axis type given it reads labels that mostly look like
// numbers or dates as such, and drops the points whose label it cannot read. Pure: reads the drawn figure only.
const MISSING_MARKS = new Set(['', '-', '–', '—', '.', 'n/a', 'na', 'null', 'nan', 'none']);

function parseAxis(id, fallback) {
    const raw = typeof id === 'string' && id ? id : fallback;
    const match = /^([xy])(\d*)$/.exec(raw);
    if (!match) {
        return null;
    }
    const suffix = match[2] === '1' ? '' : match[2];
    return { letter: match[1], id: `${match[1]}${suffix}`, key: `${match[1]}axis${suffix}` };
}

function hasNumericPlacement(items, axis) {
    if (!Array.isArray(items)) {
        return false;
    }
    const refKey = `${axis.letter}ref`;
    const coords = axis.letter === 'x' ? ['x', 'x0', 'x1'] : ['y', 'y0', 'y1'];
    return items.some(item => {
        if (!item || typeof item !== 'object') {
            return false;
        }
        if (parseAxis(item[refKey], axis.letter)?.id !== axis.id) {
            return false;
        }
        return coords.some(coord => typeof item[coord] === 'number');
    });
}

function drawsLines(trace) {
    if (trace.stackgroup) {
        return true;
    }
    if (trace.mode === undefined || trace.mode === null || trace.mode === '') {
        return true;
    }
    return typeof trace.mode === 'string' && trace.mode.includes('lines');
}

function hasValue(value) {
    if (typeof value === 'number') {
        return Number.isFinite(value);
    }
    if (typeof value !== 'string') {
        return false;
    }
    const cleaned = value.trim().replace(/,/g, '');
    return cleaned !== '' && Number.isFinite(Number(cleaned));
}

function isMissingMark(label) {
    return MISSING_MARKS.has(label.trim().toLowerCase());
}

/**
 * The layout keys ('xaxis', 'yaxis', 'xaxis2' …) of the axes to switch to categories. `layout` is the one the author
 * wrote: Plotly writes the type it chose into the layout of the drawn figure.
 */
export function droppedLabelAxes(gd, layout) {
    const fullData = gd?._fullData;
    const fullLayout = gd?._fullLayout;
    if (!Array.isArray(fullData) || !fullLayout || typeof fullLayout !== 'object') {
        return [];
    }
    const dropped = new Set();
    for (const trace of fullData) {
        if (!trace || typeof trace !== 'object' || trace.visible !== true) {
            continue;
        }
        const type = trace.type ?? 'scatter';
        let labelProp;
        let valueProp;
        if (type === 'bar' || type === 'waterfall') {
            if (trace.orientation === 'h') {
                labelProp = 'y';
                valueProp = 'x';
            }
            else {
                labelProp = 'x';
                valueProp = 'y';
            }
        }
        else if (type === 'scatter' && drawsLines(trace)) {
            labelProp = 'x';
            valueProp = 'y';
        }
        else {
            continue;
        }
        const axis = parseAxis(trace[`${labelProp}axis`], labelProp);
        if (!axis || dropped.has(axis.key)) {
            continue;
        }
        const authorAxis = layout?.[axis.key];
        if (authorAxis && typeof authorAxis === 'object' && (authorAxis.type != null || authorAxis.range != null)) {
            continue;
        }
        const fullAxis = fullLayout[axis.key];
        if (!fullAxis || (fullAxis.type !== 'linear' && fullAxis.type !== 'date') || typeof fullAxis.d2c !== 'function') {
            continue;
        }
        if (hasNumericPlacement(layout?.shapes, axis) || hasNumericPlacement(layout?.annotations, axis)) {
            continue;
        }
        const labels = trace[labelProp];
        const values = trace[valueProp];
        if (!Array.isArray(labels) || !Array.isArray(values)) {
            continue;
        }
        const count = Math.min(labels.length, values.length);
        for (let i = 0; i < count; i++) {
            const label = labels[i];
            if (typeof label !== 'string' || isMissingMark(label) || !hasValue(values[i])) {
                continue;
            }
            if (fullAxis.d2c(label) === undefined) {
                dropped.add(axis.key);
                break;
            }
        }
    }
    return [...dropped];
}
