-- Bug: ingest_external_order() matched inventory_items by
-- `ii.sku = (v_item->>'sku') OR ii.barcode = (v_item->>'sku')` with no guard
-- against a blank incoming SKU. WooCommerce sends `"sku": ""` for any
-- product with no SKU configured, and inventory_items.sku defaults to ''
-- (not NULL) rather than being unset -- so an item with no SKU matched the
-- first inventory row that also happens to have sku = '', silently
-- recording the WRONG product as sold and decrementing the wrong item's
-- stock. Fix: a blank/missing incoming SKU can never match -- it always
-- falls through to needs_review, same as an SKU that genuinely doesn't
-- exist in inventory.

CREATE OR REPLACE FUNCTION public.ingest_external_order(
  p_connection_id uuid,
  p_external_order_id text,
  p_customer_name text,
  p_customer_phone text,
  p_customer_email text,
  p_items jsonb,
  p_order_date timestamptz,
  p_payment_status text,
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
  v_item_sku text;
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

  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_owner_id)::text, true);

  FOR v_item IN SELECT * FROM jsonb_array_elements(p_items)
  LOOP
    v_product_name := NULL;
    v_cost_price := NULL;
    v_item_sku := trim(COALESCE(v_item->>'sku', ''));

    IF v_item_sku <> '' THEN
      SELECT ii.product_name, ii.cost_price INTO v_product_name, v_cost_price
        FROM public.inventory_items ii
       WHERE ii.user_id = v_owner_id
         AND COALESCE(ii.is_deleted, false) = false
         AND ii.item_type != 'service'
         AND ((ii.sku <> '' AND ii.sku = v_item_sku) OR (ii.barcode IS NOT NULL AND ii.barcode <> '' AND ii.barcode = v_item_sku))
       LIMIT 1;
    END IF;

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

  IF p_customer_name IS NOT NULL AND trim(p_customer_name) <> '' THEN
    SELECT id INTO v_customer_id FROM public.customers
     WHERE user_id = v_owner_id AND lower(name) = lower(trim(p_customer_name));

    IF v_customer_id IS NULL THEN
      INSERT INTO public.customers (id, user_id, name, phone, email)
      VALUES (gen_random_uuid(), v_owner_id, trim(p_customer_name), p_customer_phone, p_customer_email)
      RETURNING id INTO v_customer_id;
    END IF;
  END IF;

  INSERT INTO public.sales (
    id, user_id, product_name, buying_price, selling_price, profit, payment_status,
    date, sale_date, client_name, customer_id, customer_phone, channel, store_connection_id
  ) VALUES (
    v_sale_id, v_owner_id, array_to_string(v_product_names, ', '), v_total_buying, v_total_selling,
    v_total_selling - v_total_buying, p_payment_status, p_order_date, now(),
    p_customer_name, v_customer_id, p_customer_phone, 'website', p_connection_id
  );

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
