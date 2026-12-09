/*
  Restock history — an audit trail for the Restock action added to
  Inventory. Each row is one "add stock" event: how many units came in,
  at what cost price, and the stock level before/after, so an owner can
  see when a product was restocked and at what price over time.
*/

CREATE TABLE IF NOT EXISTS public.inventory_restocks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  entered_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  inventory_item_id uuid NOT NULL REFERENCES public.inventory_items(id) ON DELETE CASCADE,
  quantity numeric NOT NULL CHECK (quantity > 0),
  cost_price numeric,
  previous_stock numeric NOT NULL,
  new_stock numeric NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_inventory_restocks_item_id ON public.inventory_restocks(inventory_item_id);
CREATE INDEX IF NOT EXISTS idx_inventory_restocks_user_id ON public.inventory_restocks(user_id);

ALTER TABLE public.inventory_restocks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.inventory_restocks FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "inventory_restocks_select" ON public.inventory_restocks;
CREATE POLICY "inventory_restocks_select" ON public.inventory_restocks FOR SELECT TO authenticated
  USING (user_id = public.get_business_owner_id() AND public.has_permission('inventory')
         AND (NOT public.restricts_to_own_records() OR entered_by = auth.uid()));

DROP POLICY IF EXISTS "inventory_restocks_insert" ON public.inventory_restocks;
CREATE POLICY "inventory_restocks_insert" ON public.inventory_restocks FOR INSERT TO authenticated
  WITH CHECK (public.has_permission('inventory'));

DROP POLICY IF EXISTS "inventory_restocks_delete" ON public.inventory_restocks;
CREATE POLICY "inventory_restocks_delete" ON public.inventory_restocks FOR DELETE TO authenticated
  USING (user_id = public.get_business_owner_id() AND auth.uid() = public.get_business_owner_id());

DROP TRIGGER IF EXISTS trg_stamp_business_owner_inventory_restocks ON public.inventory_restocks;
CREATE TRIGGER trg_stamp_business_owner_inventory_restocks BEFORE INSERT ON public.inventory_restocks
  FOR EACH ROW EXECUTE FUNCTION public.stamp_business_owner();

NOTIFY pgrst, 'reload schema';
