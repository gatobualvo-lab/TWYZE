import React, { useEffect, useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { CheckCircle2, XCircle, Loader2 } from 'lucide-react';
import { getConnectionStatus } from '../services/integrations/storeConnectionService';

/** WooCommerce's /wc-auth/v1/authorize flow redirects the merchant's browser
 * here (return_url) once they approve or cancel in their own WP admin — at
 * that point woocommerce-callback has already (or is about to have) flipped
 * the connection to 'connected'/'error' server-side, so this just polls and
 * then sends them back into the app. */
const IntegrationCallbackPage: React.FC = () => {
  const { connectionId } = useParams<{ connectionId: string }>();
  const navigate = useNavigate();
  const [state, setState] = useState<'waiting' | 'connected' | 'failed'>('waiting');

  useEffect(() => {
    if (!connectionId) return;
    let cancelled = false;
    const deadline = Date.now() + 20000;

    const poll = async () => {
      while (!cancelled && Date.now() < deadline) {
        try {
          const status = await getConnectionStatus(connectionId);
          if (status === 'connected') { setState('connected'); return; }
          if (status === 'error' || status === 'disconnected') { setState('failed'); return; }
        } catch {
          // keep polling until the deadline
        }
        await new Promise(resolve => setTimeout(resolve, 1500));
      }
      if (!cancelled) setState('failed');
    };
    poll();
    return () => { cancelled = true; };
  }, [connectionId]);

  useEffect(() => {
    if (state === 'connected') {
      const timer = setTimeout(() => navigate('/integrations', { replace: true }), 1500);
      return () => clearTimeout(timer);
    }
  }, [state, navigate]);

  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-4 bg-gray-50 p-6 text-center dark:bg-gray-900">
      {state === 'waiting' && (
        <>
          <Loader2 className="h-10 w-10 animate-spin text-emerald-600" />
          <p className="text-gray-600 dark:text-gray-300">Finishing the connection…</p>
        </>
      )}
      {state === 'connected' && (
        <>
          <CheckCircle2 className="h-10 w-10 text-emerald-600" />
          <p className="font-medium text-gray-900 dark:text-gray-100">Store connected</p>
          <p className="text-sm text-gray-500">Taking you back to TrackWyze…</p>
        </>
      )}
      {state === 'failed' && (
        <>
          <XCircle className="h-10 w-10 text-red-500" />
          <p className="font-medium text-gray-900 dark:text-gray-100">Could not finish connecting</p>
          <p className="text-sm text-gray-500">Check the store's URL and try again from Integrations.</p>
          <button
            type="button"
            onClick={() => navigate('/integrations', { replace: true })}
            className="mt-2 rounded-lg bg-gray-900 px-4 py-2 text-sm font-medium text-white dark:bg-gray-100 dark:text-gray-900"
          >
            Back to Integrations
          </button>
        </>
      )}
    </div>
  );
};

export default IntegrationCallbackPage;
