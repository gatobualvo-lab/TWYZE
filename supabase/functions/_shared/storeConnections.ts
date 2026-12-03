// Shared by the ecommerce order-sync functions (store-order-ingest and,
// later, the WooCommerce/Shopify connect+callback functions).

export { safeEqual } from './mpesa.ts';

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
    headers: { 'Content-Type': 'application/json' },
  });
}
