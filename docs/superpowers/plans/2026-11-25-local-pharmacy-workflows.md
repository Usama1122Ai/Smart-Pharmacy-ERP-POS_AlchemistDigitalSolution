# Local Pharmacy Workflows Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox syntax for tracking.

**Goal:** Complete the local pharmacy workflow modules while leaving Supabase disconnected.

**Architecture:** Keep the existing React shell, extract typed persistent local state and domain rules into `apps/web/src/services/`, then render each module in focused UI components. Keep the service signatures independent of browser storage so a remote repository can replace them later.

**Tech Stack:** React, TypeScript, Vite, lucide-react, Node test runner through existing `tsx`.

**Spec:** `docs/superpowers/specs/2026-11-25-local-pharmacy-workflows-design.md`

## Global Constraints
- No Supabase credentials or connection.
- Stock is batch-based; never sell expired batches; allocate FEFO.
- Every stock-changing action records a movement.
- Returns and PO receiving reconcile against originals/outstanding quantities.
- Cashier restrictions apply in UI and service layer.
- All demo state is local and must be labeled as such.

## Review Focus
- Sale exceeds combined valid stock: reject without partial state change (service tests).
- Sale has earlier expired batch and later valid batch: never allocate expired stock (service tests).
- Duplicate/excess customer return: reject (service tests).
- PO receipt exceeds outstanding quantity: reject (service tests).
- Deleting an assigned category: reject (service tests).

### Task 1: Domain rules and persistent local workspace
**Files:** create `apps/web/src/services/pharmacyService.ts`, `apps/web/src/services/pharmacyService.test.ts`, `apps/web/src/services/mockData.ts`; modify root `package.json`.
- [ ] Add failing tests for FEFO, expired/insufficient stock, return bounds, PO outstanding quantities, category deletion protection, and permissions.
- [ ] Run tests and confirm failures.
- [ ] Implement typed state operations, seeded fixtures, localStorage adapter, and role guard.
- [ ] Run tests and confirm pass.

### Task 2: Catalog, categories, suppliers, and inventory
**Files:** create focused views under `apps/web/src/features/`; modify `App.tsx` and `styles.css`.
- [ ] Build category and supplier CRUD with validation and search.
- [ ] Build medicine CRUD, batch list, manual stock entry, and movement history.
- [ ] Verify role restrictions, empty/error states, and responsive layout.

### Task 3: Procurement and invoice intake
**Files:** create procurement and invoice feature views; use domain service.
- [ ] Build PO create/edit/status workflow and partial receiving with batch entry.
- [ ] Add simulated invoice upload/review, explicitly labeled mock extraction.
- [ ] Verify PO reconciliation and stock movement creation.

### Task 4: POS and returns
**Files:** create POS and returns feature views; extend tested service methods.
- [ ] Implement search, cart, checkout, payment, printable receipt, and FEFO deductions.
- [ ] Implement customer returns against sale lines and supplier returns against available batches.
- [ ] Verify all stock mutations and role restrictions.

### Task 5: Alerts, reports, and settings
**Files:** create monitoring/report/settings feature views; update README.
- [ ] Calculate dashboard metrics from workspace state.
- [ ] Add low stock, expiry, and PO alerts with purchase-order shortcuts.
- [ ] Add report filters and CSV export; persist pharmacy and threshold settings.

### Task 6: Verification and handoff
- [ ] Run domain tests, typecheck, and production build.
- [ ] Confirm Supabase remains disconnected and update local run instructions and mock limitations.
