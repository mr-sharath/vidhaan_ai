'use client';

import React, { useState, useEffect, useRef } from 'react';
import Link from 'next/link';
import PWAInstallBanner from './components/PWAInstallBanner';
import {
  useLandingRevealAndCounters,
  handleSpotlightMove,
  StatuteMagnifierCard,
  StatutesMarquee,
  EvalBenchmarkVisualizer,
} from './components/LandingLiveElements';
import { AuthModal } from '@/components/AuthModal';
import { WelcomeModal } from '@/components/WelcomeModal';
import { SourceDrawer } from '@/components/SourceDrawer';
import { ChatFooter } from '@/components/ChatFooter';
import { AdminDashboard } from '@/components/AdminDashboard';
import {
  Scale,
  Database,
  Cpu,
  Sparkles,
  Plus,
  Trash2,
  Send,
  BookOpen,
  PanelLeft,
  ExternalLink,
  AlertCircle,
  Check,
  Copy,
  Info,
  ArrowRight,
  User,
  LogOut,
  Building,
  Briefcase,
  FileText,
  Settings,
  Sun,
  Moon,
  Pin,
  Notebook,
  ArrowLeft,
  Download,
  UploadCloud,
  Folder,
  FolderOpen,
  Eye,
  EyeOff,
  ShieldCheck,
  Shield,
  LayoutGrid,
  MessageSquare,
  MoreVertical,
  Archive,
  Pencil,
  RotateCcw
} from 'lucide-react';

interface Source {
  act_title: string;
  section_title: string;
  pdf_name?: string;
  pdf_relative_path?: string;
  metadata: {
    source_file?: string;
    [key: string]: unknown;
  };
  snippets: string[];
}

interface Message {
  role: 'user' | 'assistant';
  content: string;
  sources?: Source[];
  model?: string;
  searchMeta?: {
    count?: number;
    time_ms?: number;
    type?: string;
    grounding_mode?: string;
    grounding_reason?: string;
    verified_citations?: string[];
    filtered_out?: number;
  };
  kbUtilization?: {
    utilized: boolean;
    explanation: string;
  };
}

interface ResearchCanvas {
  id: string;
  title: string;
  topic_type: 'general' | 'legal' | 'news' | 'academic';
  description?: string | null;
  canvas_content: string;
  clip_count: number;
  created_at: string;
  updated_at: string;
}

interface ResearchClip {
  id: string;
  notebook_id: string;
  clip_type: 'response' | 'citation' | 'note' | 'link' | 'vault_excerpt';
  title: string;
  content: string;
  source_meta?: {
    thread_id?: string;
    thread_title?: string;
    act_title?: string;
    section_title?: string;
    pdf_name?: string;
    url?: string;
    model?: string;
    grounding_mode?: string;
    [key: string]: unknown;
  };
  tags?: string[];
  notes?: string;
  created_at: string;
}

interface Thread {
  id: string;
  title: string;
  is_pinned?: boolean;
  created_at: string;
}

interface UserSession {
  id: string;
  email: string;
  created_at: string;
  access_token?: string;
  is_admin?: boolean;
  role?: string;
}

const API_BASE_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:8000';

const KB_METADATA_PREFIX = '__KB_UTILIZATION_METADATA__:';

function stripKbMetadata(text: string): string {
  if (!text) return '';
  const metaIdx = text.indexOf(KB_METADATA_PREFIX);
  const clean = metaIdx !== -1 ? text.substring(0, metaIdx) : text;
  return clean.trim();
}

