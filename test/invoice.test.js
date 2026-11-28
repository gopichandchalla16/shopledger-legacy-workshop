'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const invoice = require('../lib/invoice');
const pricing = require('../lib/pricing');
const tax = require('../lib/tax');
const coupons = require('../lib/coupons');

test('CURRENT BEHAVIOUR: invoice uses the 18% fallback instead of the configured 5% HSN slab', function () {
  const order = {
    items: [{ name: 'Rice', sku: 'RICE-1', hsn: '1006', price: 100, qty: 1 }]
  };

  assert.equal(tax.getSlabPercent(order.items[0]), 5);
  assert.equal(invoice.computeInvoiceFigures(order).rows[0].gstPercent, 18);
  assert.deepEqual(
    { subtotal: invoice.computeInvoiceFigures(order).subtotal, tax: invoice.computeInvoiceFigures(order).tax, total: invoice.computeInvoiceFigures(order).total },
    { subtotal: 100, tax: 18, total: 118 }
  );
});

test('CURRENT BEHAVIOUR: invoice coupon discount is calculated on subtotal plus tax, without the configured cap', function () {
  const order = {
    coupon: 'SAVE10',
    items: [{ name: 'Bulk item', price: 2000, qty: 1 }]
  };
  const figures = invoice.computeInvoiceFigures(order);

  assert.equal(coupons.validate('SAVE10', 2000).discount, 150);
  assert.equal(figures.tax, 360);
  assert.equal(figures.discount, 236);
  assert.equal(figures.total, 2124);
});

test('CURRENT BEHAVIOUR: invoice charges a flat coupon even when its configured minimum order is not met', function () {
  const order = {
    coupon: 'FLAT50',
    items: [{ name: 'Small item', price: 100, qty: 1 }]
  };
  const figures = invoice.computeInvoiceFigures(order);

  assert.equal(coupons.validate('FLAT50', 100).valid, false);
  assert.equal(figures.discount, 50);
  assert.equal(figures.total, 68);
});

test('CURRENT BEHAVIOUR: order pricing applies coupon discount before GST while invoice pricing subtracts it after GST', function () {
  const items = [{ name: 'Welcome item', hsn: '1006', price: 1000, qty: 1 }];
  const order = { coupon: 'WELCOME', items: items };
  const billed = pricing.computeTotals(items, 'WELCOME');
  const invoiced = invoice.computeInvoiceFigures(order);

  assert.deepEqual(
    { billedTax: billed.tax, billedDiscount: billed.discount, billedTotal: billed.total },
    { billedTax: 47.5, billedDiscount: 50, billedTotal: 997.5 }
  );
  assert.deepEqual(
    { invoiceTax: invoiced.tax, invoiceDiscount: invoiced.discount, invoiceTotal: invoiced.total },
    { invoiceTax: 180, invoiceDiscount: 59, invoiceTotal: 1121 }
  );
});

test('CURRENT BEHAVIOUR: invoice rounds displayed line GST but sums unrounded line GST for totals', function () {
  const order = {
    items: [
      { name: 'A', price: 0.05, qty: 1, gstRate: 10 },
      { name: 'B', price: 0.05, qty: 1, gstRate: 10 }
    ]
  };
  const figures = invoice.computeInvoiceFigures(order);

  assert.deepEqual(figures.rows.map(function (row) { return row.lineTax; }), [0.01, 0.01]);
  assert.equal(figures.tax, 0.01);
  assert.equal(figures.cgst, 0.01);
  assert.equal(figures.sgst, 0);
});

test('CURRENT BEHAVIOUR: report reconciliation uses invoice figures against the stored order totals', function () {
  const invoiceFigures = invoice.computeInvoiceFigures({
    items: [{ name: 'Rice', hsn: '1006', price: 100, qty: 1 }]
  });

  assert.deepEqual(
    { invoiceTax: invoiceFigures.tax, invoiceTotal: invoiceFigures.total },
    { invoiceTax: 18, invoiceTotal: 118 }
  );
});
