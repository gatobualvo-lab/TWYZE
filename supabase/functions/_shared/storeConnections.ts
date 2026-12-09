// Shared by the ecommerce order-sync functions (store-order-ingest and the
// WooCommerce connect+callback functions).

import { createClient } from 'jsr:@supabase/supabase-js@2';
import { corsHeaders } from './cors.ts';

export { safeEqual } from './mpesa.ts';
import { safeEqual } from './mpesa.ts';
export { corsHeaders } from './cors.ts';

/** A client that acts as the signed-in caller (forwards their Authorization
 * header), so inserts/selects go through RLS exactly as if their own
 * browser had made them -- used by the JWT-authenticated connect functions
 * instead of a service-role client, so store_connections' own owner-check
 * trigger and policies do the ownership work with no special-casing here. */
export function createUserClient(req: Request) {
  const authHeader = req.headers.get('Authorization') ?? '';
  return createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, {
    global: { headers: { Authorization: authHeader } },
  });
}

/** A fresh, random per-connection API key for the generic webhook auth. */
export function randomApiKey(): string {
  const bytes = new Uint8Array(24);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
}

/** WooCommerce signs each webhook delivery with base64(HMAC-SHA256(rawBody, secret)) in the
 * X-WC-Webhook-Signature header. Must be checked against the exact raw bytes the request carried,
 * before the body is parsed as JSON. */
export async function verifyWooCommerceSignature(rawBody: string, signatureHeader: string | null, secret: string): Promise<boolean> {
  if (!signatureHeader || !secret) return false;
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const mac = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(rawBody));
  const computed = btoa(String.fromCharCode(...new Uint8Array(mac)));
  return safeEqual(computed, signatureHeader);
}

interface WooCommerceOrderPayload {
  id?: number | string;
  status?: string;
  date_created?: string;
  billing?: { first_name?: string; last_name?: string; phone?: string; email?: string };
  line_items?: Array<{ sku?: string; name?: string; quantity?: number; price?: number | string }>;
}

/** Normalizes a WooCommerce order webhook body into the same shape store-order-ingest already
 * builds for the generic platform. Returns null for a payload that isn't an order at all (WooCommerce
 * sends an empty/placeholder body as a "ping" right after a webhook is registered). */
export function normalizeWooCommerceOrder(payload: WooCommerceOrderPayload): {
  externalOrderId: string;
  customerName: string | null;
  customerPhone: string | null;
  customerEmail: string | null;
  items: Array<{ sku: string; name: string; quantity: number; unit_price: number }>;
  orderDate: string;
  paymentStatus: string | null;
} | null {
  if (!payload?.id || !Array.isArray(payload.line_items) || payload.line_items.length === 0) return null;
  const billing = payload.billing ?? {};
  const customerName = [billing.first_name, billing.last_name].filter(Boolean).join(' ').trim() || null;
  return {
    externalOrderId: String(payload.id),
    customerName,
    customerPhone: billing.phone ?? null,
    customerEmail: billing.email ?? null,
    items: payload.line_items.map(i => ({
      sku: String(i.sku ?? ''),
      name: String(i.name ?? ''),
      quantity: Number(i.quantity ?? 0),
      unit_price: Number(i.price ?? 0),
    })),
    orderDate: payload.date_created ?? new Date().toISOString(),
    paymentStatus: payload.status ?? null,
  };
}

/** One line item after the caller (webhook handler) has normalized it from
 * whatever shape the originating platform sent. */
export interface NormalizedOrderItem {
  sku: string;
  name: string;
  quantity: number;
  unitPrice: number;
}

export interface NormalizedOrder {
  externalOrderId: string;
  customerName: string | null;
  customerPhone: string | null;
  customerEmail: string | null;
  items: NormalizedOrderItem[];
  orderDate: string; // ISO timestamp
  paymentStatus: 'Paid' | 'Unpaid';
}

/** Maps a platform's own payment-status vocabulary to TrackWyze's exact,
 * capitalized 'Paid'/'Unpaid' strings -- every revenue report keys off
 * that exact capitalization, so this must never be left to a silent
 * default. */
export function normalizePaymentStatus(raw: string | null | undefined): 'Paid' | 'Unpaid' {
  const value = (raw ?? '').toLowerCase();
  const paidValues = ['paid', 'completed', 'processing', 'succeeded', 'success'];
  return paidValues.includes(value) ? 'Paid' : 'Unpaid';
}

export function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}
