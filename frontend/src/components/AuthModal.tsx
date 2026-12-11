'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { AlertCircle, Eye, EyeOff, XIcon, Mail } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

export type AuthMode = 'signin' | 'signup';

const API_BASE_URL = process.env.NEXT_PUBLIC_API_URL || 'https://vidhaan-ai.onrender.com';

export interface AuthModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  authMode: AuthMode;
  onModeToggle: () => void;
  email: string;
  onEmailChange: (value: string) => void;
  password: string;
  onPasswordChange: (value: string) => void;
  loading: boolean;
  error: string;
  onSubmit: (e: React.FormEvent) => void;
}

/**
 * Secure sign-in / sign-up dialog, built on the shadcn/ui Dialog primitive.
 * Brand tokens (Ashoka navy / saffron / cream) are applied via className
 * overrides on top of the base oklch shadcn defaults.
 */
export function AuthModal({
  open,
  onOpenChange,
  authMode,
  onModeToggle,
  email,
  onEmailChange,
  password,
  onPasswordChange,
  loading,
  error,
  onSubmit,
}: AuthModalProps) {
  const [showPassword, setShowPassword] = useState(false);

  const handleGoogleLogin = () => {
    // Ask the API to come back to this exact origin.  The server validates it
    // against the origin allow-list and falls back to FRONTEND_URL when it is
    // not permitted, so this can never be used for an open redirect.
    const redirectTo = `${window.location.origin}/`;
    window.location.href = `${API_BASE_URL}/api/auth/google/login?redirect_to=${encodeURIComponent(redirectTo)}`;
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        showCloseButton={false}
        className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-0 text-slate-800 shadow-xl dark:border-[#2c2c2c] dark:bg-[#1a1a1a] dark:text-slate-100 sm:max-w-md gap-0"
      >
        {/* Navy header bar */}
        <div className="flex items-start justify-between gap-3 border-b-4 border-[#f57c00] bg-[#0f2942] p-6 text-white dark:border-[#dfc380] dark:bg-[#1a365d]">
          <div>
            <DialogTitle className="text-lg font-bold text-white">
              {authMode === 'signin' ? 'Secure Account Sign In' : 'Create Research Account'}
            </DialogTitle>
            <DialogDescription className="mt-0.5 font-mono text-xs uppercase tracking-wider text-slate-300 dark:text-slate-400">
              {authMode === 'signin' ? 'Sovereign Legal Workbench Access' : 'Register Secure Database Credentials'}
            </DialogDescription>
          </div>
          <button
            type="button"
            onClick={() => onOpenChange(false)}
            className="p-1 text-sm font-bold text-slate-400 transition-colors cursor-pointer hover:text-white"
            aria-label="Close"
          >
            <XIcon size={16} />
          </button>
        </div>

        <form onSubmit={onSubmit} className="space-y-4 p-6">
          {error && (
            <div className="flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-xs font-semibold text-red-700">
              <AlertCircle size={14} className="shrink-0" />
              <span className="leading-snug">{error}</span>
            </div>
          )}

          {/* Google OAuth */}
          <div className="space-y-2">
            <Button
              type="button"
              onClick={handleGoogleLogin}
              disabled={loading}
              className="w-full h-10 rounded-xl border border-slate-200 bg-white text-sm font-bold text-slate-700 shadow-sm cursor-pointer hover:bg-slate-50 dark:border-[#2c2c2c] dark:bg-[#121212] dark:text-slate-300 dark:hover:bg-[#1a1a1a] flex items-center justify-center gap-2"
            >
              <Mail size={16} className="text-slate-500" />
              <span className="ml-1">Continue with Google</span>
            </Button>
            <div className="relative flex items-center">
              <div className="flex-1 border-t border-slate-200 dark:border-[#2c2c2c]" />
              <span className="px-2 text-[10px] text-slate-400 dark:text-slate-500 uppercase font-bold">Or continue with email</span>
              <div className="flex-1 border-t border-slate-200 dark:border-[#2c2c2c]" />
            </div>
          </div>

          <div className="space-y-1.5">
            <Label className="text-xs font-bold uppercase tracking-wide text-slate-600 dark:text-slate-400">
              Enter Email Address
            </Label>
            <Input
              type="email"
              required
              placeholder="e.g. user@vidhaan.ai"
              value={email}
              onChange={(e) => onEmailChange(e.target.value)}
              className="h-10 rounded-xl border-slate-200 bg-slate-50 text-sm text-slate-900 focus-visible:border-[#f57c00] focus-visible:ring-[#f57c00]/40 dark:border-[#2c2c2c] dark:bg-[#121212] dark:text-slate-100 dark:focus-visible:border-[#dfc380] dark:focus-visible:ring-[#dfc380]/40"
            />
          </div>

          <div className="space-y-1.5">
            <Label className="text-xs font-bold uppercase tracking-wide text-slate-600 dark:text-slate-400">
              Enter Password
            </Label>
            <div className="relative">
              <Input
                type={showPassword ? 'text' : 'password'}
                required
                minLength={6}
                placeholder="••••••••"
                value={password}
                onChange={(e) => onPasswordChange(e.target.value)}
                className="h-10 rounded-xl border-slate-200 bg-slate-50 pr-11 text-sm text-slate-900 focus-visible:border-[#f57c00] focus-visible:ring-[#f57c00]/40 dark:border-[#2c2c2c] dark:bg-[#121212] dark:text-slate-100 dark:focus-visible:border-[#dfc380] dark:focus-visible:ring-[#dfc380]/40"
              />
              <button
                type="button"
                onClick={() => setShowPassword(!showPassword)}
                className="absolute inset-y-0 right-0 flex items-center pr-3.5 text-slate-400 transition-colors cursor-pointer hover:text-slate-600 dark:hover:text-[#dfc380]"
                title={showPassword ? 'Hide Password' : 'Show Password'}
              >
                {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
              </button>
            </div>
          </div>

          <Button
            type="submit"
            disabled={loading}
            className="h-10 w-full rounded-xl bg-[#0f2942] text-sm font-bold text-white shadow-sm cursor-pointer hover:bg-[#1a365d] dark:bg-[#dfc380] dark:text-slate-900 dark:hover:bg-[#d0b370]"
          >
            {loading
              ? authMode === 'signin'
                ? 'Initializing secure session...'
                : 'Creating database credentials...'
              : authMode === 'signin'
                ? 'Verify & Sign In'
                : 'Register & Sign Up'}
          </Button>

          <div className="mt-2 text-center text-[11px] font-sans leading-relaxed text-slate-500 dark:text-slate-400">
            By signing in, you agree to our{' '}
            <Link href="/terms" target="_blank" className="font-bold text-[#f57c00] hover:underline dark:text-[#dfc380]">
              Terms and Conditions
            </Link>{' '}
            and{' '}
            <Link href="/privacy" target="_blank" className="font-bold text-[#f57c00] hover:underline dark:text-[#dfc380]">
              Privacy Policy
            </Link>.
          </div>

          <div className="mt-2 border-t border-slate-100 pt-1 text-center dark:border-[#2c2c2c]">
            <button
              type="button"
              onClick={onModeToggle}
              className="text-xs font-bold text-[#f57c00] transition-colors cursor-pointer hover:text-[#e06b00] hover:underline dark:text-[#dfc380] dark:hover:text-amber-400"
            >
              {authMode === 'signin'
                ? 'Need a secure account? Register & Sign Up'
                : 'Already have an account? Sign In'}
            </button>
          </div>

          <p className="mt-3 text-center text-[10px] font-sans leading-relaxed text-slate-400 dark:text-slate-500">
            Disclaimer: Secure institutional authentication. User credentials and threads are securely saved back to the primary PostgreSQL node.
          </p>
        </form>
      </DialogContent>
    </Dialog>
  );
}