import { formatIlsAmount } from "./money.js";

export const CURRENCIES = Object.freeze({
  ILS: Object.freeze({ code: "ILS", minorUnitDigits: 2, minorUnitScale: 100n }),
  USD: Object.freeze({ code: "USD", minorUnitDigits: 2, minorUnitScale: 100n }),
  JOD: Object.freeze({ code: "JOD", minorUnitDigits: 3, minorUnitScale: 1000n }),
  EGP: Object.freeze({ code: "EGP", minorUnitDigits: 2, minorUnitScale: 100n }),
});

const MAX_SAFE_INTEGER = BigInt(Number.MAX_SAFE_INTEGER);
const MIN_SAFE_INTEGER = BigInt(Number.MIN_SAFE_INTEGER);

export function isSupportedCurrency(code, registry = CURRENCIES) {
  return typeof code === "string" && Object.hasOwn(registry, code);
}

export function getCurrency(code, registry = CURRENCIES) {
  if (!isSupportedCurrency(code, registry)) {
    throw new RangeError(`Unsupported currency: ${String(code)}`);
  }
  return registry[code];
}

export function validateSafeMinorAmount(amountMinor, label = "Amount") {
  if (!Number.isSafeInteger(amountMinor)) {
    throw new RangeError(`${label} must be a safe integer minor-unit amount.`);
  }
  return amountMinor;
}

export function parseDecimalToScaledMinor(
  value,
  currencyCode,
  registry = CURRENCIES,
) {
  if (typeof value !== "string") {
    throw new TypeError("Enter the amount as text.");
  }

  const currency = getCurrency(currencyCode, registry);
  const normalized = value
    .trim()
    .replace(/[٠-٩۰-۹]/g, (digit) => {
      const codePoint = digit.codePointAt(0);
      const zeroPoint = codePoint >= 0x06f0 ? 0x06f0 : 0x0660;
      return String(codePoint - zeroPoint);
    })
    .replace(/٫/g, ".")
    .replace(/−/g, "-");

  const match =
    currency.minorUnitDigits === 0
      ? normalized.match(/^([+-]?)(\d+)$/)
      : normalized.match(
          new RegExp(
            `^([+-]?)(?:(\\d+)(?:\\.(\\d{1,${currency.minorUnitDigits}}))?|\\.(\\d{1,${currency.minorUnitDigits}}))$`,
          ),
        );
  if (!normalized || !match) {
    throw new RangeError(
      `Enter a valid ${currencyCode} amount with at most ${currency.minorUnitDigits} decimal places.`,
    );
  }

  const whole = match[2] || "0";
  const fraction = match[3] || match[4] || "";
  const absoluteMinor =
    BigInt(whole) * currency.minorUnitScale +
    BigInt(fraction.padEnd(currency.minorUnitDigits, "0") || "0");
  const signedMinor =
    match[1] === "-" ? -absoluteMinor : absoluteMinor;

  if (signedMinor < MIN_SAFE_INTEGER || signedMinor > MAX_SAFE_INTEGER) {
    throw new RangeError("The amount is larger than the supported limit.");
  }
  return Number(signedMinor);
}

export function formatMinorUnits(
  amountMinor,
  currencyCode,
  registry = CURRENCIES,
) {
  if (typeof amountMinor !== "bigint") {
    validateSafeMinorAmount(amountMinor);
  }
  const currency = getCurrency(currencyCode, registry);
  const amount =
    typeof amountMinor === "bigint" ? amountMinor : BigInt(amountMinor);
  const negative = amount < 0n;
  const absolute = negative ? -amount : amount;
  const scale = currency.minorUnitScale;
  const whole = absolute / scale;
  const fraction = absolute % scale;

  const fractionText =
    currency.minorUnitDigits === 0
      ? ""
      : `.${String(fraction).padStart(currency.minorUnitDigits, "0")}`;
  return `${negative ? "-" : ""}${whole}${fractionText}`;
}

