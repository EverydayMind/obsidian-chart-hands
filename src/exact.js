import DecimalJs from 'decimal.js';

// Sums, means, differences and rounding in decimal numbers. In binary 1000000.10 - 1000000 leaves a trace, and hiding
// that behind twelve digits changed the last digits of every amount over a trillion.

const Decimal = DecimalJs.clone({ precision: 40, rounding: DecimalJs.ROUND_HALF_UP });

/** Whole numbers add up exactly by themselves while the sum is safe, which is so for nearly every large table. */
function total(values) {
    let sum = 0;
    for (const value of values) {
        sum += value;
        if (!Number.isSafeInteger(value) || !Number.isSafeInteger(sum)) return values.reduce((a, b) => a.plus(b), new Decimal(0));
    }
    return new Decimal(sum);
}
export const sumOf = values => total(values).toNumber();
export const meanOf = values => total(values).div(values.length).toNumber();
export const minus = (a, b) => new Decimal(a).minus(b).toNumber();
/** The value that lies this part of the way from a to b. */
export const between = (a, b, part) => new Decimal(b).minus(a).times(part).plus(a).toNumber();

/** A number without the trace of a division, which starts at the sixteenth digit. A whole number keeps all of its digits, and so does an amount over ten trillion with its cents. */
export const tidy = value => Number.isSafeInteger(value) || !Number.isFinite(value) ? value : Number(value.toPrecision(Math.abs(value) < 1e13 ? 15 : 16));

/** Half away from zero on the decimal digits: 1.005 is written 1.01, and toFixed makes it 1.00. */
export const fixed = (value, decimals) => new Decimal(value).toFixed(decimals);
