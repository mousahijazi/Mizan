# MIZAN Stage 5.1.3: Currency Architecture and Data Migration Design

Status: design only. This document does not implement multi-currency support.

Checked: 2026-12-29

## 1. Current Architecture Findings

The current implementation is ILS-only in several places, but the source structure is still suitable for an additive migration.

- `src/db/schema.js` defines IndexedDB database `mizan-local` at version 2 with the existing accounts, transactions, bills, settings, external parties, and external payment-method stores.
- `src/services/accounts-service.js` defines `ACCOUNT_CURRENCY = "ILS"` and rejects account currencies other than ILS. An account stores `openingBalanceMinor`.
- `src/utils/money.js` uses integer agorot and limits ILS input to two decimal places. It normalizes Arabic/English digits and Arabic decimal separators.
- `src/services/transactions-service.js` validates `amountMinor` as a positive `Number.isSafeInteger` value and stores transaction amounts in minor units.
- `src/utils/account-balances.js` derives each account balance from `openingBalanceMinor` and ledger entries. It uses `BigInt` for exact intermediate totals and then rejects account balances outside the safe-integer range.
- Income adds `amountMinor` to the source account. Expense subtracts it. A transfer subtracts once from the source and adds once to the destination.
- `src/services/transactions-service.js` builds one transfer record containing `accountId`, `destinationAccountId`, and `amountMinor`; it is not represented by two transaction records.
- `src/services/external-parties-service.js` and transaction snapshots already implement stable historical labels for external parties and payment methods. Future exchange-rate information should follow the same snapshot principle.
- `src/components/` is ILS-specific in several forms and formatters. This stage does not change those components.
- Existing tests report 45 passing tests and include isolated migration and IndexedDB behavior. No production database migration or schema change is proposed or performed here.

The current transaction shape does not contain a currency field. It should therefore be treated as legacy ILS data during migration, not inferred or guessed from later account values.

## 2. Proposed Currency Model

### 2.1 Currency registry

Add a non-database, pure data structure such as:

```js
const CURRENCIES = {
  ILS: {
    code: "ILS",
    minorUnitDigits: 2,
    minorUnitScale: 100n,
  },
  USD: {
    code: "USD",
    minorUnitDigits: 2,
    minorUnitScale: 100n,
  },
  JOD: {
    code: "JOD",
    minorUnitDigits: 3,
    minorUnitScale: 1000n,
  },
  JPY: {
    code: "JPY",
    minorUnitDigits: 0,
    minorUnitScale: 1n,
  },
};
```

Currency metadata must be driven by the ISO currency configuration, not by assumptions in parsers or UI components. Supported currencies should have an explicit allow-list and decimal scale. The registry should treat the scale as `10^minorUnitDigits`.

Examples:

| Currency | Minor-unit digits | Scale |
|---|---:|---:|
| JPY | 0 | 1 |
| USD | 2 | 100 |
| ILS | 2 | 100 |
| EGP | 2 | 100 |
| JOD | 3 | 1000 |

Account currency and transaction currency must remain independent.

### 2.2 Account currency

The proposed account record adds:

```js
{
  currencyCode: "ILS",
  currencyMinorUnitDigits: 2
}
```

`currencyMinorUnitDigits` is redundant with the currency registry. It can protect migrated/archived records against future registry mistakes, but it must be validated against the registry and should not be accepted as an independent authoritative definition. `currencyCode` is the primary account field.

ILS remains the default only when creating a new account and no currency is selected. Existing accounts become ILS during migration.

An account balance should always be stored and calculated in that account's currency minor units. Balances must not be aggregated across accounts or converted to a hidden display currency. UI total money remains a sum of account balances with their currencies, not a single cross-currency total.

Account-currency changes require an explicit future policy:

- recommended: prohibit currency changes for accounts that have transactions;
- if currency changes are approved, preserve every historical transaction in its original account-currency snapshot and do not recalculate it;
- opening balances and new ledger behavior must be explicitly accounted for, rather than silently converting stored opening balances.

## 3. Proposed Transaction Currency Model

### 3.1 Regular income and expense

