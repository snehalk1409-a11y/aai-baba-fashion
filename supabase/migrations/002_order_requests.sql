-- Additive marketplace order requests. No online payment or courier integration.
create schema if not exists shop_private;
revoke all on schema shop_private from public;
grant usage on schema shop_private to authenticated;

create table if not exists public.customer_addresses (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  full_name text not null check (length(trim(full_name)) between 1 and 100),
  mobile text not null check (mobile ~ '^[0-9]{10}$'),
  street text not null check (length(trim(street)) between 5 and 300),
  city text not null check (length(trim(city)) between 1 and 100),
  state text not null check (length(trim(state)) between 1 and 100),
  pin_code text not null check (pin_code ~ '^[1-9][0-9]{5}$'),
  created_at timestamptz not null default now()
);
alter table public.customer_addresses enable row level security;
revoke all on public.customer_addresses from anon,authenticated;
grant select,insert,update,delete on public.customer_addresses to authenticated;
create policy customer_address_own on public.customer_addresses for all to authenticated
  using ((select auth.uid())=customer_id) with check ((select auth.uid())=customer_id);
create index if not exists customer_addresses_customer_idx on public.customer_addresses(customer_id);
alter table public.orders add column if not exists delivery_address jsonb;
alter table public.orders add column if not exists request_id uuid;
alter table public.orders add column if not exists updated_at timestamptz not null default now();
create unique index if not exists orders_customer_request_idx on public.orders(customer_id,request_id);
create index if not exists order_items_order_idx on public.order_items(order_id);
create index if not exists order_items_product_idx on public.order_items(product_id);
create index if not exists products_seller_idx on public.products(seller_id);

-- Existing seller insert policy permits draft products; grant missing photo column.
grant insert (image_urls) on public.products to authenticated;
create policy seller_own_photo_paths on public.products as restrictive for insert to authenticated
  with check (
    cardinality(image_urls)<=4 and not exists (
      select 1 from unnest(image_urls) as u
      where u is null or u not like 'https://xtpsnrgfjxdrwheexgaw.supabase.co/storage/v1/object/public/product-photos/' || (select auth.uid())::text || '/%'
    )
  );
alter policy active_products on public.products using (active and review_status='approved');

create policy order_admin_read on public.orders for select to authenticated
  using ((select auth.jwt()->'app_metadata'->>'shop_role')='admin');
create policy item_admin_read on public.order_items for select to authenticated
  using ((select auth.jwt()->'app_metadata'->>'shop_role')='admin');
revoke insert,update,delete on public.orders,public.order_items from anon,authenticated;
grant select on public.orders,public.order_items to authenticated;

-- An internal privileged routine is needed for atomic server-side pricing and inventory.
-- Only authenticated users may call it; all identity and ownership are verified here.
create or replace function shop_private.request_order(p_request uuid,p_address uuid,p_items jsonb)
returns uuid language plpgsql security definer set search_path='' as $$
declare
  uid uuid := auth.uid();
  oid uuid;
  ad public.customer_addresses%rowtype;
  it record;
  pr public.products%rowtype;
  total bigint:=0;
begin
  if uid is null or coalesce(auth.jwt()->>'is_anonymous','false')='true' then raise exception 'Sign in required'; end if;
  if p_request is null or p_address is null or p_items is null or jsonb_typeof(p_items)<>'array' then raise exception 'Invalid request'; end if;
  if jsonb_array_length(p_items) not between 1 and 30 then raise exception 'Select 1 to 30 different products'; end if;
  perform pg_advisory_xact_lock(hashtextextended(uid::text || p_request::text,0));
  select id into oid from public.orders where customer_id=uid and request_id=p_request;
  if found then return oid; end if;
  select * into ad from public.customer_addresses where id=p_address and customer_id=uid;
  if not found then raise exception 'Select your own saved address'; end if;
  if exists(select 1 from jsonb_to_recordset(p_items) as x(product_id uuid,quantity integer)
    where product_id is null or quantity is null or quantity not between 1 and 20)
    or (select count(distinct product_id) from jsonb_to_recordset(p_items) as x(product_id uuid,quantity integer))<>jsonb_array_length(p_items)
  then raise exception 'Invalid product quantity'; end if;
  insert into public.orders(customer_id,total_paise,status,request_id,delivery_address)
    values(uid,0,'pending',p_request,jsonb_build_object('full_name',ad.full_name,'mobile',ad.mobile,'street',ad.street,'city',ad.city,'state',ad.state,'pin_code',ad.pin_code))
    returning id into oid;
  for it in select * from jsonb_to_recordset(p_items) as x(product_id uuid, quantity integer) order by product_id loop
    select * into pr from public.products where id=it.product_id for update;
    if not found or not pr.active or pr.review_status<>'approved' or pr.stock<it.quantity or pr.price_paise<=0
      then raise exception 'One or more items are unavailable'; end if;
    update public.products set stock=stock-it.quantity where id=pr.id;
    insert into public.order_items(order_id,product_id,quantity,unit_price_paise) values(oid,pr.id,it.quantity,pr.price_paise);
    total:=total+pr.price_paise*it.quantity;
  end loop;
  update public.orders set total_paise=total where id=oid;
  return oid;
