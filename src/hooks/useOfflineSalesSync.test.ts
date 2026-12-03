import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import { enqueueSale, listQueuedSales } from '../services/offline/offlineSalesQueue';

const upsertSalesMock = vi.fn();
const upsertItemsMock = vi.fn();
const fromMock = vi.fn((table: string) => {
  if (table === 'sales') return { upsert: upsertSalesMock };
  if (table === 'sale_items') return { upsert: upsertItemsMock };
  throw new Error(`unexpected table ${table}`);
});

vi.mock('../utils/supabase', () => ({
  supabase: {
    from: (table: string) => fromMock(table),
  },
}));

const toastSuccess = vi.fn();
vi.mock('react-hot-toast', () => ({
  default: { success: (...args: unknown[]) => toastSuccess(...args) },
}));

beforeEach(() => {
  localStorage.clear();
  vi.clearAllMocks();
  upsertSalesMock.mockResolvedValue({ error: null });
  upsertItemsMock.mockResolvedValue({ error: null });
});

describe('useOfflineSalesSync', () => {
  it('replays a queued sale on mount and clears it once synced', async () => {
    enqueueSale({
      saleId: 'sale-1',
      saleData: { id: 'sale-1' },
      saleItemsData: [{ id: 'item-1', sale_id: 'sale-1' }],
    });

    const { useOfflineSalesSync } = await import('./useOfflineSalesSync');
    const { result } = renderHook(() => useOfflineSalesSync());

    await waitFor(() => expect(listQueuedSales()).toHaveLength(0));

    expect(upsertSalesMock).toHaveBeenCalledWith({ id: 'sale-1' });
    expect(upsertItemsMock).toHaveBeenCalledWith([{ id: 'item-1', sale_id: 'sale-1' }]);
    expect(toastSuccess).toHaveBeenCalledWith('Offline sale synced');
    await waitFor(() => expect(result.current.pendingCount).toBe(0));
  });

  it('leaves a still-failing replay in the queue instead of dropping it', async () => {
    upsertSalesMock.mockResolvedValue({ error: new TypeError('Failed to fetch') });
    enqueueSale({
      saleId: 'sale-3',
      saleData: { id: 'sale-3' },
      saleItemsData: [],
    });

    const { useOfflineSalesSync } = await import('./useOfflineSalesSync');
    const { result } = renderHook(() => useOfflineSalesSync());

    await waitFor(() => expect(result.current.pendingCount).toBe(1));
    expect(listQueuedSales()).toHaveLength(1);
    expect(toastSuccess).not.toHaveBeenCalled();
  });
});
