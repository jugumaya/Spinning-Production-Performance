/**
 * Public introduction landing page detailing system capabilities, spinning workflow
 * stages, operational benefits, and navigation to the authenticated login gateway.
 */
// React hooks for scroll-spy active section tracking and mobile drawer state
import React, { useEffect, useState } from 'react';
// Lucide icons for navigation, capabilities, benefits, and 5-step pipeline diagram
import {
  AlertTriangle,
  ArrowDown,
  ArrowRight,
  BarChart3,
  Bell,
  ClipboardCheck,
  Database,
  FileText,
  Gem,
  Home,
  Info,
  Mail,
  Menu,
  ShieldCheck,
  Star,
  Target,
  TrendingUp,
  User,
  X
} from 'lucide-react';
// Industrial spinning floor photograph displayed in the Hero section
import spinningMillImage from '../assets/images/spinning_mill_facility_1793045552260.jpg';
// Cotton yarn cones photograph displayed in the About section
import cottonYarnImage from '../assets/images/cotton_yarn_cones_1793045552437.jpg';
// Corporate EuroBangla IT logo lockup
import { BrandLogo } from './BrandLogo.tsx';

// Valid anchor section IDs on the landing page
type NavKey = 'home' | 'about' | 'features' | 'benefits' | 'contact';

// Props passed from App.tsx
interface PublicLandingViewProps {
  onGoToLogin: () => void; // Transitions from public landing page into LoginPage
}

/**
 * Public marketing and system overview page showcasing spinning pipeline stages,
 * operational capabilities, and entry points into the authenticated workspace.
 */
