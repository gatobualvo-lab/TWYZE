import React from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowRight, AlertTriangle, TrendingDown, Package, Search, CheckCircle2 } from 'lucide-react';
import { usePageMeta } from '../utils/pageMeta';
import { MarketingNav, MarketingFooter } from '../components/marketing/MarketingChrome';

const FEATURES = [
  {
    icon: Package,
    title: 'Stock updates itself',
    description: 'Every sale and restock adjusts your stock count automatically — no manual recount at the end of the day.',
  },
  {
    icon: AlertTriangle,
    title: 'Low-stock alerts',
    description: "Set a reorder level for each product. TrackWyze flags anything at or below it, so you reorder before you run out, not after.",
  },
  {
    icon: Search,
    title: 'Find any product by barcode or SKU',
    description: 'Scan a barcode with your phone camera or a USB/Bluetooth scanner to look up a product, restock it, or add it as new.',
  },
  {
    icon: TrendingDown,
    title: 'See what is actually selling',
    description: 'Track which products move fast and which are sitting on the shelf, so your money isn’t tied up in stock nobody wants.',
  },
];

const InventoryManagementKenyaPage: React.FC = () => {
  const navigate = useNavigate();
  usePageMeta({
    title: 'Inventory Management Software for Kenyan Shops | TrackWyze',
    description: 'Track stock, get low-stock alerts, and scan barcodes with TrackWyze, inventory management software for small businesses in Kenya. Free to start.',
    path: '/inventory-management-kenya',
  });

  return (
    <div className="min-h-screen bg-white">
      <MarketingNav />

      <section className="relative overflow-hidden">
        <div
          aria-hidden
          className="absolute inset-0 -z-10 bg-[radial-gradient(ellipse_at_top_right,_rgba(14,159,110,0.16),_transparent_60%),radial-gradient(ellipse_at_bottom_left,_rgba(245,165,36,0.12),_transparent_60%)]"
        />
        <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 pt-12 pb-16 text-center">
          <h1 className="text-4xl sm:text-5xl font-extrabold tracking-tight text-gray-900 leading-[1.05]">
            Stock control software for Kenyan shops
          </h1>
          <p className="mt-5 text-lg text-gray-600 max-w-2xl mx-auto leading-relaxed">
            TrackWyze is inventory management software for small businesses in Kenya. Know exactly what you have,
            get alerted before you run out, and stop losing money to stock you can't account for.
          </p>
          <div className="mt-8 flex flex-col sm:flex-row gap-3 justify-center">
            <button
              onClick={() => navigate('/login')}
              className="inline-flex items-center justify-center gap-2 px-7 py-3.5 rounded-xl bg-gradient-to-b from-blue-500 to-blue-700 hover:shadow-glow text-white font-bold text-base shadow-lg transition"
            >
              Get Started for Free
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      </section>

      <section className="py-16 bg-gray-50">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
            {FEATURES.map(({ icon: Icon, title, description }) => (
              <div key={title} className="rounded-2xl bg-white p-6 ring-1 ring-gray-200">
                <Icon className="w-7 h-7 text-blue-600" aria-hidden="true" />
                <h2 className="mt-4 text-base font-bold text-gray-900">{title}</h2>
                <p className="mt-2 text-sm text-gray-600 leading-relaxed">{description}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="py-20">
        <div className="max-w-3xl mx-auto px-4 sm:px-6 lg:px-8">
          <h2 className="text-2xl font-extrabold tracking-tight text-gray-900 text-center">
            How stock tracking works in TrackWyze
          </h2>
          <ul className="mt-8 space-y-4 text-gray-700">
            {[
              'Add a product once, with a starting stock count and a reorder level.',
              'Every sale reduces stock automatically; every restock increases it — both logged with a history.',
              'Products at or below their reorder level show up under "Low Stock Items" so you can act before you run out.',
              'Scan a barcode or SKU to find a product instantly, whether you’re restocking it or recording a sale.',
            ].map(point => (
              <li key={point} className="flex items-start gap-3">
                <CheckCircle2 className="w-5 h-5 mt-0.5 flex-shrink-0 text-emerald-500" aria-hidden="true" />
                <span>{point}</span>
              </li>
            ))}
          </ul>
        </div>
      </section>

      <section className="py-16 bg-gray-900">
        <div className="max-w-3xl mx-auto px-4 sm:px-6 lg:px-8 text-center">
          <h2 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-white">
            Stop guessing what's in stock
          </h2>
          <p className="mt-3 text-gray-300">Free to start, then from KES 500 a month.</p>
          <button
            onClick={() => navigate('/pricing')}
            className="mt-6 inline-flex items-center justify-center px-7 py-3.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold text-base transition"
          >
            View Pricing
          </button>
        </div>
      </section>

      <MarketingFooter />
    </div>
  );
};

export default InventoryManagementKenyaPage;