The proposed transaction record is additive and preserves legacy fields:

```js
{
  id: "...",
  type: "expense",

  accountId: "...",
  accountCurrencyAtTransaction: "ILS",
  accountAmountMinor: 16650,
  accountAmountMinorDigits: 2,

  transactionCurrency: "USD",
  transactionAmountMinor: 500,
  transactionAmountMinorDigits: 2,

  exchangeRate: {
    baseCurrency: "USD",
    quoteCurrency: "ILS",
    numerator: 333,
    denominator: 100,
    provider: "frankfurter",
    retrievedAt: "2026-12-29T12:00:00.000Z",
    effectiveDate: "2026-12-29",
    sourceClass: "live",
    originalPrecision: 6,
    roundingMode: "half-expand",
  },

  legacyVersion: null
}
```

For same-currency transactions, only `exchangeRateNumerator = 1`, `exchangeRateDenominator = 1`, and a source class of `intrinsic` are needed. A provider snapshot is not necessary.

The existing `amountMinor` field can remain as a compatibility alias temporarily, but future logic must define it as `accountAmountMinor` for ILS accounts or migrate consumers so there is no ambiguity. It must not continue to mean "transaction original amount" unless account and transaction currencies are guaranteed to match.

### 3.2 Required versus optional snapshot fields

Necessary fields:

- `transactionCurrency`: prevents reinterpretation of the original amount.
- `transactionAmountMinor`: preserves what the user entered.
- `accountCurrencyAtTransaction`: preserves the account's interpretation at ledger time.
- `accountAmountMinor`: is the immutable ledger effect in account minor units.
- exchange-rate numerator/denominator, base/quote currencies, and rounding mode: makes conversion reproducible.
- `effectiveDate`: explains which rate day was used.
- `retrievedAt`: distinguishes provider retrieval time from effective rate date.
- `provider` and `sourceClass`: distinguishes live, cached, manual, or legacy/intrinsic values.

Useful but optional fields:

- `originalPrecision`: provider decimal precision or parsed decimal length.
- `providerResponseFingerprint` or provider observation ID: useful for audit, but not required for calculation.
- `cacheAgeAtCreation` or `cacheExpiresAt`: useful UI/audit metadata if caching is implemented.

Unsafe or redundant fields:

- an ordinary floating-point rate;
- `amount` as a decimal string with no currency or minor-unit metadata;
- only `convertedAmountMinor` without the original currency and original amount;
- a provider display label with no provider ID;
- a live provider URL or mutable provider response used later for recalculation;
- account currency alone, if the transaction currency is omitted.

## 4. Exact Money and Conversion Representation

### 4.1 Storage

All monetary values remain integer minor units. JavaScript `Number` values may only represent values known to be `Number.isSafeInteger`. For calculations, convert all balances and amounts to `BigInt` immediately. Persisted values must remain numbers only when they are within the safe integer range; the future implementation may use decimal strings or paired BigInt chunks only if IndexedDB and the UI boundary are explicitly designed.

The recommended rational representation is:

```text
rate = numerator / denominator
```

where both integers are positive and reduced by their greatest common divisor. The snapshot must state:

- `baseCurrency`: source unit;
- `quoteCurrency`: destination unit;
- `numerator` and `denominator`;
- meaning: `1 baseCurrency unit = numerator/denominator quoteCurrency units`.

`1 USD = 3.33 ILS` is represented exactly as `333/100` USD-to-ILS.

### 4.2 Conversion formula

Given:

- source amount in source minor units: `S`
- source currency scale: `Ps = 10^sourceDigits`
- destination currency scale: `Pd = 10^destinationDigits`
- exact rate: `N / D`, destination units per source unit

the destination minor units are:

```text
unroundedDestinationMinor =
  S * Pd * N / (Ps * D)
```

The value is rounded exactly once to an integer in the destination minor-unit scale.

For ILS to USD, `1 ILS = 100/333 USD` or approximately 0.300300... USD. A 333 ILS amount is:

```text
33300 * 100 * 100 / (100 * 333) = 10000 USD minor units
```

For a 5 USD expense converted at 333/100 to ILS:

