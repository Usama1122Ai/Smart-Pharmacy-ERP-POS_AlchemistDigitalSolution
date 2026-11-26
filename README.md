# Smart Pharmacy ERP and POS

Pharmacy operations demo covering the catalog, batch inventory, procurement, point of sale, returns, reporting, and supplier invoice reconciliation.

Suggested public GitHub repository name: `Smart-Pharmacy-ERP-POS_AlchemistDigitalSolution`.

## Architecture

```mermaid
flowchart LR
  Browser[React + Vite web app] -->|Supabase Auth| Auth[Supabase Auth]
  Browser -->|Profile and role lookup| DB[(Supabase Postgres)]
  Browser -->|Invoice image extraction| API[Express API]
  API -->|Gemini Vision API key stays server-side| Gemini[Google Gemini]
  Browser -->|Current pharmacy workflows| Local[Browser localStorage demo data]
  DB --> Tables[Relational pharmacy schema]
```

Authentication and profile roles use Supabase when configured. The current operational modules still use browser-local demo data; do not use real patient, customer, or pharmacy records.

### Relational schema overview

```mermaid
erDiagram
  PROFILES ||--o{ PURCHASE_ORDERS : creates
  PROFILES ||--o{ SALES : processes
  CATEGORIES ||--o{ MEDICINES : groups
  SUPPLIERS ||--o{ PURCHASE_ORDERS : supplies
  PURCHASE_ORDERS ||--|{ PURCHASE_ORDER_ITEMS : contains
  MEDICINES ||--o{ PURCHASE_ORDER_ITEMS : ordered
  MEDICINES ||--o{ MEDICINE_BATCHES : stocked_as
  SUPPLIERS ||--o{ MEDICINE_BATCHES : source
  PURCHASE_ORDER_ITEMS ||--o{ MEDICINE_BATCHES : received_into
  MEDICINES ||--o{ STOCK_MOVEMENTS : ledger
  MEDICINE_BATCHES ||--o{ STOCK_MOVEMENTS : adjusts
  SALES ||--|{ SALE_ITEMS : contains
  MEDICINES ||--o{ SALE_ITEMS : sold
  MEDICINE_BATCHES ||--o{ SALE_ITEMS : allocated_from
  SALES ||--o{ CUSTOMER_RETURNS : returned_against
  CUSTOMER_RETURNS ||--|{ CUSTOMER_RETURN_ITEMS : contains
  SALE_ITEMS ||--o{ CUSTOMER_RETURN_ITEMS : references
  SUPPLIERS ||--o{ SUPPLIER_RETURNS : credited_by
  SUPPLIER_RETURNS ||--|{ SUPPLIER_RETURN_ITEMS : contains
  MEDICINE_BATCHES ||--o{ SUPPLIER_RETURN_ITEMS : returned
  SUPPLIERS o|--o{ SUPPLIER_INVOICES : invoices
  PURCHASE_ORDERS o|--o{ SUPPLIER_INVOICES : reconciles
  SUPPLIER_INVOICES ||--|{ SUPPLIER_INVOICE_ITEMS : extracts
  MEDICINES o|--o{ SUPPLIER_INVOICE_ITEMS : matched
  PURCHASE_ORDER_ITEMS o|--o{ SUPPLIER_INVOICE_ITEMS : matched_to
  CATEGORIES o|--o{ SUPPLIER_INVOICE_ITEMS : suggested_category
  PROFILES o|--o{ AUDIT_LOGS : performs
  SYSTEM_SETTINGS }o--o| PROFILES : updated_by
```

The complete PostgreSQL definition and starter categories are in `supabase/migrations/0001_initial_schema.sql` and `supabase/seed.sql`.

## Requirements and local setup

Requires Node.js 20+ and npm 10+.

1. Copy `.env.example` to `.env` at the repository root for the API, then copy `apps/web/.env.example` to `apps/web/.env` for the web app. Set the matching Supabase project values in both files.
2. Install dependencies with `npm install`.
3. Start the development servers with `npm run dev`.
4. Open the Vite URL shown in the terminal (normally `http://localhost:5173`). The API health endpoint is `http://localhost:4000/health`.

Run `npm test`, `npm run typecheck`, and `npm run build` for checks.

### Environment variables

| Variable | Where it is used | Description |
| --- | --- | --- |
| `VITE_SUPABASE_URL` | Web app | Supabase project URL |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | Web app | Supabase publishable/anon key; safe for browser use with correct RLS |
| `SUPABASE_URL` | API only | Supabase URL used to validate the signed-in user and role |
| `SUPABASE_PUBLISHABLE_KEY` | API only | Publishable key used with the caller's access token to check their profile |
| `GEMINI_API_KEY` | API only | Google AI Studio key; never expose in a `VITE_` variable or commit it |
| `GEMINI_MODEL` | API only | Defaults to `gemini-3.5-flash` |
| `API_PORT` | API | Defaults to `4000` |
| `API_CORS_ORIGIN` | API | Web origin allowed to call the API |
| `NODE_ENV` | API | Runtime environment |

Never use a Supabase service-role/secret key in the web app. `.env` files are ignored by Git.

## Supabase setup

1. Create a Supabase project and copy its project URL and publishable key into the root `.env`.
2. In Supabase SQL Editor, run `supabase/migrations/0001_initial_schema.sql`, followed by `supabase/seed.sql`.
3. In **Authentication → Users**, create separate evaluator accounts for Admin and Cashier.
4. Promote the Admin account using its Auth user UUID:

   ```sql
   update public.profiles set role = 'admin' where id = 'ADMIN_USER_UUID';
   ```

   Cashier accounts default to `cashier`. Confirm both accounts are active and can sign in before publishing credentials.

## Evaluator access and release links

- Public GitHub repository: https://github.com/Usama1122Ai/Smart-Pharmacy-ERP-POS_AlchemistDigitalSolution
- Live deployment: https://web-ashen-kappa-81.vercel.app
- Current live demo access: the app is in **local demo mode** (`LOCAL DATA · THIS BROWSER`; Supabase is not connected). There is no email or password login on the deployed demo. Use the role selector in the app header to choose **Admin** or **Cashier**. This selector is for demonstration only and is not authentication.
- Supabase evaluator logins: **not configured yet**. Apply the migration and seed, configure the Vercel Supabase environment variables, create dedicated test users, and verify their roles before publishing email/password credentials. Never publish a personal account or service-role key.

## Sample supplier invoice

Use the fictional [sample supplier invoice](docs/samples/sample-supplier-invoice.png) (PNG/JPEG, 3 MB max) to exercise extraction and PO reconciliation. Select `PO-2026-0148`; its supplier, lines, remaining quantities, costs, and MRP match the image. Review all extracted fields before confirming receipt into stock.

## Current scope and limitations

- Working local demo modules include catalog, inventory movements, suppliers, purchase orders and receiving, POS with FEFO allocation, customer and supplier returns, alerts, reports, and settings.
- Supabase Auth and profile-role lookup are implemented in the code, but the current Vercel deployment has no Supabase environment variables and therefore runs in local demo mode; operational records remain local demo data.
- Invoice extraction uses the server-side Gemini endpoint and requires an authenticated Supabase administrator or pharmacist plus a configured Gemini API key. Never accept extracted values into stock without human review.
- This is a phase-one evaluator demo, not a production pharmacy system. Role controls, auditability, synchronized transaction-safe inventory, and production data protection need further work before operational use.
