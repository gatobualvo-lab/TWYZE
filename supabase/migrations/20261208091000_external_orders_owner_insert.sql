/*
  # Let the owner insert external_orders rows directly

  The CSV import tool (a manual, human-reviewed fallback for sites with no
  webhook support) runs entirely as the signed-in owner -- there is no
  service-role Edge Function in that path to write the dedup/audit row the
  way ingest_external_order() does for webhook-driven orders. Without an
  INSERT policy, that insert is silently rejected (external_orders is
  FORCE ROW LEVEL SECURITY with no INSERT policy for `authenticated` at
  all). Scoped the same way as the existing SELECT/UPDATE policies: only
  into a connection the caller actually owns.
*/

DROP POLICY IF EXISTS "external_orders_insert" ON public.external_orders;
CREATE POLICY "external_orders_insert" ON public.external_orders FOR INSERT TO authenticated
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.store_connections sc
      WHERE sc.id = external_orders.connection_id
        AND sc.user_id = public.get_business_owner_id()
        AND auth.uid() = public.get_business_owner_id()
    )
  );
