-- AB Steak Order: shared database, authentication roles, and row-level security.
-- Run this entire file in Supabase Dashboard -> SQL Editor.

create extension if not exists pgcrypto;

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text,
  role text not null default 'staff' check (role in ('admin', 'staff')),
  created_at timestamptz not null default now()
);

create table if not exists public.suppliers (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  phone text,
  created_at timestamptz not null default now()
);

create table if not exists public.ingredients (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  unit text not null,
  min_stock numeric(12,2) not null default 0 check (min_stock >= 0),
  supplier_id uuid references public.suppliers(id) on delete set null,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.orders (
  id uuid primary key default gen_random_uuid(),
  created_by uuid not null references auth.users(id),
  status text not null default 'pending' check (status in ('pending', 'ordered', 'received', 'cancelled')),
  notes text,
  created_at timestamptz not null default now()
);

create table if not exists public.order_items (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete cascade,
  ingredient_id uuid references public.ingredients(id) on delete set null,
  ingredient_name text not null,
  supplier_name text not null default 'Belum ditentukan',
  quantity numeric(12,2) not null check (quantity > 0),
  unit text not null,
  created_at timestamptz not null default now()
);

create index if not exists ingredients_supplier_idx on public.ingredients(supplier_id);
create index if not exists orders_created_at_idx on public.orders(created_at desc);
create index if not exists order_items_order_idx on public.order_items(order_id);

-- Automatically create a least-privilege staff profile for new Auth users.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, full_name, role)
  values (new.id, coalesce(new.raw_user_meta_data ->> 'full_name', split_part(new.email, '@', 1)), 'staff')
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
after insert on auth.users
for each row execute procedure public.handle_new_user();

-- Use a SECURITY DEFINER helper to avoid recursive RLS checks on profiles.
create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.profiles
    where id = (select auth.uid()) and role = 'admin'
  );
$$;

alter table public.profiles enable row level security;
alter table public.suppliers enable row level security;
alter table public.ingredients enable row level security;
alter table public.orders enable row level security;
alter table public.order_items enable row level security;

-- Users can read their own profile; admins can read profiles for workspace management.
drop policy if exists "profiles read self or admin" on public.profiles;
create policy "profiles read self or admin" on public.profiles
for select to authenticated using (id = (select auth.uid()) or (select public.is_admin()));

-- Workspace users may read master data; only admins can create/update/delete it.
drop policy if exists "authenticated read suppliers" on public.suppliers;
create policy "authenticated read suppliers" on public.suppliers for select to authenticated using (true);
drop policy if exists "admins manage suppliers" on public.suppliers;
create policy "admins manage suppliers" on public.suppliers for all to authenticated using ((select public.is_admin())) with check ((select public.is_admin()));

drop policy if exists "authenticated read ingredients" on public.ingredients;
create policy "authenticated read ingredients" on public.ingredients for select to authenticated using (true);
drop policy if exists "admins manage ingredients" on public.ingredients;
create policy "admins manage ingredients" on public.ingredients for all to authenticated using ((select public.is_admin())) with check ((select public.is_admin()));

-- All authenticated workspace members can see shared order history. Orders are
-- inserted only through the transaction-safe create_order RPC below.
drop policy if exists "authenticated read orders" on public.orders;
create policy "authenticated read orders" on public.orders for select to authenticated using (true);
drop policy if exists "admins update orders" on public.orders;
create policy "admins update orders" on public.orders for update to authenticated using ((select public.is_admin())) with check ((select public.is_admin()));

drop policy if exists "authenticated read order items" on public.order_items;
create policy "authenticated read order items" on public.order_items for select to authenticated using (true);

-- Atomic order submission: validate each item and snapshot its name/supplier/unit.
create or replace function public.create_order(p_items jsonb, p_notes text default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_order_id uuid;
  v_item jsonb;
  v_ingredient public.ingredients%rowtype;
  v_quantity numeric;
  v_user_id uuid := auth.uid();
begin
  if v_user_id is null then
    raise exception 'Login is required to place an order';
  end if;
  if not exists (select 1 from public.profiles where id = v_user_id and role in ('admin', 'staff')) then
    raise exception 'No workspace profile found';
  end if;
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) < 1 then
    raise exception 'Add at least one item to the order';
  end if;

  insert into public.orders (created_by, notes) values (v_user_id, nullif(trim(p_notes), '')) returning id into v_order_id;
  for v_item in select value from jsonb_array_elements(p_items)
  loop
    v_quantity := (v_item ->> 'quantity')::numeric;
    if v_quantity is null or v_quantity <= 0 then
      raise exception 'Item quantity must be greater than zero';
    end if;
    select * into v_ingredient from public.ingredients
      where id = (v_item ->> 'ingredient_id')::uuid and active = true;
    if not found then
      raise exception 'An item is unavailable or inactive';
    end if;
    insert into public.order_items (order_id, ingredient_id, ingredient_name, supplier_name, quantity, unit)
    values (
      v_order_id,
      v_ingredient.id,
      v_ingredient.name,
      coalesce((select s.name from public.suppliers s where s.id = v_ingredient.supplier_id), 'Belum ditentukan'),
      v_quantity,
      v_ingredient.unit
    );
  end loop;
  return v_order_id;
end;
$$;

revoke all on function public.create_order(jsonb, text) from public;
grant execute on function public.create_order(jsonb, text) to authenticated;

-- Keep direct table writes narrowly scoped; all normal users are constrained by RLS.
grant usage on schema public to authenticated;
grant select on public.profiles, public.suppliers, public.ingredients, public.orders, public.order_items to authenticated;
grant insert, update, delete on public.suppliers, public.ingredients to authenticated;
grant update on public.orders to authenticated;

-- Admin bootstrap (run AFTER creating the first user in Supabase Auth):
-- update public.profiles set role = 'admin', full_name = 'Nama Admin'
-- where id = (select id from auth.users where email = 'admin@contoh.com');
