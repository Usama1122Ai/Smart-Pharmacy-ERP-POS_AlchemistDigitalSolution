-- Pharmacy Management System - Phase 1
-- Run in Supabase SQL Editor. PostgreSQL 15+.
begin;

create extension if not exists pgcrypto;

-- ---------- Shared utilities ----------
create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- ---------- Identity and access ----------
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text not null default '',
  role text not null default 'cashier'
    check (role in ('admin', 'pharmacist', 'cashier')),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, full_name, role)
  values (
    new.id,
    coalesce(new.raw_user_meta_data ->> 'full_name', ''),
    'cashier'
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
after insert on auth.users
for each row execute procedure public.handle_new_user();

create or replace function public.current_user_role()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select role from public.profiles
  where id = auth.uid() and is_active = true
$$;

create or replace function public.has_any_role(allowed_roles text[])
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(public.current_user_role() = any(allowed_roles), false)
$$;

-- ---------- Catalog ----------
create table if not exists public.categories (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  description text,
  is_active boolean not null default true,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.medicines (
  id uuid primary key default gen_random_uuid(),
  category_id uuid not null references public.categories(id),
  name text not null,
  generic_name text,
  brand_name text,
  strength text,
  dosage_form text,
  unit_of_measure text not null default 'unit',
  barcode text,
  manufacturer text,
  reorder_level numeric(14,3) not null default 0 check (reorder_level >= 0),
  expiry_alert_days_override integer check (expiry_alert_days_override is null or expiry_alert_days_override >= 0),
  description text,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (name, strength, dosage_form)
);

create index if not exists medicines_category_idx on public.medicines(category_id);
create index if not exists medicines_name_search_idx on public.medicines using gin (to_tsvector('simple', coalesce(name,'') || ' ' || coalesce(generic_name,'') || ' ' || coalesce(brand_name,'')));

-- ---------- Suppliers ----------
create table if not exists public.suppliers (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  contact_person text,
  phone text,
  email text,
  address text,
  tax_number text,
  notes text,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists suppliers_name_idx on public.suppliers(name);

-- ---------- Procurement ----------
create table if not exists public.purchase_orders (
  id uuid primary key default gen_random_uuid(),
  po_number text not null unique,
  supplier_id uuid not null references public.suppliers(id),
  status text not null default 'draft'
    check (status in ('draft', 'ordered', 'partially_received', 'received', 'cancelled')),
  ordered_at timestamptz,
  expected_at date,
  notes text,
  subtotal numeric(14,2) not null default 0 check (subtotal >= 0),
  discount_amount numeric(14,2) not null default 0 check (discount_amount >= 0),
  tax_amount numeric(14,2) not null default 0 check (tax_amount >= 0),
  total_amount numeric(14,2) not null default 0 check (total_amount >= 0),
  created_by uuid references public.profiles(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.purchase_order_items (
  id uuid primary key default gen_random_uuid(),
  purchase_order_id uuid not null references public.purchase_orders(id) on delete cascade,
  medicine_id uuid not null references public.medicines(id),
  ordered_quantity numeric(14,3) not null check (ordered_quantity > 0),
  received_quantity numeric(14,3) not null default 0 check (received_quantity >= 0),
  unit_cost numeric(14,2) not null default 0 check (unit_cost >= 0),
  line_total numeric(14,2) not null default 0 check (line_total >= 0),
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (received_quantity <= ordered_quantity)
);

create index if not exists po_supplier_status_idx on public.purchase_orders(supplier_id, status);
create index if not exists po_items_order_idx on public.purchase_order_items(purchase_order_id);

-- ---------- Batch inventory ----------
create table if not exists public.medicine_batches (
  id uuid primary key default gen_random_uuid(),
  medicine_id uuid not null references public.medicines(id),
  supplier_id uuid references public.suppliers(id),
  purchase_order_item_id uuid references public.purchase_order_items(id),
  batch_number text not null,
  manufacture_date date,
  expiry_date date not null,
  quantity_received numeric(14,3) not null check (quantity_received >= 0),
  quantity_on_hand numeric(14,3) not null default 0 check (quantity_on_hand >= 0),
  purchase_price numeric(14,2) not null check (purchase_price >= 0),
  mrp numeric(14,2) not null check (mrp >= 0),
  selling_price numeric(14,2) not null check (selling_price >= 0),
  received_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (medicine_id, batch_number, expiry_date)
);

create index if not exists batches_fefo_idx
  on public.medicine_batches(medicine_id, expiry_date)
  where quantity_on_hand > 0;
create index if not exists batches_expiry_idx on public.medicine_batches(expiry_date);

-- ---------- Inventory ledger ----------
create table if not exists public.stock_movements (
  id uuid primary key default gen_random_uuid(),
  medicine_id uuid not null references public.medicines(id),
  batch_id uuid references public.medicine_batches(id),
  movement_type text not null check (movement_type in (
    'opening', 'purchase_receipt', 'sale', 'customer_return',
    'supplier_return', 'adjustment_in', 'adjustment_out',
    'expired_writeoff', 'damaged_writeoff'
  )),
  quantity_delta numeric(14,3) not null check (quantity_delta <> 0),
  unit_cost numeric(14,2) check (unit_cost is null or unit_cost >= 0),
  reference_type text,
  reference_id uuid,
  reason text,
  performed_by uuid references public.profiles(id),
  created_at timestamptz not null default now()
);

create index if not exists stock_movements_medicine_date_idx
  on public.stock_movements(medicine_id, created_at desc);
create index if not exists stock_movements_batch_idx on public.stock_movements(batch_id);

-- ---------- POS and sales ----------
create table if not exists public.sales (
  id uuid primary key default gen_random_uuid(),
  invoice_number text not null unique,
  customer_name text,
  customer_phone text,
  status text not null default 'completed'
    check (status in ('completed', 'partially_returned', 'returned', 'voided')),
  subtotal numeric(14,2) not null default 0 check (subtotal >= 0),
  discount_amount numeric(14,2) not null default 0 check (discount_amount >= 0),
  tax_amount numeric(14,2) not null default 0 check (tax_amount >= 0),
  total_amount numeric(14,2) not null default 0 check (total_amount >= 0),
  payment_method text check (payment_method in ('cash', 'card', 'bank_transfer', 'other')),
  amount_paid numeric(14,2) not null default 0 check (amount_paid >= 0),
  change_amount numeric(14,2) not null default 0 check (change_amount >= 0),
  sold_by uuid references public.profiles(id),
  sold_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);

create table if not exists public.sale_items (
  id uuid primary key default gen_random_uuid(),
  sale_id uuid not null references public.sales(id),
  medicine_id uuid not null references public.medicines(id),
  batch_id uuid not null references public.medicine_batches(id),
  quantity numeric(14,3) not null check (quantity > 0),
  unit_price numeric(14,2) not null check (unit_price >= 0),
  unit_cost numeric(14,2) not null check (unit_cost >= 0),
  discount_amount numeric(14,2) not null default 0 check (discount_amount >= 0),
  tax_amount numeric(14,2) not null default 0 check (tax_amount >= 0),
  line_total numeric(14,2) not null check (line_total >= 0),
  returned_quantity numeric(14,3) not null default 0 check (returned_quantity >= 0),
  created_at timestamptz not null default now(),
  check (returned_quantity <= quantity)
);

create index if not exists sales_sold_at_idx on public.sales(sold_at desc);
create index if not exists sale_items_sale_idx on public.sale_items(sale_id);

-- ---------- Customer returns ----------
create table if not exists public.customer_returns (
  id uuid primary key default gen_random_uuid(),
  return_number text not null unique,
  sale_id uuid not null references public.sales(id),
  reason text,
  refund_amount numeric(14,2) not null default 0 check (refund_amount >= 0),
  refund_method text check (refund_method in ('cash', 'store_credit', 'card', 'bank_transfer', 'other')),
  status text not null default 'completed' check (status in ('draft', 'completed', 'cancelled')),
  processed_by uuid references public.profiles(id),
  returned_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);

create table if not exists public.customer_return_items (
  id uuid primary key default gen_random_uuid(),
  customer_return_id uuid not null references public.customer_returns(id) on delete cascade,
  sale_item_id uuid not null references public.sale_items(id),
  batch_id uuid not null references public.medicine_batches(id),
  quantity numeric(14,3) not null check (quantity > 0),
  refund_unit_price numeric(14,2) not null check (refund_unit_price >= 0),
  created_at timestamptz not null default now()
);

-- ---------- Supplier returns ----------
create table if not exists public.supplier_returns (
  id uuid primary key default gen_random_uuid(),
  return_number text not null unique,
  supplier_id uuid not null references public.suppliers(id),
  status text not null default 'completed' check (status in ('draft', 'completed', 'cancelled')),
  reason text not null,
  debit_note_number text,
  total_amount numeric(14,2) not null default 0 check (total_amount >= 0),
  notes text,
  processed_by uuid references public.profiles(id),
  returned_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);

create table if not exists public.supplier_return_items (
  id uuid primary key default gen_random_uuid(),
  supplier_return_id uuid not null references public.supplier_returns(id) on delete cascade,
  batch_id uuid not null references public.medicine_batches(id),
  quantity numeric(14,3) not null check (quantity > 0),
  unit_cost numeric(14,2) not null check (unit_cost >= 0),
  created_at timestamptz not null default now()
);

-- ---------- AI invoice intake (untrusted until verified) ----------
create table if not exists public.supplier_invoices (
  id uuid primary key default gen_random_uuid(),
  supplier_id uuid references public.suppliers(id),
  purchase_order_id uuid references public.purchase_orders(id),
  source_file_path text not null,
  source_file_name text not null,
  mime_type text not null check (mime_type in ('image/jpeg', 'image/png', 'application/pdf')),
  extraction_status text not null default 'pending'
    check (extraction_status in ('pending', 'processing', 'extracted', 'failed', 'verified', 'posted')),
  extracted_payload jsonb,
  extraction_provider text,
  extraction_model text,
  verified_by uuid references public.profiles(id),
  verified_at timestamptz,
  posted_at timestamptz,
  created_by uuid references public.profiles(id),
  created_at timestamptz not null default now()
);

create table if not exists public.supplier_invoice_items (
  id uuid primary key default gen_random_uuid(),
  supplier_invoice_id uuid not null references public.supplier_invoices(id) on delete cascade,
  medicine_id uuid references public.medicines(id),
  matched_purchase_order_item_id uuid references public.purchase_order_items(id),
  extracted_name text,
  suggested_category_id uuid references public.categories(id),
  batch_number text,
  expiry_date date,
  quantity numeric(14,3),
  purchase_price numeric(14,2),
  mrp numeric(14,2),
  selling_price numeric(14,2),
  confidence numeric(5,4) check (confidence is null or (confidence >= 0 and confidence <= 1)),
  verification_status text not null default 'needs_review'
    check (verification_status in ('needs_review', 'verified', 'rejected', 'posted')),
  reviewer_note text,
  created_at timestamptz not null default now()
);

-- ---------- Settings, alerts, audit ----------
create table if not exists public.system_settings (
  id integer primary key default 1 check (id = 1),
  default_expiry_alert_days integer not null default 60 check (default_expiry_alert_days >= 0),
  default_low_stock_threshold numeric(14,3) not null default 10 check (default_low_stock_threshold >= 0),
  currency_code char(3) not null default 'PKR',
  timezone text not null default 'Asia/Karachi',
  updated_by uuid references public.profiles(id),
  updated_at timestamptz not null default now()
);

insert into public.system_settings (id) values (1) on conflict (id) do nothing;

create table if not exists public.audit_logs (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid references public.profiles(id),
  action text not null,
  entity_type text not null,
  entity_id uuid,
  before_data jsonb,
  after_data jsonb,
  ip_address inet,
  user_agent text,
  created_at timestamptz not null default now()
);

create index if not exists audit_logs_entity_idx on public.audit_logs(entity_type, entity_id);
create index if not exists audit_logs_created_at_idx on public.audit_logs(created_at desc);

-- ---------- updated_at triggers ----------
do $$
declare
  t text;
begin
  foreach t in array array[
    'profiles','categories','medicines','suppliers','purchase_orders',
    'purchase_order_items','medicine_batches'
  ]
  loop
    execute format('drop trigger if exists %I_set_updated_at on public.%I', t, t);
    execute format(
      'create trigger %I_set_updated_at before update on public.%I for each row execute function public.set_updated_at()',
      t, t
    );
  end loop;
end;
$$;

-- ---------- Row Level Security ----------
alter table public.profiles enable row level security;
alter table public.categories enable row level security;
alter table public.medicines enable row level security;
alter table public.suppliers enable row level security;
alter table public.purchase_orders enable row level security;
alter table public.purchase_order_items enable row level security;
alter table public.medicine_batches enable row level security;
alter table public.stock_movements enable row level security;
alter table public.sales enable row level security;
alter table public.sale_items enable row level security;
alter table public.customer_returns enable row level security;
alter table public.customer_return_items enable row level security;
alter table public.supplier_returns enable row level security;
alter table public.supplier_return_items enable row level security;
alter table public.supplier_invoices enable row level security;
alter table public.supplier_invoice_items enable row level security;
alter table public.system_settings enable row level security;
alter table public.audit_logs enable row level security;

-- A signed-in active user can read operational data. Mutations are restricted
-- to the roles appropriate for the table. All stock posting should later move
-- behind carefully validated SECURITY DEFINER RPCs with explicit checks.
create policy "active users read profiles" on public.profiles
for select to authenticated using (id = auth.uid() or public.has_any_role(array['admin','pharmacist']));

create policy "users update own profile name" on public.profiles
for update to authenticated using (id = auth.uid()) with check (id = auth.uid());

create policy "active users read categories" on public.categories
for select to authenticated using (public.current_user_role() is not null);
create policy "admins manage categories" on public.categories
for all to authenticated using (public.has_any_role(array['admin','pharmacist']))
with check (public.has_any_role(array['admin','pharmacist']));

create policy "active users read medicines" on public.medicines
for select to authenticated using (public.current_user_role() is not null);
create policy "admins manage medicines" on public.medicines
for all to authenticated using (public.has_any_role(array['admin','pharmacist']))
with check (public.has_any_role(array['admin','pharmacist']));

create policy "active users read suppliers" on public.suppliers
for select to authenticated using (public.current_user_role() is not null);
create policy "admins manage suppliers" on public.suppliers
for all to authenticated using (public.has_any_role(array['admin','pharmacist']))
with check (public.has_any_role(array['admin','pharmacist']));

create policy "staff read purchase orders" on public.purchase_orders
for select to authenticated using (public.has_any_role(array['admin','pharmacist']));
create policy "admins manage purchase orders" on public.purchase_orders
for all to authenticated using (public.has_any_role(array['admin','pharmacist']))
with check (public.has_any_role(array['admin','pharmacist']));

create policy "staff read purchase order items" on public.purchase_order_items
for select to authenticated using (public.has_any_role(array['admin','pharmacist']));
create policy "admins manage purchase order items" on public.purchase_order_items
for all to authenticated using (public.has_any_role(array['admin','pharmacist']))
with check (public.has_any_role(array['admin','pharmacist']));

create policy "active users read batches" on public.medicine_batches
for select to authenticated using (public.current_user_role() is not null);
create policy "admins manage batches" on public.medicine_batches
for all to authenticated using (public.has_any_role(array['admin','pharmacist']))
with check (public.has_any_role(array['admin','pharmacist']));

create policy "admins read stock ledger" on public.stock_movements
for select to authenticated using (public.has_any_role(array['admin','pharmacist']));
create policy "admins insert stock ledger" on public.stock_movements
for insert to authenticated with check (public.has_any_role(array['admin','pharmacist']));
-- Intentionally no UPDATE/DELETE policy on stock_movements.

create policy "staff read sales" on public.sales
for select to authenticated using (public.current_user_role() is not null);
create policy "staff create sales" on public.sales
for insert to authenticated with check (public.has_any_role(array['admin','pharmacist','cashier']));

create policy "staff read sale items" on public.sale_items
for select to authenticated using (public.current_user_role() is not null);
create policy "staff create sale items" on public.sale_items
for insert to authenticated with check (public.has_any_role(array['admin','pharmacist','cashier']));

create policy "staff read customer returns" on public.customer_returns
for select to authenticated using (public.current_user_role() is not null);
create policy "staff create customer returns" on public.customer_returns
for insert to authenticated with check (public.has_any_role(array['admin','pharmacist','cashier']));

create policy "staff read customer return items" on public.customer_return_items
for select to authenticated using (public.current_user_role() is not null);
create policy "staff create customer return items" on public.customer_return_items
for insert to authenticated with check (public.has_any_role(array['admin','pharmacist','cashier']));

create policy "admins read supplier returns" on public.supplier_returns
for select to authenticated using (public.has_any_role(array['admin','pharmacist']));
create policy "admins manage supplier returns" on public.supplier_returns
for all to authenticated using (public.has_any_role(array['admin','pharmacist']))
with check (public.has_any_role(array['admin','pharmacist']));

create policy "admins read supplier return items" on public.supplier_return_items
for select to authenticated using (public.has_any_role(array['admin','pharmacist']));
create policy "admins manage supplier return items" on public.supplier_return_items
for all to authenticated using (public.has_any_role(array['admin','pharmacist']))
with check (public.has_any_role(array['admin','pharmacist']));

create policy "admins manage supplier invoices" on public.supplier_invoices
for all to authenticated using (public.has_any_role(array['admin','pharmacist']))
with check (public.has_any_role(array['admin','pharmacist']));
create policy "admins manage supplier invoice items" on public.supplier_invoice_items
for all to authenticated using (public.has_any_role(array['admin','pharmacist']))
with check (public.has_any_role(array['admin','pharmacist']));

create policy "active users read settings" on public.system_settings
for select to authenticated using (public.current_user_role() is not null);
create policy "admins update settings" on public.system_settings
for update to authenticated using (public.has_any_role(array['admin','pharmacist']))
with check (public.has_any_role(array['admin','pharmacist']));

create policy "admins read audit logs" on public.audit_logs
for select to authenticated using (public.has_any_role(array['admin','pharmacist']));
create policy "authenticated insert audit logs" on public.audit_logs
for insert to authenticated with check (actor_id = auth.uid());

-- Grant schema access to Supabase API roles. RLS still governs row access.
grant usage on schema public to anon, authenticated;
grant select, insert, update, delete on all tables in schema public to authenticated;
grant usage, select on all sequences in schema public to authenticated;

-- Prevent users from escalating their own role through profile updates.
-- Users may update only their display name; role/is_active changes require
-- a trusted administrative operation (for example, Supabase SQL Editor).
revoke update on public.profiles from authenticated;
grant update (full_name) on public.profiles to authenticated;

commit;
