import React, { useState } from 'react';
import { X, ShoppingBag, Globe, Copy, Check, ArrowLeft } from 'lucide-react';
import toast from 'react-hot-toast';
import Modal from '../ui/Modal';
import { connectGenericStore, startWooCommerceConnect, type GenericConnectResult } from '../../services/integrations/storeConnectionService';

type Step = 'choose' | 'woocommerce' | 'generic' | 'generic-done';

interface Props {
  onClose: () => void;
  onConnected: () => void;
}

const CopyField: React.FC<{ label: string; value: string }> = ({ label, value }) => {
  const [copied, setCopied] = useState(false);
  return (
    <div>
      <label className="mb-1 block text-xs font-medium text-gray-500">{label}</label>
      <div className="flex items-center gap-2">
        <code className="flex-1 truncate rounded-lg bg-gray-100 px-3 py-2 text-xs dark:bg-gray-700">{value}</code>
        <button
          type="button"
          onClick={() => {
            navigator.clipboard.writeText(value).catch(() => null);
            setCopied(true);
            setTimeout(() => setCopied(false), 1500);
          }}
          className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-lg border border-gray-200 text-gray-500 hover:bg-gray-50 dark:border-gray-600"
        >
          {copied ? <Check className="h-4 w-4 text-emerald-600" /> : <Copy className="h-4 w-4" />}
        </button>
      </div>
    </div>
  );
};

