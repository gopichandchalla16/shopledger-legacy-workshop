# ShopLedger

ShopLedger is a small browser based point of sale and shop ledger for retail and wholesale sales. It serves a static HTML/CSS/JavaScript interface from an Express application and stores products, orders, customers, settlements, and audit entries in `data/db.json`.

## Features

- Product catalog with category/search filters and sellable-stock display.
- Cash, UPI, and registered-customer Khata orders, with pending/completed status.
- Coupon validation, item GST calculations, and printable HTML invoices.
- Order history with search, status/date filters, and cancellation.
- Customer balances and Khata settlements.
- Dashboard, inventory view, and GST invoice reconciliation.

## Requirements and setup

Use Node.js 22 or newer with npm. The current `package.json` does not declare an `engines` field, so it does not enforce that version requirement. Runtime dependencies are Express 4 and body-parser, declared in `package.json`.

```sh
git clone https://github.com/gopichandchalla16/shopledger-legacy-workshop.git
cd shopledger-legacy-workshop
git switch --track origin/fix/shop
npm install
npm start
```

Open <http://localhost:3000>. `config.js` uses port 3000 by default; it accepts the `PORT` environment variable to select another port.

Check out `fix/shop` to get the invoice consistency fix described below. The default `npm test` command is only a placeholder that prints an error and exits unsuccessfully; run the tests with `node --test`.

> **Data warning:** placing an order, cancelling an order, or recording a settlement writes to `data/db.json`. Back up this file before operating on data you need to preserve. Tests use in-memory fixtures and must not read or write this file.

## Project map

| Path | Responsibility |
|---|---|
| `server.js` | Express setup, static UI, route mounting, printable invoice endpoint |
| `config.js` | Port, shop details, HSN tax slabs, inventory defaults, coupon definitions, admin export credential |
| `routes/products.js` | Product and active-coupon endpoints |
| `routes/orders.js` | Order read/create/cancel endpoints |
| `routes/customers.js` | Customer listing and settlement endpoint |
| `routes/reports.js` | Dashboard, GST reconciliation, price preview, admin export |
| `lib/store.js` | Synchronous JSON file read/write and audit log append |
| `lib/inventory.js` | Product lookup, sellable stock, stock checks/deduction, inventory summary |
| `lib/pricing.js` | Subtotal, coupon discount, line-level taxable amounts and totals |
| `lib/tax.js` | GST rate lookup and CGST/SGST split |
| `lib/coupons.js` | Coupon normalization, validation, discount calculation, active list |
| `lib/orders.js` | Order creation, lookup, cancellation, filtering and sorting |
| `lib/ledger.js` | Customer balances, Khata charges/reversals, settlements |
| `lib/invoice.js` | Invoice totals and printable HTML rendering |
| `lib/reports.js` | Dashboard summary and invoice/order reconciliation |
| `lib/dates.js` | DD/MM/YYYY dates, date-key normalization, fiscal year helper |
| `data/db.json` | The application’s JSON datastore and initial sample records |
| `public/` | Browser UI: `index.html`, `js/app.js`, `css/style.css` |
| `test/invoice.test.js` | Invoice and reconciliation tests using in-memory order data |
| `docs/architecture.svg` | Architecture and order-flow diagram |
| `AGENTS.md` | Repository development guidance |

![ShopLedger architecture](docs/architecture.svg)

## Order placement flow

1. `public/js/app.js` posts selected items, customer details, payment mode, status, and coupon to `POST /api/orders`.
2. `routes/orders.js` reads the JSON store, resolves each product, and defaults invalid/missing quantities to one.
3. It checks stock, validates a supplied coupon, and calls `pricing.computeTotals`.
4. For Khata payment only, it requires a registered customer and charges the order against the customer’s credit limit.
5. It deducts stock, adds the order, adds an audit entry, and writes the JSON store.
6. The route returns the created order to the browser.

## HTTP endpoints

The routers are mounted at `/api`; the invoice HTML route is mounted directly by `server.js`.

| Method | Path | Purpose |
|---|---|---|
| GET | `/api/products` | List products; optional `category` and `search` query filters |
| GET | `/api/coupons` | List active coupons |
| GET | `/api/orders` | List orders; optional `status`, `search`, `from`, and `to` filters |
| GET | `/api/orders/:id` | Read one order |
| POST | `/api/orders` | Place an order and persist stock, ledger, and audit changes |
| POST | `/api/orders/:id/cancel` | Cancel an order and persist the result |
| GET | `/api/customers` | List customer balances and recent settlements |
| POST | `/api/customers/:id/settle` | Record and persist a Khata settlement |
| GET | `/api/reports/dashboard` | Dashboard summary, shop details, recent audit entries |
| GET | `/api/reports/gst-reconciliation` | Compare invoice figures with stored order tax and totals |
| POST | `/api/pricing/preview` | Calculate a cart preview and coupon validation result |
| GET | `/api/admin/export?key=…` | Export the JSON data when the configured key is supplied |
| GET | `/orders/:id/invoice` | Render a printable HTML invoice |

