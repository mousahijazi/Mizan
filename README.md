# ميزان | MIZAN

MIZAN is an Arabic-first, local-first personal finance application. The
interface uses right-to-left layout, responsive navigation, and IndexedDB.

## Current foundation

The project has an Arabic RTL app shell, shared visual tokens, personal
accounts, external parties and payment methods, and local income, expense, and
internal transfer records. Bills, categories, reports, backup, synchronization,
and assistant features remain out of scope for the current stage.

## Technology

- Node.js 24
- JavaScript
- Next.js App Router and React
- Tailwind CSS
- npm

## Run locally

```bash
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

Run the automated unit and IndexedDB service tests with:

```bash
npm test
```

The suite uses Node's built-in test runner and `fake-indexeddb`; each database
test creates a fresh in-memory factory and closes its connection during
cleanup. Coverage includes integer-money handling, financial services,
reference protections, database transactions, and versioned upgrades.

There is not yet a component-rendering test environment. The current suite
executes plain JavaScript with Node, while the React components use JSX and
browser interactions; rendering-only assertions would not reliably cover those
behaviors. A later testing stage can add a small DOM/JSX test setup and focused
interaction tests without changing the app's runtime architecture.

External parties currently support archival rather than hard deletion; the
service has no party-delete operation to exercise.

## Main areas

- `src/app`: root layout and route pages
- `src/components/layout`: shared app shell and navigation
- `src/components/common`: shared page-level presentation
- `public`: static assets and the app manifest

## Roadmap

1. Project setup — complete.
2. Project structure and UI foundation — complete.
3. IndexedDB foundation — complete.
4. Accounts management — complete.
5. Financial operations and external parties — implemented, awaiting review.
6. Categories and transaction classification.
7. Roadmap review — the core internal-transfer operation is delivered in
   Stage 5; do not duplicate it as a separate transfer implementation.
8. Bills.
9. Backup and restore.
10. Real dashboard.
11. Reports and analytics.
12. Local assistant.
13. Cross-device synchronization.
14. PWA and offline experience.
15. Desktop and mobile packaging.

The manifest is metadata only; there is no service worker or offline app-shell
implementation yet.

## Local database foundation

The browser-only IndexedDB service lives in `src/db`. It opens the versioned
`mizan-local` database on demand and shares one connection. Schema version 2 is
an additive upgrade: it preserves the v1 accounts, transactions, bills, and
settings stores and adds external-party/payment-method stores and transaction
indexes.

Accounts are managed through `src/services/accounts-service.js`; opening
balances are stored as integer agorot in `openingBalanceMinor`. Current account
balances are derived from those opening balances and the transaction ledger.
Income, expenses, and internal transfers are stored as integer agorot by
`src/services/transactions-service.js`. A transfer is one linked record with
source and destination account references, not two independent transactions.
External parties and their payment methods are maintained separately and never
contribute to personal account balances. Transaction records snapshot party and
payment-method labels so later edits or removals do not rewrite history.
Unknown legacy transaction shapes are retained but are not guessed into a
balance; the account view reports that calculation problem explicitly.

The Arabic UI formats ILS without using floating-point values for storage.
These records are local history only; they do not initiate payments or connect
to external financial institutions.

Database helpers must be called from browser code, not during server rendering.
Transaction callbacks should enqueue their IndexedDB requests synchronously;
IndexedDB transactions may close when control yields before new requests are
queued.

The account service checks transaction references before deleting an account
or changing its opening balance. Accounts with history should be archived,
not deleted. Add new business operations to feature services rather than
calling IndexedDB from UI components.