```text
500 * 100 * 333 / (100 * 100) = 1665 ILS agorot
```

This is 16.65 ILS.

### 4.3 Rounding

The recommended application rule is:

- convert once, directly from source minor units to destination minor units;
- use integer division with exact remainder;
- use `round half away from zero` for the final minor unit;
- never round provider rates first;
- never round intermediate source or destination unit values;
- never convert through another currency and never round for display;
- for negative amounts, round the absolute value with half-away behavior and preserve the sign.

The exact rational should be reduced only after the provider decimal is parsed. Provider decimals must be converted to integers using the provider's printed decimal text, not JavaScript `Number`.

Example with a 1 JOD to ILS 3.333 ILS rate:

```text
1 JOD = 1000 fils
rate = 3333/1000 ILS per JOD
ILS result = 1000 * 100 * 3333 / (1000 * 1000) = 333 ILS agorot
```

This is 3.33 ILS after ILS rounding; the rational value is 3.333 ILS.

Reverse conversion must invert the exact stored direction. A synthetic ILS-to-USD rate of `100/333` must not be rounded to `0.3003` before use. Conversion back does not have to return the original amount after independent rounding. This asymmetry must be disclosed and tested.

### 4.4 Currency precision examples

- ILS and USD: 2 digits, scales 100.
- JOD: 3 digits, scale 1000.
- JPY: 0 digits, scale 1.
- KWD-style three-digit currencies can follow JOD's 3-digit model.
- No provider or parser may assume that two decimal places apply.

### 4.5 Overflow and invalid values

Use `BigInt` for conversion products and remainders. Validate:

- currency codes exist in the supported registry;
- minor digits match the registry;
- source and destination amounts are integer minor units;
- transaction amounts are allowed to be positive; opening balances and internal adjustments may be negative;
- numerator and denominator are positive safe integers before persistence and are reduced;
- denominator is never zero;
- final destination minor units fit `[-2^53+1, 2^53-1]` if JavaScript `Number` remains the persistence boundary;
- product and intermediate totals do not overflow safe integer range;
- same-currency rates must be exactly `1/1`;
- malformed decimal rates and scientific notation are rejected unless a provider adapter explicitly parses and stores exact digits.

For conversion at the boundary, calculate in `BigInt` and reject rather than rounding or silently losing precision.

## 5. Exchange-Rate Snapshot Design

For regular transactions, the immutable snapshot should contain:

```js
exchangeRate: {
  baseCurrency: "USD",
  quoteCurrency: "ILS",
  numerator: 333,
  denominator: 100,
  provider: "frankfurter",
  providerObservationId: null,
  retrievedAt: "2026-12-29T12:00:00.000Z",
  effectiveDate: "2026-12-29",
  sourceClass: "live",
  originalPrecision: 6,
  roundingMode: "half-expand"
}
```

The snapshot must remain unchanged on transaction edit where the amount/currency/rate is unchanged. Editing a transaction amount or currency requires a new explicit snapshot and re-conversion. Editing a party or payment method must not alter the snapshot.

The account currency at transaction time is stored separately from the account's current currency. Historical values are never recalculated. If an account is later changed or archived, reports use `accountCurrencyAtTransaction`, `accountAmountMinor`, and the transaction snapshot.

Live and cached values are not interchangeable in the UI:

- `live`: returned by the provider for the chosen effective date/freshness policy;
- `cached`: retrieved previously and used only with visible disclosure;
- `manual`: entered or confirmed by the user;
- `intrinsic`: exact `1/1` same-currency conversion;
- `legacy`: migration-generated ILS/ILS rate.

The provider response's retrieval timestamp and effective date are intentionally separate: provider refresh time does not prove that an exchange-rate observation is a bank's closing rate for the same date.

## 6. Exchange-Rate Provider Research

Official documentation was checked on 2026-12-29.

