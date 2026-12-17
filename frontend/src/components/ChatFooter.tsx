'use client';

import React, { useState, type FormEvent } from 'react';
import { Database, Cpu, Send, Info } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';

export interface ChatFooterProps {
  input: string;
  setInput: (v: string) => void;
  onSubmit: (e?: FormEvent) => void;
  kbs: Array<{ id: string; name: string; status: string; documents?: any[] }>;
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
            onMouseDown={(e) => {
              e.preventDefault();
              if (!isStreaming) setShowModeDropdown(!showModeDropdown);
            }}
            className="h-8 w-auto min-w-0 px-2.5 py-1 bg-white dark:bg-[#121212] border-slate-200 dark:border-[#2c2c2c] rounded-lg text-[10px] font-bold text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-[#252525] shadow-3xs"
            title={augmentedMode ? 'Statutory Search active (Augmented RAG)' : 'Direct LLM active (No statutory context)'}
            disabled={isStreaming}
          >
            {augmentedMode ? (
              <>
                <Database size={11} className="text-[#f57c00]" />
                <span>RAG</span>
              </>
            ) : (
              <>
                <Cpu size={11} className="text-[#0f2942] dark:text-slate-400" />
                <span>Direct</span>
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
                  onMouseDown={(e) => {
                    e.preventDefault();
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
                  onMouseDown={(e) => {
                    e.preventDefault();
                    setAugmentedMode(false);
                    setSelectedKbId('none');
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
          <select
            value={selectedKbId}
            onChange={(e) => {
              const nextKbId = e.target.value;
              setSelectedKbId(nextKbId);
              if (nextKbId !== 'none') {
                setAugmentedMode(true);
              }
            }}
            className="appearance-none bg-white dark:bg-[#121212] hover:bg-slate-100 dark:hover:bg-[#252525] border border-slate-200 dark:border-[#2c2c2c] rounded-lg pl-2 pr-6 py-1 text-[10px] font-bold text-slate-700 dark:text-slate-300 cursor-pointer focus:outline-none focus:ring-0 leading-tight transition-colors shadow-3xs"
            title="Select Custom Knowledge Vault (automatically enables RAG Mode)"
          >
            <option value="none">
              {augmentedMode ? '📁 Public Knowledge Only' : '📁 No Vault (Direct LLM)'}
            </option>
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

      {/* Disclaimer + engine badge */}
      <div className="max-w-5xl mx-auto flex flex-col sm:flex-row items-center justify-between mt-3 text-[10px] text-slate-400 dark:text-slate-500 gap-2 font-mono">
        <div className="flex items-center gap-1.5 leading-normal text-center sm:text-left">
          <Info size={10} className="text-[#f57c00] shrink-0 font-bold" />
          <span>Vidhaan AI can make mistakes and may generate inaccurate case laws. This is for research purposes only and does not constitute official legal advice. Verify important information.</span>
        </div>
        <div className="flex items-center gap-1 shrink-0 text-center sm:text-right">
          <span className="text-[#f57c00] font-bold shrink-0">Engine:</span>
          <span>
            {selectedKbId !== 'none'
              ? 'Vault RAG (Grounded)'
              : augmentedMode
                ? 'Augmented RAG (Grounded)'
                : 'Direct LLM (Parametric)'}
          </span>
        </div>
      </div>
    </div>
  );
}
