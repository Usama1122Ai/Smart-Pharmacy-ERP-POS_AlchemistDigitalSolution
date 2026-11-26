import { useState, type FormEvent } from "react";
import { FileScan } from "lucide-react";
import type { PharmacyState, Role } from "../services/pharmacyService";
import { receivePurchaseOrder } from "../services/pharmacyService";

type ExtractedLine = { medicineName: string; batchNumber: string; expiryDate: string; quantity: number; unitCost: number; mrp: number };
type DraftLine = ExtractedLine & { itemId: string };
type Draft = { poId: string; invoiceNumber: string; supplierName: string; invoiceDate: string; purchaseOrderNumber: string; lines: DraftLine[] };

export default function InvoiceScanner({ s, role, authToken, run }: { s: PharmacyState; role: Role; authToken?: string; run: (fn: () => PharmacyState, msg?: string) => void }) {
  const [poId, setPoId] = useState("");
  const [draft, setDraft] = useState<Draft | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const openOrders = s.purchaseOrders.filter((po) => ["Ordered", "Partially Received"].includes(po.status));
  const selectedPo = s.purchaseOrders.find((po) => po.id === (draft?.poId ?? poId));

  function mapLines(lines: ExtractedLine[], orderId: string): DraftLine[] {
    const order = s.purchaseOrders.find((po) => po.id === orderId);
    return lines.map((line) => {
      const match = order?.items.find((item) => {
        if (item.receivedQuantity >= item.orderedQuantity) return false;
        const itemMedicine = s.medicines.find((medicine) => medicine.id === item.medicineId);
        const invoiceName = line.medicineName.toLocaleLowerCase().replace(/[^a-z0-9]/g, "");
        const candidates = [itemMedicine?.name, itemMedicine?.genericName, itemMedicine?.brand, itemMedicine?.strength]
          .filter(Boolean).map((name) => name!.toLocaleLowerCase().replace(/[^a-z0-9]/g, ""));
        return candidates.some((name) => name && (invoiceName.includes(name) || name.includes(invoiceName)));
      });
      return { ...line, itemId: match?.id ?? "" };
    });
  }

  async function extract(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setError(""); setDraft(null);
    if (!authToken) { setError("Sign in with Supabase to use invoice AI."); return; }
    const file = new FormData(event.currentTarget).get("invoice");
    if (!(file instanceof File) || !file.size) { setError("Choose a PNG or JPEG invoice image."); return; }
    if (file.size > 3 * 1024 * 1024) { setError("Invoice files must be 3 MB or smaller."); return; }
    if (!openOrders.some((po) => po.id === poId)) { setError("Choose an outstanding purchase order first."); return; }
    setBusy(true);
    try {
      const buffer = new Uint8Array(await file.arrayBuffer());
      let binary = "";
      for (let offset = 0; offset < buffer.length; offset += 0x8000) binary += String.fromCharCode(...buffer.subarray(offset, offset + 0x8000));
      const response = await fetch("/api/invoices/extract", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${authToken}` },
        body: JSON.stringify({ mimeType: file.type, base64: btoa(binary) }),
      });
      const result = await response.json() as { error?: string; supplierName?: string; invoiceNumber?: string; invoiceDate?: string; purchaseOrderNumber?: string; lines?: ExtractedLine[] };
      if (!response.ok) throw new Error(result.error || "Invoice extraction failed.");
      const lines = mapLines(result.lines ?? [], poId);
      if (!lines.length) throw new Error("No invoice line items were found. Check the file or enter the details manually.");
      setDraft({ poId, invoiceNumber: result.invoiceNumber ?? "", supplierName: result.supplierName ?? "", invoiceDate: result.invoiceDate ?? "", purchaseOrderNumber: result.purchaseOrderNumber ?? "", lines });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Invoice extraction failed.");
    } finally { setBusy(false); }
  }

  function confirmReceipt() {
    if (!draft) return;
    const order = s.purchaseOrders.find((po) => po.id === draft.poId);
    if (!order) { setError("The selected purchase order no longer exists."); return; }
    if (draft.lines.some((line) => !line.itemId || !line.batchNumber || !line.expiryDate || !(line.quantity > 0) || line.unitCost < 0 || line.mrp < 0)) {
      setError("Match every invoice line to an outstanding PO item and verify its batch, expiry, quantity, cost, and MRP."); return;
    }
    try {
      let next = s;
      for (const line of draft.lines) next = receivePurchaseOrder(next, { orderId: order.id, itemId: line.itemId, batchNumber: line.batchNumber, expiryDate: line.expiryDate, quantity: line.quantity, actualCost: line.unitCost, mrp: line.mrp, actor: role });
      run(() => next, "Verified invoice receipt and stock movements posted"); setDraft(null); setError("");
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Receipt could not be posted."); }
  }

  return <>
    <section className="pw-panel pw-warning"><b>AI extracted values require review</b><p>Gemini reads the document. Match every line to the selected purchase order and verify batch, expiry, quantity, unit cost, and MRP before posting stock.</p></section>
    <section className="pw-panel"><div className="pw-panel-head"><div><h2>Scan supplier invoice</h2><p>PNG, JPEG, or PDF · 8 MB maximum</p></div></div>
      {!authToken && <p>Invoice AI requires an authenticated Supabase session.</p>}
      <form className="pw-form inline" onSubmit={extract}>
        <label className="pw-field"><span>Supplier purchase order</span><select value={poId} onChange={(event) => setPoId(event.target.value)} required><option value="">Choose open order</option>{openOrders.map((po) => <option key={po.id} value={po.id}>{po.number} · {s.suppliers.find((supplier) => supplier.id === po.supplierId)?.name}</option>)}</select></label>
        <label className="pw-field"><span>Supplier invoice image · 3 MB max</span><input name="invoice" type="file" accept=".jpg,.jpeg,.png,image/jpeg,image/png" required /></label>
        <button className="pw-button primary" disabled={busy || !authToken || !openOrders.length}><FileScan size={14}/>{busy ? "Analyzing invoice…" : "Extract invoice with Gemini"}</button>
      </form>
    </section>
    {error && <section className="pw-panel pw-warning" role="alert"><b>Invoice needs attention</b><p>{error}</p></section>}
    {draft && selectedPo && <section className="pw-panel"><div className="pw-panel-head"><div><h2>Verify before receiving</h2><p>Invoice {draft.invoiceNumber || "number not detected"} · {draft.invoiceDate || "date not detected"} · supplier on invoice: {draft.supplierName || "not detected"}</p><p>Selected PO: {selectedPo.number} · {s.suppliers.find((supplier) => supplier.id === selectedPo.supplierId)?.name} · invoice PO reference: {draft.purchaseOrderNumber || "not detected"}</p></div></div>
      {draft.lines.map((line, index) => <div className="pw-invoice" key={index}>
        <label className="pw-field"><span>PO medicine · invoice says: {line.medicineName || "not detected"}</span><select value={line.itemId} onChange={(event) => setDraft({ ...draft, lines: draft.lines.map((item, i) => i === index ? { ...item, itemId: event.target.value } : item) })}><option value="">Match an outstanding line</option>{selectedPo.items.filter((item) => item.receivedQuantity < item.orderedQuantity).map((item) => <option key={item.id} value={item.id}>{s.medicines.find((medicine) => medicine.id === item.medicineId)?.name} · outstanding {item.orderedQuantity - item.receivedQuantity}</option>)}</select></label>
        {(["batchNumber", "expiryDate", "quantity", "unitCost", "mrp"] as const).map((key) => <label className="pw-field" key={key}><span>{key === "batchNumber" ? "Batch" : key === "expiryDate" ? "Expiry" : key === "quantity" ? "Qty" : key === "unitCost" ? "Unit cost" : "MRP"}</span><input type={key === "expiryDate" ? "date" : key === "quantity" || key === "unitCost" || key === "mrp" ? "number" : "text"} min={key === "quantity" ? "0.001" : "0"} step={key === "quantity" ? "0.001" : key === "batchNumber" || key === "expiryDate" ? undefined : "0.01"} value={line[key]} onChange={(event) => setDraft({ ...draft, lines: draft.lines.map((item, i) => i === index ? { ...item, [key]: key === "quantity" || key === "unitCost" || key === "mrp" ? Number(event.target.value) : event.target.value } : item) })}/></label>)}
      </div>)}
      <button className="pw-button primary" onClick={confirmReceipt}>Confirm verified receipt</button>
    </section>}
  </>;
}
