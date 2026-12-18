-- Existing admin-only UPDATE RLS policy remains the authorization boundary.
grant update (name,category,description,price_paise,sku) on public.products to authenticated;
