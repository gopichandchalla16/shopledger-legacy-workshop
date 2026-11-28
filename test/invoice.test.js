'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const invoice = require('../lib/invoice');
const pricing = require('../lib/pricing');
const reports = require('../lib/reports');
const tax = require('../lib/tax');

function assertInvoiceMatchesBilled(order) {
  const actual = invoice.computeInvoiceFigures(order);
  const billedTax = Number(order.tax || 0);
  const expectedSplit = tax.splitCgstSgst(billedTax);

  assert.deepEqual(
    {
      subtotal: actual.subtotal,
      discount: actual.discount,
      tax: actual.tax,
      cgst: actual.cgst,
      sgst: actual.sgst,
      total: actual.total
    },
    {
      subtotal: Number(order.subtotal || 0),
      discount: Number(order.discount || 0),
      tax: billedTax,
      cgst: expectedSplit.cgst,
      sgst: expectedSplit.sgst,
      total: Number(order.total || 0)
    }
  );

  const expected = pricing.computeTotals(order.items || [], '');
  const discountRatio = expected.subtotal ? Number(order.discount || 0) / expected.subtotal : 0;
  for (let i = 0; i < actual.rows.length; i++) {
    const item = order.items[i];
    const line = Math.round(Number(item.price) * Number(item.qty) * 100 + 1e-7) / 100;
    const lineDiscount = Math.round(line * discountRatio * 100 + 1e-7) / 100;
    const taxable = Math.round((line - lineDiscount) * 100 + 1e-7) / 100;
    const rate = tax.getRateForItem(item);
    const lineTax = Math.round(taxable * rate * 100 + 1e-7) / 100;
    assert.equal(actual.rows[i].gstPercent, Math.round(rate * 100));
    assert.equal(actual.rows[i].taxable, taxable);
    assert.equal(actual.rows[i].lineTax, lineTax);
  }
}

test('invoice matches the recorded billed subtotal, discount, GST split, and total', function () {
  const items = [
    { name: 'Rice', hsn: '1006', price: 1000, qty: 1 },
    { name: 'Ghee', hsn: '0405', price: 500, qty: 1 }
  ];
  const billed = pricing.computeTotals(items, 'WELCOME');
  const order = Object.assign({ items: items }, billed);

  assertInvoiceMatchesBilled(order);
});

test('each invoice line uses its HSN GST slab on its post-discount taxable value', function () {
  const items = [
    { name: 'Rice', hsn: '1006', price: 1000, qty: 1 },
    { name: 'Coffee', hsn: '0901', price: 500, qty: 1 }
  ];
  const billed = pricing.computeTotals(items, 'WELCOME');
  const order = Object.assign({ items: items }, billed);
  const figures = invoice.computeInvoiceFigures(order);

  assert.deepEqual(figures.rows.map(function (row) {
    return { gstPercent: row.gstPercent, taxable: row.taxable, tax: row.lineTax };
  }), billed.lines.map(function (line) {
    return { gstPercent: line.gstPercent, taxable: line.taxable, tax: line.tax };
  }));
});

test('an old order remains equal to its recorded billed amounts when its coupon is now inactive', function () {
  const items = [{ name: 'Old rice order', hsn: '1006', price: 1000, qty: 1 }];
  const order = {
    coupon: 'DIWALI20',
    items: items,
    subtotal: 1000,
    discount: 200,
    tax: 40,
    total: 840
  };

  assert.equal(require('../config').coupons.DIWALI20.active, false);
  assertInvoiceMatchesBilled(order);
});

test('missing recorded totals are calculated together with the valid coupon', function () {
  const order = {
    coupon: 'SAVE10',
    items: [{ name: 'Rice', hsn: '1006', price: 600, qty: 1 }]
  };
  const billed = pricing.computeTotals(order.items, order.coupon);
  const figures = invoice.computeInvoiceFigures(order);

  assert.deepEqual(
    { subtotal: figures.subtotal, discount: figures.discount, tax: figures.tax, cgst: figures.cgst, sgst: figures.sgst, total: figures.total },
    { subtotal: billed.subtotal, discount: billed.discount, tax: billed.tax, cgst: billed.cgst, sgst: billed.sgst, total: billed.total }
  );
  assert.deepEqual(figures.rows.map(function (row) {
    return { gstPercent: row.gstPercent, taxable: row.taxable, tax: row.lineTax };
  }), billed.lines.map(function (line) {
    return { gstPercent: line.gstPercent, taxable: line.taxable, tax: line.tax };
  }));
});

test('one missing recorded total causes all figures to come from pricing.computeTotals', function () {
  const order = {
    coupon: 'SAVE10',
    items: [{ name: 'Rice', hsn: '1006', price: 600, qty: 1 }],
    discount: 0,
    tax: 0,
    total: 0
  };
  const billed = pricing.computeTotals(order.items, order.coupon);
  const figures = invoice.computeInvoiceFigures(order);

  assert.deepEqual(
    { subtotal: figures.subtotal, discount: figures.discount, tax: figures.tax, cgst: figures.cgst, sgst: figures.sgst, total: figures.total },
    { subtotal: billed.subtotal, discount: billed.discount, tax: billed.tax, cgst: billed.cgst, sgst: billed.sgst, total: billed.total }
  );
  assert.deepEqual(figures.rows.map(function (row) {
    return { taxable: row.taxable, tax: row.lineTax };
  }), billed.lines.map(function (line) {
    return { taxable: line.taxable, tax: line.tax };
  }));
});

