// Starts WooCommerce's own no-code API-key handoff (/wc-auth/v1/authorize):
// creates a 'pending' connection, then hands the frontend the URL to open on
// the merchant's own WooCommerce store, where they approve access in their
// own WP admin. WooCommerce posts the resulting keys to woocommerce-callback.
import { createUserClient, jsonResponse, corsHeaders } from '../_shared/storeConnections.ts';

interface Payload {
  storeUrl?: string;
  storeName?: string;
}

function normalizeStoreUrl(raw: string): string | null {
  let url = raw.trim();
  if (!url) return null;
  if (!/^https?:\/\//i.test(url)) url = `https://${url}`;
  try {
    const parsed = new URL(url);
    return parsed.origin + parsed.pathname.replace(/\/+$/, '');
  } catch {
    return null;
  }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return new Response('Method not allowed', { status: 405 });

  const userClient = createUserClient(req);
  const { data: { user } } = await userClient.auth.getUser();
  if (!user) return jsonResponse({ error: 'Not authenticated' }, 401);

  const payload = (await req.json().catch(() => ({}))) as Payload;
  const storeUrl = normalizeStoreUrl(payload.storeUrl ?? '');
  if (!storeUrl) return jsonResponse({ error: 'Enter a valid store URL' }, 400);
  const storeName = (payload.storeName ?? '').trim() || storeUrl;

  const { data: connection, error: insertError } = await userClient
    .from('store_connections')
    .insert({ platform: 'woocommerce', store_name: storeName, store_url: storeUrl, status: 'pending' })
    .select('id')
    .single();
  if (insertError || !connection) {
    return jsonResponse({ error: insertError?.message ?? 'Could not start the connection' }, 400);
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
  const appUrl = Deno.env.get('APP_URL') || 'https://app.trackwyze.com';
  const callbackUrl = `${supabaseUrl}/functions/v1/woocommerce-callback/${connection.id}`;
  const returnUrl = `${appUrl}/integrations/callback/${connection.id}`;

  const authorizeUrl = `${storeUrl}/wc-auth/v1/authorize?${new URLSearchParams({
    app_name: 'TrackWyze',
    scope: 'read_write',
    user_id: connection.id,
    return_url: returnUrl,
    callback_url: callbackUrl,
  }).toString()}`;

  return jsonResponse({ connectionId: connection.id, authorizeUrl });
});