export function formatCurrencyMinorUnits(
  amountMinor,
  currencyCode,
  locale = "ar-IL",
) {
  const currency = getCurrency(currencyCode);
  if (currencyCode === "ILS") {
    return formatIlsAmount(amountMinor, locale);
  }
  return `${formatMinorUnits(amountMinor, currencyCode)} ${currency.code}`;
}

export function parseRationalDecimal(value) {
  if (typeof value !== "string") {
    throw new TypeError("The exchange rate must be text.");
  }
  const normalized = value.trim().replace(/٫/g, ".");
  if (!/^(?:\d+(?:\.\d*)?|\.\d+)$/.test(normalized)) {
    throw new RangeError("The exchange rate must be a positive decimal.");
  }

  const [whole = "0", fraction = ""] = normalized.split(".");
  const numerator = BigInt(`${whole}${fraction}`) * (fraction ? 1n : 1n);
  const denominator = 10n ** BigInt(fraction.length);

  if (numerator <= 0n) {
    throw new RangeError("The exchange rate must be greater than zero.");
  }

  let divisor = gcd(numerator, denominator);
  return {
    numerator: numerator / divisor,
    denominator: denominator / divisor,
  };
}

function gcd(first, second) {
  let a = first;
  let b = second;
  while (b !== 0n) {
    [a, b] = [b, a % b];
  }
  return a;
}

function validateRationalPart(value, label) {
  if (!Number.isSafeInteger(value) || value <= 0) {
    throw new RangeError(`${label} must be a positive safe integer.`);
  }
  return BigInt(value);
}

export function convertMinorUnits({
  sourceAmountMinor,
  sourceCurrency,
  destinationCurrency,
  exchangeRate,
}) {
  validateSafeMinorAmount(sourceAmountMinor, "Source amount");
  const source = getCurrency(sourceCurrency);
  const destination = getCurrency(destinationCurrency);

  if (!exchangeRate) {
    throw new TypeError("An exact exchange rate is required.");
  }

  let numerator;
  let denominator;
  if (typeof exchangeRate === "string") {
    const rational = parseRationalDecimal(exchangeRate);
    numerator = rational.numerator;
    denominator = rational.denominator;
  } else {
    numerator = validateRationalPart(
      exchangeRate.numerator,
      "Exchange-rate numerator",
    );
    denominator = validateRationalPart(
      exchangeRate.denominator,
      "Exchange-rate denominator",
    );
  }

  const sourceAmount = BigInt(sourceAmountMinor);
  if (
    sourceCurrency === destinationCurrency &&
    numerator === 1n &&
    denominator === 1n
  ) {
    if (
      sourceAmount < MIN_SAFE_INTEGER ||
      sourceAmount > MAX_SAFE_INTEGER
    ) {
      throw new RangeError("The converted amount exceeds the supported range.");
    }
    return {
      amountMinor: sourceAmountMinor,
      numerator: 1n,
      denominator: 1n,
    };
  }

  if (sourceCurrency === destinationCurrency) {
    throw new RangeError("Same-currency conversion requires an exact 1/1 rate.");
  }

  const unrounded = sourceAmount *
    destination.minorUnitScale *
    numerator;
  const divisor = source.minorUnitScale * denominator;
  const absoluteNumerator = unrounded < 0n ? -unrounded : unrounded;
  let quotient = absoluteNumerator / divisor;
  const remainder = absoluteNumerator % divisor;

  if (remainder * 2n >= divisor) {
    quotient += 1n;
  }

  const destinationAmount =
    unrounded < 0n ? -quotient : quotient;

  if (
    destinationAmount < MIN_SAFE_INTEGER ||
    destinationAmount > MAX_SAFE_INTEGER
  ) {
    throw new RangeError("The converted amount exceeds the supported range.");
  }

  const commonDivisor = gcd(numerator, denominator);
  return {
    amountMinor: Number(destinationAmount),
    numerator: numerator / commonDivisor,
    denominator: denominator / commonDivisor,
  };
}
