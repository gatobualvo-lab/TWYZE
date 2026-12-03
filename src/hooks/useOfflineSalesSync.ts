import { useCallback, useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { supabase } from '../utils/supabase';
import {
  listQueuedSales,
  removeQueuedSale,
  isNetworkError,
  type QueuedSaleRecord,
} from '../services/offline/offlineSalesQueue';

/**
 * `.upsert()` on both tables, keyed on the client-generated ids assembled
 * before the sale ever went offline — safe to retry even after a partial
 * previous attempt (e.g. the sale row landed but the app closed before
 * sale_items did). Inventory stock decrements automatically via the
 * sale_items_decrement_inventory_trg trigger on that insert, so there's
 * nothing left for this replay to do once both upserts land.
 */
async function replayOne(record: QueuedSaleRecord): Promise<boolean> {
  const { error: saleError } = await supabase.from('sales').upsert(record.saleData as never);
  if (saleError) {
    if (!isNetworkError(saleError)) {
      console.error('Failed to sync offline sale (non-network error), leaving queued for manual review:', saleError);
    }
    return false;
  }

  const { error: itemsError } = await supabase.from('sale_items').upsert(record.saleItemsData as never);
  if (itemsError) {
    if (!isNetworkError(itemsError)) {
      console.error('Failed to sync offline sale items (non-network error), leaving queued for manual review:', itemsError);
    }
    return false;
  }

  removeQueuedSale(record.saleId);
  return true;
}

export function useOfflineSalesSync(): { pendingCount: number } {
  const [pendingCount, setPendingCount] = useState(() => listQueuedSales().length);

  const sync = useCallback(async () => {
    const queue = listQueuedSales();
    if (queue.length === 0) return;

    let synced = 0;
    for (const record of queue) {
      if (await replayOne(record)) synced += 1;
    }

    setPendingCount(listQueuedSales().length);
    if (synced > 0) {
      toast.success(synced === 1 ? 'Offline sale synced' : `${synced} offline sales synced`);
    }
  }, []);

  useEffect(() => {
    sync();
    window.addEventListener('online', sync);
    return () => window.removeEventListener('online', sync);
  }, [sync]);

  return { pendingCount };
}
