// Public webhook — any connected store posts an order here, so there's no
// user JWT to trust (deploy with Verify JWT off). One URL per connection:
// /functions/v1/store-order-ingest/{connection_id}.
//
// Phase 1 (this file): the 'generic' platform only, authenticated via a
// `?key=` query param checked against that connection's own api_key with a
// constant-time compare. WooCommerce/Shopify signature verification (their
// own header-based schemes) are added in later commits once their connect
// flows exist — until then, connections created as 'woocommerce'/'shopify'
// simply aren't reachable through this endpoint yet.
//
// Always returns 200 once the connection/key check passes, even on
// business-logic failures (unmatched SKU, bad payload shape) — same rule
// as every other webhook in this codebase: a non-200 makes senders retry
// indefinitely, and retries can't fix "this SKU doesn't exist".
import { createClient } from 'jsr:@supabase/supabase-js@2';
import { safeEqual, normalizePaymentStatus, jsonResponse, type NormalizedOrderItem } from '../_shared/storeConnections.ts';

interface IncomingPayload {
  external_order_id?: string;
  customer_name?: string | null;
  customer_phone?: string | null;
  customer_email?: string | null;
  order_date?: string | null;
  payment_status?: string | null;
  items?: Array<{ sku?: string; name?: string; quantity?: number; unit_price?: number }>;
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') {
    return new Response('Method not allowed', { status: 405 });
  }

  const url = new URL(req.url);
  const connectionId = url.pathname.split('/').filter(Boolean).pop();
  const providedKey = url.searchParams.get('key');

  if (!connectionId) {
    return jsonResponse({ error: 'Missing connection id in the request path' }, 404);
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
  const supabase = createClient(supabaseUrl, serviceRoleKey);

  const { data: connection } = await supabase
    .from('store_connections')
    .select('id, platform, status')
    .eq('id', connectionId)
    .maybeSingle();

  if (!connection || connection.status !== 'connected') {
    // Never reveal whether the id exists at all.
    return jsonResponse({ error: 'Not found' }, 404);
  }

  if (connection.platform === 'generic') {
    const { data: secret } = await supabase
      .from('store_connection_secrets')
      .select('api_key')
      .eq('connection_id', connectionId)
      .maybeSingle();

    if (!providedKey || !secret?.api_key || !safeEqual(providedKey, secret.api_key)) {
      return jsonResponse({ error: 'Unauthorized' }, 401);
    }
  } else {
    // WooCommerce/Shopify signature verification lands in a later commit.
    return jsonResponse({ error: 'Platform not yet supported on this endpoint' }, 501);
  }

  const payload = (await req.json().catch(() => null)) as IncomingPayload | null;
  if (!payload || !payload.external_order_id || !Array.isArray(payload.items) || payload.items.length === 0) {
    return jsonResponse({ error: 'Malformed order payload' }, 200);
  }

  const items: NormalizedOrderItem[] = payload.items.map(item => ({
    sku: String(item.sku ?? ''),
    name: String(item.name ?? ''),
    quantity: Number(item.quantity ?? 0),
    unitPrice: Number(item.unit_price ?? 0),
  }));

  const { data: result, error } = await supabase.rpc('ingest_external_order', {
    p_connection_id: connectionId,
    p_external_order_id: payload.external_order_id,
    p_customer_name: payload.customer_name ?? null,
    p_customer_phone: payload.customer_phone ?? null,
    p_customer_email: payload.customer_email ?? null,
    p_items: items.map(i => ({ sku: i.sku, name: i.name, quantity: i.quantity, unit_price: i.unitPrice })),
    p_order_date: payload.order_date ?? new Date().toISOString(),
    p_payment_status: normalizePaymentStatus(payload.payment_status),
    p_raw_payload: payload,
  });

  if (error) {
    console.error('store-order-ingest: ingest_external_order failed', error);
    return jsonResponse({ error: 'Processing failed' }, 200);
  }

  return jsonResponse(result, 200);
});