test('recorded zero totals are treated as present and retained', function () {
  const figures = invoice.computeInvoiceFigures({
    coupon: 'SAVE10',
    items: [{ name: 'Rice', hsn: '1006', price: 600, qty: 1 }],
    subtotal: 0,
    discount: 0,
    tax: 0,
    total: 0
  });

  assert.deepEqual(
    { subtotal: figures.subtotal, discount: figures.discount, tax: figures.tax, cgst: figures.cgst, sgst: figures.sgst, total: figures.total },
    { subtotal: 0, discount: 0, tax: 0, cgst: 0, sgst: 0, total: 0 }
  );
});

test('GST split adds back to the recorded tax when it is one paisa', function () {
  const figures = invoice.computeInvoiceFigures({
    items: [{ name: 'Rice', hsn: '1006', price: 0.1, qty: 1 }],
    subtotal: 0.1,
    discount: 0,
    tax: 0.01,
    total: 0.11
  });

  assert.equal(figures.cgst + figures.sgst, figures.tax);
});

test('GST reconciliation matches all eight copied in-memory historical orders', function () {
  const orders = [
    { id: 1001, date: '28/12/2021', customer: 'Meera Joshi', status: 'completed', coupon: '', subtotal: 610, discount: 0, tax: 66.9, total: 676.9, items: [
      { sku: 'BEV-001', name: 'Assam CTC Masala Chai 250g', hsn: '0902', price: 140, qty: 2 },
      { sku: 'GRN-002', name: 'Unpolished Toor Dal 1kg', hsn: '0713', price: 165, qty: 2 }
    ] },
    { id: 1002, date: '05/01/2022', customer: 'Anil Kulkarni', status: 'completed', coupon: 'SAVE10', subtotal: 1020, discount: 102, tax: 45.9, total: 963.9, items: [
      { sku: 'GRN-001', name: 'Indrayani Basmati Rice 5kg', hsn: '1006', price: 640, qty: 1 },
      { sku: 'OIL-001', name: 'Cold-Pressed Sunflower Oil 1L', hsn: '1512', price: 190, qty: 2 }
    ] },
    { id: 1003, date: '14/01/2022', customer: 'Walk-in', status: 'completed', coupon: 'FLAT50', subtotal: 400, discount: 50, tax: 49.35, total: 399.35, items: [
      { sku: 'DRY-002', name: 'Pasteurized Table Butter 500g', hsn: '0405', price: 260, qty: 1 },
      { sku: 'BEV-001', name: 'Assam CTC Masala Chai 250g', hsn: '0902', price: 140, qty: 1 }
    ] },
    { id: 1004, date: '30/01/2022', customer: 'Kalyani Foods (Wholesale)', status: 'completed', coupon: 'SAVE10', subtotal: 2240, discount: 150, tax: 104.5, total: 2194.5, items: [
      { sku: 'OIL-002', name: 'Cold-Pressed Groundnut Oil 5L', hsn: '1508', price: 1120, qty: 2 }
    ] },
    { id: 1005, date: '02/02/2022', customer: 'Priya Nair', status: 'completed', coupon: 'FLAT50', subtotal: 1000, discount: 50, tax: 91.96, total: 1041.96, items: [
      { sku: 'GRN-001', name: 'Indrayani Basmati Rice 5kg', hsn: '1006', price: 640, qty: 1 },
      { sku: 'BEV-003', name: 'Kokum Sherbet Concentrate 750ml', hsn: '2106', price: 180, qty: 2 }
    ] },
    { id: 1006, date: '18/02/2022', customer: 'Meera Joshi', status: 'completed', coupon: 'WELCOME', subtotal: 1210, discount: 60.5, tax: 155.61, total: 1305.11, items: [
      { sku: 'DRY-001', name: 'A2 Gir Cow Ghee 500ml', hsn: '0405', price: 450, qty: 2 },
      { sku: 'BEV-002', name: 'Filter Coffee Decoction Blend 500g', hsn: '0901', price: 310, qty: 1 }
    ] },
    { id: 1007, date: '04/03/2022', customer: 'Suresh Deshmukh', status: 'pending', coupon: '', subtotal: 1280, discount: 0, tax: 127, total: 1407, items: [
      { sku: 'DRY-001', name: 'A2 Gir Cow Ghee 500ml', hsn: '0405', price: 450, qty: 2 },
      { sku: 'OIL-001', name: 'Cold-Pressed Sunflower Oil 1L', hsn: '1512', price: 190, qty: 2 }
    ] },
    { id: 1008, date: '15/03/2022', customer: 'Walk-in', status: 'completed', coupon: '', subtotal: 500, discount: 0, tax: 90, total: 590, items: [
      { sku: 'BEV-001', name: 'Assam CTC Masala Chai 250g', hsn: '0902', price: 140, qty: 1 },
      { sku: 'BEV-003', name: 'Kokum Sherbet Concentrate 750ml', hsn: '2106', price: 180, qty: 2 }
    ] }
  ];
  const result = reports.getGstReconciliation({ orders: orders, products: [], customers: [] });

  assert.equal(result.totalChecked, 8);
  assert.equal(result.mismatchCount, 0);
  assert.equal(result.totalDelta, 0);
});

test('invoice totals rows show the pre-GST discount before the GST row', function () {
  const items = [{ name: 'Rice', hsn: '1006', price: 1000, qty: 1 }];
  const billed = pricing.computeTotals(items, 'WELCOME');
  const order = Object.assign({ id: 42, date: '01/01/2022', items: items }, billed);
  const html = invoice.render(order);
  const discountIndex = html.indexOf('Coupon Discount');
  const gstIndex = html.indexOf('CGST + SGST (Total GST)');

  assert.ok(discountIndex >= 0);
  assert.ok(gstIndex >= 0);
  assert.ok(discountIndex < gstIndex);
});
