/**
 * Split-screen authentication gateway integrating Supabase Auth sign-in, password
 * recovery, Remember Me storage preferences, and FastAPI RBAC session hydration.
 */
// React hooks for auth form state and URL recovery-mode synchronization
import React, { useEffect, useState } from 'react';
// Lucide icons for credential fields, status banners, and mill highlight bullets
import {
  TrendingUp,
  ShieldCheck,
  LineChart,
  Mail,
  Lock,
  Eye,
  EyeOff,
  LogIn,
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  KeyRound
} from 'lucide-react';
// Authenticated RBAC session payload shape returned by FastAPI
import { UserSession } from '../types/index.ts';
// Shared corporate footer
import { AppFooter } from './AppFooter.tsx';
// EuroBangla IT brand emblem component
import { BrandLogo } from './BrandLogo.tsx';
// Authenticated API fetch wrapper
import { apiFetch } from '../utils/api.ts';
// Supabase client, config diagnostics, and Remember Me persistence helpers
import {
  clearRememberMePreference,
  isSupabaseConfigured,
  setRememberMePreference,
  supabase,
  supabaseConfigError
} from '../utils/supabaseClient.ts';
// Hero background photo for the left branding panel
import spinningMillImage from '../assets/images/spinning_mill_facility_1793045552260.jpg';

// Callback and initial state props passed from App.tsx
interface LoginPageProps {
  onLoginSuccess: (user: UserSession) => void; // Navigates into workspace after RBAC sync
  onBackToLanding: () => void; // Returns to PublicLandingView
  initialErrorMessage?: string | null; // Optional auth failure or expired-session notice
  isPasswordRecoveryMode?: boolean; // Opens directly in password reset update mode
  onPasswordResetComplete?: () => void; // Clears recovery URL state once password is saved
}

// Active card mode: standard sign-in, forgot-password email request, or recovery password update
type AuthFormMode = 'signin' | 'forgot' | 'recovery';

