/**
 * Sticky top navigation header with sidebar toggle, active module breadcrumb,
 * unread notification trigger, and authenticated RBAC profile menu.
 */
// React state hook for the authenticated user profile popover
import React, { useState } from 'react';
// Workspace header, alert bell, RBAC shield, and sign-out icons
import {
  Menu,
  Bell,
  ChevronDown,
  Shield,
  ShieldCheck,
  Lock,
  LogOut,
  ExternalLink
} from 'lucide-react';
// Authenticated session contract driving RBAC permission readout
import { UserSession } from '../types/index.ts';
// Default user avatar thumbnail bundled by Vite
import userAvatar from '../assets/images/avatar_supervisor_1793045552534.jpg';

// Header navigation, notification trigger, and session action callbacks
interface HeaderProps {
  activeTab: string;
  onOpenNotifications?: () => void;
  notificationCount?: number;
  currentUser?: UserSession;
  onToggleSidebar?: () => void;
  isSidebarOpen?: boolean;
  onLogout?: () => void;
  onGoToPublicLanding?: () => void;
}

/**
 * Top workspace header rendering the sidebar collapse toggle, active module breadcrumb,
 * unread alert counter, and authenticated user RBAC permissions menu.
 */
export const Header: React.FC<HeaderProps> = ({
  activeTab,
  onOpenNotifications,
  notificationCount = 0,
  currentUser,
  onToggleSidebar,
  isSidebarOpen = true,
  onLogout,
  onGoToPublicLanding
}) => {
  // Controls visibility of the authenticated profile and RBAC permissions popover
  const [isUserMenuOpen, setIsUserMenuOpen] = useState(false);

  return (
    <header className="no-print sticky top-0 z-40 bg-white border-b border-slate-200/80 shadow-2xs">
      <div className="px-4 sm:px-6 lg:px-8">
        <div className="flex items-center justify-between h-16">
          {/* Left Zone: Hamburger Sidebar Toggle + Breadcrumb */}
          <div className="flex items-center gap-3">
            <button
              onClick={onToggleSidebar}
              title="Toggle Navigation Sidebar"
              aria-label={isSidebarOpen ? 'Collapse navigation sidebar' : 'Expand navigation sidebar'}
              aria-expanded={isSidebarOpen}
              className="p-2 rounded-xl text-slate-700 hover:text-slate-900 hover:bg-slate-100 transition-colors cursor-pointer"
            >
              <Menu className="w-5 h-5" />
            </button>

            <div className="hidden sm:flex items-center">
              <span className="text-xs font-bold text-slate-900">
                {activeTab === 'dashboard' && 'Executive Dashboard'}
                {activeTab === 'import' && 'Data Import & ERP Ingestion'}
                {activeTab === 'validation' && 'Validation Lab & Quarantine'}
                {activeTab === 'analysis' && 'KPI Calculation & Analysis'}
                {activeTab === 'rules' && 'Threshold Configuration'}
                {activeTab === 'exceptions' && 'Exception Detection'}
                {activeTab === 'comparison' && 'Machine Analysis'}
                {activeTab === 'reports' && 'Reports & Export'}
                {(activeTab === 'audit' || activeTab === 'security' || activeTab === 'notifications') && 'Audit Tracker & Activity Log'}
              </span>
            </div>
          </div>

          {/* Right Zone: System Online Pill, Notification Bell, User Avatar */}
          <div className="flex items-center gap-3.5">
            {/* System Online Status Pill */}
            <div className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-medium bg-emerald-50 text-emerald-800 border border-emerald-200">
              <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
              <span>System Online</span>
            </div>

            {/* Notification Bell with Red Badge */}
            <button
              onClick={onOpenNotifications}
              title="Audit Tracker & Activity Log · In-App Notifications & Alert Activity"
              className="relative p-2 rounded-full text-slate-600 hover:text-slate-900 hover:bg-slate-100 transition-colors cursor-pointer"
            >
              <Bell className="w-5 h-5" />
              {notificationCount > 0 && (
                <span className="absolute top-1 right-1 w-4 h-4 bg-rose-600 text-white rounded-full text-[9px] font-bold flex items-center justify-center font-mono">
                  {notificationCount}
                </span>
              )}
            </button>

            {/* User Profile Avatar Pill */}
            {currentUser && (
              <div className="relative">
                <button
                  onClick={() => setIsUserMenuOpen(!isUserMenuOpen)}
                  className="flex items-center gap-2.5 p-1 sm:pr-2.5 rounded-full hover:bg-slate-100 transition-colors cursor-pointer group"
                >
                  <img
                    src={userAvatar}
                    alt={currentUser.name}
                    className="w-8 h-8 rounded-full object-cover border border-slate-200 shadow-2xs"
                  />
                  <div className="text-left hidden md:block">
                    <div className="text-xs font-bold text-slate-900 group-hover:text-blue-600 transition-colors leading-tight truncate max-w-[150px]">
                      {currentUser.name}
                    </div>
                    <div className="text-[10px] text-slate-500 font-medium leading-tight">
                      {currentUser.roleTitle}
                    </div>
                  </div>
                  <ChevronDown className="w-3.5 h-3.5 text-slate-400 group-hover:text-slate-600" />
                </button>

                {/* Dropdown Menu */}
                {isUserMenuOpen && (
                  <>
                    <div
                      className="fixed inset-0 z-40"
                      onClick={() => setIsUserMenuOpen(false)}
                    />
                    <div className="absolute right-0 mt-2 w-76 bg-white rounded-2xl border border-slate-200 shadow-xl z-50 p-2 text-xs divide-y divide-slate-100">
                      <div className="p-3 pb-2.5">
                        <div className="flex items-center justify-between">
                          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1">
                            <Shield className="w-3 h-3 text-blue-600" /> Authenticated Session
                          </span>
                          <span className={`text-[9px] px-1.5 py-0.2 rounded font-semibold font-mono ${
                            currentUser.role === 'admin' ? 'bg-blue-100 text-blue-800' : 'bg-emerald-100 text-emerald-800'
                          }`}>
                            {currentUser.role === 'admin' ? 'ADMIN' : 'PRODUCTION MANAGER'}
                          </span>
                        </div>
                        <div className="font-bold text-slate-900 text-xs mt-1 truncate">
                          {currentUser.name}
                        </div>
                        <div className="text-[11px] text-slate-500 truncate">
                          {currentUser.email}
                        </div>
                        <div className="text-[10px] text-slate-400 truncate mt-0.5">
                          {currentUser.department}
                        </div>
                      </div>

                      {/* Read-only DB-backed RBAC Authorization Summary */}
                      <div className="py-2.5 px-3 space-y-1.5 bg-slate-50/70">
                        <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1">
                          <ShieldCheck className="w-3 h-3 text-emerald-600" /> FastAPI RBAC Permissions
                        </div>
                        <div className="grid grid-cols-1 gap-1 text-[11px]">
                          <div className="flex items-center justify-between text-slate-600">
                            <span>Threshold Configuration</span>
                            <span className={`font-semibold ${currentUser.permissions.canConfigureThresholds ? 'text-emerald-700' : 'text-amber-700'}`}>
                              {currentUser.permissions.canConfigureThresholds ? 'Allowed' : 'Read-Only'}
                            </span>
                          </div>
                          <div className="flex items-center justify-between text-slate-600">
                            <span>Validation Edits &amp; Imports</span>
                            <span className={`font-semibold ${currentUser.permissions.canEditRecords ? 'text-emerald-700' : 'text-amber-700'}`}>
                              {currentUser.permissions.canEditRecords ? 'Allowed' : 'Restricted'}
                            </span>
                          </div>
                          <div className="flex items-center justify-between text-slate-600">
                            <span>User &amp; Role Governance</span>
                            <span className={`font-semibold ${currentUser.permissions.canManageUsers || currentUser.permissions.isAdmin ? 'text-emerald-700' : 'text-amber-700'}`}>
                              {currentUser.permissions.canManageUsers || currentUser.permissions.isAdmin ? 'Allowed' : 'Admin Only'}
                            </span>
                          </div>
                          <div className="flex items-center justify-between text-slate-600">
                            <span>Audit Logs &amp; Exports</span>
                            <span className={`font-semibold ${currentUser.permissions.canAccessAuditLogs ? 'text-emerald-700' : 'text-amber-700'}`}>
                              {currentUser.permissions.canAccessAuditLogs ? 'Allowed' : 'Restricted'}
                            </span>
                          </div>
                        </div>
                        <div className="pt-1 flex items-center gap-1 text-[10px] text-slate-400">
                          <Lock className="w-3 h-3 shrink-0" />
                          <span>Enforced server-side from database role</span>
                        </div>
                      </div>

                      {/* Action Links */}
                      <div className="py-1.5 space-y-0.5">
                        {onGoToPublicLanding && (
                          <button
                            onClick={() => {
                              onGoToPublicLanding();
                              setIsUserMenuOpen(false);
                            }}
                            className="w-full px-2 py-1.5 text-left rounded-lg text-slate-700 hover:bg-slate-50 flex items-center gap-2 cursor-pointer"
                          >
                            <ExternalLink className="w-3.5 h-3.5 text-slate-500" />
                            <span>View Public Landing Page</span>
                          </button>
                        )}

                        {onLogout && (
                          <button
                            onClick={() => {
                              onLogout();
                              setIsUserMenuOpen(false);
                            }}
                            className="w-full px-2 py-1.5 text-left rounded-lg text-rose-700 hover:bg-rose-50 flex items-center gap-2 font-medium cursor-pointer"
                          >
                            <LogOut className="w-3.5 h-3.5 text-rose-500" />
                            <span>Log Out of System</span>
                          </button>
                        )}
                      </div>
                    </div>
                  </>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </header>
  );
};
