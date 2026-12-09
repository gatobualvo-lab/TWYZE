import React, { useCallback, useEffect, useState } from 'react';
import { Plug, Plus, FileSpreadsheet, AlertTriangle } from 'lucide-react';
import toast from 'react-hot-toast';
import StoreConnectionCard from './StoreConnectionCard';
import AddStoreFlow from './AddStoreFlow';
import CsvOrderImport from './CsvOrderImport';
import OrderReconciliation from './OrderReconciliation';
import {
  listConnections,
  countOrdersNeedingReview,
  disconnectStore,
  type StoreConnection,
} from '../../services/integrations/storeConnectionService';

const IntegrationsSettings: React.FC = () => {
  const [connections, setConnections] = useState<StoreConnection[]>([]);
  const [loading, setLoading] = useState(true);
  const [needsReviewCount, setNeedsReviewCount] = useState(0);
  const [showAddStore, setShowAddStore] = useState(false);
  const [showCsvImport, setShowCsvImport] = useState(false);
  const [showReconciliation, setShowReconciliation] = useState(false);
  const [disconnectingId, setDisconnectingId] = useState<string | null>(null);
  const [confirmDisconnect, setConfirmDisconnect] = useState<StoreConnection | null>(null);

  const refresh = useCallback(async () => {
    try {
      const [conns, reviewCount] = await Promise.all([listConnections(), countOrdersNeedingReview()]);
      setConnections(conns);
      setNeedsReviewCount(reviewCount);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Could not load your connected stores');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const handleDisconnect = async () => {
    if (!confirmDisconnect) return;
    setDisconnectingId(confirmDisconnect.id);
    try {
      await disconnectStore(confirmDisconnect.id);
      toast.success('Store disconnected');
      setConfirmDisconnect(null);
      refresh();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Could not disconnect that store');
    } finally {
      setDisconnectingId(null);
    }
  };

  return (
    <div className="mx-auto max-w-3xl space-y-6 p-4 sm:p-6">
      <div className="flex items-center gap-3">
        <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-100 dark:bg-emerald-900/30">
          <Plug className="h-5 w-5 text-emerald-600" />
        </div>
        <div>
          <h2 className="text-lg font-semibold text-gray-900 dark:text-gray-100">Integrations</h2>
          <p className="text-sm text-gray-500 dark:text-gray-400">Connect your website so new orders become TrackWyze sales automatically.</p>
        </div>
      </div>

      {needsReviewCount > 0 && (
        <button
          type="button"
          onClick={() => setShowReconciliation(v => !v)}
          className="flex w-full items-center justify-between rounded-xl border border-amber-200 bg-amber-50 p-3 text-left text-sm font-medium text-amber-700 hover:bg-amber-100 dark:border-amber-800 dark:bg-amber-900/20 dark:text-amber-400"
        >
          <span className="flex items-center gap-2"><AlertTriangle className="h-4 w-4" />{needsReviewCount} order{needsReviewCount === 1 ? '' : 's'} need review</span>
          <span className="text-xs underline">{showReconciliation ? 'Hide' : 'Review now'}</span>
        </button>
      )}

      {showReconciliation && <OrderReconciliation />}

      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => setShowAddStore(true)}
          className="flex items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-700"
        >
          <Plus className="h-4 w-4" /> Add a store
        </button>
        <button
          type="button"
          onClick={() => setShowCsvImport(true)}
          className="flex items-center gap-1.5 rounded-lg border border-gray-200 px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50 dark:border-gray-600 dark:text-gray-200 dark:hover:bg-gray-700"
        >
          <FileSpreadsheet className="h-4 w-4" /> Import CSV
        </button>
      </div>

      <div className="space-y-2">
        {loading ? (
          <p className="text-sm text-gray-400">Loading…</p>
        ) : connections.length === 0 ? (
          <div className="rounded-xl border border-dashed border-gray-300 p-8 text-center text-sm text-gray-400 dark:border-gray-600">
            No stores connected yet. Add one above — WooCommerce connects in one click, and anything else (Shopify, Wix, Squarespace, a custom site) works through a webhook URL.
          </div>
        ) : (
          connections.map(connection => (
            <StoreConnectionCard
              key={connection.id}
              connection={connection}
              onDisconnect={setConfirmDisconnect}
              disconnecting={disconnectingId === connection.id}
            />
          ))
        )}
      </div>

      {showAddStore && (
        <AddStoreFlow
          onClose={() => setShowAddStore(false)}
          onConnected={refresh}
        />
      )}

      {showCsvImport && (
        <CsvOrderImport
          onClose={() => {
            setShowCsvImport(false);
            refresh();
          }}
          onImported={refresh}
        />
      )}

      {confirmDisconnect && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={() => setConfirmDisconnect(null)}>
          <div className="w-full max-w-sm rounded-2xl bg-white p-5 shadow-xl dark:bg-gray-800" onClick={e => e.stopPropagation()}>
            <h3 className="mb-2 text-base font-semibold text-gray-900 dark:text-gray-100">Disconnect {confirmDisconnect.storeName || 'this store'}?</h3>
            <p className="mb-4 text-sm text-gray-500 dark:text-gray-400">New orders from this store will stop syncing. Sales already created won't be removed.</p>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setConfirmDisconnect(null)} className="rounded-lg px-4 py-2 text-sm text-gray-600 hover:bg-gray-100 dark:text-gray-300 dark:hover:bg-gray-700">
                Cancel
              </button>
              <button
                type="button"
                onClick={handleDisconnect}
                disabled={disconnectingId === confirmDisconnect.id}
                className="rounded-lg bg-red-600 px-4 py-2 text-sm font-medium text-white hover:bg-red-700 disabled:opacity-50"
              >
                Disconnect
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default IntegrationsSettings;
