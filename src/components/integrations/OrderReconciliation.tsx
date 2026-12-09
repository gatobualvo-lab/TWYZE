import React, { useEffect, useState } from 'react';
import { AlertTriangle, Check, X as XIcon, Loader2 } from 'lucide-react';
import toast from 'react-hot-toast';
import { supabase } from '../../utils/supabase';
import ProductSelector from '../ProductSelector';
import {
  listOrdersNeedingReview,
  ignoreExternalOrder,
  linkExternalOrderToSale,
  type ExternalOrder,
} from '../../services/integrations/storeConnectionService';

interface RawLine {
  sku: string;
  name: string;
  quantity: number;
  unitPrice: number;
}

interface RawOrder {
  customerName: string | null;
  customerPhone: string | null;
  lines: RawLine[];
}

/** The two platforms this reads from shape their raw payload differently
 * (generic's own flat shape vs. WooCommerce's native order JSON) — this is
 * display/mapping only, not re-validation, so it's forgiving about missing fields. */
function extractRawOrder(raw: Record<string, unknown> | null): RawOrder {
  if (!raw) return { customerName: null, customerPhone: null, lines: [] };
  if (Array.isArray(raw.items)) {
    return {
      customerName: (raw.customer_name as string) ?? null,
      customerPhone: (raw.customer_phone as string) ?? null,
      lines: (raw.items as any[]).map(i => ({ sku: String(i.sku ?? ''), name: String(i.name ?? ''), quantity: Number(i.quantity ?? 1), unitPrice: Number(i.unit_price ?? 0) })),
    };
  }
  if (Array.isArray(raw.line_items)) {
    const billing = (raw.billing as Record<string, unknown>) ?? {};
    const name = [billing.first_name, billing.last_name].filter(Boolean).join(' ').trim();
    return {
      customerName: name || null,
      customerPhone: (billing.phone as string) ?? null,
      lines: (raw.line_items as any[]).map(i => ({ sku: String(i.sku ?? ''), name: String(i.name ?? ''), quantity: Number(i.quantity ?? 1), unitPrice: Number(i.price ?? 0) })),
    };
  }
  return { customerName: null, customerPhone: null, lines: [] };
}

interface MappedLine extends RawLine {
  mappedProduct: string;
  costPrice: number;
}

