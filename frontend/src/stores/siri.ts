import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { idb, registerHydration, uid } from '../lib/persist';

export type SiriCard =
  | { kind: 'timer'; id: string }
  | { kind: 'event'; title: string; start: number; end: number; allDay: boolean; id: string }
  | { kind: 'reminder'; title: string; due: number | null; hasTime: boolean; id: string }
  | { kind: 'note'; id: string; title: string }
  | { kind: 'weather'; place: string; temp: number; code: number; isDay: boolean; days: { date: string; code: number; max: number; min: number }[] }
  | { kind: 'files'; ids: string[] }
  | { kind: 'notes'; items: { id: string; title: string }[] }
  | { kind: 'agenda'; items: { id: string; title: string; start: number; allDay: boolean }[] }
  | { kind: 'big'; value: string; caption?: string }
  | { kind: 'wiki'; title: string; image?: string; url: string };

/** Where an answer came from. Always shown, so it's clear what was looked up and what was generated. */
export type SiriSource = 'mac' | 'wikipedia' | 'dictionary' | 'open-meteo' | 'browser-ai' | 'summary' | 'none';

export interface SiriMessage {
  id: string;
  role: 'user' | 'siri';
  text: string;
  at: number;
  source?: SiriSource;
  card?: SiriCard;
  /** Follow-ups to tap. */
  chips?: string[];
  attachment?: SiriAttachment;
  failed?: boolean;
}
export interface SiriAttachment {
  kind: 'file' | 'text' | 'screen';
  name: string;
  text: string;
  fileId?: string;
}
export interface SiriChat {
  id: string;
  title: string;
  pinned: boolean;
  createdAt: number;
  updatedAt: number;
  messages: SiriMessage[];
}

interface SiriState {
  chats: SiriChat[];
  /** The chat open in Spotlight. */
  current: string | null;
  thinking: string | null; // id of the chat being answered
  listening: boolean;
  newChat: () => string;
  add: (chatId: string, m: Omit<SiriMessage, 'id' | 'at'>) => string;
  edit: (chatId: string, msgId: string, p: Partial<SiriMessage>) => void;
  remove: (chatId: string) => void;
  pin: (chatId: string) => void;
  rename: (chatId: string, title: string) => void;
  set: (p: Partial<SiriState>) => void;
}

export const useSiri = create<SiriState>()(
  persist(
    (set) => ({
      chats: [],
      current: null,
      thinking: null,
      listening: false,
      newChat: () => {
        const id = uid('chat');
        set((s) => ({ chats: [{ id, title: 'New Chat', pinned: false, createdAt: Date.now(), updatedAt: Date.now(), messages: [] }, ...s.chats.filter((c) => c.messages.length)] }));
        return id;
      },
      add: (chatId, m) => {
        const id = uid('m');
        set((s) => ({
          chats: s.chats.map((c) =>
            c.id !== chatId ? c : { ...c, updatedAt: Date.now(), title: c.messages.length === 0 && m.role === 'user' ? titleFrom(m.text) : c.title, messages: [...c.messages, { ...m, id, at: Date.now() }] },
          ),
        }));
        return id;
      },
      edit: (chatId, msgId, p) => set((s) => ({ chats: s.chats.map((c) => (c.id !== chatId ? c : { ...c, messages: c.messages.map((m) => (m.id === msgId ? { ...m, ...p } : m)) })) })),
      remove: (chatId) => set((s) => ({ chats: s.chats.filter((c) => c.id !== chatId), current: s.current === chatId ? null : s.current })),
      pin: (chatId) => set((s) => ({ chats: s.chats.map((c) => (c.id === chatId ? { ...c, pinned: !c.pinned } : c)) })),
      rename: (chatId, title) => set((s) => ({ chats: s.chats.map((c) => (c.id === chatId ? { ...c, title } : c)) })),
      set: (p) => set(p),
    }),
    idb<SiriState>('siri', { partialize: (s) => ({ chats: s.chats.filter((c) => c.messages.length).slice(0, 80) }) as SiriState }),
  ),
);
registerHydration(useSiri);

const titleFrom = (t: string) => {
  const s = t.replace(/\s+/g, ' ').trim();
  return s.length > 42 ? `${s.slice(0, 40)}…` : s;
};
