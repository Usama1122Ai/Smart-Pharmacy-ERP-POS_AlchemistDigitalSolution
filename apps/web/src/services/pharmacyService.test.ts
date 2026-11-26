import test from "node:test";
import assert from "node:assert/strict";
import { addCategory, allocateFefo, receiveAgainstOrder, processCustomerReturn, deleteCategory, checkoutSale, manualStockEntry, receivePurchaseOrder, recordCustomerReturn, updateCategory, cancelPurchaseOrder, createPurchaseOrder, placePurchaseOrder, type Batch, type PharmacyState } from "./pharmacyService.ts";

const batches: Batch[] = [
  { id: "late", medicineId: "m1", supplierId: "s1", batchNumber: "L", expiryDate: "2027-12-31", quantityOnHand: 4, purchasePrice: 5, mrp: 9 },
  { id: "expired", medicineId: "m1", supplierId: "s1", batchNumber: "X", expiryDate: "2025-01-01", quantityOnHand: 99, purchasePrice: 4, mrp: 8 },
  { id: "early", medicineId: "m1", supplierId: "s1", batchNumber: "E", expiryDate: "2027-01-01", quantityOnHand: 3, purchasePrice: 4, mrp: 8 },
];

test("allocateFefo uses earliest unexpired batch and splits as needed", () => {
  const result = allocateFefo(batches, 5, "2026-11-25");
  assert.deepEqual(result.allocations.map((x) => [x.batchId, x.quantity]), [["early", 3], ["late", 2]]);
  assert.equal(result.remaining, 0);
});

test("allocateFefo rejects expired or insufficient stock without allocations", () => {
  assert.throws(() => allocateFefo(batches, 8, "2026-11-25"), /available stock/i);
  assert.throws(() => allocateFefo(batches, 1, "2028-01-01"), /available stock/i);
});

test("purchase receipt cannot exceed outstanding quantity", () => {
  assert.throws(() => receiveAgainstOrder(10, 6, 5), /outstanding quantity/i);
  assert.equal(receiveAgainstOrder(10, 6, 4), 10);
});

test("customer return cannot exceed sold quantity after earlier returns", () => {
  assert.equal(processCustomerReturn(8, 2, 3), 5);
  assert.throws(() => processCustomerReturn(8, 2, 7), /sold quantity/i);
});

test("category with medicines cannot be deleted", () => {
  const state = { categories: [{ id: "c1", name: "Tablets" }], medicines: [{ id: "m1", categoryId: "c1" }] } as PharmacyState;
  assert.throws(() => deleteCategory(state, "c1", "admin"), /associated medicines/i);
});

test("cashier cannot add or delete catalog categories", () => {
  const state = { categories: [{ id: "c1", name: "Tablets" }], medicines: [] } as unknown as PharmacyState;
  assert.throws(() => addCategory(state, "Drops", "", "cashier"), /permission/i);
  assert.throws(() => deleteCategory(state, "c1", "cashier"), /permission/i);
});

test("purchase receipt creates a batch and matching stock movement", () => {
  const state = { purchaseOrders: [{ id: "po1", number: "PO-1", supplierId: "s1", status: "Ordered", items: [{ id: "line1", medicineId: "m1", orderedQuantity: 10, receivedQuantity: 0, unitCost: 3 }] }], batches: [], movements: [] } as unknown as PharmacyState;
  const next = receivePurchaseOrder(state, { orderId: "po1", itemId: "line1", batchNumber: "B1", expiryDate: "2027-12-31", quantity: 4, actualCost: 3.5, mrp: 5, actor: "admin" });
  assert.equal(next.purchaseOrders[0].items[0].receivedQuantity, 4);
  assert.equal(next.purchaseOrders[0].status, "Partially Received");
  assert.equal(next.batches[0].quantityOnHand, 4);
  assert.equal(next.batches[0].purchasePrice, 3.5);
  assert.equal(next.movements[0].quantityDelta, 4);
  assert.equal(next.movements[0].unitCost, 3.5);
});

test("catalog edits enforce role checks and preserve category references", () => {
  const state = { categories: [{ id: "c1", name: "Tablets", description: "Old", active: true }], medicines: [{ id: "m1", categoryId: "c1" }] } as unknown as PharmacyState;
  const updated = updateCategory(state, "c1", { name: "Oral tablets", description: "Updated" }, "admin");
  assert.equal(updated.medicines[0].categoryId, "c1");
  assert.equal(updated.categories[0].name, "Oral tablets");
  assert.throws(() => updateCategory(state, "c1", { name: "Updated", description: "" }, "cashier"), /permission/i);
});

