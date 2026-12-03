// Offline queue for the sale-recording flow only (see plan: Offline Sale
// Recording). A shopkeeper's connection can drop mid-sale — this lets the
// sale be captured locally and replayed once the connection returns,
// instead of the data being lost. Deliberately scoped to sales; the app has
// no shared data-access layer, so generalizing this to every write path
// would be a much larger undertaking than what was actually asked for.

import { isNetworkError } from './networkError';
export { isNetworkError };

const STORAGE_KEY = 'trackwyze_offline_sales_queue';

export interface QueuedSaleRecord {
  saleId: string;
  saleData: Record<string, unknown>;
  saleItemsData: Record<string, unknown>[];
  queuedAt: string;
}

function readQueue(): QueuedSaleRecord[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    // Corrupted/unparseable value shouldn't crash the app — treat as empty.
    return [];
  }
}

function writeQueue(queue: QueuedSaleRecord[]): void {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(queue));
}

export function listQueuedSales(): QueuedSaleRecord[] {
  return readQueue();
}

export function enqueueSale(record: Omit<QueuedSaleRecord, 'queuedAt'>): void {
  const queue = readQueue();
  queue.push({ ...record, queuedAt: new Date().toISOString() });
  writeQueue(queue);
}

export function removeQueuedSale(saleId: string): void {
  writeQueue(readQueue().filter(r => r.saleId !== saleId));
}
