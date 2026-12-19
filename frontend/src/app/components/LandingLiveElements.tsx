'use client';

import React, { useEffect, useState } from 'react';
import { Check, Sparkles, BarChart3, ShieldCheck } from 'lucide-react';

/**
 * Attaches IntersectionObserver scroll-reveal ([data-reveal]) and smooth
 * count-up animation ([data-count]) whenever the public landing page is active.
 */
export function useLandingRevealAndCounters(active: boolean) {
  useEffect(() => {
    if (!active || typeof window === 'undefined') return;

    const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const revealEls = Array.from(document.querySelectorAll<HTMLElement>('[data-reveal]'));
    const countEls = Array.from(document.querySelectorAll<HTMLElement>('[data-count]'));

    const animateCounter = (el: HTMLElement) => {
      if (el.dataset.counted === 'true') return;
      el.dataset.counted = 'true';
      const target = Number(el.dataset.count || '0');
      if (!Number.isFinite(target) || target <= 0) return;

      if (prefersReducedMotion) {
        el.textContent = target.toLocaleString();
        return;
      }

      const duration = 950;
      const startTime = performance.now();
      const tick = (now: number) => {
        const elapsed = now - startTime;
        const t = Math.min(1, elapsed / duration);
        const eased = 1 - Math.pow(1 - t, 3);
        const value = Math.round(target * eased);
        el.textContent = value.toLocaleString();
        if (t < 1) {
          requestAnimationFrame(tick);
        } else {
          el.textContent = target.toLocaleString();
        }
      };
      requestAnimationFrame(tick);
    };

    if (prefersReducedMotion || typeof IntersectionObserver === 'undefined') {
      revealEls.forEach((el) => el.classList.add('is-revealed'));
      countEls.forEach(animateCounter);
      return;
    }

    const revealObserver = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            entry.target.classList.add('is-revealed');
            revealObserver.unobserve(entry.target);
          }
        });
      },
      { threshold: 0.08, rootMargin: '0px 0px -32px 0px' }
    );

    revealEls.forEach((el) => {
      const rect = el.getBoundingClientRect();
      if (rect.top < window.innerHeight * 0.95) {
        el.classList.add('is-revealed');
      } else {
        revealObserver.observe(el);
      }
    });

    const countObserver = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            animateCounter(entry.target as HTMLElement);
            countObserver.unobserve(entry.target);
          }
        });
      },
      { threshold: 0.2 }
    );

    countEls.forEach((el) => countObserver.observe(el));

    return () => {
      revealObserver.disconnect();
      countObserver.disconnect();
    };
  }, [active]);
}

/**
 * Sets --mx and --my CSS coordinates on spotlight-enabled cards for cursor glow.
 */
export function handleSpotlightMove(e: React.MouseEvent<HTMLElement>) {
  const rect = e.currentTarget.getBoundingClientRect();
  e.currentTarget.style.setProperty('--mx', `${e.clientX - rect.left}px`);
  e.currentTarget.style.setProperty('--my', `${e.clientY - rect.top}px`);
}

interface ClauseSample {
  id: string;
  tabLabel: string;
  headerLeft: string;
  headerRight: string;
  beforeHighlight: string;
  highlightA: string;
  betweenHighlights: string;
  highlightB: string;
  afterHighlight: string;
  chipText: string;
}

const CLAUSE_SAMPLES: ClauseSample[] = [
  {
    id: 'sec124',
    tabLabel: '§124 Indemnity',
    headerLeft: 'INDIAN CONTRACT ACT, 1872',
    headerRight: 'SECTION 124',
    beforeHighlight: 'A contract by which one party promises to ',
    highlightA: 'save the other from loss',
    betweenHighlights: ' caused to him by the conduct of the promisor himself is a ',
    highlightB: 'contract of indemnity',
    afterHighlight: '.',
    chipText: 'Section 124 · Contract Act — verified',
  },
  {
    id: 'art21',
    tabLabel: 'Art. 21 Liberty',
    headerLeft: 'CONSTITUTION OF INDIA · PART III',
    headerRight: 'ARTICLE 21',
    beforeHighlight: 'No person shall be deprived of his ',
    highlightA: 'life or personal liberty',
    betweenHighlights: ' except according to ',
    highlightB: 'procedure established by law',
    afterHighlight: '.',
    chipText: 'Article 21 · Constitution — verified',
  },
  {
    id: 'sec138',
    tabLabel: '§138 Cheque',
    headerLeft: 'NEGOTIABLE INSTRUMENTS ACT',
    headerRight: 'SECTION 138',
    beforeHighlight: 'Where any cheque is returned by the bank ',
    highlightA: 'unpaid for insufficiency',
    betweenHighlights: ' of funds, notice must issue within ',
    highlightB: 'thirty days of receipt',
    afterHighlight: '.',
    chipText: 'Section 138 · NI Act — verified',
  },
];

