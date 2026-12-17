'use client';

import React, { useEffect, useState } from 'react';
import { Sheet, SheetContent } from '@/components/ui/sheet';

export interface NotebookDrawerProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  children?: React.ReactNode;
}

/**
 * Mobile-only sheet drawer for the Research Canvas clips panel.
 * Renders nothing on md+ viewports so desktop never shows a modal backdrop/blur.
 */
export function NotebookDrawer({ open, onOpenChange, children }: NotebookDrawerProps) {
  const [isMobile, setIsMobile] = useState(false);

  useEffect(() => {
    const mq = window.matchMedia('(max-width: 767px)');
    const sync = () => setIsMobile(mq.matches);
    sync();
    mq.addEventListener('change', sync);
    return () => mq.removeEventListener('change', sync);
  }, []);

  if (!isMobile) return null;

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="left"
        showCloseButton={false}
        className="h-full w-[85%] max-w-[340px] border-r border-slate-200 bg-[#faf8f5] p-0 shadow-2xl dark:border-[#2c2c2c] dark:bg-[#0d0d0d] md:hidden"
      >
        {children}
      </SheetContent>
    </Sheet>
  );
}