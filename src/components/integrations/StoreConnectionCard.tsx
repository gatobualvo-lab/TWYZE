import React from 'react';
import { ShoppingBag, Globe, Trash2, AlertCircle } from 'lucide-react';
import type { StoreConnection } from '../../services/integrations/storeConnectionService';

const PLATFORM_LABEL: Record<StoreConnection['platform'], string> = {
  woocommerce: 'WooCommerce',
  shopify: 'Shopify',
  generic: 'Generic webhook',
};

const PLATFORM_ICON: Record<StoreConnection['platform'], React.ComponentType<{ className?: string }>> = {
  woocommerce: ShoppingBag,
  shopify: ShoppingBag,
  generic: Globe,
};

const STATUS_STYLE: Record<StoreConnection['status'], string> = {
  connected: 'bg-emerald-100 text-emerald-700',
  pending: 'bg-amber-100 text-amber-700',
  error: 'bg-red-100 text-red-700',
  disconnected: 'bg-gray-100 text-gray-600',
};

const STATUS_LABEL: Record<StoreConnection['status'], string> = {
  connected: 'Connected',
  pending: 'Connecting…',
  error: 'Error',
  disconnected: 'Disconnected',
};

interface Props {
  connection: StoreConnection;
  onDisconnect: (connection: StoreConnection) => void;
  disconnecting: boolean;
}

const StoreConnectionCard: React.FC<Props> = ({ connection, onDisconnect, disconnecting }) => {
  const Icon = PLATFORM_ICON[connection.platform];
  return (
    <div className="flex items-start justify-between gap-3 rounded-xl border border-gray-200 bg-white p-4 dark:border-gray-700 dark:bg-gray-800">
      <div className="flex items-start gap-3 min-w-0">
        <div className="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-lg bg-gray-100 dark:bg-gray-700">
          <Icon className="h-5 w-5 text-gray-600 dark:text-gray-300" />
        </div>
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <p className="truncate font-medium text-gray-900 dark:text-gray-100">{connection.storeName || PLATFORM_LABEL[connection.platform]}</p>
            <span className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-medium ${STATUS_STYLE[connection.status]}`}>{STATUS_LABEL[connection.status]}</span>
          </div>
          <p className="truncate text-sm text-gray-500 dark:text-gray-400">
            {PLATFORM_LABEL[connection.platform]}
            {connection.storeUrl ? ` · ${connection.storeUrl.replace(/^https?:\/\//, '')}` : ''}
          </p>
          <p className="mt-1 text-xs text-gray-400">
            {connection.lastOrderAt ? `Last order ${new Date(connection.lastOrderAt).toLocaleString()}` : 'No orders received yet'}
          </p>
          {connection.status === 'error' && connection.lastError && (
            <p className="mt-1 flex items-center gap-1 text-xs text-red-600"><AlertCircle className="h-3.5 w-3.5" />{connection.lastError}</p>
          )}
        </div>
      </div>
      <button
        type="button"
        onClick={() => onDisconnect(connection)}
        disabled={disconnecting}
        aria-label={`Disconnect ${connection.storeName || PLATFORM_LABEL[connection.platform]}`}
        className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-lg text-gray-400 hover:bg-red-50 hover:text-red-600 disabled:opacity-50"
      >
        <Trash2 className="h-4 w-4" />
      </button>
    </div>
  );
};

export default StoreConnectionCard;
