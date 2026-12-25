import { create } from 'zustand';
import { appName } from '../lib/appRegistry';
import { activeAppId } from './windows';

/**
 * What was copied inside Golden Gate, for Spotlight's clipboard history. It is kept only in memory:
 * closing the tab forgets it, and text copied from password fields is never recorded.
 */
export interface ClipItem {
  id: number;
  text: string;
  from: string;
  at: number;
}
export const useClipboard = create<{ items: ClipItem[]; remember: (text: string) => void; clear: () => void }>((set) => ({
  items: [],
  remember: (text) =>
    set((s) => {
      const t = text.slice(0, 20000);
      if (!t.trim()) return s;
      return { items: [{ id: Date.now() + Math.random(), text: t, from: appName(activeAppId()), at: Date.now() }, ...s.items.filter((i) => i.text !== t)].slice(0, 40) };
    }),
  clear: () => set({ items: [] }),
}));

export function installClipboardHistory(): () => void {
  const onCopy = (e: ClipboardEvent) => {
    const t = e.target as HTMLElement | null;
    if (t instanceof HTMLInputElement && t.type === 'password') return;
    const text = t instanceof HTMLInputElement || t instanceof HTMLTextAreaElement ? t.value.slice(t.selectionStart ?? 0, t.selectionEnd ?? 0) : e.clipboardData?.getData('text/plain') || document.getSelection()?.toString() || '';
    useClipboard.getState().remember(text);
  };
  document.addEventListener('copy', onCopy);
  document.addEventListener('cut', onCopy);
  return () => {
    document.removeEventListener('copy', onCopy);
    document.removeEventListener('cut', onCopy);
  };
}
