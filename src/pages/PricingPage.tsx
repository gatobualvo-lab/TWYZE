import React from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { CheckCircle2, Smartphone, CreditCard, FileText } from 'lucide-react';
import { TIER_ORDER, TIER_LABELS, TIER_PITCH, TIER_PRICES, FREE_LIMITS } from '../services/subscription/entitlements';
import { usePageMeta } from '../utils/pageMeta';
import { MarketingNav, MarketingFooter } from '../components/marketing/MarketingChrome';

const BILLING_FAQS = [
  {
    question: 'How much does TrackWyze cost in Kenya?',
    answer: `Your first month is free with every feature. After that, stay on the Free plan for as long as you like (up to ${FREE_LIMITS.salesPerMonth} sales, ${FREE_LIMITS.products} products and ${FREE_LIMITS.customers} customers a month, at no cost), or choose Starter at KES ${TIER_PRICES.starter} a month or Business at KES ${TIER_PRICES.business.toLocaleString('en-US')} a month.`,
  },
  {
    question: 'Can I pay with M-Pesa?',
    answer: 'Yes. Choose a plan and TrackWyze sends an M-Pesa payment request (STK push) straight to your phone — enter your PIN and your plan activates immediately. Card payments and manual payment submission are also available.',
  },
  {
    question: 'What happens if my subscription lapses?',
    answer: "We email a reminder 3 days before your plan ends. If it isn't renewed, your account moves to the Free plan automatically — your data is never deleted for non-payment, and you can upgrade again at any time to get your paid features back.",
  },
  {
    question: 'Can I cancel or get a refund?',
    answer: 'Yes — cancel any time from Account Settings. See the Refund Policy for the details on cancellations, accidental charges and how refunds are processed.',
  },
];

const PricingPage: React.FC = () => {
  const navigate = useNavigate();
  usePageMeta({
    title: 'TrackWyze Pricing: Business Software from KES 500/month',
    description: 'TrackWyze pricing for Kenyan shops and small businesses. Free plan available, or Starter at KES 500/month and Business at KES 1,000/month. Pay by M-Pesa or card.',
    path: '/pricing',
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
            Simple pricing for Kenyan shops and small businesses
          </h1>
          <p className="mt-5 text-lg text-gray-600 max-w-2xl mx-auto leading-relaxed">
            TrackWyze is business management and point-of-sale software: sales, stock, expenses, customers,
            suppliers, invoices, quotations and receipts, with M-Pesa payments built in. Every new account gets a
            free first month with every feature unlocked.
          </p>
        </div>
      </section>

      <section className="pb-20">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6 max-w-5xl mx-auto items-stretch">
            {TIER_ORDER.map(tierKey => {
              const popular = tierKey === 'starter';
              return (
                <div
                  key={tierKey}
                  className={`relative rounded-2xl p-8 flex flex-col ${popular ? 'border-2 border-blue-600 shadow-lg shadow-blue-600/10 md:-translate-y-2' : 'border border-gray-200'}`}
                >
                  {popular && (
                    <div className="absolute -top-3 left-1/2 -translate-x-1/2 px-3 py-1 rounded-full bg-blue-600 text-white text-xs font-semibold">
                      Most Popular
                    </div>
                  )}
                  <h2 className="text-lg font-bold text-gray-900">{TIER_LABELS[tierKey]}</h2>
                  <p className="mt-1 text-sm text-gray-500">{TIER_PITCH[tierKey].tagline}</p>
                  <div className="mt-5 flex items-baseline gap-1">
                    <span className="text-4xl font-extrabold text-gray-900">KES {TIER_PRICES[tierKey].toLocaleString('en-US')}</span>
                    <span className="text-sm font-medium text-gray-500">{tierKey === 'free' ? 'always' : '/ month'}</span>
                  </div>
                  <ul className="mt-5 space-y-2 text-sm text-gray-700 flex-1">
                    {TIER_PITCH[tierKey].highlights.map(item => (
                      <li key={item} className="flex items-start gap-2">
                        <CheckCircle2 className="w-4 h-4 mt-0.5 flex-shrink-0 text-blue-600" aria-hidden="true" />
                        <span>{item}</span>
                      </li>
                    ))}
                  </ul>
                  <button
                    onClick={() => navigate('/login')}
                    className={`mt-8 w-full py-2.5 rounded-lg font-semibold text-sm transition ${
                      popular
                        ? 'bg-blue-600 hover:bg-blue-700 text-white shadow-sm shadow-blue-600/20'
                        : 'border border-gray-300 hover:bg-gray-50 text-gray-800'
                    }`}
                  >
                    {tierKey === 'free' ? 'Start free' : 'Start with a free month'}
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      <section className="py-16 bg-gray-50">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8">
          <h2 className="text-2xl font-extrabold tracking-tight text-gray-900 text-center">How you pay</h2>
          <div className="mt-10 grid gap-8 sm:grid-cols-3">
            <div className="text-center">
              <Smartphone className="w-8 h-8 mx-auto text-blue-600" />
              <h3 className="mt-3 font-bold text-gray-900">M-Pesa</h3>
              <p className="mt-2 text-sm text-gray-600">Choose a plan and get an STK push to your phone. Enter your PIN and you're activated.</p>
            </div>
            <div className="text-center">
              <CreditCard className="w-8 h-8 mx-auto text-blue-600" />
              <h3 className="mt-3 font-bold text-gray-900">Card</h3>
              <p className="mt-2 text-sm text-gray-600">Pay by card through our secure payment processor, Flutterwave. We never store your card details.</p>
            </div>
            <div className="text-center">
              <FileText className="w-8 h-8 mx-auto text-blue-600" />
              <h3 className="mt-3 font-bold text-gray-900">Manual payment</h3>
              <p className="mt-2 text-sm text-gray-600">Send proof of payment and our team confirms it &mdash; useful if neither option above works for you.</p>
            </div>
          </div>
        </div>
      </section>

      <section className="py-20">
        <div className="max-w-3xl mx-auto px-4 sm:px-6 lg:px-8">
          <h2 className="text-2xl font-extrabold tracking-tight text-gray-900 text-center">Billing questions</h2>
          <dl className="mt-10 space-y-8">
            {BILLING_FAQS.map(faq => (
              <div key={faq.question}>
                <dt className="font-bold text-gray-900">{faq.question}</dt>
                <dd className="mt-2 text-gray-600 leading-relaxed">{faq.answer}</dd>
              </div>
            ))}
          </dl>
          <p className="mt-10 text-center text-sm text-gray-500">
            See the full <Link to="/terms" className="text-blue-600 hover:underline">Terms of Service</Link> and{' '}
            <Link to="/refund" className="text-blue-600 hover:underline">Refund Policy</Link> for details.
          </p>
        </div>
      </section>

      <section className="py-16 bg-gray-900">
        <div className="max-w-3xl mx-auto px-4 sm:px-6 lg:px-8 text-center">
          <h2 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-white">Start your free month today</h2>
          <p className="mt-3 text-gray-300">No credit card needed. Works on any device.</p>
          <button
            onClick={() => navigate('/login')}
            className="mt-6 inline-flex items-center justify-center px-7 py-3.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold text-base transition"
          >
            Get Started for Free
          </button>
        </div>
      </section>

      <MarketingFooter />
    </div>
  );
};

export default PricingPage;
