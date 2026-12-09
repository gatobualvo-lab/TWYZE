import Spinner from './ui/Spinner';
import { getAccountCurrency } from '../utils/accountCurrency';
import React, { useState, useEffect } from 'react';
import { DollarSign, Calendar, Save, Receipt, ScanLine, Camera, Image as ImageIcon } from 'lucide-react';
import { supabase } from '../utils/supabase';
import toast from 'react-hot-toast';
import { toNum, parseInput, NumericInput } from '../utils/numberInput';
import { listProjects, type Project } from '../services/projects/projectService';
import { enqueueWrite, isNetworkError } from '../services/offline/offlineQueue';
import { scanReceiptImage, ReceiptScanError, type ScannedReceiptItem } from '../services/receipts/scanReceipt';
import { useFormErrors } from '../hooks/useFormErrors';
import FieldError from './ui/FieldError';

interface GeneralExpenseFormData {
  expense_type: string;
  amount: NumericInput;
  date: string;
  notes: string;
  project_id: string;
}

const EXPENSE_TYPES = [
  'Rent',
  'Utilities',
  'Salaries',
  'Internet',
  'Transport',
  'Packaging',
  'Office Supplies',
  'Maintenance',
  'Insurance',
  'Licenses',
  'Subscriptions',
  'Marketing Materials',
  'Professional Services',
  'Bank Charges',
  'Other'
];

