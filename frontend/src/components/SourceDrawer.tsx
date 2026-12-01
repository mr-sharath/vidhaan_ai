'use client';

import React from 'react';
import { BookOpen, FileText } from 'lucide-react';
import { Sheet, SheetContent, SheetTitle, SheetDescription } from '@/components/ui/sheet';
import { Button } from '@/components/ui/button';

export interface SourceItem {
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

export interface SourceDrawerProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  source: SourceItem | null;
}

function resolvePdfUrl(source: SourceItem): string | null {
  const file = source.pdf_name || source.metadata?.source_file;
  if (!file) return null;

  let linkPath = '';
  if (source.pdf_relative_path) {
    linkPath = source.pdf_relative_path;
  } else {
    const filename = file.split('/').pop() || '';
    const lower = file.toLowerCase();
    if (lower.includes('constitution')) {
      linkPath = `constitution/${filename}`;
    } else if (
      lower.includes('legal_affairs') ||
      lower.includes('mediation') ||
      lower.includes('advocates') ||
      lower.includes('notaries')
    ) {
      linkPath = `department_of_legal_affairs/${filename}`;
    } else if (
      lower.includes('justice') ||
      lower.includes('courts') ||
      lower.includes('judges') ||
      lower.includes('contempt')
    ) {
      linkPath = `department_of_justice/${filename}`;
    } else {
      linkPath = `legislative_department/${filename}`;
    }
  }

  return `/data/${encodeURIComponent(linkPath).replace(/%2F/g, '/')}`;
}

/**
 * Right-hand statutory citation explorer, built on the shadcn/ui Sheet.
 * On desktop it renders as a static right column; the Sheet primitive
 * provides the slide-in drawer behaviour on mobile.
 */
export function SourceDrawer({ open, onOpenChange, source }: SourceDrawerProps) {
  const pdfUrl = source ? resolvePdfUrl(source) : null;

  return (
    <Sheet open={open && !!source} onOpenChange={onOpenChange}>
      <SheetContent
        side="right"
        showCloseButton={false}
        className="flex h-full w-[85vw] flex-col gap-0 border-l border-slate-200 bg-white p-0 text-slate-800 dark:border-[#2c2c2c] dark:bg-[#1a1a1a] dark:text-slate-200 sm:w-96"
      >
        <SheetTitle className="sr-only">Statute Details</SheetTitle>
        <SheetDescription className="sr-only">
          Primary statutory source, citation metadata, and retrieved semantic chunks.
        </SheetDescription>

        {/* Header explorer tab */}
        <div className="flex h-16 shrink-0 items-center justify-between border-b border-slate-200 bg-slate-50 px-4 dark:border-[#2c2c2c] dark:bg-[#0d0d0d]">
          <div className="flex items-center gap-2">
            <BookOpen className="text-[#f57c00]" size={16} />
            <span className="text-xs font-bold uppercase tracking-tight text-[#0f2942] dark:text-[#dfc380]">
              Statute Details
            </span>
          </div>
          <Button
            variant="outline"
            onClick={() => onOpenChange(false)}
            className="h-7 rounded-lg border-slate-300 px-2.5 text-[11px] font-bold text-slate-600 hover:border-slate-800 dark:border-[#2c2c2c] dark:text-slate-400 dark:hover:border-slate-400"
          >
            Close
          </Button>
        </div>

        {source && (
          <div className="flex-1 select-text space-y-5 overflow-y-auto p-5">
            {/* Parent statute and section header badge */}
            <div>
              <span className="mb-1 block font-mono text-[9px] font-bold uppercase tracking-widest text-[#f57c00]">
                Parent legislative citation
              </span>
              <h2 className="text-sm font-bold leading-snug text-[#0f2942] dark:text-slate-200">
                {source.act_title}
              </h2>
              {source.section_title && (
                <div className="mt-2 inline-block rounded-lg border border-[#f57c00]/20 bg-amber-500/10 px-2.5 py-1 font-mono text-xs font-bold text-[#c05621] dark:text-[#dfc380]">
                  {source.section_title}
                </div>
              )}
            </div>

            {/* Primary statutory PDF document link */}
            {pdfUrl && (
              <a
                href={pdfUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="group block rounded-lg border border-slate-200 bg-[#fdfbf7] p-3.5 transition-all hover:border-[#f57c00] hover:shadow-xs cursor-pointer dark:border-[#2c2c2c] dark:bg-[#121212] dark:hover:border-[#dfc380]"
              >
                <span className="mb-1 block font-mono text-[9px] font-bold uppercase tracking-widest text-slate-400 transition-colors group-hover:text-[#f57c00]">
                  Primary statutory PDF document (Click to open)
                </span>
                <span className="flex items-center gap-1.5 break-all font-mono text-xs font-bold text-[#0f2942] group-hover:underline dark:text-slate-300">
                  <FileText size={13} className="text-[#f57c00]" />
                  {source.pdf_name || (source.metadata?.source_file?.split('/').pop() ?? 'Statute.pdf')}
                </span>
              </a>
            )}

            {/* Semantic vector match details */}
            <div>
              <span className="mb-2 block font-mono text-[9px] font-bold uppercase tracking-widest text-[#f57c00]">
                RAG Matches / semantic children chunks
              </span>
              <div className="space-y-3">
                {source.snippets.map((snip, sIdx) => (
                  <div
                    key={sIdx}
                    className="rounded-r-lg border border-slate-200/80 border-l-[3px] border-l-[#f57c00] bg-[#fdfbf7] p-3.5 font-sans text-xs font-medium leading-relaxed text-slate-600 shadow-2xs dark:border-[#2c2c2c] dark:bg-[#121212] dark:text-slate-400"
                  >
                    &quot;... {snip} ...&quot;
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </SheetContent>
    </Sheet>
  );
}