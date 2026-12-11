'use client';

import React, { useState, useEffect, useRef } from 'react';
import Link from 'next/link';
import PWAInstallBanner from '../components/PWAInstallBanner';
import { apiFetch, refreshSession, setAccessToken, signOutSession } from '@/lib/session';
import {
  ArrowLeft,
  Trash2,
  BookOpen,
  Download,
  Printer,
  Copy,
  Check,
  Plus,
  LogOut
} from 'lucide-react';

interface NotebookCitation {
  id: string;
  act_title: string;
  section_title: string | null;
  pdf_name: string | null;
  snippet: string;
  custom_notes: string | null;
  created_at: string;
}

interface UserSession {
  id: string;
  email: string;
  access_token?: string;
}

export default function WorkspaceNotebook() {
  const [user, setUser] = useState<UserSession | null>(null);
  const [citations, setCitations] = useState<NotebookCitation[]>([]);
  const [draftContent, setDraftContent] = useState<string>('');
  const [editingNotesId, setEditingNotesId] = useState<string | null>(null);
  const [editingNotesText, setEditingNotesText] = useState<string>('');
  const [copySuccess, setCopySuccess] = useState<boolean>(false);
  const [darkMode, setDarkMode] = useState<boolean>(false);
  const [sidebarOpen, setSidebarOpen] = useState<boolean>(false);
  
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const API_BASE_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:8000';

  // Fetch Notebook Citations
  const fetchNotebook = async (token: string) => {
    try {
      const res = await apiFetch(`${API_BASE_URL}/api/notebook`, {
        headers: {
          'Authorization': `Bearer ${token}`
        }
      });
      if (res.ok) {
        const data = await res.json();
        setCitations(data);
      }
    } catch (e) {
      console.error("Failed to load notebook database:", e);
    }
  };

  // Load Session and Draft on mount
  useEffect(() => {
    // 1. Theme Configuration
    const cachedTheme = localStorage.getItem('vidhaan_theme');
    if (cachedTheme === 'dark') {
      setTimeout(() => {
        setDarkMode(true);
        document.documentElement.classList.add('dark');
      }, 0);
    }

    // 2. Auth Session Check
    //    The access token is never persisted to localStorage.  The session is
    //    restored from the httpOnly refresh cookie instead.
    (async () => {
      try {
        const restored = await refreshSession();
        if (restored?.access_token) {
          setAccessToken(restored.access_token);
          setUser(restored as unknown as UserSession);
          fetchNotebook(restored.access_token);
        } else {
          // Redirect to home if not signed in
          window.location.href = '/';
        }
      } catch (e) {
        console.error("Auth session restore error:", e);
        window.location.href = '/';
      }
    })();

    // 4. Default sidebar state on large screens
    if (typeof window !== 'undefined') {
      const isLarge = window.matchMedia('(min-width: 768px)').matches;
      setTimeout(() => {
        setSidebarOpen(isLarge);
      }, 0);
    }

    // 3. Draft Restore
    const savedDraft = localStorage.getItem('vidhaan_notebook_draft');
    setTimeout(() => {
      if (savedDraft) {
        setDraftContent(savedDraft);
      } else {
        setDraftContent(
          `# LEGAL BRIEF OUTLINE\n\n## CASE ARGUMENTS & STATUTORY GROUNDS\n\nType your argument outline here. You can insert pinned statutory references from the left panel directly at the cursor using the "Insert Reference" option.\n\n`
        );
      }
    }, 0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Save draft content to localStorage
  const handleDraftChange = (text: string) => {
    setDraftContent(text);
    localStorage.setItem('vidhaan_notebook_draft', text);
  };

  // Unpin / Remove Citation
  const handleUnpin = async (citationId: string) => {
    if (!user) return;
    if (!confirm("Are you sure you want to remove this citation from your notebook?")) return;

    try {
      const res = await apiFetch(`${API_BASE_URL}/api/notebook/pin/${citationId}`, {
        method: 'DELETE',
        headers: {
          'Authorization': `Bearer ${user.access_token}`
        }
      });
      if (res.ok) {
        setCitations((prev) => prev.filter((c) => c.id !== citationId));
      }
    } catch (e) {
      console.error("Unpin error:", e);
    }
  };

  // Save Notes for Citation
  const handleSaveNotes = async (citationId: string) => {
    if (!user) return;
    try {
      const res = await apiFetch(`${API_BASE_URL}/api/notebook/pin/${citationId}`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${user.access_token}`
        },
        body: JSON.stringify({ custom_notes: editingNotesText })
      });
      if (res.ok) {
        setCitations((prev) =>
          prev.map((c) => (c.id === citationId ? { ...c, custom_notes: editingNotesText } : c))
        );
        setEditingNotesId(null);
      }
    } catch (e) {
      console.error("Failed to update notes:", e);
    }
  };

  // Insert citation snippet at cursor position
  const handleInsertReference = (c: NotebookCitation) => {
    if (!textareaRef.current) return;

    const citationText = `\n--- REFERENCE ---\nAct: ${c.act_title}\nSection: ${c.section_title || 'Unmarked'}\nSnippet: "${c.snippet}"\nNotes: ${c.custom_notes || 'None'}\n------------------\n\n`;

    const start = textareaRef.current.selectionStart;
    const end = textareaRef.current.selectionEnd;
    const currentText = draftContent;

    const updatedText = currentText.substring(0, start) + citationText + currentText.substring(end);
    handleDraftChange(updatedText);

    // Reset cursor focus
    setTimeout(() => {
      if (textareaRef.current) {
        textareaRef.current.focus();
        textareaRef.current.selectionStart = textareaRef.current.selectionEnd = start + citationText.length;
      }
    }, 100);
  };

  // Copy Draft to Clipboard
  const handleCopyDraft = () => {
    navigator.clipboard.writeText(draftContent);
    setCopySuccess(true);
    setTimeout(() => setCopySuccess(false), 2000);
  };

  // Download Brief as Text
  const handleDownload = () => {
    const blob = new Blob([draftContent], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'Vidhaan_Legal_Brief.txt';
    link.click();
    URL.revokeObjectURL(url);
  };

  // Print outline
  const handlePrint = () => {
    window.print();
  };

  // Sign Out Handler
  const handleSignOut = async () => {
    // Revoke the server side refresh session, then return to the landing page.
    await signOutSession();
    window.location.href = '/';
  };

  const renderCitationsList = () => (
    <>
      <div className="p-4 border-b border-slate-200 dark:border-[#2c2c2c] bg-white dark:bg-[#121212] shrink-0">
        <div className="flex items-center justify-between">
          <h2 className="text-xs font-bold uppercase tracking-widest text-[#0f2942] dark:text-[#dfc380] flex items-center gap-1.5">
            <BookOpen size={13} className="text-[#f57c00]" />
            <span>Pinned Citations ({citations.length})</span>
          </h2>
          <button 
            onClick={() => setSidebarOpen(false)}
            className="md:hidden text-slate-400 hover:text-slate-600 dark:hover:text-white cursor-pointer text-xs font-bold p-1"
            title="Close panel"
          >
            ✕
          </button>
        </div>
        <p className="text-[10px] text-slate-400 mt-1">
          Select or copy statutory segments to draft legal briefings.
        </p>
      </div>

      <div className="flex-1 overflow-y-auto p-4 space-y-4 font-sans">
        {citations.length === 0 ? (
          <div className="text-center py-12 text-slate-400 font-mono text-xs">
            No citations pinned yet.
            <br />
            <span className="text-[10px] block mt-1.5">
              Run statutory queries in the chat and bookmark primary sources.
            </span>
          </div>
        ) : (
          citations.map((c) => {
            const isEditing = editingNotesId === c.id;
            return (
              <div
                key={c.id}
                className="p-3.5 rounded-xl border border-slate-200 dark:border-[#2c2c2c] bg-white dark:bg-[#1a1a1a] hover:shadow-2xs transition-shadow text-left space-y-2.5 relative group"
              >
                <div className="flex items-center justify-between">
                  <span className="font-bold text-[#0f2942] dark:text-[#dfc380] font-mono text-[11px] uppercase tracking-wide truncate max-w-[70%]">
                    {c.section_title || 'Statute Section'}
                  </span>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {c.pdf_name && (() => {
                      const file = c.pdf_name;
                      let linkPath = "";
                      const filename = file.split('/').pop() || "";
                      if (file.toLowerCase().includes('constitution')) {
                        linkPath = `constitution/${filename}`;
                      } else if (file.toLowerCase().includes('legal_affairs') || file.toLowerCase().includes('mediation') || file.toLowerCase().includes('advocates') || file.toLowerCase().includes('notaries')) {
                        linkPath = `department_of_legal_affairs/${filename}`;
                      } else if (file.toLowerCase().includes('justice') || file.toLowerCase().includes('courts') || file.toLowerCase().includes('judges') || file.toLowerCase().includes('contempt')) {
                        linkPath = `department_of_justice/${filename}`;
                      } else {
                        linkPath = `legislative_department/${filename}`;
                      }
                      const linkUrl = `/data/${encodeURIComponent(linkPath).replace(/%2F/g, '/')}`;

                      return (
                        <a 
                          href={linkUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-[9px] bg-slate-100 dark:bg-slate-800 hover:bg-amber-100 dark:hover:bg-[#dfc380]/10 text-slate-500 hover:text-[#f57c00] dark:text-slate-400 px-2 py-0.5 rounded font-mono font-bold truncate max-w-[80px] hover:underline transition-colors cursor-pointer"
                          title={`Open ${c.pdf_name}`}
                        >
                          {c.pdf_name}
                        </a>
                      );
                    })()}
                    <button
                      onClick={() => handleUnpin(c.id)}
                      className="text-slate-400 hover:text-red-500 cursor-pointer p-0.5"
                      title="Remove citation"
                    >
                      <Trash2 size={11} />
                    </button>
                  </div>
                </div>

                <p className="text-slate-600 dark:text-slate-300 italic text-[11.5px] leading-relaxed pl-2 border-l-2 border-[#f57c00]/60 font-sans">
                  &quot;{c.snippet}&quot;
                </p>

                {/* Annotations / Notes */}
                <div className="bg-[#fdfbf7] dark:bg-[#121212] rounded-lg p-2 border border-slate-100 dark:border-[#2c2c2c] text-[11px]">
                  <div className="text-[9px] font-bold text-slate-400 uppercase tracking-wider mb-1 font-mono">
                    My Research Notes:
                  </div>
                  {isEditing ? (
                    <div className="space-y-1.5">
                      <textarea
                        value={editingNotesText}
                        onChange={(e) => setEditingNotesText(e.target.value)}
                        className="w-full bg-white dark:bg-[#1a1a1a] border border-slate-300 dark:border-[#2c2c2c] rounded-md p-1.5 text-xs text-slate-800 dark:text-slate-100 focus:outline-none font-sans"
                        rows={3}
                        placeholder="Add brief details, court arguments, or notes..."
                      />
                      <div className="flex justify-end gap-1.5">
                        <button
                          onClick={() => setEditingNotesId(null)}
                          className="px-2 py-1 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 rounded text-[10px] cursor-pointer"
                        >
                          Cancel
                        </button>
                        <button
                          onClick={() => handleSaveNotes(c.id)}
                          className="px-2 py-1 bg-[#f57c00] hover:bg-[#dd6b20] text-white rounded text-[10px] cursor-pointer font-bold"
                        >
                          Save
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="flex items-start justify-between gap-2 text-slate-600 dark:text-slate-300">
                      <span className="whitespace-pre-wrap leading-relaxed font-sans italic">
                        {c.custom_notes || 'No annotations added. Click edit to add notes.'}
                      </span>
                      <button
                        onClick={() => {
                          setEditingNotesId(c.id);
                          setEditingNotesText(c.custom_notes || '');
                        }}
                        className="text-[#f57c00] hover:underline cursor-pointer font-bold shrink-0"
                      >
                        Edit
                      </button>
                    </div>
                  )}
                </div>

                <div className="flex items-center gap-2 mt-1">
                  <button
                    onClick={() => handleInsertReference(c)}
                    className="flex-1 py-1.5 border border-dashed border-[#f57c00]/40 hover:border-[#f57c00] rounded-lg text-[10.5px] font-bold text-[#f57c00] bg-amber-500/5 hover:bg-amber-500/10 cursor-pointer flex items-center justify-center gap-1.5 transition-all"
                  >
                    <Plus size={11} />
                    <span>Insert Reference</span>
                  </button>
                  <button
                    onClick={() => handleUnpin(c.id)}
                    className="px-2.5 py-1.5 border border-slate-200 dark:border-[#2c2c2c] hover:border-red-500 dark:hover:border-red-500/30 rounded-lg text-[10.5px] font-bold text-slate-500 dark:text-slate-400 hover:text-red-500 dark:hover:text-red-400 bg-white dark:bg-[#1a1a1a] cursor-pointer transition-all"
                    title="Unpin citation"
                  >
                    <Trash2 size={11} />
                  </button>
                </div>
              </div>
            );
          })
        )}
      </div>
    </>
  );

  return (
    <div className={`min-h-screen flex flex-col font-sans select-none bg-[#fdfbf7] dark:bg-[#121212] text-slate-800 dark:text-slate-100 ${darkMode ? 'dark' : ''}`}>
      <PWAInstallBanner />
      
      {/* 1. Header ribbon */}
      <header className="h-16 border-b border-slate-200 dark:border-[#2c2c2c] bg-white dark:bg-[#1a1a1a] px-6 flex items-center justify-between shrink-0 select-none">
        <div className="flex items-center gap-3">
          <Link
            href="/"
            className="flex items-center gap-1.5 px-3 py-1.5 hover:bg-slate-100 dark:hover:bg-[#2c2c2c] text-slate-600 dark:text-slate-300 hover:text-[#f57c00] rounded-lg transition-colors cursor-pointer text-xs font-bold shrink-0"
            title="Return to Chat Workspace"
          >
            <ArrowLeft size={16} />
            <span className="hidden sm:inline">Return to Chat</span>
            <span className="inline sm:hidden">Chat</span>
          </Link>
          <span className="text-slate-300 dark:text-[#2c2c2c]">|</span>
          <button
            onClick={() => setSidebarOpen(!sidebarOpen)}
            className="p-1.5 hover:bg-slate-100 dark:hover:bg-[#2c2c2c] rounded-lg text-slate-600 dark:text-slate-400 transition-colors cursor-pointer flex items-center gap-1.5 shrink-0"
            title={sidebarOpen ? "Collapse Pinned Citations Panel" : "Expand Pinned Citations Panel"}
          >
            <BookOpen size={16} className="text-[#f57c00]" />
            <span className="text-xs font-bold text-slate-700 dark:text-slate-300 hidden sm:inline">Pinned Citations</span>
          </button>
        </div>

        <div className="flex items-center gap-3">
          {/* PWA Install Button */}
          <button
            onClick={() => (window as any).triggerPWAInstall?.()}
            className="flex items-center gap-1.5 px-3 py-1.5 border border-slate-200 dark:border-[#2c2c2c] hover:border-slate-800 dark:hover:border-slate-400 text-slate-600 dark:text-slate-350 hover:text-slate-900 rounded-lg transition-colors cursor-pointer text-xs font-bold shrink-0"
            title="Install Vidhaan AI App"
          >
            <Download size={14} />
            <span className="hidden sm:inline">Install App</span>
          </button>

          <button
            onClick={handleSignOut}
            className="flex items-center gap-1.5 px-3 py-1.5 hover:bg-red-50 dark:hover:bg-red-950/20 text-slate-500 hover:text-red-650 dark:text-slate-400 dark:hover:text-red-400 rounded-lg transition-colors cursor-pointer text-xs font-bold shrink-0"
            title="Sign out of Vidhaan AI"
          >
            <LogOut size={15} />
            <span>Logout</span>
          </button>
        </div>
      </header>

      {/* 2. Three Column Layout */}
      <div className="flex-1 flex flex-col md:flex-row overflow-hidden h-[calc(100vh-64px)]">
               {/* COLUMN A: Notebook Pinned Citations (Desktop sidebar panel) */}
        <div className={`hidden md:flex flex-col bg-[#fcfaf5] dark:bg-[#0d0d0d] border-r border-slate-200 dark:border-[#2c2c2c] overflow-hidden transition-all duration-300 shrink-0 ${
          sidebarOpen ? 'w-80 lg:w-96' : 'w-0 border-r-0'
        }`}>
          {renderCitationsList()}
        </div>

        {/* Mobile slide-over drawer sidebar */}
        {sidebarOpen && (
          <div 
            className="fixed inset-0 bg-slate-900/40 backdrop-blur-xs z-20 md:hidden animate-fade-in"
            onClick={() => setSidebarOpen(false)}
          />
        )}
        <div className={`fixed inset-y-0 left-0 top-16 w-[85%] max-w-[340px] bg-[#fcfaf5] dark:bg-[#0d0d0d] border-r border-slate-200 dark:border-[#2c2c2c] z-30 flex flex-col overflow-hidden md:hidden transition-transform duration-300 shadow-2xl ${
          sidebarOpen ? 'translate-x-0' : '-translate-x-full'
        }`}>
          {renderCitationsList()}
        </div>

        {/* COLUMN B: Rich Text Editor Area (Width: 2/3) */}
        <div className="flex-1 flex flex-col overflow-hidden bg-white dark:bg-[#121212] relative">
          <div className="p-4 border-b border-slate-200 dark:border-[#2c2c2c] flex items-center justify-start gap-2.5 shrink-0 bg-slate-50 dark:bg-[#1a1a1a]">
            <button
              onClick={handleCopyDraft}
              className="flex items-center gap-1.5 px-3 py-1.5 border border-slate-200 dark:border-[#2c2c2c] hover:border-slate-350 dark:hover:border-slate-400 rounded-lg text-[11px] font-bold text-slate-600 dark:text-slate-300 bg-white dark:bg-[#1a1a1a] cursor-pointer hover:shadow-xs transition-all"
            >
              {copySuccess ? <Check size={11} className="text-emerald-600" /> : <Copy size={11} />}
              <span>{copySuccess ? 'Copied!' : 'Copy to Clipboard'}</span>
            </button>
            <button
              onClick={handleDownload}
              className="flex items-center gap-1.5 px-3 py-1.5 border border-slate-200 dark:border-[#2c2c2c] hover:border-[#f57c00] dark:hover:border-[#dfc380] rounded-lg text-[11px] font-bold text-slate-655 dark:text-slate-300 hover:text-[#f57c00] dark:hover:text-[#dfc380] bg-white dark:bg-[#1a1a1a] cursor-pointer hover:shadow-xs transition-all"
            >
              <Download size={11} />
              <span>Export Brief</span>
            </button>
            <button
              onClick={handlePrint}
              className="flex items-center gap-1.5 px-3 py-1.5 bg-[#0f2942] dark:bg-[#dfc380] hover:bg-[#1a365d] dark:hover:bg-[#d0b370] rounded-lg text-[11px] font-bold text-white dark:text-slate-900 cursor-pointer shadow-xs transition-all"
            >
              <Printer size={11} />
              <span>Print Brief</span>
            </button>
          </div>

          <div className="flex-1 p-6 overflow-hidden flex flex-col bg-white dark:bg-[#121212]">
            <span className="text-[10px] font-bold font-mono text-slate-400 dark:text-slate-500 uppercase tracking-widest block mb-2">
              Notebook Editor Whiteboard
            </span>
            <textarea
              ref={textareaRef}
              value={draftContent}
              onChange={(e) => handleDraftChange(e.target.value)}
              className="flex-1 w-full h-full bg-[#faf8f5] dark:bg-[#1a1a1a] border border-slate-200 dark:border-[#2c2c2c] rounded-2xl p-6 text-sm text-slate-800 dark:text-slate-200 font-mono leading-relaxed focus:outline-none focus:ring-1 focus:ring-[#f57c00]/50 dark:focus:ring-[#dfc380]/50 shadow-inner overflow-y-auto resize-none"
              placeholder="Case Brief Outline..."
            />
          </div>
        </div>

      </div>

      {/* Embedded Printing Styles */}
      <style jsx global>{`
        @media print {
          header, 
          .md\\:w-80, 
          .lg\\:w-96, 
          .shrink-0 {
            display: none !important;
          }
          .flex-1 {
            width: 100% !important;
            padding: 0 !important;
          }
          textarea {
            border: none !important;
            box-shadow: none !important;
            background: white !important;
            color: black !important;
            height: auto !important;
            overflow: visible !important;
          }
        }
      `}</style>
    </div>
  );
}
