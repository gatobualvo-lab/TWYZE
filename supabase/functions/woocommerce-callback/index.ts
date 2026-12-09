// Public endpoint (Verify JWT off) -- WooCommerce POSTs the approved API
// keys here after the merchant clicks "Approve" in their own WP admin.
// Never trust that body on its own (same rule as every payment webhook in
// this codebase): the posted keys are verified against the store_url
// recorded when the connection was *created*, not anything the callback
// payload claims, by calling an authenticated WooCommerce endpoint with
// them. Only a successful call flips the connection to 'connected'.
import { createClient } from 'jsr:@supabase/supabase-js@2';
import { jsonResponse } from '../_shared/storeConnections.ts';

interface WooCallbackBody {
  consumer_key?: string;
  consumer_secret?: string;
}

const PENDING_TTL_MS = 30 * 60 * 1000;

Deno.serve(async (req) => {
  if (req.method !== 'POST') return new Response('Method not allowed', { status: 405 });

  const url = new URL(req.url);
  const connectionId = url.pathname.split('/').filter(Boolean).pop();
  if (!connectionId) return jsonResponse({ error: 'Missing connection id' }, 404);

  const supabase = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);

  const { data: connection } = await supabase
    .from('store_connections')
    .select('id, platform, store_url, status, created_at')
    .eq('id', connectionId)
    .maybeSingle();

  if (!connection || connection.platform !== 'woocommerce' || connection.status !== 'pending' || !connection.store_url) {
    return jsonResponse({ error: 'Not found' }, 404);
  }
  if (Date.now() - new Date(connection.created_at).getTime() > PENDING_TTL_MS) {
    await supabase.from('store_connections').update({ status: 'error', last_error: 'Connection request expired' }).eq('id', connectionId);
    return jsonResponse({ error: 'Connection request expired' }, 410);
  }

  const body = (await req.json().catch(() => null)) as WooCallbackBody | null;
  const consumerKey = body?.consumer_key;
  const consumerSecret = body?.consumer_secret;
  if (!consumerKey || !consumerSecret) {
    return jsonResponse({ error: 'Malformed callback' }, 400);
  }

  const storeUrl = connection.store_url as string;
  const basicAuth = `Basic ${btoa(`${consumerKey}:${consumerSecret}`)}`;

  const markFailed = async (reason: string) => {
    await supabase.from('store_connections').update({ status: 'error', last_error: reason }).eq('id', connectionId);
  };

  // Verify the posted keys actually work against the store we started this connection for.
  let statusCheck: Response;
  try {
    statusCheck = await fetch(`${storeUrl}/wp-json/wc/v3/system_status`, { headers: { Authorization: basicAuth } });
  } catch {
    await markFailed('Could not reach the store to verify the connection');
    return jsonResponse({ error: 'Could not reach the store' }, 502);
  }
  if (!statusCheck.ok) {
    await markFailed('WooCommerce rejected the approved keys');
    return jsonResponse({ error: 'Verification failed' }, 401);
  }

  const webhookSecret = crypto.randomUUID();
  const { error: secretError } = await supabase.from('store_connection_secrets').upsert({
    connection_id: connectionId,
    woocommerce_consumer_key: consumerKey,
    woocommerce_consumer_secret: consumerSecret,
    woocommerce_webhook_secret: webhookSecret,
  });
  if (secretError) {
    await markFailed('Could not store the connection keys');
    return jsonResponse({ error: 'Internal error' }, 500);
  }

  // Register the order webhook on the store so new orders start flowing immediately --
  // the merchant does nothing further after approving.
  const deliveryUrl = `${Deno.env.get('SUPABASE_URL')}/functions/v1/store-order-ingest/${connectionId}`;
  try {
    const webhookRes = await fetch(`${storeUrl}/wp-json/wc/v3/webhooks`, {
      method: 'POST',
      headers: { Authorization: basicAuth, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'TrackWyze order sync',
        topic: 'order.created',
        delivery_url: deliveryUrl,
        secret: webhookSecret,
      }),
    });
    if (!webhookRes.ok) {
      await markFailed('Connected, but could not register the order webhook on the store');
      return jsonResponse({ error: 'Could not register the webhook' }, 502);
    }
  } catch {
    await markFailed('Connected, but could not register the order webhook on the store');
    return jsonResponse({ error: 'Could not register the webhook' }, 502);
  }

  await supabase.from('store_connections').update({ status: 'connected', last_error: null }).eq('id', connectionId);

  return jsonResponse({ status: 'connected' });
});