// Split-screen login, password-reset request, and recovery update page
export const LoginPage: React.FC<LoginPageProps> = ({
  onLoginSuccess,
  onBackToLanding,
  initialErrorMessage = null,
  isPasswordRecoveryMode = false,
  onPasswordResetComplete
}) => {
  // Current form panel ('signin' | 'forgot' | 'recovery')
  const [formMode, setFormMode] = useState<AuthFormMode>(
    isPasswordRecoveryMode ? 'recovery' : 'signin'
  );
  // Controlled credential & recovery input values
  const [email, setEmail] = useState<string>('');
  const [password, setPassword] = useState<string>('');
  const [newPassword, setNewPassword] = useState<string>('');
  const [confirmPassword, setConfirmPassword] = useState<string>('');
  // Password visibility toggles for sign-in and recovery inputs
  const [showPassword, setShowPassword] = useState<boolean>(false);
  const [showNewPassword, setShowNewPassword] = useState<boolean>(false);
  // Controls whether Supabase session persists across browser restarts
  const [rememberMe, setRememberMe] = useState<boolean>(false);
  // Request submission spinner & inline status banners
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(initialErrorMessage);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  // Switch immediately into password-update mode when returning from a Supabase recovery link
  useEffect(() => {
    if (isPasswordRecoveryMode) {
      setFormMode('recovery');
      setErrorMessage(null);
      setSuccessMessage(null);
    }
  }, [isPasswordRecoveryMode]);

  // Display session expiration or authorization failures passed down from App.tsx
  useEffect(() => {
    if (initialErrorMessage) {
      setErrorMessage(initialErrorMessage);
    }
  }, [initialErrorMessage]);

  /**
   * Exchanges a valid Supabase JWT for the database-backed FastAPI RBAC session profile
   * and records an immutable login event in the audit log.
   */
  const syncWithFastApi = async (accessToken?: string): Promise<UserSession> => {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json'
    };
    if (accessToken) {
      headers.Authorization = `Bearer ${accessToken}`;
    }

    const res = await apiFetch('/api/auth/sync', {
      method: 'POST',
      headers,
      body: JSON.stringify({ recordLoginEvent: true })
    });

    const data = await res.json().catch(() => null);
    if (!res.ok) {
      throw new Error(
        data?.detail ||
          data?.message ||
          (res.status === 403
            ? 'Your account does not have active authorization to access this workspace.'
            : res.status >= 500
            ? 'Backend authorization service is temporarily unavailable.'
            : 'Unable to verify user authorization with FastAPI.')
      );
    }

    if (!data?.success || !data?.user) {
      throw new Error('Unexpected authorization response from server. Please try again.');
    }

    return data.user as UserSession;
  };

  /**
   * Authenticates the user against Supabase Auth and verifies backend RBAC access,
   * rolling back the Supabase session if the backend rejects the account.
   */
  const handleAuthenticate = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);
    setSuccessMessage(null);

    if (!isSupabaseConfigured || !supabase) {
      setErrorMessage(
        supabaseConfigError ||
          'Supabase authentication is not configured for this environment.'
      );
      return;
    }

    const trimmedEmail = email.trim();
    if (!trimmedEmail) {
      setErrorMessage('Please enter your email address.');
      return;
    }
    if (!trimmedEmail.includes('@')) {
      setErrorMessage('Please enter a valid email address registered in Supabase Auth.');
      return;
    }

    if (!password) {
      setErrorMessage('Please enter your password.');
      return;
    }

    setIsLoading(true);
    try {
      setRememberMePreference(rememberMe);
      const { data, error } = await supabase.auth.signInWithPassword({
        email: trimmedEmail,
        password
      });

      if (error) {
        clearRememberMePreference();
        const rawMsg = (error.message || '').toLowerCase();
        if (rawMsg.includes('invalid login credentials')) {
          setErrorMessage('Invalid email address or password.');
        } else if (rawMsg.includes('email not confirmed')) {
          setErrorMessage('Please confirm your email address before signing in.');
        } else {
          setErrorMessage(error.message || 'Authentication failed. Please try again.');
        }
        return;
      }

      if (!data.session?.access_token) {
        clearRememberMePreference();
        setErrorMessage('Authentication succeeded without an active session token. Please try again.');
        return;
      }

      try {
        const userSession = await syncWithFastApi(data.session.access_token);
        onLoginSuccess(userSession);
      } catch (syncError: any) {
        await supabase.auth.signOut().catch(() => undefined);
        clearRememberMePreference();
        setErrorMessage(
          syncError?.message ||
            'Unable to complete RBAC authorization with the backend API.'
        );
      }
    } catch {
      clearRememberMePreference();
      setErrorMessage(
        'Unable to reach the authentication service. Please verify connectivity and try again.'
      );
    } finally {
      setIsLoading(false);
    }
  };

  /** Dispatches a Supabase password-recovery email pointing back to this login route. */
  const handleSendPasswordReset = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);
    setSuccessMessage(null);

    if (!isSupabaseConfigured || !supabase) {
      setErrorMessage(
        supabaseConfigError ||
          'Supabase authentication is not configured for this environment.'
      );
      return;
    }

    const trimmedEmail = email.trim();
    if (!trimmedEmail || !trimmedEmail.includes('@')) {
      setErrorMessage('Please enter your registered email address.');
      return;
    }

    setIsLoading(true);
    try {
      const redirectTo = `${window.location.origin}/?view=login&type=recovery`;
      const { error } = await supabase.auth.resetPasswordForEmail(trimmedEmail, {
        redirectTo
      });

      if (error) {
        setErrorMessage(error.message || 'Unable to send password reset email.');
        return;
      }

      setSuccessMessage(
        `If an account exists for ${trimmedEmail}, a password reset link has been sent. Open the link in your email to set a new password.`
      );
    } catch {
      setErrorMessage('Unable to reach Supabase Auth to send the reset link.');
    } finally {
      setIsLoading(false);
    }
  };

  /** Applies the user's new password via Supabase Auth and re-syncs the FastAPI session if active. */
  const handleUpdatePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);
    setSuccessMessage(null);

    if (!isSupabaseConfigured || !supabase) {
      setErrorMessage(
        supabaseConfigError ||
          'Supabase authentication is not configured for this environment.'
      );
      return;
    }

    if (newPassword.length < 8) {
      setErrorMessage('New password must be at least 8 characters long.');
      return;
    }

    if (newPassword !== confirmPassword) {
      setErrorMessage('New password and confirmation do not match.');
      return;
    }

    setIsLoading(true);
    try {
      const { data, error } = await supabase.auth.updateUser({
        password: newPassword
      });

      if (error) {
        setErrorMessage(error.message || 'Unable to update password. Please request a fresh reset link.');
        return;
      }

      setRememberMePreference(true);
      onPasswordResetComplete?.();

      const {
        data: { session }
      } = await supabase.auth.getSession();

      if (session?.access_token || data.user) {
        try {
          const userSession = await syncWithFastApi(session?.access_token);
          onLoginSuccess(userSession);
          return;
        } catch {
          // Fall through cleanly to Sign In screen with success banner
        }
      }

      setNewPassword('');
      setConfirmPassword('');
      setFormMode('signin');
      setSuccessMessage('Your password has been updated. Please sign in with your new password.');
    } catch {
      setErrorMessage('Unable to update password right now. Please try again.');
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex flex-col justify-between bg-[#f4f8ff] text-slate-900 selection:bg-blue-600 selection:text-white">
      {/* Main Split-Screen Workspace */}
      <div className="flex-1 flex flex-col lg:flex-row relative overflow-hidden">
        {/* Left Section: Industrial Spinning Mill Branding */}
        <section className="relative w-full lg:w-[54%] xl:w-[55%] bg-[#061a44] text-white flex flex-col justify-center overflow-hidden">
          {/* Spinning Mill Machinery & Yarn Cones Photo */}
          <img
            src={spinningMillImage}
            alt="Spinning mill yarn cones and ring frame machinery"
            className="absolute inset-0 w-full h-full object-cover object-center scale-[1.03] pointer-events-none select-none"
          />

          {/* Dark Navy / Blue Gradient Overlay matching reference depth */}
          <div
            className="absolute inset-0 pointer-events-none"
            style={{
              background:
                'linear-gradient(95deg, rgba(4, 21, 56, 0.95) 0%, rgba(5, 27, 70, 0.88) 42%, rgba(9, 43, 108, 0.52) 78%, rgba(12, 58, 138, 0.36) 100%)'
            }}
          />
          <div
            className="absolute inset-0 pointer-events-none"
            style={{
              background:
                'linear-gradient(180deg, rgba(4, 18, 48, 0.45) 0%, rgba(4, 18, 48, 0.1) 50%, rgba(4, 18, 48, 0.55) 100%)'
            }}
          />

          {/* Bottom-Left Layered Sweeping Blue Accent Waves */}
          <svg
            viewBox="0 0 900 220"
            preserveAspectRatio="none"
            aria-hidden="true"
            className="absolute bottom-0 left-0 w-full h-32 sm:h-40 lg:h-44 pointer-events-none z-10"
          >
            <path
              d="M0,38 C210,120 440,185 760,150 L900,132 L900,220 L0,220 Z"
              fill="#0c4ec2"
              fillOpacity="0.62"
            />
            <path
              d="M0,78 C240,118 460,195 790,158 L900,145 L900,220 L0,220 Z"
              fill="#0b6ef6"
              fillOpacity="0.92"
            />
          </svg>

          {/* Right-Edge Organic Double Wave Transition into Light Right Canvas */}
          <svg
            viewBox="0 0 120 800"
            preserveAspectRatio="none"
            aria-hidden="true"
            className="hidden lg:block absolute top-0 right-0 h-full w-24 xl:w-28 pointer-events-none z-20"
          >
            {/* Outer translucent soft blue curve */}
            <path
              d="M72,0 C18,195 2,425 48,625 C64,698 62,755 34,800 L120,800 L120,0 Z"
              fill="#7eb6ff"
              fillOpacity="0.52"
            />
            {/* Inner solid light panel curve */}
            <path
              d="M88,0 C34,205 22,430 66,628 C80,696 76,754 48,800 L120,800 L120,0 Z"
              fill="#f6f9ff"
            />
          </svg>

          {/* Left Branding Copy */}
          <div className="relative z-10 max-w-xl px-7 sm:px-12 lg:px-14 xl:px-16 py-12 lg:py-16">
            {/* Company Lockup */}
            <div className="mb-8 sm:mb-10">
              <BrandLogo size="lg" variant="onDark" />
            </div>

            {/* Main Headline */}
            <div className="space-y-0.5">
              <h2 className="text-3xl sm:text-4xl xl:text-[42px] font-bold text-white tracking-tight leading-[1.14]">
                Smarter Production.
              </h2>
              <p className="text-3xl sm:text-4xl xl:text-[42px] font-bold text-[#4ba8ff] tracking-tight leading-[1.14]">
                Better Decisions.
              </p>
            </div>

            {/* Short Blue Accent Bar */}
            <div className="w-16 h-[3px] bg-[#1685ff] rounded-full my-5 sm:my-6" />

            {/* Project Title */}
            <p className="text-[15px] sm:text-[17px] text-slate-100/95 font-normal leading-relaxed max-w-md">
              Spinning Production Performance Monitoring, Analysis &amp; Exception Detection System
            </p>

            {/* Feature Highlights */}
            <ul className="mt-7 sm:mt-8 space-y-3.5 sm:space-y-4">
              <li className="flex items-center gap-3.5 text-sm sm:text-[15px] text-slate-100 font-normal">
                <TrendingUp className="w-5 h-5 text-white/95 stroke-[1.8] shrink-0" />
                <span>Monitor Production Performance</span>
              </li>
              <li className="flex items-center gap-3.5 text-sm sm:text-[15px] text-slate-100 font-normal">
                <ShieldCheck className="w-5 h-5 text-white/95 stroke-[1.8] shrink-0" />
                <span>Detect Exceptions Early</span>
              </li>
              <li className="flex items-center gap-3.5 text-sm sm:text-[15px] text-slate-100 font-normal">
                <LineChart className="w-5 h-5 text-white/95 stroke-[1.8] shrink-0" />
                <span>Drive Operational Excellence</span>
              </li>
            </ul>
          </div>
        </section>

        {/* Right Section: Soft Blue-White Canvas & Login Card */}
        <section className="relative flex-1 bg-gradient-to-br from-[#f8fbff] via-[#f4f8ff] to-[#e4efff] flex flex-col justify-center items-center px-5 sm:px-8 py-12 lg:py-10 overflow-hidden">
          {/* Subtle Decorative Right-Side Pale Blue Curve */}
          <div
            aria-hidden="true"
            className="hidden sm:block absolute -top-24 -right-32 w-[480px] h-[640px] rounded-full bg-[#dcebff]/55 pointer-events-none"
          />

          {/* Subtle Return Navigation */}
          <div className="w-full max-w-[430px] flex justify-end mb-3 relative z-10 lg:absolute lg:top-5 lg:right-7 lg:w-auto lg:mb-0">
            <button
              type="button"
              onClick={onBackToLanding}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 hover:text-[#0b6ef6] transition-colors cursor-pointer py-1.5 px-3 rounded-lg hover:bg-white/70"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Back to Home</span>
            </button>
          </div>

          {/* Centered White Login Card */}
          <div className="relative z-10 w-full max-w-[430px] bg-white rounded-[24px] shadow-[0_22px_60px_-15px_rgba(12,42,102,0.12)] border border-blue-100/80 px-7 sm:px-9 py-8 sm:py-9">
            {/* Top Card Logo & Greeting */}
            <div className="text-center">
              <BrandLogo size="md" variant="onLight" className="mx-auto mb-4" />
              <h2 className="text-[26px] sm:text-[28px] font-bold text-[#0b224f] tracking-tight">
                {formMode === 'signin' && 'Welcome Back'}
                {formMode === 'forgot' && 'Reset Password'}
                {formMode === 'recovery' && 'Set New Password'}
              </h2>
              <p className="text-sm text-slate-500 mt-1">
                {formMode === 'signin' && 'Sign in to access your account.'}
                {formMode === 'forgot' && 'Enter your email to receive a password reset link.'}
                {formMode === 'recovery' && 'Choose a strong password for your account.'}
              </p>
            </div>

            {/* Configuration Notice (if Vite Supabase env vars are missing) */}
            {!isSupabaseConfigured && (
              <div
                role="alert"
                className="mt-5 p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-800 flex items-start gap-2.5"
              >
                <AlertCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                <span className="leading-relaxed">
                  {supabaseConfigError}
                </span>
              </div>
            )}

            {/* Error Alert */}
            {errorMessage && (
              <div
                role="alert"
                className="mt-5 p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-700 flex items-start gap-2.5"
              >
                <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                <span className="leading-relaxed">{errorMessage}</span>
              </div>
            )}

            {/* Success Alert */}
            {successMessage && (
              <div
                role="status"
                className="mt-5 p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-800 flex items-start gap-2.5"
              >
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                <span className="leading-relaxed">{successMessage}</span>
              </div>
            )}

            {/* Mode 1: Sign In Form */}
            {formMode === 'signin' && (
              <form onSubmit={handleAuthenticate} noValidate className="mt-7 space-y-5">
                {/* Email */}
                <div>
                  <label
                    htmlFor="login-email"
                    className="flex items-center gap-2 text-[13px] font-semibold text-[#1e293b] mb-2"
                  >
                    <Mail className="w-4 h-4 text-[#0b6ef6] fill-[#0b6ef6]/20 shrink-0" />
                    <span>Email Address</span>
                  </label>
                  <input
                    id="login-email"
                    name="email"
                    type="email"
                    autoComplete="email"
                    value={email}
                    onChange={(e) => {
                      setEmail(e.target.value);
                      if (errorMessage) setErrorMessage(null);
                    }}
                    placeholder="Enter your email address"
                    disabled={isLoading}
                    className="w-full h-11 px-4 rounded-xl border border-slate-300/90 bg-white text-sm text-slate-800 placeholder-slate-400 focus:outline-hidden focus:ring-2 focus:ring-[#0b6ef6]/25 focus:border-[#0b6ef6] transition-all disabled:bg-slate-50 disabled:text-slate-400"
                  />
                </div>

                {/* Password */}
                <div>
                  <label
                    htmlFor="login-password"
                    className="flex items-center gap-2 text-[13px] font-semibold text-[#1e293b] mb-2"
                  >
                    <Lock className="w-4 h-4 text-[#0b6ef6] fill-[#0b6ef6]/20 shrink-0" />
                    <span>Password</span>
                  </label>
                  <div className="relative">
                    <input
                      id="login-password"
                      name="password"
                      type={showPassword ? 'text' : 'password'}
                      autoComplete="current-password"
                      value={password}
                      onChange={(e) => {
                        setPassword(e.target.value);
                        if (errorMessage) setErrorMessage(null);
                      }}
                      placeholder="Enter your password"
                      disabled={isLoading}
                      className="w-full h-11 pl-4 pr-11 rounded-xl border border-slate-300/90 bg-white text-sm text-slate-800 placeholder-slate-400 focus:outline-hidden focus:ring-2 focus:ring-[#0b6ef6]/25 focus:border-[#0b6ef6] transition-all disabled:bg-slate-50 disabled:text-slate-400"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((prev) => !prev)}
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      title={showPassword ? 'Hide password' : 'Show password'}
                      className="absolute right-3 top-1/2 -translate-y-1/2 p-1 text-slate-500 hover:text-slate-700 transition-colors cursor-pointer"
                    >
                      {showPassword ? (
                        <Eye className="w-[18px] h-[18px]" />
                      ) : (
                        <EyeOff className="w-[18px] h-[18px]" />
                      )}
                    </button>
                  </div>
                </div>

                {/* Remember Me + Forgot Password */}
                <div className="flex items-center justify-between pt-0.5">
                  <label className="inline-flex items-center gap-2.5 text-[13px] font-medium text-[#1e293b] cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={rememberMe}
                      onChange={(e) => setRememberMe(e.target.checked)}
                      disabled={isLoading}
                      className="w-4 h-4 rounded border-slate-300 text-[#0b6ef6] focus:ring-[#0b6ef6] cursor-pointer"
                    />
                    <span>Remember Me</span>
                  </label>

                  <button
                    type="button"
                    onClick={() => {
                      setErrorMessage(null);
                      setSuccessMessage(null);
                      setFormMode('forgot');
                    }}
                    disabled={isLoading}
                    className="text-[13px] font-medium text-[#0b6ef6] hover:text-[#095dd4] hover:underline transition-colors cursor-pointer disabled:opacity-60"
                  >
                    Forgot Password?
                  </button>
                </div>

                {/* Primary Sign In Button */}
                <button
                  type="submit"
                  disabled={isLoading}
                  className="w-full h-12 rounded-xl bg-[#0b6ef6] hover:bg-[#095dd4] active:bg-[#084db5] text-white font-semibold text-[15px] shadow-[0_10px_22px_-6px_rgba(11,110,246,0.52)] transition-all flex items-center justify-center gap-2 cursor-pointer disabled:opacity-65 disabled:cursor-not-allowed"
                >
                  {isLoading ? (
                    <>
                      <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                      <span>Signing In...</span>
                    </>
                  ) : (
                    <>
                      <LogIn className="w-[18px] h-[18px] stroke-[2]" />
                      <span>Sign In</span>
                    </>
                  )}
                </button>
              </form>
            )}

            {/* Mode 2: Forgot Password Request Form */}
            {formMode === 'forgot' && (
              <form onSubmit={handleSendPasswordReset} noValidate className="mt-7 space-y-5">
                <div>
                  <label
                    htmlFor="reset-email"
                    className="flex items-center gap-2 text-[13px] font-semibold text-[#1e293b] mb-2"
                  >
                    <Mail className="w-4 h-4 text-[#0b6ef6] fill-[#0b6ef6]/20 shrink-0" />
                    <span>Registered Email Address</span>
                  </label>
                  <input
                    id="reset-email"
                    name="resetEmail"
                    type="email"
                    autoComplete="email"
                    value={email}
                    onChange={(e) => {
                      setEmail(e.target.value);
                      if (errorMessage) setErrorMessage(null);
                    }}
                    placeholder="Enter your email address"
                    disabled={isLoading}
                    className="w-full h-11 px-4 rounded-xl border border-slate-300/90 bg-white text-sm text-slate-800 placeholder-slate-400 focus:outline-hidden focus:ring-2 focus:ring-[#0b6ef6]/25 focus:border-[#0b6ef6] transition-all disabled:bg-slate-50 disabled:text-slate-400"
                  />
                </div>

                <button
                  type="submit"
                  disabled={isLoading}
                  className="w-full h-12 rounded-xl bg-[#0b6ef6] hover:bg-[#095dd4] active:bg-[#084db5] text-white font-semibold text-[15px] shadow-[0_10px_22px_-6px_rgba(11,110,246,0.52)] transition-all flex items-center justify-center gap-2 cursor-pointer disabled:opacity-65 disabled:cursor-not-allowed"
                >
                  {isLoading ? (
                    <>
                      <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                      <span>Sending Reset Link...</span>
                    </>
                  ) : (
                    <>
                      <KeyRound className="w-[18px] h-[18px] stroke-[2]" />
                      <span>Send Reset Link</span>
                    </>
                  )}
                </button>

                <div className="text-center">
                  <button
                    type="button"
                    onClick={() => {
                      setErrorMessage(null);
                      setSuccessMessage(null);
                      setFormMode('signin');
                    }}
                    disabled={isLoading}
                    className="inline-flex items-center gap-1.5 text-[13px] font-medium text-slate-600 hover:text-[#0b6ef6] transition-colors cursor-pointer"
                  >
                    <ArrowLeft className="w-3.5 h-3.5" />
                    <span>Back to Sign In</span>
                  </button>
                </div>
              </form>
            )}

            {/* Mode 3: Password Recovery Update Form */}
            {formMode === 'recovery' && (
              <form onSubmit={handleUpdatePassword} noValidate className="mt-7 space-y-5">
                <div>
                  <label
                    htmlFor="new-password"
                    className="flex items-center gap-2 text-[13px] font-semibold text-[#1e293b] mb-2"
                  >
                    <Lock className="w-4 h-4 text-[#0b6ef6] fill-[#0b6ef6]/20 shrink-0" />
                    <span>New Password</span>
                  </label>
                  <div className="relative">
                    <input
                      id="new-password"
                      name="newPassword"
                      type={showNewPassword ? 'text' : 'password'}
                      autoComplete="new-password"
                      value={newPassword}
                      onChange={(e) => {
                        setNewPassword(e.target.value);
                        if (errorMessage) setErrorMessage(null);
                      }}
                      placeholder="Minimum 8 characters"
                      disabled={isLoading}
                      className="w-full h-11 pl-4 pr-11 rounded-xl border border-slate-300/90 bg-white text-sm text-slate-800 placeholder-slate-400 focus:outline-hidden focus:ring-2 focus:ring-[#0b6ef6]/25 focus:border-[#0b6ef6] transition-all disabled:bg-slate-50 disabled:text-slate-400"
                    />
                    <button
                      type="button"
                      onClick={() => setShowNewPassword((prev) => !prev)}
                      aria-label={showNewPassword ? 'Hide password' : 'Show password'}
                      className="absolute right-3 top-1/2 -translate-y-1/2 p-1 text-slate-500 hover:text-slate-700 transition-colors cursor-pointer"
                    >
                      {showNewPassword ? (
                        <Eye className="w-[18px] h-[18px]" />
                      ) : (
                        <EyeOff className="w-[18px] h-[18px]" />
                      )}
                    </button>
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="confirm-password"
                    className="flex items-center gap-2 text-[13px] font-semibold text-[#1e293b] mb-2"
                  >
                    <Lock className="w-4 h-4 text-[#0b6ef6] fill-[#0b6ef6]/20 shrink-0" />
                    <span>Confirm New Password</span>
                  </label>
                  <input
                    id="confirm-password"
                    name="confirmPassword"
                    type={showNewPassword ? 'text' : 'password'}
                    autoComplete="new-password"
                    value={confirmPassword}
                    onChange={(e) => {
                      setConfirmPassword(e.target.value);
                      if (errorMessage) setErrorMessage(null);
                    }}
                    placeholder="Re-enter your new password"
                    disabled={isLoading}
                    className="w-full h-11 px-4 rounded-xl border border-slate-300/90 bg-white text-sm text-slate-800 placeholder-slate-400 focus:outline-hidden focus:ring-2 focus:ring-[#0b6ef6]/25 focus:border-[#0b6ef6] transition-all disabled:bg-slate-50 disabled:text-slate-400"
                  />
                </div>

                <button
                  type="submit"
                  disabled={isLoading}
                  className="w-full h-12 rounded-xl bg-[#0b6ef6] hover:bg-[#095dd4] active:bg-[#084db5] text-white font-semibold text-[15px] shadow-[0_10px_22px_-6px_rgba(11,110,246,0.52)] transition-all flex items-center justify-center gap-2 cursor-pointer disabled:opacity-65 disabled:cursor-not-allowed"
                >
                  {isLoading ? (
                    <>
                      <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                      <span>Updating Password...</span>
                    </>
                  ) : (
                    <>
                      <KeyRound className="w-[18px] h-[18px] stroke-[2]" />
                      <span>Update Password</span>
                    </>
                  )}
                </button>

                <div className="text-center">
                  <button
                    type="button"
                    onClick={() => {
                      setErrorMessage(null);
                      setSuccessMessage(null);
                      setFormMode('signin');
                    }}
                    disabled={isLoading}
                    className="inline-flex items-center gap-1.5 text-[13px] font-medium text-slate-600 hover:text-[#0b6ef6] transition-colors cursor-pointer"
                  >
                    <ArrowLeft className="w-3.5 h-3.5" />
                    <span>Back to Sign In</span>
                  </button>
                </div>
              </form>
            )}

            {/* Authorized Users Only Footer Note */}
            <div className="mt-5 pt-4 border-t border-slate-200/80 text-center">
              <ShieldCheck className="w-4 h-4 text-[#1677ff] mx-auto mb-1" />
              <p className="text-xs font-medium text-slate-500">
                Authorized users only · Supabase Auth + FastAPI RBAC
              </p>
            </div>
          </div>
        </section>
      </div>

      {/* Common Application Footer */}
      <AppFooter />
    </div>
  );
};
