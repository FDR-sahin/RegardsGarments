'use client';

import React, { useState } from 'react';
import {
  ShieldCheck,
  Mail,
  Lock,
  Eye,
  EyeOff,
  LogIn,
  ArrowRight,
  Building2,
  AlertCircle,
  ShoppingBag,
  BarChart3,
  Store,
  Shirt,
  Grid3X3,
  Cpu,
  Users,
  Settings,
  Calculator,
  Palette,
  ShoppingCart,
  IdCard,
  CheckCircle2,
  Truck,
  Package,
  Loader2,
} from 'lucide-react';
import { PRESET_USERS, AppRole } from '@/lib/rbac';
import { motion, AnimatePresence } from 'framer-motion';
import { MotionButton, ERP_EASE } from '@/components/MotionPrimitives';

const WHEEL_MODULES = [
  { label: 'MERCHANDISING', icon: ShoppingBag },
  { label: 'PLANNING', icon: BarChart3 },
  { label: 'STORE', icon: Store },
  { label: 'GARMENTS PROD.', icon: Shirt },
  { label: 'TEXTILE', icon: Grid3X3 },
  { label: 'COMMERCIAL', icon: Building2 },
  { label: 'INDUSTRIAL ENG.', icon: Cpu },
  { label: 'MANAGEMENT', icon: Users },
  { label: 'CONFIGURATION', icon: Settings },
  { label: 'ACCOUNTING', icon: Calculator },
  { label: 'PRINT & EMB.', icon: Palette },
  { label: 'PROCUREMENT', icon: ShoppingCart },
  { label: 'HR & PAYROLL', icon: IdCard },
  { label: 'QUALITY CTRL', icon: CheckCircle2 },
  { label: 'LOGISTIC', icon: Truck },
  { label: 'TRIMS & ACC.', icon: Package },
];