The admin export key is deliberately not reproduced here. It is configured in `config.js`; the route accepts it as a query parameter.

## GST and coupon calculations

`lib/tax.js` first honors a numeric `gstRate` on a line (values above 1 are interpreted as a percentage). Otherwise it looks up the exact HSN string in `config.tax.hsnSlabs`; unmatched HSN values use the configured 18% default. The configured rates are 5%, 12%, and 18%. Despite a comment describing prefixes, the implementation uses an exact HSN key lookup.

`lib/pricing.js` calculates the item subtotal, then the active coupon discount. Percentage coupons apply to subtotal, respect their minimum order and maximum discount, and are capped at the subtotal; flat coupons discount up to their configured value and subtotal. The cart discount is apportioned proportionally across item lines. GST is calculated on each rounded post-discount taxable line, and line taxes are rounded to two decimal places before summing. Total is post-discount taxable value plus GST. `lib/tax.js` splits GST into rounded CGST and the remaining SGST.

Configured active coupons are `SAVE10` (10%, minimum ₹500, maximum ₹150), `FLAT50` (₹50, minimum ₹300), `WELCOME` (5%, maximum ₹100), and `WHOLESALE15` (15%, minimum ₹2,000, maximum ₹400). `DIWALI20` is inactive and is not returned by the active-coupon endpoint.

For an order with all four stored totals (`subtotal`, `discount`, `tax`, and `total`), the fixed invoice uses those recorded figures even if the coupon has since expired. If any one is missing, `lib/invoice.js` uses all four figures and the line breakdown from `pricing.computeTotals(items, coupon)`; it does not mix recorded and recalculated totals. The printed totals rows put the coupon discount before GST.

## Issue #2: invoice totals match billed totals

**Problem:** printable invoice totals and GST differed from what the order recorded as billed.

**Cause:** the old invoice calculation used the 18% fallback rather than HSN slabs, calculated percentage coupons on subtotal plus tax, and did not apply coupon maximums or minimum order requirements.

**Solution:** `lib/invoice.js` now shares `pricing.computeTotals` for incomplete orders and uses the complete recorded totals for historical orders. Per-line GST uses HSN rates on post-discount taxable values. The report suite reconciles the eight sample records to zero mismatches after the fix.

| Order | Old invoice total | Billed total | Fixed invoice total |
|---:|---:|---:|---:|
| 1001 | ₹719.80 | ₹676.90 | ₹676.90 |
| 1002 | ₹1,083.24 | ₹963.90 | ₹963.90 |
| 1003 | ₹422.00 | ₹399.35 | ₹399.35 |
| 1004 | ₹2,378.88 | ₹2,194.50 | ₹2,194.50 |
| 1005 | ₹1,130.00 | ₹1,041.96 | ₹1,041.96 |
| 1006 | ₹1,356.41 | ₹1,305.11 | ₹1,305.11 |
| 1007 | ₹1,510.40 | ₹1,407.00 | ₹1,407.00 |
| 1008 | ₹590.00 | ₹590.00 | ₹590.00 |

The before/after values were computed by running the code at commits `68c85a9` and `d3d92b5` against the same eight in-memory sample orders. `node --test` passes 9 tests, including reconciliation of all eight copied orders (`totalChecked: 8`, `mismatchCount: 0`, `totalDelta: 0`).

**Limitation:** stored totals are treated as the source of truth when all are present. The invoice and reconciliation report will not detect incorrect stored totals in that case.

## Known open problems (not fixed by issue #2)

- **Stock check and cancellation:** `lib/inventory.js` rejects `qty >= sellable`, so an order cannot use the last available unit. Order creation subtracts quantities from physical `stock`, but cancellation calls `inventory.release`, which looks up `item.productId`; order line items carry `id`. The cancelled quantity therefore is not restored to physical stock.
- **Order sorting and date filtering:** `lib/orders.js` sorts and filters DD/MM/YYYY date strings lexicographically. That is not chronological for dates across different days/months, so order lists and date ranges can be incorrect.
- **Khata settlement:** `routes/customers.js` passes the request amount through and `lib/ledger.js` adds it to `totalSettled` before numeric conversion. Browser form values are strings, which can concatenate with a numeric total and corrupt the balance.
- **Security:** ordinary order, customer, and report routes have no authentication or authorization. The admin export credential is hard-coded in `config.js` and passed in a query string. The browser UI inserts some persisted and request-supplied values into `innerHTML` without HTML escaping, creating an injection risk if those values are untrusted.

These findings are confirmed from the current code and are not fixed in this branch.

## Links

- [Issue #2: Invoice totals and GST breakdown do not match billed order amounts](https://github.com/gopichandchalla16/shopledger-legacy-workshop/issues/2)
- [PR #1: Fix invoice totals to match billed amounts](https://github.com/gopichandchalla16/shopledger-legacy-workshop/pull/1)
- [AGENTS.md](AGENTS.md)