/**
 * Interactive statutory preview card with a gliding magnifying lens that
 * sharpens clause text, highlights legal phrases, and pops a verified citation chip.
 */
export function StatuteMagnifierCard() {
  const [activeIdx, setActiveIdx] = useState(0);
  const sample = CLAUSE_SAMPLES[activeIdx];

  const renderClauseText = (highlightAnimated: boolean) => (
    <p className="mt-2 max-w-[360px] pb-7 font-serif text-[12.5px] leading-[1.55] text-[#0f2942] dark:text-slate-200">
      {sample.beforeHighlight}
      <span className={highlightAnimated ? 'mag-word-a rounded-[3px] px-0.5 font-semibold' : ''}>
        {sample.highlightA}
      </span>
      {sample.betweenHighlights}
      <span className={highlightAnimated ? 'mag-word-b rounded-[3px] px-0.5 font-semibold' : ''}>
        {sample.highlightB}
      </span>
      {sample.afterHighlight}
    </p>
  );

  return (
    <div className="mt-5 rounded-xl border border-slate-200/90 dark:border-[#2c2c2c] bg-[#fdfbf7] dark:bg-[#121212] p-3.5 transition-colors">
      {/* Clause Switcher Pills */}
      <div className="flex items-center justify-between gap-2 pb-2.5 mb-2.5 border-b border-slate-200/70 dark:border-[#262626]">
        <span className="text-[10px] font-bold font-mono uppercase tracking-wider text-[#f57c00] dark:text-[#dfc380] flex items-center gap-1.5">
          <Sparkles size={11} />
          <span>Live Citation Lens</span>
        </span>
        <div className="flex items-center gap-1">
          {CLAUSE_SAMPLES.map((item, idx) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setActiveIdx(idx)}
              className={`pressable px-2 py-0.5 rounded-md font-mono text-[10px] font-semibold transition-all cursor-pointer ${
                idx === activeIdx
                  ? 'bg-[#0f2942] text-white dark:bg-[#dfc380] dark:text-slate-950 shadow-2xs'
                  : 'text-slate-500 dark:text-slate-400 hover:bg-slate-200/70 dark:hover:bg-[#222222]'
              }`}
            >
              {item.tabLabel}
            </button>
          ))}
        </div>
      </div>

      {/* Magnifier Inspection Stage */}
      <div
        className="relative min-h-[112px] overflow-hidden rounded-lg border border-slate-200/80 dark:border-[#2c2c2c] bg-white dark:bg-[#161616]"
        style={{ containerType: 'inline-size' }}
      >
        {/* Base Layer with Muted Skeleton Bars */}
        <div className="px-4 py-3">
          <div className="flex items-baseline justify-between gap-4 font-mono text-[9px] tracking-[0.14em] text-slate-400 dark:text-slate-500">
            <span className="truncate">{sample.headerLeft}</span>
            <span className="shrink-0">{sample.headerRight}</span>
          </div>
          <div className="relative mt-2 max-w-[360px] pb-7">
            <div aria-hidden="true" className="absolute inset-0">
              <span className="absolute left-0 top-[6px] h-[8px] w-[96%] rounded-[2px] bg-[#0f2942]/10 dark:bg-white/10" />
              <span className="absolute left-0 top-[25px] h-[8px] w-[91%] rounded-[2px] bg-[#0f2942]/10 dark:bg-white/10" />
              <span className="absolute left-0 top-[44px] h-[8px] w-[95%] rounded-[2px] bg-[#0f2942]/10 dark:bg-white/10" />
              <span className="absolute left-0 top-[63px] h-[8px] w-[62%] rounded-[2px] bg-[#0f2942]/10 dark:bg-white/10" />
            </div>
            <p className="select-none font-serif text-[12.5px] leading-[1.55] text-transparent">
              {sample.beforeHighlight}
              {sample.highlightA}
              {sample.betweenHighlights}
              {sample.highlightB}
              {sample.afterHighlight}
            </p>
          </div>
        </div>

        {/* Floating Magnifier Lens + Magnified Clone */}
        <div className="mag-glass-hero pointer-events-none absolute left-[34%] top-[12px]">
          <div className="relative h-[88px] w-[88px] overflow-hidden rounded-full border-[3.5px] border-[#f57c00] dark:border-[#dfc380] shadow-[0_12px_28px_rgba(15,41,66,0.24)] bg-white dark:bg-[#1a1a1a]">
            <div
              className="mag-clone absolute bg-white dark:bg-[#1a1a1a] px-4 py-3"
              style={{ left: 'calc(-34cqw - 4px)', top: '-16px', width: '100cqw' }}
            >
              <div className="flex items-baseline justify-between gap-4 font-mono text-[9px] tracking-[0.14em] text-slate-400 dark:text-slate-500">
                <span className="truncate">{sample.headerLeft}</span>
                <span className="shrink-0">{sample.headerRight}</span>
              </div>
              {renderClauseText(true)}
            </div>
          </div>
          <div className="absolute -bottom-2.5 -right-5 h-2.5 w-11 rotate-45 rounded-full bg-[#d97706] dark:bg-[#c19a3f] shadow-md" />
        </div>

        {/* Verified Statutory Citation Chip */}
        <div className="mag-chip pointer-events-none absolute bottom-2 left-3 inline-flex items-center gap-1.5 rounded-[4px] bg-[#0f2942] dark:bg-[#dfc380] px-2.5 py-1 font-mono text-[10px] font-semibold text-amber-200 dark:text-slate-950 shadow-sm">
          <Check size={10} className="stroke-[3]" />
          <span>{sample.chipText}</span>
        </div>
      </div>
    </div>
  );
}

