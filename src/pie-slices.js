import { inspectColumn } from './column-roles.js';
import { columnFacts } from './eda.js';
import { countsTwice, partsOfWhole, wholeText } from './parts-of-whole.js';
import { columnStatedUnit } from './unit-check.js';

// A pie shows how one whole is divided. In a table with a column for each part (a month by country) one row is the
// whole and the columns are the parts; taken as a series each, only the first was drawn, as one slice of 100 %.
const isRound = type => ['pie', 'donut'].includes(type), MOST_SERIES = 12;
/** One pie divides one quantity: kilograms and kilometres are no parts of a whole. */
const differentUnits = names => new Set(names.map(columnStatedUnit).filter(Boolean)).size > 1;

/** The labels and the one series of a pie over the columns of one row, or null when that is not what the series are. */
export function slicesAcross({ type, labels, series }) {
    if (!isRound(type) || !Array.isArray(labels) || labels.length !== 1 || !Array.isArray(series) || series.length < 2
        || !series.every(entry => Array.isArray(entry?.values) && entry.values.length === 1 && typeof entry.name === 'string' && entry.name.trim()
            && entry.quantity === undefined && !entry.secondary)) return null;
    const names = series.map(entry => entry.name.trim());
    if (new Set(names).size !== names.length || differentUnits(names)) return null;
    return { labels: names, series: [{ name: String(labels[0]), values: series.map(entry => entry.values[0]) }] };
}

export const slicesChange = (label, names) => ({ entry: 'series → labels',
    ko: `범주가 하나(${label})뿐이라 계열을 조각으로 그렸습니다: ${names.join(', ')}`,
    en: `there is one category (${label}), so the series are drawn as the slices: ${names.join(', ')}` });

const numericColumns = dataset => dataset.headers.filter((_, i) => inspectColumn(dataset, i, { weeks: true }).role === 'numeric');

/** The columns that divide one row, to be given in a corrected example, and what is to be said about them. None when there are fewer than two, or more than a chart takes. */
export function sliceColumns(dataset, locale) {
    const all = numericColumns(dataset), found = partsOfWhole(dataset, all);
    // A slice has no negative size.
    const numeric = all.filter(name => columnFacts(dataset.rows, dataset.headers.indexOf(name)).parsed.every(value => !(value < 0)));
    const whole = found?.parts.every(name => numeric.includes(name)) ? found : null, amounts = numeric.filter(name => columnStatedUnit(name) !== '%');
    if (!whole && (numeric.length < 2 || amounts.length > MOST_SERIES)) return { columns: [] };
    if (!whole && differentUnits(amounts)) return { columns: [], mixed: amounts };
    return whole
        ? { columns: whole.parts, note: locale === 'ko' ? `${wholeText(whole, locale)}라서 조각이 될 열만 넣었습니다.` : `Only the columns that are slices are listed: ${wholeText(whole, locale)}.` }
        : { columns: amounts.length > 1 ? amounts : numeric, note: locale === 'ko' ? '합계 열이 섞여 있으면 빼세요.' : 'Leave a total out if one is among them.' };
}

const asArgument = (columns, analysis) => analysis ? `source.analysis.columns:${JSON.stringify(columns)}` : `series:${JSON.stringify(columns.map(column => ({ column })))}`;

/** Why a pie of one slice is not made, or '' when it has more. The one group of an analysis can be all there is, so that is drawn. */
export function oneSliceText({ type, labels, analysisResult }, dataset, locale) {
    if (!isRound(type) || !Array.isArray(labels) || labels.length !== 1 || analysisResult) return '';
    const ko = locale === 'ko', { columns, note, mixed } = dataset ? sliceColumns(dataset, locale) : { columns: [] };
    const across = mixed ? ko ? ` 숫자 열은 단위가 서로 달라 한 원의 조각이 될 수 없습니다: ${mixed.join(', ')}.` : ` The numeric columns have different units and cannot be the slices of one pie: ${mixed.join(', ')}.`
        : columns.length < 2 ? '' : ko
        ? ` 열을 조각으로 그리려면 나머지 인자는 그대로 두고 이렇게 바꿔 다시 부르세요: ${asArgument(columns)}. ${note}`
        : ` To draw columns as the slices, keep the other arguments and call again with ${asArgument(columns)}. ${note}`;
    const down = dataset
        ? ko ? '행을 조각으로 그리려면 filter나 limit을 풀어 여러 행을 남기세요.' : 'To draw rows as the slices, widen the filter or the limit so that several rows are left.'
        : ko ? 'labels와 values를 조각마다 하나씩, 둘 이상 주세요.' : 'Give two or more labels and values, one of each per slice.';
    return ko ? `조각이 하나(${labels[0]})뿐이라 ${type}에 100%만 보이게 되어 차트를 만들지 않았습니다.${across} ${down} 나눌 것이 없으면 차트 대신 값을 문장으로 적으세요.`
        : `The chart is not built, because the ${type} would have one slice (${labels[0]}) and show nothing but 100%.${across} ${down} If there is nothing to divide, write the value in a sentence instead.`;
}

/** The question for a caller whose slices hold a whole and its parts, or null. `columns` are the columns drawn as slices. */
export function twiceInSlices(type, dataset, columns, analysis, locale) {
    const whole = isRound(type) && columns ? partsOfWhole(dataset, numericColumns(dataset)) : null;
    if (!whole || !countsTwice(whole, columns)) return null;
    const corrected = asArgument(whole.parts, analysis);
    if (!columns.includes(whole.whole)) {
        // The rest may be inside one of the parts, or an amount of its own: the numbers do not say which.
        const rest = columns.filter(column => !whole.parts.includes(column)).join(', ');
        return locale === 'ko'
            ? `아직 차트를 만들지 않았습니다. ${wholeText(whole, locale)}이고, ${rest}은(는) 그 합에 들지 않습니다. 그 열들 가운데 하나에 포함된 값이면 조각에 두 번 들어가니, 나머지 인자는 그대로 두고 이렇게 바꿔 다시 부르세요: ${corrected}. 따로 있는 값이면 같은 호출을 그대로 다시 보내세요. 그러면 차트를 만듭니다.`
            : `The chart is not built yet. ${wholeText(whole, locale)}, and ${rest} is not in that sum. If it is contained in one of those columns, the slices count it twice: keep the other arguments and call again with ${corrected}. If it is an amount of its own, send the same call again unchanged, and the chart is built.`;
    }
    return locale === 'ko'
        ? `같은 값이 조각에 두 번 들어가게 되어 아직 차트를 만들지 않았습니다. ${wholeText(whole, locale)}입니다. 나머지 인자는 그대로 두고 이렇게 바꿔 다시 부르세요: ${corrected}. 지금 그대로가 맞으면 같은 호출을 그대로 다시 보내세요. 그러면 차트를 만듭니다.`
        : `The chart is not built yet, because the slices would count the same amounts twice: ${wholeText(whole, locale)}. Keep the other arguments and call again with ${corrected}. If everything is right as it is, send the same call again unchanged, and the chart is built.`;
}
