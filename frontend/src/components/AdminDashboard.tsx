'use client';

import React, { useState, useEffect } from 'react';
import { User as UserIcon, Shield, Settings, Trash2, ArrowLeft, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

export interface AdminUserRow {
  id: string;
  email: string;
  role: string;
  is_admin: boolean;
  email_verified: boolean;
  oauth: boolean;
  rate_limit_rpm: number;
  rate_limit_rph: number;
  created_at: string;
}

export interface AdminDashboardProps {
  user: { id: string; email: string; is_admin?: boolean; role?: string; access_token?: string } | null;
  onBack: () => void;
  apiBaseUrl: string;
  brandSlot?: React.ReactNode;
}

/**
 * LiteLLM-style admin dashboard for RBAC and per-user rate limit control.
 * Only accessible to users with role=admin.
 */
export function AdminDashboard({ user, onBack, apiBaseUrl, brandSlot }: AdminDashboardProps) {
  const [users, setUsers] = useState<AdminUserRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState<string | null>(null); // userId being saved
  const [error, setError] = useState<string | null>(null);
  const [stats, setStats] = useState<any>(null);

  const headers = () => ({
    'Content-Type': 'application/json',
    Authorization: `Bearer ${user?.access_token || ''}`,
  });

  const fetchData = async () => {
    if (!user?.access_token) return;
    setLoading(true);
    setError(null);
    try {
      const [uRes, sRes] = await Promise.all([
        fetch(`${apiBaseUrl}/api/admin/users`, { headers: headers() }),
        fetch(`${apiBaseUrl}/api/admin/stats`, { headers: headers() }),
      ]);
      if (uRes.ok) setUsers(await uRes.json());
      if (sRes.ok) setStats(await sRes.json());
    } catch (err) {
      setError('Failed to load admin data.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchData();
  }, [user?.access_token, apiBaseUrl]);

  const updateUser = async (id: string, updates: Partial<AdminUserRow>) => {
    setSaving(id);
    try {
      const res = await fetch(`${apiBaseUrl}/api/admin/users/${id}`, {
        method: 'PATCH',
        headers: headers(),
        body: JSON.stringify(updates),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        setError(err.detail || 'Failed to update user.');
        return;
      }
      const updated = await res.json();
      setUsers((prev) =>
        prev.map((u) => (u.id === id ? { ...u, ...updated } : u))
      );
      setError(null);
    } catch {
      setError('Failed to update user.');
    } finally {
      setSaving(null);
    }
  };

  const isAdmin = user?.role === 'admin' || user?.is_admin;

  if (!isAdmin) {
    return (
      <div className="flex-1 flex flex-col h-full bg-[#fdfbf7] dark:bg-[#121212]">
        <div className="flex-1 flex items-center justify-center">
          <div className="text-center">
            <Shield size={48} className="text-slate-400 mb-4" />
            <h2 className="text-lg font-bold text-slate-900 dark:text-white">Admin Access Required</h2>
            <p className="text-slate-500 dark:text-slate-400 mt-1">
              You do not have permission to view the admin dashboard.
            </p>
            <Button onClick={onBack} className="mt-4">
              <ArrowLeft size={14} /> Back to Home
            </Button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="flex-1 flex flex-col h-full bg-[#fdfbf7] dark:bg-[#121212] overflow-hidden">
      {/* Header */}
      <header className="h-16 border-b border-slate-200 dark:border-[#2c2c2c] px-4 md:px-6 flex items-center justify-between bg-white dark:bg-[#1a1a1a] shrink-0">
        <div className="flex items-center gap-3 min-w-0">
          {brandSlot && (
            <>
              {brandSlot}
              <span className="text-slate-300 dark:text-[#2c2c2c] hidden sm:inline">|</span>
            </>
          )}
          <button
            onClick={onBack}
            className="flex items-center justify-center p-2 rounded-xl bg-slate-100 dark:bg-[#2c2c2c] text-slate-700 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-[#3c3c3c] transition-colors cursor-pointer shrink-0"
            title="Back to Home"
          >
            <ArrowLeft size={16} />
          </button>
          <div className="min-w-0">
            <h2 className="text-sm font-bold text-[#0f2942] dark:text-[#dfc380] uppercase tracking-wider truncate">
              Admin Workbench
            </h2>
            <p className="text-[10px] text-slate-500 dark:text-slate-400 font-mono -mt-0.5 uppercase truncate">
              RBAC & Rate Limit Control
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <Badge user={user} />
        </div>
      </header>

      <div className="flex-1 overflow-y-auto p-6 sm:p-8">
        {error && (
          <div className="mb-4 p-3 rounded-lg border border-red-200 bg-red-50 text-xs font-semibold text-red-700 flex items-center gap-2">
            <AlertCircleIcon size={14} />
            <span>{error}</span>
          </div>
        )}

        {/* Stats cards */}
        {stats && (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
            <StatCard title="Total Users" value={stats.total_users} color="text-[#0f2942]" />
            <StatCard title="Admin Users" value={stats.admin_users} color="text-[#f57c00]" />
            <StatCard title="Total Threads" value={stats.total_threads} color="text-[#1a365d]" />
            <StatCard title="Total Vaults" value={stats.total_vaults} color="text-[#b45309]" />
          </div>
        )}

        {/* Users table */}
        <div className="bg-white dark:bg-[#1a1a1a] border border-slate-200 dark:border-[#2c2c2c] rounded-2xl overflow-hidden shadow-sm">
          <div className="border-b border-slate-200 dark:border-[#2c2c2c] bg-slate-50 dark:bg-[#121212] p-4">
            <h3 className="text-xs font-bold uppercase tracking-widest text-slate-500 dark:text-slate-400">
              User Management ({users.length})
            </h3>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200 dark:border-[#2c2c2c] bg-slate-50/50 dark:bg-[#12121a]/50">
                  <th className="p-3 font-bold text-slate-600 dark:text-slate-300">Email</th>
                  <th className="p-3 font-bold text-slate-600 dark:text-slate-300">Role</th>
                  <th className="p-3 font-bold text-slate-600 dark:text-slate-300">Rate Limit /min</th>
                  <th className="p-3 font-bold text-slate-600 dark:text-slate-300">Rate Limit /hr</th>
                  <th className="p-3 font-bold text-slate-600 dark:text-slate-300">Auth Method</th>
                  <th className="p-3 font-bold text-slate-600 dark:text-slate-300">Verified</th>
                  <th className="p-3 font-bold text-slate-600 dark:text-slate-300 text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {users.map((u) => (
                  <tr key={u.id} className="border-b border-slate-100 dark:border-[#2c2c2c] hover:bg-slate-50 dark:hover:bg-[#1a1a1a] transition-colors">
                    <td className="p-3 text-slate-700 dark:text-slate-200 font-medium truncate max-w-[200px]">
                      {u.email}
                    </td>
                    <td className="p-3">
                      <select
                        value={u.role}
                        onChange={(e) => updateUser(u.id, { role: e.target.value })}
                        disabled={saving === u.id}
                        className="h-8 w-24 rounded border border-slate-200 dark:border-[#2c2c2c] bg-white dark:bg-[#121212] text-xs text-slate-700 dark:text-slate-200 focus:outline-none focus:border-[#f57c00] dark:focus:border-[#dfc380] disabled:opacity-50"
                      >
                        <option value="user">User</option>
                        <option value="admin">Admin</option>
                      </select>
                    </td>
                    <td className="p-3">
                      <Input
                        type="number"
                        value={u.rate_limit_rpm}
                        onChange={(e) =>
                          updateUser(u.id, { rate_limit_rpm: parseInt(e.target.value) || 0 })
                        }
                        disabled={saving === u.id}
                        className="h-8 w-20 rounded border border-slate-200 dark:border-[#2c2c2c] bg-white dark:bg-[#121212] text-xs text-slate-700 dark:text-slate-200 focus:outline-none focus:border-[#f57c00] dark:focus:border-[#dfc380] disabled:opacity-50"
                      />
                    </td>
                    <td className="p-3">
                      <Input
                        type="number"
                        value={u.rate_limit_rph}
                        onChange={(e) =>
                          updateUser(u.id, { rate_limit_rph: parseInt(e.target.value) || 0 })
                        }
                        disabled={saving === u.id}
                        className="h-8 w-20 rounded border border-slate-200 dark:border-[#2c2c2c] bg-white dark:bg-[#121212] text-xs text-slate-700 dark:text-slate-200 focus:outline-none focus:border-[#f57c00] dark:focus:border-[#dfc380] disabled:opacity-50"
                      />
                    </td>
                    <td className="p-3 text-slate-700 dark:text-slate-200 text-xs">
                      {u.oauth ? 'Google OAuth' : 'Email/Password'}
                    </td>
                    <td className="p-3 text-slate-700 dark:text-slate-200 text-xs">
                      {u.email_verified ? '✓' : '—'}
                    </td>
                    <td className="p-3 text-right">
                      {saving === u.id ? (
                        <Loader2 size={14} className="animate-spin text-slate-400" />
                      ) : (
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => fetchData()}
                          className="h-7 px-2 text-xs text-slate-500 hover:text-[#f57c00] dark:hover:text-[#dfc380] border-slate-200 dark:border-[#2c2c2c]"
                        >
                          Refresh
                        </Button>
                      )}
                    </td>
                  </tr>
                ))}
                {users.length === 0 && (
                  <tr>
                    <td colSpan={7} className="p-4 text-center text-slate-500 dark:text-slate-400 text-xs">
                      No users found.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>

        {loading && (
          <div className="mt-4 flex justify-center">
            <Loader2 size={20} className="animate-spin text-[#0f2942]" />
          </div>
        )}
      </div>
    </div>
  );
}

function Badge({ user }: { user: any }) {
  return (
    <span className="px-2.5 py-0.5 rounded text-[10px] font-bold uppercase bg-[#f57c00]/10 text-[#f57c00] dark:text-[#dfc380] dark:bg-[#dfc380]/10 border border-[#f57c00]/20 dark:border-[#dfc380]/20">
      ADMIN: {user?.email?.split('@')[0] || 'user'}
    </span>
  );
}

function StatCard({ title, value, color }: { title: string; value: number; color: string }) {
  return (
    <div className={`p-4 rounded-xl border border-slate-200 dark:border-[#2c2c2c] bg-white dark:bg-[#1a1a1a] ${color}`}>
      <div className="text-[10px] font-bold uppercase tracking-widest text-slate-500 dark:text-slate-400 mb-1">
        {title}
      </div>
      <div className="text-2xl font-bold text-slate-900 dark:text-white">{value}</div>
    </div>
  );
}

function AlertCircleIcon({ size }: { size: number }) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className="lucide lucide-alert-circle"
    >
      <circle cx="12" cy="12" r="10" />
      <line x1="12" y1="8" x2="12" y2="12" />
      <line x1="12" y1="16" x2="12.01" y2="16" />
    </svg>
  );
}