export default function LoginPage() {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [company, setCompany] = useState('Regards Fashion Ltd.');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const demoAccounts = [
    { label: 'Super Admin', user: 'SUPERADMIN' },
    { label: 'Merchandiser', user: 'REGARDSTECH' },
    { label: 'HR & Payroll', user: 'HRADMIN' },
    { label: 'Accounts', user: 'ACCOUNTS' },
    { label: 'Planner', user: 'PLANNER' },
    { label: 'Production', user: 'PRODUCTION' },
  ];

  const handleLogin = (e: React.FormEvent) => {
    e.preventDefault();
    if (!username.trim() || !password.trim()) {
      setError('Please enter both User Name and Password.');
      return;
    }
    setLoading(true);
    setError('');

    const upper = username.trim().toUpperCase();
    const session = PRESET_USERS[upper] || {
      username: upper,
      name: upper,
      role: 'MERCHANDISER' as AppRole,
      roleName: 'Standard User',
      factory: company,
    };

    localStorage.setItem('rg_user', JSON.stringify(session));

    setTimeout(() => {
      window.location.href = '/dashboard';
    }, 200);
  };

  const handleQuickSeedLogin = (userKey: string) => {
    setLoading(true);
    const session = PRESET_USERS[userKey];
    if (session) {
      localStorage.setItem('rg_user', JSON.stringify({ ...session, factory: company }));
    }
    setTimeout(() => {
      window.location.href = '/dashboard';
    }, 150);
  };

  return (
    <div className="min-h-screen grid grid-cols-1 lg:grid-cols-2 bg-white text-[#0f172a]">
      {/* Left Hero Panel: Deep Navy-Blue Tech ERP Wheel (matching reference) */}
      <div className="relative hidden lg:flex flex-col items-center justify-between overflow-hidden bg-[radial-gradient(circle_at_50%_46%,#0c52a3_0%,#083576_48%,#041840_100%)] p-8 text-white">
        {/* Subtle Background Concentric Rings, Radial Lines & Wave Arcs */}
        <svg
          className="pointer-events-none absolute inset-0 h-full w-full opacity-35"
          viewBox="0 0 800 800"
          preserveAspectRatio="xMidYMid slice"
        >
          <defs>
            <radialGradient id="centerGlow" cx="50%" cy="46%" r="45%">
              <stop offset="0%" stopColor="#38bdf8" stopOpacity="0.45" />
              <stop offset="100%" stopColor="#041840" stopOpacity="0" />
            </radialGradient>
          </defs>
          <rect width="800" height="800" fill="url(#centerGlow)" />
          <circle cx="400" cy="360" r="145" fill="none" stroke="#60a5fa" strokeOpacity="0.28" strokeWidth="1" />
          <circle cx="400" cy="360" r="215" fill="none" stroke="#60a5fa" strokeOpacity="0.22" strokeWidth="1" strokeDasharray="3 5" />
          <circle cx="400" cy="360" r="275" fill="none" stroke="#60a5fa" strokeOpacity="0.16" strokeWidth="1" />
          <path d="M-40 690 Q 400 590 840 700" fill="none" stroke="#60a5fa" strokeOpacity="0.25" strokeWidth="1.2" />
          <path d="M-40 730 Q 400 630 840 740" fill="none" stroke="#38bdf8" strokeOpacity="0.18" strokeWidth="1" />
          {/* Subtle star specks */}
          <circle cx="95" cy="110" r="1.5" fill="#93c5fd" opacity="0.7" />
          <circle cx="170" cy="65" r="1" fill="#bae6fd" opacity="0.6" />
          <circle cx="670" cy="95" r="1.5" fill="#93c5fd" opacity="0.7" />
          <circle cx="725" cy="195" r="1.2" fill="#e0f2fe" opacity="0.6" />
          <circle cx="120" cy="560" r="1.2" fill="#93c5fd" opacity="0.5" />
          <circle cx="695" cy="545" r="1.5" fill="#bae6fd" opacity="0.6" />
        </svg>

        <div className="h-4" />

        {/* Orbital ERP Wheel */}
        <div className="relative flex h-[470px] w-[470px] items-center justify-center">
          {/* Spoke connectors */}
          {WHEEL_MODULES.map((mod, idx) => {
            const angleDeg = idx * (360 / WHEEL_MODULES.length) - 90;
            return (
              <div
                key={`line-${mod.label}`}
                className="pointer-events-none absolute left-1/2 top-1/2 h-[1px] w-[195px] origin-left bg-gradient-to-r from-sky-300/50 via-sky-400/20 to-transparent"
                style={{ transform: `rotate(${angleDeg}deg)` }}
              />
            );
          })}

          {/* Center Glowing White ERP Circle */}
          <motion.div
            animate={{ scale: [1, 1.04, 1], boxShadow: ['0 0 40px rgba(56,189,248,0.55)', '0 0 65px rgba(56,189,248,0.85)', '0 0 40px rgba(56,189,248,0.55)'] }}
            transition={{ repeat: Infinity, duration: 3.2, ease: 'easeInOut' }}
            className="relative z-10 flex h-36 w-36 items-center justify-center rounded-full bg-white ring-4 ring-sky-400/40"
          >
            <div className="absolute inset-2 rounded-full border border-sky-100" />
            <span className="relative text-3xl font-black tracking-wide text-[#0b2b5e]">ERP</span>
          </motion.div>

          {/* 16 Octagonal Module Badges */}
          {WHEEL_MODULES.map((mod, idx) => {
            const Icon = mod.icon;
            const angleRad = ((idx * (360 / WHEEL_MODULES.length) - 90) * Math.PI) / 180;
            const radius = 196;
            const x = Math.cos(angleRad) * radius;
            const y = Math.sin(angleRad) * radius;
            return (
              <motion.div
                key={mod.label}
                initial={{ opacity: 0, scale: 0.6 }}
                animate={{ opacity: 1, scale: 1 }}
                transition={{ duration: 0.35, delay: idx * 0.03, ease: ERP_EASE }}
                whileHover={{ scale: 1.12, borderColor: 'rgba(125,211,252,0.85)' }}
                className="absolute z-20 flex h-[60px] w-[62px] -translate-x-1/2 -translate-y-1/2 flex-col items-center justify-center rounded-xl border border-sky-400/35 bg-[#06265a]/90 px-1 text-center shadow-lg backdrop-blur-xs"
                style={{ left: `calc(50% + ${x}px)`, top: `calc(50% + ${y}px)` }}
              >
                <Icon className="h-4 w-4 text-sky-200 mb-1" />
                <span className="text-[7px] font-bold leading-tight tracking-tight text-white/95">
                  {mod.label}
                </span>
              </motion.div>
            );
          })}
        </div>

        {/* Bottom Glassmorphic Security Banner */}
        <div className="relative z-10 w-full max-w-[430px] rounded-xl border border-sky-300/20 bg-[#06224e]/75 px-5 py-3.5 shadow-xl backdrop-blur-md">
          <div className="flex items-center gap-3.5">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-sky-400/30 bg-sky-500/15 text-sky-300">
              <ShieldCheck className="h-5 w-5" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-white">Secure. Reliable. Intelligent</h3>
              <p className="mt-0.5 text-[11px] leading-snug text-slate-300">
                Enterprise solution designed for speed, accuracy and complete control.
              </p>
            </div>
          </div>
        </div>
      </div>

      {/* Right Sign-In Panel (Crisp White) */}
      <div className="flex min-h-screen flex-col justify-between bg-white px-6 py-6 sm:px-12 lg:px-16">
        {/* Top Brand + Company Switcher Pill */}
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="flex items-center gap-1.5">
              <div className="flex h-7 w-7 items-center justify-center rounded-md border-2 border-[#0b63f6] text-[#0b63f6] font-black text-xs">
                RG
              </div>
              <span className="text-xl font-black tracking-tight text-[#0f172a]">Regards</span>
            </div>
            <span className="hidden h-4 w-[1px] bg-slate-200 sm:inline-block" />
            <span className="hidden text-[10px] font-medium uppercase tracking-[0.2em] text-slate-500 sm:inline-block">
              Fast Accurate Information
            </span>
          </div>

          <div className="flex items-center gap-1.5 rounded-md border border-[#e2e8f0] bg-white px-2.5 py-1 text-xs font-medium text-[#334155] shadow-2xs">
            <Building2 className="h-3.5 w-3.5 text-slate-500" />
            <select
              value={company}
              onChange={(e) => setCompany(e.target.value)}
              className="bg-transparent text-xs font-medium text-[#334155] focus:outline-none cursor-pointer"
              aria-label="Select Company"
            >
              <option value="Regards Fashion Ltd.">Regards Fashion Ltd.</option>
              <option value="Regard Garments Ltd.">Regard Garments Ltd.</option>
            </select>
          </div>
        </div>

        {/* Center Login Form */}
        <motion.div
          initial={{ opacity: 0, y: 14 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.35, ease: ERP_EASE }}
          className="mx-auto my-8 w-full max-w-[400px] space-y-5"
        >
          <div>
            <h1 className="text-[26px] font-bold tracking-tight text-[#0f172a]">Welcome back!</h1>
            <p className="mt-1 text-[13px] text-[#64748b]">
              Sign in to continue to your Regards ERP workspace.
            </p>
          </div>

          <AnimatePresence>
          {error && (
            <motion.div
              initial={{ opacity: 0, y: -6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              className="flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-xs text-red-700"
            >
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>{error}</span>
            </motion.div>
          )}
          </AnimatePresence>

          <form onSubmit={handleLogin} className="space-y-4">
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-[#334155]">
                User Name
              </label>
              <div className="relative">
                <Mail className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="Enter Your User Name"
                  className="h-11 w-full rounded-lg border border-[#cbd5e1] bg-white pl-10 pr-3.5 text-sm text-[#0f172a] placeholder:text-slate-400 focus:border-[#0b63f6] focus:outline-none focus:ring-2 focus:ring-[#0b63f6]/15"
                  required
                />
              </div>
            </div>

            <div>
              <div className="mb-1.5 flex items-center justify-between">
                <label className="block text-xs font-semibold text-[#334155]">Password</label>
                <button
                  type="button"
                  onClick={() => setError('Use any 1-click demo role below or enter SUPERADMIN / 1234.')}
                  className="text-xs font-medium text-[#0b63f6] hover:underline"
                >
                  Forgot password?
                </button>
              </div>
              <div className="relative">
                <Lock className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  type={showPassword ? 'text' : 'password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter Your Password"
                  className="h-11 w-full rounded-lg border border-[#cbd5e1] bg-white pl-10 pr-10 text-sm text-[#0f172a] placeholder:text-slate-400 focus:border-[#0b63f6] focus:outline-none focus:ring-2 focus:ring-[#0b63f6]/15"
                  required
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((p) => !p)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            <MotionButton
              type="submit"
              disabled={loading}
              className="flex h-11 w-full items-center justify-center gap-2 rounded-lg bg-[#0b63f6] px-4 text-sm font-semibold text-white shadow-sm transition hover:bg-[#0952cc] disabled:opacity-50"
            >
              {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <LogIn className="h-4 w-4" />}
              <span>{loading ? 'Signing in...' : 'Sign In'}</span>
              {!loading && <ArrowRight className="h-4 w-4" />}
            </MotionButton>
          </form>

          {/* Clean Quick Role Switcher Divider */}
          <div className="space-y-3 pt-1">
            <div className="relative flex items-center justify-center">
              <div className="absolute inset-0 flex items-center">
                <div className="w-full border-t border-[#e2e8f0]" />
              </div>
              <span className="relative bg-white px-3 text-[11px] font-medium text-[#64748b]">
                Quick Role Access
              </span>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              {demoAccounts.map((demo) => (
                <MotionButton
                  key={demo.user}
                  type="button"
                  disabled={loading}
                  onClick={() => handleQuickSeedLogin(demo.user)}
                  className="flex items-center justify-center gap-1.5 rounded-lg border border-[#e2e8f0] bg-white px-3 py-2 text-xs font-semibold text-[#334155] shadow-2xs transition hover:border-[#0b63f6]/50 hover:bg-[#f8fafc] hover:text-[#0b63f6]"
                >
                  <span>{demo.label}</span>
                </MotionButton>
              ))}
            </div>
          </div>
        </motion.div>

        {/* Bottom Security Footer */}
        <div className="flex flex-col sm:flex-row items-center justify-between gap-2 border-t border-slate-100 pt-4 text-[11px] text-[#64748b]">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 text-[#0b63f6]" />
            <span>Your data is protected with enterprise-grade security</span>
          </div>
          <span className="text-[10px] text-[#94a3b8]">
            © 2026 Regards ERP. All Rights Reserved.
          </span>
        </div>
      </div>
    </div>
  );
}
