'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { Scale, ArrowLeft, Sun, Moon, ShieldCheck } from 'lucide-react';

export default function PrivacyPolicy() {
  const [darkMode, setDarkMode] = useState<boolean>(false);

  useEffect(() => {
    const cachedTheme = localStorage.getItem('vidhaan_theme');
    if (cachedTheme === 'dark') {
      setDarkMode(true);
      document.documentElement.classList.add('dark');
    } else {
      setDarkMode(false);
      document.documentElement.classList.remove('dark');
    }
  }, []);

  const toggleTheme = () => {
    const newMode = !darkMode;
    setDarkMode(newMode);
    if (newMode) {
      document.documentElement.classList.add('dark');
      localStorage.setItem('vidhaan_theme', 'dark');
    } else {
      document.documentElement.classList.remove('dark');
      localStorage.setItem('vidhaan_theme', 'light');
    }
  };

  return (
    <div className="min-h-screen bg-[#fdfbf7] dark:bg-[#0d131a] text-slate-800 dark:text-slate-200 transition-colors duration-250">
      {/* Top Header Controls */}
      <header className="bg-[#0f2942] text-white py-4 px-6 border-b-4 border-[#f57c00] shadow-md sticky top-0 z-50">
        <div className="max-w-4xl mx-auto flex items-center justify-between">
          <div className="flex items-center gap-3">
            <Link
              href="/"
              className="flex items-center gap-1.5 px-3 py-1.5 hover:bg-white/10 text-slate-300 hover:text-white rounded-lg transition-all text-xs font-bold"
            >
              <ArrowLeft size={14} />
              <span>Back to App</span>
            </Link>
            <span className="text-slate-500">|</span>
            <div className="flex items-center gap-2">
              <Scale size={20} className="text-amber-500" />
              <span className="font-display font-bold text-sm tracking-tight text-white uppercase">
                Privacy Policy
              </span>
            </div>
          </div>
          <button
            onClick={toggleTheme}
            className="flex items-center justify-center p-2 rounded-xl bg-white/10 hover:bg-white/20 text-white cursor-pointer transition-all"
            title={darkMode ? "Switch to Light Mode" : "Switch to Dark Mode"}
          >
            {darkMode ? <Sun size={14} className="text-amber-500" /> : <Moon size={14} />}
          </button>
        </div>
      </header>

      {/* Main Content Area */}
      <main className="max-w-3xl mx-auto px-6 py-12 md:py-16 space-y-8 animate-slide-in">
        <div className="text-center space-y-3 pb-6 border-b border-slate-200 dark:border-[#243242]">
          <h1 className="text-3xl md:text-4xl font-display font-extrabold text-[#0f2942] dark:text-amber-500 tracking-tight uppercase">
            Privacy Policy
          </h1>
          <p className="text-xs font-mono text-slate-405 dark:text-slate-400">
            Last Updated: December 16, 2026 • Version 1.1 (India)
          </p>
        </div>

        {/* Highlight Callout */}
        <div className="p-4 bg-emerald-500/10 border border-emerald-500/20 rounded-xl flex items-start gap-3">
          <ShieldCheck size={18} className="text-emerald-600 dark:text-emerald-500 shrink-0 mt-0.5" />
          <div className="text-xs leading-relaxed text-slate-700 dark:text-slate-350">
            <strong className="text-[#0f2942] dark:text-emerald-500 block mb-1">
              DATA SECURITY SUMMARY
            </strong>
            We protect your workspace with strict per-user isolation, TLS encryption in transit, automatic 30-day archive cleanup, and instant account/vault deletion. We never sell your queries or use your private documents to train custom models.
          </div>
        </div>

        {/* Sections */}
        <div className="space-y-6 text-sm leading-relaxed font-sans text-slate-700 dark:text-slate-300">
          <section className="space-y-2">
            <h2 className="text-lg font-bold text-[#0f2942] dark:text-slate-105 border-b border-slate-200 dark:border-[#243242] pb-1 font-display">
              1. Information We Collect
            </h2>
            <p>
              To provide a functional research interface and preserve your workspaces, we collect and isolate the following elements:
            </p>
            <ul className="list-disc pl-6 space-y-1.5 text-xs">
              <li><strong>Account Credentials:</strong> Email addresses, salted bcrypt password hashes, or Google OAuth identifiers (`google_id`), along with assigned role and rate-limit quotas.</li>
              <li><strong>Workspace &amp; Research Canvas Data:</strong> Chat threads, messages, pinned citations/clips, and Research Canvas drafts scoped strictly to your user ID.</li>
              <li><strong>Custom Knowledge Vaults:</strong> Private `.pdf`, `.docx`, and `.txt` documents (up to 20MB per file, 100MB per vault) uploaded for isolated `pgvector` indexing, stored in encrypted cloud object storage or dedicated server storage.</li>
              <li><strong>Theme and UI State:</strong> Local UI preferences (light/dark mode, sidebar state) preserved in browser storage.</li>
            </ul>
          </section>

          <section className="space-y-2">
            <h2 className="text-lg font-bold text-[#0f2942] dark:text-slate-105 border-b border-slate-200 dark:border-[#243242] pb-1 font-display">
              2. Third-Party AI Model Processing
            </h2>
            <p>
              Vidhaan AI utilizes external foundational models to embed documents, perform selective OCR on scanned pages, verify retrieved chunks, and synthesize answers.
            </p>
            <p className="bg-[#0f2942]/5 dark:bg-[#151e29] p-3 rounded-lg border border-slate-200 dark:border-[#243242] text-xs leading-normal">
              <strong>IMPORTANT:</strong> Conversational context and relevant excerpts retrieved from statutory indices or your selected Custom Knowledge Vault are transmitted over HTTPS/TLS to Google Gemini APIs (and optional configured failover providers such as Groq) strictly to fulfill your request. Account passwords and unrelated vaults are never transmitted to AI model endpoints.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="text-lg font-bold text-[#0f2942] dark:text-slate-105 border-b border-slate-200 dark:border-[#243242] pb-1 font-display">
              3. Retention, Archive Auto-Purge &amp; Training Policy
            </h2>
            <p>
              <strong>Retention &amp; 30-Day Archive Auto-Deletion:</strong> Active chats, vaults, and Research Canvases remain stored until you archive or delete them. Items moved to <strong>Archive</strong> are automatically and permanently purged after 30 days.
            </p>
            <p>
              <strong>No Custom Model Training:</strong> Vidhaan AI does NOT use your private prompts, uploaded vault documents, or Research Canvas notes to train, fine-tune, or share with other users.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="text-lg font-bold text-[#0f2942] dark:text-slate-105 border-b border-slate-200 dark:border-[#243242] pb-1 font-display">
              4. Data Control &amp; Deletion Rights
            </h2>
            <p>
              You retain full control over your research records and uploaded files:
            </p>
            <ul className="list-disc pl-6 space-y-1.5 text-xs">
              <li><strong>Individual Deletion:</strong> Deleting any thread, Research Canvas, vault, or uploaded file immediately deletes its database records, vector chunks, and underlying stored file.</li>
              <li><strong>Clear Chat History:</strong> Wipe all chat threads and messages from <strong>Profile &amp; Settings</strong> via &quot;Clear Chat History&quot;.</li>
              <li><strong>Permanent Account Deletion:</strong> Selecting &quot;Delete Account &amp; Data&quot; immediately deletes your user record, threads, Research Canvases, vaults, vector embeddings, and uploaded vault files.</li>
            </ul>
          </section>

          <section className="space-y-2">
            <h2 className="text-lg font-bold text-[#0f2942] dark:text-slate-105 border-b border-slate-200 dark:border-[#243242] pb-1 font-display">
              5. Access Isolation, Encryption &amp; Preview Security
            </h2>
            <p>
              All traffic uses HTTPS/TLS encryption in transit and managed database/object storage encryption at rest. Every API query enforces server-side user-UUID ownership checks so vaults, canvases, and threads remain isolated per account. Document previews use short-lived 60-second signed JWT tickets (`X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`), and per-user rate limits protect service stability. Please protect your credentials and sign out on shared devices.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="text-lg font-bold text-[#0f2942] dark:text-slate-105 border-b border-slate-200 dark:border-[#243242] pb-1 font-display">
              6. Contact Us
            </h2>
            <p>
              If you have any questions, concerns, or feedback regarding your privacy or the platform's data policies, please reach out to us at:
            </p>
            <p className="font-mono text-[#f57c00] font-bold">
              support@vidhaanai.online
            </p>
          </section>
        </div>

        {/* Page Footer */}
        <div className="border-t border-slate-200 dark:border-[#243242] pt-6 flex justify-between items-center text-xs text-slate-500 font-mono">
          <span>© {new Date().getFullYear()} Vidhaan AI</span>
          <Link href="/terms" className="text-[#f57c00] hover:underline font-semibold">
            View Terms of Service
          </Link>
        </div>
      </main>
    </div>
  );
}
