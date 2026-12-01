'use client';

import React, { useState, type FormEvent } from 'react';
import { Database, Cpu, Send, Info } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';

export interface ChatFooterProps {
  input: string;
  setInput: (v: string) => void;
  onSubmit: (e?: FormEvent) => void;
  kbs: Array<{ id: string; name: string; status: string; documents?: unknown[] }>;
  selectedKbId: string;
  setSelectedKbId: (v: string) => void;
  augmentedMode: boolean;
  setAugmentedMode: (b: boolean) => void;
  isStreaming: boolean;
  statusMessage: string;
}

export function ChatFooter({
  input,
  setInput,
  onSubmit,
  kbs,
  selectedKbId,
  setSelectedKbId,
  augmentedMode,
  setAugmentedMode,
  isStreaming,
  statusMessage,
}: ChatFooterProps) {
  const [showModeDropdown, setShowModeDropdown] = useState(false);

  return (
    <div className="chat-composer border-t border-slate-200 dark:border-[#2c2c2c] p-4 sm:p-6 bg-white dark:bg-[#1a1a1a] shrink-0">
      <form
        onSubmit={onSubmit}
        className="max-w-5xl mx-auto relative flex items-center bg-[#f7f5f0] dark:bg-[#1a1a1a] border border-slate-200 dark:border-[#2c2c2c] rounded-xl px-3 sm:px-4 py-2 sm:py-2.5 focus-within:border-[#f57c00] transition-all"
      >
        {/* Mode toggle */}
        <div className="relative shrink-0 mr-2 border-r border-slate-200 dark:border-[#2c2c2c] pr-2">
          <Button
            type="button"
            variant="outline"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => {
              if (!isStreaming) setShowModeDropdown(!showModeDropdown);
            }}
            className="h-8 w-auto min-w-0 px-2.5 py-1 bg-white dark:bg-[#121212] border-slate-200 dark:border-[#2c2c2c] rounded-lg text-[10px] font-bold text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-[#252525] shadow-3xs"
            title={augmentedMode ? 'Search statutory sources with RAG' : 'Answer directly without statutory retrieval'}
            aria-label={augmentedMode ? 'Search mode: RAG' : 'Search mode: direct answer'}
            aria-expanded={showModeDropdown}
            disabled={isStreaming}
          >
            {augmentedMode ? (
              <>
                <Database size={11} className="text-[#f57c00]" />
                <span className="hidden sm:inline">RAG search</span>
                <span className="sm:hidden">RAG</span>
              </>
            ) : (
              <>
                <Cpu size={11} className="text-[#0f2942] dark:text-slate-400" />
                <span className="hidden sm:inline">Direct answer</span>
                <span className="sm:hidden">Direct</span>
              </>
            )}
            <span className="text-[7px] text-slate-400">▼</span>
          </Button>

          {/* Custom mode dropdown — prevents mobile keyboard collapse */}
          {showModeDropdown && (
            <>
              <div
                className="fixed inset-0 z-10"
                onMouseDown={(e) => {
                  e.preventDefault();
                  setShowModeDropdown(false);
                }}
              />
              <div className="absolute bottom-full left-0 mb-1 w-28 bg-white dark:bg-[#1a1a1a] border border-slate-200 dark:border-[#2c2c2c] rounded-lg shadow-lg z-20 py-1 overflow-hidden">
                <Button
                  type="button"
                  variant={augmentedMode ? 'default' : 'outline'}
                  className="flex items-center gap-1.5 w-full px-2.5 py-1.5 text-left text-[10px] font-bold justify-start"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => {
                    setAugmentedMode(true);
                    setShowModeDropdown(false);
                  }}
                >
                  <Database size={11} className="text-[#f57c00]" />
                  <span>RAG Mode</span>
                </Button>
                <Button
                  type="button"
                  variant={!augmentedMode ? 'default' : 'outline'}
                  className="flex items-center gap-1.5 w-full px-2.5 py-1.5 text-left text-[10px] font-bold justify-start"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => {
                    setAugmentedMode(false);
                    setShowModeDropdown(false);
                  }}
                >
                  <Cpu size={11} className="text-[#0f2942] dark:text-slate-400" />
                  <span>Direct LLM</span>
                </Button>
              </div>
            </>
          )}
        </div>

        {/* Custom Knowledge Base Selector */}
        <div className="relative shrink-0 flex items-center mr-2 border-r border-slate-200 dark:border-[#2c2c2c] pr-2">
          <label htmlFor="knowledge-scope" className="sr-only">Knowledge source</label>
          <select
            id="knowledge-scope"
            aria-label="Knowledge source"
            value={selectedKbId}
            onChange={(e) => setSelectedKbId(e.target.value)}
            className="appearance-none bg-white dark:bg-[#121212] hover:bg-slate-100 dark:hover:bg-[#252525] border border-slate-200 dark:border-[#2c2c2c] rounded-lg pl-2 pr-6 py-1.5 text-[11px] font-semibold text-slate-800 dark:text-slate-200 cursor-pointer focus:outline-none focus:ring-0 leading-tight transition-colors shadow-3xs"
            title="Choose public sources or a custom vault"
          >
            <option value="none">Public sources</option>
            {kbs
              .filter((k) => k.status === 'ready')
              .map((k) => (
                <option key={k.id} value={k.id}>
                  📁 {k.name} ({k.documents?.length || 0})
                </option>
              ))}
          </select>
          <div className="pointer-events-none absolute inset-y-0 right-0 flex items-center pr-4 text-slate-400 dark:text-slate-500">
            <svg className="fill-current h-2.5 w-2.5" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20">
              <path d="M9.293 12.95l.707.707L15.657 8l-1.414-1.414L10 10.828 5.757 6.586 4.343 8z" />
            </svg>
          </div>
        </div>

        {/* Input textarea */}
        <Textarea
          aria-label="Ask a legal research question"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing && e.keyCode !== 229) {
              e.preventDefault();
              onSubmit(e as unknown as FormEvent);
            }
          }}
          placeholder="Ask a legal statutory question (e.g. indemnity section 124, article 14)..."
          className="flex-1 bg-transparent border-0 outline-none ring-0 placeholder-slate-400 text-base md:text-sm py-1.5 resize-none overflow-y-auto leading-relaxed max-h-24 font-sans text-slate-800 dark:text-slate-100 min-h-[40px]"
          rows={1}
          disabled={isStreaming}
        />

        {/* Send button */}
        <Button
          type="submit"
          disabled={isStreaming || !input.trim()}
          className="h-8 w-8 p-0 bg-[#0f2942] dark:bg-[#dfc380] hover:bg-[#1a365d] dark:hover:bg-[#d0b370] disabled:bg-slate-200 dark:disabled:bg-[#252525] disabled:text-slate-400 text-white rounded-lg transition-all hover:scale-[1.02] active:scale-[0.98] shrink-0 ml-2 shadow-xs"
          title="Submit Query"
        >
          <Send size={14} />
        </Button>
      </form>

      {isStreaming && (
        <div role="status" aria-live="polite" className="max-w-5xl mx-auto flex items-center gap-2 pt-2 text-xs text-slate-700 dark:text-slate-300">
          <span aria-hidden="true" className="size-2 shrink-0 rounded-full bg-[#9c5c43] dark:bg-[#dfc380] animate-pulse" />
          <span>{statusMessage || 'Researching legal sources…'}</span>
        </div>
      )}

      {/* Disclaimer + engine badge */}
      <div className="max-w-5xl mx-auto flex flex-col sm:flex-row items-center justify-between mt-3 text-[11px] text-slate-600 dark:text-slate-400 gap-2 font-sans leading-relaxed">
        <div className="flex items-center gap-2 text-center sm:text-left">
          <Info size={12} aria-hidden="true" className="text-[#9c5c43] dark:text-[#dfc380] shrink-0" />
          <span>Vidhaan AI can make mistakes and may generate inaccurate case laws. For research only; this is not legal advice. Verify important information.</span>
        </div>
        <div className="flex items-center gap-1.5 shrink-0 text-center sm:text-right">
          <span className="text-[#9c5c43] dark:text-[#dfc380] font-semibold shrink-0">Engine:</span>
          <span>
            {augmentedMode
              ? 'Augmented RAG (Grounded)'
              : 'Direct LLM (Parametric)'}
          </span>
        </div>
      </div>
    </div>
  );
}
