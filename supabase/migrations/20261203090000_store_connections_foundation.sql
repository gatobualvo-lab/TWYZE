/*
  # Ecommerce order sync foundation

  ## What
  Lets a business connect an external store (WooCommerce, Shopify, or a
  generic webhook for anything else -- Zapier/Make, a custom site, etc.) so
  that orders placed there turn into TrackWyze sales automatically. This
  migration adds only the shared foundation: the connection + secrets +
  dedup tables, and one SECURITY DEFINER function, ingest_external_order(),
  that a future Edge Function calls to turn a normalized order payload into
  a sale. Platform-specific OAuth connectors (WooCommerce/Shopify) and the
  settings UI land in later migrations/commits.

  ## The one subtlety this exists to handle
  stamp_business_owner() (20260810100000_team_record_privacy.sql) fires on
  every insert into sales/sale_items/customers regardless of role, and sets
  NEW.user_id := get_business_owner_id(), which resolves through auth.uid().
  A service-role session's JWT has no `sub` claim, so auth.uid() is NULL
  there -- a plain service-role insert into those tables would get
  user_id := NULL and fail outright (NOT NULL violation). ingest_external_order()
  works around this the same way the codebase already steers trigger
  behavior with a session flag (app.skip_ticket_inventory_sync): it sets
  request.jwt.claims locally for the duration of the call so auth.uid()
  resolves to the real business owner, making the insert behave exactly as
  if the owner's own browser had done it -- no special-casing needed in the
  trigger or RLS policies themselves.

  ## Security posture
  store_connection_secrets holds third-party credentials (WooCommerce keys,
  a Shopify access token, or a generic per-connection API key). It's locked
  down with RLS enabled+forced and zero policies granted to `authenticated`
  (default-deny), plus an explicit REVOKE from PUBLIC/anon/authenticated --
  only the service role, used solely inside Edge Functions, can ever touch
  it. Plain text columns are an acceptable posture here: the real exposure
  surface is a compromised service-role key or a DB credential leak, both
  of which already expose everything regardless of column encryption, and
  this project has no existing secret-at-rest encryption precedent to build
  on. store_connections and external_orders are strictly owner-only (same
  "auth.uid() = get_business_owner_id()" double-check already used for
  projects' DELETE policy) -- staff never see connected stores or their
  order history, regardless of their permissions array.
*/

-- ============================================================
-- store_connections
-- ============================================================

CREATE TABLE IF NOT EXISTS public.store_connections (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  entered_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  platform text NOT NULL CHECK (platform IN ('woocommerce', 'shopify', 'generic')),
  store_name text,
  store_url text,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'connected', 'disconnected', 'error')),
  last_order_at timestamptz,
  last_error text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_store_connections_user_id ON public.store_connections(user_id);

ALTER TABLE public.store_connections ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.store_connections FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "store_connections_select" ON public.store_connections;
CREATE POLICY "store_connections_select" ON public.store_connections FOR SELECT TO authenticated
  USING (user_id = public.get_business_owner_id() AND auth.uid() = public.get_business_owner_id());

DROP POLICY IF EXISTS "store_connections_insert" ON public.store_connections;
CREATE POLICY "store_connections_insert" ON public.store_connections FOR INSERT TO authenticated
  WITH CHECK (auth.uid() = public.get_business_owner_id());

DROP POLICY IF EXISTS "store_connections_update" ON public.store_connections;
CREATE POLICY "store_connections_update" ON public.store_connections FOR UPDATE TO authenticated
  USING (user_id = public.get_business_owner_id() AND auth.uid() = public.get_business_owner_id())
  WITH CHECK (user_id = public.get_business_owner_id() AND auth.uid() = public.get_business_owner_id());

DROP POLICY IF EXISTS "store_connections_delete" ON public.store_connections;
CREATE POLICY "store_connections_delete" ON public.store_connections FOR DELETE TO authenticated
  USING (user_id = public.get_business_owner_id() AND auth.uid() = public.get_business_owner_id());

DROP TRIGGER IF EXISTS trg_stamp_business_owner_store_connections ON public.store_connections;
CREATE TRIGGER trg_stamp_business_owner_store_connections BEFORE INSERT ON public.store_connections
  FOR EACH ROW EXECUTE FUNCTION public.stamp_business_owner();

-- ============================================================
-- store_connection_secrets -- default-deny, service role only
-- ============================================================