| Provider | Coverage | ILS/USD/JOD/EGP | Update frequency | Free/API requirements | Historical | Cross-rate | Limits and restrictions |
|---|---|---|---|---|---|---|---|
| Frankfurter | Official docs say 219 currencies and 39 assets, with 134 providers | ILS, USD, JOD, and EGP are listed in the official currency catalog | Daily/reference; latest "throughout the day" and provider data are published by source | No API key; public API | Historical data, including 1948 in some series, date and time-series endpoints | No conversion endpoint; pair/rates must be crossed locally | No monthly/daily caps; abuse throttling; reference rates, not live trading quotes; commercial use documented as allowed; provider terms apply to provider endpoints |
| ExchangeRate-API | 165 commonly circulating currencies in official supported-currency list | ILS, USD, JOD, and EGP are explicitly listed | Open/free latest updates once per day | Open API: no key, attribution required; keyed free plan: 1,500 requests/month, API key required | Historical availability was not specified in the official free-tier page checked; availability must be confirmed before relying on it | Latest endpoint supplies one base with a full rates table; cross-rates can be calculated locally | Open endpoint is rate-limited, suggested once per 24 hours or once per hour, 429 and temporary block on abuse; caching permitted; no redistribution; terms disclaim accuracy for actual transactions |
| CurrencyAPI | Official docs describe 180+ currencies and a dedicated supported-currency endpoint | Exact four-code coverage was not explicitly confirmed in the reviewed public docs; `/v3/currencies?currencies=ILS,USD,JOD,EGP` must be verified with an account/API key | Free: daily; paid plans up to hourly, 15-minute, or 60-second | API-key required; free 300/month and 10/minute | Historical back to 1999, including free plan | Pair and matrix endpoints; conversion endpoint is on paid Small and above | Free plan is private-use only; commercial use starts on paid plans; monthly 429 at quota exhaustion and minute 429 on free tier |

### 6.1 Provider findings and recommendation

Frankfurter is the strongest evidence-based starting recommendation for MIZAN:

- no API key or paid account;
- official documentation of ILS, USD, JOD, and EGP coverage;
- no monthly/daily quota;
- historical date and time-series support;
- caching and commercial use are documented;
- cross-rate calculation is explicit and avoids a server-side conversion result;
- data is clearly described as reference data, not a guaranteed live market quote.

This does not make it suitable for tax, compliance, or executable trading prices by itself. It should be labeled as a reference provider in snapshots. A second fallback provider can be considered later, but this stage makes no provider integration.

ExchangeRate-API may be a practical fallback, but its free open endpoint requires attribution and does not document historical availability on the reviewed free-tier page. Exact historical and cross-date semantics require a separate implementation decision.

CurrencyAPI offers stronger precision and rate-history options, but the API-key requirement, free-plan use restrictions, and free quota make it less suitable for an initial no-signup local application. It remains a possible future paid or fallback provider once exact coverage and commercial terms are verified by the project owner.

Official sources:

- Frankfurter: https://frankfurter.dev/
- Frankfurter currencies: https://frankfurter.dev/currencies/
- Frankfurter methodology: https://frankfurter.dev/methodology/
- Frankfurter license and terms: https://frankfurter.dev/license/
- ExchangeRate-API free tier: https://www.exchangerate-api.com/docs/free
- ExchangeRate-API supported currencies: https://www.exchangerate-api.com/docs/supported-currencies
- ExchangeRate-API terms: https://www.exchangerate-api.com/terms
- CurrencyAPI documentation: https://currencyapi.com/docs/
- CurrencyAPI pricing: https://currencyapi.com/pricing/
- CurrencyAPI currencies: https://currencyapi.com/docs/currencies/
- CurrencyAPI latest: https://currencyapi.com/docs/latest/
- CurrencyAPI historical: https://currencyapi.com/docs/historical/
- CurrencyAPI rate limits: https://currencyapi.com/docs/rate-limit/
- CurrencyAPI OpenAPI source: https://currencyapi.com/docs/openapi.yaml

## 7. Offline and Cache Strategy

The application policy below is proposed, not a guarantee from any provider.

### Proposed states

1. Internet available and fresh rate:
   - fetch exact provider text, not a pre-rounded float;
   - parse to numerator/denominator;
   - store the snapshot with `sourceClass: "live"`;
   - use the provider effective date and retrieval timestamp.
