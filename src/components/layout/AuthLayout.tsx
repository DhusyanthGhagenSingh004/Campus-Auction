import type { ReactNode } from 'react';

interface AuthLayoutProps {
  title: string;
  subtitle: string;
  children: ReactNode;
}

/**
 * Balanced 50/50 split-screen layout for authentication pages.
 * Renders the Campus Auction branding panel on desktop and a compact header on mobile.
 */
export default function AuthLayout({ title, subtitle, children }: AuthLayoutProps) {
  return (
    <div className="w-full min-h-screen grid grid-cols-1 lg:grid-cols-2">
      {/* Left — brand panel (hidden below lg) */}
      <div className="hidden lg:flex min-h-screen flex-col items-center justify-center bg-gradient-to-br from-primary-500 via-primary-600 to-primary-800 p-12 text-center text-white relative overflow-hidden">
        {/* Decorative circles */}
        <div className="pointer-events-none absolute -top-20 -left-20 h-72 w-72 rounded-full bg-white/5" />
        <div className="pointer-events-none absolute bottom-10 right-10 h-48 w-48 rounded-full bg-white/5" />
        <div className="pointer-events-none absolute bottom-40 left-20 h-32 w-32 rounded-full bg-white/10" />

        <div className="relative z-10 flex flex-col items-center space-y-6">
          <div className="flex h-20 w-20 items-center justify-center rounded-2xl bg-white/15 backdrop-blur-sm shadow-xl">
            <span className="text-4xl font-extrabold">C</span>
          </div>
          <h1 className="text-4xl font-bold tracking-tight">Campus Auction</h1>
          <p className="max-w-sm text-lg text-blue-100 leading-relaxed">
            Buy &amp; Sell Used Items within Campus
          </p>
          <p className="text-xs font-medium tracking-wide text-blue-200/90 pt-2">
            Verified campus students &bull; Live bidding &bull; Safe campus handover
          </p>
        </div>
      </div>

      {/* Right — form panel */}
      <div className="flex min-h-screen flex-col items-center justify-center bg-white p-6 sm:p-12">
        <div className="w-full max-w-md space-y-6 animate-fade-in">
          {/* Compact mobile brand header */}
          <div className="lg:hidden flex items-center gap-3 pb-2 border-b border-slate-100">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-primary-500 shadow-sm">
              <span className="text-xl font-extrabold text-white">C</span>
            </div>
            <div>
              <span className="block text-base font-bold text-primary-500">Campus Auction</span>
              <span className="block text-xs text-slate-500">Buy &amp; Sell Used Items within Campus</span>
            </div>
          </div>

          {/* Form heading */}
          <div>
            <h2 className="text-3xl font-bold text-slate-900">{title}</h2>
            <p className="text-sm text-slate-500 mt-1.5">{subtitle}</p>
          </div>

          {children}
        </div>
      </div>
    </div>
  );
}
