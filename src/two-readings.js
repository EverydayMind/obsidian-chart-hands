// 2007.3 is an amount and March 2007. Which one a column holds is said by its name, and whoever reads the name knows it
// better than a rule. So the result says that both readings are open, what the months would be, and how to give the other one.
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const COLUMNS = 3;
const parts = key => [+key.slice(1, 5), +key.slice(6)];

/** What is known of a column that can be read both ways. */
export function twoReadingsText({ name, distinctValues, twoReadings: { first, last, count } }, locale) {
    const ko = locale === 'ko', [[y1, m1], [y2, m2]] = [first, last].map(parts), span = (y2 - y1) * 12 + m2 - m1 + 1;
    const month = (year, value) => ko ? `${year}년 ${value}월` : `${MONTHS[value - 1]} ${year}`;
    const some = distinctValues.slice(0, 3).join(', ') + (distinctValues.length > 3 ? ' …' : '');
    const months = span === 1 ? month(y1, m1) : ko ? `${month(y1, m1)}부터 ${month(y2, m2)}까지 ${span}개월 가운데 ${count}개 달` : `${count} of the ${span} months from ${month(y1, m1)} to ${month(y2, m2)}`;
    return ko ? `${name} 열의 값(${some})은 수로도 연월로도 읽힙니다. 연월이면 ${months}입니다.`
        : `The values of ${name} (${some}) can be numbers or months. As months they are ${months}.`;
}

/** What sorting made of such a column. Null where the numbers stand in the same order. */
export function sortedAsMonths(name, cells, direction) {
    const held = cells.map(cell => cell.trim()).filter(Boolean), at = held.findIndex((cell, i) => i && direction * (Number(held[i - 1]) - Number(cell)) > 0);
    return at < 1 ? null : { ko: `${name} 열의 값은 수로도 연월로도 읽히며 연월 순서로 정렬했습니다(${held[at - 1]} 다음이 ${held[at]})`,
        en: `the values of ${name} can be numbers or months and are sorted as months (${held[at]} follows ${held[at - 1]})` };
}

/**
 * The same with the reading that was taken and how to ask for the other. `person` is told by the fields of the panel, an
 * agent by the arguments. `compared`: what the chart lacks is a column of periods to compare.
 */
export function readingTakenTexts(columns, locale, { person = false, compared = false } = {}) {
    const ko = locale === 'ko';
    return columns.slice(0, COLUMNS).map(column => {
        const months = column.role === 'period';
        const how = person ? months ? ko ? '값 열에서 이 열을 고르세요' : 'tick it under Value columns' : compared ? ko ? '기간 열에서 이 열을 고르세요' : 'choose it as the Period column' : ko ? '항목 열에서 이 열을 고르세요' : 'choose it as the Label column'
            : months ? ko ? 'values에 이 열을 주세요' : 'give it in values' : compared ? ko ? 'period.column에 이 열을 주세요' : 'give it as period.column' : ko ? 'label에 이 열을 주세요' : 'give it as label';
        return `${twoReadingsText(column, locale)} ${ko ? `여기서는 ${months ? '연월' : '수'}로 읽었습니다. ${months ? '수이면' : '연월이면'} ${how}.` : `They are read as ${months ? 'months' : 'numbers'} here; if they are ${months ? 'numbers' : 'months'}, ${how}.`}`;
    });
}