2. Internet unavailable and cached rate exists:
   - show provider, effective date, retrieved date, and age;
   - allow use only if it meets the proposed freshness limit;
   - store `sourceClass: "cached"` and the original provider observation metadata.
3. Internet unavailable and no cache:
   - block creation or editing of a cross-currency transaction;
   - allow same-currency transactions;
   - offer manual-rate entry only as a separate confirmed action.
4. API unavailable or rate-limited:
   - do not silently substitute another provider or cached rate;
   - use a fallback cache only after showing provider and age;
   - otherwise block the operation or offer manual confirmation.
5. Cached rate is old:
   - show a clear "old cached rate" warning;
   - propose acceptance only for ages up to 7 calendar days for a personal reference-rate workflow;
   - require explicit confirmation for rates older than 7 calendar days;
   - never present the cache as "live".
6. Manual rate:
   - require both source and destination currencies;
   - require exact decimal text and rational interpretation;
   - require a confirmed effective date;
   - store `sourceClass: "manual"` and `provider: "manual"`;
   - show that the rate was entered rather than provider-derived.

Proposed blocking policy:

- same-currency transaction: no network call and no exchange-rate snapshot lookup;
- fresh provider cache or live provider rate: allowed normally;
- cache less than 24 hours old: can be displayed as cached, with no warning if the application UX defines that cache age as fresh;
- cache 1–7 days old: allow only with disclosure;
- cache older than 7 days or missing provider effective date: require manual confirmation or block;
- manual rate: allowed only with explicit confirmation;
- provider 429 or API outage: cached rate may be used only under the same age policy; otherwise block.

These age limits are application policy proposals and must remain independent from provider guarantees.

## 8. Cross-Currency Transfer Design

The existing one-record transfer model should remain.

### Proposed fields

```js
{
  type: "transfer",
  accountId: "source-account-id",
  destinationAccountId: "destination-account-id",
  sourceCurrencyAtTransaction: "ILS",
  destinationCurrencyAtTransaction: "USD",
  sourceAmountMinor: 33300,
  destinationAmountMinor: 10000,
  exchangeRate: {
    baseCurrency: "ILS",
    quoteCurrency: "USD",
    numerator: 100,
    denominator: 333,
    provider: "frankfurter",
    retrievedAt: "...",
    effectiveDate: "...",
    sourceClass: "live",
    roundingMode: "half-expand"
  }
}
```

For 333 ILS to 100 USD:

- source balance decreases by exactly 33300 ILS minor units;
- destination balance increases by exactly 10000 USD minor units;
- no balance is converted twice;
- the transfer's exchange-rate snapshot is immutable;
- the existing `amountMinor` compatibility field should not be added to a balance calculation as a third value.

If user entry supplies both source and destination amounts, MIZAN should not silently prefer one and silently alter the other. The recommended policy is:

1. treat source amount as authoritative;
2. derive destination amount from the exact rate;
3. show the destination preview;
4. if the user explicitly enters the destination amount, compare it with the derived value;
5. require confirmation or store a second, manual rate that makes the entered pair consistent;
6. never hide rounding differences.

For equal currencies:

- source/destination rates are `1/1`;
- no provider call;
- source and destination minor-unit scales match;
- source deduction and destination addition should be exact;
- the transfer record remains one record.

Rounding differences:

- each currency side is rounded only to its own minor-unit scale;
- source amounts are not re-rounded on destination conversion;
- after conversion, totals are calculated in each account currency independently;
- there is no requirement that `sourceMinorAmount` and `destinationMinorAmount` correspond to the same real-world decimal before rounding, so a final half-unit mismatch may remain and must be displayed honestly.

Editing a transfer should revalidate source/destination accounts and references, re-read or reuse the rate policy, and replace the transfer record atomically. Deletion should remove the one record and rederive both balances. It must not create compensating records.

## 9. Legacy IndexedDB Migration Plan

### 9.1 Proposed schema version

Database version should advance from 2 to 3 only in a future implementation stage. This design proposes additive fields and no field deletion. Existing object stores and indexes remain unchanged unless future implementation proves that an additional transfer index is required.