CREATE TABLE IF NOT EXISTS public.store_connection_secrets (
  connection_id uuid PRIMARY KEY REFERENCES public.store_connections(id) ON DELETE CASCADE,
  api_key text,
  woocommerce_consumer_key text,
  woocommerce_consumer_secret text,
  woocommerce_webhook_secret text,
  shopify_access_token text,
  shopify_shop_domain text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.store_connection_secrets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.store_connection_secrets FORCE ROW LEVEL SECURITY;
REVOKE ALL ON public.store_connection_secrets FROM PUBLIC, anon, authenticated;
-- No policies granted to `authenticated` at all -- this table is
-- unreachable except via the service role inside Edge Functions.

-- ============================================================
-- external_orders -- dedup/audit trail, owner can read (and later resolve
-- a needs_review row), only the service role inserts
-- ============================================================

CREATE TABLE IF NOT EXISTS public.external_orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  connection_id uuid NOT NULL REFERENCES public.store_connections(id) ON DELETE CASCADE,
  external_order_id text NOT NULL,
  sale_id uuid REFERENCES public.sales(id) ON DELETE SET NULL,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'processed', 'failed', 'needs_review')),
  error_message text,
  raw_payload jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (connection_id, external_order_id)
);

CREATE INDEX IF NOT EXISTS idx_external_orders_connection ON public.external_orders(connection_id);

ALTER TABLE public.external_orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.external_orders FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "external_orders_select" ON public.external_orders;
CREATE POLICY "external_orders_select" ON public.external_orders FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.store_connections sc
      WHERE sc.id = external_orders.connection_id
        AND sc.user_id = public.get_business_owner_id()
        AND auth.uid() = public.get_business_owner_id()
    )
  );

-- Owner can resolve a needs_review row later (e.g. attach a manually-fixed
-- sale_id) -- insert/delete stay service-role-only to protect dedup integrity.
DROP POLICY IF EXISTS "external_orders_update" ON public.external_orders;
CREATE POLICY "external_orders_update" ON public.external_orders FOR UPDATE TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.store_connections sc
      WHERE sc.id = external_orders.connection_id
        AND sc.user_id = public.get_business_owner_id()
        AND auth.uid() = public.get_business_owner_id()
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.store_connections sc
      WHERE sc.id = external_orders.connection_id
        AND sc.user_id = public.get_business_owner_id()
        AND auth.uid() = public.get_business_owner_id()
    )
  );

-- ============================================================
-- sales: channel + traceability back to the connection it came from
-- ============================================================

ALTER TABLE public.sales ADD COLUMN IF NOT EXISTS channel text NOT NULL DEFAULT 'pos';
ALTER TABLE public.sales ADD COLUMN IF NOT EXISTS store_connection_id uuid REFERENCES public.store_connections(id) ON DELETE SET NULL;

-- ============================================================
-- ingest_external_order: the one place an order payload becomes a sale
-- ============================================================