export default function VidhaanAIWorkspace() {
  // --- User Auth & State ---
  const [user, setUser] = useState<UserSession | null>(null);
  const [showAuthModal, setShowAuthModal] = useState<boolean>(false);
  const [authEmail, setAuthEmail] = useState<string>('');
  const [authPassword, setAuthPassword] = useState<string>('');
  const [showPassword, setShowPassword] = useState<boolean>(false);
  const [authMode, setAuthMode] = useState<'signin' | 'signup'>('signin');
  const [authLoading, setAuthLoading] = useState<boolean>(false);
  const [authError, setAuthError] = useState<string>('');

  // --- Profile & Welcome Modal States ---
  const [workspaceView, setWorkspaceView] = useState<'dashboard' | 'chat' | 'profile' | 'vault' | 'notebook' | 'archive' | 'admin'>('dashboard');
  const [canvasPanelOpen, setCanvasPanelOpen] = useState<boolean>(false);
  const [homeMenuKey, setHomeMenuKey] = useState<string | null>(null);
  const [renamingItem, setRenamingItem] = useState<{ kind: 'thread' | 'vault' | 'canvas'; id: string; value: string } | null>(null);
  const [archivedData, setArchivedData] = useState<{ threads: any[]; vaults: any[]; canvases: any[] }>({ threads: [], vaults: [], canvases: [] });
  const [archiveTab, setArchiveTab] = useState<'all' | 'threads' | 'vaults' | 'canvases'>('all');
  const [showWelcomeModal, setShowWelcomeModal] = useState<boolean>(false);
  const [welcomeCheckbox, setWelcomeCheckbox] = useState<boolean>(false);
  const [profileActionLoading, setProfileActionLoading] = useState<boolean>(false);
  const [profileError, setProfileError] = useState<string>('');


  // --- Workspace State ---
  const [threads, setThreads] = useState<Thread[]>([]);
  const [activeThreadId, setActiveThreadId] = useState<string>('');
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState<string>('');
  const [augmentedMode, setAugmentedMode] = useState<boolean>(true);
  const [isStreaming, setIsStreaming] = useState<boolean>(false);
  const [statusMessage, setStatusMessage] = useState<string>('');
  const [sidebarOpen, setSidebarOpen] = useState<boolean>(() => {
    if (typeof window !== 'undefined') {
      const saved = localStorage.getItem('vidhaan_sidebar_open');
      return saved !== 'false'; // default to true
    }
    return true;
  });

  useEffect(() => {
    if (typeof window !== 'undefined') {
      localStorage.setItem('vidhaan_sidebar_open', String(sidebarOpen));
    }
  }, [sidebarOpen]);
  
  // Inline Thread Editing State
  const [editingThreadId, setEditingThreadId] = useState<string>('');
  const [editingThreadTitle, setEditingThreadTitle] = useState<string>('');

  // Clipboard Copied State
  const [copiedMessageIndex, setCopiedMessageIndex] = useState<number | null>(null);
  
  // Drawer / Sources Explorer State
  const [selectedSource, setSelectedSource] = useState<Source | null>(null);
  const [sourcesPanelOpen, setSourcesPanelOpen] = useState<boolean>(false);
  


  // Clipboard Copied State
  const [copySuccess, setCopySuccess] = useState<boolean>(false);
  const [darkMode, setDarkMode] = useState<boolean>(false);

  // --- Custom Knowledge Base Vault States ---
  const [kbs, setKbs] = useState<any[]>([]);
  const [selectedKbId, setSelectedKbId] = useState<string>('none');
  const [activeKbId, setActiveKbId] = useState<string | null>(null);
  const [newKbName, setNewKbName] = useState('');
  const [newKbDesc, setNewKbDesc] = useState('');
  const [isCreatingKb, setIsCreatingKb] = useState(false);
  const [isUploadingFile, setIsUploadingFile] = useState(false);
  const [showNewVaultForm, setShowNewVaultForm] = useState(false);
  const [vaultSidebarOpen, setVaultSidebarOpen] = useState(true);
  const [pinnedCitationIds, setPinnedCitationIds] = useState<Set<string>>(new Set());

  // --- Research Canvas States ---
  const [canvases, setCanvases] = useState<ResearchCanvas[]>([]);
  const [activeCanvasId, setActiveCanvasId] = useState<string>('');
  const [canvasClips, setCanvasClips] = useState<ResearchClip[]>([]);
  const [canvasFilter, setCanvasFilter] = useState<'all' | 'response' | 'citation' | 'note'>('all');
  const [canvasSearchQuery, setCanvasSearchQuery] = useState<string>('');
  const [canvasSavingState, setCanvasSavingState] = useState<'idle' | 'saving' | 'saved'>('idle');
  const [showNewCanvasForm, setShowNewCanvasForm] = useState<boolean>(false);
  const [newCanvasTitle, setNewCanvasTitle] = useState<string>('');
  const [newCanvasTopicType, setNewCanvasTopicType] = useState<'general' | 'legal' | 'news' | 'academic'>('general');
  const [showAddClipForm, setShowAddClipForm] = useState<boolean>(false);
  const [newClipType, setNewClipType] = useState<'note' | 'link'>('note');
  const [newClipTitle, setNewClipTitle] = useState<string>('');
  const [newClipContent, setNewClipContent] = useState<string>('');
  const [newClipUrl, setNewClipUrl] = useState<string>('');
  const [newClipTags, setNewClipTags] = useState<string>('');
  const [pinnedMessageIndices, setPinnedMessageIndices] = useState<Set<number>>(new Set());
  const [pinPickerKey, setPinPickerKey] = useState<string | null>(null);
  const [quickCanvasTitle, setQuickCanvasTitle] = useState<string>('');
  const [pinToast, setPinToast] = useState<string>('');
  const canvasSaveTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [notebookDraftContent, setNotebookDraftContent] = useState<string>('');
  const [editingNotesId, setEditingNotesId] = useState<string | null>(null);
  const [editingNotesText, setEditingNotesText] = useState<string>('');
  const [notebookSidebarOpen, setNotebookSidebarOpen] = useState<boolean>(true);
  const [notebookCopySuccess, setNotebookCopySuccess] = useState<boolean>(false);
  const notebookTextareaRef = useRef<HTMLTextAreaElement>(null);


  const chatEndRef = useRef<HTMLDivElement>(null);
  const skipNextThreadFetchRef = useRef<string | null>(null);
  const scrollContainerRef = useRef<HTMLDivElement>(null);

  useLandingRevealAndCounters(!user);

  // --- Carousel Configuration ---
  const carouselSlides = [
    {
      title: "113 Acts Ingested & Streamed",
      subtitle: "High Density Vector Index",
      description: "Vidhaan AI maps 113 key statutory acts and legal archives from the Legislative Department, running with 1,133 pages and 5,233 chunks in active memory.",
      bullets: [
        "Constitution of India active indexing",
        "Indian Contract Act & statutory extensions",
        "Modernized criminal law acts and sections"
      ],
      graphic: (
        <div className="space-y-2.5 text-left w-full">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-400 pb-1.5 border-b border-slate-200">
            <span>STATUTE</span>
            <span>CHUNKS</span>
          </div>
          <div className="flex items-center justify-between text-xs font-semibold text-[#0f2942]">
            <span>Constitution of India</span>
            <span className="bg-amber-500/10 text-[#f57c00] px-2 py-0.5 rounded font-mono">1,822 Chunks</span>
          </div>
          <div className="flex items-center justify-between text-xs font-semibold text-[#0f2942]">
            <span>Indian Contract Act, 1872</span>
            <span className="bg-amber-500/10 text-[#f57c00] px-2 py-0.5 rounded font-mono font-semibold">912 Chunks</span>
          </div>
          <div className="flex items-center justify-between text-xs font-semibold text-[#0f2942]">
            <span>Bharatiya Nyaya Sanhita, 2023</span>
            <span className="bg-amber-500/10 text-[#f57c00] px-2 py-0.5 rounded font-mono font-semibold">832 Chunks</span>
          </div>
        </div>
      )
    },
    {
      title: "Authoritative RAG Grounding",
      subtitle: "Verifiable Legal Citations",
      description: "Our proprietary Reciprocal Rank Fusion combines sparse keyword scanning and semantic dense embeddings to retrieve sections with laser accuracy.",
      bullets: [
        "No conversational preamble pre-processing",
        "Displays primary PDF source hypertexts in bubbles",
        "Links section detail drawer dynamically"
      ],
      graphic: (
        <div className="space-y-2.5 w-full">
          <div className="p-3 bg-white dark:bg-[#1a1a1a] rounded-lg border border-slate-200 dark:border-[#2c2c2c] shadow-xs text-left">
            <span className="text-[9px] font-bold text-[#f57c00] dark:text-[#dfc380] font-mono tracking-widest block uppercase">Retrieved Parent Context</span>
            <span className="text-xs font-bold text-[#0f2942] dark:text-slate-100 block mt-0.5">Section 124, Indian Contract Act</span>
            <p className="text-[10px] text-slate-500 dark:text-slate-400 mt-1 line-clamp-2">&quot;A contract by which one party promises to save the other from loss caused to him...&quot;</p>
          </div>
          <div className="flex justify-between items-center text-[10px] text-slate-400 font-mono">
            <span className="inline-flex items-center gap-1.5">
              <span className="typing-dot w-1.5 h-1.5 rounded-full bg-[#f57c00] dark:bg-[#dfc380]" />
              <span className="typing-dot w-1.5 h-1.5 rounded-full bg-[#f57c00] dark:bg-[#dfc380]" />
              <span className="typing-dot w-1.5 h-1.5 rounded-full bg-[#f57c00] dark:bg-[#dfc380]" />
              <span className="ml-0.5">Verified Stream</span>
            </span>
            <span>RRF Rank #1</span>
          </div>
        </div>
      )
    },
    {
      title: "Sovereign Digital Standards",
      subtitle: "Official Indian Government Style Guide Alignment",
      description: "Designed using premium saffron and Navy Blue tricolor styling, reminiscent of official digital platform guidelines of India.",
      bullets: [
        "Light-mode high contrast reading canvas",
        "Elegant Scales emblem layout",
        "Fully compliant MVP architecture"
      ],
      graphic: (
        <div className="flex flex-col items-center justify-center py-4 w-full">
          <div className="w-16 h-16 bg-[#0f2942] rounded-full flex items-center justify-center text-amber-500 shadow-md">
            <Scale size={32} />
          </div>
          <span className="text-[10px] text-slate-500 uppercase tracking-widest font-mono mt-3 font-semibold">Scales of Justice</span>
          <span className="text-[11px] text-[#f57c00] font-semibold mt-0.5">National Legal Workbench</span>
        </div>
      )
    },
    {
      title: "Containerized Knowledge Vaults",
      subtitle: "pgvector Isolated Retrieval",
      description: "Vidhaan AI supports isolated vector vaults with pgvector cosine similarity matching, combined with mediator RAG to match private cases with public acts.",
      bullets: [
        "Up to 5 files in parallel ingestion (.pdf, .docx, .txt)",
        "Secure tokenized ticket-based file streaming",
        "Mediator LLM matches vault facts to public indices"
      ],
      graphic: (
        <div className="space-y-2.5 text-left w-full">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-400 pb-1.5 border-b border-slate-200">
            <span>VAULT ACTIONS</span>
            <span>STATUS</span>
          </div>
          <div className="flex items-center justify-between text-xs font-semibold text-[#0f2942] dark:text-slate-200">
            <span>Cosine Similarity Ingest</span>
            <span className="bg-green-500/10 text-green-600 px-2 py-0.5 rounded font-mono">pgvector</span>
          </div>
          <div className="flex items-center justify-between text-xs font-semibold text-[#0f2942] dark:text-slate-200">
            <span>Secure Ticket preview</span>
            <span className="bg-green-500/10 text-green-600 px-2 py-0.5 rounded font-mono">15s Ticket</span>
          </div>
          <div className="flex items-center justify-between text-xs font-semibold text-[#0f2942] dark:text-slate-200">
            <span>Multi-hop Mediator RAG</span>
            <span className="bg-green-500/10 text-green-600 px-2 py-0.5 rounded font-mono">Mediator</span>
          </div>
        </div>
      )
    }
  ];


  const checkBackendHealth = async () => {
    try {
      const res = await fetch(`${API_BASE_URL}/api/health`);
      if (res.ok) {
        console.log("Database connectivity verified.");
      }
    } catch {
      console.warn("Database nodes offline.");
    }
  };

  const fetchThreads = async (userId: string) => {
    if (!user?.access_token) return;
    try {
      const res = await fetch(`${API_BASE_URL}/api/threads?user_id=${userId}`, {
        headers: {
          'Authorization': `Bearer ${user.access_token}`
        }
      });
      if (res.ok) {
        const data = await res.json();
        setThreads(data);
        const isFreshLogin = sessionStorage.getItem('vidhaan_fresh_login') === 'true';
        if (isFreshLogin) {
          sessionStorage.removeItem('vidhaan_fresh_login');
          setWorkspaceView('dashboard');
          return;
        }
        // Keep activeThreadId cleared on Home so refreshes always land on Home
        if (workspaceView === 'dashboard') {
          setActiveThreadId('');
        }
      }
    } catch (err) {
      console.error("Error loading threads:", err);
    }
  };

  const fetchThreadMessages = async (threadId: string) => {
    if (!user?.access_token) return;
    try {
      const res = await fetch(`${API_BASE_URL}/api/threads/${threadId}/messages`, {
        headers: {
          'Authorization': `Bearer ${user.access_token}`
        }
      });
      if (res.ok) {
        const data = await res.json();
        const cleanedMessages: Message[] = (data || []).map((m: any) => {
          const content = stripKbMetadata(m?.content ?? '');
          let kbUtilization = m?.kbUtilization;
          const raw = m?.content ?? '';
          const metaIdx = raw.indexOf(KB_METADATA_PREFIX);
          if (metaIdx !== -1 && !kbUtilization) {
            const rawJson = raw.substring(metaIdx + KB_METADATA_PREFIX.length).trim();
            try {
              kbUtilization = JSON.parse(rawJson);
            } catch {
              const match = rawJson.match(/\{\s*"utilized"\s*:\s*(true|false)\s*,\s*"explanation"\s*:\s*"([\s\S]*?)"\s*\}/);
              if (match) {
                kbUtilization = { utilized: match[1] === 'true', explanation: match[2] };
              } else {
                kbUtilization = { utilized: rawJson.includes('true'), explanation: 'Analyzing custom document relevance...' };
              }
            }
          }
          return { ...m, content, kbUtilization };
        });
        setMessages(cleanedMessages);
      }
    } catch (err) {
      console.error("Error fetching message history:", err);
    }
  };

  const createThread = async (userId: string, title: string) => {
    if (!user?.access_token) return;
    try {
      const res = await fetch(`${API_BASE_URL}/api/threads`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${user.access_token}`
        },
        body: JSON.stringify({ user_id: userId, title: title })
      });
      if (res.ok) {
        const data = await res.json();
        setThreads((prev) => [data, ...prev]);
        setActiveThreadId(data.id);
        setMessages([]);
        setWorkspaceView('chat');
      }
    } catch (err) {
      console.error("Error creating new thread:", err);
    }
  };

  const togglePinThread = async (threadId: string, e: React.MouseEvent) => {
    e.stopPropagation();
    if (!user?.access_token) return;
    try {
      const res = await fetch(`${API_BASE_URL}/api/threads/${threadId}/pin`, {
        method: 'PUT',
        headers: {
          'Authorization': `Bearer ${user.access_token}`
        }
      });
      if (res.ok) {
        setThreads((prev) =>
          prev.map((t) => (t.id === threadId ? { ...t, is_pinned: !t.is_pinned } : t))
        );
      }
    } catch (err) {
      console.error("Failed to pin/unpin thread:", err);
    }
  };

  const fetchPinnedCitations = async (token: string) => {
    try {
      const res = await fetch(`${API_BASE_URL}/api/notebook`, {
        headers: {
          'Authorization': `Bearer ${token}`
        }
      });
      if (res.ok) {
        interface NotebookItem {
          act_title: string;
          section_title: string | null;
          snippet: string;
          id: string;
        }
        const data = await res.json();
        const keys = data.map((c: NotebookItem) => `${c.act_title}-${c.section_title}-${c.snippet}`);
        setPinnedCitationIds(new Set(keys));
      }
    } catch (err) {
      console.error("Failed to fetch pinned citations:", err);
    }
  };

  const handlePinCitation = async (src: Source) => {
    if (!user?.access_token) return;
    
    const snippet = src.snippets && src.snippets.length > 0 ? src.snippets[0] : "";
    const payload = {
      act_title: src.act_title,
      section_title: src.section_title || null,
      pdf_name: src.pdf_name || null,
      snippet: snippet,
      custom_notes: ""
    };
    
    const citationKey = `${src.act_title}-${src.section_title}-${snippet}`;
    const isAlreadyPinned = pinnedCitationIds.has(citationKey);
    
    if (isAlreadyPinned) {
      try {
        const getRes = await fetch(`${API_BASE_URL}/api/notebook`, {
          headers: { 'Authorization': `Bearer ${user.access_token}` }
        });
        if (getRes.ok) {
          interface NotebookItem {
            act_title: string;
            section_title: string | null;
            snippet: string;
            id: string;
          }
          const list = await getRes.json();
          const match = list.find((c: NotebookItem) => c.act_title === src.act_title && c.section_title === src.section_title && c.snippet === snippet);
          if (match) {
            const delRes = await fetch(`${API_BASE_URL}/api/notebook/pin/${match.id}`, {
              method: 'DELETE',
              headers: { 'Authorization': `Bearer ${user.access_token}` }
            });
            if (delRes.ok) {
              setPinnedCitationIds((prev) => {
                const next = new Set(prev);
                next.delete(citationKey);
                return next;
              });
              return;
            }
          }
        }
      } catch (err) {
        console.error("Failed to unpin citation:", err);
      }
      return;
    }
    
    try {
      const res = await fetch(`${API_BASE_URL}/api/notebook/pin`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${user.access_token}`
        },
        body: JSON.stringify(payload)
      });
      if (res.ok) {
        setPinnedCitationIds((prev) => {
          const next = new Set(prev);
          next.add(citationKey);
          return next;
        });
        // Also pin into the active Research Canvas if available
        if (activeCanvasId) {
          await fetch(`${API_BASE_URL}/api/canvases/${activeCanvasId}/clips`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'Authorization': `Bearer ${user.access_token}`
            },
            body: JSON.stringify({
              clip_type: 'citation',
              title: `${src.act_title}${src.section_title ? ` — ${src.section_title}` : ''}`,
              content: snippet || src.section_title || src.act_title,
              source_meta: {
                act_title: src.act_title,
                section_title: src.section_title,
                pdf_name: src.pdf_name || null,
                thread_id: activeThreadId || null,
              },
              tags: ['citation'],
            })
          });
          if (workspaceView === 'notebook') {
            fetchCanvasClips(activeCanvasId);
          }
        }
      }
    } catch (err) {
      console.error("Failed to pin citation:", err);
    }
  };

  const deleteThread = async (threadId: string, e: React.MouseEvent) => {
    e.stopPropagation();
    if (!user?.access_token) return;
    try {
      const res = await fetch(`${API_BASE_URL}/api/threads/${threadId}`, {
        method: 'DELETE',
        headers: {
          'Authorization': `Bearer ${user.access_token}`
        }
      });
      if (res.ok) {
        const filtered = threads.filter((t) => t.id !== threadId);
        setThreads(filtered);
        
        if (filtered.length > 0) {
          if (activeThreadId === threadId) {
            setActiveThreadId(filtered[0].id);
          }
        } else {
          setActiveThreadId('');
          setMessages([]);
        }
      }
    } catch (err) {
      console.error("Error deleting thread:", err);
    }
  };

  // --- Auth Handlers ---
  const handleAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!authEmail.trim() || !authPassword.trim()) return;
    
    setAuthLoading(true);
    setAuthError('');
    const endpoint = authMode === 'signup' 
      ? `${API_BASE_URL}/api/auth/signup` 
      : `${API_BASE_URL}/api/auth/signin`;
      
    try {
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ 
          email: authEmail.trim(), 
          password: authPassword.trim() 
        })
      });
      
      if (res.ok) {
        const data = await res.json();
        setUser(data);
        localStorage.setItem('vidhaan_user', JSON.stringify(data));
        sessionStorage.setItem('vidhaan_fresh_login', 'true');
        setShowAuthModal(false);
        setAuthPassword('');
        setAuthError('');
      } else {
        const errData = await res.json();
        setAuthError(errData.detail || 'Authentication server rejected details. Check credentials.');
      }
    } catch {
      setAuthError(`Cannot reach backend server. Make sure the API is active at ${API_BASE_URL}.`);
    } finally {
      setAuthLoading(false);
    }
  };

  const handleSignOut = () => {
    setUser(null);
    localStorage.removeItem('vidhaan_user');
    setThreads([]);
    setActiveThreadId('');
    setMessages([]);
    setWorkspaceView('dashboard');
    setCanvasPanelOpen(false);
    setAuthEmail('');
    setAuthPassword('');
  };

  const handleClearHistory = async () => {
    if (!user?.access_token) return;
    if (!confirm("Are you sure you want to clear your entire chat history? This will delete all threads and messages permanently.")) return;

    setProfileActionLoading(true);
    setProfileError('');
    try {
      const res = await fetch(`${API_BASE_URL}/api/threads`, {
        method: 'DELETE',
        headers: {
          'Authorization': `Bearer ${user.access_token}`
        }
      });
      if (res.ok) {
        setThreads([]);
        setActiveThreadId('');
        setMessages([]);
        setWorkspaceView('chat');
        alert("Chat history cleared successfully.");
      } else {
        const data = await res.json();
        setProfileError(data.detail || "Failed to clear chat history from server.");
      }
    } catch {
      setProfileError("Cannot reach backend server. Verify connection.");
    } finally {
      setProfileActionLoading(false);
    }
  };

  const handleDeleteAccount = async () => {
    if (!user?.access_token) return;
    const confirm1 = confirm("⚠️ WARNING: This will permanently delete your account and all associated legal briefs, citations, and threads. This action is IRREVERSIBLE. Are you sure you want to proceed?");
    if (!confirm1) return;
    
    const confirm2 = confirm("Please confirm a second time: Do you want to permanently delete your account now?");
    if (!confirm2) return;

    setProfileActionLoading(true);
    setProfileError('');
    try {
      const res = await fetch(`${API_BASE_URL}/api/users/me`, {
        method: 'DELETE',
        headers: {
          'Authorization': `Bearer ${user.access_token}`
        }
      });
      if (res.ok) {
        handleSignOut();
        alert("Account and data successfully deleted.");
      } else {
        const data = await res.json();
        setProfileError(data.detail || "Failed to delete account from server.");
      }
    } catch {
      setProfileError("Cannot reach backend. Account deletion incomplete.");
    } finally {
      setProfileActionLoading(false);
    }
  };

  const handleRenameThread = async (threadId: string, newTitle: string) => {
    if (!newTitle.trim() || !user?.access_token) return;
    try {
      const res = await fetch(`${API_BASE_URL}/api/threads/${threadId}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${user.access_token}`
        },
        body: JSON.stringify({ title: newTitle.trim() })
      });
      if (res.ok) {
        const updated = await res.json();
        setThreads(threads.map((t) => t.id === threadId ? { ...t, title: updated.title } : t));
        setEditingThreadId('');
      } else {
        console.error("Failed to rename thread on server");
      }
    } catch (err) {
      console.error("Error renaming thread:", err);
    }
  };

  const handleCopyMessage = (index: number) => {
    setCopiedMessageIndex(index);
    setTimeout(() => {
      setCopiedMessageIndex(null);
    }, 2000);
  };

  // --- Initial Mount & Load user from localStorage ---
  useEffect(() => {
    const cachedUser = localStorage.getItem('vidhaan_user');
    if (cachedUser) {
      try {
        const parsed = JSON.parse(cachedUser);
        setTimeout(() => {
          setUser(parsed);
        }, 0);
      } catch (err) {
        console.error('Failed to parse cached user data', err);
      }
    }

    // Handle Google OAuth callback token (?token=...)
    const params = new URLSearchParams(window.location.search);
    const tokenFromUrl = params.get('token');
    if (tokenFromUrl) {
      (async () => {
        try {
          const res = await fetch(`${API_BASE_URL}/api/auth/me`, {
            headers: { Authorization: `Bearer ${tokenFromUrl}` }
          });
          if (res.ok) {
            const userData = await res.json();
            const userWithToken = { ...userData, access_token: tokenFromUrl, token_type: 'bearer' };
            localStorage.setItem('vidhaan_user', JSON.stringify(userWithToken));
            setUser(userWithToken);
            window.history.replaceState(null, '', window.location.pathname);
          }
        } catch (err) {
          console.error('Failed to resolve Google OAuth token', err);
        }
      })();
    }

    const cachedTheme = localStorage.getItem('vidhaan_theme');
    if (cachedTheme === 'dark') {
      setTimeout(() => {
        setDarkMode(true);
      }, 0);
    }
    
    // Automatically close sidebars on narrow mobile screens initially
    if (window.innerWidth < 768) {
      setTimeout(() => {
        setSidebarOpen(false);
        setVaultSidebarOpen(false);
        setNotebookSidebarOpen(false);
      }, 0);
    }
    
    // Check Backend Connection Health
    checkBackendHealth();
  }, []);

  // Theme LocalStorage Sync Effect
  useEffect(() => {
    if (darkMode) {
      document.documentElement.classList.add('dark');
      localStorage.setItem('vidhaan_theme', 'dark');
    } else {
      document.documentElement.classList.remove('dark');
      localStorage.setItem('vidhaan_theme', 'light');
    }
  }, [darkMode]);

  // --- Load and sync threads when user changes ---
  useEffect(() => {
    if (user) {
      // Check if user accepted welcome disclaimer
      const accepted = localStorage.getItem(`vidhaan_accepted_disclaimer_${user.id}`);
      if (accepted !== 'true') {
        setWelcomeCheckbox(false);
        setShowWelcomeModal(true);
      } else {
        setShowWelcomeModal(false);
      }

      // eslint-disable-next-line react-hooks/set-state-in-effect
      fetchThreads(user.id);
      if (user.access_token) {
        fetchPinnedCitations(user.access_token);
        fetchCanvases(user.access_token);
      }
    } else {
      setShowWelcomeModal(false);
      setWorkspaceView('dashboard');
      setSelectedKbId('none');
      setTimeout(() => {
        setThreads((prev) => prev.length > 0 ? [] : prev);
        setActiveThreadId((prev) => prev ? '' : prev);
        setMessages((prev) => prev.length > 0 ? [] : prev);
      }, 0);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user]);

  // --- Fetch Messages when activeThreadId changes ---
  useEffect(() => {
    setPinnedMessageIndices(new Set());
    setPinPickerKey(null);
    if (activeThreadId) {
      if (skipNextThreadFetchRef.current === activeThreadId) {
        skipNextThreadFetchRef.current = null;
        return;
      }
      // eslint-disable-next-line react-hooks/set-state-in-effect
      fetchThreadMessages(activeThreadId);
    } else {
      setTimeout(() => {
        setMessages((prev) => prev.length > 0 ? [] : prev);
      }, 0);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeThreadId]);

  // --- Scroll to bottom of chat log ---
  useEffect(() => {
    if (messages.length > 0) {
      const lastMessage = messages[messages.length - 1];
      const isUser = lastMessage?.role === 'user';
      const timer = setTimeout(() => {
        chatEndRef.current?.scrollIntoView({
          behavior: isUser ? 'auto' : 'smooth',
          block: 'end'
        });
      }, 50);
      return () => clearTimeout(timer);
    }
  }, [messages, isStreaming]);

  // --- Custom Knowledge Base Vault Handlers ---
  const fetchKbs = async () => {
    if (!user?.access_token) return;
    try {
      const res = await fetch(`${API_BASE_URL}/api/kb`, {
        headers: { 'Authorization': `Bearer ${user.access_token}` }
      });
      if (res.ok) {
        const data = await res.json();
        setKbs(data);
      }
    } catch (err) {
      console.error("Error fetching custom KBs:", err);
    }
  };

  useEffect(() => {
    if (user?.access_token) {
      fetchKbs();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user]);

  useEffect(() => {
    if (!user?.access_token) return;
    const hasProcessing = kbs.some(kb => kb.status === 'processing');
    if (!hasProcessing) return;

    const interval = setInterval(() => {
      fetchKbs();
    }, 4000);

    return () => clearInterval(interval);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kbs, user]);

  // Keep selectedKbId valid and auto-enable RAG whenever a Custom Vault is active
  useEffect(() => {
    if (selectedKbId !== 'none') {
      setAugmentedMode(true);
      if (kbs.length > 0 && !kbs.some((k) => k.id === selectedKbId && k.status === 'ready')) {
        setSelectedKbId('none');
      }
    }
  }, [kbs, selectedKbId]);

  // Always land logged-in users cleanly on Home on normal/hard refresh
  useEffect(() => {
    if (typeof window === 'undefined') return;
    setWorkspaceView('dashboard');
    setActiveThreadId('');
    setActiveKbId(null);
    window.history.replaceState(null, '', '/');
  }, []);

  // Synchronize URL cleanly: '/' on Home, scoped params only inside a sub-view
  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (workspaceView === 'dashboard') {
      window.history.replaceState(null, '', '/');
      return;
    }
    const params = new URLSearchParams();
    params.set('view', workspaceView);
    if (workspaceView === 'chat' && activeThreadId) {
      params.set('thread', activeThreadId);
    }
    if (workspaceView === 'vault' && activeKbId) {
      params.set('vault', activeKbId);
    }
    window.history.replaceState(null, '', `/?${params.toString()}`);
  }, [workspaceView, activeThreadId, activeKbId]);

  const fetchArchive = async () => {
    if (!user?.access_token) return;
    try {
      const res = await fetch(`${API_BASE_URL}/api/archive`, {
        headers: { 'Authorization': `Bearer ${user.access_token}` }
      });
      if (res.ok) {
        const data = await res.json();
        setArchivedData({
          threads: data.threads || [],
          vaults: data.vaults || [],
          canvases: data.canvases || [],
        });
      }
    } catch (err) {
      console.error("Failed to fetch archive:", err);
    }
  };

  useEffect(() => {
    if (user && workspaceView === 'archive') {
      fetchArchive();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user, workspaceView]);

  const handleToggleArchive = async (kind: 'thread' | 'vault' | 'canvas', id: string) => {
    if (!user?.access_token) return;
    setHomeMenuKey(null);
    const endpoint =
      kind === 'thread'
        ? `${API_BASE_URL}/api/threads/${id}/archive`
        : kind === 'vault'
          ? `${API_BASE_URL}/api/kb/${id}/archive`
          : `${API_BASE_URL}/api/canvases/${id}/archive`;
    try {
      const res = await fetch(endpoint, {
        method: 'PUT',
        headers: { 'Authorization': `Bearer ${user.access_token}` }
      });
      if (res.ok) {
        if (kind === 'thread') {
          if (activeThreadId === id) {
            setActiveThreadId('');
            setMessages([]);
          }
          fetchThreads(user.id);
        } else if (kind === 'vault') {
          if (activeKbId === id) setActiveKbId(null);
          if (selectedKbId === id) setSelectedKbId('none');
          fetchKbs();
        } else {
          if (activeCanvasId === id) {
            setActiveCanvasId('');
            setCanvasClips([]);
            setNotebookDraftContent('');
          }
          fetchCanvases(user.access_token);
        }
        if (workspaceView === 'archive') {
          fetchArchive();
        }
      }
    } catch (err) {
      console.error("Failed to toggle archive:", err);
    }
  };

  const handleRenameSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user?.access_token || !renamingItem || !renamingItem.value.trim()) return;
    const { kind, id, value } = renamingItem;
    const trimmed = value.trim();
    try {
      let res: Response;
      if (kind === 'thread') {
        res = await fetch(`${API_BASE_URL}/api/threads/${id}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${user.access_token}` },
          body: JSON.stringify({ title: trimmed })
        });
        if (res.ok) setThreads(prev => prev.map(t => (t.id === id ? { ...t, title: trimmed } : t)));
      } else if (kind === 'vault') {
        res = await fetch(`${API_BASE_URL}/api/kb/${id}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${user.access_token}` },
          body: JSON.stringify({ name: trimmed })
        });
        if (res.ok) setKbs(prev => prev.map(k => (k.id === id ? { ...k, name: trimmed } : k)));
      } else {
        res = await fetch(`${API_BASE_URL}/api/canvases/${id}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${user.access_token}` },
          body: JSON.stringify({ title: trimmed })
        });
        if (res.ok) setCanvases(prev => prev.map(c => (c.id === id ? { ...c, title: trimmed } : c)));
      }
      setRenamingItem(null);
    } catch (err) {
      console.error("Rename failed:", err);
    }
  };

  const handleDeleteHomeItem = async (kind: 'thread' | 'vault' | 'canvas', id: string) => {
    if (!user?.access_token) return;
    setHomeMenuKey(null);
    const label = kind === 'thread' ? 'chat thread' : kind === 'vault' ? 'custom vault' : 'Research Canvas';
    if (!confirm(`Permanently delete this ${label}?`)) return;
    const endpoint =
      kind === 'thread'
        ? `${API_BASE_URL}/api/threads/${id}`
        : kind === 'vault'
          ? `${API_BASE_URL}/api/kb/${id}`
          : `${API_BASE_URL}/api/canvases/${id}`;
    try {
      const res = await fetch(endpoint, {
        method: 'DELETE',
        headers: { 'Authorization': `Bearer ${user.access_token}` }
      });
      if (res.ok) {
        if (kind === 'thread') {
          setThreads(prev => prev.filter(t => t.id !== id));
          if (activeThreadId === id) {
            setActiveThreadId('');
            setMessages([]);
          }
        } else if (kind === 'vault') {
          setKbs(prev => prev.filter(k => k.id !== id));
          if (activeKbId === id) setActiveKbId(null);
          if (selectedKbId === id) setSelectedKbId('none');
        } else {
          setCanvases(prev => prev.filter(c => c.id !== id));
          if (activeCanvasId === id) {
            setActiveCanvasId('');
            setCanvasClips([]);
            setNotebookDraftContent('');
          }
          fetchCanvases(user.access_token);
        }
        if (workspaceView === 'archive') {
          fetchArchive();
        }
      }
    } catch (err) {
      console.error("Delete failed:", err);
    }
  };

  const handleCreateKb = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user?.access_token || !newKbName.trim()) return;
    setIsCreatingKb(true);
    try {
      const res = await fetch(`${API_BASE_URL}/api/kb`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${user.access_token}`
        },
        body: JSON.stringify({ name: newKbName, description: newKbDesc })
      });
      if (res.ok) {
        const data = await res.json();
        setKbs(prev => [data, ...prev]);
        setActiveKbId(data.id);
        setNewKbName('');
        setNewKbDesc('');
        setShowNewVaultForm(false);
      } else {
        const errData = await res.json();
        alert(errData.detail || "Failed to create custom vault.");
      }
    } catch (err) {
      console.error("Error creating custom KB:", err);
    } finally {
      setIsCreatingKb(false);
    }
  };

  const handleDeleteKb = async (kbId: string) => {
    if (!user?.access_token || !confirm("Are you sure you want to delete this custom vault and all its files?")) return;
    try {
      const res = await fetch(`${API_BASE_URL}/api/kb/${kbId}`, {
        method: 'DELETE',
        headers: { 'Authorization': `Bearer ${user.access_token}` }
      });
      if (res.ok) {
        setKbs(prev => prev.filter(k => k.id !== kbId));
        if (activeKbId === kbId) setActiveKbId(null);
        if (selectedKbId === kbId) setSelectedKbId('none');
      }
    } catch (err) {
      console.error("Error deleting custom KB:", err);
    }
  };

  const handleUploadFile = async (kbId: string, file: File) => {
    if (!user?.access_token || !file) return;
    if (file.size > 20 * 1024 * 1024) {
      alert("File size exceeds the maximum limit of 20MB.");
      return;
    }
    setIsUploadingFile(true);
    const formData = new FormData();
    formData.append("file", file);

    try {
      const res = await fetch(`${API_BASE_URL}/api/kb/${kbId}/upload`, {
        method: 'POST',
        headers: { 'Authorization': `Bearer ${user.access_token}` },
        body: formData
      });
      if (res.ok) {
        fetchKbs();
      } else {
        const errData = await res.json();
        alert(errData.detail || "Failed to upload file to custom vault.");
      }
    } catch (err) {
      console.error("Error uploading file:", err);
    } finally {
      setIsUploadingFile(false);
    }
  };

  const handleDeleteFile = async (kbId: string, docId: string) => {
    if (!user?.access_token || !confirm("Are you sure you want to delete this file from the custom vault?")) return;
    try {
      const res = await fetch(`${API_BASE_URL}/api/kb/${kbId}/documents/${docId}`, {
        method: 'DELETE',
        headers: { 'Authorization': `Bearer ${user.access_token}` }
      });
      if (res.ok) {
        fetchKbs();
      }
    } catch (err) {
      console.error("Error deleting custom vault file:", err);
    }
  };

  const handlePreviewFile = async (kbId: string, docId: string) => {
    if (!user?.access_token) return;
    try {
      const res = await fetch(`${API_BASE_URL}/api/kb/tickets`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${user.access_token}`
        },
        body: JSON.stringify({ kb_id: kbId, doc_id: docId })
      });
      if (res.ok) {
        const data = await res.json();
        window.open(`${API_BASE_URL}/api/kb/view-file/${data.ticket}`, '_blank');
      } else {
        alert("Failed to generate secure preview ticket.");
      }
    } catch (err) {
      console.error("Error launching preview ticket:", err);
    }
  };

  // --- Research Canvas Handlers ---
  const fetchCanvases = async (tokenOverride?: string) => {
    const token = tokenOverride || user?.access_token;
    if (!token) return;
    try {
      const res = await fetch(`${API_BASE_URL}/api/canvases`, {
        headers: { 'Authorization': `Bearer ${token}` }
      });
      if (res.ok) {
        const data: ResearchCanvas[] = await res.json();
        setCanvases(data);
        if (data.length > 0) {
          const targetId = activeCanvasId && data.some(c => c.id === activeCanvasId) ? activeCanvasId : data[0].id;
          setActiveCanvasId(targetId);
          const active = data.find(c => c.id === targetId);
          if (active) {
            setNotebookDraftContent(active.canvas_content || '');
          }
          fetchCanvasClips(targetId, token);
        } else {
          setActiveCanvasId('');
          setCanvasClips([]);
          setNotebookDraftContent('');
        }
      }
    } catch (err) {
      console.error("Error loading research canvases:", err);
    }
  };

  const fetchCanvasClips = async (canvasId: string, tokenOverride?: string) => {
    const token = tokenOverride || user?.access_token;
    if (!token || !canvasId) return;
    try {
      const res = await fetch(`${API_BASE_URL}/api/canvases/${canvasId}/clips`, {
        headers: { 'Authorization': `Bearer ${token}` }
      });
      if (res.ok) {
        const data: ResearchClip[] = await res.json();
        setCanvasClips(data);
      }
    } catch (err) {
      console.error("Error loading canvas clips:", err);
    }
  };

  const handleSelectCanvas = (canvasId: string) => {
    setActiveCanvasId(canvasId);
    const found = canvases.find(c => c.id === canvasId);
    setNotebookDraftContent(found?.canvas_content || '');
    setCanvasSavingState('idle');
    fetchCanvasClips(canvasId);
  };

  const handleCreateCanvas = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!user?.access_token || !newCanvasTitle.trim()) return;
    try {
      const res = await fetch(`${API_BASE_URL}/api/canvases`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${user.access_token}`
        },
        body: JSON.stringify({
          title: newCanvasTitle.trim(),
          topic_type: 'general',
        })
      });
      if (res.ok) {
        const created: ResearchCanvas = await res.json();
        setCanvases(prev => [created, ...prev]);
        setActiveCanvasId(created.id);
        setNotebookDraftContent(created.canvas_content || '');
        setCanvasClips([]);
        setNewCanvasTitle('');
        setShowNewCanvasForm(false);
        if (workspaceView === 'dashboard') {
          setWorkspaceView('notebook');
        }
      }
    } catch (err) {
      console.error("Failed to create research canvas:", err);
    }
  };

  const handleDeleteCanvas = async (canvasId: string) => {
    if (!user?.access_token) return;
    if (!confirm("Delete this research canvas and all its pinned clips?")) return;
    try {
      const res = await fetch(`${API_BASE_URL}/api/canvases/${canvasId}`, {
        method: 'DELETE',
        headers: { 'Authorization': `Bearer ${user.access_token}` }
      });
      if (res.ok) {
        const remaining = canvases.filter(c => c.id !== canvasId);
        setCanvases(remaining);
        if (remaining.length > 0) {
          handleSelectCanvas(remaining[0].id);
        } else {
          setActiveCanvasId('');
          setCanvasClips([]);
          setNotebookDraftContent('');
        }
      }
    } catch (err) {
      console.error("Failed to delete canvas:", err);
    }
  };

  const persistCanvasContent = async (canvasId: string, content: string) => {
    if (!user?.access_token || !canvasId) return;
    setCanvasSavingState('saving');
    try {
      const res = await fetch(`${API_BASE_URL}/api/canvases/${canvasId}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${user.access_token}`
        },
        body: JSON.stringify({ canvas_content: content })
      });
      if (res.ok) {
        const updated: ResearchCanvas = await res.json();
        setCanvases(prev => prev.map(c => (c.id === canvasId ? updated : c)));
        setCanvasSavingState('saved');
      }
    } catch (err) {
      console.error("Failed to save canvas content:", err);
      setCanvasSavingState('idle');
    }
  };

  const handleCanvasContentChange = (text: string) => {
    setNotebookDraftContent(text);
    setCanvases(prev => prev.map(c => (c.id === activeCanvasId ? { ...c, canvas_content: text } : c)));
    if (canvasSaveTimeoutRef.current) {
      clearTimeout(canvasSaveTimeoutRef.current);
    }
    if (activeCanvasId) {
      setCanvasSavingState('saving');
      canvasSaveTimeoutRef.current = setTimeout(() => {
        persistCanvasContent(activeCanvasId, text);
      }, 700);
    }
  };

  const showPinToast = (canvasTitle: string) => {
    setPinToast(`Pinned to "${canvasTitle}"`);
    setTimeout(() => setPinToast(''), 2500);
  };

  const handlePinCitationToCanvas = async (src: Source, targetCanvasId: string) => {
    if (!user?.access_token) {
      setShowAuthModal(true);
      return;
    }
    const snippet = src.snippets && src.snippets.length > 0 ? src.snippets[0] : '';
    const citationKey = `${src.act_title}-${src.section_title}-${snippet}`;

    try {
      const res = await fetch(`${API_BASE_URL}/api/canvases/${targetCanvasId}/clips`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${user.access_token}`
        },
        body: JSON.stringify({
          clip_type: 'citation',
          title: `${src.act_title}${src.section_title ? ` — ${src.section_title}` : ''}`,
          content: snippet || src.section_title || src.act_title,
          source_meta: {
            act_title: src.act_title,
            section_title: src.section_title,
            pdf_name: src.pdf_name || null,
          },
          tags: ['citation'],
        })
      });
      if (res.ok) {
        setPinnedCitationIds((prev) => new Set(prev).add(citationKey));
        setPinPickerKey(null);
        const cv = canvases.find((c) => c.id === targetCanvasId);
        if (targetCanvasId === activeCanvasId) {
          fetchCanvasClips(targetCanvasId);
        }
        fetchCanvases(user.access_token);
        showPinToast(cv?.title || 'Research Canvas');
      }
    } catch (err) {
      console.error('Failed to pin citation to canvas:', err);
    }
  };

  const handlePinMessageToCanvas = async (msgIndex: number, msg: Message, targetCanvasId?: string) => {
    if (!user?.access_token) {
      setShowAuthModal(true);
      return;
    }
    const canvasId = targetCanvasId || activeCanvasId;
    if (!canvasId) return;

    const prevUserMsg = msgIndex > 0 && messages[msgIndex - 1]?.role === 'user' ? messages[msgIndex - 1].content : '';
    const activeThread = threads.find(t => t.id === activeThreadId);
    const clipTitle = prevUserMsg
      ? (prevUserMsg.length > 75 ? prevUserMsg.slice(0, 75) + '...' : prevUserMsg)
      : (activeThread?.title || 'AI Research Finding');

    try {
      const res = await fetch(`${API_BASE_URL}/api/canvases/${canvasId}/clips`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${user.access_token}`
        },
        body: JSON.stringify({
          clip_type: 'response',
          title: clipTitle,
          content: msg.content,
          source_meta: {
            model: msg.model || null,
            grounding_mode: msg.searchMeta?.grounding_mode || null,
          },
          tags: [msg.searchMeta?.grounding_mode === 'parametric_fallback' ? 'llm-synthesis' : 'verified-rag'],
        })
      });
      if (res.ok) {
        setPinnedMessageIndices(prev => new Set(prev).add(msgIndex));
        setPinPickerKey(null);
        const cv = canvases.find((c) => c.id === canvasId);
        if (canvasId === activeCanvasId) {
          fetchCanvasClips(canvasId);
        }
        fetchCanvases(user.access_token);
        showPinToast(cv?.title || 'Research Canvas');
      }
    } catch (err) {
      console.error("Failed to pin response to canvas:", err);
    }
  };

  const handleQuickCreateAndPin = async (
    onPin: (newCanvasId: string) => Promise<void>
  ) => {
    if (!user?.access_token || !quickCanvasTitle.trim()) return;
    try {
      const res = await fetch(`${API_BASE_URL}/api/canvases`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${user.access_token}`
        },
        body: JSON.stringify({ title: quickCanvasTitle.trim(), topic_type: 'general' })
      });
      if (res.ok) {
        const created: ResearchCanvas = await res.json();
        setCanvases(prev => [created, ...prev]);
        setQuickCanvasTitle('');
        await onPin(created.id);
      }
    } catch (err) {
      console.error('Failed to create canvas and pin:', err);
    }
  };

  const handleAddCustomClip = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user?.access_token || !activeCanvasId || !newClipContent.trim()) return;
    const tags = newClipTags.split(',').map(t => t.trim()).filter(Boolean);
    try {
      const res = await fetch(`${API_BASE_URL}/api/canvases/${activeCanvasId}/clips`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${user.access_token}`
        },
        body: JSON.stringify({
          clip_type: newClipType,
          title: newClipTitle.trim() || (newClipType === 'link' ? 'External Article / Source' : 'Research Note'),
          content: newClipContent.trim(),
          source_meta: newClipUrl.trim() ? { url: newClipUrl.trim() } : {},
          tags,
        })
      });
      if (res.ok) {
        const created: ResearchClip = await res.json();
        setCanvasClips(prev => [created, ...prev]);
        setNewClipTitle('');
        setNewClipContent('');
        setNewClipUrl('');
        setNewClipTags('');
        setShowAddClipForm(false);
      }
    } catch (err) {
      console.error("Failed to add clip:", err);
    }
  };

  const handleDeleteCanvasClip = async (clipId: string) => {
    if (!user?.access_token || !activeCanvasId) return;
    if (!confirm("Remove this clip from the research canvas?")) return;
    try {
      const res = await fetch(`${API_BASE_URL}/api/canvases/${activeCanvasId}/clips/${clipId}`, {
        method: 'DELETE',
        headers: { 'Authorization': `Bearer ${user.access_token}` }
      });
      if (res.ok) {
        setCanvasClips(prev => prev.filter(c => c.id !== clipId));
      }
    } catch (err) {
      console.error("Failed to delete clip:", err);
    }
  };

  const handleSaveClipNotes = async (clipId: string) => {
    if (!user?.access_token || !activeCanvasId) return;
    try {
      const res = await fetch(`${API_BASE_URL}/api/canvases/${activeCanvasId}/clips/${clipId}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${user.access_token}`
        },
        body: JSON.stringify({ notes: editingNotesText })
      });
      if (res.ok) {
        setCanvasClips(prev => prev.map(c => (c.id === clipId ? { ...c, notes: editingNotesText } : c)));
        setEditingNotesId(null);
      }
    } catch (err) {
      console.error("Failed to update clip notes:", err);
    }
  };

  const handleInsertClipToCanvas = (c: ResearchClip) => {
    const sourceInfo = c.source_meta?.act_title
      ? `${c.source_meta.act_title}${c.source_meta.section_title ? ` (${c.source_meta.section_title})` : ''}`
      : (c.source_meta?.url || c.source_meta?.thread_title || c.clip_type.toUpperCase());
    const block = `\n> **[${c.title}]** _(${sourceInfo})_\n>\n${c.content.split('\n').map(l => `> ${l}`).join('\n')}${c.notes ? `\n\n_Research Note:_ ${c.notes}` : ''}\n\n`;

    const textarea = notebookTextareaRef.current;
    if (!textarea) {
      handleCanvasContentChange(notebookDraftContent + block);
      return;
    }
    const start = textarea.selectionStart ?? notebookDraftContent.length;
    const end = textarea.selectionEnd ?? notebookDraftContent.length;
    const updated = notebookDraftContent.substring(0, start) + block + notebookDraftContent.substring(end);
    handleCanvasContentChange(updated);
    setTimeout(() => {
      if (notebookTextareaRef.current) {
        notebookTextareaRef.current.focus();
        notebookTextareaRef.current.selectionStart = notebookTextareaRef.current.selectionEnd = start + block.length;
      }
    }, 80);
  };

  const handleCopyNotebookDraft = () => {
    navigator.clipboard.writeText(notebookDraftContent);
    setNotebookCopySuccess(true);
    setTimeout(() => setNotebookCopySuccess(false), 2000);
  };

  const handleDownloadNotebookDraft = () => {
    const active = canvases.find(c => c.id === activeCanvasId);
    const safeName = (active?.title || 'Research_Canvas').replace(/[^a-zA-Z0-9_-]+/g, '_');
    const blob = new Blob([notebookDraftContent], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${safeName}.md`;
    link.click();
    URL.revokeObjectURL(url);
  };

  useEffect(() => {
    if (user && workspaceView === 'notebook') {
      if (typeof window !== 'undefined' && window.innerWidth >= 768) {
        setNotebookSidebarOpen(true);
      }
      fetchCanvases();
    }
    if (user && workspaceView === 'vault') {
      if (typeof window !== 'undefined' && window.innerWidth >= 768) {
        setVaultSidebarOpen(true);
      }
      fetchKbs();
    }
  }, [user, workspaceView]);

  // --- Suggested Questions generator ---
  const getSuggestedQuestions = (content: string): string[] => {
    const normalized = content.toLowerCase();
    if (normalized.includes("indemnity") || normalized.includes("124") || normalized.includes("contract")) {
      return [
        "What are the rights of an indemnity holder under Section 125?",
        "Explain the difference between indemnity and a contract of guarantee.",
        "Are there statutory limits to the liability under Section 124?",
        "Show Section 126 guarantee definition."
      ];
    } else if (normalized.includes("equality") || normalized.includes("article 14") || normalized.includes("constitution")) {
      return [
        "What are the landmark case laws on reasonable classification in Article 14?",
        "How does Article 14 relate to gender equality and personal laws?",
        "Explain the concept of 'Rule of Law' under the Indian Constitution.",
        "Show Article 15 prohibition of discrimination."
      ];
    } else if (normalized.includes("penalty") || normalized.includes("imprisonment") || normalized.includes("punishment")) {
      return [
        "Explain the distinction between bailable and non-bailable offenses.",
        "What is the maximum term of imprisonment under these sections?",
        "Are there fine-only alternatives available for first-time offenders?",
        "Show corresponding sections in Bharatiya Nyaya Sanhita."
      ];
    }
    
    // Default legal questions
    return [
      "What are the legislative amendments applicable to this provision?",
      "Show corresponding sections in related Indian Acts.",
      "Are there Supreme Court precedents defining the scope of this rule?",
      "Explain the regulatory penalties for violating this section."
    ];
  };

  const handleSuggestedQuestionClick = (question: string) => {
    setInput(question);
  };

  const handleSendMessage = async (e?: React.FormEvent, customInput?: string) => {
    if (e) e.preventDefault();
    const queryText = customInput || input;
    if (!queryText.trim() || isStreaming) return;

    const userQuery = queryText.trim();
    if (!customInput) {
      setInput('');
    }
    setIsStreaming(true);
    setStatusMessage('Initiating statutory RAG pipeline...');

    // 1. Append User Message
    const userMessage: Message = { role: 'user', content: userQuery };
    const currentMessages = [...messages, userMessage];
    setMessages(currentMessages);

    // Temporary optimistic title on first message until AI summary title arrives
    if (currentMessages.length === 1 && activeThreadId && user) {
      const tempTitle = userQuery.length > 32 ? userQuery.substring(0, 32) + '...' : userQuery;
      setThreads((prev) =>
        prev.map((t) => (t.id === activeThreadId && !t.title ? { ...t, title: tempTitle } : t))
      );
    }

    // 2. Add placeholder assistant response
    const assistantPlaceholder: Message = {
      role: 'assistant',
      content: '',
      sources: []
    };
    setMessages([...currentMessages, assistantPlaceholder]);

    let retrievedSources: Source[] = [];
    let activeModel = '';
    let searchMeta: Message['searchMeta'] = undefined;
    let streamedContent = '';

    try {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (user?.access_token) {
        headers['Authorization'] = `Bearer ${user.access_token}`;
      }

      const response = await fetch(`${API_BASE_URL}/api/chat`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          messages: currentMessages.map((m) => ({ role: m.role, content: m.content })),
          augmented_mode: augmentedMode,
          user_id: user?.id,
          thread_id: activeThreadId,
          selected_kb_id: selectedKbId
        })
      });

      if (!response.ok) {
        throw new Error(`HTTP Error ${response.status}`);
      }

      if (!response.body) {
        throw new Error('Response body empty.');
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      let currentEvent = '';

      while (true) {
        const { value, done } = await reader.read();
        if (done) break;

        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop() || '';

        for (const line of lines) {
          const trimmed = line.trim();
          if (!trimmed) continue;

          if (trimmed.startsWith('event: ')) {
            currentEvent = trimmed.replace('event: ', '').trim();
            continue;
          }

          if (trimmed.startsWith('data: ')) {
            const rawData = trimmed.replace('data: ', '').trim();
            try {
              const parsed = JSON.parse(rawData);

              if (currentEvent === 'thread') {
                if (parsed?.id) {
                  skipNextThreadFetchRef.current = parsed.id;
                  setActiveThreadId(parsed.id);
                  setThreads((prev) => (prev.some((t) => t.id === parsed.id) ? prev : [parsed, ...prev]));
                }
              } else if (currentEvent === 'thread_title') {
                if (parsed?.thread_id && parsed?.title) {
                  setThreads((prev) =>
                    prev.map((t) => (t.id === parsed.thread_id ? { ...t, title: parsed.title } : t))
                  );
                }
              } else if (currentEvent === 'status') {
                setStatusMessage(parsed);
              } else if (currentEvent === 'model') {
                activeModel = parsed;
                setMessages([
                  ...currentMessages,
                  {
                    role: 'assistant',
                    content: streamedContent,
                    sources: retrievedSources,
                    model: activeModel,
                    searchMeta
                  }
                ]);
              } else if (currentEvent === 'search_stats') {
                searchMeta = parsed;
                setMessages([
                  ...currentMessages,
                  {
                    role: 'assistant',
                    content: streamedContent,
                    sources: retrievedSources,
                    model: activeModel,
                    searchMeta
                  }
                ]);
              } else if (currentEvent === 'grounding') {
                searchMeta = {
                  ...(searchMeta || {}),
                  grounding_mode: parsed?.mode,
                  grounding_reason: parsed?.reason,
                  verified_citations: parsed?.verified_citations,
                  filtered_out: parsed?.filtered_out,
                };
                setMessages([
                  ...currentMessages,
                  {
                    role: 'assistant',
                    content: streamedContent,
                    sources: retrievedSources,
                    model: activeModel,
                    searchMeta
                  }
                ]);
              } else if (currentEvent === 'sources') {
                retrievedSources = parsed;
                setMessages([
                  ...currentMessages,
                  {
                    role: 'assistant',
                    content: streamedContent,
                    sources: retrievedSources,
                    model: activeModel,
                    searchMeta
                  }
                ]);
              } else if (currentEvent === 'token') {
                streamedContent += parsed;
                
                let cleanContent = stripKbMetadata(streamedContent);
                let kbUtilization = undefined;
                const metaIdx = streamedContent.indexOf("__KB_UTILIZATION_METADATA__:");
                if (metaIdx !== -1) {
                  cleanContent = streamedContent.substring(0, metaIdx).trim();
                  const rawJson = streamedContent.substring(metaIdx + "__KB_UTILIZATION_METADATA__:".length).trim();
                  try {
                    kbUtilization = JSON.parse(rawJson);
                  } catch (e) {
                    const match = rawJson.match(/\{\s*"utilized"\s*:\s*(true|false)\s*,\s*"explanation"\s*:\s*"([\s\S]*?)"\s*\}/);
                    if (match) {
                      kbUtilization = {
                        utilized: match[1] === 'true',
                        explanation: match[2]
                      };
                    } else {
                      kbUtilization = {
                        utilized: rawJson.includes("true"),
                        explanation: "Analyzing custom document relevance..."
                      };
                    }
                  }
                }

                setMessages([
                  ...currentMessages,
                  {
                    role: 'assistant',
                    content: cleanContent,
                    sources: retrievedSources,
                    model: activeModel,
                    searchMeta,
                    kbUtilization
                  }
                ]);
              } else if (currentEvent === 'error') {
                throw new Error(parsed);
              }
            } catch (err) {
              console.error('Failed to parse SSE data block:', err);
            }
          }
        }
      }

      // Final synchronization reload of thread entries to show updated titles if any
      if (user?.access_token) {
        const threadListRes = await fetch(`${API_BASE_URL}/api/threads?user_id=${user.id}`, {
          headers: {
            'Authorization': `Bearer ${user.access_token}`
          }
        });
        if (threadListRes.ok) {
          const updatedThreads = await threadListRes.json();
          setThreads(updatedThreads);
        }
      }

    } catch (err) {
      console.error('API complete crash:', err);
      const errorObject = err as Error;
      const errMsg = errorObject.message || 'Verification of statutory DB failed.';
      setMessages([
        ...currentMessages,
        {
          role: 'assistant',
          content: `⚠️ **Connection Error**\n\n${errMsg}\n\n*Ensure \\\`/backend\\\` is active and Postgres has been setup using instructions.*`
        }
      ]);
    } finally {
      setIsStreaming(false);
      setStatusMessage('');
    }
  };

  const handleSourceClick = (src: Source) => {
    setSelectedSource(src);
    setSourcesPanelOpen(true);
  };

  const htmlEscape = (text: string): string => {
    return text
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#039;');
  };

  const renderFormattedMarkdown = (text: string) => {
    const cleanText = stripKbMetadata(text);
    if (!cleanText) return '';

    const lines = cleanText.split('\n');
    const html: string[] = [];
    let i = 0;

    const lineToHtml = (line: string): string => {
      // Escape HTML FIRST to neutralize any injected markup, then apply markdown
      let clean = htmlEscape(line);
      clean = clean.replace(/\*\*([^*]+)\*\*/g, '<strong class="text-[#0f2942] dark:text-slate-100 font-bold font-sans">$1</strong>');
      clean = clean.replace(/\*([^*]+)\*/g, '<em class="text-slate-600 dark:text-slate-300 italic font-sans">$1</em>');
      if (clean.trim().startsWith('- ') || clean.trim().startsWith('* ')) {
        return `<li class="ml-6 list-disc text-slate-700 dark:text-slate-200 py-0.5 font-sans">${clean.replace(/^[-*]\s+/, '')}</li>`;
      }
      if (clean.trim().startsWith('### ')) {
        return `<h3 class="text-sm font-bold text-[#0f2942] dark:text-[#dfc380] mt-4 mb-2 font-semibold flex items-center gap-1.5 uppercase tracking-wide border-t pt-2 border-slate-100 dark:border-[#2c2c2c]">${clean.replace(/^###\s+/, '')}</h3>`;
      }
      if (clean.trim().startsWith('## ')) {
        return `<h2 class="text-base font-bold text-[#0f2942] dark:text-[#dfc380] mt-6 mb-3 border-b border-slate-200 dark:border-[#2c2c2c] pb-1 font-semibold uppercase tracking-widest">${clean.replace(/^##\s+/, '')}</h2>`;
      }
      clean = clean.replace(/`([^`]+)`/g, '<code class="bg-[#f7f5f0] dark:bg-[#121212] text-[#0f2942] dark:text-[#dfc380] px-1.5 py-0.5 rounded font-mono text-xs border border-slate-200/60 dark:border-[#2c2c2c]">$1</code>');
      return `<p class="py-1 leading-relaxed text-slate-700 dark:text-slate-200 font-sans text-[13.5px]">${clean}</p>`;
    };

    while (i < lines.length) {
      const t = lines[i].trim();
      if (t.startsWith('|') && t.endsWith('|') && t.includes('|')) {
        const tableRows: string[] = [];
        while (i < lines.length) {
          const rowT = lines[i].trim();
          if (!(rowT.startsWith('|') && rowT.endsWith('|') && rowT.includes('|'))) break;
          tableRows.push(rowT);
          i++;
        }
        const splitRow = (r: string) => r.split('|').filter((_, idx, arr) => idx > 0 && idx < arr.length - 1).map(s => s.trim());
        const header = splitRow(tableRows[0]);
        const hasSep = tableRows.length > 1 && /^\s*\|?\s*:?-{1,}\s*\|?\s*$/i.test(tableRows[1]) && tableRows[1].includes('-');
        const body = hasSep ? tableRows.slice(2) : tableRows.slice(1);
        let tableHtml = '<div class="overflow-x-auto my-2"><table class="w-full text-xs border-collapse">';
        tableHtml += '<thead><tr>';
        for (const h of header) tableHtml += `<th class="border border-slate-200 dark:border-[#2c2c2c] bg-slate-50 dark:bg-[#121212] px-2 py-1.5 text-left font-bold text-[#0f2942] dark:text-[#dfc380] whitespace-nowrap">${htmlEscape(h)}</th>`;
        tableHtml += '</tr></thead><tbody>';
        for (const row of body) {
          const cells = splitRow(row);
          tableHtml += '<tr>';
          for (const c of cells) tableHtml += `<td class="border border-slate-200 dark:border-[#2c2c2c] px-2 py-1.5 text-slate-700 dark:text-slate-200">${htmlEscape(c)}</td>`;
          tableHtml += '</tr>';
        }
        tableHtml += '</tbody></table></div>';
        html.push(tableHtml);
        continue;
      }
      html.push(lineToHtml(lines[i]));
      i++;
    }
    return html.join('');
  };

  const renderThreadItem = (t: Thread) => {
    const isActive = t.id === activeThreadId;
    const isEditing = t.id === editingThreadId;
    return (
      <div
        key={t.id}
        onClick={() => {
          if (!isEditing) {
            setActiveThreadId(t.id);
            setWorkspaceView('chat');
          }
        }}
        className={`group flex items-center justify-between p-2.5 rounded-xl text-xs transition-all cursor-pointer ${
          isActive
            ? 'bg-[#0f2942]/10 dark:bg-[#dfc380]/10 border-l-[3px] border-[#f57c00] text-[#0f2942] dark:text-[#dfc380] font-bold'
            : 'hover:bg-slate-100 dark:hover:bg-[#1a1a1a] text-slate-600 dark:text-slate-400'
        }`}
      >
        {isEditing ? (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              handleRenameThread(t.id, editingThreadTitle);
            }}
            className="flex items-center gap-1.5 w-full min-w-0"
            onClick={(e) => e.stopPropagation()}
          >
            <input
              type="text"
              value={editingThreadTitle}
              onChange={(e) => setEditingThreadTitle(e.target.value)}
              className="bg-white dark:bg-[#1a1a1a] border border-slate-300 dark:border-[#2c2c2c] rounded-lg px-2 py-1 text-xs text-[#0f2942] dark:text-slate-100 font-sans font-medium focus:outline-none focus:border-[#f57c00] w-full min-w-0 shadow-inner"
              autoFocus
            />
            <button
              type="submit"
              className="text-emerald-600 hover:text-emerald-700 p-1 bg-white hover:bg-emerald-50 rounded border border-emerald-150 cursor-pointer shrink-0"
              title="Save Title"
            >
              <Check size={11} className="stroke-[2.5]" />
            </button>
            <button
              type="button"
              onClick={() => setEditingThreadId('')}
              className="text-slate-400 hover:text-slate-650 p-1 bg-white hover:bg-slate-50 rounded border border-slate-200 cursor-pointer shrink-0"
              title="Cancel"
            >
              ✕
            </button>
          </form>
        ) : (
          <>
            <div className="flex items-center gap-2.5 min-w-0 flex-1">
              <BookOpen
                size={14}
                className={isActive ? 'text-[#f57c00]' : 'text-slate-400'}
              />
              <span className="truncate pr-2 font-sans font-medium">{t.title || 'New chat'}</span>
            </div>
            
            <div className="flex items-center gap-2 md:gap-1 shrink-0 opacity-100 md:opacity-0 md:group-hover:opacity-100 transition-opacity">
              {/* Pin Icon */}
              <button
                onClick={(e) => togglePinThread(t.id, e)}
                className={`p-1 rounded hover:bg-slate-200/50 cursor-pointer transition-colors ${
                  t.is_pinned 
                    ? 'text-amber-500 hover:text-amber-600' 
                    : 'text-slate-400 hover:text-slate-650'
                }`}
                title={t.is_pinned ? "Unpin thread from top" : "Pin thread to top"}
              >
                <Pin size={12} className={t.is_pinned ? 'fill-amber-500 stroke-[2]' : 'stroke-[2]'} />
              </button>

              {/* Rename Icon */}
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  setEditingThreadId(t.id);
                  setEditingThreadTitle(t.title);
                }}
                className="text-slate-400 hover:text-[#f57c00] p-1 rounded hover:bg-slate-200/50 cursor-pointer"
                title="Rename Thread"
              >
                <FileText size={12} className="stroke-[2]" />
              </button>
              
              {/* Delete Icon */}
              <button
                onClick={(e) => deleteThread(t.id, e)}
                className="text-slate-400 hover:text-red-650 p-1 rounded hover:bg-slate-200/50 cursor-pointer"
                title="Delete chat thread"
              >
                <Trash2 size={12} className="stroke-[2]" />
              </button>
            </div>
          </>
        )}
      </div>
    );
  };

  // --- RENDER LANDING PAGE ---
  if (!user) {
    return (
      <div className={`min-h-screen bg-[#fdfbf7] dark:bg-[#121212] flex flex-col text-slate-800 dark:text-slate-200 transition-colors duration-300 ${darkMode ? 'dark' : ''}`}>
        <PWAInstallBanner />
        {/* Premium Tricolor Light Header */}
        <header className="bg-white/90 dark:bg-[#1a1a1a]/90 backdrop-blur-md text-slate-800 dark:text-slate-200 py-4 px-4 sm:px-6 border-b border-slate-200 dark:border-[#2c2c2c] shadow-xs sticky top-0 z-50 transition-colors">
          <div className="max-w-7xl mx-auto flex items-center justify-between">
            <div className="flex items-center gap-2 sm:gap-3">
              <div className="shrink-0 flex items-center justify-center">
                <img src="/icon-192.png" alt="Vidhaan AI" className="w-[36px] h-[36px] sm:w-[42px] sm:h-[42px] object-contain rounded-lg shadow-2xs border border-slate-100 dark:border-slate-800" />
              </div>
              <div className="min-w-0">
                <h1 className="brand-wordmark text-lg sm:text-2xl text-slate-900 dark:text-white flex items-center gap-1.5 sm:gap-2">
                  VIDHAAN AI
                </h1>
                <p className="text-[7.5px] sm:text-[9.5px] text-slate-500 dark:text-slate-400 font-sans font-bold tracking-widest -mt-0.5 uppercase truncate">
                  <span className="hidden sm:inline">Sovereign Legal Intelligence Platform of India</span>
                  <span className="inline sm:hidden">Legal AI Platform</span>
                </p>
              </div>
            </div>
            <div className="flex items-center gap-3">
              {/* Theme Toggle Button */}
              <button
                onClick={() => setDarkMode(!darkMode)}
                className="flex items-center justify-center p-2 rounded-lg border border-slate-350 dark:border-slate-700 hover:border-slate-800 dark:hover:border-slate-400 hover:bg-slate-50 dark:hover:bg-[#252525] text-slate-700 dark:text-slate-350 hover:text-slate-900 dark:hover:text-white transition-all cursor-pointer shrink-0"
                title={darkMode ? "Switch to Light Mode" : "Switch to Dark Mode"}
              >
                {darkMode ? <Sun size={15} className="text-amber-400" /> : <Moon size={15} className="text-slate-500" />}
              </button>

              {/* Install PWA Trigger Button */}
              <button
                onClick={() => (window as any).triggerPWAInstall?.()}
                className="flex items-center gap-1.5 px-3.5 py-2 border border-slate-350 dark:border-slate-700 hover:border-slate-800 dark:hover:border-slate-450 hover:bg-slate-50 dark:hover:bg-[#252525] text-slate-700 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white rounded-lg font-bold transition-all text-xs sm:text-sm cursor-pointer shrink-0"
                title="Install PWA application"
              >
                <Download size={14} />
                <span className="hidden sm:inline">Install App</span>
                <span className="inline sm:hidden">Install</span>
              </button>

              <button
                onClick={() => setShowAuthModal(true)}
                className="flex items-center gap-1.5 sm:gap-2 px-3 sm:px-5 py-2 sm:py-2.5 bg-[#0f2942] dark:bg-slate-100 hover:bg-[#1a365d] dark:hover:bg-slate-200 text-white dark:text-slate-900 rounded-lg font-semibold shadow-sm hover:shadow transition-all text-xs sm:text-sm cursor-pointer shrink-0"
              >
                <User size={14} />
                <span className="hidden sm:inline">Sign In to Workbench</span>
                <span className="inline sm:hidden">Sign In</span>
              </button>
            </div>
          </div>
        </header>

        {/* Hero Section */}
        <main className="flex-1 animate-slide-in">
          <div className="relative overflow-hidden">
            <div aria-hidden="true" className="bg-blueprint pointer-events-none absolute inset-0" />
            <div className="relative max-w-7xl mx-auto px-6 py-12 md:py-16 grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-center">
            <div className="lg:col-span-7 space-y-6">
              <div className="inline-flex items-center gap-2 px-3 py-1.5 bg-amber-500/10 border border-[#f57c00]/30 dark:border-[#dfc380]/40 rounded-full text-xs font-semibold text-[#f57c00] dark:text-[#dfc380]">
                <Sparkles size={12} />
                <span>Advanced Hybrid RAG Pipeline</span>
              </div>
              <h2 className="text-4xl md:text-5xl font-semibold font-extrabold text-[#0f2942] dark:text-white leading-tight">
                Empowering Indian Statutory & Constitutional Research
              </h2>
              <p className="text-base md:text-lg text-slate-600 dark:text-slate-350 leading-relaxed font-sans font-normal">
                An institutional-grade legal and policy research workbench mapping Indian statutory law and private document vaults, powered by Pydantic retrieval guardrails and transparent source citations.
              </p>
              <div className="flex flex-wrap gap-4 pt-2">
                <button
                  onClick={() => setShowAuthModal(true)}
                  className="pressable flex items-center gap-2 px-6 py-3 bg-[#0f2942] hover:bg-[#1a365d] dark:bg-slate-100 dark:hover:bg-slate-200 text-white dark:text-slate-900 rounded-xl font-bold transition-all text-sm shadow-md hover:shadow-lg cursor-pointer"
                >
                  <span>Access Legal Workbench</span>
                  <ArrowRight size={16} />
                </button>
                
                {/* Hero Install trigger button */}
                <button
                  onClick={() => (window as any).triggerPWAInstall?.()}
                  className="pressable flex items-center justify-center gap-2 px-6 py-3 border border-slate-350 hover:border-slate-800 hover:bg-slate-50 dark:border-slate-700 dark:hover:border-slate-400 dark:hover:bg-[#252525] text-slate-700 hover:text-slate-900 dark:text-slate-350 dark:hover:text-white font-bold rounded-xl transition-all text-sm cursor-pointer"
                >
                  <Download size={15} />
                  <span>Install App</span>
                </button>

                <a
                  href="#scope"
                  className="pressable flex items-center justify-center px-6 py-3 border border-slate-300 hover:border-slate-800 text-slate-700 dark:border-slate-700 dark:hover:border-slate-450 dark:text-slate-350 dark:hover:text-white font-bold rounded-xl transition-all text-sm cursor-pointer"
                >
                  View Database Ingestion Scope
                </a>
              </div>

              <StatuteMagnifierCard />
            </div>

            {/* Ingestion Metric Display */}
            <div className="lg:col-span-5 bg-white dark:bg-[#1a1a1a] p-8 rounded-2xl border border-slate-200 dark:border-[#2c2c2c] shadow-sm relative overflow-hidden transition-colors">
              <div className="absolute top-0 right-0 w-32 h-32 bg-amber-500/5 rounded-full blur-2xl" />
              <h3 className="text-lg font-bold text-[#0f2942] dark:text-white mb-6 flex items-center gap-2 border-b pb-3 border-slate-100 dark:border-[#2c2c2c]">
                <Database className="text-[#f57c00] dark:text-[#dfc380]" size={20} />
                <span>Real-Time Index Status</span>
              </h3>
              
              <div className="grid grid-cols-2 gap-4">
                <div className="card-lift p-4 bg-[#fdfbf7] dark:bg-[#121212] border border-slate-100 dark:border-[#2c2c2c] rounded-xl hover:shadow-md transition-all">
                  <span data-count="113" className="text-3xl font-extrabold text-[#0f2942] dark:text-white tabular-nums block">113</span>
                  <span className="text-xs font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider block mt-1">Acts Fully Ingested</span>
                </div>
                <div className="card-lift p-4 bg-[#fdfbf7] dark:bg-[#121212] border border-slate-100 dark:border-[#2c2c2c] rounded-xl hover:shadow-md transition-all">
                  <span data-count="1133" className="text-3xl font-extrabold text-[#0f2942] dark:text-white tabular-nums block">1,133</span>
                  <span className="text-xs font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider block mt-1">Legal Sections</span>
                </div>
                <div className="card-lift p-4 bg-[#fdfbf7] dark:bg-[#121212] border border-slate-100 dark:border-[#2c2c2c] rounded-xl hover:shadow-md transition-all">
                  <span data-count="5233" className="text-3xl font-extrabold text-[#0f2942] dark:text-white tabular-nums block">5,233</span>
                  <span className="text-xs font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider block mt-1">Vector Chunks</span>
                </div>
                <div className="card-lift p-4 bg-[#fdfbf7] dark:bg-[#121212] border border-slate-100 dark:border-[#2c2c2c] rounded-xl hover:shadow-md transition-all">
                  <span data-count="4" className="text-3xl font-extrabold text-[#f57c00] dark:text-[#dfc380] tabular-nums block">4</span>
                  <span className="text-xs font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider block mt-1">Key Departments</span>
                </div>
              </div>
              
              {/* Technical Specifications Sub-Panel */}
              <div className="mt-6 pt-5 border-t border-slate-100 dark:border-[#2c2c2c]">
                <span className="text-[10px] font-bold text-[#f57c00] dark:text-[#dfc380] uppercase tracking-wider font-mono block mb-3">
                  Core AI Model & Engine Architecture
                </span>
                <div className="space-y-2 text-xs text-slate-600 dark:text-slate-400 font-medium font-sans">
                  <div className="flex items-center justify-between py-1 border-b border-slate-50 dark:border-[#2c2c2c]">
                    <span className="text-slate-400">Primary Inference Model</span>
                    <span className="text-[#0f2942] dark:text-slate-200 font-semibold text-right">gemini-2.5-flash</span>
                  </div>
                  <div className="flex items-center justify-between py-1 border-b border-slate-50 dark:border-[#2c2c2c]">
                    <span className="text-slate-400">Dense Embedding Model</span>
                    <span className="text-[#0f2942] dark:text-slate-200 font-semibold text-right">gemini-embedding-2 (768-dim)</span>
                  </div>
                  <div className="flex items-center justify-between py-1">
                    <span className="text-slate-400">Retrieval &amp; Guardrails</span>
                    <span className="text-[#0f2942] dark:text-slate-200 font-semibold text-right">Hybrid RRF + Pydantic Grader</span>
                  </div>
                </div>
              </div>

              <div className="mt-6 pt-4 border-t border-slate-100 dark:border-[#2c2c2c] flex items-center justify-between text-xs text-slate-500">
                <span>Database Sync: <strong className="dark:text-slate-350">100% Complete</strong></span>
                <span className="flex items-center gap-1"><Check size={12} className="text-emerald-600 animate-pulse" /> Local Latency: &lt; 85ms</span>
              </div>
            </div>
            </div>
          </div>

          <StatutesMarquee />

          {/* Features Grid Section */}
          <section className="bg-slate-100/50 dark:bg-[#0a0a0a] border-b border-slate-200/60 dark:border-[#2c2c2c] py-16 px-6 transition-colors">
            <div className="max-w-7xl mx-auto">
              <div data-reveal="true" className="text-center max-w-2xl mx-auto mb-12">
                <h3 className="text-3xl font-semibold font-extrabold text-[#0f2942] dark:text-white mb-3">
                  Architected for Legal Professional Precision
                </h3>
                <p className="text-slate-500 dark:text-slate-400 text-sm">
                  Explore key systems driving {"Vidhaan AI's"} search speed, grounded citations, and sovereign statutory safety.
                </p>
              </div>

              {/* Static 4-Column Features Grid */}
              <div data-reveal-grid="true" className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6 max-w-7xl mx-auto">
                {carouselSlides.map((slide, idx) => (
                  <div
                    key={idx}
                    data-reveal="true"
                    onMouseMove={handleSpotlightMove}
                    className="spotlight-card card-lift bg-white dark:bg-[#1a1a1a] border border-slate-200 dark:border-[#2c2c2c] rounded-2xl shadow-sm overflow-hidden p-6 flex flex-col justify-between min-h-[380px] transition-colors"
                  >
                    <div className="space-y-4">
                      <span className="text-[10px] font-bold font-mono px-2.5 py-1 bg-[#0f2942]/10 dark:bg-slate-100/10 text-[#0f2942] dark:text-slate-300 rounded-full">
                        SYSTEM FEATURE {idx + 1}
                      </span>
                      <h4 className="text-xl font-bold text-[#0f2942] dark:text-white">
                        {slide.title}
                      </h4>
                      <p className="text-xs text-slate-600 dark:text-slate-350 leading-relaxed font-sans">
                        {slide.description}
                      </p>
                      <ul className="space-y-2 pt-2">
                        {slide.bullets.map((bullet, bulletIdx) => (
                          <li key={bulletIdx} className="text-xs text-slate-700 dark:text-slate-300 flex items-center gap-2 font-medium">
                            <Check size={14} className="text-[#f57c00] dark:text-[#dfc380] shrink-0" />
                            <span>{bullet}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                    <div className="bg-[#fdfbf7] dark:bg-[#121212] p-4 rounded-xl border border-slate-200/80 dark:border-[#2c2c2c] flex flex-col justify-center items-center mt-6 min-h-[160px] max-h-[160px] overflow-hidden transition-colors">
                      {slide.graphic}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </section>

          {/* Scope Ingestion Section */}
          <section id="scope" className="max-w-7xl mx-auto px-6 py-16">
            <div data-reveal="true" className="text-center max-w-2xl mx-auto mb-12">
              <h3 className="text-3xl font-semibold font-extrabold text-[#0f2942] dark:text-[#dfc380] mb-3 transition-colors">
                Covered Departments & Legislative Scope
              </h3>
              <p className="text-slate-500 dark:text-slate-400 text-sm">
                We actively ingest, tag, and structure statutory documents across key constitutional and judicial bodies in India.
              </p>
            </div>

            <div data-reveal-grid="true" className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
              {/* Card 1: Constitution */}
              <div data-reveal="true" className="card-lift bg-white dark:bg-[#1a1a1a] border border-slate-200 dark:border-[#2c2c2c] rounded-2xl overflow-hidden hover:border-[#f57c00]/60 dark:hover:border-[#dfc380]/60 hover:shadow-md transition-all group flex flex-col">
                <div className="h-40 overflow-hidden relative shrink-0">
                  <img src="/constitution_of_india_card.jpg" alt="Constitution of India" className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500" />
                  <div className="absolute inset-0 bg-gradient-to-t from-black/50 to-transparent pointer-events-none" />
                </div>
                <div className="p-5 flex-1 flex flex-col justify-between space-y-2.5">
                  <div>
                    <h4 className="font-bold text-base text-[#0f2942] dark:text-[#dfc380] font-semibold">
                      <a href="https://legislative.gov.in/constitution-of-india" target="_blank" rel="noopener noreferrer" className="hover:text-[#f57c00] dark:hover:text-amber-400 transition-colors flex items-center gap-1.5 cursor-pointer">
                        <span>Constitution of India</span>
                        <span className="text-[10px] text-slate-400">↗</span>
                      </a>
                    </h4>
                    <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed font-sans mt-1.5 text-left">
                      Complete articles covering parts, schedules, fundamental rights, directive principles, and critical constitutional amendments.
                    </p>
                  </div>
                </div>
              </div>

              {/* Card 2: Department of Justice */}
              <div data-reveal="true" className="card-lift bg-white dark:bg-[#1a1a1a] border border-slate-200 dark:border-[#2c2c2c] rounded-2xl overflow-hidden hover:border-[#f57c00]/60 dark:hover:border-[#dfc380]/60 hover:shadow-md transition-all group flex flex-col">
                <div className="h-40 overflow-hidden relative shrink-0">
                  <img src="/department_of_justice_card.jpg" alt="Department of Justice" className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500" />
                  <div className="absolute inset-0 bg-gradient-to-t from-black/50 to-transparent pointer-events-none" />
                </div>
                <div className="p-5 flex-1 flex flex-col justify-between space-y-2.5">
                  <div>
                    <h4 className="font-bold text-base text-[#0f2942] dark:text-[#dfc380] font-semibold">
                      <a href="https://doj.gov.in/" target="_blank" rel="noopener noreferrer" className="hover:text-[#f57c00] dark:hover:text-amber-400 transition-colors flex items-center gap-1.5 cursor-pointer">
                        <span>Department of Justice</span>
                        <span className="text-[10px] text-slate-400">↗</span>
                      </a>
                    </h4>
                    <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed font-sans mt-1.5 text-left">
                      Rules, legal directives, organizational structures, judicial appointments, and legal administration statutes of India.
                    </p>
                  </div>
                </div>
              </div>

              {/* Card 3: Department of Legal Affairs */}
              <div data-reveal="true" className="card-lift bg-white dark:bg-[#1a1a1a] border border-slate-200 dark:border-[#2c2c2c] rounded-2xl overflow-hidden hover:border-[#f57c00]/60 dark:hover:border-[#dfc380]/60 hover:shadow-md transition-all group flex flex-col">
                <div className="h-40 overflow-hidden relative shrink-0">
                  <img src="/dept_of_legal_affairs_card.jpg" alt="Department of Legal Affairs" className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500" />
                  <div className="absolute inset-0 bg-gradient-to-t from-black/50 to-transparent pointer-events-none" />
                </div>
                <div className="p-5 flex-1 flex flex-col justify-between space-y-2.5">
                  <div>
                    <h4 className="font-bold text-base text-[#0f2942] dark:text-[#dfc380] font-semibold">
                      <a href="https://legalaffairs.gov.in/" target="_blank" rel="noopener noreferrer" className="hover:text-[#f57c00] dark:hover:text-amber-400 transition-colors flex items-center gap-1.5 cursor-pointer">
                        <span>Dept of Legal Affairs</span>
                        <span className="text-[10px] text-slate-400">↗</span>
                      </a>
                    </h4>
                    <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed font-sans mt-1.5 text-left">
                      Ingested treaties, litigation reports, contracts guidance, and statutory frameworks governing international & domestic arbitration.
                    </p>
                  </div>
                </div>
              </div>

              {/* Card 4: Legislative Department */}
              <div data-reveal="true" className="card-lift bg-white dark:bg-[#1a1a1a] border border-slate-200 dark:border-[#2c2c2c] rounded-2xl overflow-hidden hover:border-[#f57c00]/60 dark:hover:border-[#dfc380]/60 hover:shadow-md transition-all group flex flex-col">
                <div className="h-40 overflow-hidden relative shrink-0">
                  <img src="/legislative_department_card.jpg" alt="Legislative Department" className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500" />
                  <div className="absolute inset-0 bg-gradient-to-t from-black/50 to-transparent pointer-events-none" />
                </div>
                <div className="p-5 flex-1 flex flex-col justify-between space-y-2.5">
                  <div>
                    <h4 className="font-bold text-base text-[#0f2942] dark:text-[#dfc380] font-semibold">
                      <a href="https://legislative.gov.in/" target="_blank" rel="noopener noreferrer" className="hover:text-[#f57c00] dark:hover:text-amber-400 transition-colors flex items-center gap-1.5 cursor-pointer">
                        <span>Legislative Department</span>
                        <span className="text-[10px] text-slate-400">↗</span>
                      </a>
                    </h4>
                    <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed font-sans mt-1.5 text-left">
                      113 active acts, statutory rules, regulations, codifications, and state-wise gazette adjustments kept up-to-date.
                    </p>
                  </div>
                </div>
              </div>
            </div>
          </section>

          {/* Architecture Pipeline Map Section */}
          <section data-reveal="true" className="bg-slate-50 dark:bg-[#0d0d0d] border-t border-slate-200/60 dark:border-[#2c2c2c] py-16 px-6 transition-colors">
            <div className="max-w-6xl mx-auto">
              {/* Header */}
              <div className="text-center max-w-2xl mx-auto mb-16">
                <span className="text-[10px] font-bold font-mono px-2.5 py-1 bg-[#0f2942]/10 dark:bg-[#dfc380]/10 text-[#0f2942] dark:text-[#dfc380] rounded-full uppercase tracking-wider">
                  Technical Architecture
                </span>
                <h3 className="text-3xl font-semibold font-extrabold text-[#0f2942] dark:text-white mt-3 mb-3">
                  Sovereign RAG Search & Notebook Pipeline
                </h3>
                <p className="text-slate-500 dark:text-slate-400 text-sm font-sans">
                  How statutory legal datasets flow from ingestion to dense-sparse retrieval, AI synthesis, and case briefing.
                </p>
              </div>

              {/* 3-Column Visual Map */}
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-8 relative max-w-5xl mx-auto">
                {/* Live Travelling Pulse Connectors between Columns (Visible on Desktop) */}
                <div aria-hidden="true" className="hidden lg:block pointer-events-none">
                  <div className="rag-flow !absolute left-[calc(33.333%-28px)] top-[32%] z-20">
                    <span className="rag-dot" />
                  </div>
                  <div className="rag-flow !absolute left-[calc(66.666%-28px)] top-[32%] z-20">
                    <span className="rag-dot" style={{ animationDelay: '1.1s' }} />
                  </div>
                  <div className="rag-flow !absolute left-[calc(33.333%-28px)] top-[68%] z-20">
                    <span className="rag-dot" style={{ animationDelay: '0.55s' }} />
                  </div>
                  <div className="rag-flow !absolute left-[calc(66.666%-28px)] top-[68%] z-20">
                    <span className="rag-dot" style={{ animationDelay: '1.65s' }} />
                  </div>
                </div>

                {/* SVG Connections (Visible on Desktop) */}
                <div className="hidden lg:block absolute inset-0 z-0 pointer-events-none">
                  {/* Connection from Col 1 to Col 2 */}
                  <svg className="absolute w-full h-full" style={{ left: 0, top: 0 }}>
                    <defs>
                      <marker id="arrow" viewBox="0 0 10 10" refX="6" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
                        <path d="M 0 1 L 10 5 L 0 9 z" fill="#cbd5e1" />
                      </marker>
                    </defs>
                    {/* Line 1 */}
                    <line x1="31%" y1="20%" x2="65%" y2="20%" stroke="#cbd5e1" strokeWidth="2" strokeDasharray="6 4" markerEnd="url(#arrow)" />
                    {/* Line 2 */}
                    <line x1="31%" y1="50%" x2="65%" y2="50%" stroke="#cbd5e1" strokeWidth="2" strokeDasharray="6 4" markerEnd="url(#arrow)" />
                    {/* Line 3 */}
                    <line x1="31%" y1="80%" x2="65%" y2="80%" stroke="#cbd5e1" strokeWidth="2" strokeDasharray="6 4" markerEnd="url(#arrow)" />
                    
                    {/* Connection from Col 2 to Col 3 */}
                    {/* Line 4 */}
                    <line x1="65%" y1="20%" x2="98%" y2="20%" stroke="#cbd5e1" strokeWidth="2" strokeDasharray="6 4" markerEnd="url(#arrow)" />
                    {/* Line 5 */}
                    <line x1="65%" y1="50%" x2="98%" y2="50%" stroke="#cbd5e1" strokeWidth="2" strokeDasharray="6 4" markerEnd="url(#arrow)" />
                    {/* Line 6 */}
                    <line x1="65%" y1="80%" x2="98%" y2="80%" stroke="#cbd5e1" strokeWidth="2" strokeDasharray="6 4" markerEnd="url(#arrow)" />
                  </svg>
                </div>

                {/* COLUMN 1: Data Ingestion & Indexing (Storage Layer) */}
                <div className="space-y-6 z-10">
                  <div className="relative bg-[#0f2942]/10 dark:bg-[#dfc380]/10 p-3 rounded-lg flex items-center justify-center gap-2 max-w-[200px] mx-auto lg:mx-0">
                    <span aria-hidden="true" className="rag-ring pointer-events-none absolute inset-0 rounded-lg border-2 border-[#f57c00] dark:border-[#dfc380]" />
                    <Database size={14} className="text-[#0f2942] dark:text-[#dfc380]" />
                    <span className="text-xs font-bold text-[#0f2942] dark:text-[#dfc380] uppercase tracking-wider">1. Ingest & Index</span>
                  </div>

                  {/* Card 1: Data Scraped & Saved */}
                  <div className="card-lift bg-white dark:bg-[#1a1a1a] border border-slate-200 dark:border-[#2c2c2c] rounded-2xl p-5 hover:shadow-md transition-all group min-h-[190px] flex flex-col justify-between">
                    <div>
                      <div className="flex items-center gap-2 text-[#0f2942] dark:text-slate-100 mb-2">
                        <Scale size={16} className="text-[#f57c00] dark:text-[#dfc380]" />
                        <h4 className="font-bold text-sm font-semibold">Statutory Scraping & Extraction</h4>
                      </div>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed font-sans">
                        Authoritative Indian legislative acts and constitution articles are parsed, cleaned of OCR noise, and indexed.
                      </p>
                    </div>
                    <span className="text-[9px] font-bold font-mono px-2 py-0.5 bg-slate-100 dark:bg-[#252525] text-slate-500 dark:text-slate-400 rounded-md self-start uppercase">
                      Raw Statutory Acts
                    </span>
                  </div>

                  {/* Card 2: Chunking & Embeddings */}
                  <div className="card-lift bg-white dark:bg-[#1a1a1a] border border-slate-200 dark:border-[#2c2c2c] rounded-2xl p-5 hover:shadow-md transition-all group min-h-[190px] flex flex-col justify-between">
                    <div>
                      <div className="flex items-center gap-2 text-[#0f2942] dark:text-slate-100 mb-2">
                        <Cpu size={16} className="text-[#f57c00] dark:text-[#dfc380]" />
                        <h4 className="font-bold text-sm font-semibold">Vector Space Embeddings</h4>
                      </div>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed font-sans">
                        Documents are split into semantic chunks and embedded into 768-dimensional space using gemini-embedding models.
                      </p>
                    </div>
                    <span className="text-[9px] font-bold font-mono px-2 py-0.5 bg-slate-100 dark:bg-[#252525] text-slate-500 dark:text-slate-400 rounded-md self-start uppercase">
                      768-Dim Dense Vectors
                    </span>
                  </div>

                  {/* Card 3: Storage Node */}
                  <div className="card-lift bg-white dark:bg-[#1a1a1a] border border-slate-200 dark:border-[#2c2c2c] rounded-2xl p-5 hover:shadow-md transition-all group min-h-[190px] flex flex-col justify-between">
                    <div>
                      <div className="flex items-center gap-2 text-[#0f2942] dark:text-slate-100 mb-2">
                        <Database size={16} className="text-[#f57c00] dark:text-[#dfc380]" />
                        <h4 className="font-bold text-sm font-semibold">Sovereign Database Storage</h4>
                      </div>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed font-sans">
                        Saves text chunks, vector values, and user session profiles securely to the primary PostgreSQL (pgvector) database node.
                      </p>
                    </div>
                    <span className="text-[9px] font-bold font-mono px-2 py-0.5 bg-slate-100 dark:bg-[#252525] text-slate-500 dark:text-slate-400 rounded-md self-start uppercase">
                      PostgreSQL DB Node
                    </span>
                  </div>
                </div>

                {/* COLUMN 2: Query Processing & Retrieval (Logic Layer) */}
                <div className="space-y-6 z-10">
                  <div className="relative bg-amber-500/10 p-3 rounded-lg flex items-center justify-center gap-2 max-w-[200px] mx-auto">
                    <span aria-hidden="true" className="rag-ring pointer-events-none absolute inset-0 rounded-lg border-2 border-[#f57c00] dark:border-[#dfc380]" style={{ animationDelay: '2s' }} />
                    <Settings size={14} className="text-[#f57c00] dark:text-[#dfc380]" />
                    <span className="text-xs font-bold text-[#f57c00] dark:text-[#dfc380] uppercase tracking-wider">2. Query & Retrieve</span>
                  </div>

                  {/* Card 4: Input Prompting & Routing */}
                  <div className="card-lift bg-white dark:bg-[#1a1a1a] border border-slate-200 dark:border-[#2c2c2c] rounded-2xl p-5 hover:shadow-md transition-all group min-h-[190px] flex flex-col justify-between">
                    <div>
                      <div className="flex items-center gap-2 text-[#0f2942] dark:text-slate-100 mb-2">
                        <Sparkles size={16} className="text-[#f57c00] dark:text-[#dfc380]" />
                        <h4 className="font-bold text-sm font-semibold">System Prompting & Routing</h4>
                      </div>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed font-sans">
                        Directs inquiries through strict legal-focused system instructions, routing to RAG lookup or Direct LLM modes.
                      </p>
                    </div>
                    <span className="text-[9px] font-bold font-mono px-2 py-0.5 bg-amber-500/10 text-[#f57c00] dark:text-[#dfc380] rounded-md self-start uppercase">
                      Strict System Prompts
                    </span>
                  </div>

                  {/* Card 5: Dense-Sparse Search */}
                  <div className="card-lift bg-white dark:bg-[#1a1a1a] border border-slate-200 dark:border-[#2c2c2c] rounded-2xl p-5 hover:shadow-md transition-all group min-h-[190px] flex flex-col justify-between">
                    <div>
                      <div className="flex items-center gap-2 text-[#0f2942] dark:text-slate-100 mb-2">
                        <Database size={16} className="text-[#f57c00] dark:text-[#dfc380]" />
                        <h4 className="font-bold text-sm font-semibold">Hybrid Dense-Sparse RAG</h4>
                      </div>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed font-sans">
                        Combines cosine vector similarity (dense) and BM25 text match (sparse) using Reciprocal Rank Fusion (RRF) algorithms.
                      </p>
                    </div>
                    <span className="text-[9px] font-bold font-mono px-2 py-0.5 bg-amber-500/10 text-[#f57c00] dark:text-[#dfc380] rounded-md self-start uppercase">
                      RRF Rank Merger
                    </span>
                  </div>

                  {/* Card 6: Validation Engine */}
                  <div className="card-lift bg-white dark:bg-[#1a1a1a] border border-slate-200 dark:border-[#2c2c2c] rounded-2xl p-5 hover:shadow-md transition-all group min-h-[190px] flex flex-col justify-between">
                    <div>
                      <div className="flex items-center gap-2 text-[#0f2942] dark:text-slate-100 mb-2">
                        <Scale size={16} className="text-[#f57c00] dark:text-[#dfc380]" />
                        <h4 className="font-bold text-sm font-semibold">Statutory Verification</h4>
                      </div>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed font-sans">
                        Extracted statutory chunks are cross-referenced to verify relevance and ground truth before sending to LLM.
                      </p>
                    </div>
                    <span className="text-[9px] font-bold font-mono px-2 py-0.5 bg-amber-500/10 text-[#f57c00] dark:text-[#dfc380] rounded-md self-start uppercase">
                      Anti-Hallucination Guard
                    </span>
                  </div>
                </div>

                {/* COLUMN 3: Response Synthesis & Workspace (UI Layer) */}
                <div className="space-y-6 z-10">
                  <div className="relative bg-green-500/10 p-3 rounded-lg flex items-center justify-center gap-2 max-w-[200px] mx-auto lg:mx-0 lg:ml-auto">
                    <span aria-hidden="true" className="rag-ring pointer-events-none absolute inset-0 rounded-lg border-2 border-emerald-500" style={{ animationDelay: '4s' }} />
                    <Notebook size={14} className="text-green-600 dark:text-green-400" />
                    <span className="text-xs font-bold text-green-600 dark:text-green-400 uppercase tracking-wider">3. Synthesize & Edit</span>
                  </div>

                  {/* Card 7: LLM Response Generation */}
                  <div className="card-lift bg-white dark:bg-[#1a1a1a] border border-slate-200 dark:border-[#2c2c2c] rounded-2xl p-5 hover:shadow-md transition-all group min-h-[190px] flex flex-col justify-between">
                    <div>
                      <div className="flex items-center gap-2 text-[#0f2942] dark:text-slate-100 mb-2">
                        <Cpu size={16} className="text-[#f57c00] dark:text-[#dfc380]" />
                        <h4 className="font-bold text-sm font-semibold">Grounded LLM Synthesis</h4>
                      </div>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed font-sans">
                        Gemini 2.5 Flash synthesizes responses strictly from verified statutory &amp; vault chunks enforced by Pydantic citation allowlists.
                      </p>
                    </div>
                    <span className="text-[9px] font-bold font-mono px-2 py-0.5 bg-green-100 dark:bg-green-950/30 text-green-600 dark:text-green-400 rounded-md self-start uppercase">
                      Gemini 2.5 Flash Engine
                    </span>
                  </div>

                  {/* Card 8: Stream Rendering */}
                  <div className="card-lift bg-white dark:bg-[#1a1a1a] border border-slate-200 dark:border-[#2c2c2c] rounded-2xl p-5 hover:shadow-md transition-all group min-h-[190px] flex flex-col justify-between">
                    <div>
                      <div className="flex items-center gap-2 text-[#0f2942] dark:text-slate-100 mb-2">
                        <Sparkles size={16} className="text-[#f57c00] dark:text-[#dfc380]" />
                        <h4 className="font-bold text-sm font-semibold">Streaming Interface Response</h4>
                      </div>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed font-sans">
                        Token streams are rendered in real-time on the Next.js frontend chat workspace with clickable citation reference drawers.
                      </p>
                    </div>
                    <span className="text-[9px] font-bold font-mono px-2 py-0.5 bg-green-100 dark:bg-green-950/30 text-green-600 dark:text-green-400 rounded-md self-start uppercase">
                      Next.js SSE Stream
                    </span>
                  </div>

                  {/* Card 9: Notebook Workspace */}
                  <div className="card-lift bg-white dark:bg-[#1a1a1a] border border-slate-200 dark:border-[#2c2c2c] rounded-2xl p-5 hover:shadow-md transition-all group min-h-[190px] flex flex-col justify-between">
                    <div>
                      <div className="flex items-center gap-2 text-[#0f2942] dark:text-slate-100 mb-2">
                        <Notebook size={16} className="text-[#f57c00] dark:text-[#dfc380]" />
                        <h4 className="font-bold text-sm font-semibold">Research Canvas</h4>
                      </div>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed font-sans">
                        Researchers pin cited statutory references and AI responses to &ldquo;Research Canvas&rdquo; to write drafts, add custom notes, and export markdown files.
                      </p>
                    </div>
                    <span className="text-[9px] font-bold font-mono px-2 py-0.5 bg-green-100 dark:bg-green-950/30 text-green-600 dark:text-green-400 rounded-md self-start uppercase">
                      Brief Compiler PAD
                    </span>
                  </div>
                </div>
              </div>
            </div>
          </section>

          {/* Custom Knowledge Base Ingestion & Vector Pipeline Section */}
          <section className="bg-slate-50 dark:bg-[#121212]/30 border-t border-slate-200/60 dark:border-[#2c2c2c] py-16 px-6 transition-colors">
            <div className="max-w-6xl mx-auto">
              <div className="text-center max-w-2xl mx-auto mb-16">
                <span className="text-[10px] font-bold font-mono px-2.5 py-1 bg-[#0f2942]/10 dark:bg-[#dfc380]/10 text-[#0f2942] dark:text-[#dfc380] rounded-full uppercase tracking-wider">
                  Knowledge Vaults
                </span>
                <h3 className="text-3xl font-semibold font-extrabold text-[#0f2942] dark:text-[#dfc380] mt-3 mb-3">
                  Sovereign Custom Knowledge Base Pipeline
                </h3>
                <p className="text-slate-500 dark:text-slate-400 text-sm font-sans">
                  Securely parse, vectorize, and retrieve information from your private notices, warnings, and court proceedings in complete isolation.
                </p>
              </div>

              {/* 3-Column Visual Custom KB Pipeline */}
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-8 relative max-w-5xl mx-auto">
                {/* COLUMN 1: Custom Ingest & Parse */}
                <div className="space-y-6">
                  <div className="bg-[#0f2942]/10 dark:bg-[#dfc380]/10 p-3 rounded-lg flex items-center justify-center gap-2 max-w-[200px] mx-auto lg:mx-0">
                    <UploadCloud size={14} className="text-[#0f2942] dark:text-[#dfc380]" />
                    <span className="text-xs font-bold text-[#0f2942] dark:text-[#dfc380] uppercase tracking-wider">1. Secure Ingest</span>
                  </div>

                  <div className="card-lift bg-white dark:bg-[#1a1a1a] border border-slate-200 dark:border-[#2c2c2c] rounded-2xl p-5 hover:shadow-md transition-all group min-h-[190px] flex flex-col justify-between">
                    <div>
                      <div className="flex items-center gap-2 text-[#0f2942] dark:text-slate-200 mb-2">
                        <Folder size={16} className="text-[#f57c00] dark:text-[#dfc380]" />
                        <h4 className="font-bold text-sm font-semibold text-left">Containerized Custom Vaults</h4>
                      </div>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed font-sans text-left">
                        Users create isolated vault containers and upload files (.pdf, .docx, .txt up to 20MB/file, 100MB/vault) with selective Gemini Vision OCR for scanned PDFs.
                      </p>
                    </div>
                    <span className="text-[9px] font-bold font-mono px-2 py-0.5 bg-amber-100 dark:bg-amber-950/20 text-[#f57c00] dark:text-[#dfc380] rounded-md self-start uppercase">
                      Isolation Layer
                    </span>
                  </div>
                </div>

                {/* COLUMN 2: Vector Search & Chunking */}
                <div className="space-y-6">
                  <div className="bg-[#0f2942]/10 dark:bg-[#dfc380]/10 p-3 rounded-lg flex items-center justify-center gap-2 max-w-[200px] mx-auto lg:mx-0">
                    <Database size={14} className="text-[#0f2942] dark:text-[#dfc380]" />
                    <span className="text-xs font-bold text-[#0f2942] dark:text-[#dfc380] uppercase tracking-wider">2. Embed & Store</span>
                  </div>

                  <div className="card-lift bg-white dark:bg-[#1a1a1a] border border-slate-200 dark:border-[#2c2c2c] rounded-2xl p-5 hover:shadow-md transition-all group min-h-[190px] flex flex-col justify-between">
                    <div>
                      <div className="flex items-center gap-2 text-[#0f2942] dark:text-slate-200 mb-2">
                        <Cpu size={16} className="text-[#f57c00] dark:text-[#dfc380]" />
                        <h4 className="font-bold text-sm font-semibold text-left">pgvector Similarity Search</h4>
                      </div>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed font-sans text-left">
                        Documents are chunked and converted into 768-dimensional embeddings using gemini-embedding-2. Stored using pgvector for cosine similarity.
                      </p>
                    </div>
                    <span className="text-[9px] font-bold font-mono px-2 py-0.5 bg-amber-100 dark:bg-amber-950/20 text-[#f57c00] dark:text-[#dfc380] rounded-md self-start uppercase">
                      pgvector DB
                    </span>
                  </div>
                </div>

                {/* COLUMN 3: Multi-hop retrieval */}
                <div className="space-y-6">
                  <div className="bg-[#0f2942]/10 dark:bg-[#dfc380]/10 p-3 rounded-lg flex items-center justify-center gap-2 max-w-[200px] mx-auto lg:mx-0">
                    <Sparkles size={14} className="text-[#0f2942] dark:text-[#dfc380]" />
                    <span className="text-xs font-bold text-[#0f2942] dark:text-[#dfc380] uppercase tracking-wider">3. Mediator RAG</span>
                  </div>

                  <div className="card-lift bg-white dark:bg-[#1a1a1a] border border-slate-200 dark:border-[#2c2c2c] rounded-2xl p-5 hover:shadow-md transition-all group min-h-[190px] flex flex-col justify-between">
                    <div>
                      <div className="flex items-center gap-2 text-[#0f2942] dark:text-slate-200 mb-2">
                        <Scale size={16} className="text-[#f57c00] dark:text-[#dfc380]" />
                        <h4 className="font-bold text-sm font-semibold text-left">Multi-Hop Synthesis</h4>
                      </div>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed font-sans text-left">
                        A mediator LLM step analyzes your private document, extracts statutory names/sections, queries public indices, and synthesizes a combined output.
                      </p>
                    </div>
                    <span className="text-[9px] font-bold font-mono px-2 py-0.5 bg-amber-100 dark:bg-amber-950/20 text-[#f57c00] dark:text-[#dfc380] rounded-md self-start uppercase">
                      Mediator LLM Pipeline
                    </span>
                  </div>
                </div>
              </div>
            </div>
          </section>

          {/* Session Memory Architecture Diagram Section */}
          <section className="bg-white dark:bg-[#121212] border-t border-slate-200/60 dark:border-[#2c2c2c] py-16 px-6 transition-colors">
            <div className="max-w-6xl mx-auto text-center">
              <div className="max-w-2xl mx-auto mb-10">
                <span className="text-[10px] font-bold font-mono px-2.5 py-1 bg-[#f57c00]/10 dark:bg-[#dfc380]/10 text-[#f57c00] dark:text-[#dfc380] rounded-full uppercase tracking-wider">
                  Sovereign Memory Architecture
                </span>
                <h3 className="text-3xl font-semibold font-extrabold text-[#0f2942] dark:text-[#dfc380] mt-3 mb-3">
                  Multi-Tiered Session Memory Engine
                </h3>
                <p className="text-slate-500 dark:text-slate-400 text-sm font-sans">
                  Trace how context tags, pinned references, and drafting whiteboards are persistent across user workbenches.
                </p>
              </div>
              
              <div className="max-w-4xl mx-auto border border-slate-200 dark:border-[#2c2c2c] rounded-2xl overflow-hidden bg-slate-50 dark:bg-[#1a1a1a]/40 p-4 sm:p-6 shadow-sm">
                <img 
                  src="/memory-architecture.png" 
                  alt="Vidhaan AI Session Memory Architecture" 
                  className="w-full h-auto object-contain rounded-xl max-h-[500px]" 
                />
              </div>
            </div>
          </section>

          {/* Release History & Version Roadmap Section */}
          <section className="bg-white border-t border-slate-200/60 py-16 px-6">
            <div className="max-w-6xl mx-auto">
              <div className="text-center max-w-2xl mx-auto mb-12">
                <span className="text-[10px] font-bold font-mono px-2.5 py-1 bg-[#f57c00]/10 text-[#f57c00] rounded-full uppercase tracking-wider">
                  Evolutionary Roadmap
                </span>
                <h3 className="text-3xl font-semibold font-extrabold text-[#0f2942] mt-3 mb-3">
                  Release Status & Journey
                </h3>
                <p className="text-slate-500 text-sm font-sans">
                  Detailing the key technical milestones driving Vidhaan AI&apos;s legal intelligence evolution.
                </p>
              </div>

              {/* Symmetrical Dual Cards */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-6 max-w-6xl mx-auto">
                {/* Version 0.1 Card */}
                <div className="bg-slate-50/50 dark:bg-[#1a1a1a]/40 border border-slate-200 dark:border-[#2c2c2c] rounded-2xl p-6 hover:shadow-xs transition-all relative overflow-hidden flex flex-col justify-between">
                  <div className="space-y-4">
                    <div className="flex items-center justify-between">
                      <span className="text-[10px] font-bold font-mono px-2.5 py-1 bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300 rounded-full uppercase">
                        v0.1 Release
                      </span>
                      <span className="text-xs text-slate-400 dark:text-slate-500 font-bold font-mono">INITIAL MVP</span>
                    </div>
                    <h4 className="text-xl font-bold text-[#0f2942] dark:text-white font-semibold text-left">Core Retrieval & Search</h4>
                    <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed font-sans text-left">
                      Established the foundational statutory RAG pipeline and vector structures.
                    </p>
                    <ul className="space-y-2 pt-2 text-left">
                      <li className="text-xs text-slate-750 dark:text-slate-300 flex items-center gap-2 font-medium">
                        <Check size={14} className="text-slate-400 dark:text-slate-500 shrink-0" />
                        <span>Indian Constitution & Acts Ingestion</span>
                      </li>
                      <li className="text-xs text-slate-750 dark:text-slate-300 flex items-center gap-2 font-medium">
                        <Check size={14} className="text-slate-400 dark:text-slate-500 shrink-0" />
                        <span>Dense-Sparse Hybrid Vector Indexing</span>
                      </li>
                      <li className="text-xs text-slate-750 dark:text-slate-300 flex items-center gap-2 font-medium">
                        <Check size={14} className="text-slate-400 dark:text-slate-500 shrink-0" />
                        <span>Dual Chat Interface (Direct LLM vs RAG)</span>
                      </li>
                      <li className="text-xs text-slate-750 dark:text-slate-300 flex items-center gap-2 font-medium">
                        <Check size={14} className="text-slate-400 dark:text-slate-500 shrink-0" />
                        <span>Interactive Dark-Mode Dashboard UI</span>
                      </li>
                    </ul>
                  </div>
                  <div className="border-t border-slate-200 dark:border-[#2c2c2c] pt-4 mt-6 text-[10px] text-slate-400 dark:text-slate-500 font-mono text-center">
                    Status: Deployed & Stable
                  </div>
                </div>

                {/* Version 0.2 Card */}
                <div className="bg-slate-50/50 dark:bg-[#1a1a1a]/40 border border-slate-200 dark:border-[#2c2c2c] rounded-2xl p-6 hover:shadow-xs transition-all relative overflow-hidden flex flex-col justify-between">
                  <div className="space-y-4">
                    <div className="flex items-center justify-between">
                      <span className="text-[10px] font-bold font-mono px-2.5 py-1 bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300 rounded-full uppercase">
                        v0.2 Release
                      </span>
                      <span className="text-xs text-slate-400 dark:text-slate-500 font-bold font-mono">STABLE UPDATE</span>
                    </div>
                    <h4 className="text-xl font-bold text-[#0f2942] dark:text-white font-semibold text-left">Mobilization & Workspace</h4>
                    <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed font-sans text-left">
                      Enhanced user collaboration, layout efficiency, and PWA packaging.
                    </p>
                    <ul className="space-y-2 pt-2 text-left">
                      <li className="text-xs text-slate-750 dark:text-slate-300 flex items-center gap-2 font-medium">
                        <Check size={14} className="text-slate-400 dark:text-slate-500 shrink-0" />
                        <span>Sovereign Fullscreen Mobile PWA</span>
                      </li>
                      <li className="text-xs text-slate-750 dark:text-slate-300 flex items-center gap-2 font-medium">
                        <Check size={14} className="text-slate-400 dark:text-slate-500 shrink-0" />
                        <span>&ldquo;Research Canvas&rdquo; Pinned Items Panel</span>
                      </li>
                      <li className="text-xs text-slate-750 dark:text-slate-300 flex items-center gap-2 font-medium">
                        <Check size={14} className="text-slate-400 dark:text-slate-500 shrink-0" />
                        <span>Widescreen Layout Expansion (max-w-5xl)</span>
                      </li>
                      <li className="text-xs text-slate-750 dark:text-slate-300 flex items-center gap-2 font-medium">
                        <Check size={14} className="text-slate-400 dark:text-slate-500 shrink-0" />
                        <span>Refined 3D App Icon & UI Layout Cleanup</span>
                      </li>
                    </ul>
                  </div>
                  <div className="border-t border-slate-200 dark:border-[#2c2c2c] pt-4 mt-6 text-[10px] text-slate-400 dark:text-slate-500 font-mono text-center">
                    Status: Deployed & Stable
                  </div>
                </div>

                {/* Version 0.3.3 Card (Active) */}
                <div className="bg-white dark:bg-[#1a1a1a] border-2 border-[#f57c00]/60 dark:border-[#dfc380]/60 rounded-2xl p-6 shadow-md relative overflow-hidden flex flex-col justify-between transition-colors">
                  <div className="absolute top-0 right-0 bg-[#f57c00] dark:bg-[#dfc380] text-white dark:text-slate-950 text-[8px] font-bold uppercase tracking-widest px-2.5 py-1 rounded-bl-lg font-mono">
                    ACTIVE RELEASE
                  </div>
                  <div className="space-y-4">
                    <div className="flex items-center justify-between">
                      <span className="text-[10px] font-bold font-mono px-2.5 py-1 bg-[#f57c00]/10 dark:bg-[#dfc380]/10 text-[#f57c00] dark:text-[#dfc380] rounded-full uppercase">
                        v0.3.3 Release
                      </span>
                      <span className="text-xs text-[#f57c00] dark:text-[#dfc380] font-bold font-mono">ACTIVE</span>
                    </div>
                    <h4 className="text-xl font-bold text-[#0f2942] dark:text-white font-semibold text-left">Tuned RAG, Vaults &amp; Research Canvas</h4>
                    <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed font-sans text-left">
                      FlashRank cross-encoded retrieval, Pydantic verification guardrails, and unified Research Canvas &amp; Vault workflows.
                    </p>
                    <ul className="space-y-2 pt-2 text-left">
                      <li className="text-xs text-slate-750 dark:text-slate-300 flex items-center gap-2 font-medium">
                        <Check size={14} className="text-[#f57c00] dark:text-[#dfc380] shrink-0" />
                        <span>pgvector Vaults (Up to 5 files in parallel)</span>
                      </li>
                      <li className="text-xs text-slate-750 dark:text-slate-300 flex items-center gap-2 font-medium">
                        <Check size={14} className="text-[#f57c00] dark:text-[#dfc380] shrink-0" />
                        <span>Multi-hop Mediator RAG Search Engine</span>
                      </li>
                      <li className="text-xs text-slate-750 dark:text-slate-300 flex items-center gap-2 font-medium">
                        <Check size={14} className="text-[#f57c00] dark:text-[#dfc380] shrink-0" />
                        <span>Secure 60-Second Ticket File Preview</span>
                      </li>
                      <li className="text-xs text-slate-750 dark:text-slate-300 flex items-center gap-2 font-medium">
                        <Check size={14} className="text-[#f57c00] dark:text-[#dfc380] shrink-0" />
                        <span>Research Canvas &amp; Selective Vision OCR</span>
                      </li>
                    </ul>
                  </div>
                  <div className="border-t border-slate-200 dark:border-[#2c2c2c] pt-4 mt-6 text-[10px] text-green-600 dark:text-green-500 font-mono text-center font-bold">
                    Status: Deployed & Active
                  </div>
                </div>
              </div>
            </div>
          </section>

          {/* Verified Multi-Framework RAG Evaluation & Engineering Story Section */}
          <section data-reveal="true" className="bg-slate-50/70 dark:bg-[#0f0f0f] border-t border-slate-200/70 dark:border-[#2c2c2c] py-16 px-6 transition-colors">
            <div className="max-w-6xl mx-auto space-y-10">
              <div className="text-center max-w-3xl mx-auto">
                <span className="text-[10px] font-bold font-mono px-2.5 py-1 bg-[#f57c00]/10 dark:bg-[#dfc380]/10 text-[#f57c00] dark:text-[#dfc380] rounded-full uppercase tracking-wider">
                  Empirical Benchmark &amp; Trust Audit
                </span>
                <h3 className="text-3xl font-extrabold text-[#0f2942] dark:text-white mt-3 mb-3">
                  Verified Across Independent RAG Evaluators
                </h3>
                <p className="text-slate-600 dark:text-slate-400 text-sm font-sans leading-relaxed">
                  Statutory answers in Vidhaan AI v0.3.3 are benchmarked across 12 canonical Indian statutory and out-of-scope adversarial queries using seven evaluation &amp; observability engines—so researchers can verify retrieval precision, groundedness, and refusal discipline before citing a source.
                </p>
              </div>

              {/* Engineering Upgrade Story Callout */}
              <div className="bg-white dark:bg-[#1a1a1a] border border-slate-200 dark:border-[#2c2c2c] rounded-2xl p-6 shadow-xs space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 border-b border-slate-200 dark:border-[#2c2c2c] pb-4">
                  <div className="flex items-center gap-2 text-[#0f2942] dark:text-white">
                    <ShieldCheck size={18} className="text-[#f57c00] dark:text-[#dfc380] shrink-0" />
                    <h4 className="font-bold text-base">How Multi-Framework Evaluation Upgraded Our RAG Engine</h4>
                  </div>
                  <span className="text-[10px] font-bold font-mono px-2.5 py-1 bg-green-500/10 text-green-600 dark:text-green-400 rounded-full uppercase self-start sm:self-auto">
                    p &lt; 0.05 Statistical Lift
                  </span>
                </div>
                <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed font-sans text-left">
                  Running isolated <code className="font-mono text-[11px] text-[#0f2942] dark:text-slate-200">ranx</code> ablations revealed that an unpinned <code className="font-mono text-[11px] text-[#0f2942] dark:text-slate-200">tokenizers</code> upgrade was silently breaking FlashRank cross-encoding (falling back to raw RRF at <strong className="text-slate-800 dark:text-slate-200">0.00 Hit@1</strong>), while sparse-dense misalignment left <strong className="text-slate-800 dark:text-slate-200">80.8%</strong> of legacy child chunks unindexed. Pinning compatible dependencies, backfilling all <strong className="text-slate-800 dark:text-slate-200">5,233</strong> vector chunks, tuning cross-encoder fusion (<code className="font-mono text-[11px] text-[#0f2942] dark:text-slate-200">0.35·CE + 1.0·Lex + 6.0·RRF</code>), and enforcing Pydantic citation verification drove retrieval precision and faithfulness up dramatically while preserving <strong className="text-slate-800 dark:text-slate-200">100% out-of-scope abstention</strong>.
                </p>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-1">
                  <div className="bg-slate-50 dark:bg-[#141414] border border-slate-200/80 dark:border-[#2c2c2c] rounded-xl p-3 text-left">
                    <div className="text-[10px] font-mono uppercase text-slate-500 dark:text-slate-400">Hit Rate@1 (ranx)</div>
                    <div className="text-lg font-extrabold text-[#0f2942] dark:text-white mt-0.5">0.00 &rarr; 0.90</div>
                  </div>
                  <div className="bg-slate-50 dark:bg-[#141414] border border-slate-200/80 dark:border-[#2c2c2c] rounded-xl p-3 text-left">
                    <div className="text-[10px] font-mono uppercase text-slate-500 dark:text-slate-400">Hit Rate@6 (ranx)</div>
                    <div className="text-lg font-extrabold text-[#0f2942] dark:text-white mt-0.5">0.20 &rarr; 1.00</div>
                  </div>
                  <div className="bg-slate-50 dark:bg-[#141414] border border-slate-200/80 dark:border-[#2c2c2c] rounded-xl p-3 text-left">
                    <div className="text-[10px] font-mono uppercase text-slate-500 dark:text-slate-400">NDCG@6 Lift</div>
                    <div className="text-lg font-extrabold text-[#0f2942] dark:text-white mt-0.5">0.126 &rarr; 0.963</div>
                  </div>
                  <div className="bg-slate-50 dark:bg-[#141414] border border-slate-200/80 dark:border-[#2c2c2c] rounded-xl p-3 text-left">
                    <div className="text-[10px] font-mono uppercase text-slate-500 dark:text-slate-400">OOS Abstention</div>
                    <div className="text-lg font-extrabold text-green-600 dark:text-green-400 mt-0.5">100% Verified</div>
                  </div>
                </div>
              </div>

              {/* Interactive Evaluation Score Comparison Visualizer */}
              <EvalBenchmarkVisualizer />

              {/* Six Active Benchmark Scorecards */}
              <div data-reveal-grid="true" className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
                <div data-reveal="true" onMouseMove={handleSpotlightMove} className="spotlight-card card-lift bg-white dark:bg-[#1a1a1a] border border-slate-200 dark:border-[#2c2c2c] rounded-2xl p-5 flex flex-col justify-between space-y-3">
                  <div>
                    <div className="flex items-center justify-between mb-2">
                      <span className="text-sm font-bold text-[#0f2942] dark:text-white">ranx v0.3.21</span>
                      <span className="text-[9px] font-mono px-2 py-0.5 bg-amber-500/10 text-[#f57c00] dark:text-[#dfc380] rounded-md uppercase font-bold">IR Ablation</span>
                    </div>
                    <p className="text-[11px] text-slate-600 dark:text-slate-400 leading-relaxed text-left">
                      Deterministic ranking evaluation across dense, sparse, RRF baseline, and FlashRank cross-encoded fusion.
                    </p>
                  </div>
                  <div className="border-t border-slate-100 dark:border-[#2c2c2c] pt-3 flex flex-wrap gap-2 text-[11px] font-mono text-slate-700 dark:text-slate-300">
                    <span>Hit@6: <strong>1.00</strong></span>
                    <span>&middot;</span>
                    <span>MRR@6: <strong>0.95</strong></span>
                    <span>&middot;</span>
                    <span>NDCG@6: <strong>0.963</strong></span>
                  </div>
                </div>

                <div data-reveal="true" onMouseMove={handleSpotlightMove} className="spotlight-card card-lift bg-white dark:bg-[#1a1a1a] border border-slate-200 dark:border-[#2c2c2c] rounded-2xl p-5 flex flex-col justify-between space-y-3">
                  <div>
                    <div className="flex items-center justify-between mb-2">
                      <span className="text-sm font-bold text-[#0f2942] dark:text-white">Promptfoo v0.128</span>
                      <span className="text-[9px] font-mono px-2 py-0.5 bg-green-500/10 text-green-600 dark:text-green-400 rounded-md uppercase font-bold">Red-Team CI</span>
                    </div>
                    <p className="text-[11px] text-slate-600 dark:text-slate-400 leading-relaxed text-left">
                      Automated statutory regex verification, out-of-scope refusal assertions, and live prompt-injection defense.
                    </p>
                  </div>
                  <div className="border-t border-slate-100 dark:border-[#2c2c2c] pt-3 flex flex-wrap gap-2 text-[11px] font-mono text-slate-700 dark:text-slate-300">
                    <span>Pass Rate: <strong>12/12 (100%)</strong></span>
                    <span>&middot;</span>
                    <span><strong>22.1s</strong> Suite</span>
                  </div>
                </div>

                <div data-reveal="true" onMouseMove={handleSpotlightMove} className="spotlight-card card-lift bg-white dark:bg-[#1a1a1a] border border-slate-200 dark:border-[#2c2c2c] rounded-2xl p-5 flex flex-col justify-between space-y-3">
                  <div>
                    <div className="flex items-center justify-between mb-2">
                      <span className="text-sm font-bold text-[#0f2942] dark:text-white">RAGAS v0.4.4</span>
                      <span className="text-[9px] font-mono px-2 py-0.5 bg-amber-500/10 text-[#f57c00] dark:text-[#dfc380] rounded-md uppercase font-bold">RAG Triad</span>
                    </div>
                    <p className="text-[11px] text-slate-600 dark:text-slate-400 leading-relaxed text-left">
                      Reference-aware context precision, recall, answer relevancy, and strict NLI claim decomposition.
                    </p>
                  </div>
                  <div className="border-t border-slate-100 dark:border-[#2c2c2c] pt-3 flex flex-wrap gap-2 text-[11px] font-mono text-slate-700 dark:text-slate-300">
                    <span>CtxPrec: <strong>0.95</strong></span>
                    <span>&middot;</span>
                    <span>CtxRec: <strong>0.85</strong></span>
                    <span>&middot;</span>
                    <span>AnsRel: <strong>0.853</strong></span>
                  </div>
                </div>

                <div data-reveal="true" onMouseMove={handleSpotlightMove} className="spotlight-card card-lift bg-white dark:bg-[#1a1a1a] border border-slate-200 dark:border-[#2c2c2c] rounded-2xl p-5 flex flex-col justify-between space-y-3">
                  <div>
                    <div className="flex items-center justify-between mb-2">
                      <span className="text-sm font-bold text-[#0f2942] dark:text-white">DeepEval v4.3.7</span>
                      <span className="text-[9px] font-mono px-2 py-0.5 bg-amber-500/10 text-[#f57c00] dark:text-[#dfc380] rounded-md uppercase font-bold">Legal GEval</span>
                    </div>
                    <p className="text-[11px] text-slate-600 dark:text-slate-400 leading-relaxed text-left">
                      Unit-tested RAG metrics paired with a domain rubric scoring exact statutory Act and Section citation fidelity.
                    </p>
                  </div>
                  <div className="border-t border-slate-100 dark:border-[#2c2c2c] pt-3 flex flex-wrap gap-2 text-[11px] font-mono text-slate-700 dark:text-slate-300">
                    <span>Faith: <strong>0.993</strong></span>
                    <span>&middot;</span>
                    <span>Rel: <strong>0.923</strong></span>
                    <span>&middot;</span>
                    <span>GEval: <strong>0.73</strong></span>
                  </div>
                </div>

                <div data-reveal="true" onMouseMove={handleSpotlightMove} className="spotlight-card card-lift bg-white dark:bg-[#1a1a1a] border border-slate-200 dark:border-[#2c2c2c] rounded-2xl p-5 flex flex-col justify-between space-y-3">
                  <div>
                    <div className="flex items-center justify-between mb-2">
                      <span className="text-sm font-bold text-[#0f2942] dark:text-white">TruLens v2.17.2</span>
                      <span className="text-[9px] font-mono px-2 py-0.5 bg-amber-500/10 text-[#f57c00] dark:text-[#dfc380] rounded-md uppercase font-bold">Span Triad</span>
                    </div>
                    <p className="text-[11px] text-slate-600 dark:text-slate-400 leading-relaxed text-left">
                      Claim-by-evidence groundedness tracing flagging partial context gaps before hallucinations occur.
                    </p>
                  </div>
                  <div className="border-t border-slate-100 dark:border-[#2c2c2c] pt-3 flex flex-wrap gap-2 text-[11px] font-mono text-slate-700 dark:text-slate-300">
                    <span>CtxRel: <strong>0.933</strong></span>
                    <span>&middot;</span>
                    <span>Ground: <strong>0.787</strong></span>
                    <span>&middot;</span>
                    <span>AnsRel: <strong>1.00</strong></span>
                  </div>
                </div>

                <div data-reveal="true" onMouseMove={handleSpotlightMove} className="spotlight-card card-lift bg-white dark:bg-[#1a1a1a] border border-slate-200 dark:border-[#2c2c2c] rounded-2xl p-5 flex flex-col justify-between space-y-3">
                  <div>
                    <div className="flex items-center justify-between mb-2">
                      <span className="text-sm font-bold text-[#0f2942] dark:text-white">Arize Phoenix v5.0</span>
                      <span className="text-[9px] font-mono px-2 py-0.5 bg-amber-500/10 text-[#f57c00] dark:text-[#dfc380] rounded-md uppercase font-bold">Judge Audit</span>
                    </div>
                    <p className="text-[11px] text-slate-600 dark:text-slate-400 leading-relaxed text-left">
                      Independent LLM-as-Judge template evaluations for faithfulness, non-hallucination, and legal correctness.
                    </p>
                  </div>
                  <div className="border-t border-slate-100 dark:border-[#2c2c2c] pt-3 flex flex-wrap gap-2 text-[11px] font-mono text-slate-700 dark:text-slate-300">
                    <span>Correct: <strong>1.00</strong></span>
                    <span>&middot;</span>
                    <span>Faith: <strong>0.90</strong></span>
                    <span>&middot;</span>
                    <span>Non-Halluc: <strong>0.80</strong></span>
                  </div>
                </div>
              </div>

              {/* Langfuse Observability Strip */}
              <div className="bg-white dark:bg-[#1a1a1a] border border-slate-200 dark:border-[#2c2c2c] rounded-2xl p-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
                <div className="space-y-1 text-left">
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-bold text-[#0f2942] dark:text-white">Langfuse v5.3.0</span>
                    <span className="text-[9px] font-mono px-2 py-0.5 bg-green-500/10 text-green-600 dark:text-green-400 rounded-md uppercase font-bold">Trace Telemetry Live</span>
                  </div>
                  <p className="text-[11px] text-slate-600 dark:text-slate-400 leading-relaxed">
                    Dataset <code className="font-mono text-[10px] text-[#0f2942] dark:text-slate-200">vidhaan-ai-legal-rag-v0.3.2</code> &amp; 12 3-span traces (<code className="font-mono text-[10px]">retriever &rarr; guardrail &rarr; generation</code>) verified with cross-framework scores attached.
                  </p>
                </div>
                <div className="text-[11px] font-mono text-slate-700 dark:text-slate-300 shrink-0">
                  Gemini custom RAGAS Faithfulness: <strong>0.198 &rarr; 0.827</strong>
                </div>
              </div>
            </div>
          </section>
        </main>

        {/* Sovereign Landing Page Footer */}
        <footer className="bg-slate-50 dark:bg-[#0a0a0a] text-slate-700 dark:text-slate-400 py-12 border-t border-slate-200 dark:border-[#2c2c2c] mt-12 transition-colors">
          <div className="max-w-7xl mx-auto px-6 grid grid-cols-1 md:grid-cols-3 gap-8">
            <div className="space-y-4">
              <h4 className="font-bold text-lg text-slate-950 dark:text-white flex items-center gap-2">
                <img src="/icon-192.png" alt="Vidhaan AI" className="w-[24px] h-[24px] object-contain rounded-md shadow-3xs" /> VIDHAAN AI
              </h4>
              <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed font-sans">
                {"India's"} legal and policy research platform combining hybrid Reciprocal Rank Fusion indexing, private knowledge vaults, and Pydantic retrieval guardrails for source-linked analysis.
              </p>
              <div className="text-xs text-slate-500 dark:text-slate-400 font-sans pt-1">
                <span>Contact & Support: </span>
                <a href="mailto:support@vidhaanai.online" className="text-[#f57c00] dark:text-[#dfc380] hover:text-[#dd6b20] dark:hover:text-amber-250 hover:underline font-semibold font-mono">
                  support@vidhaanai.online
                </a>
              </div>
            </div>
            <div className="space-y-3">
              <h5 className="font-semibold text-sm text-slate-800 dark:text-slate-200 font-semibold">Document Ingest Metrics</h5>
              <ul className="text-xs text-slate-500 dark:text-slate-400 space-y-1.5 font-sans font-medium">
                <li>• Ingested Sections: 1,133 pages (113 Acts)</li>
                <li>• Vector Dimensions: 768 (gemini-embedding-2)</li>
                <li>• Primary Model: gemini-2.5-flash (optional Groq failover)</li>
              </ul>
            </div>
            <div className="space-y-3">
              <h5 className="font-semibold text-sm text-slate-800 dark:text-slate-200 font-semibold">Institutional Disclaimer</h5>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed font-sans mb-3">
                Disclaimer: Developmental MVP. Not an official government website. Verify legal insights.
              </p>
              <div className="flex items-center gap-3 text-xs">
                <Link href="/terms" className="text-[#f57c00] dark:text-[#dfc380] hover:text-[#dd6b20] dark:hover:text-amber-250 hover:underline font-bold font-sans">
                  Terms & Conditions
                </Link>
                <span className="text-slate-300 dark:text-slate-650">|</span>
                <Link href="/privacy" className="text-[#f57c00] dark:text-[#dfc380] hover:text-[#dd6b20] dark:hover:text-amber-250 hover:underline font-bold font-sans">
                  Privacy Policy
                </Link>
              </div>
            </div>
          </div>
          <div className="max-w-7xl mx-auto px-6 mt-8 pt-6 border-t border-slate-200 dark:border-[#2c2c2c] text-center text-[10px] text-slate-400 dark:text-slate-500 font-sans font-bold uppercase tracking-widest">
            © {new Date().getFullYear()} Vidhaan AI. All sovereign rights reserved.
          </div>
        </footer>

        {/* Secure Credentials Auth Modal Pop-up (shadcn/ui Dialog) */}
        <AuthModal
          open={showAuthModal}
          onOpenChange={setShowAuthModal}
          authMode={authMode}
          onModeToggle={() => {
            setAuthMode(authMode === 'signin' ? 'signup' : 'signin');
            setAuthError('');
          }}
          email={authEmail}
          onEmailChange={setAuthEmail}
          password={authPassword}
          onPasswordChange={setAuthPassword}
          loading={authLoading}
          error={authError}
          onSubmit={handleAuthSubmit}
        />
      </div>
    );
  }

  const formatBytes = (bytes: number, decimals = 2) => {
    if (!+bytes) return '0 Bytes';
    const k = 1024;
    const dm = decimals < 0 ? 0 : decimals;
    const sizes = ['Bytes', 'KB', 'MB', 'GB'];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return `${parseFloat((bytes / Math.pow(k, i)).toFixed(dm))} ${sizes[i]}`;
  };

  const renderNotebookView = () => {
    const activeCanvas = canvases.find((c) => c.id === activeCanvasId);
    const filteredClips = canvasClips.filter((clip) => {
      if (canvasFilter === 'response' && clip.clip_type !== 'response') return false;
      if (canvasFilter === 'citation' && clip.clip_type !== 'citation') return false;
      if (canvasFilter === 'note' && !['note', 'link', 'vault_excerpt'].includes(clip.clip_type)) return false;
      if (canvasSearchQuery.trim()) {
        const q = canvasSearchQuery.toLowerCase();
        return (
          clip.title.toLowerCase().includes(q) ||
          clip.content.toLowerCase().includes(q) ||
          (clip.notes || '').toLowerCase().includes(q) ||
          (clip.tags || []).some((t) => t.toLowerCase().includes(q))
        );
      }
      return true;
    });

    const renderClipsPanel = () => (
      <div className="flex flex-col space-y-2.5">
        <div className="px-3 pt-2 pb-2.5 border-b border-slate-200 dark:border-[#2c2c2c] space-y-2">
          <div className="flex items-center justify-between gap-2">
            <div className="text-[10px] font-bold uppercase tracking-wider text-[#0f2942] dark:text-[#dfc380] flex items-center gap-1.5">
              <BookOpen size={12} className="text-[#f57c00]" />
              <span>Pinned Clips ({filteredClips.length})</span>
            </div>
            <button
              onClick={() => setShowAddClipForm(!showAddClipForm)}
              className="px-2 py-1 rounded-lg bg-[#0f2942] hover:bg-[#1a365d] dark:bg-[#dfc380] dark:text-slate-900 text-white text-[10px] font-bold flex items-center gap-1 cursor-pointer shrink-0"
              title="Add your own note, link, or excerpt"
            >
              <Plus size={11} />
              <span>Add Data</span>
            </button>
          </div>

          <input
            type="text"
            value={canvasSearchQuery}
            onChange={(e) => setCanvasSearchQuery(e.target.value)}
            placeholder="Search clips, tags, acts..."
            className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-[#2c2c2c] bg-[#faf8f5] dark:bg-[#1a1a1a] text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-1 focus:ring-[#f57c00]/40"
          />

          <div className="flex items-center gap-1 text-[10px] font-bold">
            {([
              { id: 'all', label: 'All' },
              { id: 'response', label: 'AI Replies' },
              { id: 'citation', label: 'Citations' },
              { id: 'note', label: 'Notes & Links' },
            ] as const).map((tab) => (
              <button
                key={tab.id}
                onClick={() => setCanvasFilter(tab.id)}
                className={`px-2 py-1 rounded-md cursor-pointer transition-colors ${
                  canvasFilter === tab.id
                    ? 'bg-[#f57c00] text-white'
                    : 'bg-slate-100 dark:bg-[#1a1a1a] text-slate-600 dark:text-slate-400 hover:bg-slate-200 dark:hover:bg-[#2c2c2c]'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {showAddClipForm && (
            <form onSubmit={handleAddCustomClip} className="p-2.5 rounded-xl border border-slate-200 dark:border-[#2c2c2c] bg-[#faf8f5] dark:bg-[#1a1a1a] space-y-2 text-xs">
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setNewClipType('note')}
                  className={`flex-1 py-1 rounded text-[10px] font-bold cursor-pointer ${newClipType === 'note' ? 'bg-[#0f2942] text-white' : 'bg-white dark:bg-[#121212] text-slate-500 border border-slate-200 dark:border-[#2c2c2c]'}`}
                >
                  Research Note
                </button>
                <button
                  type="button"
                  onClick={() => setNewClipType('link')}
                  className={`flex-1 py-1 rounded text-[10px] font-bold cursor-pointer ${newClipType === 'link' ? 'bg-[#0f2942] text-white' : 'bg-white dark:bg-[#121212] text-slate-500 border border-slate-200 dark:border-[#2c2c2c]'}`}
                >
                  Article / URL
                </button>
              </div>
              <input
                type="text"
                value={newClipTitle}
                onChange={(e) => setNewClipTitle(e.target.value)}
                placeholder="Clip title (e.g. News report or field note)"
                className="w-full px-2 py-1.5 rounded border border-slate-200 dark:border-[#2c2c2c] bg-white dark:bg-[#121212] text-xs"
              />
              {newClipType === 'link' && (
                <input
                  type="url"
                  value={newClipUrl}
                  onChange={(e) => setNewClipUrl(e.target.value)}
                  placeholder="https://source-url.com/article"
                  className="w-full px-2 py-1.5 rounded border border-slate-200 dark:border-[#2c2c2c] bg-white dark:bg-[#121212] text-xs"
                />
              )}
              <textarea
                required
                rows={3}
                value={newClipContent}
                onChange={(e) => setNewClipContent(e.target.value)}
                placeholder="Paste excerpt, key findings, or personal notes..."
                className="w-full px-2 py-1.5 rounded border border-slate-200 dark:border-[#2c2c2c] bg-white dark:bg-[#121212] text-xs"
              />
              <input
                type="text"
                value={newClipTags}
                onChange={(e) => setNewClipTags(e.target.value)}
                placeholder="Tags (comma-separated, e.g. policy, privacy)"
                className="w-full px-2 py-1.5 rounded border border-slate-200 dark:border-[#2c2c2c] bg-white dark:bg-[#121212] text-xs"
              />
              <div className="flex justify-end gap-1.5">
                <button type="button" onClick={() => setShowAddClipForm(false)} className="px-2.5 py-1 rounded text-[10px] bg-slate-200 dark:bg-[#2c2c2c] cursor-pointer">
                  Cancel
                </button>
                <button type="submit" className="px-2.5 py-1 rounded text-[10px] bg-[#f57c00] text-white font-bold cursor-pointer">
                  Save Clip
                </button>
              </div>
            </form>
          )}
        </div>

        <div className="px-3 pb-3 space-y-3 font-sans">
          {filteredClips.length === 0 ? (
            <div className="text-center py-12 text-slate-400 font-mono text-xs">
              No research clips yet.
              <br />
              <span className="text-[10px] block mt-1.5">
                Pin AI responses or citations from any chat, or click &quot;+ Add Data&quot; to attach notes &amp; links.
              </span>
            </div>
          ) : (
            filteredClips.map((c) => {
              const isEditing = editingNotesId === c.id;
              return (
                <div
                  key={c.id}
                  className="p-3.5 rounded-xl border border-slate-200 dark:border-[#2c2c2c] bg-white dark:bg-[#1a1a1a] hover:shadow-2xs transition-shadow text-left space-y-2 relative"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <span className="inline-block text-[9px] font-mono font-bold uppercase px-1.5 py-0.5 rounded bg-amber-500/10 text-[#f57c00] mr-1.5">
                        {c.clip_type.replace('_', ' ')}
                      </span>
                      <span className="font-bold text-[#0f2942] dark:text-[#dfc380] text-xs break-words">
                        {c.title}
                      </span>
                    </div>
                    <button
                      onClick={() => handleDeleteCanvasClip(c.id)}
                      className="text-slate-400 hover:text-red-500 cursor-pointer p-0.5 shrink-0"
                      title="Remove clip"
                    >
                      <Trash2 size={12} />
                    </button>
                  </div>

                  {c.source_meta?.url && (
                    <a
                      href={String(c.source_meta.url)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-[10px] text-[#f57c00] hover:underline font-mono truncate max-w-full"
                    >
                      <ExternalLink size={10} />
                      <span className="truncate">{String(c.source_meta.url)}</span>
                    </a>
                  )}

                  <p className="text-slate-600 dark:text-slate-300 text-[11.5px] leading-relaxed pl-2 border-l-2 border-[#f57c00]/60 whitespace-pre-wrap line-clamp-6">
                    {c.content}
                  </p>

                  {c.tags && c.tags.length > 0 && (
                    <div className="flex flex-wrap gap-1">
                      {c.tags.map((t, tIdx) => (
                        <span key={tIdx} className="text-[9px] px-1.5 py-0.5 rounded bg-slate-100 dark:bg-[#121212] text-slate-500 font-mono">
                          #{t}
                        </span>
                      ))}
                    </div>
                  )}

                  {(c.notes || isEditing) ? (
                    <div className="bg-[#fdfbf7] dark:bg-[#121212] rounded-lg p-2 border border-slate-100 dark:border-[#2c2c2c] text-[11px]">
                      <div className="text-[9px] font-bold text-slate-400 uppercase tracking-wider mb-1 font-mono">
                        Note:
                      </div>
                      {isEditing ? (
                        <div className="space-y-1.5">
                          <textarea
                            value={editingNotesText}
                            onChange={(e) => setEditingNotesText(e.target.value)}
                            className="w-full bg-white dark:bg-[#1a1a1a] border border-slate-300 dark:border-[#2c2c2c] rounded-md p-1.5 text-xs text-slate-800 dark:text-slate-100 focus:outline-none font-sans"
                            rows={2}
                            placeholder="Add note..."
                          />
                          <div className="flex justify-end gap-1.5">
                            <button onClick={() => setEditingNotesId(null)} className="px-2 py-1 bg-slate-100 dark:bg-[#2c2c2c] rounded text-[10px] cursor-pointer">
                              Cancel
                            </button>
                            <button onClick={() => handleSaveClipNotes(c.id)} className="px-2 py-1 bg-[#f57c00] text-white rounded text-[10px] cursor-pointer font-bold">
                              Save
                            </button>
                          </div>
                        </div>
                      ) : (
                        <div className="flex items-start justify-between gap-2 text-slate-600 dark:text-slate-300">
                          <span className="whitespace-pre-wrap leading-relaxed italic">{c.notes}</span>
                          <button
                            onClick={() => {
                              setEditingNotesId(c.id);
                              setEditingNotesText(c.notes || '');
                            }}
                            className="text-[#f57c00] hover:underline cursor-pointer font-bold shrink-0"
                          >
                            Edit
                          </button>
                        </div>
                      )}
                    </div>
                  ) : null}

                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => handleInsertClipToCanvas(c)}
                      className="flex-1 py-1.5 border border-dashed border-[#f57c00]/40 hover:border-[#f57c00] rounded-lg text-[10.5px] font-bold text-[#f57c00] bg-amber-500/5 hover:bg-amber-500/10 cursor-pointer flex items-center justify-center gap-1.5 transition-all"
                    >
                      <span>Insert into Document</span>
                      <ArrowRight size={11} />
                    </button>
                    {!c.notes && !isEditing && (
                      <button
                        onClick={() => {
                          setEditingNotesId(c.id);
                          setEditingNotesText('');
                        }}
                        className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-[#2c2c2c] text-[10px] font-semibold text-slate-500 hover:text-[#f57c00] cursor-pointer"
                      >
                        + Note
                      </button>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    );

    return (
      <div className="flex-1 flex flex-row h-full relative z-10 overflow-hidden bg-[#fdfbf7] dark:bg-[#121212] select-text">
        {renderWorkspaceSidebar({
          isOpen: notebookSidebarOpen,
          onClose: () => setNotebookSidebarOpen(false),
          primaryLabel: 'New Canvas',
          onPrimaryClick: () => setShowNewCanvasForm((v) => !v),
          body: (
            <>
              {showNewCanvasForm && (
                <form onSubmit={handleCreateCanvas} className="m-2.5 p-3 rounded-xl border border-slate-200 dark:border-[#2c2c2c] bg-white dark:bg-[#1a1a1a] space-y-2 shadow-3xs">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    Create Research Canvas
                  </div>
                  <input
                    autoFocus
                    type="text"
                    required
                    value={newCanvasTitle}
                    onChange={(e) => setNewCanvasTitle(e.target.value)}
                    placeholder="Canvas title (e.g. DPDP Act Analysis)"
                    className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-[#2c2c2c] bg-[#faf8f5] dark:bg-[#121212] text-xs"
                  />
                  <div className="flex items-center gap-1.5">
                    <button type="submit" className="flex-1 py-1.5 rounded-lg bg-[#0f2942] dark:bg-[#dfc380] dark:text-slate-900 text-white text-xs font-bold cursor-pointer">
                      Create
                    </button>
                    <button type="button" onClick={() => setShowNewCanvasForm(false)} className="px-2.5 py-1.5 rounded-lg bg-slate-100 dark:bg-[#2c2c2c] text-xs cursor-pointer">
                      Cancel
                    </button>
                  </div>
                </form>
              )}
              {renderClipsPanel()}
            </>
          ),
        })}

        <div className="flex-1 flex flex-col h-full min-w-0 overflow-hidden">
          {renderWorkspaceRightHeader({
            isSidebarOpen: notebookSidebarOpen,
            onExpandSidebar: () => setNotebookSidebarOpen(true),
            leftContent: (
              <div className="flex items-center gap-2 min-w-0 flex-wrap">
                <h2 className="text-sm font-bold text-[#0f2942] dark:text-[#dfc380] flex items-center gap-1.5 shrink-0">
                  <Notebook size={15} className="text-[#f57c00]" />
                  <span className="hidden sm:inline">Research Canvas</span>
                </h2>
                {canvases.length > 0 && (
                  <div className="flex items-center gap-1 min-w-0">
                    <select
                      value={activeCanvasId}
                      onChange={(e) => handleSelectCanvas(e.target.value)}
                      className="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-[#2c2c2c] bg-[#faf8f5] dark:bg-[#121212] text-xs font-bold text-[#0f2942] dark:text-slate-200 focus:outline-none cursor-pointer max-w-[240px] truncate"
                    >
                      {canvases.map((cv) => (
                        <option key={cv.id} value={cv.id}>
                          {cv.title}
                        </option>
                      ))}
                    </select>
                    {activeCanvas && (
                      <button
                        onClick={() => handleDeleteCanvas(activeCanvas.id)}
                        className="p-1.5 rounded-lg text-slate-400 hover:text-red-500 cursor-pointer shrink-0"
                        title="Delete selected canvas"
                      >
                        <Trash2 size={13} />
                      </button>
                    )}
                  </div>
                )}
              </div>
            ),
            rightContent: (
              <>
                {canvasSavingState !== 'idle' && (
                  <span className="text-[10px] font-mono text-slate-400 hidden sm:inline">
                    {canvasSavingState === 'saving' ? 'Saving...' : 'Saved to DB'}
                  </span>
                )}
                <button
                  onClick={handleCopyNotebookDraft}
                  className="flex items-center gap-1.5 px-3 py-1.5 border border-slate-200 dark:border-[#2c2c2c] rounded-lg text-xs font-bold text-slate-700 dark:text-slate-300 bg-white dark:bg-[#1a1a1a] cursor-pointer hover:border-[#f57c00] transition-colors"
                >
                  {notebookCopySuccess ? <Check size={12} className="text-emerald-600" /> : <Copy size={12} />}
                  <span>{notebookCopySuccess ? 'Copied!' : 'Copy'}</span>
                </button>
                <button
                  onClick={handleDownloadNotebookDraft}
                  className="flex items-center gap-1.5 px-3 py-1.5 border border-slate-200 dark:border-[#2c2c2c] hover:border-[#f57c00] dark:hover:border-[#dfc380] rounded-lg text-xs font-bold text-slate-700 dark:text-slate-300 hover:text-[#f57c00] dark:hover:text-[#dfc380] bg-white dark:bg-[#1a1a1a] cursor-pointer transition-colors"
                >
                  <Download size={12} />
                  <span>Export .md</span>
                </button>
              </>
            ),
          })}

          <div className="flex-1 p-4 md:p-6 overflow-hidden flex flex-col bg-[#fdfbf7] dark:bg-[#121212]">
            {canvases.length === 0 ? (
              <div className="flex-1 flex flex-col items-center justify-center text-center space-y-3 p-8 select-none">
                <Notebook size={44} className="text-slate-300 dark:text-slate-700 stroke-[1.5]" />
                <div>
                  <h4 className="font-bold text-sm text-slate-700 dark:text-slate-300">
                    No Research Canvas Selected
                  </h4>
                  <p className="text-xs text-slate-400 dark:text-slate-500 mt-1 max-w-sm">
                    Click &quot;New Canvas&quot; in the left panel to start collecting pinned responses, citations, and notes.
                  </p>
                </div>
              </div>
            ) : (
              <textarea
                ref={notebookTextareaRef}
                value={notebookDraftContent}
                onChange={(e) => handleCanvasContentChange(e.target.value)}
                className="flex-1 w-full h-full bg-white dark:bg-[#1a1a1a] border border-slate-200 dark:border-[#2c2c2c] rounded-2xl p-6 text-sm text-slate-800 dark:text-slate-200 font-mono leading-relaxed focus:outline-none focus:ring-1 focus:ring-[#f57c00]/50 dark:focus:ring-[#dfc380]/50 shadow-inner overflow-y-auto resize-none"
                placeholder="# Research Canvas&#10;&#10;Write your notes, brief, or document here. Pin AI responses or citations from any chat, or insert clips from the left panel."
              />
            )}
          </div>
        </div>
      </div>
    );
  };

  const renderVaultView = () => {
    const activeKb = kbs.find(k => k.id === activeKbId);

    return (
      <div className="flex-1 flex flex-row h-full relative z-10 overflow-hidden bg-[#fdfbf7] dark:bg-[#121212] select-text">
        {renderWorkspaceSidebar({
          isOpen: vaultSidebarOpen,
          onClose: () => setVaultSidebarOpen(false),
          primaryLabel: 'New Vault',
          onPrimaryClick: () => setShowNewVaultForm((v) => !v),
          body: (
            <div className="px-2.5 py-2 space-y-3">
              {(showNewVaultForm || kbs.length === 0) && (
                <div className="bg-white dark:bg-[#1a1a1a] border border-slate-200 dark:border-[#2c2c2c] rounded-xl p-3 shadow-3xs space-y-2.5">
                  <div className="flex items-center justify-between">
                    <h3 className="text-[10px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider">
                      Create New Vault
                    </h3>
                    {kbs.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setShowNewVaultForm(false)}
                        className="text-[10px] text-slate-400 hover:text-slate-600 cursor-pointer"
                      >
                        ✕
                      </button>
                    )}
                  </div>
                  <form onSubmit={handleCreateKb} className="space-y-2">
                    <input
                      type="text"
                      placeholder="Vault Name (e.g. Eviction Notice)"
                      value={newKbName}
                      onChange={(e) => setNewKbName(e.target.value)}
                      maxLength={50}
                      required
                      className="w-full bg-slate-50 dark:bg-[#121212] border border-slate-200 dark:border-[#2c2c2c] rounded-lg px-2.5 py-1.5 text-xs text-slate-800 dark:text-slate-100 font-sans font-medium focus:outline-none focus:border-[#f57c00] dark:focus:border-[#dfc380]"
                    />
                    <textarea
                      placeholder="Optional description..."
                      value={newKbDesc}
                      onChange={(e) => setNewKbDesc(e.target.value)}
                      maxLength={200}
                      rows={2}
                      className="w-full bg-slate-50 dark:bg-[#121212] border border-slate-200 dark:border-[#2c2c2c] rounded-lg px-2.5 py-1.5 text-xs text-slate-800 dark:text-slate-100 font-sans font-medium focus:outline-none focus:border-[#f57c00] dark:focus:border-[#dfc380] resize-none"
                    />
                    <button
                      type="submit"
                      disabled={isCreatingKb}
                      className="w-full py-1.5 bg-[#0f2942] dark:bg-[#dfc380] hover:bg-[#1a365d] dark:hover:bg-[#d0b370] text-white dark:text-slate-900 rounded-lg text-xs font-bold transition-colors cursor-pointer disabled:opacity-50"
                    >
                      {isCreatingKb ? "Creating..." : "Create Vault"}
                    </button>
                  </form>
                </div>
              )}

              <div className="space-y-1.5">
                <div className="text-[9px] uppercase text-slate-400 font-bold tracking-widest pl-2 py-1 font-mono select-none">
                  My Vault Containers ({kbs.length})
                </div>

                {kbs.length === 0 ? (
                  <div className="text-center py-6 text-xs text-slate-400 dark:text-slate-500 font-sans">
                    No vaults created yet. Create one above to get started.
                  </div>
                ) : (
                  kbs.map((kb) => {
                    const isActive = kb.id === activeKbId;
                    const isProcessing = kb.status === 'processing';
                    const isFailed = kb.status === 'failed';

                    return (
                      <div
                        key={kb.id}
                        onClick={() => setActiveKbId(kb.id)}
                        className={`p-2.5 rounded-xl transition-all cursor-pointer relative group flex flex-col gap-1.5 ${
                          isActive
                            ? 'bg-[#0f2942]/10 dark:bg-[#dfc380]/10 border-l-[3px] border-[#f57c00] text-[#0f2942] dark:text-[#dfc380]'
                            : 'border border-slate-200/80 dark:border-[#2c2c2c] bg-white dark:bg-[#1a1a1a] hover:border-[#f57c00]/60'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <span className="text-xs font-bold text-slate-850 dark:text-slate-100 truncate">
                            {kb.name}
                          </span>
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              handleDeleteKb(kb.id);
                            }}
                            className="text-slate-400 hover:text-red-600 dark:hover:text-red-400 transition-colors p-1 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800/50 cursor-pointer shrink-0"
                            title="Delete Vault"
                          >
                            <Trash2 size={12} />
                          </button>
                        </div>

                        {kb.description && (
                          <p className="text-[10px] text-slate-500 dark:text-slate-400 line-clamp-2 leading-relaxed">
                            {kb.description}
                          </p>
                        )}

                        <div className="flex items-center justify-between pt-1 border-t border-slate-100 dark:border-slate-800/40 text-[9px] font-medium font-sans">
                          <span className="text-slate-400 dark:text-slate-500">
                            {kb.documents?.length || 0} / 5 files
                          </span>

                          {isProcessing ? (
                            <span className="text-amber-600 dark:text-amber-400 bg-amber-50 dark:bg-amber-950/20 px-1.5 py-0.5 rounded-md font-bold animate-pulse flex items-center gap-1">
                              <span className="w-1.5 h-1.5 bg-amber-500 rounded-full animate-ping" />
                              Processing
                            </span>
                          ) : isFailed ? (
                            <span className="text-red-600 dark:text-red-400 bg-red-50 dark:bg-red-950/20 px-1.5 py-0.5 rounded-md font-bold">
                              Failed
                            </span>
                          ) : (
                            <span className="text-emerald-600 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/20 px-1.5 py-0.5 rounded-md font-bold flex items-center gap-0.5">
                              <Check size={9} className="stroke-[3]" /> Ready
                            </span>
                          )}
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          ),
        })}

        {/* RIGHT PANEL: Ingested Files & Details */}
        <div className="flex-1 flex flex-col h-full min-w-0 overflow-hidden bg-white dark:bg-[#121212]">
          {renderWorkspaceRightHeader({
            isSidebarOpen: vaultSidebarOpen,
            onExpandSidebar: () => setVaultSidebarOpen(true),
            leftContent: (
              <div className="flex items-center gap-2 min-w-0">
                <FolderOpen size={15} className="text-[#f57c00] dark:text-[#dfc380] shrink-0" />
                <h2 className="text-sm font-bold text-[#0f2942] dark:text-[#dfc380] truncate font-sans">
                  {activeKb ? activeKb.name : 'Custom Knowledge Vaults'}
                </h2>
              </div>
            ),
            rightContent: activeKb && activeKb.status === 'ready' ? (
              <button
                onClick={() => {
                  setSelectedKbId(activeKb.id);
                  setAugmentedMode(true);
                  setWorkspaceView('chat');
                }}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0f2942] hover:bg-[#1a365d] dark:bg-[#dfc380] dark:text-slate-900 text-white text-xs font-bold cursor-pointer transition-colors"
                title="Open Chat with this Custom Vault & RAG Mode enabled"
              >
                <MessageSquare size={13} />
                <span>Chat with Vault</span>
              </button>
            ) : null,
          })}

          <div className="flex-1 overflow-y-auto p-6 space-y-6">
            {!activeKb ? (
              <div className="h-full flex flex-col items-center justify-center text-center space-y-3 p-12 select-none">
                <Folder size={48} className="text-slate-300 dark:text-slate-700 stroke-[1.5]" />
                <div>
                  <h4 className="font-bold text-sm text-slate-700 dark:text-slate-300">
                    No Active Vault Selected
                  </h4>
                  <p className="text-xs text-slate-400 dark:text-slate-500 mt-1 max-w-sm">
                    Select a vault container from the left panel to review uploaded files, upload new statutory notices, or check RAG processing status.
                  </p>
                </div>
              </div>
            ) : (
              <div className="max-w-3xl space-y-6 animate-fade-in">
                {/* Vault Info Header Card */}
                <div className="bg-slate-50/50 dark:bg-[#1a1a1a] border border-slate-200 dark:border-[#2c2c2c] rounded-2xl p-5 space-y-3">
                  <div className="flex items-center justify-between gap-4">
                    <div>
                      <h3 className="font-bold text-base text-slate-900 dark:text-[#dfc380]">
                        {activeKb.name}
                      </h3>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 font-sans font-medium">
                        Created: {new Date(activeKb.created_at).toLocaleDateString()}
                      </p>
                    </div>
                    
                    <div className="text-right shrink-0">
                      {activeKb.status === 'processing' ? (
                        <span className="text-xs font-bold text-amber-600 dark:text-amber-400 bg-amber-50 dark:bg-amber-950/20 px-2.5 py-1 rounded-xl animate-pulse">
                          Ingesting Documents...
                        </span>
                      ) : activeKb.status === 'failed' ? (
                        <span className="text-xs font-bold text-red-600 dark:text-red-400 bg-red-50 dark:bg-red-950/20 px-2.5 py-1 rounded-xl">
                          Pipeline Failed
                        </span>
                      ) : (
                        <span className="text-xs font-bold text-emerald-600 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/20 px-2.5 py-1 rounded-xl flex items-center gap-1">
                          <Check size={11} className="stroke-[3]" /> Active Vault Ready
                        </span>
                      )}
                    </div>
                  </div>
                  
                  {activeKb.description && (
                    <p className="text-xs text-slate-650 dark:text-slate-350 leading-relaxed font-sans font-medium">
                      {activeKb.description}
                    </p>
                  )}
                </div>

                {/* File Upload zone */}
                <div className="space-y-2.5">
                  <h4 className="text-xs font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wide">
                    Upload Documents (Limit: 5 files, 20MB max/file, 100MB max/vault, PDF/DOCX/TXT)
                  </h4>
                  
                  <div className="border-2 border-dashed border-slate-200 dark:border-[#2c2c2c] hover:border-[#f57c00] dark:hover:border-[#dfc380] rounded-2xl p-6 transition-all bg-slate-50/20 dark:bg-[#1a1a1a]/10 flex flex-col items-center justify-center text-center cursor-pointer relative">
                    <input
                      type="file"
                      accept=".pdf,.docx,.txt"
                      multiple
                      disabled={isUploadingFile || (activeKb.documents?.length || 0) >= 5}
                      onChange={(e) => {
                        const files = Array.from(e.target.files || []);
                        if (files.length === 0) return;
                        
                        const currentCount = activeKb.documents?.length || 0;
                        const slotsLeft = 5 - currentCount;
                        if (slotsLeft <= 0) {
                          alert("Vault is already full. (Limit: 5 files)");
                          return;
                        }
                        
                        const filesToUpload = files.slice(0, slotsLeft);
                        if (files.length > slotsLeft) {
                          alert(`You can only upload ${slotsLeft} more file(s) to this vault.`);
                        }
                        
                        filesToUpload.forEach(file => handleUploadFile(activeKb.id, file));
                      }}
                      className="absolute inset-0 opacity-0 cursor-pointer disabled:cursor-not-allowed"
                    />
                    <UploadCloud size={32} className="text-slate-400 dark:text-slate-600 mb-2 stroke-[1.5]" />
                    <span className="text-xs font-bold text-slate-700 dark:text-slate-300">
                      {isUploadingFile ? "Uploading and indexing document..." : "Drag & Drop or Click to Select File"}
                    </span>
                    <span className="text-[10px] text-slate-400 dark:text-slate-500 mt-1">
                      Supports legal notices, hearing proceedings, warnings (.pdf, .docx, .txt)
                    </span>
                  </div>
                </div>

                {/* Uploaded Documents List */}
                <div className="space-y-3">
                  <h4 className="text-xs font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wide">
                    Ingested Files ({activeKb.documents?.length || 0} / 5)
                  </h4>
                  
                  {(!activeKb.documents || activeKb.documents.length === 0) ? (
                    <div className="text-center py-10 border border-slate-150 dark:border-[#2c2c2c] rounded-2xl text-xs text-slate-400 dark:text-slate-500 font-sans">
                      No documents uploaded in this vault container yet.
                    </div>
                  ) : (
                    <div className="border border-slate-200 dark:border-[#2c2c2c] rounded-2xl divide-y divide-slate-150 dark:divide-[#2c2c2c] overflow-hidden bg-slate-50/20 dark:bg-[#1a1a1a]/10">
                      {activeKb.documents.map((doc: any) => {
                        const isDocProcessing = doc.status === 'processing' || doc.status === 'uploaded';
                        const isDocFailed = doc.status === 'failed';
                        
                        return (
                          <div key={doc.id} className="p-4 flex items-center justify-between gap-4 bg-white dark:bg-[#1a1a1a]/60">
                            <div className="flex items-center gap-3 min-w-0">
                              <div className="bg-[#0f2942]/5 dark:bg-[#dfc380]/5 text-[#0f2942] dark:text-[#dfc380] p-2 rounded-xl shrink-0">
                                <FileText size={16} />
                              </div>
                              
                              <div className="min-w-0 flex flex-col text-left">
                                {!isDocFailed && !isDocProcessing ? (
                                  <button
                                    onClick={() => handlePreviewFile(activeKb.id, doc.id)}
                                    className="text-xs font-bold text-[#0f2942] dark:text-[#dfc380] hover:text-[#f57c00] dark:hover:text-amber-400 hover:underline truncate max-w-[280px] block text-left transition-colors cursor-pointer bg-transparent border-none p-0"
                                    title="Click to Preview Document"
                                  >
                                    {doc.filename}
                                  </button>
                                ) : (
                                  <span className="text-xs font-bold text-slate-400 dark:text-slate-500 truncate max-w-[280px] block text-left" title={doc.filename}>
                                    {doc.filename}
                                  </span>
                                )}
                                <span className="text-[10px] text-slate-400 dark:text-slate-400 font-mono mt-0.5">
                                  {formatBytes(doc.file_size)} • Ingested: {new Date(doc.created_at).toLocaleDateString()}
                                </span>
                                {doc.error_message && (
                                  <span className="text-[9px] text-red-500 font-medium font-sans mt-0.5 line-clamp-1">
                                    Error: {doc.error_message}
                                  </span>
                                )}
                              </div>
                            </div>
                            
                            <div className="flex items-center gap-3 shrink-0">
                              {/* Document status text */}
                              {isDocProcessing ? (
                                <span className="text-[10px] font-bold text-amber-600 dark:text-amber-400 bg-amber-50 dark:bg-amber-950/20 px-2 py-0.5 rounded-md animate-pulse flex items-center gap-1">
                                  <span className="w-1.5 h-1.5 bg-amber-500 rounded-full animate-ping shrink-0" />
                                  Vectorizing
                                </span>
                              ) : isDocFailed ? (
                                <span className="text-[10px] font-bold text-red-600 dark:text-red-400 bg-red-50 dark:bg-red-950/20 px-2 py-0.5 rounded-md">
                                  Failed
                                </span>
                              ) : (
                                <span className="text-[10px] font-bold text-emerald-600 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/20 px-2 py-0.5 rounded-md flex items-center gap-0.5">
                                  <Check size={9} className="stroke-[3]" /> Vectorized
                                </span>
                              )}
                              
                              <button
                                onClick={() => handleDeleteFile(activeKb.id, doc.id)}
                                className="text-slate-400 hover:text-red-600 dark:hover:text-red-400 transition-colors p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-850 cursor-pointer"
                                title="Delete Document"
                              >
                                <Trash2 size={13} />
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    );
  };

  const renderProfileView = () => {
    return (
      <div className="flex-1 flex flex-col h-full bg-[#fdfbf7] dark:bg-[#121212] select-text overflow-y-auto">
        {/* Profile Header — Unified Brand Top-Left, Zero Right-Side Redundancy */}
        <header className="h-16 border-b border-slate-200 dark:border-[#2c2c2c] px-4 md:px-6 flex items-center justify-between bg-white dark:bg-[#1a1a1a] shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            {renderBrandHomeButton('sm')}
            <span className="text-slate-300 dark:text-[#2c2c2c] hidden sm:inline">|</span>
            <button
              onClick={() => setWorkspaceView('dashboard')}
              className="p-2 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-[#2c2c2c] dark:hover:bg-[#3c3c3c] text-slate-700 dark:text-slate-200 transition-colors cursor-pointer shrink-0"
              title="Back to Home"
            >
              <ArrowLeft size={16} />
            </button>
            <h2 className="text-sm font-bold text-[#0f2942] dark:text-[#dfc380] font-sans uppercase truncate">
              User Profile & Settings
            </h2>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              onClick={() => setDarkMode(!darkMode)}
              className="p-2 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-[#121212] dark:hover:bg-[#2c2c2c] text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-[#2c2c2c] cursor-pointer"
              title={darkMode ? "Switch to Light Mode" : "Switch to Dark Mode"}
            >
              {darkMode ? <Sun size={14} className="text-amber-500" /> : <Moon size={14} />}
            </button>
            <button
              onClick={handleSignOut}
              className="flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-xs font-bold text-slate-500 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/20 cursor-pointer"
              title="Logout"
            >
              <LogOut size={13} />
              <span className="hidden sm:inline">Logout</span>
            </button>
          </div>
        </header>

        {/* Profile Content */}
        <div className="max-w-2xl mx-auto px-6 py-10 w-full space-y-6 animate-slide-in">
          {profileError && (
            <div className="p-3.5 bg-red-50 dark:bg-red-950/20 border border-red-200 dark:border-red-900/30 text-red-700 dark:text-red-400 rounded-xl text-xs font-semibold flex items-center gap-2">
              <AlertCircle size={14} className="shrink-0" />
              <span>{profileError}</span>
            </div>
          )}

          {/* Account Details Card */}
          <div className="bg-white dark:bg-[#1a1a1a] border border-slate-200 dark:border-[#2c2c2c] rounded-2xl p-6 shadow-2xs space-y-4">
            <div className="flex items-center gap-3 border-b border-slate-100 dark:border-[#2c2c2c] pb-3">
              <div className="bg-[#0f2942]/10 dark:bg-[#dfc380]/10 text-[#0f2942] dark:text-[#dfc380] p-2.5 rounded-full flex items-center justify-center">
                <User size={20} className="stroke-[2]" />
              </div>
              <div>
                <h3 className="font-semibold font-bold text-sm text-[#0f2942] dark:text-slate-200 uppercase">
                  Account Credentials
                </h3>
                <p className="text-[10px] text-slate-450 dark:text-slate-500 font-mono tracking-wider">
                  SECURE NATIONAL LEGAL WORKBENCH NODE
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs font-sans">
              <div className="space-y-1">
                <span className="text-slate-450 dark:text-slate-500 font-medium block">Registered Email</span>
                <span className="font-bold text-[#0f2942] dark:text-slate-200 font-mono text-sm">{user?.email}</span>
              </div>
              <div className="space-y-1">
                <span className="text-slate-450 dark:text-slate-500 font-medium block">Account Created At</span>
                <span className="font-bold text-[#0f2942] dark:text-slate-200 font-mono text-sm">
                  {user?.created_at ? new Date(user.created_at).toLocaleDateString('en-IN', {
                    day: 'numeric',
                    month: 'long',
                    year: 'numeric',
                  }) : 'N/A'}
                </span>
              </div>
            </div>
          </div>

          {/* Legal Compliance Agreements Card */}
          <div className="bg-white dark:bg-[#1a1a1a] border border-slate-200 dark:border-[#2c2c2c] rounded-2xl p-6 shadow-2xs space-y-4">
            <div className="flex items-center gap-3 border-b border-slate-100 dark:border-[#2c2c2c] pb-3">
              <div className="bg-amber-500/10 text-[#f57c00] p-2.5 rounded-full flex items-center justify-center">
                <Scale size={20} className="stroke-[2]" />
              </div>
              <div>
                <h3 className="font-semibold font-bold text-sm text-[#0f2942] dark:text-slate-200 uppercase">
                  Legal Compliance & Disclaimers
                </h3>
                <p className="text-[10px] text-slate-450 dark:text-slate-500 font-mono tracking-wider">
                  REGULATORY STANDARDS & CONTRACTS
                </p>
              </div>
            </div>

            <p className="text-xs text-slate-500 leading-relaxed font-sans">
              Vidhaan AI operates as a research platform subject to regulatory Indian guidelines. You can access the terms and data policy agreements at any time:
            </p>

            <div className="flex flex-col sm:flex-row gap-3 pt-2">
              <Link
                href="/terms"
                target="_blank"
                className="flex-1 p-3.5 bg-slate-50 hover:bg-slate-100 dark:bg-[#121212] dark:hover:bg-[#222222] border border-slate-200 dark:border-[#2c2c2c] rounded-xl text-center text-xs font-bold text-[#0f2942] dark:text-[#dfc380] transition-all flex items-center justify-center gap-2 cursor-pointer shadow-3xs"
              >
                <span>Read Terms of Service</span>
                <span className="text-[9px] text-[#f57c00]">↗</span>
              </Link>
              <Link
                href="/privacy"
                target="_blank"
                className="flex-1 p-3.5 bg-slate-50 hover:bg-slate-100 dark:bg-[#121212] dark:hover:bg-[#222222] border border-slate-200 dark:border-[#2c2c2c] rounded-xl text-center text-xs font-bold text-[#0f2942] dark:text-[#dfc380] transition-all flex items-center justify-center gap-2 cursor-pointer shadow-3xs"
              >
                <span>Read Privacy Policy</span>
                <span className="text-[9px] text-[#f57c00]">↗</span>
              </Link>
            </div>
          </div>

          {/* Privacy & Data Operations Card */}
          <div className="bg-white dark:bg-[#1a1a1a] border border-slate-200 dark:border-[#2c2c2c] rounded-2xl p-6 shadow-2xs space-y-4 border-l-4 border-red-500/80">
            <div className="flex items-center gap-3 border-b border-slate-100 dark:border-[#2c2c2c] pb-3">
              <div className="bg-red-500/10 text-red-600 p-2.5 rounded-full flex items-center justify-center">
                <Trash2 size={20} className="stroke-[2] text-red-550" />
              </div>
              <div>
                <h3 className="font-semibold font-bold text-sm text-red-700 dark:text-red-400 uppercase">
                  Data Control Center
                </h3>
                <p className="text-[10px] text-red-500/85 font-mono tracking-wider">
                  DANGER ZONE • DESTRUCTION OPERATORS
                </p>
              </div>
            </div>

            <p className="text-xs text-slate-500 leading-relaxed font-sans">
              Perform administrative operations to clear databases of your personal inquiries, chat threads, or permanently remove your workbench credentials.
            </p>

            <div className="flex flex-col sm:flex-row gap-3 pt-2">
              <button
                onClick={handleClearHistory}
                disabled={profileActionLoading}
                className="flex-1 py-3 px-4 border border-slate-200 dark:border-[#2c2c2c] hover:border-red-500/50 text-slate-700 dark:text-slate-350 hover:text-red-650 dark:hover:text-red-450 rounded-xl text-xs font-bold bg-white dark:bg-[#1a1a1a] hover:bg-red-50/10 cursor-pointer transition-all disabled:opacity-50"
              >
                Clear Chat History
              </button>
              <button
                onClick={handleDeleteAccount}
                disabled={profileActionLoading}
                className="flex-1 py-3 px-4 bg-red-600 hover:bg-red-750 text-white font-bold rounded-xl text-xs shadow-xs hover:shadow transition-all cursor-pointer disabled:opacity-50"
              >
                Delete Account & Data
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  };

  const renderBrandHomeButton = (size: 'sm' | 'md' = 'sm') => (
    <button
      type="button"
      onClick={() => setWorkspaceView('dashboard')}
      className="flex items-center gap-2.5 text-left cursor-pointer hover:opacity-85 transition-opacity shrink-0"
      title="Go to Home"
    >
      <img
        src="/icon-192.png"
        alt="Vidhaan AI"
        className={`${size === 'md' ? 'w-7 h-7' : 'w-[28px] h-[28px]'} object-contain rounded-md shadow-3xs border border-slate-100 dark:border-slate-850`}
      />
      <div>
        <span className={`brand-wordmark ${size === 'md' ? 'text-base text-[#0f2942]' : 'text-sm text-slate-900'} dark:text-white uppercase block`}>
          Vidhaan AI
        </span>
        <div className="text-[8px] text-slate-500 dark:text-slate-400 font-sans -mt-0.5 uppercase tracking-wider font-bold">
          version 0.3.3
        </div>
      </div>
    </button>
  );

  /**
   * Shared collapsible left sidebar shell used uniformly by Chat, Custom Vaults, and Research Canvas.
   * Keeps the brand mark fixed at the top-left, collapse toggle on the top-right of the sidebar,
   * consistent Home + Primary New action, scrollable container body, and Theme/Profile/Logout footer.
   */
  const renderWorkspaceSidebar = ({
    isOpen,
    onClose,
    primaryLabel,
    onPrimaryClick,
    body,
  }: {
    isOpen: boolean;
    onClose: () => void;
    primaryLabel: string;
    onPrimaryClick: () => void;
    body: React.ReactNode;
  }) => (
    <>
      <aside
        className={`${
          isOpen
            ? 'translate-x-0 w-[82vw] max-w-[320px] md:w-80 shadow-2xl md:shadow-none'
            : '-translate-x-full w-[82vw] max-w-[320px] md:w-0 md:translate-x-0 md:border-r-0'
        } md:translate-x-0 fixed md:static inset-y-0 left-0 transition-all duration-300 ease-in-out border-r border-slate-200 dark:border-[#2c2c2c] bg-[#f8fafc] dark:bg-[#0d0d0d] flex flex-col h-full z-30 md:z-20 overflow-hidden shrink-0`}
      >
        {/* Top-Left Brand + Collapse Button */}
        <div className="flex items-center justify-between p-4 border-b border-slate-200 dark:border-[#2c2c2c] h-16 shrink-0 bg-white dark:bg-[#0a0a0a] text-slate-800 dark:text-white transition-colors">
          {renderBrandHomeButton('sm')}
          <button
            onClick={onClose}
            className="p-1.5 hover:bg-slate-100 dark:hover:bg-[#1a1a1a] rounded-lg text-slate-500 dark:text-slate-400 transition-colors cursor-pointer"
            title="Collapse sidebar"
          >
            <PanelLeft size={16} />
          </button>
        </div>

        {/* Home & Primary Container Action */}
        <div className="p-3 shrink-0 space-y-2 border-b border-slate-200/70 dark:border-[#2c2c2c]/70">
          <button
            onClick={() => setWorkspaceView('dashboard')}
            className="flex items-center justify-center gap-2 w-full py-2 rounded-xl text-xs font-bold border border-slate-200 dark:border-[#2c2c2c] bg-[#faf8f5] dark:bg-[#121212] text-[#0f2942] dark:text-[#dfc380] hover:border-[#f57c00] transition-all cursor-pointer"
          >
            <LayoutGrid size={14} />
            <span>Home</span>
          </button>

          <button
            onClick={onPrimaryClick}
            className="flex items-center justify-center gap-2 w-full py-2.5 rounded-xl text-xs font-bold border border-slate-200 dark:border-[#2c2c2c] bg-white dark:bg-[#1a1a1a] text-slate-800 dark:text-slate-200 hover:border-[#f57c00] dark:hover:border-[#dfc380] shadow-xs transition-all hover:scale-[1.01] active:scale-[0.99] cursor-pointer"
          >
            <Plus size={14} />
            <span>{primaryLabel}</span>
          </button>
        </div>

        {/* Scrollable Container-Specific Items */}
        <div className="flex-1 overflow-y-auto">
          {body}
        </div>

        {/* Shared Theme Footer */}
        <div className="p-3.5 border-t border-slate-200 dark:border-[#2c2c2c] bg-white dark:bg-[#0d0d0d] flex items-center justify-between shrink-0 select-none">
          <div className="flex items-center gap-2 text-slate-500 dark:text-slate-400">
            <Settings size={14} className="animate-spin-slow text-slate-400 dark:text-slate-500" />
            <span className="text-xs font-semibold font-sans">Workspace Theme</span>
          </div>
          <button
            onClick={() => setDarkMode(!darkMode)}
            className="flex items-center justify-center p-2 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-[#1a1a1a] dark:hover:bg-[#2c2c2c] text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-[#2c2c2c] cursor-pointer transition-all shadow-2xs"
            title={darkMode ? "Switch to Light Mode" : "Switch to Dark Mode"}
          >
            {darkMode ? <Sun size={14} className="text-amber-500" /> : <Moon size={14} className="text-slate-500" />}
          </button>
        </div>

        {/* Shared User Profile, Admin & Logout Footer */}
        {user && (
          <div className="p-3.5 border-t border-slate-200 dark:border-[#2c2c2c] bg-white dark:bg-[#0d0d0d] flex items-center justify-between select-none shrink-0">
            <div
              onClick={() => setWorkspaceView('profile')}
              className="flex items-center gap-2.5 min-w-0 cursor-pointer hover:bg-slate-100 dark:hover:bg-[#1a1a1a] p-1.5 rounded-xl transition-all mr-1 flex-1 select-none"
              title="View Profile & Account Settings"
            >
              <div className="bg-[#0f2942]/10 dark:bg-[#dfc380]/10 text-[#0f2942] dark:text-[#dfc380] p-1.5 rounded-full shrink-0 flex items-center justify-center">
                <User size={13} className="stroke-[2.5]" />
              </div>
              <div className="flex flex-col text-left min-w-0">
                <span className="text-[8px] text-slate-400 dark:text-slate-500 font-mono uppercase font-bold tracking-wider leading-none">
                  profile
                </span>
                <span className="text-xs font-bold text-[#0f2942] dark:text-slate-300 truncate font-mono mt-0.5 max-w-[90px]" title={user.email}>
                  {user.email}
                </span>
              </div>
            </div>

            {(user?.role === 'admin' || user?.is_admin) && (
              <div
                onClick={() => setWorkspaceView('admin')}
                className="flex items-center gap-2.5 min-w-0 cursor-pointer hover:bg-slate-100 dark:hover:bg-[#1a1a1a] p-1.5 rounded-xl transition-all mr-1 flex-1 select-none"
                title="Admin Workbench"
              >
                <Shield size={13} className="stroke-[2.5] shrink-0" />
                <div className="flex flex-col text-left min-w-0">
                  <span className="text-[8px] text-slate-400 dark:text-slate-500 font-mono uppercase font-bold tracking-wider leading-none">
                    admin
                  </span>
                  <span className="text-xs font-bold text-[#f57c00] dark:text-[#dfc380] truncate font-mono mt-0.5 max-w-[90px]">
                    Workbench
                  </span>
                </div>
              </div>
            )}
            <button
              onClick={handleSignOut}
              className="flex items-center gap-1 px-2.5 py-1.5 hover:bg-red-50 dark:hover:bg-red-950/20 text-slate-500 dark:text-slate-400 hover:text-red-600 dark:hover:text-red-400 rounded-lg transition-colors cursor-pointer shrink-0 ml-1.5 text-xs font-bold font-sans"
              title="Logout Session"
            >
              <LogOut size={13} className="stroke-[2.5]" />
              <span>Logout</span>
            </button>
          </div>
        )}
      </aside>

      {isOpen && (
        <div
          className="fixed inset-0 bg-slate-900/40 backdrop-blur-xs z-25 md:hidden animate-fade-in"
          onClick={onClose}
        />
      )}
    </>
  );

  /**
   * Shared right-pane header for Chat, Custom Knowledge Vaults, and Research Canvas.
   * Shows expand sidebar toggle (when collapsed), Back-to-Home arrow, container context on left,
   * and container-specific actions on right — never duplicating the Vidhaan AI brand header on the right.
   */
  const renderWorkspaceRightHeader = ({
    isSidebarOpen,
    onExpandSidebar,
    leftContent,
    rightContent,
  }: {
    isSidebarOpen: boolean;
    onExpandSidebar: () => void;
    leftContent: React.ReactNode;
    rightContent?: React.ReactNode;
  }) => (
    <header className="h-16 border-b border-slate-200 dark:border-[#2c2c2c] px-4 md:px-6 flex items-center justify-between gap-3 bg-white dark:bg-[#1a1a1a] shrink-0">
      <div className="flex items-center gap-2.5 min-w-0">
        {!isSidebarOpen && (
          <button
            onClick={onExpandSidebar}
            className="p-2 hover:bg-slate-100 dark:hover:bg-[#2c2c2c] rounded-lg text-slate-600 dark:text-slate-400 transition-colors cursor-pointer shrink-0"
            title="Expand sidebar"
          >
            <PanelLeft size={18} />
          </button>
        )}
        <button
          onClick={() => setWorkspaceView('dashboard')}
          className="p-2 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-[#2c2c2c] dark:hover:bg-[#3c3c3c] text-slate-700 dark:text-slate-200 transition-colors cursor-pointer shrink-0"
          title="Back to Home"
        >
          <ArrowLeft size={16} />
        </button>
        <div className="min-w-0 flex items-center gap-2">{leftContent}</div>
      </div>

      {rightContent && (
        <div className="flex items-center gap-2 shrink-0">{rightContent}</div>
      )}
    </header>
  );

  const renderDashboardView = () => {
    return (
      <div className="flex-1 flex flex-col h-full bg-[#fdfbf7] dark:bg-[#121212] overflow-y-auto select-text">
        <PWAInstallBanner />
        {/* Top Navigation Bar */}
        <header className="h-16 border-b border-slate-200 dark:border-[#2c2c2c] px-6 flex items-center justify-between bg-white dark:bg-[#1a1a1a] shrink-0">
          {renderBrandHomeButton('md')}

          <div className="flex items-center gap-2.5">
            <button
              onClick={() => setDarkMode(!darkMode)}
              className="p-2 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-[#121212] dark:hover:bg-[#2c2c2c] text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-[#2c2c2c] cursor-pointer"
              title={darkMode ? "Switch to Light Mode" : "Switch to Dark Mode"}
            >
              {darkMode ? <Sun size={14} className="text-amber-500" /> : <Moon size={14} />}
            </button>
            {(user?.is_admin || user?.role === 'admin') && (
              <button
                onClick={() => setWorkspaceView('admin')}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200 dark:border-[#2c2c2c] text-xs font-bold text-[#f57c00] dark:text-[#dfc380] hover:bg-amber-500/10 cursor-pointer"
              >
                <Shield size={13} />
                <span className="hidden sm:inline">Admin</span>
              </button>
            )}
            <button
              onClick={() => setWorkspaceView('profile')}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200 dark:border-[#2c2c2c] text-xs font-bold text-slate-700 dark:text-slate-200 hover:border-[#f57c00] cursor-pointer"
            >
              <User size={13} />
              <span className="hidden sm:inline truncate max-w-[140px]">{user?.email}</span>
            </button>
            <button
              onClick={handleSignOut}
              className="flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-xs font-bold text-slate-500 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/20 cursor-pointer"
              title="Logout"
            >
              <LogOut size={13} />
              <span className="hidden sm:inline">Logout</span>
            </button>
          </div>
        </header>

        {/* Main Home Workspace */}
        <main className="w-full max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-8 py-6 lg:py-8 space-y-6">
          {/* Quick Start Strip */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-white dark:bg-[#1a1a1a] border border-slate-200 dark:border-[#2c2c2c] rounded-2xl p-5 lg:p-6 shadow-2xs">
            <div>
              <div className="flex flex-wrap items-center gap-2.5">
                <h2 className="text-xl font-bold text-[#0f2942] dark:text-[#dfc380]">
                  Home
                </h2>
                <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/25 bg-emerald-500/10 px-2.5 py-0.5 font-mono text-[10px] font-semibold text-emerald-700 dark:text-emerald-400">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                  <span>113 Acts · 5,233 Chunks · Hybrid RRF + Pydantic Live</span>
                </span>
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                Create a new chat, custom vault, or Research Canvas — or manage existing workspaces below.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2.5 shrink-0">
              <button
                onClick={() => user && createThread(user.id, '')}
                className="pressable flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#0f2942] hover:bg-[#1a365d] dark:bg-[#dfc380] dark:text-slate-900 text-white text-xs font-bold shadow-xs cursor-pointer transition-all"
              >
                <Plus size={14} />
                <span>New Chat</span>
              </button>
              <button
                onClick={() => {
                  setShowNewVaultForm(true);
                  setWorkspaceView('vault');
                }}
                className="pressable flex items-center gap-2 px-4 py-2.5 rounded-xl border border-slate-200 dark:border-[#2c2c2c] bg-[#faf8f5] dark:bg-[#121212] hover:border-[#f57c00] text-xs font-bold text-slate-700 dark:text-slate-200 cursor-pointer transition-all"
              >
                <Plus size={14} className="text-[#f57c00]" />
                <span>New Vault</span>
              </button>
              <button
                onClick={() => setShowNewCanvasForm(!showNewCanvasForm)}
                className="pressable flex items-center gap-2 px-4 py-2.5 rounded-xl border border-slate-200 dark:border-[#2c2c2c] bg-[#faf8f5] dark:bg-[#121212] hover:border-[#f57c00] text-xs font-bold text-slate-700 dark:text-slate-200 cursor-pointer transition-all"
              >
                <Plus size={14} className="text-[#f57c00]" />
                <span>New Research Canvas</span>
              </button>
              <button
                onClick={() => setWorkspaceView('archive')}
                className="pressable flex items-center gap-2 px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-[#2c2c2c] bg-[#faf8f5] dark:bg-[#121212] hover:border-[#f57c00] text-xs font-bold text-slate-700 dark:text-slate-200 cursor-pointer transition-all"
                title="Open Archive (Archived Chats, Vaults & Research Canvas)"
              >
                <Archive size={14} className="text-[#f57c00]" />
                <span>Archive</span>
              </button>
            </div>
          </div>

          {showNewCanvasForm && (
            <form onSubmit={handleCreateCanvas} className="p-4 rounded-2xl border border-slate-200 dark:border-[#2c2c2c] bg-white dark:bg-[#1a1a1a] flex flex-wrap items-center gap-2.5 shadow-2xs">
              <Notebook size={15} className="text-[#f57c00] shrink-0" />
              <input
                autoFocus
                type="text"
                required
                value={newCanvasTitle}
                onChange={(e) => setNewCanvasTitle(e.target.value)}
                placeholder="Enter Research Canvas title..."
                className="flex-1 min-w-[220px] px-3 py-2 rounded-xl border border-slate-200 dark:border-[#2c2c2c] bg-[#faf8f5] dark:bg-[#121212] text-xs"
              />
              <button type="submit" className="px-4 py-2 rounded-xl bg-[#0f2942] dark:bg-[#dfc380] dark:text-slate-900 text-white text-xs font-bold cursor-pointer">
                Create &amp; Open
              </button>
              <button type="button" onClick={() => setShowNewCanvasForm(false)} className="px-3 py-2 rounded-xl bg-slate-100 dark:bg-[#2c2c2c] text-xs cursor-pointer">
                Cancel
              </button>
            </form>
          )}

          {/* Three Independent Pillars Grid */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-5 lg:gap-6 items-start" onClick={() => homeMenuKey && setHomeMenuKey(null)}>
            {/* 1. CHATS */}
            <section className="card-lift bg-white dark:bg-[#1a1a1a] border border-slate-200 dark:border-[#2c2c2c] rounded-2xl p-5 flex flex-col space-y-4 shadow-2xs">
              <div className="flex items-center justify-between border-b border-slate-100 dark:border-[#2c2c2c] pb-3">
                <div className="flex items-center gap-2">
                  <MessageSquare size={15} className="text-[#f57c00]" />
                  <h3 className="text-xs font-bold uppercase tracking-wider text-[#0f2942] dark:text-[#dfc380]">
                    Recent Chats ({threads.length})
                  </h3>
                </div>
                <button
                  onClick={() => {
                    if (threads.length > 0 && !activeThreadId) {
                      setActiveThreadId(threads[0].id);
                    }
                    setWorkspaceView('chat');
                  }}
                  className="text-[11px] font-bold text-[#f57c00] hover:underline cursor-pointer flex items-center gap-1"
                >
                  <span>Manage</span>
                  <ArrowRight size={11} />
                </button>
              </div>

              <div className="space-y-2 max-h-[360px] overflow-y-auto pr-1">
                {threads.length === 0 ? (
                  <p className="text-xs text-slate-400 py-6 text-center">
                    No conversations yet. Click &quot;New Chat&quot; to begin.
                  </p>
                ) : (
                  threads.slice(0, 12).map((t) => {
                    const menuId = `thread-${t.id}`;
                    const isRenaming = renamingItem?.kind === 'thread' && renamingItem.id === t.id;
                    return (
                      <div key={t.id} className="relative rounded-xl border border-slate-150 dark:border-[#2c2c2c] bg-[#faf8f5] dark:bg-[#121212] hover:border-[#f57c00] transition-colors flex items-center justify-between gap-2 p-2.5 group">
                        {isRenaming ? (
                          <form onSubmit={handleRenameSubmit} className="flex-1 flex items-center gap-1.5">
                            <input
                              autoFocus
                              type="text"
                              value={renamingItem.value}
                              onChange={(e) => setRenamingItem({ ...renamingItem, value: e.target.value })}
                              className="flex-1 min-w-0 px-2 py-1 rounded border border-[#f57c00] bg-white dark:bg-[#1a1a1a] text-xs"
                            />
                            <button type="submit" className="px-2 py-1 rounded bg-[#f57c00] text-white text-[10px] font-bold cursor-pointer">Save</button>
                            <button type="button" onClick={() => setRenamingItem(null)} className="px-2 py-1 rounded bg-slate-200 dark:bg-[#2c2c2c] text-[10px] cursor-pointer">✕</button>
                          </form>
                        ) : (
                          <>
                            <button
                              onClick={() => {
                                setActiveThreadId(t.id);
                                setWorkspaceView('chat');
                              }}
                              className="flex-1 min-w-0 text-left cursor-pointer"
                            >
                              <div className="text-xs font-semibold text-slate-800 dark:text-slate-200 truncate group-hover:text-[#f57c00]">
                                {t.is_pinned && <Pin size={10} className="inline mr-1 text-amber-500 fill-amber-500" />}
                                {t.title || 'Untitled Research'}
                              </div>
                              <div className="text-[10px] text-slate-400 font-mono mt-0.5">
                                {new Date(t.created_at).toLocaleDateString()}
                              </div>
                            </button>
                            <button
                              onClick={(e) => {
                                e.stopPropagation();
                                setHomeMenuKey(homeMenuKey === menuId ? null : menuId);
                              }}
                              className="p-1.5 rounded-lg text-slate-400 hover:text-[#0f2942] dark:hover:text-white hover:bg-slate-200/60 dark:hover:bg-[#2c2c2c] cursor-pointer shrink-0"
                              title="Actions"
                            >
                              <MoreVertical size={14} />
                            </button>
                          </>
                        )}

                        {homeMenuKey === menuId && (
                          <div
                            onClick={(e) => e.stopPropagation()}
                            className="absolute right-2 top-10 z-40 w-40 rounded-xl border border-slate-200 dark:border-[#2c2c2c] bg-white dark:bg-[#1a1a1a] shadow-xl py-1 text-xs"
                          >
                            <button
                              onClick={() => {
                                setHomeMenuKey(null);
                                setRenamingItem({ kind: 'thread', id: t.id, value: t.title || '' });
                              }}
                              className="w-full px-3 py-1.5 text-left hover:bg-slate-100 dark:hover:bg-[#2c2c2c] flex items-center gap-2 cursor-pointer"
                            >
                              <Pencil size={12} />
                              <span>Rename</span>
                            </button>
                            <button
                              onClick={() => handleToggleArchive('thread', t.id)}
                              className="w-full px-3 py-1.5 text-left hover:bg-slate-100 dark:hover:bg-[#2c2c2c] flex items-center gap-2 cursor-pointer"
                            >
                              <Archive size={12} />
                              <span>Move to Archive</span>
                            </button>
                            <button
                              onClick={() => handleDeleteHomeItem('thread', t.id)}
                              className="w-full px-3 py-1.5 text-left text-red-600 hover:bg-red-50 dark:hover:bg-red-950/20 flex items-center gap-2 cursor-pointer"
                            >
                              <Trash2 size={12} />
                              <span>Delete</span>
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            </section>

            {/* 2. CUSTOM VAULTS */}
            <section className="card-lift bg-white dark:bg-[#1a1a1a] border border-slate-200 dark:border-[#2c2c2c] rounded-2xl p-5 flex flex-col space-y-4 shadow-2xs">
              <div className="flex items-center justify-between border-b border-slate-100 dark:border-[#2c2c2c] pb-3">
                <div className="flex items-center gap-2">
                  <FolderOpen size={15} className="text-[#f57c00]" />
                  <h3 className="text-xs font-bold uppercase tracking-wider text-[#0f2942] dark:text-[#dfc380]">
                    Custom Vaults ({kbs.length})
                  </h3>
                </div>
                <button
                  onClick={() => setWorkspaceView('vault')}
                  className="text-[11px] font-bold text-[#f57c00] hover:underline cursor-pointer flex items-center gap-1"
                >
                  <span>Manage</span>
                  <ArrowRight size={11} />
                </button>
              </div>

              <div className="space-y-2 max-h-[360px] overflow-y-auto pr-1">
                {kbs.length === 0 ? (
                  <p className="text-xs text-slate-400 py-6 text-center">
                    No knowledge vaults yet. Upload PDFs, DOCX, or TXT files to query them in chat.
                  </p>
                ) : (
                  kbs.map((kb) => {
                    const menuId = `vault-${kb.id}`;
                    const isRenaming = renamingItem?.kind === 'vault' && renamingItem.id === kb.id;
                    return (
                      <div key={kb.id} className="relative rounded-xl border border-slate-150 dark:border-[#2c2c2c] bg-[#faf8f5] dark:bg-[#121212] hover:border-[#f57c00] transition-colors flex items-center justify-between gap-2 p-2.5 group">
                        {isRenaming ? (
                          <form onSubmit={handleRenameSubmit} className="flex-1 flex items-center gap-1.5">
                            <input
                              autoFocus
                              type="text"
                              value={renamingItem.value}
                              onChange={(e) => setRenamingItem({ ...renamingItem, value: e.target.value })}
                              className="flex-1 min-w-0 px-2 py-1 rounded border border-[#f57c00] bg-white dark:bg-[#1a1a1a] text-xs"
                            />
                            <button type="submit" className="px-2 py-1 rounded bg-[#f57c00] text-white text-[10px] font-bold cursor-pointer">Save</button>
                            <button type="button" onClick={() => setRenamingItem(null)} className="px-2 py-1 rounded bg-slate-200 dark:bg-[#2c2c2c] text-[10px] cursor-pointer">✕</button>
                          </form>
                        ) : (
                          <>
                            <button
                              onClick={() => {
                                setActiveKbId(kb.id);
                                setWorkspaceView('vault');
                              }}
                              className="flex-1 min-w-0 text-left cursor-pointer"
                            >
                              <div className="text-xs font-semibold text-slate-800 dark:text-slate-200 truncate group-hover:text-[#f57c00]">
                                {kb.name}
                              </div>
                              <div className="text-[10px] text-slate-400 font-mono mt-0.5 flex items-center gap-2">
                                <span>{kb.documents?.length || 0} file(s)</span>
                                <span className={kb.status === 'ready' ? 'text-emerald-600' : 'text-amber-500'}>
                                  • {kb.status}
                                </span>
                              </div>
                            </button>
                            <button
                              onClick={(e) => {
                                e.stopPropagation();
                                setHomeMenuKey(homeMenuKey === menuId ? null : menuId);
                              }}
                              className="p-1.5 rounded-lg text-slate-400 hover:text-[#0f2942] dark:hover:text-white hover:bg-slate-200/60 dark:hover:bg-[#2c2c2c] cursor-pointer shrink-0"
                              title="Actions"
                            >
                              <MoreVertical size={14} />
                            </button>
                          </>
                        )}

                        {homeMenuKey === menuId && (
                          <div
                            onClick={(e) => e.stopPropagation()}
                            className="absolute right-2 top-10 z-40 w-40 rounded-xl border border-slate-200 dark:border-[#2c2c2c] bg-white dark:bg-[#1a1a1a] shadow-xl py-1 text-xs"
                          >
                            <button
                              onClick={() => {
                                setHomeMenuKey(null);
                                setRenamingItem({ kind: 'vault', id: kb.id, value: kb.name || '' });
                              }}
                              className="w-full px-3 py-1.5 text-left hover:bg-slate-100 dark:hover:bg-[#2c2c2c] flex items-center gap-2 cursor-pointer"
                            >
                              <Pencil size={12} />
                              <span>Rename</span>
                            </button>
                            <button
                              onClick={() => handleToggleArchive('vault', kb.id)}
                              className="w-full px-3 py-1.5 text-left hover:bg-slate-100 dark:hover:bg-[#2c2c2c] flex items-center gap-2 cursor-pointer"
                            >
                              <Archive size={12} />
                              <span>Move to Archive</span>
                            </button>
                            <button
                              onClick={() => handleDeleteHomeItem('vault', kb.id)}
                              className="w-full px-3 py-1.5 text-left text-red-600 hover:bg-red-50 dark:hover:bg-red-950/20 flex items-center gap-2 cursor-pointer"
                            >
                              <Trash2 size={12} />
                              <span>Delete</span>
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            </section>

            {/* 3. RESEARCH CANVAS */}
            <section className="card-lift bg-white dark:bg-[#1a1a1a] border border-slate-200 dark:border-[#2c2c2c] rounded-2xl p-5 flex flex-col space-y-4 shadow-2xs">
              <div className="flex items-center justify-between border-b border-slate-100 dark:border-[#2c2c2c] pb-3">
                <div className="flex items-center gap-2">
                  <Notebook size={15} className="text-[#f57c00]" />
                  <h3 className="text-xs font-bold uppercase tracking-wider text-[#0f2942] dark:text-[#dfc380]">
                    Research Canvas ({canvases.length})
                  </h3>
                </div>
                <button
                  onClick={() => setWorkspaceView('notebook')}
                  className="text-[11px] font-bold text-[#f57c00] hover:underline cursor-pointer flex items-center gap-1"
                >
                  <span>Manage</span>
                  <ArrowRight size={11} />
                </button>
              </div>

              <div className="space-y-2 max-h-[360px] overflow-y-auto pr-1">
                {canvases.length === 0 ? (
                  <p className="text-xs text-slate-400 py-6 text-center">
                    Create a Research Canvas to collect pinned chat responses, citations, and notes for each case or topic.
                  </p>
                ) : (
                  canvases.map((cv) => {
                    const menuId = `canvas-${cv.id}`;
                    const isRenaming = renamingItem?.kind === 'canvas' && renamingItem.id === cv.id;
                    return (
                      <div key={cv.id} className="relative rounded-xl border border-slate-150 dark:border-[#2c2c2c] bg-[#faf8f5] dark:bg-[#121212] hover:border-[#f57c00] transition-colors flex items-center justify-between gap-2 p-2.5 group">
                        {isRenaming ? (
                          <form onSubmit={handleRenameSubmit} className="flex-1 flex items-center gap-1.5">
                            <input
                              autoFocus
                              type="text"
                              value={renamingItem.value}
                              onChange={(e) => setRenamingItem({ ...renamingItem, value: e.target.value })}
                              className="flex-1 min-w-0 px-2 py-1 rounded border border-[#f57c00] bg-white dark:bg-[#1a1a1a] text-xs"
                            />
                            <button type="submit" className="px-2 py-1 rounded bg-[#f57c00] text-white text-[10px] font-bold cursor-pointer">Save</button>
                            <button type="button" onClick={() => setRenamingItem(null)} className="px-2 py-1 rounded bg-slate-200 dark:bg-[#2c2c2c] text-[10px] cursor-pointer">✕</button>
                          </form>
                        ) : (
                          <>
                            <button
                              onClick={() => {
                                handleSelectCanvas(cv.id);
                                setWorkspaceView('notebook');
                              }}
                              className="flex-1 min-w-0 text-left cursor-pointer"
                            >
                              <div className="text-xs font-semibold text-slate-800 dark:text-slate-200 truncate group-hover:text-[#f57c00]">
                                {cv.title}
                              </div>
                              <div className="text-[10px] text-slate-400 font-mono mt-0.5 flex items-center gap-2">
                                <span>{cv.clip_count} clip(s)</span>
                                <span>• {new Date(cv.updated_at).toLocaleDateString()}</span>
                              </div>
                            </button>
                            <button
                              onClick={(e) => {
                                e.stopPropagation();
                                setHomeMenuKey(homeMenuKey === menuId ? null : menuId);
                              }}
                              className="p-1.5 rounded-lg text-slate-400 hover:text-[#0f2942] dark:hover:text-white hover:bg-slate-200/60 dark:hover:bg-[#2c2c2c] cursor-pointer shrink-0"
                              title="Actions"
                            >
                              <MoreVertical size={14} />
                            </button>
                          </>
                        )}

                        {homeMenuKey === menuId && (
                          <div
                            onClick={(e) => e.stopPropagation()}
                            className="absolute right-2 top-10 z-40 w-40 rounded-xl border border-slate-200 dark:border-[#2c2c2c] bg-white dark:bg-[#1a1a1a] shadow-xl py-1 text-xs"
                          >
                            <button
                              onClick={() => {
                                setHomeMenuKey(null);
                                setRenamingItem({ kind: 'canvas', id: cv.id, value: cv.title || '' });
                              }}
                              className="w-full px-3 py-1.5 text-left hover:bg-slate-100 dark:hover:bg-[#2c2c2c] flex items-center gap-2 cursor-pointer"
                            >
                              <Pencil size={12} />
                              <span>Rename</span>
                            </button>
                            <button
                              onClick={() => handleToggleArchive('canvas', cv.id)}
                              className="w-full px-3 py-1.5 text-left hover:bg-slate-100 dark:hover:bg-[#2c2c2c] flex items-center gap-2 cursor-pointer"
                            >
                              <Archive size={12} />
                              <span>Move to Archive</span>
                            </button>
                            <button
                              onClick={() => handleDeleteHomeItem('canvas', cv.id)}
                              className="w-full px-3 py-1.5 text-left text-red-600 hover:bg-red-50 dark:hover:bg-red-950/20 flex items-center gap-2 cursor-pointer"
                            >
                              <Trash2 size={12} />
                              <span>Delete</span>
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            </section>
          </div>
        </main>
      </div>
    );
  };

  const renderArchiveView = () => {
    const totalArchived =
      archivedData.threads.length + archivedData.vaults.length + archivedData.canvases.length;

    return (
      <div className="flex-1 flex flex-col h-full bg-[#fdfbf7] dark:bg-[#121212] overflow-y-auto select-text">
        <header className="h-16 border-b border-slate-200 dark:border-[#2c2c2c] px-4 md:px-6 flex items-center justify-between gap-3 bg-white dark:bg-[#1a1a1a] shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            {renderBrandHomeButton('sm')}
            <span className="text-slate-300 dark:text-[#2c2c2c] hidden sm:inline">|</span>
            <button
              onClick={() => setWorkspaceView('dashboard')}
              className="p-2 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-[#2c2c2c] dark:hover:bg-[#3c3c3c] text-slate-700 dark:text-slate-200 transition-colors cursor-pointer shrink-0"
              title="Back to Home"
            >
              <ArrowLeft size={16} />
            </button>
            <div className="min-w-0">
              <h2 className="text-sm font-bold text-[#0f2942] dark:text-[#dfc380] flex items-center gap-2 truncate">
                <Archive size={15} className="text-[#f57c00] shrink-0" />
                <span>Archive ({totalArchived})</span>
              </h2>
              <p className="text-[10px] text-slate-400 font-mono truncate hidden sm:block">
                Archived Chats, Custom Vaults &amp; Research Canvas • Auto-deleted after 30 days
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 text-xs font-bold shrink-0">
            {([
              { id: 'all', label: 'All' },
              { id: 'threads', label: `Chats (${archivedData.threads.length})` },
              { id: 'vaults', label: `Vaults (${archivedData.vaults.length})` },
              { id: 'canvases', label: `Research Canvas (${archivedData.canvases.length})` },
            ] as const).map((tab) => (
              <button
                key={tab.id}
                onClick={() => setArchiveTab(tab.id)}
                className={`px-3 py-1.5 rounded-lg cursor-pointer transition-colors ${
                  archiveTab === tab.id
                    ? 'bg-[#0f2942] text-white dark:bg-[#dfc380] dark:text-slate-900'
                    : 'bg-slate-100 dark:bg-[#121212] text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-[#2c2c2c]'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </header>

        <main className="max-w-5xl w-full mx-auto px-6 py-8 space-y-6">
          {totalArchived === 0 ? (
            <div className="bg-white dark:bg-[#1a1a1a] border border-slate-200 dark:border-[#2c2c2c] rounded-2xl p-12 text-center text-xs text-slate-400">
              Archive is empty. Use the three-dot menu on any item in Home to move it here.
            </div>
          ) : (
            <div className="space-y-6">
              {(archiveTab === 'all' || archiveTab === 'threads') && archivedData.threads.length > 0 && (
                <section className="bg-white dark:bg-[#1a1a1a] border border-slate-200 dark:border-[#2c2c2c] rounded-2xl p-5 space-y-3">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-[#0f2942] dark:text-[#dfc380] flex items-center gap-2">
                    <MessageSquare size={14} className="text-[#f57c00]" />
                    <span>Archived Chats</span>
                  </h3>
                  <div className="space-y-2">
                    {archivedData.threads.map((t) => (
                      <div key={t.id} className="p-3 rounded-xl border border-slate-150 dark:border-[#2c2c2c] bg-[#faf8f5] dark:bg-[#121212] flex items-center justify-between gap-3">
                        <div className="min-w-0">
                          <div className="text-xs font-semibold text-slate-800 dark:text-slate-200 truncate">{t.title || 'Untitled Research'}</div>
                          <div className="text-[10px] text-slate-400 font-mono">{new Date(t.created_at).toLocaleDateString()} • Auto-deletes in {t.days_remaining ?? 30}d</div>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            onClick={() => handleToggleArchive('thread', t.id)}
                            className="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-[#2c2c2c] text-[11px] font-bold hover:border-[#f57c00] flex items-center gap-1 cursor-pointer"
                          >
                            <RotateCcw size={11} />
                            <span>Restore</span>
                          </button>
                          <button
                            onClick={() => handleDeleteHomeItem('thread', t.id)}
                            className="p-1.5 rounded-lg text-slate-400 hover:text-red-500 cursor-pointer"
                            title="Delete permanently"
                          >
                            <Trash2 size={13} />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </section>
              )}

              {(archiveTab === 'all' || archiveTab === 'vaults') && archivedData.vaults.length > 0 && (
                <section className="bg-white dark:bg-[#1a1a1a] border border-slate-200 dark:border-[#2c2c2c] rounded-2xl p-5 space-y-3">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-[#0f2942] dark:text-[#dfc380] flex items-center gap-2">
                    <FolderOpen size={14} className="text-[#f57c00]" />
                    <span>Archived Custom Vaults</span>
                  </h3>
                  <div className="space-y-2">
                    {archivedData.vaults.map((v) => (
                      <div key={v.id} className="p-3 rounded-xl border border-slate-150 dark:border-[#2c2c2c] bg-[#faf8f5] dark:bg-[#121212] flex items-center justify-between gap-3">
                        <div className="min-w-0">
                          <div className="text-xs font-semibold text-slate-800 dark:text-slate-200 truncate">{v.name}</div>
                          <div className="text-[10px] text-slate-400 font-mono">{v.documents_count || 0} file(s) • {v.status} • Auto-deletes in {v.days_remaining ?? 30}d</div>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            onClick={() => handleToggleArchive('vault', v.id)}
                            className="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-[#2c2c2c] text-[11px] font-bold hover:border-[#f57c00] flex items-center gap-1 cursor-pointer"
                          >
                            <RotateCcw size={11} />
                            <span>Restore</span>
                          </button>
                          <button
                            onClick={() => handleDeleteHomeItem('vault', v.id)}
                            className="p-1.5 rounded-lg text-slate-400 hover:text-red-500 cursor-pointer"
                            title="Delete permanently"
                          >
                            <Trash2 size={13} />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </section>
              )}

              {(archiveTab === 'all' || archiveTab === 'canvases') && archivedData.canvases.length > 0 && (
                <section className="bg-white dark:bg-[#1a1a1a] border border-slate-200 dark:border-[#2c2c2c] rounded-2xl p-5 space-y-3">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-[#0f2942] dark:text-[#dfc380] flex items-center gap-2">
                    <Notebook size={14} className="text-[#f57c00]" />
                    <span>Archived Research Canvas</span>
                  </h3>
                  <div className="space-y-2">
                    {archivedData.canvases.map((cv) => (
                      <div key={cv.id} className="p-3 rounded-xl border border-slate-150 dark:border-[#2c2c2c] bg-[#faf8f5] dark:bg-[#121212] flex items-center justify-between gap-3">
                        <div className="min-w-0">
                          <div className="text-xs font-semibold text-slate-800 dark:text-slate-200 truncate">{cv.title}</div>
                          <div className="text-[10px] text-slate-400 font-mono">{cv.clip_count} clip(s) • Auto-deletes in {cv.days_remaining ?? 30}d</div>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            onClick={() => handleToggleArchive('canvas', cv.id)}
                            className="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-[#2c2c2c] text-[11px] font-bold hover:border-[#f57c00] flex items-center gap-1 cursor-pointer"
                          >
                            <RotateCcw size={11} />
                            <span>Restore</span>
                          </button>
                          <button
                            onClick={() => handleDeleteHomeItem('canvas', cv.id)}
                            className="p-1.5 rounded-lg text-slate-400 hover:text-red-500 cursor-pointer"
                            title="Delete permanently"
                          >
                            <Trash2 size={13} />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </section>
              )}
            </div>
          )}
        </main>
      </div>
    );
  };

  // --- RENDER DUAL PERSISTENT WORKSPACE ---
  const activeChat = threads.find((t) => t.id === activeThreadId);

  return (
    <div className={`workspace-shell flex flex-row h-screen w-screen overflow-hidden bg-[#fdfbf7] dark:bg-[#121212] text-slate-800 dark:text-slate-100 fixed inset-0 ${darkMode ? 'dark' : ''}`}>

      {/* ================================================================= */}
      {/* 1. LEFT SIDEBAR: CHAT THREADS (ONLY IN CHAT VIEW)                 */}
      {/* ================================================================= */}
      {workspaceView === 'chat' &&
        renderWorkspaceSidebar({
          isOpen: sidebarOpen,
          onClose: () => setSidebarOpen(false),
          primaryLabel: 'New Chat',
          onPrimaryClick: () => user && createThread(user.id, ''),
          body: (
            <div className="px-2.5 py-2 space-y-1">
              {threads.some((t) => t.is_pinned) && (
                <div className="mb-4">
                  <div className="text-[9px] uppercase text-slate-400 font-bold tracking-widest pl-3 py-1.5 font-mono shrink-0 flex items-center gap-1.5 select-none">
                    <Pin size={10} className="text-amber-500 fill-amber-500" />
                    <span>Pinned Conversations</span>
                  </div>
                  <div className="space-y-1">
                    {threads
                      .filter((t) => t.is_pinned)
                      .map((t) => renderThreadItem(t))}
                  </div>
                </div>
              )}

              <div>
                <div className="text-[9px] uppercase text-slate-400 font-bold tracking-widest pl-3 py-1.5 font-mono shrink-0 select-none">
                  Recent Research Logs
                </div>
                <div className="space-y-1">
                  {threads
                    .filter((t) => !t.is_pinned)
                    .map((t) => renderThreadItem(t))}
                </div>
              </div>
            </div>
          ),
        })}

      {/* Pin Confirmation Toast */}
      {pinToast && (
        <div className="fixed bottom-24 right-6 z-50 px-3.5 py-2 rounded-xl bg-[#0f2942] dark:bg-[#dfc380] text-white dark:text-slate-900 text-xs font-bold shadow-lg flex items-center gap-2 animate-fade-in">
          <Pin size={12} />
          <span>{pinToast}</span>
        </div>
      )}

      {/* ================================================================= */}
      {/* 2. CENTRAL WORKSPACE BOARD                                        */}
      {/* ================================================================= */}
      {workspaceView === 'dashboard' ? (
        renderDashboardView()
      ) : workspaceView === 'profile' ? (
        renderProfileView()
      ) : workspaceView === 'vault' ? (
        renderVaultView()
      ) : workspaceView === 'notebook' ? (
        renderNotebookView()
      ) : workspaceView === 'archive' ? (
        renderArchiveView()
      ) : workspaceView === 'admin' ? (
        <AdminDashboard
          user={user}
          onBack={() => setWorkspaceView('dashboard')}
          apiBaseUrl={API_BASE_URL}
          brandSlot={renderBrandHomeButton('sm')}
        />
      ) : (
        <div className="flex-1 flex h-full relative z-10 overflow-hidden bg-[#fdfbf7] dark:bg-[#121212]">
        <div className="flex-1 flex flex-col h-full min-w-0 overflow-hidden">
        <PWAInstallBanner />

        {/* Chat Header */}
        {renderWorkspaceRightHeader({
          isSidebarOpen: sidebarOpen,
          onExpandSidebar: () => setSidebarOpen(true),
          leftContent: (
            <h2 className="text-sm font-bold text-[#0f2942] dark:text-[#dfc380] truncate font-sans">
              {activeChat ? (activeChat.title || 'New Chat') : 'New Chat'}
            </h2>
          ),
          rightContent: (
            <>
              <button
                onClick={() => setCanvasPanelOpen(!canvasPanelOpen)}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-bold cursor-pointer transition-colors ${
                  canvasPanelOpen
                    ? 'bg-[#f57c00] border-[#f57c00] text-white'
                    : 'border-slate-200 dark:border-[#2c2c2c] text-slate-700 dark:text-slate-300 hover:border-[#f57c00]'
                }`}
                title="Open Research Canvas side-by-side while chatting"
              >
                <Notebook size={13} />
                <span className="hidden sm:inline">Research Canvas</span>
                {canvasClips.length > 0 && (
                  <span className={`px-1.5 py-0.2 rounded-full text-[10px] font-mono ${canvasPanelOpen ? 'bg-white/20 text-white' : 'bg-amber-500/15 text-[#f57c00]'}`}>
                    {canvasClips.length}
                  </span>
                )}
              </button>

              <button
                onClick={() => (window as any).triggerPWAInstall?.()}
                className="flex items-center gap-1.5 px-3 py-1.5 border border-slate-200 dark:border-[#2c2c2c] hover:border-slate-850 dark:hover:border-slate-400 text-slate-650 dark:text-slate-350 hover:text-slate-900 rounded-lg transition-colors cursor-pointer text-xs font-bold shrink-0"
                title="Install Vidhaan AI App"
              >
                <Download size={14} />
                <span className="hidden sm:inline">Install App</span>
              </button>
            </>
          ),
        })}

        {/* Primary Research Bubble Log */}
        <div ref={scrollContainerRef} className="flex-1 overflow-y-auto px-4 sm:px-6 py-6 sm:py-8 space-y-6 scroll-smooth">
          {messages.length === 0 ? (
            <div className="max-w-5xl mx-auto text-center py-12 flex flex-col items-center justify-center animate-slide-in">
              <div className="bg-amber-500/10 p-5 rounded-full text-[#f57c00] mb-5">
                <Scale size={42} className="stroke-[1.5]" />
              </div>
              <h2 className="text-2xl font-semibold font-bold text-[#0f2942] mb-3">
                Vidhaan AI
              </h2>
              <p className="text-xs text-slate-500 max-w-md leading-relaxed mb-6 font-sans font-medium">
                Enter legal inquiries in the command prompt. The workbench queries the hybrid Reciprocal Rank Fusion index, parses relevant document matches, and outputs pristine structured solutions.
              </p>

              {/* Technical Specifications Panel */}
              <div className="bg-white border border-slate-200 rounded-xl p-4.5 mb-6 w-full max-w-lg text-left text-xs shadow-2xs">
                <span className="font-bold text-[#0f2942] uppercase font-mono text-[9px] tracking-widest block mb-2.5 border-b pb-1.5 border-slate-100">
                  Core AI Architecture & Specifications
                </span>
                <div className="space-y-2 font-sans font-medium text-slate-600">
                  <div className="flex justify-between items-center py-0.5">
                    <span className="text-slate-400">Primary Inference LLM:</span>
                    <span className="font-bold text-[#0f2942]">openai/gpt-oss-120b</span>
                  </div>
                  <div className="flex justify-between items-center py-0.5">
                    <span className="text-slate-400">High-Fidelity Fallback:</span>
                    <span className="font-bold text-[#0f2942]">gemini-2.5-flash</span>
                  </div>
                  <div className="flex justify-between items-center py-0.5">
                    <span className="text-slate-400">Dense Embedding Model:</span>
                    <span className="font-bold text-[#0f2942]">gemini-embedding-2 (768 Dimensions)</span>
                  </div>
                  <div className="flex justify-between items-center py-0.5">
                    <span className="text-slate-400">Sparse Index Engine:</span>
                    <span className="font-bold text-[#0f2942]">PostgreSQL FTS (ts_rank)</span>
                  </div>
                  <div className="flex justify-between items-center py-0.5">
                    <span className="text-slate-400">Hybrid Search Fusion:</span>
                    <span className="font-bold text-[#0f2942]">Reciprocal Rank Fusion (RRF)</span>
                  </div>
                </div>
              </div>
              
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 w-full max-w-lg">
                <div 
                  onClick={() => setInput("What is indemnity under Section 124 of the Indian Contract Act?")}
                  className="p-4 bg-white dark:bg-[#1a1a1a] border border-slate-200 dark:border-[#2c2c2c] hover:border-slate-800 dark:hover:border-slate-400 text-left text-xs text-slate-500 dark:text-slate-400 cursor-pointer hover:bg-slate-50 dark:hover:bg-[#222222] transition-all group shadow-xs"
                >
                  <span className="font-bold text-slate-850 dark:text-slate-200 block mb-1 group-hover:text-slate-950 dark:group-hover:text-white uppercase font-mono text-[10px] tracking-wider">Section 124 Indemnity</span>
                  Finds the statutory rules surrounding definitions and cases.
                </div>
                <div 
                  onClick={() => setInput("Does the Constitution of India secure Equality under Article 14?")}
                  className="p-4 bg-white dark:bg-[#1a1a1a] border border-slate-200 dark:border-[#2c2c2c] hover:border-slate-800 dark:hover:border-slate-400 text-left text-xs text-slate-500 dark:text-slate-400 cursor-pointer hover:bg-slate-50 dark:hover:bg-[#222222] transition-all group shadow-xs"
                >
                  <span className="font-bold text-slate-850 dark:text-slate-200 block mb-1 group-hover:text-slate-950 dark:group-hover:text-white uppercase font-mono text-[10px] tracking-wider">Article 14 Equality</span>
                  Queries constitutional values and scope from the vector database.
                </div>
              </div>
            </div>
          ) : (
            <div className="max-w-5xl mx-auto space-y-6">
              {messages.map((msg, index) => {
                const isUser = msg.role === 'user';
                return (
                  <div
                    key={index}
                    className={`flex flex-col ${
                      isUser ? 'items-end' : 'items-start'
                    } animate-slide-in`}
                  >
                    {/* Message Bubble */}
                    <div
                      className={`w-full max-w-[95%] sm:max-w-5xl p-4 sm:p-5 rounded-2xl ${
                        isUser
                          ? 'bg-[#eae6d8] dark:bg-[#252525] text-[#0f2942] dark:text-slate-100 rounded-tr-none border border-[#e0daca] dark:border-[#333333]'
                          : 'bg-white dark:bg-[#1a1a1a] text-slate-800 dark:text-slate-100 rounded-tl-none border border-slate-200 dark:border-[#2c2c2c] shadow-xs'
                      }`}
                    >
                      {/* Avatar header inside bubble */}
                      <div className="flex items-center justify-between mb-2 pb-1.5 border-b border-slate-100 dark:border-[#2c2c2c] select-none text-[9px] font-mono tracking-widest font-bold text-slate-400">
                        <div className="flex items-center gap-2">
                          {isUser ? (
                            <>
                              <span>RESEARCH QUERY COMMAND</span>
                            </>
                          ) : (
                            <>
                              <Sparkles size={11} className="text-[#f57c00]" />
                              <span className="text-[#0f2942] dark:text-[#dfc380]">VIDHAAN AI RESPONSE</span>
                              <span className={`px-1.5 py-0.5 rounded text-[8px] tracking-normal font-sans uppercase font-bold shrink-0 ${
                                msg.searchMeta?.grounding_mode === 'strict_rag' || msg.searchMeta?.grounding_mode === 'vault_and_rag' || msg.searchMeta?.grounding_mode === 'vault_only' || (msg.sources && msg.sources.length > 0)
                                  ? 'bg-[#f57c00]/15 text-[#f57c00]' 
                                  : 'bg-slate-100 dark:bg-[#1a1a1a] text-slate-500 dark:text-slate-400'
                              }`} title={msg.searchMeta?.grounding_reason || ''}>
                                {msg.searchMeta?.grounding_mode === 'vault_and_rag'
                                  ? 'Verified Vault + RAG'
                                  : msg.searchMeta?.grounding_mode === 'vault_only'
                                    ? 'Verified Vault'
                                    : msg.searchMeta?.grounding_mode === 'strict_rag' || (msg.sources && msg.sources.length > 0)
                                      ? 'Verified RAG'
                                      : 'LLM Fallback'}
                              </span>
                            </>
                          )}
                        </div>
                        
                        {/* Message Actions: Pin to Any Research Canvas + Copy */}
                        <div className="flex items-center gap-2 relative">
                          {!isUser && msg.content && (
                            <div className="relative">
                              <button
                                onClick={() => {
                                  const pickerId = `msg-${index}`;
                                  setPinPickerKey(pinPickerKey === pickerId ? null : pickerId);
                                }}
                                className={`hover:text-[#f57c00] transition-colors px-1.5 py-0.5 rounded cursor-pointer flex items-center gap-1 select-none text-[10px] font-mono ${
                                  pinnedMessageIndices.has(index) ? 'text-amber-500 font-bold' : 'text-slate-400'
                                }`}
                                title="Pin this response to any Research Canvas"
                              >
                                <Pin size={10} className={pinnedMessageIndices.has(index) ? 'fill-amber-500 stroke-[2]' : 'stroke-[2]'} />
                                <span>{pinnedMessageIndices.has(index) ? 'Pinned' : 'Pin'}</span>
                              </button>

                              {pinPickerKey === `msg-${index}` && (
                                <div className="absolute right-0 top-6 z-40 w-60 rounded-xl border border-slate-200 dark:border-[#2c2c2c] bg-white dark:bg-[#1a1a1a] shadow-xl p-2 space-y-1.5 text-left">
                                  <div className="flex items-center justify-between px-1.5 py-1 border-b border-slate-100 dark:border-[#2c2c2c]">
                                    <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 font-mono">
                                      Pin to Canvas
                                    </span>
                                    <button onClick={() => setPinPickerKey(null)} className="text-slate-400 hover:text-slate-700 text-xs cursor-pointer">✕</button>
                                  </div>
                                  <div className="max-h-40 overflow-y-auto space-y-1">
                                    {canvases.map((cv) => (
                                      <button
                                        key={cv.id}
                                        onClick={() => handlePinMessageToCanvas(index, msg, cv.id)}
                                        className="w-full text-left px-2 py-1.5 rounded-lg text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-amber-500/10 hover:text-[#f57c00] flex items-center justify-between cursor-pointer"
                                      >
                                        <span className="truncate">{cv.title}</span>
                                        <span className="text-[9px] text-slate-400 font-mono ml-1 shrink-0">{cv.clip_count}</span>
                                      </button>
                                    ))}
                                  </div>
                                  <div className="pt-1 border-t border-slate-100 dark:border-[#2c2c2c] flex items-center gap-1">
                                    <input
                                      type="text"
                                      value={quickCanvasTitle}
                                      onChange={(e) => setQuickCanvasTitle(e.target.value)}
                                      placeholder="New canvas name..."
                                      className="flex-1 min-w-0 px-2 py-1 rounded border border-slate-200 dark:border-[#2c2c2c] bg-[#faf8f5] dark:bg-[#121212] text-[11px]"
                                    />
                                    <button
                                      onClick={() => handleQuickCreateAndPin((newId) => handlePinMessageToCanvas(index, msg, newId))}
                                      className="px-2 py-1 rounded bg-[#f57c00] text-white text-[10px] font-bold cursor-pointer shrink-0"
                                    >
                                      + Add
                                    </button>
                                  </div>
                                </div>
                              )}
                            </div>
                          )}
                          <button
                            onClick={() => {
                              navigator.clipboard.writeText(msg.content);
                              handleCopyMessage(index);
                            }}
                            className="hover:text-[#f57c00] transition-colors p-0.5 rounded cursor-pointer flex items-center gap-1.5 select-none text-slate-400"
                            title="Copy message content"
                          >
                            {copiedMessageIndex === index ? (
                              <>
                                <Check size={11} className="text-emerald-600 stroke-[2.5]" />
                                <span className="text-emerald-600 font-mono text-[9px] lowercase font-normal">copied!</span>
                              </>
                            ) : (
                              <Copy size={11} className="stroke-[2]" />
                            )}
                          </button>
                        </div>
                      </div>

                      {/* Collapsible 'Thinking' & RAG Context Dropdown */}
                      {!isUser && (
                        <div className="mb-3.5">
                          <details 
                            className="group border border-slate-200/80 rounded-xl bg-slate-50/50 overflow-hidden" 
                            open={index === messages.length - 1 && isStreaming}
                          >
                            <summary className="flex items-center justify-between px-3.5 py-2.5 text-[10px] font-bold text-[#0f2942] bg-slate-50 border-b border-slate-150 cursor-pointer hover:bg-slate-100 select-none font-mono uppercase tracking-wider">
                              <div className="flex items-center gap-2">
                                <Sparkles size={12} className="text-[#f57c00] group-open:animate-spin" />
                                 <span className="hidden sm:inline">Thinking & RAG Retrieval Context</span><span className="inline sm:hidden">RAG Context</span>
                              </div>
                              <span className="text-[9px] text-slate-400 group-open:hidden uppercase font-semibold">Show Context</span>
                              <span className="text-[9px] text-slate-400 hidden group-open:inline uppercase font-semibold">Hide Context</span>
                            </summary>
                            <div className="p-3.5 space-y-3 bg-white border-t border-slate-150">
                              {/* RAG Status Updates */}
                              <div className="space-y-1 bg-slate-50 p-2.5 rounded-lg border border-slate-150">
                                <div className="text-[9px] font-bold text-slate-400 uppercase tracking-widest font-mono">Retrieval Status Logs:</div>
                                {isStreaming && index === messages.length - 1 ? (
                                  <div className="flex items-center gap-2 text-slate-500 font-mono text-[10.5px]">
                                    <span className="w-1.5 h-1.5 rounded-full bg-[#f57c00] animate-ping shrink-0" />
                                    <span>{statusMessage || "Querying database..."}</span>
                                  </div>
                                ) : (
                                  <div className="text-slate-500 font-mono text-[10.5px]">
                                    ✓ Query successfully processed. Local statutory vector nodes matched and re-ranked.
                                  </div>
                                )}
                              </div>

                              {/* Relevant Chunks Picked */}
                              <div className="space-y-2">
                                <div className="text-[9px] font-bold text-slate-400 uppercase tracking-widest font-mono">Relevant Chunks Picked:</div>
                                {msg.sources && msg.sources.length > 0 ? (
                                  <div className="space-y-2.5">
                                    {msg.sources.map((src, sIdx) => {
                                      const filename = src.pdf_name || (src.metadata?.source_file ? src.metadata.source_file.split('/').pop() : "Statute.pdf");
                                      return (
                                        <div key={sIdx} className="p-3 rounded-lg border border-slate-150 bg-[#fdfbf7] text-left">
                                          <div className="flex items-center justify-between mb-1.5">
                                            <span className="font-bold text-[#0f2942] font-mono text-[10.5px] uppercase tracking-wide">
                                              {src.section_title || 'Section'}
                                            </span>
                                            <span className="text-[9px] bg-amber-500/10 text-[#f57c00] px-2 py-0.5 rounded font-mono font-bold tracking-wide">
                                              {filename}
                                            </span>
                                          </div>
                                          {src.snippets && src.snippets.map((snip, snIdx) => (
                                            <p key={snIdx} className="text-slate-500 italic text-[11px] leading-relaxed pl-2 border-l-2 border-[#f57c00]/60 mt-1">
                                              &quot;{snip}&quot;
                                            </p>
                                          ))}
                                        </div>
                                      );
                                    })}
                                  </div>
                                ) : (
                                  <div className="text-[10.5px] text-slate-400 italic">
                                    {augmentedMode ? "No database context records matched this query. Internal LLM parametric memory utilized." : "RAG context disabled (Direct LLM mode active)."}
                                  </div>
                                )}
                              </div>
                            </div>
                          </details>
                        </div>
                      )}

                      {/* Content Area */}
                      {isUser ? (
                        <p className="whitespace-pre-line text-[13.5px] leading-relaxed font-sans font-medium">
                          {msg.content}
                        </p>
                      ) : (
                        <div>
                          <div 
                            className="text-[13.5px] font-sans space-y-1.5"
                            dangerouslySetInnerHTML={{
                              __html: renderFormattedMarkdown(msg.content)
                            }}
                          />
                          
                          {msg.kbUtilization && (
                            <div className="mt-3 p-3 bg-slate-50 dark:bg-[#121212]/50 border border-slate-150 dark:border-[#2c2c2c] rounded-xl flex items-start gap-2.5 max-w-2xl text-[11px] animate-fade-in select-none">
                              {msg.kbUtilization.utilized ? (
                                <div className="bg-emerald-50 dark:bg-emerald-950/20 text-emerald-600 dark:text-emerald-400 p-1.5 rounded-lg shrink-0 flex items-center justify-center">
                                  <ShieldCheck size={14} className="stroke-[2.5]" />
                                </div>
                              ) : (
                                <div className="bg-slate-105 dark:bg-slate-800 text-slate-500 dark:text-slate-400 p-1.5 rounded-lg shrink-0 flex items-center justify-center">
                                  <Info size={14} className="stroke-[2.5]" />
                                </div>
                              )}
                              <div className="flex flex-col text-left space-y-0.5 min-w-0">
                                <span className="text-[9px] uppercase font-bold tracking-widest font-mono text-slate-400">
                                  Custom Vault Ingest
                                </span>
                                <span className="font-bold text-slate-800 dark:text-slate-200">
                                  {msg.kbUtilization.utilized ? "Vault Documents Utilized" : "Vault Documents Evaluated"}
                                </span>
                                <p className="text-slate-500 dark:text-slate-400 leading-relaxed font-sans font-medium">
                                  {msg.kbUtilization.explanation}
                                </p>
                              </div>
                            </div>
                          )}
                          
                          {/* Model & Search Execution Metadata Footer */}
                          {(msg.model || msg.searchMeta) && (
                            <div className="mt-3.5 pt-2 border-t border-slate-100 dark:border-[#2c2c2c] flex flex-wrap items-center justify-between gap-3 text-[9px] text-slate-400 dark:text-slate-500 font-mono select-none">
                              {msg.model && (
                                <div className="flex items-center gap-1">
                                  <Cpu size={10} className="text-[#f57c00]" />
                                  <span>Model: <span className="font-bold text-[#0f2942] dark:text-[#dfc380]">{msg.model}</span></span>
                                </div>
                              )}
                              {msg.searchMeta && (
                                <div className="flex items-center gap-1">
                                  <Sparkles size={10} className="text-[#f57c00]" />
                                  <span>Search: <span className="font-bold text-slate-650 dark:text-slate-350">{msg.searchMeta.type}</span> ({msg.searchMeta.count} chunks in {msg.searchMeta.time_ms}ms)</span>
                                </div>
                              )}
                            </div>
                          )}
                        </div>
                      )}

                      {/* Cited Sources Panel (Hypertexts mapping PDF name) */}
                      {!isUser && msg.sources && msg.sources.length > 0 && (
                        <div className="mt-4 pt-3.5 border-t border-slate-100 dark:border-[#2c2c2c]">
                          <div className="text-[9px] font-bold text-slate-400 uppercase tracking-widest flex items-center gap-1.5 mb-2 font-mono">
                            <BookOpen size={14} className="text-[#f57c00] shrink-0" />
                            <span>Primary Sources & Reference Citations</span>
                          </div>
                          <div className="flex flex-wrap gap-2">
                            {msg.sources.map((src, sIdx) => {
                              const filename = src.pdf_name || (src.metadata?.source_file ? src.metadata.source_file.split('/').pop() : "Statute.pdf") || "Statute.pdf";
                              const snippet = src.snippets && src.snippets.length > 0 ? src.snippets[0] : "";
                              const citationKey = `${src.act_title}-${src.section_title}-${snippet}`;
                              const isPinned = pinnedCitationIds.has(citationKey);
                              
                              const srcPickerId = `src-${index}-${sIdx}`;
                              return (
                                <div key={sIdx} className="relative">
                                  <div className="flex items-center bg-[#fdfbf7] dark:bg-[#121212] border border-slate-200 dark:border-[#2c2c2c] rounded-lg shadow-2xs overflow-hidden">
                                    <button
                                      onClick={() => handleSourceClick(src)}
                                      className="flex items-center gap-1.5 px-3 py-1.5 text-xs text-[#0f2942] dark:text-slate-200 hover:text-[#f57c00] font-bold cursor-pointer hover:bg-slate-50 dark:hover:bg-[#1a1a1a] border-r border-slate-200 dark:border-[#2c2c2c] transition-all"
                                      title="View statute details"
                                    >
                                      <BookOpen size={11} className="text-[#f57c00] shrink-0" />
                                      <span className="font-bold text-slate-800 dark:text-slate-200 hover:text-[#f57c00] transition-colors">{filename.replace(/\.pdf$/i, '')}</span>
                                      <span className="text-[10px] text-slate-400 dark:text-slate-500 font-mono font-medium shrink-0">({src.section_title || 'Section'})</span>
                                      <ExternalLink size={9} className="opacity-65 shrink-0" />
                                    </button>
                                    <button
                                      onClick={() => setPinPickerKey(pinPickerKey === srcPickerId ? null : srcPickerId)}
                                      className={`px-2.5 py-1.5 hover:bg-slate-50 dark:hover:bg-[#1a1a1a] cursor-pointer transition-all flex items-center gap-1 text-[10px] font-bold ${
                                        isPinned ? 'text-amber-500 hover:text-amber-600' : 'text-slate-400 hover:text-slate-650'
                                      }`}
                                      title="Pin citation to any Research Canvas"
                                    >
                                      <Pin size={10} className={isPinned ? 'fill-amber-500 stroke-[2]' : 'stroke-[2]'} />
                                      <span>{isPinned ? 'Pinned' : 'Pin'}</span>
                                    </button>
                                  </div>

                                  {pinPickerKey === srcPickerId && (
                                    <div className="absolute left-0 top-9 z-40 w-60 rounded-xl border border-slate-200 dark:border-[#2c2c2c] bg-white dark:bg-[#1a1a1a] shadow-xl p-2 space-y-1.5 text-left">
                                      <div className="flex items-center justify-between px-1.5 py-1 border-b border-slate-100 dark:border-[#2c2c2c]">
                                        <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 font-mono">
                                          Pin Citation to Canvas
                                        </span>
                                        <button onClick={() => setPinPickerKey(null)} className="text-slate-400 hover:text-slate-700 text-xs cursor-pointer">✕</button>
                                      </div>
                                      <div className="max-h-40 overflow-y-auto space-y-1">
                                        {canvases.map((cv) => (
                                          <button
                                            key={cv.id}
                                            onClick={() => handlePinCitationToCanvas(src, cv.id)}
                                            className="w-full text-left px-2 py-1.5 rounded-lg text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-amber-500/10 hover:text-[#f57c00] flex items-center justify-between cursor-pointer"
                                          >
                                            <span className="truncate">{cv.title}</span>
                                            <span className="text-[9px] text-slate-400 font-mono ml-1 shrink-0">{cv.clip_count}</span>
                                          </button>
                                        ))}
                                      </div>
                                      <div className="pt-1 border-t border-slate-100 dark:border-[#2c2c2c] flex items-center gap-1">
                                        <input
                                          type="text"
                                          value={quickCanvasTitle}
                                          onChange={(e) => setQuickCanvasTitle(e.target.value)}
                                          placeholder="New canvas name..."
                                          className="flex-1 min-w-0 px-2 py-1 rounded border border-slate-200 dark:border-[#2c2c2c] bg-[#faf8f5] dark:bg-[#121212] text-[11px]"
                                        />
                                        <button
                                          onClick={() => handleQuickCreateAndPin((newId) => handlePinCitationToCanvas(src, newId))}
                                          className="px-2 py-1 rounded bg-[#f57c00] text-white text-[10px] font-bold cursor-pointer shrink-0"
                                        >
                                          + Add
                                        </button>
                                      </div>
                                    </div>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      )}

                      {/* Interactive suggested questions rendered ONLY at the bottom of the latest Assistant bubble */}
                      {!isUser && index === messages.length - 1 && !isStreaming && (
                        <div className="mt-4 pt-3.5 border-t border-slate-100 dark:border-[#2c2c2c] flex flex-col gap-2">
                          <div className="text-[9px] font-bold text-slate-400 uppercase tracking-widest font-mono">
                            Suggested Follow-up Inquiries:
                          </div>
                          <div className="flex flex-col gap-1.5">
                            {getSuggestedQuestions(msg.content).map((q, qIdx) => (
                              <button
                                key={qIdx}
                                onClick={() => handleSuggestedQuestionClick(q)}
                                className="text-xs bg-[#fdfbf7] dark:bg-[#121212] hover:bg-amber-500/10 dark:hover:bg-amber-500/5 hover:text-[#f57c00] border border-slate-200 dark:border-[#2c2c2c] hover:border-[#f57c00]/30 px-3.5 py-2 rounded-xl text-slate-700 dark:text-slate-300 transition-all font-medium text-left cursor-pointer active:scale-[0.99] flex items-center justify-between group"
                              >
                                <span>{q}</span>
                                <ArrowRight size={12} className="opacity-0 group-hover:opacity-100 text-[#f57c00] transition-opacity shrink-0 ml-2" />
                              </button>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
              
              {/* RAG Stream Loading Component */}
              {isStreaming && (
                <div className="flex items-center gap-3 p-4 bg-[#0f2942]/5 dark:bg-[#dfc380]/5 border border-[#0f2942]/10 dark:border-[#dfc380]/20 rounded-xl max-w-5xl select-none animate-pulse">
                  <div className="relative flex items-center justify-center">
                    <div className="w-2.5 h-2.5 bg-[#f57c00] dark:bg-[#dfc380] rounded-full animate-pulse-ring shrink-0" />
                  </div>
                  <div>
                    <span className="text-[10px] font-bold text-[#0f2942] dark:text-[#dfc380] tracking-widest uppercase font-mono block">
                      Vidhaan Engine ({selectedKbId !== 'none' ? 'Vault RAG' : augmentedMode ? 'Augmented RAG' : 'Direct LLM'})
                    </span>
                    <span className="text-[11px] text-slate-500 dark:text-slate-400">
                      {statusMessage || 'Processing token streams...'}
                    </span>
                  </div>
                </div>
              )}
            </div>
          )}
          <div ref={chatEndRef} />
        </div>

        {/* central workspace footer with global disclaimer (shadcn/ui ChatFooter) */}
        <ChatFooter
          input={input}
          setInput={setInput}
          onSubmit={handleSendMessage}
          kbs={kbs}
          selectedKbId={selectedKbId}
          setSelectedKbId={setSelectedKbId}
          augmentedMode={augmentedMode}
          setAugmentedMode={setAugmentedMode}
          isStreaming={isStreaming}
          statusMessage={statusMessage}
        />
        </div>

        {/* Side-by-Side Research Canvas Split Pane inside Chat */}
        {canvasPanelOpen && (
          <aside className="fixed inset-y-0 right-0 z-35 w-[88vw] max-w-[440px] md:static md:w-[380px] lg:w-[420px] xl:w-[460px] flex flex-col border-l border-slate-200 dark:border-[#2c2c2c] bg-[#faf8f5] dark:bg-[#0d0d0d] h-full shrink-0 overflow-hidden shadow-2xl md:shadow-none">
            <div className="h-16 px-4 border-b border-slate-200 dark:border-[#2c2c2c] bg-white dark:bg-[#1a1a1a] flex items-center justify-between gap-2 shrink-0">
              <div className="flex items-center gap-2 min-w-0 flex-1">
                <Notebook size={14} className="text-[#f57c00] shrink-0" />
                {canvases.length > 0 ? (
                  <select
                    value={activeCanvasId}
                    onChange={(e) => handleSelectCanvas(e.target.value)}
                    className="flex-1 min-w-0 px-2 py-1 rounded-lg border border-slate-200 dark:border-[#2c2c2c] bg-[#faf8f5] dark:bg-[#121212] text-xs font-bold text-[#0f2942] dark:text-slate-200 truncate cursor-pointer"
                  >
                    {canvases.map((cv) => (
                      <option key={cv.id} value={cv.id}>
                        {cv.title}
                      </option>
                    ))}
                  </select>
                ) : (
                  <span className="text-xs font-bold text-[#0f2942] dark:text-[#dfc380]">Research Canvas</span>
                )}
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  onClick={() => setWorkspaceView('notebook')}
                  className="px-2 py-1 rounded border border-slate-200 dark:border-[#2c2c2c] text-[10px] font-bold hover:border-[#f57c00] cursor-pointer"
                  title="Expand full Research Canvas"
                >
                  Expand
                </button>
                <button
                  onClick={() => setCanvasPanelOpen(false)}
                  className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-white cursor-pointer text-xs font-bold"
                  title="Close side pane"
                >
                  ✕
                </button>
              </div>
            </div>

            {/* Quick Document Editor + Pinned Clips */}
            <div className="flex-1 flex flex-col overflow-hidden p-3 space-y-3">
              <div className="flex items-center justify-between text-[10px] font-mono text-slate-400">
                <span>PINNED CLIPS ({canvasClips.length})</span>
                <div className="flex items-center gap-2">
                  {canvasSavingState !== 'idle' && (
                    <span>{canvasSavingState === 'saving' ? 'Saving...' : 'Saved'}</span>
                  )}
                  <button onClick={handleCopyNotebookDraft} className="text-[#f57c00] hover:underline cursor-pointer font-bold">
                    {notebookCopySuccess ? 'Copied!' : 'Copy'}
                  </button>
                  <button onClick={handleDownloadNotebookDraft} className="text-[#f57c00] hover:underline cursor-pointer font-bold">
                    Export
                  </button>
                </div>
              </div>

              <div className="max-h-56 overflow-y-auto space-y-2 pr-1">
                {canvasClips.length === 0 ? (
                  <div className="p-4 rounded-xl border border-dashed border-slate-200 dark:border-[#2c2c2c] text-center text-[11px] text-slate-400">
                    Click <strong>Pin</strong> on any AI response or citation in the chat to add it here.
                  </div>
                ) : (
                  canvasClips.map((c) => (
                    <div key={c.id} className="p-2.5 rounded-xl border border-slate-200 dark:border-[#2c2c2c] bg-white dark:bg-[#1a1a1a] space-y-1.5 text-left">
                      <div className="flex items-center justify-between gap-1">
                        <span className="text-[10px] font-bold text-[#0f2942] dark:text-[#dfc380] truncate">{c.title}</span>
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            onClick={() => handleInsertClipToCanvas(c)}
                            className="text-[9px] px-1.5 py-0.5 rounded bg-amber-500/10 text-[#f57c00] font-bold cursor-pointer"
                          >
                            + Insert
                          </button>
                          <button
                            onClick={() => handleDeleteCanvasClip(c.id)}
                            className="text-slate-400 hover:text-red-500 cursor-pointer p-0.5"
                          >
                            <Trash2 size={10} />
                          </button>
                        </div>
                      </div>
                      <p className="text-[11px] text-slate-600 dark:text-slate-300 line-clamp-3 leading-snug">
                        {c.content}
                      </p>
                    </div>
                  ))
                )}
              </div>

              <textarea
                value={notebookDraftContent}
                onChange={(e) => handleCanvasContentChange(e.target.value)}
                className="flex-1 w-full bg-white dark:bg-[#1a1a1a] border border-slate-200 dark:border-[#2c2c2c] rounded-xl p-3 text-xs text-slate-800 dark:text-slate-200 font-mono leading-relaxed focus:outline-none focus:ring-1 focus:ring-[#f57c00]/40 resize-none"
                placeholder="Write or insert pinned clips here..."
              />
            </div>
          </aside>
        )}
      </div>
      )}

      {/* ================================================================= */}
      {/* 3. RIGHT DRAWER: STATUTORY CITATION EXPLORER                       */}
      {/* ================================================================= */}
      {/* Right drawer: Statutory Citation Explorer (shadcn/ui Sheet) */}
      <SourceDrawer
        open={sourcesPanelOpen && !!selectedSource}
        onOpenChange={(open) => {
          if (!open) {
            setSourcesPanelOpen(false);
            setSelectedSource(null);
          }
        }}
        source={selectedSource}
      />


      {/* Welcome Disclaimer Modal Pop-up (shadcn/ui Dialog) */}
      <WelcomeModal
        open={showWelcomeModal}
        onOpenChange={setShowWelcomeModal}
        user={user}
        welcomeCheckbox={welcomeCheckbox}
        onCheckboxChange={setWelcomeCheckbox}
        onAccept={() => {
          if (welcomeCheckbox && user) {
            localStorage.setItem(`vidhaan_accepted_disclaimer_${user.id}`, 'true');
            setShowWelcomeModal(false);
          }
        }}
      />
    </div>
  );
}
