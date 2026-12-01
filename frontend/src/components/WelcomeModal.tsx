'use client';

import React from 'react';
import { Scale } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';

export interface WelcomeModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  user: { id: string } | null;
  welcomeCheckbox: boolean;
  onCheckboxChange: (checked: boolean) => void;
  onAccept: () => void;
}

/**
 * Welcome disclaimer modal — shadcn Dialog version.
 * Brand tokens applied via className overrides.
 */
export function WelcomeModal({
  open,
  onOpenChange,
  user,
  welcomeCheckbox,
  onCheckboxChange,
  onAccept,
}: WelcomeModalProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        showCloseButton={false}
        className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-0 text-slate-800 shadow-xl dark:border-[#2c2c2c] dark:bg-[#1a1a1a] dark:text-slate-200 gap-0"
      >
        {/* Header */}
        <div className="flex items-center gap-3 border-b-4 border-[#f57c00] bg-[#0f2942] p-6 text-white dark:border-[#dfc380] dark:bg-[#1a365d]">
          <div className="bg-white/10 p-2 rounded-lg text-amber-500 shrink-0">
            <Scale size={24} className="stroke-[2]" />
          </div>
          <div>
            <DialogTitle className="text-lg font-bold text-white">
              Welcome to Vidhaan AI
            </DialogTitle>
            <DialogDescription className="mt-0.5 font-mono text-[9px] uppercase tracking-wider text-slate-350">
              SOVEREIGN LEGAL INTELLIGENCE BENCH
            </DialogDescription>
          </div>
        </div>

        <div className="p-6 space-y-4">
          <p className="text-xs leading-relaxed font-sans text-slate-600 dark:text-slate-400">
            Vidhaan AI is an advanced research and statutory mapping platform for Indian legal texts. Before you begin using the workspace, you must acknowledge and accept our platform disclosures.
          </p>

          <div className="p-4 rounded-xl border border-[#f57c00]/25 bg-amber-500/5 dark:bg-[#121212] dark:border-[#2c2c2c] space-y-2.5">
            <div className="flex items-start gap-2.5 text-[11px] leading-relaxed">
              <span className="text-[#f57c00] font-bold mt-0.5">•</span>
              <span>
                <strong>No Legal Advice:</strong> Vidhaan AI provides statutory retrieval and query summarization. It does not act as a legal advocate or practitioner. No attorney-client relationship is created.
              </span>
            </div>
            <div className="flex items-start gap-2.5 text-[11px] leading-relaxed">
              <span className="text-[#f57c00] font-bold mt-0.5">•</span>
              <span>
                <strong>AI Verification Required:</strong> AI systems can make mistakes, hallucinate details, or query outdated provisions. Always cross-reference generated citations with official Gazettes of India.
              </span>
            </div>
          </div>

          <Label className="flex items-start gap-3 p-3 rounded-xl cursor-pointer transition-colors border border-slate-200 bg-slate-50 hover:bg-slate-100 dark:border-[#2c2c2c] dark:bg-[#121212] dark:hover:bg-[#1a2533]">
            <input
              type="checkbox"
              checked={welcomeCheckbox}
              onChange={(e) => onCheckboxChange(e.target.checked)}
              className="mt-0.5 rounded border-slate-300 text-[#f57c00] focus:ring-[#f57c00] cursor-pointer dark:border-[#2c2c2c]"
            />
            <span className="text-[11px] leading-normal font-semibold text-slate-650 dark:text-slate-400 select-none">
              I understand that Vidhaan AI is an AI assistant, not a substitute for a licensed advocate.
            </span>
          </Label>

          <Button
            onClick={onAccept}
            disabled={!welcomeCheckbox || !user}
            className="w-full h-10 rounded-xl bg-[#0f2942] text-sm font-bold text-white shadow-sm cursor-pointer hover:bg-[#1a365d] dark:bg-amber-500 dark:text-[#121212] dark:hover:bg-amber-600 disabled:bg-slate-200 dark:disabled:bg-[#252525] disabled:text-slate-400"
          >
            Accept & Start Chatting
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}