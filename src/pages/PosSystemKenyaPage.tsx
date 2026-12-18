import React from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowRight, Smartphone, Receipt, Package, Users, CheckCircle2 } from 'lucide-react';
import { usePageMeta } from '../utils/pageMeta';
import { MarketingNav, MarketingFooter } from '../components/marketing/MarketingChrome';

const FEATURES = [
  {
    icon: Smartphone,
    title: 'Sell and get paid by M-Pesa',
    description: 'Record a sale on your phone, tablet or computer and take payment by M-Pesa STK push, card or cash — all in the same place.',
  },
  {
    icon: Receipt,
    title: 'Invoices, quotations and receipts',
    description: 'Create and send professional invoices, quotations and receipts, with your own logo and colours on Starter and Business plans.',
  },
  {
    icon: Package,
    title: 'Stock tracked automatically',
    description: 'Every sale updates your inventory in real time, so you always know what you have left without counting by hand.',
  },
  {
    icon: Users,
    title: 'Customers and suppliers in one place',
    description: 'Keep a record of who buys from you, who you owe, and your sales history for every customer.',
  },
];

const PosSystemKenyaPage: React.FC = () => {
  const navigate = useNavigate();
  usePageMeta({
    title: 'POS System for Shops in Kenya | TrackWyze',
    description: 'TrackWyze is a point-of-sale system for Kenyan shops and dukas: record sales, accept M-Pesa, print or send receipts, and track stock automatically. Free to start.',
    path: '/pos-system-kenya',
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
            A POS system built for Kenyan shops
          </h1>
          <p className="mt-5 text-lg text-gray-600 max-w-2xl mx-auto leading-relaxed">
            TrackWyze is point-of-sale and business management software for small businesses in Kenya &mdash; a
            duka, a retail shop, a salon or a wholesaler. Record every sale, accept M-Pesa, and see what you're
            really making, all from your phone or computer.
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
            Why Kenyan shop owners use TrackWyze instead of a notebook
          </h2>
          <ul className="mt-8 space-y-4 text-gray-700">
            {[
              'Know your real profit, not just sales, after every expense is counted.',
              'Stock levels update themselves, so you stop guessing what to reorder.',
              'M-Pesa payments are recorded automatically — no copying numbers from your phone into a book.',
              'Your records are backed up online, not lost if a notebook is damaged or misplaced.',
              'Works on any device, and stays in sync if you or your staff use more than one.',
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
            See TrackWyze pricing for your shop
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

export default PosSystemKenyaPage;