const OrderRow: React.FC<{ order: ExternalOrder & { connectionName: string | null }; onResolved: (id: string) => void }> = ({ order, onResolved }) => {
  const raw = extractRawOrder(order.rawPayload);
  const [lines, setLines] = useState<MappedLine[]>(raw.lines.map(l => ({ ...l, mappedProduct: '', costPrice: 0 })));
  const [saving, setSaving] = useState(false);
  const [ignoring, setIgnoring] = useState(false);

  const allMapped = lines.length > 0 && lines.every(l => l.mappedProduct.trim());

  const handleIgnore = async () => {
    setIgnoring(true);
    try {
      await ignoreExternalOrder(order.id);
      onResolved(order.id);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Could not dismiss this order');
    } finally {
      setIgnoring(false);
    }
  };

  const handleCreateSale = async () => {
    if (!allMapped) {
      toast.error('Map every line to a product first');
      return;
    }
    setSaving(true);
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) throw new Error('You must be logged in');

      const saleId = crypto.randomUUID();
      const totalSelling = lines.reduce((sum, l) => sum + l.unitPrice * l.quantity, 0);
      const totalBuying = lines.reduce((sum, l) => sum + l.costPrice * l.quantity, 0);

      let customerId: string | null = null;
      if (raw.customerName?.trim()) {
        const { data: existing } = await supabase
          .from('customers')
          .select('id')
          .eq('user_id', user.id)
          .ilike('name', raw.customerName.trim())
          .maybeSingle();
        if (existing) {
          customerId = existing.id;
        } else {
          const { data: created } = await supabase
            .from('customers')
            .insert({ user_id: user.id, name: raw.customerName.trim(), phone: raw.customerPhone })
            .select('id')
            .maybeSingle();
          customerId = created?.id ?? null;
        }
      }

      const { error: saleError } = await supabase.from('sales').insert({
        id: saleId,
        user_id: user.id,
        product_name: lines.map(l => l.mappedProduct).join(', '),
        buying_price: totalBuying,
        selling_price: totalSelling,
        profit: totalSelling - totalBuying,
        payment_status: 'Paid',
        date: order.createdAt,
        sale_date: new Date().toISOString(),
        client_name: raw.customerName,
        customer_id: customerId,
        customer_phone: raw.customerPhone,
        channel: 'website',
        store_connection_id: order.connectionId,
      });
      if (saleError) throw saleError;

      // Inventory for goods items decrements automatically via the
      // sale_items_decrement_inventory_trg trigger on this insert.
      const { error: itemsError } = await supabase.from('sale_items').insert(
        lines.map(l => ({
          id: crypto.randomUUID(),
          sale_id: saleId,
          user_id: user.id,
          product_name: l.mappedProduct,
          buying_price: l.costPrice,
          selling_price: l.unitPrice,
          unit_price: l.unitPrice,
          quantity: l.quantity,
          subtotal: l.unitPrice * l.quantity,
          profit: (l.unitPrice - l.costPrice) * l.quantity,
          item_type: 'goods',
        }))
      );
      if (itemsError) throw itemsError;

      await linkExternalOrderToSale(order.id, saleId);
      toast.success('Sale created');
      onResolved(order.id);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Could not create the sale');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="rounded-xl border border-amber-200 bg-amber-50/60 p-4 dark:border-amber-800 dark:bg-amber-900/10">
      <div className="mb-2 flex items-center justify-between">
        <div>
          <p className="text-sm font-medium text-gray-900 dark:text-gray-100">Order #{order.externalOrderId}{order.connectionName ? ` · ${order.connectionName}` : ''}</p>
          <p className="flex items-center gap-1 text-xs text-amber-700 dark:text-amber-400"><AlertTriangle className="h-3.5 w-3.5" />{order.errorMessage || 'Unmatched product(s)'}</p>
        </div>
        <span className="text-xs text-gray-400">{new Date(order.createdAt).toLocaleString()}</span>
      </div>

      {raw.customerName && <p className="mb-2 text-xs text-gray-500">Customer: {raw.customerName}{raw.customerPhone ? ` · ${raw.customerPhone}` : ''}</p>}

      <div className="space-y-2">
        {lines.map((line, i) => (
          <div key={i} className="grid grid-cols-1 gap-2 rounded-lg bg-white p-2 dark:bg-gray-800 sm:grid-cols-[1fr_auto_auto]">
            <div>
              <p className="mb-1 text-xs text-gray-400">{line.name || line.sku || 'Unnamed item'} (SKU: {line.sku || '—'}) → match to:</p>
              <ProductSelector
                value={line.mappedProduct}
                onChange={value => setLines(ls => ls.map((l, j) => (j === i ? { ...l, mappedProduct: value } : l)))}
                onProductSelect={product =>
                  setLines(ls => ls.map((l, j) => (j === i ? { ...l, mappedProduct: product.name, costPrice: product.buying_price, unitPrice: l.unitPrice || product.price || 0 } : l)))
                }
              />
            </div>
            <div className="flex items-center gap-1">
              <label className="text-xs text-gray-400">Qty</label>
              <input
                type="number"
                min={1}
                value={line.quantity}
                onChange={e => setLines(ls => ls.map((l, j) => (j === i ? { ...l, quantity: Number(e.target.value) || 1 } : l)))}
                className="w-16 rounded border border-gray-200 px-2 py-1 text-sm dark:border-gray-600 dark:bg-gray-700"
              />
            </div>
            <div className="flex items-center gap-1">
              <label className="text-xs text-gray-400">Price</label>
              <input
                type="number"
                min={0}
                value={line.unitPrice}
                onChange={e => setLines(ls => ls.map((l, j) => (j === i ? { ...l, unitPrice: Number(e.target.value) || 0 } : l)))}
                className="w-20 rounded border border-gray-200 px-2 py-1 text-sm dark:border-gray-600 dark:bg-gray-700"
              />
            </div>
          </div>
        ))}
      </div>

      <div className="mt-3 flex items-center justify-end gap-2">
        <button
          type="button"
          onClick={handleIgnore}
          disabled={ignoring || saving}
          className="flex items-center gap-1 rounded-lg border border-gray-200 px-3 py-1.5 text-sm text-gray-600 hover:bg-gray-50 disabled:opacity-50 dark:border-gray-600"
        >
          {ignoring ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <XIcon className="h-3.5 w-3.5" />} Dismiss
        </button>
        <button
          type="button"
          onClick={handleCreateSale}
          disabled={!allMapped || saving || ignoring}
          className="flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-emerald-700 disabled:opacity-50"
        >
          {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />} Create sale
        </button>
      </div>
    </div>
  );
};

const OrderReconciliation: React.FC = () => {
  const [orders, setOrders] = useState<Array<ExternalOrder & { connectionName: string | null }>>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    listOrdersNeedingReview()
      .then(setOrders)
      .catch(error => toast.error(error instanceof Error ? error.message : 'Could not load orders needing review'))
      .finally(() => setLoading(false));
  }, []);

  const handleResolved = (id: string) => setOrders(list => list.filter(o => o.id !== id));

  if (loading) return <p className="text-sm text-gray-400">Loading…</p>;
  if (orders.length === 0) return <p className="text-sm text-gray-400">Nothing needs review right now.</p>;

  return (
    <div className="space-y-3">
      {orders.map(order => (
        <OrderRow key={order.id} order={order} onResolved={handleResolved} />
      ))}
    </div>
  );
};

export default OrderReconciliation;
