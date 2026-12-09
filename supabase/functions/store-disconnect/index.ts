// Best-effort removes the remote webhook registration (WooCommerce only,
// for now), then deletes the connection row itself (which cascades its
// secrets). The delete happens as the caller, not the service role, so RLS
// is the only thing that decides whether they're allowed to remove it.
import { createClient } from 'jsr:@supabase/supabase-js@2';
import { createUserClient, jsonResponse, corsHeaders } from '../_shared/storeConnections.ts';

interface Payload {
  connectionId?: string;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return new Response('Method not allowed', { status: 405 });

  const userClient = createUserClient(req);
  const { data: { user } } = await userClient.auth.getUser();
  if (!user) return jsonResponse({ error: 'Not authenticated' }, 401);

  const payload = (await req.json().catch(() => ({}))) as Payload;
  const connectionId = payload.connectionId;
  if (!connectionId) return jsonResponse({ error: 'Missing connectionId' }, 400);

  const { data: connection } = await userClient
    .from('store_connections')
    .select('id, platform, store_url')
    .eq('id', connectionId)
    .maybeSingle();
  if (!connection) return jsonResponse({ error: 'Not found' }, 404);

  if (connection.platform === 'woocommerce' && connection.store_url) {
    const serviceClient = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
    const { data: secret } = await serviceClient
      .from('store_connection_secrets')
      .select('woocommerce_consumer_key, woocommerce_consumer_secret')
      .eq('connection_id', connectionId)
      .maybeSingle();
    if (secret?.woocommerce_consumer_key && secret?.woocommerce_consumer_secret) {
      try {
        const basicAuth = `Basic ${btoa(`${secret.woocommerce_consumer_key}:${secret.woocommerce_consumer_secret}`)}`;
        const listRes = await fetch(`${connection.store_url}/wp-json/wc/v3/webhooks?search=TrackWyze`, { headers: { Authorization: basicAuth } });
        const hooks = listRes.ok ? await listRes.json().catch(() => []) : [];
        for (const hook of Array.isArray(hooks) ? hooks : []) {
          if (hook?.id) await fetch(`${connection.store_url}/wp-json/wc/v3/webhooks/${hook.id}?force=true`, { method: 'DELETE', headers: { Authorization: basicAuth } }).catch(() => null);
        }
      } catch {
        // Best effort -- the store side is cleaned up manually if this fails; we still disconnect locally.
      }
    }
  }

  const { error: deleteError } = await userClient.from('store_connections').delete().eq('id', connectionId);
  if (deleteError) return jsonResponse({ error: deleteError.message }, 400);

  return jsonResponse({ status: 'disconnected' });
});