export const PublicLandingView: React.FC<PublicLandingViewProps> = ({
  onGoToLogin
}) => {
  // Tracks which landing section is currently in view for sticky-nav underline highlighting
  const [activeNav, setActiveNav] = useState<NavKey>('home');
  // Toggle state for collapsible mobile navigation drawer
  const [mobileMenuOpen, setMobileMenuOpen] = useState<boolean>(false);

  // Primary sticky header navigation links mapped to DOM section IDs
  const navItems: {
    id: NavKey;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
  }[] = [
    { id: 'home', label: 'Home', icon: Home },
    { id: 'about', label: 'About', icon: Info },
    { id: 'features', label: 'Features', icon: Star },
    { id: 'benefits', label: 'Benefits', icon: Gem },
    { id: 'contact', label: 'Contact', icon: Mail }
  ];

  // Key system pillars displayed underneath the About narrative
  const aboutHighlights = [
    {
      title: 'Centralized Production Data',
      icon: Database
    },
    {
      title: 'Intelligent Performance Monitoring',
      icon: TrendingUp
    },
    {
      title: 'Reliable Data Analysis',
      icon: ShieldCheck
    }
  ];

  // Four core capability cards rendered in the Features section
  const coreCapabilities = [
    {
      title: 'Data Validation & Error Detection',
      description:
        'Validate production records, identify missing values, detect incorrect entries, and flag inconsistent data.',
      icon: ShieldCheck
    },
    {
      title: 'Production Analytics & KPI Monitoring',
      description:
        'Analyze production performance, monitor key performance indicators, and visualize production trends.',
      icon: BarChart3
    },
    {
      title: 'Threshold-Based Exception Detection',
      description:
        'Identify abnormal production values and threshold violations using configurable monitoring rules.',
      icon: Bell
    },
    {
      title: 'Audit Trail & Traceability',
      description:
        'Maintain traceable records of data activity, analysis history, and system monitoring events.',
      icon: FileText
    }
  ];

  // Business value cards displayed in the Operational Benefits section
  const operationalBenefits = [
    {
      title: 'Improved Data Accuracy',
      description:
        'Reduce data entry errors and improve the reliability of production records.',
      icon: Target
    },
    {
      title: 'Better Performance Visibility',
      description:
        'Understand production performance through structured analytics and KPIs.',
      icon: TrendingUp
    },
    {
      title: 'Early Exception Identification',
      description:
        'Identify abnormal values and production issues more efficiently.',
      icon: AlertTriangle
    },
    {
      title: 'Reliable Reporting & Traceability',
      description:
        'Support consistent reporting and traceable operational records.',
      icon: ClipboardCheck
    }
  ];

  // Five-stage end-to-end spinning data pipeline diagram steps
  const workflowSteps = [
    {
      label: '1. Data Input',
      icon: Database
    },
    {
      label: '2. Validation',
      icon: ShieldCheck
    },
    {
      label: '3. Production Analysis',
      icon: BarChart3
    },
    {
      label: '4. Exception Detection',
      icon: Bell
    },
    {
      label: '5. Reporting',
      icon: FileText
    }
  ];

  // Update the active navigation tab automatically as the user scrolls past section anchors
  useEffect(() => {
    const sectionIds: NavKey[] = ['home', 'about', 'features', 'benefits', 'contact'];
    const handleScroll = () => {
      const scrollPosition = window.scrollY + 120;
      let current: NavKey = 'home';
      for (const id of sectionIds) {
        const el = document.getElementById(id);
        if (el && el.offsetTop <= scrollPosition) {
          current = id;
        }
      }
      setActiveNav(current);
    };

    window.addEventListener('scroll', handleScroll, { passive: true });
    return () => window.removeEventListener('scroll', handleScroll);
  }, []);

  /** Smoothly scrolls to the chosen landing section and collapses the mobile drawer. */
  const scrollToSection = (id: NavKey) => {
    setActiveNav(id);
    setMobileMenuOpen(false);
    const element = document.getElementById(id);
    if (element) {
      element.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  return (
    <div className="min-h-screen bg-[#f6f9fe] text-slate-900 flex flex-col font-sans selection:bg-[#1677ff] selection:text-white">
      {/* ===================================================================== */}
      {/* 1. STICKY NAVY-BLUE NAVIGATION BAR                                    */}
      {/* ===================================================================== */}
      <header className="sticky top-0 z-50 bg-[#062454] border-b border-[#113775] text-white shadow-sm">
        <div className="max-w-[1320px] mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-4">
          {/* Left: Euro Bangla iT Logo */}
          <button
            type="button"
            onClick={() => scrollToSection('home')}
            className="flex items-center text-left cursor-pointer shrink-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 rounded-lg py-1"
            aria-label="Euro Bangla iT Home"
          >
            <BrandLogo size="md" variant="onDark" />
          </button>

          {/* Center: Desktop Navigation Links */}
          <nav
            className="hidden md:flex items-center gap-2 lg:gap-4"
            aria-label="Primary Navigation"
          >
            {navItems.map((item) => {
              const Icon = item.icon;
              const isActive = activeNav === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => scrollToSection(item.id)}
                  className={`relative inline-flex items-center gap-1.5 px-3 py-2 text-sm font-medium whitespace-nowrap shrink-0 rounded-md transition-colors cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 ${
                    isActive
                      ? 'text-white bg-[#0d3577]'
                      : 'text-slate-200 hover:text-white hover:bg-[#0b2f69]'
                  }`}
                >
                  <Icon
                    className={`w-4 h-4 shrink-0 ${
                      isActive ? 'text-[#4da3ff]' : 'text-blue-200'
                    }`}
                  />
                  <span>{item.label}</span>
                  {isActive && (
                    <span
                      aria-hidden="true"
                      className="absolute bottom-0 left-2 right-2 h-0.5 bg-[#3b96ff] rounded-full"
                    />
                  )}
                </button>
              );
            })}
          </nav>

          {/* Right: Login Button & Mobile Menu Toggle */}
          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={onGoToLogin}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#1677ff] hover:bg-[#1e84ff] text-white text-sm font-semibold shadow-xs transition-colors whitespace-nowrap shrink-0 cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-300"
            >
              <User className="w-4 h-4" />
              <span>Login</span>
              <ArrowRight className="w-3.5 h-3.5 hidden sm:inline" />
            </button>

            <button
              type="button"
              onClick={() => setMobileMenuOpen((prev) => !prev)}
              aria-label={mobileMenuOpen ? 'Close navigation menu' : 'Open navigation menu'}
              aria-expanded={mobileMenuOpen}
              className="md:hidden p-2 rounded-lg text-blue-100 hover:bg-[#0d3577] hover:text-white transition-colors cursor-pointer"
            >
              {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>
          </div>
        </div>

        {/* Mobile Responsive Menu */}
        {mobileMenuOpen && (
          <div className="md:hidden bg-[#082b63] border-t border-[#143d82] px-4 py-3 space-y-1">
            {navItems.map((item) => {
              const Icon = item.icon;
              const isActive = activeNav === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => scrollToSection(item.id)}
                  className={`w-full flex items-center gap-2.5 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors cursor-pointer ${
                    isActive
                      ? 'bg-[#1677ff] text-white font-semibold'
                      : 'text-slate-100 hover:bg-[#0d3577] hover:text-white'
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </div>
        )}
      </header>

      <main className="flex-1">
        {/* ===================================================================== */}
        {/* 2. HOME / HERO SECTION                                                */}
        {/* ===================================================================== */}
        <section
          id="home"
          className="scroll-mt-16 relative overflow-hidden bg-[#f2f7fe] border-b border-blue-100"
        >
          <div className="max-w-[1320px] mx-auto px-4 sm:px-6 lg:px-8">
            <div className="grid grid-cols-1 lg:grid-cols-12 items-stretch min-h-[340px] lg:min-h-[400px]">
              {/* Left Column: Exact Heading, Exact Subtitle */}
              <div className="lg:col-span-6 py-10 sm:py-12 lg:py-14 lg:pr-10 flex flex-col justify-center text-left relative z-10">
                <h1 className="text-3xl sm:text-4xl lg:text-[40px] font-bold text-[#0a2351] tracking-tight leading-[1.15] text-balance">
                  Spinning Production Performance Monitoring, Analysis &amp; Exception Detection System
                </h1>

                <p className="mt-5 text-sm sm:text-base text-slate-600 leading-relaxed max-w-xl">
                  A centralized platform for validated production data, KPI analysis, machine performance monitoring, and exception detection.
                </p>
              </div>

              {/* Right Column: Spinning Factory Machinery Visual */}
              <div className="lg:col-span-6 relative pb-8 lg:pb-0 lg:-mr-8 flex">
                <div className="relative w-full aspect-[16/10] lg:aspect-auto lg:h-full overflow-hidden rounded-2xl lg:rounded-none border border-blue-100 lg:border-0 bg-[#dce8f8]">
                  <img
                    src={spinningMillImage}
                    alt="Modern industrial spinning mill production floor with ring spinning machines and yarn cones"
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover object-center"
                  />
                  {/* Diagonal soft blue transition overlay on desktop */}
                  <div
                    aria-hidden="true"
                    className="hidden lg:block absolute inset-y-0 left-0 w-40 pointer-events-none"
                    style={{
                      background:
                        'linear-gradient(102deg, #f2f7fe 0%, #f2f7fe 26%, rgba(242, 247, 254, 0.72) 56%, rgba(242, 247, 254, 0) 100%)'
                    }}
                  />
                  <div
                    aria-hidden="true"
                    className="hidden lg:block absolute inset-y-0 left-14 w-24 pointer-events-none opacity-45"
                    style={{
                      background:
                        'linear-gradient(102deg, transparent 0%, rgba(22, 119, 255, 0.22) 50%, transparent 100%)'
                    }}
                  />
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* ===================================================================== */}
        {/* 3. ABOUT SECTION                                                      */}
        {/* ===================================================================== */}
        <section id="about" className="scroll-mt-16 py-12 sm:py-14 bg-white border-b border-slate-100">
          <div className="max-w-[1320px] mx-auto px-4 sm:px-6 lg:px-8">
            {/* Section Header */}
            <div className="flex items-center justify-center gap-4 mb-9">
              <div className="h-px w-12 sm:w-24 bg-blue-200" />
              <h2 className="text-xl sm:text-2xl font-bold text-[#0a2351] tracking-tight text-center">
                About Our System
              </h2>
              <div className="h-px w-12 sm:w-24 bg-blue-200" />
            </div>

            {/* Two-Column Layout: Text on Left + Spinning Factory Image on Right */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 items-stretch">
              <div className="lg:col-span-7 flex flex-col justify-center space-y-4 text-left">
                <p className="text-sm sm:text-[15px] text-slate-700 leading-relaxed">
                  The system is a web-based analytical platform designed to support production performance monitoring and decision-making in the spinning industry.
                </p>
                <p className="text-sm sm:text-[15px] text-slate-700 leading-relaxed">
                  It processes authorized finalized production data exported from the existing ERP system through CSV or Excel files. The system validates uploaded records, calculates production KPIs, identifies abnormal production conditions based on configured thresholds, and provides machine-wise and shift-wise performance analysis.
                </p>
              </div>

              {/* Right Column: Spinning Factory Image */}
              <div className="lg:col-span-5">
                <div className="overflow-hidden rounded-xl border border-blue-100 shadow-xs bg-[#eaf2fc] aspect-[16/10] lg:aspect-auto lg:h-full lg:min-h-[220px]">
                  <img
                    src={cottonYarnImage}
                    alt="Cotton yarn cones and roving bobbins prepared for spinning quality inspection"
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover object-center"
                  />
                </div>
              </div>
            </div>

            {/* Three Highlight Items */}
            <div className="mt-8 pt-8 border-t border-slate-100 grid grid-cols-1 sm:grid-cols-3 gap-5">
              {aboutHighlights.map((item) => {
                const Icon = item.icon;
                return (
                  <div
                    key={item.title}
                    className="flex items-center justify-center sm:justify-start gap-3.5 p-4 rounded-xl bg-[#f7fafe] border border-blue-100"
                  >
                    <div className="w-11 h-11 rounded-full bg-[#e6f0fe] text-[#1677ff] flex items-center justify-center shrink-0">
                      <Icon className="w-5 h-5" />
                    </div>
                    <span className="text-sm font-semibold text-[#0a2351] leading-snug">
                      {item.title}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        </section>

        {/* ===================================================================== */}
        {/* 4. FEATURES SECTION (Core System Capabilities)                        */}
        {/* ===================================================================== */}
        <section id="features" className="scroll-mt-16 py-12 sm:py-14 bg-[#f8fbff]">
          <div className="max-w-[1320px] mx-auto px-4 sm:px-6 lg:px-8">
            <div className="flex items-center justify-center gap-4 mb-8">
              <div className="h-px w-12 sm:w-28 bg-blue-200" />
              <h2 className="text-xl sm:text-2xl font-bold text-[#0a2351] tracking-tight text-center">
                Core System Capabilities
              </h2>
              <div className="h-px w-12 sm:w-28 bg-blue-200" />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
              {coreCapabilities.map((feature) => {
                const Icon = feature.icon;
                return (
                  <div
                    key={feature.title}
                    className="bg-white rounded-xl border border-blue-100 p-6 shadow-xs hover:shadow-md hover:border-blue-200 transition-all flex flex-col h-full"
                  >
                    <div className="flex items-start gap-3.5 mb-3">
                      <div className="w-11 h-11 rounded-full bg-[#1677ff] text-white flex items-center justify-center shrink-0">
                        <Icon className="w-5 h-5" />
                      </div>
                      <h3 className="text-sm sm:text-[15px] font-bold text-[#0a2351] leading-snug pt-0.5">
                        {feature.title}
                      </h3>
                    </div>
                    <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
                      {feature.description}
                    </p>
                  </div>
                );
              })}
            </div>
          </div>
        </section>

        {/* ===================================================================== */}
        {/* 5. BENEFITS SECTION (Operational Benefits)                            */}
        {/* ===================================================================== */}
        <section id="benefits" className="scroll-mt-16 py-10 sm:py-12 bg-white">
          <div className="max-w-[1320px] mx-auto px-4 sm:px-6 lg:px-8">
            <div className="rounded-2xl bg-[#eaf3fe] border border-blue-100 px-6 py-8 sm:px-8 sm:py-10">
              <div className="text-center max-w-2xl mx-auto mb-8">
                <div className="flex items-center justify-center gap-4">
                  <div className="h-px w-10 sm:w-20 bg-blue-200" />
                  <h2 className="text-xl sm:text-2xl font-bold text-[#0a2351] tracking-tight">
                    Operational Benefits
                  </h2>
                  <div className="h-px w-10 sm:w-20 bg-blue-200" />
                </div>
                <p className="mt-1.5 text-sm sm:text-base font-semibold text-[#1677ff]">
                  Better Production Visibility. Better Decisions.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
                {operationalBenefits.map((benefit) => {
                  const Icon = benefit.icon;
                  return (
                    <div
                      key={benefit.title}
                      className="flex items-start gap-3.5 rounded-xl bg-white/80 border border-blue-100/90 p-4 sm:p-5"
                    >
                      <div className="w-10 h-10 rounded-lg bg-[#dcebff] text-[#1677ff] flex items-center justify-center shrink-0 mt-0.5">
                        <Icon className="w-5 h-5" />
                      </div>
                      <div className="min-w-0">
                        <h3 className="text-sm font-bold text-[#0a2351] leading-snug">
                          {benefit.title}
                        </h3>
                        <p className="mt-1.5 text-xs sm:text-[13px] text-slate-600 leading-relaxed">
                          {benefit.description}
                        </p>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </section>

        {/* ===================================================================== */}
        {/* 6. PRODUCTION DATA WORKFLOW (How the System Works)                    */}
        {/* ===================================================================== */}
        <section className="py-10 sm:py-12 bg-[#f6f9fe] border-y border-blue-100/80">
          <div className="max-w-[1320px] mx-auto px-4 sm:px-6 lg:px-8">
            <div className="flex items-center justify-center gap-4 mb-7">
              <div className="h-px w-10 sm:w-24 bg-blue-200" />
              <h2 className="text-xl sm:text-2xl font-bold text-[#0a2351] tracking-tight text-center">
                How the System Works
              </h2>
              <div className="h-px w-10 sm:w-24 bg-blue-200" />
            </div>

            {/* 5 Horizontal Connected Steps on Desktop, Responsive Stack on Mobile */}
            <div className="rounded-2xl bg-[#eaf3fe] border border-blue-100 p-5 sm:p-6">
              <div className="flex flex-col lg:flex-row items-center justify-between gap-3">
                {workflowSteps.map((step, index) => {
                  const Icon = step.icon;
                  const isLast = index === workflowSteps.length - 1;
                  return (
                    <React.Fragment key={step.label}>
                      <div className="w-full lg:w-auto lg:flex-1 flex items-center justify-center lg:justify-start gap-2.5 bg-white border border-blue-100 rounded-xl px-4 py-3 shadow-xs">
                        <div className="w-8 h-8 rounded-full bg-[#1677ff] text-white flex items-center justify-center shrink-0">
                          <Icon className="w-4 h-4" />
                        </div>
                        <span className="text-xs sm:text-sm font-semibold text-[#0a2351] whitespace-nowrap">
                          {step.label}
                        </span>
                      </div>

                      {!isLast && (
                        <div
                          aria-hidden="true"
                          className="flex items-center justify-center text-[#1677ff] shrink-0"
                        >
                          <ArrowRight className="hidden lg:block w-5 h-5" />
                          <ArrowDown className="lg:hidden w-4 h-4" />
                        </div>
                      )}
                    </React.Fragment>
                  );
                })}
              </div>

              <p className="mt-5 text-center text-xs sm:text-sm font-medium text-[#1677ff]">
                From production data to actionable insights.
              </p>
            </div>
          </div>
        </section>

        {/* ===================================================================== */}
        {/* 7. CONTACT SECTION (Contact & Support)                                */}
        {/* ===================================================================== */}
        <section id="contact" className="scroll-mt-16 py-10 sm:py-12 bg-white">
          <div className="max-w-[1320px] mx-auto px-4 sm:px-6 lg:px-8">
            <div className="text-center max-w-3xl mx-auto">
              <div className="flex items-center justify-center gap-4 mb-3">
                <div className="h-px w-12 sm:w-24 bg-blue-200" />
                <h2 className="text-xl sm:text-2xl font-bold text-[#0a2351] tracking-tight">
                  Contact &amp; Support
                </h2>
                <div className="h-px w-12 sm:w-24 bg-blue-200" />
              </div>
              <p className="text-sm sm:text-[15px] text-slate-600 leading-relaxed">
                For system-related inquiries, technical assistance, or operational support, please contact the authorized system administrator.
              </p>
            </div>
          </div>
        </section>
      </main>

      {/* ===================================================================== */}
      {/* 8. CORPORATE NAVY-BLUE FOOTER                                         */}
      {/* ===================================================================== */}
      <footer className="bg-[#062454] border-t border-[#113775] text-white">
        <div className="max-w-[1320px] mx-auto px-4 sm:px-6 lg:px-8 py-6">
          <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4 lg:gap-6">
            {/* Left: Brand Logo */}
            <div className="flex items-center shrink-0">
              <BrandLogo size="md" variant="onDark" />
            </div>

            <div className="hidden lg:block h-9 w-px bg-white/20 shrink-0" aria-hidden="true" />

            {/* Center: System Title & Subtitle */}
            <div className="min-w-0 lg:flex-1">
              <div className="text-xs sm:text-sm font-semibold text-white leading-snug">
                Spinning Production Performance Monitoring, Analysis &amp; Exception Detection System
              </div>
              <div className="text-xs text-[#6cb2ff] font-medium mt-0.5">
                Industrial Data Intelligence
              </div>
            </div>

            <div className="hidden lg:block h-9 w-px bg-white/20 shrink-0" aria-hidden="true" />

            {/* Right: Copyright */}
            <div className="shrink-0">
              <p className="text-xs text-slate-300 whitespace-nowrap">
                © 2026 EuroBangla IT. All rights reserved.
              </p>
            </div>
          </div>
        </div>
      </footer>
    </div>
  );
};
