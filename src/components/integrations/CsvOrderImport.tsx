import React, { useRef, useState } from 'react';
import { Upload, X, Loader2, CheckCircle2, AlertTriangle } from 'lucide-react';
import toast from 'react-hot-toast';
import Modal from '../ui/Modal';
import { supabase } from '../../utils/supabase';
import {
  parseCsvOrders,
  groupCsvOrders,
  normalizeCsvPaymentStatus,
  loadInventoryForMatching,
  matchInventory,
  getOrCreateCsvConnection,
  type CsvOrderGroup,
  type InventoryLookupEntry,
} from '../../services/integrations/csvOrderImport';

interface Props {
  onClose: () => void;
  onImported: () => void;
}

interface PreviewGroup {
  group: CsvOrderGroup;
  matchedCount: number;
  totalCount: number;
  alreadyImported: boolean;
}

const CsvOrderImport: React.FC<Props> = ({ onClose, onImported }) => {
  const fileInput = useRef<HTMLInputElement>(null);
  const [loading, setLoading] = useState(false);
  const [importing, setImporting] = useState(false);
  const [groups, setGroups] = useState<CsvOrderGroup[]>([]);
  const [preview, setPreview] = useState<PreviewGroup[]>([]);
  const [inventory, setInventory] = useState<InventoryLookupEntry[]>([]);
  const [connectionId, setConnectionId] = useState<string | null>(null);
  const [result, setResult] = useState<{ created: number; needsReview: number; skipped: number } | null>(null);

  const handleFile = async (file: File) => {
    setLoading(true);
    try {
      const text = await file.text();
      const { lines } = parseCsvOrders(text);
      if (lines.length === 0) {
        toast.error('No recognizable order rows found in that file');
        return;
      }
      const parsedGroups = groupCsvOrders(lines);
      const [inv, connId] = await Promise.all([loadInventoryForMatching(), getOrCreateCsvConnection()]);
      setConnectionId(connId);
      setInventory(inv);

      const { data: existingOrders } = await supabase
        .from('external_orders')
        .select('external_order_id')
        .eq('connection_id', connId)
        .in('external_order_id', parsedGroups.map(g => g.orderId));
      const alreadyImportedIds = new Set((existingOrders ?? []).map(r => r.external_order_id));

      setGroups(parsedGroups);
      setPreview(
        parsedGroups.map(group => ({
          group,
          matchedCount: group.lines.filter(l => matchInventory(l, inv)).length,
          totalCount: group.lines.length,
          alreadyImported: alreadyImportedIds.has(group.orderId),
        }))
      );
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Could not read that file');
    } finally {
      setLoading(false);
    }
  };

  const handleImport = async () => {
    if (!connectionId) return;
    setImporting(true);
    let created = 0;
    let needsReview = 0;
    let skipped = 0;
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) throw new Error('Not authenticated');

      for (const { group, alreadyImported } of preview) {
        if (alreadyImported) {
          skipped++;
          continue;
        }

        const matchedLines = group.lines
          .map(line => ({ line, product: matchInventory(line, inventory) }))
          .filter(x => x.product);
        const unmatchedCount = group.lines.length - matchedLines.length;

        if (matchedLines.length === 0) {
          await supabase.from('external_orders').insert({
            connection_id: connectionId,
            external_order_id: group.orderId,
            status: 'needs_review',
            error_message: 'No line items matched inventory',
            raw_payload: group as any,
          });
          needsReview++;
          continue;
        }

        const saleId = crypto.randomUUID();
        const totalSelling = matchedLines.reduce((sum, x) => sum + x.line.unitPrice * x.line.quantity, 0);
        const totalBuying = matchedLines.reduce((sum, x) => sum + (x.product?.costPrice ?? 0) * x.line.quantity, 0);

        const { error: saleError } = await supabase.from('sales').insert({
          id: saleId,
          user_id: user.id,
          product_name: matchedLines.map(x => x.product!.name ?? '').join(', '),
          buying_price: totalBuying,
          selling_price: totalSelling,
          profit: totalSelling - totalBuying,
          payment_status: normalizeCsvPaymentStatus(group.paymentStatus),
          date: group.orderDate || new Date().toISOString(),
          sale_date: new Date().toISOString(),
          client_name: group.customerName || null,
          customer_phone: group.customerPhone || null,
          channel: 'website',
          store_connection_id: connectionId,
        });
        if (saleError) throw saleError;

        const { error: itemsError } = await supabase.from('sale_items').insert(
          matchedLines.map(x => ({
            id: crypto.randomUUID(),
            sale_id: saleId,
            user_id: user.id,
            product_name: x.product!.name ?? '',
            buying_price: x.product!.costPrice,
            selling_price: x.line.unitPrice,
            unit_price: x.line.unitPrice,
            quantity: x.line.quantity,
            subtotal: x.line.unitPrice * x.line.quantity,
            profit: (x.line.unitPrice - x.product!.costPrice) * x.line.quantity,
            item_type: 'goods',
          }))
        );
        if (itemsError) throw itemsError;

        await supabase.from('external_orders').insert({
          connection_id: connectionId,
          external_order_id: group.orderId,
          sale_id: saleId,
          status: unmatchedCount > 0 ? 'needs_review' : 'processed',
          error_message: unmatchedCount > 0 ? `${unmatchedCount} line item(s) skipped — no inventory match` : null,
          raw_payload: group as any,
        });
        created++;
        if (unmatchedCount > 0) needsReview++;
      }

      setResult({ created, needsReview, skipped });
      onImported();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Import failed partway through');
    } finally {
      setImporting(false);
    }
  };

  return (
    <Modal>
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={onClose}>
        <div className="max-h-[85vh] w-full max-w-lg overflow-y-auto rounded-2xl bg-white p-5 shadow-xl dark:bg-gray-800" onClick={e => e.stopPropagation()}>
          <div className="mb-4 flex items-center justify-between">
            <h3 className="text-lg font-semibold text-gray-900 dark:text-gray-100">Import orders from CSV</h3>
            <button type="button" onClick={onClose} className="rounded-lg p-1 text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-700">
              <X className="h-5 w-5" />
            </button>
          </div>

          {!result && groups.length === 0 && (
            <div className="space-y-3">
              <p className="text-sm text-gray-500">
                For any site without a webhook. Columns: <code className="rounded bg-gray-100 px-1 text-xs dark:bg-gray-700">order_id, sku, product, quantity, unit_price</code>, and optionally
                {' '}<code className="rounded bg-gray-100 px-1 text-xs dark:bg-gray-700">customer_name, customer_phone, payment_status, order_date</code>.
              </p>
              <input ref={fileInput} type="file" accept=".csv,text/csv" className="hidden" onChange={e => e.target.files?.[0] && handleFile(e.target.files[0])} />
              <button
                type="button"
                onClick={() => fileInput.current?.click()}
                disabled={loading}
                className="flex w-full items-center justify-center gap-2 rounded-xl border-2 border-dashed border-gray-300 py-8 text-sm text-gray-500 hover:border-emerald-400 hover:text-emerald-600 dark:border-gray-600"
              >
                {loading ? <Loader2 className="h-5 w-5 animate-spin" /> : <Upload className="h-5 w-5" />}
                {loading ? 'Reading file…' : 'Choose a CSV file'}
              </button>
            </div>
          )}

          {!result && groups.length > 0 && (
            <div className="space-y-3">
              <p className="text-sm text-gray-500">{preview.length} order(s) found. Rows with no inventory match land under "Needs review" instead of being skipped.</p>
              <div className="max-h-64 space-y-1 overflow-y-auto">
                {preview.map(p => (
                  <div key={p.group.orderId} className="flex items-center justify-between rounded-lg bg-gray-50 px-3 py-2 text-sm dark:bg-gray-700/50">
                    <span className="truncate">Order #{p.group.orderId}</span>
                    {p.alreadyImported ? (
                      <span className="text-xs text-gray-400">Already imported</span>
                    ) : p.matchedCount === p.totalCount ? (
                      <span className="flex items-center gap-1 text-xs text-emerald-600"><CheckCircle2 className="h-3.5 w-3.5" />{p.matchedCount}/{p.totalCount} matched</span>
                    ) : (
                      <span className="flex items-center gap-1 text-xs text-amber-600"><AlertTriangle className="h-3.5 w-3.5" />{p.matchedCount}/{p.totalCount} matched</span>
                    )}
                  </div>
                ))}
              </div>
              <button
                type="button"
                onClick={handleImport}
                disabled={importing}
                className="w-full rounded-lg bg-emerald-600 py-2.5 text-sm font-medium text-white hover:bg-emerald-700 disabled:opacity-50"
              >
                {importing ? 'Importing…' : `Import ${preview.filter(p => !p.alreadyImported).length} order(s)`}
              </button>
            </div>
          )}

          {result && (
            <div className="space-y-3 text-sm">
              <p className="flex items-center gap-2 text-emerald-700"><CheckCircle2 className="h-5 w-5" />{result.created} sale(s) created.</p>
              {result.needsReview > 0 && <p className="text-amber-600">{result.needsReview} order(s) need review — see the "Needs review" list for unmatched items.</p>}
              {result.skipped > 0 && <p className="text-gray-400">{result.skipped} order(s) skipped — already imported before.</p>}
              <button type="button" onClick={onClose} className="w-full rounded-lg bg-gray-900 py-2.5 text-sm font-medium text-white hover:bg-gray-800 dark:bg-gray-100 dark:text-gray-900">
                Done
              </button>
            </div>
          )}
        </div>
      </div>
    </Modal>
  );
};

export default CsvOrderImport;
