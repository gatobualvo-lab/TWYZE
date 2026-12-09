// Public webhook — any connected store posts an order here, so there's no
// user JWT to trust (deploy with Verify JWT off). One URL per connection:
// /functions/v1/store-order-ingest/{connection_id}.
//
// Platforms supported today: 'generic' (any site that can send a webhook --
// Zapier/Make, a custom site, CSV-adjacent scripts), authenticated via a
// `?key=` query param checked against that connection's own api_key with a
// constant-time compare; and 'woocommerce', authenticated via WooCommerce's
// own X-WC-Webhook-Signature HMAC header, registered automatically by
// woocommerce-callback once the merchant approves the connection. Shopify
// signature verification lands once its connect flow exists -- until then,
// a 'shopify' connection simply isn't reachable through this endpoint yet.
//
// Always returns 200 once the connection/key check passes, even on
// business-logic failures (unmatched SKU, bad payload shape) — same rule
// as every other webhook in this codebase: a non-200 makes senders retry
// indefinitely, and retries can't fix "this SKU doesn't exist".
import { createClient } from 'jsr:@supabase/supabase-js@2';
import {
  safeEqual,
  normalizePaymentStatus,
  jsonResponse,
  verifyWooCommerceSignature,
  normalizeWooCommerceOrder,
  type NormalizedOrderItem,
} from '../_shared/storeConnections.ts';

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

  // Read the raw body once, before any JSON parsing -- WooCommerce's HMAC
  // must be computed over the exact bytes it signed.
  const rawBody = await req.text();

  let externalOrderId: string;
  let customerName: string | null;
  let customerPhone: string | null;
  let customerEmail: string | null;
  let orderDate: string;
  let paymentStatus: string;
  let items: NormalizedOrderItem[];
  let rawPayload: unknown;

  if (connection.platform === 'generic') {
    const { data: secret } = await supabase
      .from('store_connection_secrets')
      .select('api_key')
      .eq('connection_id', connectionId)
      .maybeSingle();

    if (!providedKey || !secret?.api_key || !safeEqual(providedKey, secret.api_key)) {
      return jsonResponse({ error: 'Unauthorized' }, 401);
    }

    const payload = (JSON.parse(rawBody || 'null') as IncomingPayload | null) ?? null;
    if (!payload || !payload.external_order_id || !Array.isArray(payload.items) || payload.items.length === 0) {
      return jsonResponse({ error: 'Malformed order payload' }, 200);
    }
    externalOrderId = payload.external_order_id;
    customerName = payload.customer_name ?? null;
    customerPhone = payload.customer_phone ?? null;
    customerEmail = payload.customer_email ?? null;
    orderDate = payload.order_date ?? new Date().toISOString();
    paymentStatus = normalizePaymentStatus(payload.payment_status);
    items = payload.items.map(item => ({
      sku: String(item.sku ?? ''),
      name: String(item.name ?? ''),
      quantity: Number(item.quantity ?? 0),
      unitPrice: Number(item.unit_price ?? 0),
    }));
    rawPayload = payload;
  } else if (connection.platform === 'woocommerce') {
    const { data: secret } = await supabase
      .from('store_connection_secrets')
      .select('woocommerce_webhook_secret')
      .eq('connection_id', connectionId)
      .maybeSingle();

    const signature = req.headers.get('X-WC-Webhook-Signature');
    if (!secret?.woocommerce_webhook_secret || !(await verifyWooCommerceSignature(rawBody, signature, secret.woocommerce_webhook_secret))) {
      return jsonResponse({ error: 'Unauthorized' }, 401);
    }

    const parsed = JSON.parse(rawBody || 'null');
    const normalized = normalizeWooCommerceOrder(parsed ?? {});
    if (!normalized) {
      // WooCommerce's own "ping" delivery right after the webhook is registered -- not an order.
      return jsonResponse({ status: 'ignored' }, 200);
    }
    externalOrderId = normalized.externalOrderId;
    customerName = normalized.customerName;
    customerPhone = normalized.customerPhone;
    customerEmail = normalized.customerEmail;
    orderDate = normalized.orderDate;
    paymentStatus = normalizePaymentStatus(normalized.paymentStatus);
    items = normalized.items.map(item => ({ sku: item.sku, name: item.name, quantity: item.quantity, unitPrice: item.unit_price }));
    rawPayload = parsed;
  } else {
    // Shopify signature verification lands once its connect flow exists.
    return jsonResponse({ error: 'Platform not yet supported on this endpoint' }, 501);
  }

  const { data: result, error } = await supabase.rpc('ingest_external_order', {
    p_connection_id: connectionId,
    p_external_order_id: externalOrderId,
    p_customer_name: customerName,
    p_customer_phone: customerPhone,
    p_customer_email: customerEmail,
    p_items: items.map(i => ({ sku: i.sku, name: i.name, quantity: i.quantity, unit_price: i.unitPrice })),
    p_order_date: orderDate,
    p_payment_status: paymentStatus,
    p_raw_payload: rawPayload,
  });

  if (error) {
    console.error('store-order-ingest: ingest_external_order failed', error);
    return jsonResponse({ error: 'Processing failed' }, 200);
  }

  return jsonResponse(result, 200);
});
