// Creates a 'generic' store connection: works with anything that can send a
// webhook (Zapier's "Webhooks by Zapier" action for Wix/Squarespace/etc., a
// custom site, a script). No OAuth, no remote verification -- it's
// connected the instant it's created, authenticated by a per-connection API
// key the caller pastes into whatever is sending the orders.
import { createClient } from 'jsr:@supabase/supabase-js@2';
import { createUserClient, randomApiKey, jsonResponse, corsHeaders } from '../_shared/storeConnections.ts';

interface Payload {
  storeName?: string;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return new Response('Method not allowed', { status: 405 });

  const userClient = createUserClient(req);
  const { data: { user } } = await userClient.auth.getUser();
  if (!user) return jsonResponse({ error: 'Not authenticated' }, 401);

  const payload = (await req.json().catch(() => ({}))) as Payload;
  const storeName = (payload.storeName ?? '').trim() || 'My website';

  // Insert as the caller -- RLS + stamp_business_owner resolve ownership
  // exactly as if this came from their own browser.
  const { data: connection, error: insertError } = await userClient
    .from('store_connections')
    .insert({ platform: 'generic', store_name: storeName, status: 'connected' })
    .select('id')
    .single();
  if (insertError || !connection) {
    return jsonResponse({ error: insertError?.message ?? 'Could not create the connection' }, 400);
  }

  const apiKey = randomApiKey();
  const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
  const serviceClient = createClient(supabaseUrl, serviceRoleKey);

  const { error: secretError } = await serviceClient
    .from('store_connection_secrets')
    .insert({ connection_id: connection.id, api_key: apiKey });
  if (secretError) {
    // Roll back the now-unusable connection rather than leaving a keyless one behind.
    await userClient.from('store_connections').delete().eq('id', connection.id);
    return jsonResponse({ error: 'Could not generate an API key' }, 500);
  }

  return jsonResponse({
    connectionId: connection.id,
    apiKey,
    webhookUrl: `${supabaseUrl}/functions/v1/store-order-ingest/${connection.id}`,
  });
});