test("purchase orders can cancel outstanding quantities but not already received stock", () => {
  const state = { purchaseOrders: [{ id: "po1", number: "PO-1", supplierId: "s1", status: "Partially Received", items: [{ id: "l1", medicineId: "m1", orderedQuantity: 10, receivedQuantity: 4, unitCost: 2 }] }] } as unknown as PharmacyState;
  const updated = cancelPurchaseOrder(state, "po1", "admin");
  assert.equal(updated.purchaseOrders[0].status, "Cancelled");
  assert.equal(updated.purchaseOrders[0].items[0].receivedQuantity, 4);
  assert.throws(() => cancelPurchaseOrder(state, "po1", "cashier"), /permission/i);
});

test("purchase orders can be saved as drafts and placed by an authorized role", () => {
  const state = { suppliers: [{ id: "s1" }], medicines: [{ id: "m1" }], purchaseOrders: [] } as unknown as PharmacyState;
  const draft = createPurchaseOrder(state, { supplierId: "s1", lines: [{ medicineId: "m1", quantity: 5, unitCost: 2 }], actor: "admin", status: "Draft" });
  assert.equal(draft.purchaseOrders[0].status, "Draft");
  assert.equal(placePurchaseOrder(draft, draft.purchaseOrders[0].id, "admin").purchaseOrders[0].status, "Ordered");
  assert.throws(() => placePurchaseOrder(draft, draft.purchaseOrders[0].id, "cashier"), /permission/i);
});

test("customer return records selected refund method and batch movement", () => {
  const state = { sales: [{ id: "sale1", invoice: "INV-1", items: [{ id: "item1", medicineId: "m1", batchId: "b1", quantity: 2, unitPrice: 5, unitCost: 3, returnedQuantity: 0 }] }], batches: [{ id: "b1", medicineId: "m1", supplierId: "s1", batchNumber: "B1", expiryDate: "2027-12-31", quantityOnHand: 4, purchasePrice: 3, mrp: 5 }], customerReturns: [], movements: [] } as unknown as PharmacyState;
  const next = recordCustomerReturn(state, { saleId: "sale1", saleItemId: "item1", quantity: 1, reason: "Wrong item", refundMethod: "store_credit", actor: "cashier" });
  assert.equal(next.customerReturns[0].refundMethod, "store_credit");
  assert.equal(next.batches[0].quantityOnHand, 5);
  assert.equal(next.movements[0].quantityDelta, 1);
});

test("checkout aggregates duplicate cart lines and records FEFO movements", () => {
  const state = { batches, medicines: [{ id: "m1", active: true }], sales: [], movements: [] } as unknown as PharmacyState;
  const result = checkoutSale(state, { cart: [{ medicineId: "m1", quantity: 2 }, { medicineId: "m1", quantity: 3 }], paymentMethod: "Cash", actor: "cashier", asOf: "2026-11-25" });
  assert.equal(result.sale.items.reduce((n, line) => n + line.quantity, 0), 5);
  assert.equal(result.state.batches.find((batch) => batch.id === "early")?.quantityOnHand, 0);
  assert.equal(result.state.batches.find((batch) => batch.id === "expired")?.quantityOnHand, 99);
  assert.equal(result.state.movements.length, 2);
});

test("cashier cannot create restricted manual stock entries", () => {
  const state = { medicines: [{ id: "m1" }], batches: [], movements: [] } as unknown as PharmacyState;
  assert.throws(() => manualStockEntry(state, { medicineId: "m1", supplierId: null, batchNumber: "B1", expiryDate: "2027-01-01", quantity: 10, purchasePrice: 1, mrp: 2, actor: "cashier" }), /permission/i);
});

test("cashier cannot apply a POS discount", () => {
  const state = { batches, medicines: [{ id: "m1", active: true }], sales: [], movements: [] } as unknown as PharmacyState;
  assert.throws(() => checkoutSale(state, { cart: [{ medicineId: "m1", quantity: 1, discount: 1 }], paymentMethod: "Cash", actor: "cashier", asOf: "2026-11-25" }), /discount/i);
});

test("checkout rejects a mixed cart atomically when one medicine lacks stock", () => {
  const state = { batches, medicines: [{ id: "m1", active: true }, { id: "missing", active: true }], sales: [], movements: [] } as unknown as PharmacyState;
  assert.throws(() => checkoutSale(state, { cart: [{ medicineId: "m1", quantity: 1 }, { medicineId: "missing", quantity: 1 }], paymentMethod: "Cash", actor: "cashier", asOf: "2026-11-25" }), /available stock/i);
  assert.equal(state.sales.length, 0);
  assert.equal(state.movements.length, 0);
  assert.equal(batches.find((batch) => batch.id === "early")?.quantityOnHand, 3);
});