CREATE OR REPLACE FUNCTION public.ingest_external_order(
  p_connection_id uuid,
  p_external_order_id text,
  p_customer_name text,
  p_customer_phone text,
  p_customer_email text,
  p_items jsonb,            -- [{ "sku": text, "name": text, "quantity": numeric, "unit_price": numeric }, ...]
  p_order_date timestamptz,
  p_payment_status text,     -- exact 'Paid' or 'Unpaid', normalized by the caller
  p_raw_payload jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_owner_id uuid;
  v_order_row_id uuid;
  v_existing jsonb;
  v_sale_id uuid := gen_random_uuid();
  v_customer_id uuid;
  v_item jsonb;
  v_resolved_item jsonb;
  v_resolved jsonb := '[]'::jsonb;
  v_product_name text;
  v_cost_price numeric;
  v_qty numeric;
  v_unit_price numeric;
  v_unmatched text[] := '{}';
  v_product_names text[] := '{}';
  v_total_selling numeric := 0;
  v_total_buying numeric := 0;
BEGIN
  SELECT user_id INTO v_owner_id
    FROM public.store_connections
   WHERE id = p_connection_id AND status = 'connected';

  IF v_owner_id IS NULL THEN
    RETURN jsonb_build_object('status', 'error', 'message', 'connection not found or not connected');
  END IF;

  -- Idempotency claim: a redelivered webhook with the same external order
  -- id no-ops here and returns the prior outcome instead of reprocessing.
  INSERT INTO public.external_orders (connection_id, external_order_id, status, raw_payload)
  VALUES (p_connection_id, p_external_order_id, 'pending', p_raw_payload)
  ON CONFLICT (connection_id, external_order_id) DO NOTHING
  RETURNING id INTO v_order_row_id;

  IF v_order_row_id IS NULL THEN
    SELECT jsonb_build_object('status', status, 'sale_id', sale_id) INTO v_existing
      FROM public.external_orders
     WHERE connection_id = p_connection_id AND external_order_id = p_external_order_id;
    RETURN COALESCE(v_existing, jsonb_build_object('status', 'duplicate'));
  END IF;

  -- Impersonate the business owner for the rest of this call so the
  -- existing triggers/RLS insert policies apply exactly as if the owner's
  -- own browser had made these inserts -- see the migration header.
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_owner_id)::text, true);

  -- Resolve every line item's SKU/barcode against inventory first (exact
  -- match only, same as the existing barcode-scan lookup) -- if anything
  -- doesn't match, stop before creating any customer/sale rows.
  FOR v_item IN SELECT * FROM jsonb_array_elements(p_items)
  LOOP
    v_product_name := NULL;
    v_cost_price := NULL;

    SELECT ii.product_name, ii.cost_price INTO v_product_name, v_cost_price
      FROM public.inventory_items ii
     WHERE ii.user_id = v_owner_id
       AND COALESCE(ii.is_deleted, false) = false
       AND ii.item_type != 'service'
       AND (ii.sku = (v_item->>'sku') OR ii.barcode = (v_item->>'sku'))
     LIMIT 1;

    IF v_product_name IS NULL THEN
      v_unmatched := array_append(v_unmatched, COALESCE(v_item->>'sku', v_item->>'name', 'unknown'));
      CONTINUE;
    END IF;

    v_qty := COALESCE((v_item->>'quantity')::numeric, 0);
    v_unit_price := COALESCE((v_item->>'unit_price')::numeric, 0);
    v_cost_price := COALESCE(v_cost_price, 0);

    v_resolved := v_resolved || jsonb_build_object(
      'product_name', v_product_name,
      'cost_price', v_cost_price,
      'unit_price', v_unit_price,
      'quantity', v_qty
    );
    v_total_selling := v_total_selling + v_unit_price * v_qty;
    v_total_buying := v_total_buying + v_cost_price * v_qty;
    v_product_names := array_append(v_product_names, v_product_name);
  END LOOP;

  IF array_length(v_unmatched, 1) > 0 THEN
    UPDATE public.external_orders
       SET status = 'needs_review',
           error_message = 'Unmatched SKU(s): ' || array_to_string(v_unmatched, ', '),
           updated_at = now()
     WHERE id = v_order_row_id;
    RETURN jsonb_build_object('status', 'needs_review', 'unmatched', to_jsonb(v_unmatched));
  END IF;

  -- Resolve or create the customer (mirrors createCustomer()'s
  -- case-insensitive name match in src/services/customers/customerService.ts).
  IF p_customer_name IS NOT NULL AND trim(p_customer_name) <> '' THEN
    SELECT id INTO v_customer_id FROM public.customers
     WHERE user_id = v_owner_id AND lower(name) = lower(trim(p_customer_name));

    IF v_customer_id IS NULL THEN
      INSERT INTO public.customers (id, user_id, name, phone, email)
      VALUES (gen_random_uuid(), v_owner_id, trim(p_customer_name), p_customer_phone, p_customer_email)
      RETURNING id INTO v_customer_id;
    END IF;
  END IF;

  -- Parent sales row first (sale_items.sale_id references it).
  INSERT INTO public.sales (
    id, user_id, product_name, buying_price, selling_price, profit, payment_status,
    date, sale_date, client_name, customer_id, customer_phone, channel, store_connection_id
  ) VALUES (
    v_sale_id, v_owner_id, array_to_string(v_product_names, ', '), v_total_buying, v_total_selling,
    v_total_selling - v_total_buying, p_payment_status, p_order_date, now(),
    p_customer_name, v_customer_id, p_customer_phone, 'website', p_connection_id
  );

  -- Line items -- sale_items_decrement_inventory_trg decrements stock on
  -- each of these inserts; do not also call decrement_inventory_stock.
  FOR v_resolved_item IN SELECT * FROM jsonb_array_elements(v_resolved)
  LOOP
    INSERT INTO public.sale_items (
      id, sale_id, user_id, product_name, buying_price, selling_price, unit_price,
      quantity, subtotal, profit, item_type
    ) VALUES (
      gen_random_uuid(), v_sale_id, v_owner_id,
      v_resolved_item->>'product_name',
      (v_resolved_item->>'cost_price')::numeric,
      (v_resolved_item->>'unit_price')::numeric,
      (v_resolved_item->>'unit_price')::numeric,
      (v_resolved_item->>'quantity')::numeric,
      (v_resolved_item->>'unit_price')::numeric * (v_resolved_item->>'quantity')::numeric,
      ((v_resolved_item->>'unit_price')::numeric - (v_resolved_item->>'cost_price')::numeric) * (v_resolved_item->>'quantity')::numeric,
      'goods'
    );
  END LOOP;

  UPDATE public.external_orders
     SET status = 'processed', sale_id = v_sale_id, updated_at = now()
   WHERE id = v_order_row_id;

  UPDATE public.store_connections SET last_order_at = now(), updated_at = now() WHERE id = p_connection_id;

  RETURN jsonb_build_object('status', 'processed', 'sale_id', v_sale_id);
END;
$$;

REVOKE ALL ON FUNCTION public.ingest_external_order(uuid, text, text, text, text, jsonb, timestamptz, text, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ingest_external_order(uuid, text, text, text, text, jsonb, timestamptz, text, jsonb) TO service_role;

NOTIFY pgrst, 'reload schema';