const STATUTE_TICKER_ITEMS = [
  'Constitution of India',
  'Bharatiya Nyaya Sanhita, 2023',
  'Bharatiya Nagarik Suraksha Sanhita, 2023',
  'Bharatiya Sakshya Adhiniyam, 2023',
  'Indian Contract Act, 1872',
  'Code of Civil Procedure, 1908',
  'Arbitration & Conciliation Act, 1996',
  'Negotiable Instruments Act, 1881',
  'Companies Act, 2013',
  'Consumer Protection Act, 2019',
  'Information Technology Act, 2000',
  'Motor Vehicles Act, 1988',
];

/**
 * Infinite scrolling marquee of indexed Indian statutes; pauses on hover.
 */
export function StatutesMarquee() {
  const repeated = [...STATUTE_TICKER_ITEMS, ...STATUTE_TICKER_ITEMS];
  return (
    <div
      data-reveal="true"
      className="marquee-paused overflow-hidden border-y border-slate-200/70 dark:border-[#2c2c2c] bg-white/70 dark:bg-[#141414] py-4"
      aria-label="Indexed Indian Statutes Ticker"
    >
      <div className="animate-marquee flex w-max items-center gap-8 pr-8 font-mono text-[11px] font-medium text-slate-500 dark:text-slate-400">
        {repeated.map((title, idx) => (
          <span key={idx} className="flex items-center gap-8 whitespace-nowrap">
            <span className="hover:text-[#0f2942] dark:hover:text-[#dfc380] transition-colors">
              {title}
            </span>
            <span className="text-[#f57c00] dark:text-[#dfc380]" aria-hidden="true">
              •
            </span>
          </span>
        ))}
      </div>
    </div>
  );
}

interface BenchmarkBar {
  label: string;
  framework: string;
  before?: string;
  after: string;
  percent: number;
  beforePercent?: number;
}

const ABALATION_BARS: BenchmarkBar[] = [
  { label: 'Hit Rate @ 1', framework: 'ranx IR', before: '0.00', after: '0.90', beforePercent: 2, percent: 90 },
  { label: 'Hit Rate @ 3', framework: 'ranx IR', before: '0.20', after: '1.00', beforePercent: 20, percent: 100 },
  { label: 'Hit Rate @ 6', framework: 'ranx IR', before: '0.20', after: '1.00', beforePercent: 20, percent: 100 },
  { label: 'MRR @ 6', framework: 'ranx IR', before: '0.05', after: '0.95', beforePercent: 5, percent: 95 },
  { label: 'NDCG @ 6', framework: 'ranx IR', before: '0.126', after: '0.963', beforePercent: 12.6, percent: 96.3 },
];

const FRAMEWORK_BARS: BenchmarkBar[] = [
  { label: 'DeepEval Faithfulness', framework: 'DeepEval v4.3.7', after: '99.3%', percent: 99.3 },
  { label: 'Arize Phoenix Correctness', framework: 'Phoenix v5.0', after: '100%', percent: 100 },
  { label: 'Promptfoo Red-Team Pass', framework: 'Promptfoo v0.128', after: '12 / 12', percent: 100 },
  { label: 'RAGAS Context Precision', framework: 'RAGAS v0.4.4', after: '95.0%', percent: 95 },
  { label: 'TruLens Context Relevance', framework: 'TruLens v2.17.2', after: '93.3%', percent: 93.3 },
  { label: 'Claim Faithfulness Lift', framework: 'Langfuse / RAGAS', before: '19.8%', after: '82.7%', beforePercent: 19.8, percent: 82.7 },
];

