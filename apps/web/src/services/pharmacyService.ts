export type Role = "admin" | "pharmacist" | "cashier";
export type Category = { id: string; name: string; description: string; active: boolean };
export type Medicine = { id: string; name: string; genericName: string; brand: string; strength: string; categoryId: string; manufacturer: string; barcode: string; reorderLevel: number; unit: string; active: boolean };
export type Supplier = { id: string; name: string; contact: string; phone: string; email: string; address: string; active: boolean };
export type Batch = { id: string; medicineId: string; supplierId: string | null; batchNumber: string; expiryDate: string; quantityOnHand: number; purchasePrice: number; mrp: number; receivedAt?: string };
export type Movement = { id: string; medicineId: string; batchId: string; type: string; quantityDelta: number; unitCost: number; reference: string; reason: string; createdAt: string; actor: Role };
export type PurchaseOrderItem = { id: string; medicineId: string; orderedQuantity: number; receivedQuantity: number; unitCost: number };
export type PurchaseOrder = { id: string; number: string; supplierId: string; status: "Draft" | "Ordered" | "Partially Received" | "Received" | "Cancelled"; createdAt: string; items: PurchaseOrderItem[] };
export type SaleItem = { id: string; medicineId: string; batchId: string; quantity: number; unitPrice: number; unitCost: number; returnedQuantity: number };
export type Sale = { id: string; invoice: string; customerName: string; customerPhone: string; items: SaleItem[]; subtotal: number; discount: number; total: number; paymentMethod: string; createdAt: string; status: string };
export type ReturnRecord = { id: string; number: string; saleId?: string; supplierId?: string; batchId: string; saleItemId?: string; quantity: number; amount: number; reason: string; refundMethod?: string; createdAt: string };
export type PharmacyState = { categories: Category[]; medicines: Medicine[]; suppliers: Supplier[]; batches: Batch[]; movements: Movement[]; purchaseOrders: PurchaseOrder[]; sales: Sale[]; customerReturns: ReturnRecord[]; supplierReturns: ReturnRecord[]; settings: { pharmacyName: string; address: string; phone: string; currency: string; lowStockDefault: number; expiryAlertDays: number; receiptFooter: string } };
export type Allocation = { batchId: string; quantity: number; unitCost: number; unitPrice: number };
const id = () => globalThis.crypto?.randomUUID?.() ?? `local-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
const today = () => new Date().toISOString().slice(0, 10);
const requireRole = (role: Role, allowed: Role[]) => { if (!allowed.includes(role)) throw new Error("You do not have permission to perform this action."); };

export function allocateFefo(batches: Batch[], quantity: number, asOf = today()): { allocations: Allocation[]; remaining: number } {
  if (!Number.isFinite(quantity) || quantity <= 0) throw new Error("Quantity must be greater than zero.");
  let remaining = quantity;
  const allocations: Allocation[] = [];
  const available = batches.filter((b) => b.quantityOnHand > 0 && b.expiryDate >= asOf).sort((a, b) => a.expiryDate.localeCompare(b.expiryDate) || a.id.localeCompare(b.id));
  for (const batch of available) {
    if (!remaining) break;
    const take = Math.min(batch.quantityOnHand, remaining);
    allocations.push({ batchId: batch.id, quantity: take, unitCost: batch.purchasePrice, unitPrice: batch.mrp });
    remaining -= take;
  }
  if (remaining > 0) throw new Error(`Insufficient available stock. ${quantity - remaining} of ${quantity} units are available.`);
  return { allocations, remaining };
}

export function receiveAgainstOrder(ordered: number, received: number, quantity: number): number {
  if (![ordered, received, quantity].every(Number.isFinite) || quantity <= 0 || received < 0 || ordered < received) throw new Error("Receipt quantities are invalid.");
  if (quantity > ordered - received) throw new Error("Receipt exceeds the outstanding quantity.");
  return received + quantity;
}

export function processCustomerReturn(sold: number, previouslyReturned: number, quantity: number): number {
  if (![sold, previouslyReturned, quantity].every(Number.isFinite) || quantity <= 0 || previouslyReturned < 0) throw new Error("Return quantity is invalid.");
  if (previouslyReturned + quantity > sold) throw new Error("Return exceeds the original sold quantity.");
  return previouslyReturned + quantity;
}

export function deleteCategory(state: PharmacyState, categoryId: string, actor: Role): PharmacyState {
  requireRole(actor, ["admin", "pharmacist"]);
  if (state.medicines.some((m) => m.categoryId === categoryId)) throw new Error("This category has associated medicines and cannot be deleted.");
  return { ...state, categories: state.categories.filter((c) => c.id !== categoryId) };
}

export function updateCategory(state: PharmacyState, categoryId: string, input: { name: string; description: string }, actor: Role): PharmacyState {
  requireRole(actor, ["admin", "pharmacist"]);
  const name = input.name.trim();
  if (!name) throw new Error("Category name is required.");
  if (state.categories.some((c) => c.id !== categoryId && c.name.toLocaleLowerCase() === name.toLocaleLowerCase())) throw new Error("A category with this name already exists.");
  if (!state.categories.some((c) => c.id === categoryId)) throw new Error("Category not found.");
  return { ...state, categories: state.categories.map((c) => c.id === categoryId ? { ...c, name, description: input.description.trim() } : c) };
}

export function addCategory(state: PharmacyState, name: string, description: string, actor: Role): PharmacyState {
  requireRole(actor, ["admin", "pharmacist"]);
  const clean = name.trim();
  if (!clean) throw new Error("Category name is required.");
  if (state.categories.some((c) => c.name.toLocaleLowerCase() === clean.toLocaleLowerCase())) throw new Error("A category with this name already exists.");
  return { ...state, categories: [...state.categories, { id: id(), name: clean, description: description.trim(), active: true }] };
}

export function addMedicine(state: PharmacyState, input: Omit<Medicine, "id" | "active">, actor: Role): PharmacyState {
  requireRole(actor, ["admin", "pharmacist"]);
  if (!input.name.trim()) throw new Error("Medicine name is required.");
  if (!state.categories.some((c) => c.id === input.categoryId)) throw new Error("Choose an existing category.");
  if (input.reorderLevel < 0) throw new Error("Reorder level cannot be negative.");
  if (input.barcode && state.medicines.some((m) => m.barcode === input.barcode)) throw new Error("Barcode is already assigned to another medicine.");
  return { ...state, medicines: [...state.medicines, { ...input, name: input.name.trim(), id: id(), active: true }] };
}

export function addSupplier(state: PharmacyState, input: Omit<Supplier, "id" | "active">, actor: Role): PharmacyState {
  requireRole(actor, ["admin", "pharmacist"]);
  if (!input.name.trim()) throw new Error("Supplier name is required.");
  if (state.suppliers.some((s) => s.name.toLocaleLowerCase() === input.name.trim().toLocaleLowerCase())) throw new Error("A supplier with this name already exists.");
  return { ...state, suppliers: [...state.suppliers, { ...input, name: input.name.trim(), id: id(), active: true }] };
}

export function updateSupplier(state: PharmacyState, supplierId: string, input: Partial<Omit<Supplier, "id" | "active">>, actor: Role): PharmacyState {
  requireRole(actor, ["admin", "pharmacist"]);
  if (!state.suppliers.some((s) => s.id === supplierId)) throw new Error("Supplier not found.");
  const name = input.name?.trim();
  if (name && state.suppliers.some((s) => s.id !== supplierId && s.name.toLocaleLowerCase() === name.toLocaleLowerCase())) throw new Error("A supplier with this name already exists.");
  return { ...state, suppliers: state.suppliers.map((s) => s.id === supplierId ? { ...s, ...input, name: name ?? s.name } : s) };
}

export function updateMedicine(state: PharmacyState, medicineId: string, input: Partial<Omit<Medicine, "id" | "active">>, actor: Role): PharmacyState {
  requireRole(actor, ["admin", "pharmacist"]);
  if (!state.medicines.some((m) => m.id === medicineId)) throw new Error("Medicine not found.");
  if (input.name !== undefined && !input.name.trim()) throw new Error("Medicine name is required.");
  if (input.barcode && state.medicines.some((m) => m.id !== medicineId && m.barcode === input.barcode)) throw new Error("Barcode is already assigned to another medicine.");
  return { ...state, medicines: state.medicines.map((m) => m.id === medicineId ? { ...m, ...input, name: input.name?.trim() ?? m.name } : m) };
}

export function manualStockEntry(state: PharmacyState, input: { medicineId: string; supplierId: string | null; batchNumber: string; expiryDate: string; quantity: number; purchasePrice: number; mrp: number; actor: Role; reason?: string }): PharmacyState {
  requireRole(input.actor, ["admin", "pharmacist"]);
  if (!input.batchNumber.trim() || !input.expiryDate) throw new Error("Batch number and expiry date are required.");
  if (input.quantity <= 0 || input.purchasePrice < 0 || input.mrp < 0) throw new Error("Quantity and prices are invalid.");
  if (!state.medicines.some((m) => m.id === input.medicineId)) throw new Error("Choose an existing medicine.");
  const match = state.batches.find((b) => b.medicineId === input.medicineId && b.batchNumber === input.batchNumber.trim() && b.expiryDate === input.expiryDate);
  const batchId = match?.id ?? id();
  const batches = match ? state.batches.map((b) => b.id === batchId ? { ...b, quantityOnHand: b.quantityOnHand + input.quantity } : b) : [...state.batches, { id: batchId, medicineId: input.medicineId, supplierId: input.supplierId, batchNumber: input.batchNumber.trim(), expiryDate: input.expiryDate, quantityOnHand: input.quantity, purchasePrice: input.purchasePrice, mrp: input.mrp, receivedAt: today() }];
  return { ...state, batches, movements: [...state.movements, { id: id(), medicineId: input.medicineId, batchId, type: "adjustment_in", quantityDelta: input.quantity, unitCost: input.purchasePrice, reference: "Manual stock entry", reason: input.reason?.trim() || "Opening/manual stock", createdAt: new Date().toISOString(), actor: input.actor }] };
}

export function receivePurchaseOrder(state: PharmacyState, input: { orderId: string; itemId: string; batchNumber: string; expiryDate: string; quantity: number; actualCost?: number; mrp: number; actor: Role }): PharmacyState {
  requireRole(input.actor, ["admin", "pharmacist"]);
  const order = state.purchaseOrders.find((p) => p.id === input.orderId);
  const item = order?.items.find((i) => i.id === input.itemId);
  if (!order || !item || ["Cancelled", "Draft", "Received"].includes(order.status)) throw new Error("This purchase order line cannot receive stock.");
  if (!input.batchNumber.trim() || !input.expiryDate || input.mrp < 0) throw new Error("Batch, expiry, and MRP are required.");
  const receivedQuantity = receiveAgainstOrder(item.orderedQuantity, item.receivedQuantity, input.quantity);
  const actualCost = input.actualCost ?? item.unitCost;
  if (!Number.isFinite(actualCost) || actualCost < 0) throw new Error("Purchase price must be zero or greater.");
  const existing = state.batches.find((b) => b.medicineId === item.medicineId && b.batchNumber === input.batchNumber.trim() && b.expiryDate === input.expiryDate);
  const batchId = existing?.id ?? id();
  const supplierId = order.supplierId;
  const batch = existing ? { ...existing, quantityOnHand: existing.quantityOnHand + input.quantity, purchasePrice: actualCost, mrp: input.mrp } : { id: batchId, medicineId: item.medicineId, supplierId, batchNumber: input.batchNumber.trim(), expiryDate: input.expiryDate, quantityOnHand: input.quantity, purchasePrice: actualCost, mrp: input.mrp, receivedAt: today() };
  const orders = state.purchaseOrders.map((p) => {
    if (p.id !== order.id) return p;
    const items = p.items.map((line) => line.id === item.id ? { ...line, receivedQuantity } : line);
    const allReceived = items.every((line) => line.receivedQuantity === line.orderedQuantity);
    return { ...p, items, status: allReceived ? "Received" as const : "Partially Received" as const };
  });
  return { ...state, batches: existing ? state.batches.map((b) => b.id === existing.id ? batch : b) : [...state.batches, batch], purchaseOrders: orders, movements: [...state.movements, { id: id(), medicineId: item.medicineId, batchId, type: "purchase_receipt", quantityDelta: input.quantity, unitCost: actualCost, reference: order.number, reason: "Purchase order receipt", createdAt: new Date().toISOString(), actor: input.actor }] };
}

export function checkoutSale(state: PharmacyState, input: { cart: { medicineId: string; quantity: number; discount?: number }[]; customerName?: string; customerPhone?: string; paymentMethod: string; actor: Role; asOf?: string }): { state: PharmacyState; sale: Sale } {
  requireRole(input.actor, ["admin", "pharmacist", "cashier"]);
  if (!input.cart.length) throw new Error("Add at least one item to the cart.");
  if (input.cart.some((line) => line.discount && input.actor === "cashier")) throw new Error("Cashiers cannot apply discounts.");
  const combined = new Map<string, { medicineId: string; quantity: number; discount: number }>();
  for (const line of input.cart) {
    if (!Number.isFinite(line.quantity) || line.quantity <= 0 || !Number.isFinite(line.discount ?? 0) || (line.discount ?? 0) < 0) throw new Error("Cart quantities or discounts are invalid.");
    const current = combined.get(line.medicineId) ?? { medicineId: line.medicineId, quantity: 0, discount: 0 };
    current.quantity += line.quantity;
    current.discount += line.discount ?? 0;
    combined.set(line.medicineId, current);
  }
  const lineAllocations = [...combined.values()].map((line) => ({ line, allocation: allocateFefo(state.batches.filter((b) => b.medicineId === line.medicineId), line.quantity, input.asOf) }));
  const saleId = id();
  const soldItems: SaleItem[] = [];
  const movements: Movement[] = [];
  const deductions = new Map<string, number>();
  let subtotal = 0;
  let discountTotal = 0;
  for (const { line, allocation } of lineAllocations) {
    const medicine = state.medicines.find((m) => m.id === line.medicineId);
    if (!medicine) throw new Error("A cart medicine no longer exists.");
    for (const part of allocation.allocations) {
      const discount = (line.discount ?? 0) * part.quantity / line.quantity;
      const lineTotal = part.unitPrice * part.quantity;
      const saleItemId = id();
      soldItems.push({ id: saleItemId, medicineId: line.medicineId, batchId: part.batchId, quantity: part.quantity, unitPrice: part.unitPrice, unitCost: part.unitCost, returnedQuantity: 0 });
      deductions.set(part.batchId, (deductions.get(part.batchId) ?? 0) + part.quantity);
      subtotal += lineTotal;
      discountTotal += discount;
      movements.push({ id: id(), medicineId: line.medicineId, batchId: part.batchId, type: "sale", quantityDelta: -part.quantity, unitCost: part.unitCost, reference: "", reason: "POS sale", createdAt: new Date().toISOString(), actor: input.actor });
    }
  }
  const total = Math.max(0, subtotal - discountTotal);
  if (discountTotal > subtotal) throw new Error("Discount cannot exceed the sale subtotal.");
  const sale: Sale = { id: saleId, invoice: `INV-${Date.now().toString().slice(-8)}`, customerName: input.customerName?.trim() ?? "Walk-in customer", customerPhone: input.customerPhone?.trim() ?? "", items: soldItems, subtotal, discount: discountTotal, total, paymentMethod: input.paymentMethod, createdAt: new Date().toISOString(), status: "Completed" };
  const batches = state.batches.map((b) => deductions.has(b.id) ? { ...b, quantityOnHand: b.quantityOnHand - deductions.get(b.id)! } : b);
  return { state: { ...state, batches, sales: [...state.sales, sale], movements: [...state.movements, ...movements.map((m) => ({ ...m, reference: sale.invoice }))] }, sale };
}

export function recordCustomerReturn(state: PharmacyState, input: { saleId: string; saleItemId: string; quantity: number; reason: string; refundMethod?: string; actor: Role }): PharmacyState {
  requireRole(input.actor, ["admin", "pharmacist", "cashier"]);
  const sale = state.sales.find((s) => s.id === input.saleId);
  const item = sale?.items.find((i) => i.id === input.saleItemId);
  if (!sale || !item) throw new Error("Select an original sale line.");
  const previous = state.customerReturns.filter((r) => r.saleItemId === item.id).reduce((sum, r) => sum + r.quantity, 0);
  const returned = processCustomerReturn(item.quantity, previous, input.quantity);
  const batch = state.batches.find((b) => b.id === item.batchId);
  if (!batch) throw new Error("The original batch could not be found.");
  const refundMethod = input.refundMethod ?? "cash";
  if (!["cash", "store_credit", "card", "bank_transfer", "other"].includes(refundMethod)) throw new Error("Choose a valid refund method.");
  const record: ReturnRecord = { id: id(), number: `RET-${Date.now().toString().slice(-7)}`, saleId: sale.id, saleItemId: item.id, batchId: batch.id, quantity: input.quantity, amount: item.unitPrice * input.quantity, reason: input.reason, refundMethod, createdAt: new Date().toISOString() };
  const updatedSale = { ...sale, items: sale.items.map((i) => i.id === item.id ? { ...i, returnedQuantity: returned } : i) };
  return { ...state, batches: state.batches.map((b) => b.id === batch.id ? { ...b, quantityOnHand: b.quantityOnHand + input.quantity } : b), sales: state.sales.map((s) => s.id === sale.id ? updatedSale : s), customerReturns: [...state.customerReturns, record], movements: [...state.movements, { id: id(), medicineId: item.medicineId, batchId: batch.id, type: "customer_return", quantityDelta: input.quantity, unitCost: item.unitCost, reference: record.number, reason: input.reason, createdAt: record.createdAt, actor: input.actor }] };
}

export function recordSupplierReturn(state: PharmacyState, input: { batchId: string; quantity: number; reason: string; actor: Role }): PharmacyState {
  requireRole(input.actor, ["admin", "pharmacist"]);
  const batch = state.batches.find((b) => b.id === input.batchId);
  if (!batch) throw new Error("Choose an existing batch.");
  if (input.quantity <= 0 || input.quantity > batch.quantityOnHand) throw new Error("Return quantity exceeds available batch stock.");
  if (!batch.supplierId) throw new Error("This batch has no supplier on record.");
  const record: ReturnRecord = { id: id(), number: `DBN-${Date.now().toString().slice(-7)}`, supplierId: batch.supplierId, batchId: batch.id, quantity: input.quantity, amount: batch.purchasePrice * input.quantity, reason: input.reason, createdAt: new Date().toISOString() };
  return { ...state, batches: state.batches.map((b) => b.id === batch.id ? { ...b, quantityOnHand: b.quantityOnHand - input.quantity } : b), supplierReturns: [...state.supplierReturns, record], movements: [...state.movements, { id: id(), medicineId: batch.medicineId, batchId: batch.id, type: "supplier_return", quantityDelta: -input.quantity, unitCost: batch.purchasePrice, reference: record.number, reason: input.reason, createdAt: record.createdAt, actor: input.actor }] };
}

export function createPurchaseOrder(state: PharmacyState, input: { supplierId: string; lines: { medicineId: string; quantity: number; unitCost: number }[]; actor: Role; status?: "Draft" | "Ordered" }): PharmacyState {
  requireRole(input.actor, ["admin", "pharmacist"]);
  if (!state.suppliers.some((s) => s.id === input.supplierId)) throw new Error("Choose a supplier.");
  if (!input.lines.length || input.lines.some((l) => !state.medicines.some((m) => m.id === l.medicineId) || l.quantity <= 0 || l.unitCost < 0)) throw new Error("Purchase order lines are invalid.");
  const po: PurchaseOrder = { id: id(), number: `PO-${Date.now().toString().slice(-7)}`, supplierId: input.supplierId, status: input.status ?? "Ordered", createdAt: new Date().toISOString(), items: input.lines.map((l) => ({ ...l, id: id(), orderedQuantity: l.quantity, receivedQuantity: 0 })) };
  return { ...state, purchaseOrders: [po, ...state.purchaseOrders] };
}

export function cancelPurchaseOrder(state: PharmacyState, orderId: string, actor: Role): PharmacyState {
  requireRole(actor, ["admin", "pharmacist"]);
  const order = state.purchaseOrders.find((p) => p.id === orderId);
  if (!order) throw new Error("Purchase order not found.");
  if (["Cancelled", "Received"].includes(order.status)) throw new Error("This purchase order cannot be cancelled.");
  return { ...state, purchaseOrders: state.purchaseOrders.map((p) => p.id === orderId ? { ...p, status: "Cancelled" } : p) };
}

export function placePurchaseOrder(state: PharmacyState, orderId: string, actor: Role): PharmacyState {
  requireRole(actor, ["admin", "pharmacist"]);
  const order = state.purchaseOrders.find((p) => p.id === orderId);
  if (!order || order.status !== "Draft") throw new Error("Only draft purchase orders can be placed.");
  return { ...state, purchaseOrders: state.purchaseOrders.map((p) => p.id === orderId ? { ...p, status: "Ordered" } : p) };
}

export function setSetting(state: PharmacyState, key: keyof PharmacyState["settings"], value: string | number, actor: Role): PharmacyState {
  requireRole(actor, ["admin", "pharmacist"]);
  if ((key === "lowStockDefault" || key === "expiryAlertDays") && (!Number.isFinite(value) || Number(value) < 0)) throw new Error("Threshold must be zero or greater.");
  return { ...state, settings: { ...state.settings, [key]: value } };
}
