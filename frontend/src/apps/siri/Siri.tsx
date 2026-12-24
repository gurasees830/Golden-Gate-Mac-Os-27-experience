import { useEffect, useMemo, useState } from 'react';
import { MessageSquarePlus, Pin, Trash2 } from 'lucide-react';
import type { AppProps } from '../../types';
import { TitleBar, useMenus, useWindowTitle } from '../../shell/windowContext';
import { useSiri, type SiriAttachment, type SiriChat } from '../../stores/siri';
import { useSystem } from '../../stores/system';
import { useAi, refreshAi } from '../../lib/ai';
import { askSiri } from '../../lib/siri/engine';
import { SearchField } from '../../components/ui';
import { OpenSheet } from '../../components/FileDialogs';
import { useFs } from '../../stores/fs';
import { isTextMime } from '../../lib/format';
import { openSettings } from '../../shell/actions';
import { pt } from '../../lib/screen';
import { Composer, Conversation, SiriGlyph } from './Conversation';

const IDEAS = ['Remind me to stretch in 20 minutes', 'What’s the weather this weekend?', 'Snap window left', 'Who designed the Golden Gate Bridge?', 'Translate good morning to Hindi', 'What is 18% of 2,450?'];

/** The Siri app: every conversation, with search and pins, and a place to have longer ones. */
export default function SiriApp({ win }: AppProps) {
  const chats = useSiri((s) => s.chats);
  const { newChat, pin, remove } = useSiri.getState();
  const [id, setId] = useState<string | null>((win.args?.chatId as string) ?? useSiri.getState().current ?? null);
  const [q, setQ] = useState('');
  const [attachment, setAttachment] = useState<SiriAttachment | null>(null);
  const [picking, setPicking] = useState(false);
  const model = useAi((s) => s.model);
  const chat = chats.find((c) => c.id === id);
  useWindowTitle(chat?.messages.length ? chat.title : 'Siri');
  useEffect(() => void refreshAi(), []);
  useEffect(() => {
    if (win.args?.chatId) setId(win.args.chatId as string);
  }, [win.args?._nonce, win.args?.chatId]);

  const start = () => {
    const c = newChat();
    setId(c);
    return c;
  };
  const ensure = () => (chat ? chat.id : start());
  const list = useMemo(() => {
    const query = q.trim().toLowerCase();
    return chats.filter((c) => c.messages.length && (!query || c.title.toLowerCase().includes(query) || c.messages.some((m) => m.text.toLowerCase().includes(query)))).sort((a, b) => b.updatedAt - a.updatedAt);
  }, [chats, q]);
  const day = 86400000;
  const groups: [string, SiriChat[]][] = [
    ['Pinned', list.filter((c) => c.pinned)],
    ['Today', list.filter((c) => !c.pinned && Date.now() - c.updatedAt < day)],
    ['Previous 7 Days', list.filter((c) => !c.pinned && Date.now() - c.updatedAt >= day && Date.now() - c.updatedAt < 7 * day)],
    ['Earlier', list.filter((c) => !c.pinned && Date.now() - c.updatedAt >= 7 * day)],
  ];

  useMenus(
    [
      { title: 'File', items: [{ label: 'New Chat', shortcut: 'mod+n', action: () => void start() }, { label: 'Attach File…', shortcut: 'mod+o', action: () => setPicking(true) }, { separator: true }, { label: chat?.pinned ? 'Unpin Chat' : 'Pin Chat', disabled: !chat, action: () => chat && pin(chat.id) }, { label: 'Delete Chat', disabled: !chat, action: () => chat && remove(chat.id) }] },
    ],
    [chat?.id, chat?.pinned],
  );

  return (
    <div className="flex h-full min-h-0 relative">
      <div className="w-[236px] flex-none sidebar hairline-r flex flex-col">
        <TitleBar showTitle={false}>
          <button className="tb-btn ml-auto" aria-label="New chat" title="New chat" onClick={start}>
            <MessageSquarePlus size={17} />
          </button>
        </TitleBar>
        <div className="px-3 pb-2">
          <SearchField width="100%" value={q} onChange={(e) => setQ(e.target.value)} onClear={() => setQ('')} aria-label="Search chats" />
        </div>
        <div className="scroll flex-1 px-[10px] pb-3">
          {groups.map(([label, items]) =>
            items.length ? (
              <div key={label}>
                <div className="sb-heading">{label}</div>
                {items.map((c) => (
                  <div
                    key={c.id}
                    className={`sb-item ${c.id === id ? 'active' : ''}`}
                    style={{ height: 32 }}
                    onClick={() => setId(c.id)}
                    onContextMenu={(e) => {
                      e.preventDefault();
                      const p = pt(e);
                      useSystem.getState().openContextMenu({ clientX: p.x, clientY: p.y }, [{ label: c.pinned ? 'Unpin' : 'Pin', action: () => pin(c.id) }, { separator: true }, { label: 'Delete', danger: true, action: () => remove(c.id) }]);
                    }}
                  >
                    <span className="truncate flex-1">{c.title}</span>
                    {c.pinned && <Pin size={12} className="faint" />}
                  </div>
                ))}
              </div>
            ) : null,
          )}
          {!list.length && <div className="text-[12px] muted p-3">{q ? 'No chats match.' : 'Your conversations will appear here.'}</div>}
        </div>
      </div>
      <div className="flex-1 min-w-0 flex flex-col app-surface">
        <TitleBar lights={false} title={chat?.messages.length ? chat.title : ''} className="!px-3">
          {!!chat?.messages.length && (
            <div className="tb-group ml-auto">
              <button className="tb-btn" aria-label={chat.pinned ? 'Unpin' : 'Pin'} onClick={() => pin(chat.id)}>
                <Pin size={15} fill={chat.pinned ? 'currentColor' : 'none'} />
              </button>
              <button className="tb-btn" aria-label="Delete chat" onClick={() => remove(chat.id)}>
                <Trash2 size={15} />
              </button>
            </div>
          )}
        </TitleBar>
        {chat?.messages.length ? (
          <Conversation chatId={chat.id} onAsk={(t) => void askSiri(chat.id, t)} className="flex-1 px-8 pt-3 pb-4" />
        ) : (
          <div className="flex-1 grid place-items-center px-8">
            <div className="flex flex-col items-center gap-4 text-center max-w-[460px]">
              <SiriGlyph size={74} live />
              <div className="text-[24px] font-bold tracking-tight">What can I help with?</div>
              <div className="flex flex-wrap gap-2 justify-center">
                {IDEAS.map((t) => (
                  <button key={t} className="siri-chip" onClick={() => void askSiri(ensure(), t)}>
                    {t}
                  </button>
                ))}
              </div>
              <div className="text-[11.5px] faint leading-snug">
                {model === 'available'
                  ? 'Open questions are answered by your browser’s own AI model, on this computer.'
                  : model === 'downloadable'
                    ? <>Your browser has an AI model it can run on this computer. <button className="link border-0 bg-transparent p-0" onClick={() => openSettings('siri')}>Set it up in Settings</button> for open questions.</>
                    : 'Siri controls this desktop and looks facts up on Wikipedia. Open-ended answers need a browser with a built-in AI model, such as the latest Chrome.'}
              </div>
            </div>
          </div>
        )}
        <div className="px-6 pb-5 pt-1">
          <div className="flex items-end gap-2">
            <button className="siri-round" aria-label="Attach a file" onClick={() => setPicking(true)}>
              <span className="text-[20px] leading-none -mt-[2px]">+</span>
            </button>
            <div className="flex-1 min-w-0">
              <Composer chatId={id} attachment={attachment} setAttachment={setAttachment} ensureChat={ensure} />
            </div>
          </div>
        </div>
      </div>
      {picking && (
        <OpenSheet
          title="Attach a document"
          filter={(n) => n.kind === 'file' && isTextMime(n.mime)}
          onCancel={() => setPicking(false)}
          onOpen={(fid) => {
            const n = useFs.getState().nodes[fid];
            setAttachment({ kind: 'file', name: n.name, text: '', fileId: fid });
            setPicking(false);
          }}
        />
      )}
    </div>
  );
}
