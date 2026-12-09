/**
 * Shared corporate footer rendered on authenticated workspace and login screens
 * (automatically hidden during print output via `.no-print`).
 */
// Core React library for functional component typing
import React from 'react';
// Corporate Euro Bangla iT brand logo pill
import { BrandLogo } from './BrandLogo.tsx';

// Optional DOM id and spacing overrides passed by parent layout shells
interface AppFooterProps {
  id?: string;
  className?: string;
}

/** Renders the three-column EuroBangla IT footer with brand lockup, platform subtitle, and copyright. */
export const AppFooter: React.FC<AppFooterProps> = ({ id, className = '' }) => {
  return (
    <footer
      id={id}
      className={`no-print w-full bg-gradient-to-r from-[#04163c] via-[#071f52] to-[#04163c] border-t border-blue-900/70 text-white ${className}`}
    >
      <div className="max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-8 py-4">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4 lg:gap-5">
          {/* Left: Company Branding */}
          <div className="flex items-center shrink-0">
            <BrandLogo size="md" variant="onDark" />
          </div>

          {/* Vertical Divider 1 */}
          <div className="hidden lg:block h-9 w-px bg-white/25 shrink-0" aria-hidden="true" />

          {/* Center: System Name & Platform Subtitle */}
          <div className="min-w-0 lg:flex-1">
            <div className="text-xs sm:text-[13px] font-semibold text-white tracking-tight leading-snug">
              Spinning Production Performance Monitoring, Analysis &amp; Exception Detection System
            </div>
            <div className="text-xs text-slate-300 mt-0.5">
              An Industrial Production Analytics Platform
            </div>
          </div>

          {/* Vertical Divider 2 */}
          <div className="hidden lg:block h-9 w-px bg-white/25 shrink-0" aria-hidden="true" />

          {/* Right: Copyright */}
          <div className="flex items-center lg:justify-end shrink-0">
            <p className="text-xs text-slate-300 whitespace-nowrap">
              © 2026 EuroBangla IT. All rights reserved.
            </p>

          </div>
        </div>
      </div>
    </footer>
  );
};
