// The keys a trace can take its values from, for every trace type including maps and WebGL.
const VALUE_KEYS = [
    'x', 'y', 'z', 'values', 'labels', 'ids', 'parents', 'r', 'theta', 'a', 'b', 'c', 'real', 'imag',
    'open', 'high', 'low', 'close', 'q1', 'median', 'q3', 'mean', 'lowerfence', 'upperfence',
    'lat', 'lon', 'locations', 'u', 'v', 'w', 'i', 'j', 'k', 'value'
];
const XY_TYPES = new Set(['scatter', 'scattergl', 'bar', 'waterfall', 'funnel', 'histogram', 'histogram2d', 'histogram2dcontour', 'box', 'violin']);
const isRecord = value => value !== null && typeof value === 'object' && !Array.isArray(value);

// Anything but null and an empty string is a value. Too large or too deep to look through counts as one.
function hasValue(list) {
    let left = 20000;
    const visit = (value, depth) => {
        if (--left < 0 || depth > 8) return true;
        return Array.isArray(value) ? value.some(item => visit(item, depth + 1)) : value !== null && value !== undefined && value !== '';
    };
    return Array.isArray(list) && visit(list, 0);
}

function emptyTrace(trace) {
    if (!isRecord(trace)) return false;
    const type = trace.type ?? 'scatter';
    if (type === 'indicator') return !hasValue([trace.value]);
    if (type === 'sankey') return !hasValue(trace.link?.value);
    // One axis alone is enough, Plotly counts up the other; an axis that is given but holds nothing draws nothing.
    if (XY_TYPES.has(type) && ['x', 'y'].some(key => Array.isArray(trace[key]) && !hasValue(trace[key]))) return true;
    const lists = [...VALUE_KEYS.map(key => trace[key]), trace.cells?.values, trace.header?.values,
        ...(Array.isArray(trace.dimensions) ? trace.dimensions.map(dimension => dimension?.values) : [])];
    // Values in another form, such as typed arrays, are not judged here.
    return !lists.some(list => Array.isArray(list) ? hasValue(list) : isRecord(list));
}

/** Whether a Plotly definition surely draws nothing. In doubt it is not empty. */
export function emptyChart(chart) {
    if (!Array.isArray(chart?.data) || !chart.data.length) return false;
    if (Array.isArray(chart.layout?.shapes) && chart.layout.shapes.length) return false;
    return chart.data.every(emptyTrace);
}

// Models sometimes write the arguments of build_chart into the block itself.
const hasToolArguments = chart => [chart, ...(Array.isArray(chart?.data) ? chart.data : [])].some(item =>
    isRecord(item) && ['source', 'series'].some(key => item[key] !== null && typeof item[key] === 'object'));

/** What to do about tool arguments inside a chart block, with a leading space, or nothing. */
export function toolArgumentHint(chart, locale) {
    if (!hasToolArguments(chart)) return '';
    return locale === 'ko'
        ? ' source와 series는 build_chart 도구의 인자입니다. build_chart를 불러 받은 블록을 그대로 넣으세요.'
        : ' source and series are arguments of the build_chart tool. Call build_chart and insert the block it returns as it is.';
}

export function staticToolArgumentHint(source, locale) {
    let chart;
    try { chart = JSON.parse(source); }
    catch { return ''; }
    const columns = Array.isArray(chart?.series) && chart.series.some(entry => isRecord(entry) && Object.hasOwn(entry, 'column'));
    return isRecord(chart?.source) || columns ? toolArgumentHint({ series: [] }, locale) : '';
}

export const emptyChartMessage = (chart, locale) => (locale === 'ko'
    ? '그릴 값이 없습니다. data의 트레이스에 x·y 같은 값 배열이 필요합니다.'
    : 'Nothing to draw: the traces in data need value arrays such as x and y.') + toolArgumentHint(chart, locale);