const GeneralExpenseForm: React.FC = () => {
  const [formData, setFormData] = useState<GeneralExpenseFormData>({
    expense_type: '',
    amount: '',
    date: new Date().toISOString().split('T')[0],
    notes: '',
    project_id: ''
  });

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isScanning, setIsScanning] = useState(false);
  // Only set when a scan finds more than one item with its own price — lets the user record
  // them as separate expenses instead of the one combined row the main form always saves.
  const [scannedItems, setScannedItems] = useState<Array<ScannedReceiptItem & { include: boolean }>>([]);
  const { errors, fail, field, formRef } = useFormErrors<'expense_type' | 'amount' | 'date'>();
  const [userExpenseTypes, setUserExpenseTypes] = useState<string[]>([]);
  const [projects, setProjects] = useState<Project[]>([]);

  useEffect(() => {
    fetchUserExpenseTypes();
    listProjects().then(setProjects).catch(() => setProjects([]));
  }, []);

  const fetchUserExpenseTypes = async () => {
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return;

      const { data } = await supabase
        .from('user_expense_types')
        .select('name')
        .eq('user_id', user.id)
        .order('name');

      setUserExpenseTypes(data?.map(item => item.name) || []);
    } catch (error) {
      console.error('Error fetching user expense types:', error);
    }
  };

  const handleInputChange = (field: keyof GeneralExpenseFormData, value: any) => {
    setFormData(prev => ({ ...prev, [field]: value }));
  };

  const addNewExpenseType = async (expenseType: string) => {
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return;

      const { error } = await supabase
        .from('user_expense_types')
        .insert({ user_id: user.id, name: expenseType });

      if (!error) {
        setUserExpenseTypes(prev => [...prev, expenseType]);
        toast.success('Expense type added to your list');
      }
    } catch (error) {
      console.error('Error adding expense type:', error);
    }
  };

  const handleScanReceipt = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setIsScanning(true);
    try {
      const result = await scanReceiptImage(file);
      if (!result.isReceipt) {
        toast.error("Couldn't read a receipt in that photo. Try again closer, flat, and in good light.");
        return;
      }
      const itemNames = result.items.map(i => i.name);
      const details = [result.vendor, itemNames.length ? itemNames.join(', ') : ''].filter(Boolean).join(' — ');
      setFormData(prev => ({
        ...prev,
        expense_type: result.expenseType || prev.expense_type,
        amount: result.total,
        date: result.date || prev.date,
        notes: details || prev.notes,
      }));
      // Only worth offering the per-item breakdown when the receipt actually priced more than one line.
      const itemized = result.items.length > 1 && result.items.some(i => i.amount > 0);
      setScannedItems(itemized ? result.items.map(i => ({ ...i, include: i.amount > 0 })) : []);
      if (result.currency && result.currency !== getAccountCurrency()) {
        toast(`The receipt is in ${result.currency}. The amount was not converted, so please check it.`, { icon: '⚠️', duration: 6000 });
      } else {
        toast.success('Receipt read. Please check the details, then save.');
      }
    } catch (error) {
      toast.error(error instanceof ReceiptScanError ? error.message : 'Could not read the receipt');
    } finally {
      setIsScanning(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    
    const problems: { expense_type?: string; amount?: string; date?: string } = {};
    if (!formData.expense_type.trim()) problems.expense_type = 'Choose or type what this expense was for';
    if (toNum(formData.amount) <= 0) problems.amount = 'Enter an amount greater than 0';
    if (!formData.date) problems.date = 'Pick the date of the expense';
    if (Object.keys(problems).length > 0) {
      toast.error('Please fix the highlighted fields');
      return fail(problems);
    }

    setIsSubmitting(true);

    try {
      // getUser() round-trips to the server, which fails outright while
      // offline — fall back to the locally persisted session so a queued
      // expense doesn't get blocked by the connectivity check itself.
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
        toast.error('You must be logged in to add expenses');
        return;
      }

      // Add new expense type if it doesn't exist (best-effort — skipped
      // offline since it needs its own round-trip; it'll just re-run next
      // time this expense type is used while online).
      if (!userExpenseTypes.includes(formData.expense_type) && !EXPENSE_TYPES.includes(formData.expense_type)) {
        await addNewExpenseType(formData.expense_type).catch(() => {});
      }

      const expenseData = {
        id: crypto.randomUUID(),
        user_id: userId,
        ...formData,
        amount: toNum(formData.amount),
        project_id: formData.project_id || null
      };

      const { error } = await supabase
        .from('general_expenses')
        .insert(expenseData);

      if (error) {
        if (!isNetworkError(error)) throw error;
        enqueueWrite({
          id: expenseData.id,
          kind: 'general_expense',
          table: 'general_expenses',
          payload: expenseData,
          label: `${formData.expense_type} — ${getAccountCurrency()} ${toNum(formData.amount)}`,
        });
        toast.success("Saved offline — will sync when you're back online", { duration: 5000 });
      } else {
        toast.success('General expense recorded successfully!');
      }

      // Reset form
      setFormData({
        expense_type: '',
        amount: 0,
        date: new Date().toISOString().split('T')[0],
        notes: '',
        project_id: ''
      });
      setScannedItems([]);

    } catch (error: any) {
      console.error('Error adding general expense:', error);
      toast.error(error.message || 'Failed to record general expense');
    } finally {
      setIsSubmitting(false);
    }
  };

  const updateScannedItem = (index: number, patch: Partial<ScannedReceiptItem & { include: boolean }>) => {
    setScannedItems(prev => prev.map((item, i) => (i === index ? { ...item, ...patch } : item)));
  };

  const handleSaveSeparateExpenses = async () => {
    const toSave = scannedItems.filter(item => item.include && item.amount > 0);
    if (toSave.length === 0) {
      toast.error('Pick at least one item with an amount greater than 0');
      return;
    }
    if (!formData.expense_type.trim()) {
      toast.error('Choose what these expenses were for first');
      return;
    }
    if (!formData.date) {
      toast.error('Pick the date of the expense first');
      return;
    }

    setIsSubmitting(true);
    try {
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
        toast.error('You must be logged in to add expenses');
        return;
      }

      if (!userExpenseTypes.includes(formData.expense_type) && !EXPENSE_TYPES.includes(formData.expense_type)) {
        await addNewExpenseType(formData.expense_type).catch(() => {});
      }

      const rows = toSave.map(item => ({
        id: crypto.randomUUID(),
        user_id: userId,
        expense_type: formData.expense_type,
        amount: item.amount,
        date: formData.date,
        notes: item.name,
        project_id: formData.project_id || null,
      }));

      const { error } = await supabase.from('general_expenses').insert(rows);

      if (error) {
        if (!isNetworkError(error)) throw error;
        rows.forEach(row => enqueueWrite({
          id: row.id,
          kind: 'general_expense',
          table: 'general_expenses',
          payload: row,
          label: `${row.expense_type} — ${getAccountCurrency()} ${row.amount}`,
        }));
        toast.success(`Saved ${rows.length} expenses offline — will sync when you're back online`, { duration: 5000 });
      } else {
        toast.success(`${rows.length} expenses recorded successfully!`);
      }

      setFormData({
        expense_type: '',
        amount: 0,
        date: new Date().toISOString().split('T')[0],
        notes: '',
        project_id: ''
      });
      setScannedItems([]);
    } catch (error: any) {
      console.error('Error adding itemized expenses:', error);
      toast.error(error.message || 'Failed to record expenses');
    } finally {
      setIsSubmitting(false);
    }
  };

  const allExpenseTypes = [...new Set([...EXPENSE_TYPES, ...userExpenseTypes])].sort();

  return (
    <div className="max-w-2xl mx-auto">
      <div className="bg-white rounded-xl shadow-lg p-6">
        <div className="flex items-center gap-3 mb-6">
          <div className="p-3 rounded-lg bg-orange-100">
            <Receipt className="w-6 h-6 text-orange-600" />
          </div>
          <div>
            <h2 className="text-xl font-semibold text-gray-800">Record General Expense</h2>
            <p className="text-gray-600">Track your business operating expenses</p>
          </div>
        </div>

        <form ref={formRef} onSubmit={handleSubmit} className="space-y-6" noValidate>
          {/* Scan receipt */}
          <div className={`rounded-lg border-2 border-dashed border-orange-300 bg-orange-50 p-4 ${isScanning ? 'opacity-70 pointer-events-none' : ''}`}>
            <span className="mb-3 flex items-center gap-3">
              <ScanLine className="w-6 h-6 text-orange-600" />
              <span className="text-sm font-semibold text-gray-800">{isScanning ? 'Reading receipt...' : 'Scan a receipt'}</span>
            </span>
            <div className="flex gap-2">
              <label className="flex flex-1 items-center justify-center gap-2 rounded-lg bg-orange-600 px-3 py-2 text-sm font-medium text-white cursor-pointer hover:bg-orange-700 transition">
                <Camera className="w-4 h-4" /> Take photo
                <input type="file" accept="image/png,image/jpeg,image/webp" capture="environment" className="hidden" onChange={handleScanReceipt} disabled={isScanning} />
              </label>
              <label className="flex flex-1 items-center justify-center gap-2 rounded-lg border border-orange-300 bg-white px-3 py-2 text-sm font-medium text-orange-700 cursor-pointer hover:bg-orange-100 transition">
                <ImageIcon className="w-4 h-4" /> Choose from gallery
                <input type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={handleScanReceipt} disabled={isScanning} />
              </label>
            </div>
          </div>

          {/* Itemized receipt: offer to split into separate expenses instead of one combined row */}
          {scannedItems.length > 0 && (
            <div className="rounded-lg border border-orange-200 bg-orange-50/60 p-4 space-y-3">
              <p className="text-sm font-semibold text-gray-800">
                This receipt has {scannedItems.length} items — record them as separate expenses instead of one combined one?
              </p>
              <div className="space-y-2">
                {scannedItems.map((item, index) => (
                  <div key={index} className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={item.include}
                      onChange={(e) => updateScannedItem(index, { include: e.target.checked })}
                      className="h-4 w-4 flex-shrink-0 rounded border-gray-300"
                      aria-label={`Include ${item.name || 'this item'}`}
                    />
                    <input
                      type="text"
                      value={item.name}
                      onChange={(e) => updateScannedItem(index, { name: e.target.value })}
                      placeholder="Item name"
                      className="flex-1 min-w-0 px-2 py-1.5 text-sm border border-gray-300 rounded-lg"
                    />
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      value={item.amount || ''}
                      onChange={(e) => updateScannedItem(index, { amount: toNum(parseInput(e.target.value)) })}
                      placeholder="0.00"
                      className="w-28 px-2 py-1.5 text-sm border border-gray-300 rounded-lg"
                    />
                  </div>
                ))}
              </div>
              <button
                type="button"
                onClick={handleSaveSeparateExpenses}
                disabled={isSubmitting}
                className="w-full flex items-center justify-center gap-2 px-4 py-2 bg-orange-600 hover:bg-orange-700 disabled:bg-orange-400 text-white text-sm font-medium rounded-lg transition-colors"
              >
                <Save className="w-4 h-4" />
                Save {scannedItems.filter(item => item.include).length} separate expenses
              </button>
              <p className="text-xs text-gray-500">Or ignore this and use "Record Expense" below to save it as one combined expense instead.</p>
            </div>
          )}

          {/* Expense Type */}
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-2">
              <Receipt className="w-4 h-4 inline mr-1" />
              Expense Type *
            </label>
            <input {...field('expense_type')}
              type="text"
              list="expense-types"
              value={formData.expense_type}
              onChange={(e) => handleInputChange('expense_type', e.target.value)}
              className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-orange-500 focus:border-transparent"
              placeholder="Select or enter expense type"
              required
            />
            <FieldError name="expense_type" message={errors.expense_type} />
            <datalist id="expense-types">
              {allExpenseTypes.map(type => (
                <option key={type} value={type} />
              ))}
            </datalist>
          </div>

          {/* Amount */}
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-2">
              <DollarSign className="w-4 h-4 inline mr-1" />
              Amount ({getAccountCurrency()}) *
            </label>
            <input {...field('amount')}
              type="number"
              min="0"
              step="0.01"
              value={formData.amount}
              onChange={(e) => handleInputChange('amount', parseInput(e.target.value))}
              className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-orange-500 focus:border-transparent"
              placeholder="0.00"
              required
            />
            <FieldError name="amount" message={errors.amount} />
          </div>

          {/* Date */}
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-2">
              <Calendar className="w-4 h-4 inline mr-1" />
              Expense Date *
            </label>
            <input {...field('date')}
              type="date"
              value={formData.date}
              onChange={(e) => handleInputChange('date', e.target.value)}
              className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-orange-500 focus:border-transparent"
              required
            />
            <FieldError name="date" message={errors.date} />
          </div>

          {/* Notes */}
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-2">
              Notes (Optional)
            </label>
            <textarea
              value={formData.notes}
              onChange={(e) => handleInputChange('notes', e.target.value)}
              rows={3}
              className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-orange-500 focus:border-transparent"
              placeholder="Additional details about this expense..."
            />
          </div>

          {/* Project */}
          {projects.length > 0 && (
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-2">
                Project (Optional)
              </label>
              <select
                value={formData.project_id}
                onChange={(e) => handleInputChange('project_id', e.target.value)}
                className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-orange-500 focus:border-transparent"
              >
                <option value="">No project</option>
                {projects.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
            </div>
          )}

          {/* Submit Button */}
          <div className="flex justify-end">
            <button
              type="submit"
              disabled={isSubmitting}
              className="flex items-center gap-2 px-6 py-3 bg-orange-600 hover:bg-orange-700 disabled:bg-orange-400 text-white font-medium rounded-lg transition-colors"
            >
              {isSubmitting ? (
                <>
                  <Spinner className="w-4 h-4" tone="light" />
                  Recording...
                </>
              ) : (
                <>
                  <Save className="w-4 h-4" />
                  Record Expense
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

export default GeneralExpenseForm;