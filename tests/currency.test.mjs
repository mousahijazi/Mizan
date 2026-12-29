import assert from "node:assert/strict";
import test from "node:test";
import {
  convertMinorUnits,
  formatMinorUnits,
  getCurrency,
  parseDecimalToScaledMinor,
  parseRationalDecimal,
  validateSafeMinorAmount,
} from "../src/utils/currency.js";

test("defines currency-specific minor-unit precision", () => {
  assert.equal(getCurrency("ILS").minorUnitDigits, 2);
  assert.equal(getCurrency("USD").minorUnitDigits, 2);
  assert.equal(getCurrency("JOD").minorUnitDigits, 3);
  assert.equal(getCurrency("EGP").minorUnitDigits, 2);
  assert.throws(() => getCurrency("EUR"), RangeError);
});

test("parses and formats zero, two, and three-decimal currencies", () => {
  assert.equal(parseDecimalToScaledMinor("100", "JOD"), 100000);
  assert.equal(parseDecimalToScaledMinor("1.001", "JOD"), 1001);
  assert.equal(parseDecimalToScaledMinor("100.50", "ILS"), 10050);
  assert.equal(formatMinorUnits(1001, "JOD"), "1.001");
  assert.equal(formatMinorUnits(10050, "ILS"), "100.50");
  assert.throws(() => parseDecimalToScaledMinor("1.0001", "JOD"), RangeError);
});

test("converts exact rational rates once at the destination boundary", () => {
  const usdToIls = convertMinorUnits({
    sourceAmountMinor: 500,
    sourceCurrency: "USD",
    destinationCurrency: "ILS",
    exchangeRate: { numerator: 333, denominator: 100 },
  });
  assert.equal(usdToIls.amountMinor, 1665);
  assert.equal(usdToIls.numerator, 333n);
  assert.equal(usdToIls.denominator, 100n);

  const ilsToUsd = convertMinorUnits({
    sourceAmountMinor: 33300,
    sourceCurrency: "ILS",
    destinationCurrency: "USD",
    exchangeRate: { numerator: 100, denominator: 333 },
  });
  assert.equal(ilsToUsd.amountMinor, 10000);
});

test("uses exact same-currency conversion and rejects mismatched rates", () => {
  const converted = convertMinorUnits({
    sourceAmountMinor: -125,
    sourceCurrency: "ILS",
    destinationCurrency: "ILS",
    exchangeRate: { numerator: 1, denominator: 1 },
  });
  assert.equal(converted.amountMinor, -125);
  assert.throws(
    () =>
      convertMinorUnits({
        sourceAmountMinor: 125,
        sourceCurrency: "ILS",
        destinationCurrency: "ILS",
        exchangeRate: { numerator: 2, denominator: 1 },
      }),
    RangeError,
  );
});

test("rounds exact remainders once and handles negative values", () => {
  assert.equal(
    convertMinorUnits({
      sourceAmountMinor: 1,
      sourceCurrency: "ILS",
      destinationCurrency: "USD",
      exchangeRate: { numerator: 1, denominator: 6 },
    }).amountMinor,
    0,
  );
  assert.equal(
    convertMinorUnits({
      sourceAmountMinor: 3,
      sourceCurrency: "ILS",
      destinationCurrency: "USD",
      exchangeRate: { numerator: 1, denominator: 6 },
    }).amountMinor,
    1,
  );
  assert.equal(
    convertMinorUnits({
      sourceAmountMinor: -3,
      sourceCurrency: "ILS",
      destinationCurrency: "USD",
      exchangeRate: { numerator: 1, denominator: 6 },
    }).amountMinor,
    -1,
  );
});

test("parses rational decimal text without floating-point arithmetic", () => {
  assert.deepEqual(parseRationalDecimal("3.33"), {
    numerator: 333n,
    denominator: 100n,
  });
  assert.throws(() => parseRationalDecimal("0"), RangeError);
  assert.throws(() => parseRationalDecimal("1e3"), RangeError);
});

test("rejects unsafe, malformed, and overflowing conversion values", () => {
  assert.throws(() => validateSafeMinorAmount(1.5), RangeError);
  assert.throws(
    () =>
      convertMinorUnits({
        sourceAmountMinor: Number.MAX_SAFE_INTEGER,
        sourceCurrency: "ILS",
        destinationCurrency: "USD",
        exchangeRate: { numerator: 333, denominator: 100 },
      }),
    /supported range/,
  );
  assert.throws(
    () =>
      convertMinorUnits({
        sourceAmountMinor: 100,
        sourceCurrency: "ILS",
        destinationCurrency: "USD",
        exchangeRate: { numerator: 1, denominator: 0 },
      }),
    RangeError,
  );
});