### 9.2 Before and after examples

Before migration:

```js
// Account
{
  id: "account-1",
  openingBalanceMinor: 15000,
  isArchived: false
}

// Transaction
{
  id: "transaction-1",
  type: "expense",
  accountId: "account-1",
  amountMinor: 2500,
  date: "2026-12-28"
}
```

After migration:

```js
// Account
{
  id: "account-1",
  openingBalanceMinor: 15000,
  currencyCode: "ILS",
  currencyMinorUnitDigits: 2,
  isArchived: false
}

// Transaction
{
  id: "transaction-1",
  type: "expense",
  accountId: "account-1",
  amountMinor: 2500,
  date: "2026-12-28",
  transactionCurrency: "ILS",
  transactionAmountMinor: 2500,
  transactionAmountMinorDigits: 2,
  accountCurrencyAtTransaction: "ILS",
  accountAmountMinor: 2500,
  accountAmountMinorDigits: 2,
  exchangeRate: {
    baseCurrency: "ILS",
    quoteCurrency: "ILS",
    numerator: 1,
    denominator: 1,
    provider: "mizan-legacy",
    retrievedAt: null,
    effectiveDate: "2026-12-28",
    sourceClass: "legacy",
    originalPrecision: 2,
    roundingMode: "none"
  },
  legacyMigrationVersion: 3
}
```

A transfer should receive the same ILS fields, with source and destination currency set to ILS and source/destination minor amounts preserved by the existing record semantics.

### 9.3 Migration sequence

1. Open database version 2 and begin version 3 upgrade.
2. Preserve all existing stores and add fields without replacing existing object-store structures.
3. Read and validate every account:
   - `id` is valid;
   - `openingBalanceMinor` is a safe integer;
   - no duplicate account IDs;
   - no data loss in object stores.
4. Add `currencyCode = "ILS"` and `currencyMinorUnitDigits = 2` to every account.
5. Read and validate every transaction:
   - preserve every record;
   - preserve `amountMinor`;
   - preserve all existing party/payment-method snapshots and references;
   - classify every transaction as income, expense, or transfer.
6. Add legacy ILS fields:
   - income/expense: original and account amounts equal the existing `amountMinor`;
   - transfer: source amount equals the existing `amountMinor`, destination amount equals the same amount, both ILS.
7. Add the exact `1/1` ILS-to-ILS legacy rate.
8. Mark records with `legacyMigrationVersion: 3` and `sourceClass: "legacy"`.
9. Write the migration marker in `settings` only after all records validate and are written.
10. Commit the IndexedDB upgrade transaction.
11. Re-open and run post-migration validation; if validation fails, mark migration incomplete and do not expose partial-v3 behavior.

### 9.4 Atomicity and recovery

IndexedDB upgrade transactions are atomic for the upgrade itself. Any thrown validation or write error must abort the transaction and leave version 2 records unchanged.

Store a settings record such as:

```js
{
  key: "currency-migration",
  status: "complete",
  fromVersion: 2,
  toVersion: 3,
  startedAt: "...",
  completedAt: "...",
  recordCounts: {
    accounts: 0,
    transactions: 0
  },
  checksum: null
}
```

Before changing records, the migration can generate deterministic counts and cryptographic digests of serialized relevant fields where supported. Browser crypto is already used for UUIDs, but a migration checksum must be specified and tested rather than assumed.

Recovery states:

- no marker: rerun migration once; it must detect and add fields idempotently;
- `started`: do not assume completion; open version 3 and validate fully before changing application behavior;
- `complete`: validate record counts and checksums, then no-op;
- validation failure: abort or stop, keep app on legacy behavior, preserve a user-visible diagnostic.

Do not delete or silently rewrite legacy records after a failed migration.

### 9.5 Rollback/recovery

The browser IndexedDB upgrade transaction provides rollback for schema and record writes. The application should also keep a rollback-safe backup strategy:

- take an in-memory or persisted summary count of each store before migration;
- where practical, store a serialized pre-migration snapshot in the settings store or a dedicated backup store;
- do not delete the backup after success until a future backup retention policy is approved;
- if a migration is interrupted after database version 3 is committed, treat restart as recovery rather than rerunning version 2 upgrade logic;
- recovery must compare record counts and exact key/amount data before applying any repair;
- never infer missing fields from today's rates.

This design does not recommend a manual database export or destructive downgrade. Downgrading IndexedDB itself is not supported safely.

### 9.6 Validation before and after

Before migration:

- database version equals 2;
- account and transaction stores exist;
- all account IDs are strings;
- every opening balance is a safe integer;
- every existing transaction amount is a positive safe integer;
- transfer destination differs from source;
- referenced account IDs exist for transactions that predate the migration;
- counts and key sets are recorded.

After migration:

- all account IDs, opening balances, and transaction IDs remain unchanged;
- all existing `amountMinor` values remain unchanged;
- no existing party/payment snapshots are lost;
- every account is ILS and has precision 2;
- every existing transaction is ILS/ILS with `1/1`;
- every income/expense account amount equals the existing amount;
- every transfer has source and destination ILS amounts equal to the existing amount;
- record counts match pre-migration counts;
- existing indexes still work;
- new application code cannot mark legacy records as live or cached.

## 10. Security and Privacy Considerations

- Keep the API key in a backend or OS secret only if a keyed provider is later added. MIZAN has no mandatory backend, so the initial provider should not require one.
- Never place account names, transaction descriptions, party names, or payment identifiers in provider URLs or request bodies.
- Provider requests need only currency pairs and dates.
- Cache provider rates locally; do not cache personal financial records in the provider.
- Encrypting IndexedDB is not currently specified. A future implementation should assume local browser storage is still subject to device/XSS risk.
- Validate every provider response before parsing; reject unknown currencies, non-numeric values, duplicate rates, and implausible but syntactically valid responses.
- Reject provider decimals longer than the approved rational parser limit rather than `Number`.
- Store provider terms and attribution in UI metadata where required.
- For ExchangeRate-API open/free use, attribution must remain visible in the UI.
- Do not send API requests during design or migration. No provider API key or account has been created.

## 11. Edge Cases and Failure Handling

| Case | Required behavior |
|---|---|
| Zero source amount | Allow only for configuration or preview if the domain permits; normal transaction validation continues to reject non-positive transaction amounts |
| Negative opening balance | Preserve and validate |
| Negative conversion preview | Apply sign-preserving half-away rounding |
| JPY/zero decimal scale | Minor unit equals major unit; no implied `.00` |
| JOD/three decimal scale | Use scale 1000 and keep three-digit parse precision |
| Uneven rate | Store exact rational; round only once to destination minor units |
| Reverse conversion | Use inverse rational and test independently; do not expect exact round-trip |
| Same-currency transaction | Exact `1/1`, no network call |
| Very small amount | Reject if destination conversion rounds to zero unless zero-valued transactions are explicitly approved |
| Large amount near `MAX_SAFE_INTEGER` | Use `BigInt`; reject overflow |
| Provider rate `0` or negative | Reject |
| Malformed provider decimal | Reject; do not fall back to `Number` parsing |
| Missing destination account on transfer | Reject atomically |
| Archived source/destination account | Reject new operations unless edit semantics explicitly allow existing references |
| Account currency changed later | Block if transactions exist or preserve historical snapshots and opening balance policy |
| Duplicate migration run | No-op or add missing fields only; never alter existing values |
| Interrupted migration | Recover using marker and full validation |
| Request abort/transaction abort | Abort all proposed writes and leave data unchanged |
| Provider unavailable | Cached/manual policy applies; otherwise block |
| Stale cache | Label clearly; enforce proposed age policy |
| Editing historical transaction | Preserve snapshot unless amount, currencies, or exchange policy changes |

## 12. Proposed Automated Test Matrix

### Pure exact-money tests

