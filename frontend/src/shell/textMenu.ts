import type { MenuItem } from '../types';
import { useSystem } from '../stores/system';
import { useSettings } from '../stores/settings';
import { openApp, openSiri } from './actions';
import { deskSize, pt, rectToDesk } from '../lib/screen';
import type { Tool } from '../lib/writing';
import { copyText } from '../lib/download';
import { openWritingTools, writingMenu } from './WritingTools';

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

/**
 * Works out what Writing Tools should work on: the selection, or without one the whole field, or the
 * paragraph in a note. Returns a function that opens the panel, or null when there is no text.
 */
function writingOn(el: Element | null, at?: { x: number; y: number }): ((tool: Tool) => void) | null {
  const field = el?.closest('input,textarea') ?? null;
  const rich = el?.closest<HTMLElement>('[contenteditable="true"]') ?? null;
  const spot = at ? { ...at, w: 0, h: 12 } : null;
  if (isField(field)) {
    if (field.type === 'password' || field.readOnly || field.disabled) return null;
    const whole = field.selectionStart === field.selectionEnd;
    const [from, to] = whole ? [0, field.value.length] : [field.selectionStart ?? 0, field.selectionEnd ?? 0];
    const text = field.value.slice(from, to);
    if (!text.trim()) return null;
    const select = () => {
      field.focus();
      field.setSelectionRange(from, to);
    };
    return (tool) => {
      select();
      openWritingTools({ tool, text, at: spot ?? lineOf(field, to), replace: (t) => { select(); document.execCommand('insertText', false, t); } });
    };
  }
  const s = document.getSelection();
  let range = s?.rangeCount ? s.getRangeAt(0).cloneRange() : null;
  if (rich && (!range || range.collapsed || !rich.contains(range.commonAncestorContainer))) {
    const node = el === rich ? (s?.anchorNode?.parentElement ?? rich) : el;
    const block = node?.closest('p,li,h1,h2,h3,h4,blockquote,pre,div') ?? rich;
    range = document.createRange();
    range.selectNodeContents(rich.contains(block) ? block : rich);
  }
  const text = range?.toString() && s ? (range.collapsed ? '' : textOf(range)) : '';
  if (!range || !text.trim()) return null;
  const held = range;
  const select = () => {
    rich?.focus();
    s?.removeAllRanges();
    s?.addRange(held);
  };
  return (tool) => {
    select();
    const box = rectToDesk(held.getBoundingClientRect());
    openWritingTools({ tool, text, at: box.w && box.h < deskSize().h * 0.7 ? box : (spot ?? box), replace: rich ? (t) => { select(); document.execCommand('insertText', false, t); } : undefined });
  };
}
/** Roughly where a line of a text field is on the desktop. */
function lineOf(field: Field, at: number) {
  const r = rectToDesk(field.getBoundingClientRect());
  if (field instanceof HTMLInputElement) return r;
  const css = getComputedStyle(field);
  const h = parseFloat(css.lineHeight) || 18;
  const y = parseFloat(css.paddingTop) + (field.value.slice(0, at).split('\n').length - 1) * h - field.scrollTop;
  return { x: r.x, y: r.y + Math.max(0, Math.min(r.h - h, y)), w: r.w, h };
}
/** The text of a range with its line breaks, which Range.toString() leaves out. */
function textOf(range: Range): string {
  const s = document.getSelection()!;
  const before = s.rangeCount ? s.getRangeAt(0).cloneRange() : null;
  s.removeAllRanges();
  s.addRange(range);
  const text = s.toString();
  s.removeAllRanges();
  if (before) s.addRange(before);
  return text;
}
/** Writing Tools from the Edit menu, for whatever has the insertion point. */
export function writeAtCursor(tool: Tool) {
  const start = writingOn(document.activeElement);
  if (start) start(tool);
  else useSystem.getState().showToast('Click in some text first, or select the part to work on.');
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
  if (siri && !secret) {
    const start = writingOn(target, pt(e));
    if (start) items.push({ separator: true }, writingMenu(start));
  }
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