const AddStoreFlow: React.FC<Props> = ({ onClose, onConnected }) => {
  const [step, setStep] = useState<Step>('choose');
  const [storeName, setStoreName] = useState('');
  const [storeUrl, setStoreUrl] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [genericResult, setGenericResult] = useState<GenericConnectResult | null>(null);

  const handleWooCommerceSubmit = async () => {
    if (!storeUrl.trim()) {
      toast.error('Enter your store URL');
      return;
    }
    setSubmitting(true);
    try {
      const { authorizeUrl } = await startWooCommerceConnect(storeUrl.trim(), storeName.trim());
      // WooCommerce's own docs call for a top-level redirect here, not a popup —
      // its approve screen refuses to render inside most embedded contexts.
      window.location.href = authorizeUrl;
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Could not start the connection');
      setSubmitting(false);
    }
  };

  const handleGenericSubmit = async () => {
    setSubmitting(true);
    try {
      const result = await connectGenericStore(storeName.trim() || 'My website');
      setGenericResult(result);
      setStep('generic-done');
      onConnected();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Could not create the connection');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal>
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={onClose}>
        <div className="w-full max-w-md rounded-2xl bg-white p-5 shadow-xl dark:bg-gray-800" onClick={e => e.stopPropagation()}>
          <div className="mb-4 flex items-center justify-between">
            <h3 className="text-lg font-semibold text-gray-900 dark:text-gray-100">
              {step === 'choose' && 'Connect a store'}
              {step === 'woocommerce' && 'Connect WooCommerce'}
              {step === 'generic' && 'Connect any other site'}
              {step === 'generic-done' && 'Connected'}
            </h3>
            <button type="button" onClick={onClose} className="rounded-lg p-1 text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-700">
              <X className="h-5 w-5" />
            </button>
          </div>

          {step === 'choose' && (
            <div className="space-y-3">
              <button
                type="button"
                onClick={() => setStep('woocommerce')}
                className="flex w-full items-center gap-3 rounded-xl border border-gray-200 p-4 text-left hover:border-emerald-400 hover:bg-emerald-50 dark:border-gray-600 dark:hover:bg-gray-700"
              >
                <ShoppingBag className="h-6 w-6 text-emerald-600" />
                <div>
                  <p className="font-medium text-gray-900 dark:text-gray-100">WooCommerce</p>
                  <p className="text-sm text-gray-500 dark:text-gray-400">One click — approve from your WordPress admin</p>
                </div>
              </button>
              <button
                type="button"
                onClick={() => setStep('generic')}
                className="flex w-full items-center gap-3 rounded-xl border border-gray-200 p-4 text-left hover:border-emerald-400 hover:bg-emerald-50 dark:border-gray-600 dark:hover:bg-gray-700"
              >
                <Globe className="h-6 w-6 text-blue-600" />
                <div>
                  <p className="font-medium text-gray-900 dark:text-gray-100">Any other website</p>
                  <p className="text-sm text-gray-500 dark:text-gray-400">Shopify, Wix, Squarespace, or a custom site — via a webhook URL (works great with Zapier's "Webhooks by Zapier")</p>
                </div>
              </button>
            </div>
          )}

          {step === 'woocommerce' && (
            <div className="space-y-4">
              <button type="button" onClick={() => setStep('choose')} className="flex items-center gap-1 text-sm text-gray-500 hover:text-gray-700">
                <ArrowLeft className="h-3.5 w-3.5" /> Back
              </button>
              <div>
                <label className="mb-1 block text-sm font-medium text-gray-700 dark:text-gray-300">Store URL</label>
                <input
                  type="text"
                  value={storeUrl}
                  onChange={e => setStoreUrl(e.target.value)}
                  placeholder="yourstore.co.ke"
                  className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm dark:border-gray-600 dark:bg-gray-700"
                />
              </div>
              <div>
                <label className="mb-1 block text-sm font-medium text-gray-700 dark:text-gray-300">Name (optional)</label>
                <input
                  type="text"
                  value={storeName}
                  onChange={e => setStoreName(e.target.value)}
                  placeholder="My shop"
                  className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm dark:border-gray-600 dark:bg-gray-700"
                />
              </div>
              <p className="text-xs text-gray-500">You'll be taken to your own WordPress admin to approve the connection, then brought straight back here.</p>
              <button
                type="button"
                onClick={handleWooCommerceSubmit}
                disabled={submitting}
                className="w-full rounded-lg bg-emerald-600 py-2.5 text-sm font-medium text-white hover:bg-emerald-700 disabled:opacity-50"
              >
                {submitting ? 'Redirecting…' : 'Continue to WooCommerce'}
              </button>
            </div>
          )}

          {step === 'generic' && (
            <div className="space-y-4">
              <button type="button" onClick={() => setStep('choose')} className="flex items-center gap-1 text-sm text-gray-500 hover:text-gray-700">
                <ArrowLeft className="h-3.5 w-3.5" /> Back
              </button>
              <div>
                <label className="mb-1 block text-sm font-medium text-gray-700 dark:text-gray-300">What should we call this site?</label>
                <input
                  type="text"
                  value={storeName}
                  onChange={e => setStoreName(e.target.value)}
                  placeholder="My website"
                  className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm dark:border-gray-600 dark:bg-gray-700"
                />
              </div>
              <p className="text-xs text-gray-500">We'll give you a webhook URL and a key — send us a POST request for each new order (or connect it through Zapier's "Webhooks by Zapier" action) and it'll show up here as a sale.</p>
              <button
                type="button"
                onClick={handleGenericSubmit}
                disabled={submitting}
                className="w-full rounded-lg bg-emerald-600 py-2.5 text-sm font-medium text-white hover:bg-emerald-700 disabled:opacity-50"
              >
                {submitting ? 'Creating…' : 'Create connection'}
              </button>
            </div>
          )}

          {step === 'generic-done' && genericResult && (
            <div className="space-y-4">
              <p className="text-sm text-gray-600 dark:text-gray-300">Send a <code className="rounded bg-gray-100 px-1 dark:bg-gray-700">POST</code> request to this URL for every new order:</p>
              <CopyField label="Webhook URL" value={`${genericResult.webhookUrl}?key=${genericResult.apiKey}`} />
              <details className="rounded-lg bg-gray-50 p-3 text-xs text-gray-600 dark:bg-gray-700/50 dark:text-gray-300">
                <summary className="cursor-pointer font-medium">Expected request body</summary>
                <pre className="mt-2 overflow-x-auto whitespace-pre-wrap">{`{
  "external_order_id": "1234",
  "customer_name": "Jane Doe",
  "customer_phone": "254712345678",
  "items": [
    { "sku": "PROD-001", "name": "Blue chair", "quantity": 1, "unit_price": 3500 }
  ],
  "payment_status": "paid"
}`}</pre>
              </details>
              <p className="text-xs text-gray-500">The SKU must match a product already in your TrackWyze inventory — anything that doesn't match shows up under "Needs review" instead of being skipped.</p>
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

export default AddStoreFlow;
