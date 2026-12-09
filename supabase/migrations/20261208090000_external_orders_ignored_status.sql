/*
  # Let a reconciled order be dismissed

  The order reconciliation UI needs a terminal state for a needs_review row
  the owner decided not to act on (a test order, a duplicate they already
  entered by hand, etc.) that is distinct from 'processed' (which always
  carries a real sale_id). Widens external_orders.status to also allow
  'ignored'. Resolving a needs_review row into a real sale still just sets
  status='processed' + sale_id directly (see ingest_external_order's header
  comment on the dedup table) -- this migration only adds the dismiss path.
*/

ALTER TABLE public.external_orders DROP CONSTRAINT IF EXISTS external_orders_status_check;
ALTER TABLE public.external_orders ADD CONSTRAINT external_orders_status_check
  CHECK (status IN ('pending', 'processed', 'failed', 'needs_review', 'ignored'));
