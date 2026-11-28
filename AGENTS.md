# Repository guidance

## Stack

- Node.js CommonJS application using Express 4 and body-parser.
- Browser UI is static HTML, CSS, and JavaScript served from `public/`.
- Application data is stored in `data/db.json` through `lib/store.js`.
- No database server or frontend build system is configured.

## Module map

- `server.js` starts the Express app, serves `public/`, and mounts the API routers.
- `config.js` contains shop, tax, inventory, and coupon settings.
- `routes/` contains the products, orders, customers, and reports routers.
- `lib/` contains storage, inventory, pricing/tax/coupon, order, ledger, invoice, report, and date logic.
- `public/` contains the browser UI; `data/db.json` is the JSON data store.

## Commands

- Start the app: `npm start` (runs `node server.js`).
- Run tests: `node --test`.
- The `npm test` script is only a placeholder; it prints an error and exits unsuccessfully.

## Working rules

- Write characterization tests before changing behaviour.
- Change only the module the ticket is about.
- Tests must never read from or write to `data/db.json`.
- Add no dependencies.
