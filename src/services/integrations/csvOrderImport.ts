import { supabase } from '../../utils/supabase';

export interface CsvOrderLine {
  orderId: string;
  sku: string;
  productName: string;
  quantity: number;
  unitPrice: number;
  customerName: string;
  customerPhone: string;
  paymentStatus: string;
  orderDate: string;
}

const COLUMN_ALIASES: Record<string, keyof CsvOrderLine> = {
  order_id: 'orderId', orderid: 'orderId', 'order id': 'orderId', 'order number': 'orderId',
  sku: 'sku', barcode: 'sku',
  product: 'productName', product_name: 'productName', 'product name': 'productName', item: 'productName', name: 'productName',
  quantity: 'quantity', qty: 'quantity',
  unit_price: 'unitPrice', 'unit price': 'unitPrice', price: 'unitPrice',
  customer_name: 'customerName', 'customer name': 'customerName', customer: 'customerName',
  customer_phone: 'customerPhone', 'customer phone': 'customerPhone', phone: 'customerPhone',
  payment_status: 'paymentStatus', 'payment status': 'paymentStatus', status: 'paymentStatus',
  order_date: 'orderDate', 'order date': 'orderDate', date: 'orderDate',
};

/** A small, dependency-free CSV parser: handles quoted fields (with embedded
 * commas/escaped quotes) and bare fields, nothing fancier — this tool is a
 * manual-review fallback, not a general CSV engine. */
function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;
  const pushField = () => { row.push(field); field = ''; };
  const pushRow = () => { pushField(); rows.push(row); row = []; };

  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inQuotes) {
      if (c === '"' && text[i + 1] === '"') { field += '"'; i++; }
      else if (c === '"') { inQuotes = false; }
      else field += c;
    } else if (c === '"') {
      inQuotes = true;
    } else if (c === ',') {
      pushField();
    } else if (c === '\n') {
      pushRow();
    } else if (c === '\r') {
      // skip, \n (or end of file) handles the row break
    } else {
      field += c;
    }
  }
  if (field.length > 0 || row.length > 0) pushRow();
  return rows.filter(r => r.some(cell => cell.trim() !== ''));
}

export function parseCsvOrders(text: string): { lines: CsvOrderLine[]; unknownColumns: string[] } {
  const rows = parseCsv(text);
  if (rows.length === 0) return { lines: [], unknownColumns: [] };

  const header = rows[0].map(h => h.trim().toLowerCase());
  const unknownColumns: string[] = [];
  const mapping = header.map(h => {
    const key = COLUMN_ALIASES[h];
    if (!key) unknownColumns.push(h);
    return key;
  });

  const lines: CsvOrderLine[] = [];
  for (const raw of rows.slice(1)) {
    const line: Partial<CsvOrderLine> = {};
    mapping.forEach((key, i) => {
      if (key) (line as Record<string, string>)[key] = (raw[i] ?? '').trim();
    });
    if (!line.orderId) continue;
    lines.push({
      orderId: line.orderId,
      sku: line.sku ?? '',
      productName: line.productName ?? '',
      quantity: Number(line.quantity) || 1,
      unitPrice: Number(line.unitPrice) || 0,
      customerName: line.customerName ?? '',
      customerPhone: line.customerPhone ?? '',
      paymentStatus: line.paymentStatus ?? '',
      orderDate: line.orderDate ?? '',
    });
  }
  return { lines, unknownColumns: Array.from(new Set(unknownColumns)) };
}

export interface CsvOrderGroup {
  orderId: string;
  lines: CsvOrderLine[];
  customerName: string;
  customerPhone: string;
  paymentStatus: string;
  orderDate: string;
}

export function groupCsvOrders(lines: CsvOrderLine[]): CsvOrderGroup[] {
  const byOrder = new Map<string, CsvOrderLine[]>();
  for (const line of lines) {
    const list = byOrder.get(line.orderId) ?? [];
    list.push(line);
    byOrder.set(line.orderId, list);
  }
  return Array.from(byOrder.entries()).map(([orderId, groupLines]) => ({
    orderId,
    lines: groupLines,
    customerName: groupLines.find(l => l.customerName)?.customerName ?? '',
    customerPhone: groupLines.find(l => l.customerPhone)?.customerPhone ?? '',
    paymentStatus: groupLines.find(l => l.paymentStatus)?.paymentStatus ?? '',
    orderDate: groupLines.find(l => l.orderDate)?.orderDate ?? '',
  }));
}

const PAID_VALUES = new Set(['paid', 'completed', 'processing', 'succeeded', 'success']);
export function normalizeCsvPaymentStatus(raw: string): 'Paid' | 'Unpaid' {
  return PAID_VALUES.has(raw.trim().toLowerCase()) ? 'Paid' : 'Unpaid';
}

export interface InventoryLookupEntry {
  name: string | null;
  sku: string | null;
  barcode: string | null;
  costPrice: number;
  sellingPrice: number;
}

/** Loads the user's goods once so every CSV line can be matched locally instead of one query per row. */
export async function loadInventoryForMatching(): Promise<InventoryLookupEntry[]> {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return [];
  const { data, error } = await supabase
    .from('inventory_items')
    .select('product_name, sku, barcode, cost_price, selling_price')
    .eq('user_id', user.id)
    .eq('is_deleted', false)
    .neq('item_type', 'service');
  if (error) throw new Error(error.message);
  return (data ?? []).map(row => ({
    name: row.product_name,
    sku: row.sku,
    barcode: row.barcode,
    costPrice: Number(row.cost_price ?? 0),
    sellingPrice: Number(row.selling_price ?? 0),
  }));
}

export function matchInventory(line: CsvOrderLine, inventory: InventoryLookupEntry[]): InventoryLookupEntry | null {
  const sku = line.sku.trim().toLowerCase();
  if (sku) {
    const bySku = inventory.find(i => i.sku?.toLowerCase() === sku || i.barcode?.toLowerCase() === sku);
    if (bySku) return bySku;
  }
  const name = line.productName.trim().toLowerCase();
  if (name) {
    const byName = inventory.find(i => i.name?.toLowerCase() === name);
    if (byName) return byName;
  }
  return null;
}

/** The one 'generic' connection every CSV import dedups/traces against — created once per business. */
export async function getOrCreateCsvConnection(): Promise<string> {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error('Not authenticated');

  const { data: existing } = await supabase
    .from('store_connections')
    .select('id')
    .eq('platform', 'generic')
    .eq('store_name', 'CSV Import')
    .maybeSingle();
  if (existing) return existing.id;

  const { data: created, error } = await supabase
    .from('store_connections')
    .insert({ platform: 'generic', store_name: 'CSV Import', status: 'connected' })
    .select('id')
    .single();
  if (error || !created) throw new Error(error?.message ?? 'Could not set up the CSV import connection');
  return created.id;
}
