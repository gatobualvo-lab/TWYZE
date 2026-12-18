import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { LogIn, Menu, X } from 'lucide-react';
import Logo from '../brand/Logo';

// Shared nav + footer for the standalone marketing pages (/pricing, /pos-system-kenya,
// /inventory-management-kenya, and others like them). /landing keeps its own nav with
// in-page section links; these pages are simpler and always link to other real routes.

const LINKS = [
  { to: '/landing', label: 'Home' },
  { to: '/pricing', label: 'Pricing' },
  { to: '/help', label: 'Help' },
];

export const MarketingNav: React.FC = () => {
  const navigate = useNavigate();
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);

  return (
    <nav className="sticky top-0 z-30 bg-white/80 backdrop-blur border-b border-gray-100 safe-pt">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="flex justify-between items-center h-16">
          <Link to="/landing" aria-label="TrackWyze home">
            <Logo markClassName="w-9 h-9" wordmarkClassName="text-[22px]" />
          </Link>

          <div className="hidden md:flex items-center gap-8 text-sm font-medium text-gray-600">
            {LINKS.map(link => (
              <Link key={link.to} to={link.to} className="hover:text-gray-900 transition">
                {link.label}
              </Link>
            ))}
          </div>

          <div className="flex items-center gap-2 sm:gap-3">
            <button
              onClick={() => navigate('/login')}
              className="hidden sm:inline-flex px-3 sm:px-4 py-2 text-sm font-semibold text-gray-700 hover:text-gray-900 transition"
            >
              <LogIn className="w-4 h-4 inline mr-1" />
              Login
            </button>
            <button
              onClick={() => navigate('/login')}
              className="px-4 py-2 text-sm font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg shadow-sm shadow-blue-600/20 transition"
            >
              Get Started
            </button>
            <button
              onClick={() => setIsMobileMenuOpen(open => !open)}
              className="md:hidden p-2 -mr-2 text-gray-600 hover:text-gray-900"
              aria-label={isMobileMenuOpen ? 'Close menu' : 'Open menu'}
              aria-expanded={isMobileMenuOpen}
            >
              {isMobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>
          </div>
        </div>

        {isMobileMenuOpen && (
          <div className="md:hidden pb-4 flex flex-col gap-1 text-sm font-medium text-gray-700 animate-slide-up">
            {LINKS.map(link => (
              <Link
                key={link.to}
                to={link.to}
                onClick={() => setIsMobileMenuOpen(false)}
                className="text-left px-2 py-2.5 rounded-lg hover:bg-gray-50"
              >
                {link.label}
              </Link>
            ))}
            <button
              onClick={() => { setIsMobileMenuOpen(false); navigate('/login'); }}
              className="text-left px-2 py-2.5 rounded-lg hover:bg-gray-50 sm:hidden"
            >
              <LogIn className="w-4 h-4 inline mr-1.5" />
              Login
            </button>
          </div>
        )}
      </div>
    </nav>
  );
};

export const MarketingFooter: React.FC = () => (
  <footer className="border-t border-gray-100 bg-gray-50">
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10 flex flex-col sm:flex-row items-center justify-between gap-4">
      <Link to="/landing" aria-label="TrackWyze home">
        <Logo markClassName="w-8 h-8" wordmarkClassName="text-lg" />
      </Link>
      <div className="flex flex-wrap items-center justify-center gap-x-6 gap-y-2 text-sm text-gray-500">
        <Link to="/pricing" className="hover:text-gray-900 transition">Pricing</Link>
        <Link to="/help" className="hover:text-gray-900 transition">Help Center</Link>
        <Link to="/terms" className="hover:text-gray-900 transition">Terms</Link>
        <Link to="/privacy" className="hover:text-gray-900 transition">Privacy</Link>
        <Link to="/refund" className="hover:text-gray-900 transition">Refunds</Link>
      </div>
      <p className="text-sm text-gray-500">&copy; {new Date().getFullYear()} TrackWyze. All rights reserved.</p>
    </div>
  </footer>
);
