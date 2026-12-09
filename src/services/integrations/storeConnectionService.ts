import { supabase } from '../../utils/supabase';

export type StorePlatform = 'woocommerce' | 'shopify' | 'generic';
export type ConnectionStatus = 'pending' | 'connected' | 'disconnected' | 'error';

export interface StoreConnection {
  id: string;
  platform: StorePlatform;
  storeName: string | null;
  storeUrl: string | null;
  status: ConnectionStatus;
  lastOrderAt: string | null;
  lastError: string | null;
  createdAt: string;
}

export interface ExternalOrder {
  id: string;
  connectionId: string;
  externalOrderId: string;
  saleId: string | null;
  status: 'pending' | 'processed' | 'failed' | 'needs_review' | 'ignored';
  errorMessage: string | null;
  rawPayload: Record<string, unknown> | null;
  createdAt: string;
}

/** Reads the { error } body of a failed Edge Function call (same pattern as paymentService.ts). */
async function readFunctionError(error: unknown): Promise<string> {
  const context = (error as { context?: Response }).context;
  if (context && typeof context.json === 'function') {
    try {
      const body = await context.clone().json();
      if (body?.error) return body.error as string;
    } catch {
      // not JSON — fall through
    }
  }
  return (error as { message?: string })?.message || 'Something went wrong';
}

export async function listConnections(): Promise<StoreConnection[]> {
  const { data, error } = await supabase
    .from('store_connections')
    .select('id, platform, store_name, store_url, status, last_order_at, last_error, created_at')
    .order('created_at', { ascending: false });
  if (error) throw new Error(error.message);
  return (data ?? []).map(row => ({
    id: row.id,
    platform: row.platform as StorePlatform,
    storeName: row.store_name,
    storeUrl: row.store_url,
    status: row.status as ConnectionStatus,
    lastOrderAt: row.last_order_at,
    lastError: row.last_error,
    createdAt: row.created_at,
  }));
}

export async function countOrdersNeedingReview(): Promise<number> {
  const { count, error } = await supabase
    .from('external_orders')
    .select('id', { count: 'exact', head: true })
    .eq('status', 'needs_review');
  if (error) throw new Error(error.message);
  return count ?? 0;
}

export async function listOrdersNeedingReview(): Promise<Array<ExternalOrder & { connectionName: string | null }>> {
  const { data, error } = await supabase
    .from('external_orders')
    .select('id, connection_id, external_order_id, sale_id, status, error_message, raw_payload, created_at, store_connections(store_name)')
    .eq('status', 'needs_review')
    .order('created_at', { ascending: false });
  if (error) throw new Error(error.message);
  return (data ?? []).map((row: Record<string, any>) => ({
    id: row.id,
    connectionId: row.connection_id,
    externalOrderId: row.external_order_id,
    saleId: row.sale_id,
    status: row.status,
    errorMessage: row.error_message,
    rawPayload: row.raw_payload,
    createdAt: row.created_at,
    connectionName: row.store_connections?.store_name ?? null,
  }));
}

export async function ignoreExternalOrder(orderId: string): Promise<void> {
  const { error } = await supabase.from('external_orders').update({ status: 'ignored' }).eq('id', orderId);
  if (error) throw new Error(error.message);
}

export async function linkExternalOrderToSale(orderId: string, saleId: string): Promise<void> {
  const { error } = await supabase.from('external_orders').update({ status: 'processed', sale_id: saleId }).eq('id', orderId);
  if (error) throw new Error(error.message);
}

export interface GenericConnectResult {
  connectionId: string;
  apiKey: string;
  webhookUrl: string;
}

export async function connectGenericStore(storeName: string): Promise<GenericConnectResult> {
  const { data, error } = await supabase.functions.invoke('store-connect-generic', { body: { storeName } });
  if (error) throw new Error(await readFunctionError(error));
  if (data?.error) throw new Error(data.error);
  return { connectionId: data.connectionId, apiKey: data.apiKey, webhookUrl: data.webhookUrl };
}

export async function startWooCommerceConnect(storeUrl: string, storeName: string): Promise<{ connectionId: string; authorizeUrl: string }> {
  const { data, error } = await supabase.functions.invoke('store-connect-woocommerce', { body: { storeUrl, storeName } });
  if (error) throw new Error(await readFunctionError(error));
  if (data?.error) throw new Error(data.error);
  return { connectionId: data.connectionId, authorizeUrl: data.authorizeUrl };
}

export async function disconnectStore(connectionId: string): Promise<void> {
  const { data, error } = await supabase.functions.invoke('store-disconnect', { body: { connectionId } });
  if (error) throw new Error(await readFunctionError(error));
  if (data?.error) throw new Error(data.error);
}

export async function getConnectionStatus(connectionId: string): Promise<ConnectionStatus | null> {
  const { data, error } = await supabase.from('store_connections').select('status').eq('id', connectionId).maybeSingle();
  if (error) throw new Error(error.message);
  return (data?.status as ConnectionStatus) ?? null;
}
