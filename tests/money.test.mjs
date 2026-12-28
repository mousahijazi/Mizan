import assert from "node:assert/strict";
import test from "node:test";
import {
  formatAgorotForInput,
  formatIlsAmount,
  parseIlsToAgorot,
} from "../src/utils/money.js";

test("parses whole and decimal ILS values into agorot", () => {
  assert.equal(parseIlsToAgorot("100"), 10000);
  assert.equal(parseIlsToAgorot("100.50"), 10050);
  assert.equal(parseIlsToAgorot(".75"), 75);
});

test("parses Arabic digits and the Arabic decimal separator", () => {
  assert.equal(parseIlsToAgorot("١٠٠٫٥٠"), 10050);
  assert.equal(parseIlsToAgorot("−٢٥٫٧٥"), -2575);
  assert.equal(parseIlsToAgorot("۵۰٫۲۵"), 5025);
});

test("preserves exact decimal input without floating-point multiplication", () => {
  assert.equal(parseIlsToAgorot("0.29"), 29);
  assert.equal(parseIlsToAgorot("10.01"), 1001);
  assert.equal(parseIlsToAgorot("-50.00"), -5000);
});

test("rejects malformed, over-precision, and non-text amounts", () => {
  for (const value of ["", "1,000.00", "1.001", "1e3", ".", "--5", "100."]) {
    assert.throws(() => parseIlsToAgorot(value), RangeError, value);
  }
  assert.throws(() => parseIlsToAgorot(0.1), TypeError);
});

test("accepts only amounts within the safe integer range", () => {
  assert.equal(
    parseIlsToAgorot("90071992547409.91"),
    Number.MAX_SAFE_INTEGER,
  );
  assert.throws(
    () => parseIlsToAgorot("90071992547409.92"),
    RangeError,
  );
});

test("formats positive, negative, and maximum safe amounts exactly", () => {
  assert.equal(formatIlsAmount(10000, "en-US"), "₪100.00");
  assert.equal(formatIlsAmount(10050, "en-US"), "₪100.50");
  assert.equal(formatIlsAmount(2575, "en-US"), "₪25.75");
  assert.equal(formatIlsAmount(-5000, "en-US"), "-₪50.00");
  assert.equal(
    formatIlsAmount(Number.MAX_SAFE_INTEGER, "en-US"),
    "₪90,071,992,547,409.91",
  );
  assert.equal(formatAgorotForInput(-5000), "-50.00");
});

test("formats aggregate BigInt agorot exactly", () => {
  assert.equal(formatIlsAmount(10050n, "en-US"), "₪100.50");
  assert.equal(formatIlsAmount(-5000n, "en-US"), "-₪50.00");
});

test("rejects unsafe values when formatting", () => {
  assert.throws(() => formatIlsAmount(1.5), RangeError);
  assert.throws(() => formatAgorotForInput(Number.MAX_SAFE_INTEGER + 1), RangeError);
});
