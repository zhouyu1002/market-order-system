import test from "node:test";
import assert from "node:assert/strict";
import { getLineQuantity, getOrderTotal, getVendorSubtotal, proposeQuantityAdjustment, rejectVendorSuborder, respondToQuantityAdjustment } from "../src/demoOrders.ts";

const orderFixture = () => ({
  orderNo: "MO-TEST-0001",
  token: "PICK-TEST",
  createdAt: "2026-12-31T00:00:00Z",
  total: 375,
  items: [
    { productId: 1, quantity: 3, name: "小白菜", unit: "把", price: 35, vendorId: 1, vendor: "攤販一" },
    { productId: 2, quantity: 3, name: "茂谷柑", unit: "斤", price: 80, vendorId: 2, vendor: "攤販二" },
    { productId: 3, quantity: 1, name: "紅蘿蔔", unit: "袋", price: 30, vendorId: 3, vendor: "攤販三" },
  ],
  vendorOrders: [
    { vendorId: 1, status: "pending" },
    { vendorId: 2, status: "accepted" },
    { vendorId: 3, status: "pending" },
  ],
});

test("three vendor suborders remain independent when one adjusts quantity and another rejects", () => {
  let order = orderFixture();
  order = { ...order, vendorOrders: order.vendorOrders.map(sub => sub.vendorId === 3 ? rejectVendorSuborder(order, 3, "今日到貨不足").vendorOrders.find(row => row.vendorId === 3) : sub) };
  order = { ...order, vendorOrders: order.vendorOrders.map(sub => sub.vendorId === 1 ? proposeQuantityAdjustment(order, 1, 1, 2, "現貨只剩兩把", "10:00").vendorOrders.find(row => row.vendorId === 1) : sub) };
  order = { ...order, vendorOrders: order.vendorOrders.map(sub => sub.vendorId === 1 ? respondToQuantityAdjustment(order, 1, 0, true, "10:05").vendorOrders.find(row => row.vendorId === 1) : sub) };

  assert.equal(order.vendorOrders.length, 3);
  assert.equal(order.vendorOrders.find(sub => sub.vendorId === 1)?.status, "accepted");
  assert.equal(order.vendorOrders.find(sub => sub.vendorId === 2)?.status, "accepted");
  assert.equal(order.vendorOrders.find(sub => sub.vendorId === 3)?.status, "rejected");
  assert.equal(getLineQuantity(order.vendorOrders[0], order.items[0]), 2);
  assert.equal(getVendorSubtotal(order, order.vendorOrders[0]), 70);
  assert.equal(getVendorSubtotal(order, order.vendorOrders[2]), 0);
  assert.equal(getOrderTotal(order), 310);
  assert.equal(order.vendorOrders[2].rejectionReason, "今日到貨不足");
});

test("member declining an adjustment cancels only that vendor suborder", () => {
  let order = orderFixture();
  order = { ...order, vendorOrders: order.vendorOrders.map(sub => sub.vendorId === 1 ? proposeQuantityAdjustment(order, 1, 1, 2, "現貨只剩兩把", "10:00").vendorOrders.find(row => row.vendorId === 1) : sub) };
  order = { ...order, vendorOrders: order.vendorOrders.map(sub => sub.vendorId === 1 ? respondToQuantityAdjustment(order, 1, 0, false, "10:05").vendorOrders.find(row => row.vendorId === 1) : sub) };

  assert.equal(order.vendorOrders.find(sub => sub.vendorId === 1)?.status, "rejected");
  assert.equal(order.vendorOrders.find(sub => sub.vendorId === 2)?.status, "accepted");
  assert.equal(order.vendorOrders.find(sub => sub.vendorId === 3)?.status, "pending");
  assert.equal(getOrderTotal(order), 270);
});

test("cannot submit a second quantity change while the first one awaits member approval", () => {
  const order = proposeQuantityAdjustment(orderFixture(), 1, 1, 2, "現貨只剩兩把", "10:00");
  assert.throws(() => proposeQuantityAdjustment(order, 1, 1, 1, "再減一把", "10:01"), /待會員確認/);
});

