# Local Pharmacy Workflows Design

## Intent
Complete the pharmacy workflows in the D: copy using realistic local data, while leaving Supabase disconnected as requested. The result should be useful for evaluating end-to-end workflows and clearly marked as local/demo.

## Goals
- Provide catalog, category, batch inventory, supplier, purchase order/receiving, POS, customer and supplier returns, alerts, reports, and settings screens.
- Persist the demo workspace locally so refreshes do not discard edits.
- Centralize validation and stock operations in a mock service layer; preserve batch identity and record each stock change in the movement ledger.
- Enforce role checks in UI and service operations.

## Non-goals
- Supabase, production authentication, hosted API or multi-device synchronization.
- Real AI invoice extraction; the scanner remains clearly labeled simulated.
- Claiming browser-local persistence is safe for production pharmacy records.

## Constraints
Use the existing React, Vite, TypeScript, lucide-react, and Node/Express workspace. Avoid new dependencies where possible. Keep purchase receipt, FEFO sale allocation, and returns atomic within local state updates. Cashier access is limited to POS, receipt, customer returns, and stock lookup.

## Approaches
1. Keep adding screens and business rules inside `App.tsx`: least setup, but hard to validate and maintain.
2. Extract typed domain operations and seeded workspace state into a local service, then render focused module views through a shared application shell: recommended for testability and future Supabase replacement.
3. Add a local SQL database now: unnecessary for a local-first mock phase and adds operational setup.

Chosen approach: option 2, as a builder call aligned with the request to finish the mock workflows and defer Supabase.

## User experience
Use a role-aware sidebar, shared tables/forms, searchable catalog, status badges, confirmations, and concise success/error messages. Each operation that changes inventory records stock movements. Mock invoice extraction is identified as simulated. Local data can be reset from Settings.

## Remaining calls
Keep mock authentication as a role selector, persist seed data in localStorage, export reports as CSV, and keep invoice extraction deterministic/simulated. These are implementation calls, not production security guarantees.
