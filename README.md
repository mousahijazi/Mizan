# ميزان | MIZAN

MIZAN is an Arabic-first foundation for a personal finance application. The
interface uses right-to-left layout and responsive navigation.

## Current foundation

The project has an Arabic RTL app shell, shared visual tokens, an IndexedDB
foundation, and a local Accounts module. Income, expenses, transfers, bills,
and reporting workflows remain planned for later stages.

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

## Main areas

- `src/app`: root layout and route pages
- `src/components/layout`: shared app shell and navigation
- `src/components/common`: shared page-level presentation
- `public`: static assets and the app manifest

The manifest is metadata only; there is no service worker or offline app-shell
implementation yet.

## Local database foundation

The browser-only IndexedDB service lives in `src/db`. It opens the versioned
`mizan-local` database on demand and shares one connection. Stores use `id` as
the key for accounts, transactions, and bills, and `key` for settings. Accounts
are managed through `src/services/accounts-service.js`; opening balances are
stored as integer agorot in `openingBalanceMinor`. The Accounts UI formats ILS
without using floating-point values for storage.

Database helpers must be called from browser code, not during server rendering.
Transaction callbacks should enqueue their IndexedDB requests synchronously;
IndexedDB transactions may close when control yields before new requests are
queued.

The account service checks transaction references before deleting an account
or changing its opening balance. Accounts with history should be archived,
not deleted. Add new business operations to feature services rather than
calling IndexedDB from UI components.
