const MAX_SAFE_AGOROT = BigInt(Number.MAX_SAFE_INTEGER);

function normalizeDigits(value) {
  return value
    .replace(/[٠-٩۰-۹]/g, (digit) => {
      const codePoint = digit.codePointAt(0);
      const zeroPoint = codePoint >= 0x06f0 ? 0x06f0 : 0x0660;
      return String(codePoint - zeroPoint);
    })
    .replace(/٫/g, ".")
    .replace(/−/g, "-");
}

function assertSafeAgorot(amountMinor) {
  if (!Number.isSafeInteger(amountMinor)) {
    throw new RangeError("The amount must be a safe integer number of agorot.");
  }
}

export function parseIlsToAgorot(value) {
  if (typeof value !== "string") {
    throw new TypeError("Enter the amount as text.");
  }

  const normalized = normalizeDigits(value.trim());
  if (normalized.length === 0 || normalized.length > 32) {
    throw new RangeError("Enter a valid ILS amount.");
  }

  const match = normalized.match(
    /^([+-]?)(?:(\d+)(?:\.(\d{1,2}))?|\.(\d{1,2}))$/,
  );
  if (!match) {
    throw new RangeError("Use digits and up to two decimal places.");
  }

  const whole = match[2] || "0";
  const fraction = match[3] || match[4] || "";
  const absoluteAgorot =
    BigInt(whole) * 100n + BigInt(fraction.padEnd(2, "0") || "0");

  if (absoluteAgorot > MAX_SAFE_AGOROT) {
    throw new RangeError("The amount is larger than the supported limit.");
  }

  const isNegative = match[1] === "-";
  return Number(isNegative ? -absoluteAgorot : absoluteAgorot);
}

export function formatAgorotForInput(amountMinor) {
  assertSafeAgorot(amountMinor);

  const amount = BigInt(amountMinor);
  const isNegative = amount < 0n;
  const absoluteAmount = isNegative ? -amount : amount;
  const whole = absoluteAmount / 100n;
  const fraction = String(absoluteAmount % 100n).padStart(2, "0");

  return `${isNegative ? "-" : ""}${whole}.${fraction}`;
}

export function formatIlsAmount(amountMinor, locale = "ar-IL") {
  if (typeof amountMinor !== "bigint") {
    assertSafeAgorot(amountMinor);
  }

  const amount = BigInt(amountMinor);
  const isNegative = amount < 0n;
  const absoluteAmount = isNegative ? -amount : amount;
  const whole = absoluteAmount / 100n;
  const fraction = absoluteAmount % 100n;
  const currencyFormatter = new Intl.NumberFormat(locale, {
    style: "currency",
    currency: "ILS",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  const template = currencyFormatter.formatToParts(isNegative ? -1n : 1n);
  const numberStart = template.findIndex((part) => part.type === "integer");
  const numberEnd = template.findLastIndex((part) => part.type === "fraction");

  if (numberStart < 0 || numberEnd < numberStart) {
    throw new Error("Unable to format the ILS currency value.");
  }

  const integer = new Intl.NumberFormat(locale, {
    maximumFractionDigits: 0,
  }).format(whole);
  const fractionDigits = new Intl.NumberFormat(locale, {
    useGrouping: false,
    minimumIntegerDigits: 2,
    maximumFractionDigits: 0,
  }).format(Number(fraction));
  const decimal =
    new Intl.NumberFormat(locale)
      .formatToParts(1.1)
      .find((part) => part.type === "decimal")?.value || ".";

  return [
    ...template.slice(0, numberStart),
    { type: "integer", value: integer },
    { type: "decimal", value: decimal },
    { type: "fraction", value: fractionDigits },
    ...template.slice(numberEnd + 1),
  ]
    .map((part) => part.value)
    .join("");
}
