import type { MenuItem } from '../types';
import { useSystem } from '../stores/system';
import { useSettings } from '../stores/settings';
import { openApp, openSiri } from './actions';
import { pt } from '../lib/screen';
import { copyText } from '../lib/download';

/**
 * The right-click menu for text. Replaces the browser's own menu so a text field feels like one on
 * a Mac: Look Up, Translate, Search, the usual editing commands, and Ask Siri.
 */
type Field = HTMLInputElement | HTMLTextAreaElement;
const isField = (el: Element | null): el is Field => (el instanceof HTMLInputElement && !['checkbox', 'radio', 'range', 'button', 'file', 'color'].includes(el.type)) || el instanceof HTMLTextAreaElement;

export function selectedText(target?: Element | null): string {
  const el = target ?? document.activeElement;
  if (isField(el)) return el.type === 'password' ? '' : el.value.slice(el.selectionStart ?? 0, el.selectionEnd ?? 0);
  return document.getSelection()?.toString() ?? '';
}

export function openTextMenu(e: MouseEvent | React.MouseEvent): boolean {
  const target = e.target as HTMLElement;
  // Shift + right-click still gives the browser's menu, for spelling suggestions
  if (e.shiftKey || target.closest('[data-own-keys],.xterm')) return false;
  const field = target.closest('input,textarea') as Field | null;
  const rich = target.closest('[contenteditable="true"]') as HTMLElement | null;
  const editable = !!rich || (isField(field) && !field.readOnly && !field.disabled);
  const text = selectedText(field).trim();
  if (!editable && !text) return false;

  const host = rich ?? field;
  const range = rich ? document.getSelection()?.getRangeAt?.(0)?.cloneRange() : null;
  const back = () => {
    host?.focus();
    if (range) {
      const s = document.getSelection();
      s?.removeAllRanges();
      s?.addRange(range);
    }
  };
  const exec = (cmd: string, value?: string) => () => {
    back();
    document.execCommand(cmd, false, value);
  };
  const secret = field instanceof HTMLInputElement && field.type === 'password';
  const siri = useSettings.getState().siri.enabled;
  const short = text.length > 22 ? `${text.slice(0, 20)}…` : text;
  const items: MenuItem[] = [];
  if (text && !secret) {
    items.push({ label: `Look Up “${short}”`, action: () => openSiri(null, text.split(/\s+/).length === 1 ? `define ${text}` : `tell me about ${text}`) });
    if (siri) items.push({ label: 'Translate', submenu: ['Hindi', 'Spanish', 'French', 'German', 'Japanese', 'Punjabi', 'Marathi', 'English'].map((l) => ({ label: l, action: () => openSiri(null, `translate ${text.replace(/\s+/g, ' ').slice(0, 400)} to ${l}`) })) });
    items.push({ label: 'Search the Web', action: () => openApp('safari', { url: `golden-gate://search?q=${encodeURIComponent(text)}` }) }, { separator: true });
  }
  if (editable) items.push({ label: 'Cut', shortcut: 'mod+x', disabled: !text || secret, action: exec('cut') });
  items.push({ label: 'Copy', shortcut: 'mod+c', disabled: !text || secret, action: () => (editable ? exec('copy')() : void copyText(text)) });
  if (editable) {
    items.push({
      label: 'Paste',
      shortcut: 'mod+v',
      action: async () => {
        try {
          const t = await navigator.clipboard.readText();
          exec('insertText', t)();
        } catch {
          useSystem.getState().showToast('Press Ctrl+V (⌘V on a Mac) to paste.');
        }
      },
    });
    items.push({ label: 'Select All', shortcut: 'mod+a', action: exec('selectAll') });
  }
  if (rich)
    items.push(
      { separator: true },
      { label: 'Font', submenu: [{ label: 'Bold', shortcut: 'mod+b', action: exec('bold') }, { label: 'Italic', shortcut: 'mod+i', action: exec('italic') }, { label: 'Underline', shortcut: 'mod+u', action: exec('underline') }, { label: 'Strikethrough', action: exec('strikeThrough') }] },
    );
  if (text && siri && !secret) {
    const a = { kind: 'text' as const, name: `“${short}”`, text };
    items.push(
      { separator: true },
      { label: 'Ask Siri…', action: () => openSiri(a) },
      { label: 'Summarize', disabled: text.length < 160, action: () => openSiri(a, 'Summarise this') },
    );
    if (typeof speechSynthesis !== 'undefined')
      items.push({
        label: 'Speech',
        submenu: [
          { label: 'Start Speaking', action: () => { speechSynthesis.cancel(); speechSynthesis.speak(new SpeechSynthesisUtterance(text)); } },
          { label: 'Stop Speaking', action: () => speechSynthesis.cancel() },
        ],
      });
  }
  e.preventDefault();
  const p = pt(e);
  useSystem.getState().openContextMenu({ clientX: p.x, clientY: p.y }, items);
  return true;
}
