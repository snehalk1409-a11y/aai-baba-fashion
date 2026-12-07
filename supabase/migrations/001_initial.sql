begin;
create table public.profiles (id uuid primary key references auth.users(id) on delete cascade, display_name text not null default '');
create table public.products (id uuid primary key default gen_random_uuid(), sku text unique not null, name text not null, price_paise bigint not null check(price_paise>=0), stock integer not null default 0 check(stock>=0), active boolean not null default false, image_urls text[] not null default '{}');
create table public.orders (id uuid primary key default gen_random_uuid(), customer_id uuid not null references auth.users(id), total_paise bigint not null check(total_paise>=0), status text not null default 'pending', created_at timestamptz not null default now());
create table public.order_items (id uuid primary key default gen_random_uuid(), order_id uuid not null references public.orders(id), product_id uuid not null references public.products(id), quantity integer not null check(quantity>0), unit_price_paise bigint not null check(unit_price_paise>=0));
alter table public.profiles enable row level security;
alter table public.products enable row level security;
alter table public.orders enable row level security;
alter table public.order_items enable row level security;
create policy own_profile_read on public.profiles for select to authenticated using(id=auth.uid());
create policy own_profile_insert on public.profiles for insert to authenticated with check(id=auth.uid());
create policy own_profile_update on public.profiles for update to authenticated using(id=auth.uid()) with check(id=auth.uid());
create policy active_products on public.products for select to anon, authenticated using(active);
create policy own_orders on public.orders for select to authenticated using(customer_id=auth.uid());
create policy own_items on public.order_items for select to authenticated using(exists(select 1 from public.orders o where o.id=order_id and o.customer_id=auth.uid()));
commit;
-- Writes to inventory and orders require trusted backend; no client write policy.
