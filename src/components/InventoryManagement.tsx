import { getAccountCurrency } from '../utils/accountCurrency';
import React, { useState, useEffect } from 'react';
import { Package, Plus, Pencil, Trash2, AlertTriangle, TrendingDown, Search, Receipt, X, Palette, Image as ImageIcon, Briefcase, Tag, PackagePlus, ScanLine } from 'lucide-react';
import { supabase } from '../utils/supabase';
import LoadingScreen from './LoadingScreen';
import toast from 'react-hot-toast';
import { toNum, parseInput, NumericInput } from '../utils/numberInput';
import { formatCurrency, formatDate } from '../utils/format';
import { enqueueWrite, isNetworkError } from '../services/offline/offlineQueue';
import { uploadPublicImage, ImageUploadError } from '../services/storage/publicImageUpload';
import { syncProductCatalog } from '../services/inventory/productCatalog';
import CameraBarcodeScanner, { isCameraScanSupported } from './CameraBarcodeScanner';
import { useFormErrors } from '../hooks/useFormErrors';
import FieldError from './ui/FieldError';
import Modal from './ui/Modal';
import CategorySelect from './inventory/CategorySelect';
import { mergeCategories } from '../services/inventory/categories';
import ProductPerformance from './inventory/ProductPerformance';
import CategoryManager from './inventory/CategoryManager';
import { useEntitlements } from '../contexts/EntitlementsContext';
import { LimitMeter } from './subscription/Gates';

interface InventoryItem {
  id: string;
  product_name: string;
  sku: string | null;
  barcode?: string | null;
  category: string | null;
  current_stock: number;
  reorder_level: number;
  cost_price: number;
  selling_price: number;
  unit: string | null;
  description: string | null;
  colors: string[] | null;
  item_type?: 'goods' | 'service' | null;
  image_url?: string | null;
  created_at: string;
}

interface RestockEntry {
  id: string;
  quantity: number;
  cost_price: number | null;
  previous_stock: number;
  new_stock: number;
  created_at: string;
}

interface ProductSaleRow {
  id: string;
  quantity: number;
  buying_price: number | null;
  selling_price: number | null;
  unit_price: number | null;
  subtotal: number | null;
  profit: number | null;
  vendor_payment_status: string | null;
  vendor: string | null;
  vendor_name: string | null;
  sale: {
    id: string;
    date: string | null;
    sale_date: string | null;
    client_name: string | null;
    payment_status: string | null;
    seller: string | null;
  } | null;
}

