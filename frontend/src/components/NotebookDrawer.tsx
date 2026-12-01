'use client';

import React from 'react';
import { Sheet, SheetContent } from '@/components/ui/sheet';

export interface NotebookDrawerProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  children?: React.ReactNode;
}

/**
 * Mobile sheet drawer for the notebook citations panel.
 */
export function NotebookDrawer({ open, onOpenChange, children }: NotebookDrawerProps) {
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="left"
        showCloseButton={false}
        className="h-full w-[85%] max-w-[340px] border-r border-slate-200 bg-[#faf8f5] p-0 shadow-2xl dark:border-[#2c2c2c] dark:bg-[#0d0d0d]"
      >
        {children}
      </SheetContent>
    </Sheet>
  );
}