end $$;
revoke all on function shop_private.request_order(uuid,uuid,jsonb) from public,anon,authenticated;
grant execute on function shop_private.request_order(uuid,uuid,jsonb) to authenticated;
create or replace function public.request_order(p_request uuid,p_address uuid,p_items jsonb)
returns uuid language sql security invoker set search_path='' as $$
  select shop_private.request_order(p_request,p_address,p_items)
$$;
revoke all on function public.request_order(uuid,uuid,jsonb) from public,anon;
grant execute on function public.request_order(uuid,uuid,jsonb) to authenticated;

create or replace function shop_private.change_order_status(p_order uuid,p_status text)
returns text language plpgsql security definer set search_path='' as $$
declare
  o public.orders%rowtype;
  it record;
  is_admin boolean := coalesce(auth.jwt()->'app_metadata'->>'shop_role'='admin',false);
begin
  if auth.uid() is null then raise exception 'Sign in required'; end if;
  select * into o from public.orders where id=p_order for update;
  if not found or (not is_admin and o.customer_id<>auth.uid()) then raise exception 'Order not found'; end if;
  if o.status=p_status and is_admin then return o.status; end if;
  if not is_admin and not (o.status='pending' and p_status='cancelled') then raise exception 'Not authorized'; end if;
  if not ((o.status='pending' and p_status in ('confirmed','cancelled')) or
    (o.status='confirmed' and p_status in ('packed','cancelled')) or
    (o.status='packed' and p_status in ('shipped','cancelled')) or
    (o.status='shipped' and p_status='completed')) then raise exception 'Invalid status transition'; end if;
  if p_status='cancelled' then
    for it in select product_id,quantity from public.order_items where order_id=p_order order by product_id loop
      update public.products set stock=stock+it.quantity where id=it.product_id;
    end loop;
  end if;
  update public.orders set status=p_status,updated_at=now() where id=p_order;
  return p_status;
end $$;
revoke all on function shop_private.change_order_status(uuid,text) from public,anon,authenticated;
grant execute on function shop_private.change_order_status(uuid,text) to authenticated;
create or replace function public.change_order_status(p_order uuid,p_status text)
returns text language sql security invoker set search_path='' as $$ select shop_private.change_order_status(p_order,p_status) $$;
revoke all on function public.change_order_status(uuid,text) from public,anon;
grant execute on function public.change_order_status(uuid,text) to authenticated;

-- Sellers see only their own item summaries, never another seller's or customer's address.
create or replace function shop_private.seller_order_items()
returns table(order_id uuid,product_name text,quantity integer,unit_price_paise bigint,status text,created_at timestamptz)
language sql stable security definer set search_path='' as $$
  select o.id,p.name,i.quantity,i.unit_price_paise,o.status,o.created_at
  from public.order_items i join public.orders o on o.id=i.order_id join public.products p on p.id=i.product_id
  where auth.uid() is not null and p.seller_id=auth.uid() and exists
    (select 1 from public.seller_applications a where a.user_id=auth.uid() and a.status='approved')
  order by o.created_at desc
$$;
revoke all on function shop_private.seller_order_items() from public,anon,authenticated;
grant execute on function shop_private.seller_order_items() to authenticated;
create or replace function public.seller_order_items()
returns table(order_id uuid,product_name text,quantity integer,unit_price_paise bigint,status text,created_at timestamptz)
language sql stable security invoker set search_path='' as $$ select * from shop_private.seller_order_items() $$;
revoke all on function public.seller_order_items() from public,anon;
grant execute on function public.seller_order_items() to authenticated;