const InventoryManagement: React.FC = () => {
  const { limit, refreshUsage, goToPlans, has } = useEntitlements();
  const productCap = limit('products');
  const [items, setItems] = useState<InventoryItem[]>([]);
  const [filteredItems, setFilteredItems] = useState<InventoryItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [showAddForm, setShowAddForm] = useState(false);
  const [editingItem, setEditingItem] = useState<InventoryItem | null>(null);
  const [searchTerm, setSearchTerm] = useState('');
  const [filterCategory, setFilterCategory] = useState('');
  const [showLowStock, setShowLowStock] = useState(false);
  const [showImages, setShowImages] = useState(() => {
    try {
      return localStorage.getItem('trackwyze_inventory_show_images') !== 'false';
    } catch {
      return true;
    }
  });
  const toggleShowImages = () => {
    setShowImages(prev => {
      const next = !prev;
      try { localStorage.setItem('trackwyze_inventory_show_images', String(next)); } catch { /* private mode */ }
      return next;
    });
  };
  const [view, setView] = useState<'stock' | 'performance'>('stock');
  const [showCategoryManager, setShowCategoryManager] = useState(false);
  const [salesProduct, setSalesProduct] = useState<InventoryItem | null>(null);
  const [salesRows, setSalesRows] = useState<ProductSaleRow[]>([]);
  const [salesLoading, setSalesLoading] = useState(false);
  const [restockItem, setRestockItem] = useState<InventoryItem | null>(null);
  const [restockQty, setRestockQty] = useState<NumericInput>('');
  const [restockCost, setRestockCost] = useState<NumericInput>('');
  const [restocking, setRestocking] = useState(false);
  const [restockHistory, setRestockHistory] = useState<RestockEntry[]>([]);
  const [restockHistoryLoading, setRestockHistoryLoading] = useState(false);

  const [formData, setFormData] = useState<{
    product_name: string;
    sku: string;
    barcode: string;
    category: string;
    current_stock: NumericInput;
    reorder_level: NumericInput;
    cost_price: NumericInput;
    selling_price: NumericInput;
    unit: string;
    description: string;
    colors: string[];
    item_type: 'goods' | 'service';
    image_url: string;
  }>({
    product_name: '',
    sku: '',
    barcode: '',
    category: '',
    current_stock: '',
    reorder_level: '',
    cost_price: '',
    selling_price: '',
    unit: '',
    description: '',
    colors: [],
    item_type: 'goods',
    image_url: ''
  });

  const [showCameraScan, setShowCameraScan] = useState(false);
  const [showListScan, setShowListScan] = useState(false);
  const { errors, fail, field, formRef } = useFormErrors<'product_name' | 'selling_price'>();
  const [uploadingImage, setUploadingImage] = useState(false);
  const [colorInput, setColorInput] = useState('');

  useEffect(() => {
    fetchInventory();
  }, []);

  useEffect(() => {
    filterItems();
  }, [items, searchTerm, filterCategory, showLowStock]);

  const fetchInventory = async () => {
    try {
      setLoading(true);
      const { data: { user } } = await supabase.auth.getUser();
      
      if (!user) {
        toast.error('You must be logged in to view inventory');
        return;
      }

      const { data, error } = await supabase
        .from('inventory_items')
        .select('*')
        .eq('user_id', user.id)
        .eq('is_deleted', false)
        .is('project_id', null)
        .order('product_name');

      if (error) {
        throw error;
      }

      // Services live on their own page (Inventory > Services); ticket tiers
      // live on their event's own Tickets tab (Events > the event).
      setItems((data || []).filter(row => row.item_type !== 'service') as InventoryItem[]);
    } catch (error: any) {
      console.error('Error fetching inventory:', error);
      toast.error(error.message || 'Failed to load inventory data');
    } finally {
      setLoading(false);
    }
  };

  const filterItems = () => {
    let filtered = items;

    // Search filter
    if (searchTerm) {
      const q = searchTerm.toLowerCase();
      filtered = filtered.filter(item =>
        (item.product_name ?? '').toLowerCase().includes(q) ||
        (item.sku ?? '').toLowerCase().includes(q) ||
        (item.category ?? '').toLowerCase().includes(q)
      );
    }

    // Category filter
    if (filterCategory) {
      filtered = filtered.filter(item => (item.category ?? '').trim().toLowerCase() === filterCategory.toLowerCase());
    }

    // Low stock filter
    if (showLowStock) {
      filtered = filtered.filter(item => item.item_type !== 'service' && item.current_stock <= item.reorder_level);
    }

    setFilteredItems(filtered);
  };

  const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUploadingImage(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const uid = session?.user?.id;
      if (!uid) throw new Error('You must be logged in');
      const url = await uploadPublicImage({
        bucket: 'product-images',
        userId: uid,
        prefix: 'product',
        file,
        maxDim: 900,
        previousUrl: formData.image_url,
      });
      setFormData(prev => ({ ...prev, image_url: url }));
    } catch (error) {
      console.error('Error uploading product image:', error);
      toast.error(error instanceof ImageUploadError ? error.message : 'Could not upload the photo');
    } finally {
      setUploadingImage(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!editingItem && !productCap.allowed) {
      toast.error(`The Free plan includes up to ${productCap.limit} products. Upgrade to add more.`);
      return;
    }

    const problems: { product_name?: string; selling_price?: string } = {};
    if (!formData.product_name.trim()) problems.product_name = 'Give the item a name';
    if (toNum(formData.selling_price) <= 0) problems.selling_price = 'Enter a selling price greater than 0';
    if (Object.keys(problems).length > 0) {
      toast.error('Please fix the highlighted fields');
      return fail(problems);
    }

    try {
      // getUser() round-trips to the server, which fails outright while
      // offline — fall back to the locally persisted session so a queued
      // item doesn't get blocked by the connectivity check itself.
      let userId: string | null = null;
      try {
        const { data: { user } } = await supabase.auth.getUser();
        userId = user?.id ?? null;
      } catch {
        // fall through to session fallback below
      }
      if (!userId) {
        const { data: { session } } = await supabase.auth.getSession();
        userId = session?.user?.id ?? null;
      }
      if (!userId) {
        toast.error('You must be logged in to manage inventory');
        return;
      }

      const isService = formData.item_type === 'service';
      // item_type / image_url are only sent when they carry information, so
      // a plain goods item saves exactly as it always did.
      const { item_type: _itemType, image_url: _imageUrl, ...baseFields } = formData;
      const typeFields: { item_type?: 'goods' | 'service'; image_url?: string | null } = {};
      if (isService || editingItem?.item_type === 'service') typeFields.item_type = formData.item_type;
      if (formData.image_url) typeFields.image_url = formData.image_url;
      else if (editingItem?.image_url) typeFields.image_url = null;

      const itemData = {
        ...baseFields,
        ...typeFields,
        barcode: formData.barcode.trim() || null,
        current_stock: isService ? 0 : toNum(formData.current_stock),
        reorder_level: isService ? 0 : toNum(formData.reorder_level),
        cost_price: toNum(formData.cost_price),
        selling_price: toNum(formData.selling_price),
        colors: formData.colors,
        user_id: userId,
        id: editingItem?.id || crypto.randomUUID()
      };

      // upsert rather than insert/update so a queued offline write replays
      // the exact same way whether it was a new item or a stock edit.
      const { error } = await supabase.from('inventory_items').upsert(itemData);

      if (error) {
        if (!isNetworkError(error)) throw error;
        enqueueWrite({
          id: itemData.id,
          kind: 'inventory_item',
          table: 'inventory_items',
          payload: itemData,
          label: `${formData.product_name} — stock ${toNum(formData.current_stock)}`,
        });
        toast.success("Saved offline — will sync when you're back online", { duration: 5000 });
        resetForm();
        return;
      }

      // Sync with user_products so the sales form auto-fills buying/selling prices
      await syncProductCatalog(userId, formData.product_name, toNum(formData.cost_price), toNum(formData.selling_price), typeFields);

      toast.success(`Item ${editingItem ? 'updated' : 'added'} successfully!`);
      resetForm();
      fetchInventory();
      refreshUsage(true);
    } catch (error: any) {
      console.error('Error saving item:', error);
      toast.error(
        /idx_inventory_items_user_barcode|duplicate key/i.test(error.message || '')
          ? 'Another item already uses this barcode'
          : error.message || 'Failed to save item'
      );
    }
  };

  const deleteItem = async (id: string) => {
    if (!confirm('Are you sure you want to delete this item?')) return;

    try {
      const { error } = await supabase
        .from('inventory_items')
        .update({ is_deleted: true })
        .eq('id', id);

      if (error) throw error;

      setItems(prev => prev.filter(item => item.id !== id));
      toast.success('Item deleted successfully');
    } catch (error: any) {
      console.error('Error deleting item:', error);
      toast.error('Failed to delete item');
    }
  };

  const resetForm = () => {
    setFormData({
      product_name: '',
      sku: '',
      barcode: '',
      category: '',
      current_stock: '',
      reorder_level: '',
      cost_price: '',
      selling_price: '',
      unit: '',
      description: '',
      colors: [],
      item_type: 'goods',
      image_url: ''
    });
    setColorInput('');
    setEditingItem(null);
    setShowAddForm(false);
  };

  const addColorChip = () => {
    const value = colorInput.trim();
    if (!value) return;
    const exists = formData.colors.some(c => c.toLowerCase() === value.toLowerCase());
    if (exists) {
      setColorInput('');
      return;
    }
    setFormData(prev => ({ ...prev, colors: [...prev.colors, value] }));
    setColorInput('');
  };

  const removeColorChip = (color: string) => {
    setFormData(prev => ({ ...prev, colors: prev.colors.filter(c => c !== color) }));
  };

  const startEdit = (item: InventoryItem) => {
    setFormData({
      product_name: item.product_name,
      sku: item.sku || '',
      barcode: item.barcode || '',
      category: item.category || '',
      current_stock: item.current_stock,
      reorder_level: item.reorder_level,
      cost_price: item.cost_price,
      selling_price: item.selling_price,
      unit: item.unit || '',
      description: item.description || '',
      colors: item.colors ?? [],
      item_type: item.item_type === 'service' ? 'service' : 'goods',
      image_url: item.image_url || ''
    });
    setColorInput('');
    setEditingItem(item);
    setShowAddForm(true);
  };

  const openSalesFor = async (item: InventoryItem) => {
    setSalesProduct(item);
    setSalesRows([]);
    setSalesLoading(true);
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) throw new Error('Not authenticated');

      const { data, error } = await supabase
        .from('sale_items')
        .select(`
          id, quantity, buying_price, selling_price, unit_price, subtotal, profit,
          vendor_payment_status, vendor, vendor_name,
          sale:sales!sale_items_sale_id_fkey (
            id, date, sale_date, client_name, payment_status, seller
          )
        `)
        .eq('user_id', user.id)
        .eq('is_deleted', false)
        .ilike('product_name', item.product_name)
        .order('created_at', { ascending: false });

      if (error) throw error;
      const rows = (data || []).map((r: any) => ({
        ...r,
        sale: Array.isArray(r.sale) ? r.sale[0] ?? null : r.sale ?? null,
      })) as ProductSaleRow[];
      setSalesRows(rows);
    } catch (err: any) {
      console.error('Error loading product sales:', err);
      toast.error(err.message || 'Failed to load sales for this product');
    } finally {
      setSalesLoading(false);
    }
  };

  const closeSalesModal = () => {
    setSalesProduct(null);
    setSalesRows([]);
  };

  const loadRestockHistory = async (itemId: string) => {
    setRestockHistoryLoading(true);
    try {
      const { data, error } = await supabase
        .from('inventory_restocks')
        .select('id, quantity, cost_price, previous_stock, new_stock, created_at')
        .eq('inventory_item_id', itemId)
        .order('created_at', { ascending: false })
        .limit(25);
      if (error) throw error;
      setRestockHistory((data || []) as RestockEntry[]);
    } catch (err) {
      console.error('Error loading restock history:', err);
    } finally {
      setRestockHistoryLoading(false);
    }
  };

  const startRestock = (item: InventoryItem) => {
    setRestockItem(item);
    setRestockQty('');
    setRestockCost(item.cost_price);
    setRestockHistory([]);
    loadRestockHistory(item.id);
  };

  const closeRestockModal = () => {
    setRestockItem(null);
    setRestockQty('');
    setRestockCost('');
    setRestockHistory([]);
  };

  /** Scanning in the list jumps straight to the common next step: restock an
   *  item you already have, or create one on the spot if it's new. */
  const handleListScan = (code: string) => {
    setShowListScan(false);
    const value = code.trim();
    if (!value) return;
    const match = items.find(i => i.item_type !== 'service' && (i.barcode === value || i.sku === value));
    if (match) {
      toast.success(`Found ${match.product_name}`);
      startRestock(match);
    } else {
      toast.error(`No product with barcode or SKU "${value}". Add it as a new item.`);
      resetForm();
      setFormData(prev => ({ ...prev, barcode: value }));
      setShowAddForm(true);
    }
  };

  const handleRestock = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!restockItem) return;
    const addQty = toNum(restockQty);
    if (addQty <= 0) {
      toast.error('Enter how many units you received');
      return;
    }
    setRestocking(true);
    try {
      const newCost = toNum(restockCost);
      const previousStock = restockItem.current_stock;
      const newStock = previousStock + addQty;

      const updates: Record<string, number> = { current_stock: newStock };
      if (newCost > 0) updates.cost_price = newCost;

      const { error } = await supabase.from('inventory_items').update(updates).eq('id', restockItem.id);
      if (error) throw error;

      const { error: historyError } = await supabase.from('inventory_restocks').insert({
        inventory_item_id: restockItem.id,
        quantity: addQty,
        cost_price: newCost > 0 ? newCost : restockItem.cost_price,
        previous_stock: previousStock,
        new_stock: newStock,
      });
      if (historyError) console.error('Error recording restock history:', historyError);

      toast.success(`Added ${addQty} ${restockItem.unit} to ${restockItem.product_name}`);
      closeRestockModal();
      fetchInventory();
    } catch (err: any) {
      console.error('Error restocking item:', err);
      toast.error(err.message || 'Failed to restock this item');
    } finally {
      setRestocking(false);
    }
  };

  const categories = mergeCategories(items.map(item => item.category));
  const lowStockItems = items.filter(item => item.item_type !== 'service' && item.current_stock <= item.reorder_level);
  const totalValue = items.reduce((sum, item) => sum + (item.item_type === 'service' ? 0 : item.current_stock * item.cost_price), 0);

  if (loading) {
    return <LoadingScreen />;
  }

  return (
    <div className="space-y-6">
      {/* Summary Stats */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        <div className="bg-white rounded-xl shadow-sm border border-gray-100 p-6 hover:shadow-lg hover:-translate-y-0.5 transition-all duration-200">
          <div className="flex items-center justify-between">
            <div className="p-3 rounded-full bg-indigo-100">
              <Package className="w-8 h-8 text-indigo-600" />
            </div>
            <div className="text-right">
              <p className="text-sm font-medium text-gray-600">Total Items</p>
              <p className="text-3xl font-extrabold text-indigo-600">{items.length}</p>
            </div>
          </div>
        </div>
        
        <div className="bg-white rounded-xl shadow-sm border border-gray-100 p-6 hover:shadow-lg hover:-translate-y-0.5 transition-all duration-200">
          <div className="flex items-center justify-between">
            <div className="p-3 rounded-full bg-green-100">
              <TrendingDown className="w-8 h-8 text-green-600" />
            </div>
            <div className="text-right">
              <p className="text-sm font-medium text-gray-600">Inventory Value</p>
              <p className="text-3xl font-extrabold text-green-600">{formatCurrency(totalValue)}</p>
            </div>
          </div>
        </div>
        
        <div className="bg-white rounded-xl shadow-sm border border-gray-100 p-6 hover:shadow-lg hover:-translate-y-0.5 transition-all duration-200">
          <div className="flex items-center justify-between">
            <div className="p-3 rounded-full bg-red-100">
              <AlertTriangle className="w-8 h-8 text-red-600" />
            </div>
            <div className="text-right">
              <p className="text-sm font-medium text-gray-600">Low Stock Items</p>
              <p className="text-3xl font-extrabold text-red-600">{lowStockItems.length}</p>
            </div>
          </div>
        </div>
      </div>

      {/* Stock list or sales performance */}
      <div role="tablist" aria-label="Inventory view" className="inline-flex rounded-xl border border-gray-200 bg-white p-1 gap-1">
        {([['stock', 'Stock'], ['performance', 'Performance']] as const).map(([id, label]) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={view === id}
            onClick={() => setView(id)}
            className={`px-4 py-2 rounded-lg text-sm font-medium transition-colors ${view === id ? 'bg-indigo-600 text-white shadow-sm' : 'text-gray-600 hover:bg-gray-100'}`}
          >
            {label}
          </button>
        ))}
      </div>

      {view === 'performance' && (
        <div className="bg-white rounded-xl shadow-sm border border-gray-100 p-6">
          <h2 className="text-xl font-bold text-gray-800 mb-1" style={{ color: '#374151' }}>How your products are selling</h2>
          <ProductPerformance items={items} />
        </div>
      )}

      {/* Controls */}
      <div className={`${view === 'performance' ? 'hidden' : ''} bg-white rounded-xl shadow-sm border border-gray-100 p-6 hover:shadow-lg hover:-translate-y-0.5 transition-all duration-200`}>
        <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4 mb-4">
          <h2 className="text-xl font-bold text-gray-800" style={{ color: '#374151' }}>Inventory Items</h2>
          <div className="flex flex-col items-start md:items-end gap-1">
            <button
              onClick={() => {
                if (!productCap.allowed) {
                  toast.error(`The Free plan includes up to ${productCap.limit} products. Upgrade to add more.`);
                  goToPlans();
                  return;
                }
                setShowAddForm(true);
              }}
              className={`flex items-center gap-2 px-6 py-3 text-white font-medium rounded-xl shadow-md transition-all duration-200 ${productCap.allowed ? 'bg-indigo-600 hover:bg-indigo-700 hover:shadow-lg' : 'bg-gray-400 hover:bg-gray-500'}`}
            >
              <Plus className="w-4 h-4" />
              {productCap.allowed ? 'Add Item' : 'Upgrade to add more'}
            </button>
            <LimitMeter resource="products" />
          </div>
        </div>

        {/* Filters */}
        <div className="grid grid-cols-1 md:grid-cols-4 gap-4 mb-6">
          <div className="flex gap-2">
            <div className="relative flex-1 min-w-0">
              <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 w-4 h-4 text-gray-400" />
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter') handleListScan(searchTerm); }}
                className="pl-10 w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-indigo-500 focus:border-transparent"
                placeholder="Search, or scan with a barcode reader..."
              />
            </div>
            {isCameraScanSupported() && has('barcode-camera') && (
              <button
                type="button"
                onClick={() => setShowListScan(true)}
                title="Scan a barcode"
                aria-label="Scan a barcode"
                className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-lg border border-gray-300 text-gray-600 hover:bg-gray-50 flex-shrink-0"
              >
                <ScanLine className="w-4 h-4" />
              </button>
            )}
          </div>

          <div className="flex gap-2">
            <select
              value={filterCategory}
              onChange={(e) => setFilterCategory(e.target.value)}
              className="flex-1 min-w-0 px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-indigo-500 focus:border-transparent"
            >
              <option value="">All Categories</option>
              {categories.map(category => (
                <option key={category} value={category}>{category}</option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => setShowCategoryManager(true)}
              title="Manage categories"
              className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-lg border border-gray-300 text-gray-600 hover:bg-gray-50 flex-shrink-0"
            >
              <Tag className="w-4 h-4" />
            </button>
          </div>

          <label className="flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={showLowStock}
              onChange={(e) => setShowLowStock(e.target.checked)}
              className="h-4 w-4 text-indigo-600 focus:ring-indigo-500 border-gray-300 rounded"
            />
            <span className="text-sm text-gray-700">Low Stock Only</span>
          </label>

          <label className="flex items-center gap-2 cursor-pointer" title="Hide photos to fit more items on screen">
            <input
              type="checkbox"
              checked={showImages}
              onChange={toggleShowImages}
              className="h-4 w-4 text-indigo-600 focus:ring-indigo-500 border-gray-300 rounded"
            />
            <span className="text-sm text-gray-700">Show Photos</span>
          </label>
        </div>

        {/* Add/Edit Form */}
        {showAddForm && (
          <div className="mb-6 p-6 border border-gray-200 rounded-xl bg-gray-50">
            <h3 className="text-lg font-bold text-gray-800 mb-4" style={{ color: '#374151' }}>
              {editingItem ? 'Edit Item' : 'Add New Item'}
            </h3>
            <form ref={formRef} onSubmit={handleSubmit} className="grid grid-cols-1 md:grid-cols-2 gap-4" noValidate>
              <div className="md:col-span-2">
                <label className="block text-sm font-medium text-gray-700 mb-1">Photo (optional)</label>
                <div className="flex items-center gap-4">
                  <div className="w-20 h-20 rounded-lg border border-dashed border-gray-300 bg-white flex items-center justify-center overflow-hidden">
                    {formData.image_url
                      ? <img src={formData.image_url} alt="" className="w-full h-full object-cover" />
                      : <ImageIcon className="w-7 h-7 text-gray-300" />}
                  </div>
                  <div className="space-y-1">
                    <label className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-gray-300 bg-white text-sm font-medium text-gray-700 hover:bg-gray-50 cursor-pointer">
                      {uploadingImage ? 'Uploading...' : formData.image_url ? 'Replace photo' : 'Add photo'}
                      <input type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={handleImageUpload} disabled={uploadingImage} />
                    </label>
                    {formData.image_url && (
                      <button type="button" onClick={() => setFormData(prev => ({ ...prev, image_url: '' }))} className="block text-xs text-red-600 hover:text-red-700">
                        Remove photo
                      </button>
                    )}
                  </div>
                </div>
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">
                  Product Name <span className="text-red-500">*</span>
                </label>
                <input {...field('product_name')}
                  type="text"
                  value={formData.product_name}
                  onChange={(e) => setFormData(prev => ({ ...prev, product_name: e.target.value }))}
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-indigo-500 focus:border-transparent"
                  placeholder="e.g., Blue T-Shirt"
                  required
                />
                <FieldError name="product_name" message={errors.product_name} />
              </div>

              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">SKU</label>
                <input
                  type="text"
                  value={formData.sku}
                  onChange={(e) => setFormData(prev => ({ ...prev, sku: e.target.value }))}
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-indigo-500 focus:border-transparent"
                  placeholder="e.g., TSH-BLU-001"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Barcode</label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={formData.barcode}
                    onChange={(e) => setFormData(prev => ({ ...prev, barcode: e.target.value }))}
                    onKeyDown={(e) => { if (e.key === 'Enter') e.preventDefault(); }}
                    className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-indigo-500 focus:border-transparent"
                    placeholder="Scan with a barcode reader, or type it"
                  />
                  {isCameraScanSupported() && has('barcode-camera') && (
                    <button type="button" onClick={() => setShowCameraScan(true)} className="px-3 py-2 rounded-lg border border-gray-300 text-sm font-medium text-gray-700 hover:bg-gray-50 whitespace-nowrap">
                      Camera
                    </button>
                  )}
                </div>
              </div>

              <div>
                <label htmlFor="item-category" className="block text-sm font-medium text-gray-700 mb-1">Category</label>
                <CategorySelect
                  id="item-category"
                  value={formData.category}
                  categories={categories}
                  onChange={(category) => setFormData(prev => ({ ...prev, category }))}
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Unit</label>
                <input
                  type="text"
                  value={formData.unit}
                  onChange={(e) => setFormData(prev => ({ ...prev, unit: e.target.value }))}
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-indigo-500 focus:border-transparent"
                  placeholder="pcs, kg, liters"
                />
              </div>

              {formData.item_type !== 'service' && (
              <>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Current Stock</label>
                <input
                  type="number"
                  min="0"
                  value={formData.current_stock}
                  onChange={(e) => setFormData(prev => ({ ...prev, current_stock: parseInput(e.target.value) }))}
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-indigo-500 focus:border-transparent"
                  placeholder="0"
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Reorder Level</label>
                <input
                  type="number"
                  min="0"
                  value={formData.reorder_level}
                  onChange={(e) => setFormData(prev => ({ ...prev, reorder_level: parseInt(e.target.value) || 0 }))}
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-indigo-500 focus:border-transparent"
                  placeholder="0"
                />
              </div>
              </>
              )}

              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">
                  Buying Price (per unit)
                </label>
                <div className="relative">
                  <span className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-500 text-sm">{getAccountCurrency()}</span>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={formData.cost_price}
                    onChange={(e) => setFormData(prev => ({ ...prev, cost_price: parseFloat(e.target.value) || 0 }))}
                    className="w-full pl-12 pr-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-indigo-500 focus:border-transparent"
                    placeholder="0.00"
                  />
                </div>
              </div>

              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">
                  Selling Price (per unit) <span className="text-red-500">*</span>
                </label>
                <div className="relative">
                  <span className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-500 text-sm">{getAccountCurrency()}</span>
                  <input {...field('selling_price')}
                    type="number"
                    min="0"
                    step="0.01"
                    value={formData.selling_price}
                    onChange={(e) => setFormData(prev => ({ ...prev, selling_price: parseFloat(e.target.value) || 0 }))}
                    className="w-full pl-12 pr-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-indigo-500 focus:border-transparent"
                    placeholder="0.00"
                    required
                  />
                </div>
                  <FieldError name="selling_price" message={errors.selling_price} />
              </div>

              <div className="md:col-span-2">
                <label className="block text-sm font-medium text-gray-700 mb-1">
                  <Palette className="w-4 h-4 inline mr-1 -mt-0.5 text-indigo-600" />
                  Available Colors
                </label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={colorInput}
                    onChange={(e) => setColorInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ',') {
                        e.preventDefault();
                        addColorChip();
                      }
                    }}
                    className="flex-1 px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-indigo-500 focus:border-transparent"
                    placeholder="e.g. Red, Navy Blue, Black (press Enter to add)"
                  />
                  <button
                    type="button"
                    onClick={addColorChip}
                    className="px-4 py-2 bg-indigo-100 hover:bg-indigo-200 text-indigo-700 font-medium rounded-lg transition"
                  >
                    <Plus className="w-4 h-4 inline" /> Add
                  </button>
                </div>
                {formData.colors.length > 0 && (
                  <div className="flex flex-wrap gap-2 mt-2">
                    {formData.colors.map((color) => (
                      <span
                        key={color}
                        className="inline-flex items-center gap-1.5 pl-3 pr-1 py-1 rounded-full bg-indigo-50 border border-indigo-200 text-sm text-indigo-800"
                      >
                        {color}
                        <button
                          type="button"
                          onClick={() => removeColorChip(color)}
                          className="p-0.5 hover:bg-indigo-200 rounded-full"
                          aria-label={`Remove ${color}`}
                        >
                          <X className="w-3 h-3" />
                        </button>
                      </span>
                    ))}
                  </div>
                )}
              </div>

              <div className="md:col-span-2">
                <label className="block text-sm font-medium text-gray-700 mb-1">Description</label>
                <textarea
                  value={formData.description}
                  onChange={(e) => setFormData(prev => ({ ...prev, description: e.target.value }))}
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-indigo-500 focus:border-transparent"
                  placeholder="Optional notes about this item"
                  rows={2}
                />
              </div>
              
              <div className="md:col-span-2 flex gap-2">
                <button
                  type="submit"
                  className="px-6 py-3 bg-indigo-600 hover:bg-indigo-700 text-white font-medium rounded-xl shadow-md hover:shadow-lg transition-all duration-200"
                >
                  {editingItem ? 'Update' : 'Add'} Item
                </button>
                <button
                  type="button"
                  onClick={resetForm}
                  className="px-6 py-3 bg-gray-600 hover:bg-gray-700 text-white font-medium rounded-xl shadow-md hover:shadow-lg transition-all duration-200"
                >
                  Cancel
                </button>
              </div>
            </form>
          </div>
        )}

        {/* Items */}
        {filteredItems.length === 0 ? (
          <div className="px-4 py-12 text-center text-gray-600">No inventory items found</div>
        ) : !showImages ? (
          <div className="border border-gray-200 rounded-xl divide-y divide-gray-100 overflow-hidden bg-white">
            {filteredItems.map((item) => {
              const isService = item.item_type === 'service';
              const isLowStock = !isService && item.current_stock <= item.reorder_level;
              return (
                <div key={item.id} className="flex items-center gap-3 px-3 py-1.5 hover:bg-gray-50 transition-colors">
                  <span
                    aria-hidden="true"
                    className={`w-2 h-2 rounded-full flex-shrink-0 ${isService ? 'bg-sky-500' : isLowStock ? 'bg-red-500' : 'bg-green-500'}`}
                    title={isService ? 'Service' : isLowStock ? 'Low Stock' : 'In Stock'}
                  />
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium text-gray-900 truncate">{item.product_name}</p>
                    <p className="text-xs text-gray-500 truncate">
                      {[item.sku && `SKU: ${item.sku}`, item.category].filter(Boolean).join(' · ') || ' '}
                    </p>
                  </div>
                  <div className="text-right flex-shrink-0">
                    <p className="text-sm font-semibold text-gray-900 tabular-nums">{formatCurrency(item.selling_price)}</p>
                    {!isService && <p className="text-xs text-gray-500 tabular-nums whitespace-nowrap">{item.current_stock} {item.unit}</p>}
                  </div>
                  <div className="flex items-center gap-0.5 flex-shrink-0 -mr-1.5">
                    {!isService && (
                      <button
                        onClick={() => startRestock(item)}
                        className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center text-emerald-600 hover:text-emerald-900 hover:bg-emerald-50 rounded-lg transition-colors"
                        title="Restock this item"
                        aria-label="Restock this item"
                      >
                        <PackagePlus className="w-4 h-4" />
                      </button>
                    )}
                    <button
                      onClick={() => openSalesFor(item)}
                      className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center text-blue-600 hover:text-blue-900 hover:bg-blue-50 rounded-lg transition-colors"
                      title="View sales for this product"
                      aria-label="View sales for this product"
                    >
                      <Receipt className="w-4 h-4" />
                    </button>
                    <button
                      onClick={() => startEdit(item)}
                      className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center text-indigo-600 hover:text-indigo-900 hover:bg-indigo-50 rounded-lg transition-colors"
                      title="Edit item"
                      aria-label="Edit item"
                    >
                      <Pencil className="w-4 h-4" />
                    </button>
                    <button
                      onClick={() => deleteItem(item.id)}
                      className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center text-red-600 hover:text-red-900 hover:bg-red-50 rounded-lg transition-colors"
                      title="Delete item"
                      aria-label="Delete item"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <div className="grid grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3 sm:gap-4">
            {filteredItems.map((item) => {
              const isService = item.item_type === 'service';
              const isLowStock = !isService && item.current_stock <= item.reorder_level;
              return (
                <div key={item.id} className="bg-white rounded-xl border border-gray-200 overflow-hidden flex flex-col hover:shadow-lg hover:-translate-y-0.5 transition-all duration-200">
                  <div className="relative aspect-square bg-gray-50 border-b border-gray-100">
                    {item.image_url ? (
                      <img src={item.image_url} alt="" className="w-full h-full object-cover" loading="lazy" />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center">
                        {isService ? <Briefcase className="w-10 h-10 text-gray-300" /> : <Package className="w-10 h-10 text-gray-300" />}
                      </div>
                    )}
                    <div className="absolute top-2 right-2">
                      {isService ? (
                        <span className="inline-flex items-center gap-1 px-2 py-1 text-xs font-semibold rounded-full bg-sky-100 text-sky-800 shadow-sm">
                          <Briefcase className="w-3 h-3" /> Service
                        </span>
                      ) : isLowStock ? (
                        <span className="inline-flex items-center gap-1 px-2 py-1 text-xs font-semibold rounded-full bg-red-100 text-red-800 shadow-sm">
                          <AlertTriangle className="w-3 h-3" /> Low Stock
                        </span>
                      ) : (
                        <span className="inline-flex px-2 py-1 text-xs font-semibold rounded-full bg-green-100 text-green-800 shadow-sm">
                          In Stock
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="p-2.5 sm:p-3.5 flex flex-col gap-2 flex-1">
                    <div>
                      <h3 className="text-sm font-semibold text-gray-900 line-clamp-2">{item.product_name}</h3>
                      <p className="text-xs text-gray-500 mt-0.5 truncate">
                        {[item.sku && `SKU: ${item.sku}`, item.category].filter(Boolean).join(' · ') || ' '}
                      </p>
                    </div>

                    <div className="mt-auto pt-2 border-t border-gray-100 space-y-1">
                      <div className="flex items-end justify-between gap-2">
                        <p className="text-base font-extrabold text-gray-900 tabular-nums">{formatCurrency(item.selling_price)}</p>
                        {!isService && <p className="text-xs text-gray-500 whitespace-nowrap">{item.current_stock} {item.unit}</p>}
                      </div>
                      {!isService && (
                        <div className="text-[11px] leading-snug text-gray-400">
                          <p className="truncate">Cost {formatCurrency(item.cost_price)}</p>
                          <p className="truncate">Value {formatCurrency(item.current_stock * item.cost_price)}</p>
                        </div>
                      )}
                      <div className="flex items-stretch gap-1 pt-1">
                        {!isService && (
                          <button
                            onClick={() => startRestock(item)}
                            className="flex flex-1 flex-col items-center gap-0.5 rounded-lg py-1.5 text-emerald-600 hover:bg-emerald-50 transition-colors"
                            title="Restock this item"
                            aria-label="Restock this item"
                          >
                            <PackagePlus className="w-4 h-4" />
                            <span className="text-[9px] font-medium leading-none">Restock</span>
                          </button>
                        )}
                        <button
                          onClick={() => openSalesFor(item)}
                          className="flex flex-1 flex-col items-center gap-0.5 rounded-lg py-1.5 text-blue-600 hover:bg-blue-50 transition-colors"
                          title="View sales for this product"
                          aria-label="View sales for this product"
                        >
                          <Receipt className="w-4 h-4" />
                          <span className="text-[9px] font-medium leading-none">Sales</span>
                        </button>
                        <button
                          onClick={() => startEdit(item)}
                          className="flex flex-1 flex-col items-center gap-0.5 rounded-lg py-1.5 text-indigo-600 hover:bg-indigo-50 transition-colors"
                          title="Edit item"
                          aria-label="Edit item"
                        >
                          <Pencil className="w-4 h-4" />
                          <span className="text-[9px] font-medium leading-none">Edit</span>
                        </button>
                        <button
                          onClick={() => deleteItem(item.id)}
                          className="flex flex-1 flex-col items-center gap-0.5 rounded-lg py-1.5 text-red-600 hover:bg-red-50 transition-colors"
                          title="Delete item"
                          aria-label="Delete item"
                        >
                          <Trash2 className="w-4 h-4" />
                          <span className="text-[9px] font-medium leading-none">Delete</span>
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {salesProduct && (
        <Modal>
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" onClick={closeSalesModal}>
          <div
            className="bg-white rounded-2xl shadow-2xl w-full max-w-4xl max-h-[85vh] flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between p-6 border-b border-gray-200">
              <div>
                <h3 className="text-xl font-bold text-gray-800">Sales for {salesProduct.product_name}</h3>
              </div>
              <button
                onClick={closeSalesModal}
                className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center p-2 rounded-lg hover:bg-gray-100 text-gray-500"
                aria-label="Close"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="overflow-auto flex-1">
              {salesLoading ? (
                <div className="p-12 text-center text-gray-500">Loading sales...</div>
              ) : salesRows.length === 0 ? (
                <div className="p-12 text-center text-gray-500">
                  No sales recorded for this product yet.
                </div>
              ) : (
                <>
                  <div className="grid grid-cols-1 md:grid-cols-4 gap-4 p-6 bg-gray-50 border-b border-gray-200">
                    <div>
                      <p className="text-xs text-gray-500 uppercase tracking-wider">Units sold</p>
                      <p className="text-xl font-bold text-gray-900">
                        {salesRows.reduce((s, r) => s + (r.quantity || 0), 0)}
                      </p>
                    </div>
                    <div>
                      <p className="text-xs text-gray-500 uppercase tracking-wider">Revenue</p>
                      <p className="text-xl font-bold text-gray-900">
                        {formatCurrency(salesRows.reduce((s, r) => s + ((r.subtotal ?? (r.selling_price ?? 0) * (r.quantity || 0))), 0))}
                      </p>
                    </div>
                    <div>
                      <p className="text-xs text-gray-500 uppercase tracking-wider">Profit</p>
                      <p className="text-xl font-bold text-green-600">
                        {formatCurrency(salesRows.reduce((s, r) => s + (r.profit || 0), 0))}
                      </p>
                    </div>
                    <div>
                      <p className="text-xs text-gray-500 uppercase tracking-wider">Sale count</p>
                      <p className="text-xl font-bold text-gray-900">{salesRows.length}</p>
                    </div>
                  </div>

                  <table className="w-full">
                    <thead className="bg-white sticky top-0 border-b border-gray-200">
                      <tr>
                        <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Date</th>
                        <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Client</th>
                        <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Vendor</th>
                        <th className="px-4 py-3 text-right text-xs font-medium text-gray-500 uppercase tracking-wider">Qty</th>
                        <th className="px-4 py-3 text-right text-xs font-medium text-gray-500 uppercase tracking-wider">Sell</th>
                        <th className="px-4 py-3 text-right text-xs font-medium text-gray-500 uppercase tracking-wider">Profit</th>
                        <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Vendor paid</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-200">
                      {salesRows.map((row) => {
                        const rawDate = row.sale?.date ?? row.sale?.sale_date ?? null;
                        const displayDate = rawDate ? new Date(rawDate).toLocaleDateString('en-KE') : '-';
                        const vendor = row.vendor_name ?? row.vendor ?? row.sale?.seller ?? '-';
                        return (
                          <tr key={row.id} className="hover:bg-gray-50">
                            <td className="px-4 py-3 text-sm text-gray-900">{displayDate}</td>
                            <td className="px-4 py-3 text-sm text-gray-900">{row.sale?.client_name ?? '-'}</td>
                            <td className="px-4 py-3 text-sm text-gray-900">{vendor}</td>
                            <td className="px-4 py-3 text-sm text-right text-gray-900">{row.quantity}</td>
                            <td className="px-4 py-3 text-sm text-right text-gray-900">
                              {formatCurrency(row.selling_price ?? row.unit_price ?? 0)}
                            </td>
                            <td className={`px-4 py-3 text-sm text-right font-semibold ${((row.profit || 0) >= 0) ? 'text-green-600' : 'text-red-600'}`}>
                              {formatCurrency(row.profit || 0)}
                            </td>
                            <td className="px-4 py-3 text-sm">
                              <span className={`inline-flex px-2 py-1 text-xs font-semibold rounded-full ${
                                row.vendor_payment_status === 'Paid'
                                  ? 'bg-green-100 text-green-800'
                                  : 'bg-red-100 text-red-800'
                              }`}>
                                {row.vendor_payment_status ?? 'Unpaid'}
                              </span>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </>
              )}
            </div>
          </div>
        </div>
        </Modal>
      )}

      {showCameraScan && (
        <CameraBarcodeScanner
          onDetected={(code) => {
            setFormData(prev => ({ ...prev, barcode: code }));
            setShowCameraScan(false);
          }}
          onClose={() => setShowCameraScan(false)}
        />
      )}

      {showListScan && (
        <CameraBarcodeScanner
          onDetected={handleListScan}
          onClose={() => setShowListScan(false)}
        />
      )}

      {showCategoryManager && (
        <CategoryManager
          items={items}
          categories={categories}
          onClose={() => setShowCategoryManager(false)}
          onSaved={fetchInventory}
        />
      )}

      {restockItem && (
        <Modal>
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" onClick={closeRestockModal}>
            <div
              className="bg-white rounded-2xl shadow-2xl w-full max-w-sm max-h-[85vh] flex flex-col"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-start justify-between p-5 border-b border-gray-200 flex-shrink-0">
                <div>
                  <h3 className="text-lg font-bold text-gray-800">Restock {restockItem.product_name}</h3>
                  <p className="text-sm text-gray-500">Currently {restockItem.current_stock} {restockItem.unit} in stock</p>
                </div>
                <button
                  onClick={closeRestockModal}
                  className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center p-2 rounded-lg hover:bg-gray-100 text-gray-500"
                  aria-label="Close"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="overflow-y-auto">
              <form onSubmit={handleRestock} className="p-5 space-y-4">
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">Units received *</label>
                  <input
                    type="number"
                    inputMode="decimal"
                    min="0"
                    step="any"
                    autoFocus
                    value={restockQty}
                    onChange={(e) => setRestockQty(parseInput(e.target.value))}
                    className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-indigo-500 focus:border-transparent"
                    placeholder="e.g. 10"
                  />
                  <p className="mt-1 text-xs text-gray-400">
                    New stock level: {restockItem.current_stock + toNum(restockQty)} {restockItem.unit}
                  </p>
                </div>

                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">Cost price per unit</label>
                  <input
                    type="number"
                    inputMode="decimal"
                    min="0"
                    step="any"
                    value={restockCost}
                    onChange={(e) => setRestockCost(parseInput(e.target.value))}
                    className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-indigo-500 focus:border-transparent"
                  />
                  <p className="mt-1 text-xs text-gray-400">Update this if you bought this batch at a different price.</p>
                </div>

                <div className="flex gap-2 pt-1">
                  <button
                    type="submit"
                    disabled={restocking}
                    className="flex-1 px-4 py-2.5 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white font-medium rounded-xl shadow-md hover:shadow-lg transition-all duration-200"
                  >
                    {restocking ? 'Saving...' : 'Add stock'}
                  </button>
                  <button
                    type="button"
                    onClick={closeRestockModal}
                    className="px-4 py-2.5 bg-gray-100 hover:bg-gray-200 text-gray-700 font-medium rounded-xl transition-all duration-200"
                  >
                    Cancel
                  </button>
                </div>
              </form>

              <div className="border-t border-gray-100 px-5 py-4">
                <h4 className="text-sm font-semibold text-gray-700 mb-2">Restock history</h4>
                {restockHistoryLoading ? (
                  <p className="text-sm text-gray-400">Loading…</p>
                ) : restockHistory.length === 0 ? (
                  <p className="text-sm text-gray-400">No restocks recorded yet for this item.</p>
                ) : (
                  <div className="space-y-2">
                    {restockHistory.map((entry) => (
                      <div key={entry.id} className="flex items-center justify-between gap-3 rounded-lg bg-gray-50 px-3 py-2">
                        <div>
                          <p className="text-sm font-medium text-gray-800">
                            +{entry.quantity} {restockItem.unit}
                          </p>
                          <p className="text-xs text-gray-400">{formatDate(entry.created_at, { year: 'numeric', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}</p>
                        </div>
                        <div className="text-right">
                          {entry.cost_price != null && (
                            <p className="text-xs text-gray-600">@ {formatCurrency(entry.cost_price)}</p>
                          )}
                          <p className="text-xs text-gray-400">{entry.previous_stock} → {entry.new_stock}</p>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
              </div>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
};

export default InventoryManagement;