- ILS 100.50 parses to 10050 agorot.
- JOD 1.001 parses to 1001 fils.
- JPY 100 parses to 100.
- `500 USD` at `333/100` becomes 16650 ILS minor units.
- `333 ILS` at `100/333` becomes 10000 USD minor units.
- Uneven rate `1/6` rounds half away correctly.
- Reverse conversion is tested independently.
- Same-currency uses exact `1/1`.
- Zero and negative values are covered according to domain rules.
- `MAX_SAFE_INTEGER` conversion products reject overflow rather than wrap.
- malformed decimal strings, zero denominator, unsafe numerator, and extra precision are rejected.

### Service design tests

- account creation defaults to ILS while still allowing supported codes;
- opening balances remain in account minor units;
- account with transactions rejects changing currency;
- regular transactions store original and account amounts separately;
- editing a transaction reuses or replaces rate snapshots correctly;
- deleting a transaction rederives balances;
- missing, archived, or mismatched account references are rejected;
- one transfer record affects one source and one destination;
- same-currency transfer preserves total value;
- cross-currency transfer stores source/destination amounts and one exact rate snapshot;
- transfer edit and delete preserve one-record semantics.

### Cache/provider tests

- fresh live snapshot;
- cached snapshot younger than 24 hours;
- cached snapshot one to seven days old;
- cached snapshot older than seven days;
- cache unavailable;
- provider unavailable;
- 429/rate-limit response;
- manual rate confirmation;
- provider decimal parsed exactly;
- stale cache is never labeled live.

### Migration tests

Use isolated `fake-indexeddb` databases:

- create synthetic version 2 accounts and transactions;
- verify every account becomes ILS/2 digits;
- verify every existing opening balance and `amountMinor` is unchanged;
- verify all existing party/payment snapshots remain unchanged;
- verify legacy ILS/ILS rate is `1/1`;
- rerun migration and verify idempotency;
- abort migration halfway and confirm no partial records;
- interrupted marker followed by recovery validation;
- migration with duplicate keys or malformed account data rejects safely;
- blocked upgrade behavior remains handled;
- version-change behavior remains handled;
- post-migration read/write operations work;
- migration from v1 to v3 is explicitly not assumed; test only after defining the v1-to-v2 compatibility path.

## 13. Recommended Implementation Order

1. Add a pure currency registry and exact minor-unit parser/formatter tests.
2. Add pure rational conversion and rounding functions with overflow tests.
3. Extend account validation and balance derivation without changing legacy ILS behavior.
4. Add exchange-rate snapshot structures and provider adapters behind pure interfaces.
5. Implement a cache and freshness policy with explicit source classifications.
6. Implement the IndexedDB v3 migration and isolated migration tests.
7. Add cross-currency regular transaction service behavior.
8. Add cross-currency transfer behavior to the existing one-record model.
9. Update UI forms and labels only after service behavior is stable.
10. Add reporting and export display rules for account currencies and original amounts.

No implementation step in this document has been executed.

## 14. Explicit Unresolved Decisions Requiring User Approval

1. Which provider should be the default: Frankfurter, ExchangeRate-API, or CurrencyAPI?
   - Evidence currently favors Frankfurter for a no-key local application.
2. What cache freshness limit should be final?
   - The proposed 24-hour fresh/7-day maximum policy requires product approval.
3. Which currencies should ship in the initial allow-list?
   - At minimum, ILS, USD, JOD, and EGP; the final broader set is unresolved.
4. Should account currency changes be prohibited after the account has transactions?
   - Recommended, but explicit policy approval is needed.
5. Should cross-currency regular transactions block when no fresh or usable cached rate exists, or allow manual confirmation?
   - The proposed default is manual confirmation only.
6. When both source and destination transfer amounts are entered, should the source or destination be authoritative?
   - The proposed default is source-authoritative.
7. What rounding mode should be final: half away from zero, half up, or a locale-specific policy?
   - The proposed default is half away from zero.
8. Should the provider's exact rational be reconstructed from decimal text, or should provider-specific rational metadata be supplied?
   - Decimal text reconstruction is proposed.
9. What persisted backup/rollback retention policy should follow a successful migration?
   - The design proposes an initial settings marker and optional snapshot, but retention is unresolved.
10. Is CurrencyAPI exact coverage for ILS, USD, JOD, and EGP required before choosing it?
   - It could not be verified in the reviewed public documentation without an account/key.