/**
 * Interactive visualizer inside the Multi-Framework RAG Evaluation section
 * allowing visitors to compare IR backfill lifts vs cross-framework audit scores.
 */
export function EvalBenchmarkVisualizer() {
  const [tab, setTab] = useState<'frameworks' | 'ablation'>('ablation');
  const bars = tab === 'ablation' ? ABALATION_BARS : FRAMEWORK_BARS;

  return (
    <div
      data-reveal="true"
      onMouseMove={handleSpotlightMove}
      className="spotlight-card bg-white dark:bg-[#1a1a1a] border border-slate-200 dark:border-[#2c2c2c] rounded-2xl p-5 sm:p-6 shadow-xs space-y-5"
    >
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 border-b border-slate-200/80 dark:border-[#2c2c2c] pb-4">
        <div className="flex items-center gap-2.5 text-left">
          <div className="w-8 h-8 rounded-lg bg-[#0f2942]/10 dark:bg-[#dfc380]/10 text-[#0f2942] dark:text-[#dfc380] flex items-center justify-center shrink-0">
            <BarChart3 size={16} />
          </div>
          <div>
            <h4 className="text-sm font-bold text-[#0f2942] dark:text-white">
              Interactive Evaluation Telemetry Explorer
            </h4>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              Toggle between pre/post vector-backfill retrieval lift and 7-framework faithfulness scores.
            </p>
          </div>
        </div>

        <div className="inline-flex p-1 rounded-xl bg-slate-100 dark:bg-[#121212] border border-slate-200/80 dark:border-[#2c2c2c] self-start sm:self-auto">
          <button
            type="button"
            onClick={() => setTab('ablation')}
            className={`pressable px-3 py-1.5 rounded-lg text-[11px] font-bold transition-all cursor-pointer ${
              tab === 'ablation'
                ? 'bg-white dark:bg-[#242424] text-[#0f2942] dark:text-[#dfc380] shadow-2xs'
                : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
            }`}
          >
            Backfill IR Lift (ranx)
          </button>
          <button
            type="button"
            onClick={() => setTab('frameworks')}
            className={`pressable px-3 py-1.5 rounded-lg text-[11px] font-bold transition-all cursor-pointer ${
              tab === 'frameworks'
                ? 'bg-white dark:bg-[#242424] text-[#0f2942] dark:text-[#dfc380] shadow-2xs'
                : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
            }`}
          >
            7-Framework Audit
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-x-8 gap-y-4">
        {bars.map((item) => (
          <div key={item.label} className="space-y-1.5 text-left">
            <div className="flex items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-2 min-w-0">
                <span className="font-bold text-[#0f2942] dark:text-slate-100 truncate">
                  {item.label}
                </span>
                <span className="text-[9px] font-mono uppercase px-1.5 py-0.5 rounded bg-slate-100 dark:bg-[#252525] text-slate-500 dark:text-slate-400 shrink-0">
                  {item.framework}
                </span>
              </div>
              <div className="font-mono text-xs font-bold shrink-0">
                {item.before && (
                  <span className="text-slate-400 dark:text-slate-500 line-through mr-1.5 font-normal">
                    {item.before}
                  </span>
                )}
                <span className="text-[#f57c00] dark:text-[#dfc380]">{item.after}</span>
              </div>
            </div>

            <div className="relative h-2.5 w-full rounded-full bg-slate-100 dark:bg-[#121212] overflow-hidden border border-slate-200/60 dark:border-[#2a2a2a]">
              {item.beforePercent !== undefined && (
                <div
                  className="absolute inset-y-0 left-0 rounded-full bg-slate-300/80 dark:bg-slate-600/60 transition-all duration-700"
                  style={{ width: `${item.beforePercent}%` }}
                />
              )}
              <div
                className="relative h-full rounded-full bg-gradient-to-r from-[#0f2942] to-[#f57c00] dark:from-[#a07d2c] dark:to-[#dfc380] transition-all duration-700 ease-out"
                style={{ width: `${item.percent}%` }}
              />
            </div>
          </div>
        ))}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100 dark:border-[#2c2c2c] text-[11px] font-mono text-slate-500 dark:text-slate-400">
        <span className="inline-flex items-center gap-1.5">
          <ShieldCheck size={13} className="text-emerald-600 dark:text-emerald-400" />
          <span>All 5,233 child vectors verified non-zero (768d gemini-embedding-2)</span>
        </span>
        <span>100% Out-of-Scope Adversarial Abstention</span>
      </div>
    </div>
  );
}
