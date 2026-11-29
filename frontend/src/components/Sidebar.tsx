/**
 * Collapsible navy left navigation rail grouping core operational modules,
 * RBAC-restricted governance links, and session sign-out controls.
 */
import React from 'react';
import {
  Home,
  UploadCloud,
  CheckCircle2,
  PieChart,
  AlertTriangle,
  Wrench,
  FileSpreadsheet,
  FileCheck2,
  Sliders,
  LogOut,
  GitCompare,
  X
} from 'lucide-react';
import { UserSession } from '../types/index.ts';
import { BrandLogo } from './BrandLogo.tsx';

interface SidebarProps {
  activeTab: string;
  setActiveTab: (tab: string) => void;
  isOpen: boolean;
  onCloseMobile?: () => void;
  currentUser?: UserSession;
  onLogout?: () => void;
  unreadNotificationsCount?: number;
}

/**
 * Collapsible navy left navigation sidebar exposing grouped analytical modules
 * and disabling RBAC-restricted audit navigation for unauthorized roles.
 */
export const Sidebar: React.FC<SidebarProps> = ({
  activeTab,
  setActiveTab,
  isOpen,
  onCloseMobile,
  currentUser,
  onLogout,
  unreadNotificationsCount = 0
}) => {
  /** Activates the chosen module tab and auto-closes the drawer on mobile viewports. */
  const handleSelectTab = (tabId: string) => {
    setActiveTab(tabId);
    if (onCloseMobile && window.matchMedia('(max-width: 767px)').matches) onCloseMobile();
  };

  return (
    <>
      {/* Mobile Backdrop */}
      {isOpen && (
        <div
          className="fixed inset-0 bg-slate-950/60 backdrop-blur-xs z-40 md:hidden"
          onClick={onCloseMobile}
        />
      )}

      {/* Sidebar Container */}
      <aside
        className={`fixed top-0 bottom-0 left-0 z-50 w-64 md:w-16 lg:w-64 bg-[#0a1e3f] text-white flex flex-col justify-between transition-[transform,width] duration-300 ease-in-out border-r border-[#152e59] shadow-2xl ${
          isOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
        aria-label="Main navigation"
      >
        {/* Top Brand Logo Section */}
        <div className="p-4 md:max-lg:px-1.5 md:max-lg:py-3 border-b border-[#142d54]">
          <div className="flex items-center justify-between gap-2 md:max-lg:justify-center">
            <BrandLogo
              size="md"
              variant="onDark"
              className="md:max-lg:px-1 md:max-lg:py-1"
              imgClassName="h-7 md:max-lg:h-2.5 lg:h-7 w-auto object-contain"
            />
            <button
              type="button"
              onClick={onCloseMobile}
              aria-label="Close navigation sidebar"
              title="Close navigation sidebar"
              className="ml-auto p-2 rounded-lg text-slate-300 hover:text-white hover:bg-white/10 transition-colors cursor-pointer md:hidden"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Navigation Items List with Approved Hierarchical Groups */}
        <nav className="flex-1 px-3 py-2 md:max-lg:px-2 space-y-3 overflow-y-auto custom-sidebar-scroll text-xs">
          {/* Top-Level Dashboard */}
          <div>
            <button
              onClick={() => handleSelectTab('dashboard')}
              title="Dashboard"
              className={`w-full flex items-center gap-2.5 px-3 py-2 md:max-lg:justify-center md:max-lg:px-1 rounded-xl text-xs font-semibold transition-all cursor-pointer text-left group ${
                activeTab === 'dashboard'
                  ? 'bg-blue-600 text-white shadow-md shadow-blue-600/30 font-bold'
                  : 'text-slate-300 hover:text-white hover:bg-white/5'
              }`}
            >
              <Home className={`w-4 h-4 shrink-0 ${activeTab === 'dashboard' ? 'text-white' : 'text-slate-400 group-hover:text-white'}`} />
              <span className="truncate md:max-lg:hidden">Dashboard</span>
            </button>
          </div>

          {/* GROUP 1: PRODUCTION DATA */}
          <div className="space-y-1">
            <div className="px-2 py-0.5 text-[9px] font-black uppercase tracking-wider text-blue-300/50 font-mono md:max-lg:hidden">
              Production Data
            </div>

            <button
              onClick={() => handleSelectTab('import')}
              title="Data Import"
              className={`w-full flex items-center gap-2.5 px-3 py-1.5 md:max-lg:justify-center md:max-lg:px-1 rounded-lg text-xs font-medium transition-all cursor-pointer text-left group ${
                activeTab === 'import'
                  ? 'bg-blue-600 text-white font-bold shadow-xs'
                  : 'text-slate-300 hover:text-white hover:bg-white/5'
              }`}
            >
              <UploadCloud className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate md:max-lg:hidden">Data Import</span>
            </button>

            <button
              onClick={() => handleSelectTab('validation')}
              title="Validation Lab"
              className={`w-full flex items-center gap-2.5 px-3 py-1.5 md:max-lg:justify-center md:max-lg:px-1 rounded-lg text-xs font-medium transition-all cursor-pointer text-left group ${
                activeTab === 'validation'
                  ? 'bg-blue-600 text-white font-bold shadow-xs'
                  : 'text-slate-300 hover:text-white hover:bg-white/5'
              }`}
            >
              <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate md:max-lg:hidden">Validation Lab</span>
            </button>

            <button
              onClick={() => handleSelectTab('analysis')}
              title="KPI Calculation & Analysis"
              className={`w-full flex items-center gap-2.5 px-3 py-1.5 md:max-lg:justify-center md:max-lg:px-1 rounded-lg text-xs font-medium transition-all cursor-pointer text-left group ${
                activeTab === 'analysis'
                  ? 'bg-blue-600 text-white font-bold shadow-xs'
                  : 'text-slate-300 hover:text-white hover:bg-white/5'
              }`}
            >
              <PieChart className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate md:max-lg:hidden">KPI Calculation &amp; Analysis</span>
            </button>
          </div>

          {/* GROUP 2: PERFORMANCE MONITORING */}
          <div className="space-y-1">
            <div className="px-2 py-0.5 text-[9px] font-black uppercase tracking-wider text-blue-300/50 font-mono md:max-lg:hidden">
              Performance Monitoring
            </div>

            <button
              onClick={() => handleSelectTab('rules')}
              title="Threshold Configuration"
              className={`w-full flex items-center gap-2.5 px-3 py-1.5 md:max-lg:justify-center md:max-lg:px-1 rounded-lg text-xs font-medium transition-all cursor-pointer text-left group ${
                activeTab === 'rules'
                  ? 'bg-blue-600 text-white font-bold shadow-xs'
                  : 'text-slate-300 hover:text-white hover:bg-white/5'
              }`}
            >
              <Sliders className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate md:max-lg:hidden">Threshold Configuration</span>
            </button>

            <button
              onClick={() => handleSelectTab('exceptions')}
              title="Exception Detection"
              className={`w-full flex items-center gap-2.5 px-3 py-1.5 md:max-lg:justify-center md:max-lg:px-1 rounded-lg text-xs font-medium transition-all cursor-pointer text-left group ${
                activeTab === 'exceptions'
                  ? 'bg-blue-600 text-white font-bold shadow-xs'
                  : 'text-slate-300 hover:text-white hover:bg-white/5'
              }`}
            >
              <AlertTriangle className="w-3.5 h-3.5 shrink-0 text-amber-400" />
              <span className="truncate md:max-lg:hidden">Exception Detection</span>
            </button>

            <button
              onClick={() => handleSelectTab('comparison')}
              title="Machine Analysis"
              className={`w-full flex items-center gap-2.5 px-3 py-1.5 md:max-lg:justify-center md:max-lg:px-1 rounded-lg text-xs font-medium transition-all cursor-pointer text-left group ${
                activeTab === 'comparison'
                  ? 'bg-blue-600 text-white font-bold shadow-xs'
                  : 'text-slate-300 hover:text-white hover:bg-white/5'
              }`}
            >
              <GitCompare className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate md:max-lg:hidden">Machine Analysis</span>
            </button>

            <button
              onClick={() => handleSelectTab('maintenance')}
              title="Maintenance Analysis"
              className={`w-full flex items-center gap-2.5 px-3 py-1.5 md:max-lg:justify-center md:max-lg:px-1 rounded-lg text-xs font-medium transition-all cursor-pointer text-left group ${
                activeTab === 'maintenance'
                  ? 'bg-blue-600 text-white font-bold shadow-xs'
                  : 'text-slate-300 hover:text-white hover:bg-white/5'
              }`}
            >
              <Wrench className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate md:max-lg:hidden">Maintenance Analysis</span>
            </button>
          </div>

          {/* GROUP 3: OPERATIONS & GOVERNANCE */}
          <div className="space-y-1">
            <div className="px-2 py-0.5 text-[9px] font-black uppercase tracking-wider text-blue-300/50 font-mono md:max-lg:hidden">
              Operations &amp; Governance
            </div>

            <button
              onClick={() => handleSelectTab('reports')}
              title="Reports & Export"
              className={`w-full flex items-center gap-2.5 px-3 py-1.5 md:max-lg:justify-center md:max-lg:px-1 rounded-lg text-xs font-medium transition-all cursor-pointer text-left group ${
                activeTab === 'reports'
                  ? 'bg-blue-600 text-white font-bold shadow-xs'
                  : 'text-slate-300 hover:text-white hover:bg-white/5'
              }`}
            >
              <FileSpreadsheet className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate md:max-lg:hidden">Reports &amp; Export</span>
            </button>

            <button
              type="button"
              disabled={!currentUser?.permissions.canAccessAuditLogs}
              onClick={() => handleSelectTab('audit')}
              title={
                currentUser?.permissions.canAccessAuditLogs
                  ? 'Audit Tracker & Activity Log'
                  : 'Audit Tracker & Activity Log (access restricted)'
              }
              aria-label="Audit Tracker & Activity Log"
              className={`w-full flex items-center gap-2.5 px-3 py-1.5 md:max-lg:justify-center md:max-lg:px-1 rounded-lg text-xs font-medium transition-all text-left group ${
                activeTab === 'audit' || activeTab === 'security'
                  ? 'bg-blue-600 text-white font-bold shadow-xs'
                  : currentUser?.permissions.canAccessAuditLogs
                    ? 'text-slate-300 hover:text-white hover:bg-white/5 cursor-pointer'
                    : 'text-slate-500 opacity-70 cursor-not-allowed'
              }`}
            >
              <FileCheck2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span className="truncate md:max-lg:hidden">Audit Tracker &amp; Activity Log</span>
              {currentUser?.permissions.canAccessAuditLogs && unreadNotificationsCount > 0 && (
                <span className="ml-auto px-1.5 py-0.2 bg-rose-500 text-white text-[9px] font-bold rounded-full">
                  {unreadNotificationsCount}
                </span>
              )}
            </button>
          </div>
        </nav>

        {/* Bottom Section */}
        <div className="p-3 md:max-lg:p-2 border-t border-[#142d54] space-y-2">
          {onLogout && (
            <button
              onClick={onLogout}
              type="button"
              title="Log Out"
              aria-label="Log Out"
              className="w-full py-1.5 px-2.5 text-[11px] text-slate-300 hover:text-white hover:bg-rose-500/15 rounded-lg transition-colors flex items-center justify-center gap-1.5 cursor-pointer font-semibold"
            >
              <LogOut className="w-3.5 h-3.5 text-rose-300" />
              <span>Log Out</span>
            </button>
          )}
        </div>
      </aside>
    </>
  );
};
