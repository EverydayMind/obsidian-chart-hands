import DecimalJs from 'decimal.js';

// Sums, means, differences and rounding in decimal numbers. In binary 1000000.10 - 1000000 leaves a trace, and hiding
// that behind twelve digits changed the last digits of every amount over a trillion.

const Decimal = DecimalJs.clone({ precision: 40, rounding: DecimalJs.ROUND_HALF_UP });
// A sum keeps every digit of any numbers: 1 + 1e100 − 1e100 is 1.
const Sum = DecimalJs.clone({ precision: 700 });

/** Whole numbers add up exactly by themselves while the sum is safe, which is so for nearly every large table. */
function total(values) {
    let sum = 0;
    for (const value of values) {
        sum += value;
        if (!Number.isSafeInteger(value) || !Number.isSafeInteger(sum)) return values.reduce((a, b) => a.plus(b), new Sum(0));
    }
    return new Decimal(sum);
}
export const sumOf = values => total(values).toNumber();
export const meanOf = values => new Decimal(total(values)).div(values.length).toNumber();
export const minus = (a, b) => new Decimal(a).minus(b).toNumber();
/** The value that lies this part of the way from a to b. */
export const between = (a, b, part) => new Decimal(b).minus(a).times(part).plus(a).toNumber();

/** A number without the trace of a division, which starts at the sixteenth digit. A whole number keeps all of its digits, and an amount over a trillion the decimals that it can hold. */
export const tidy = value => {
    const size = Math.abs(value);
    return Number.isSafeInteger(value) || !Number.isFinite(value) || size >= 1e14 ? value : Number(value.toPrecision(size < 1e12 ? 15 : 16));
};

/** Half away from zero on the decimal digits: 1.005 is written 1.01, and toFixed makes it 1.00. */
export const fixed = (value, decimals) => new Decimal(value).toFixed(decimals);
