import { describe, it, expect } from 'vitest';
import { isQuestion, parseDuration, parseIntent } from '../lib/siri/intents';
import { convert } from '../lib/units';
import { keySentences } from '../lib/ai';

const now = new Date(2026, 11, 24, 10, 0); // Thursday
const ask = (t: string) => parseIntent(t, now);

describe('Siri understands requests', () => {
  it('opens, quits and hides apps', () => {
    expect(ask('open notes')).toEqual({ do: 'open', name: 'notes' });
    expect(ask('Hey Siri, launch the calculator app')).toEqual({ do: 'open', name: 'calculator' });
    expect(ask('quit safari')).toEqual({ do: 'quit', name: 'safari' });
    expect(ask('open bluetooth settings')).toEqual({ do: 'settings', name: 'bluetooth' });
  });
  it('switches settings on and off', () => {
    expect(ask('turn on dark mode')).toEqual({ do: 'toggle', what: 'dark', on: true });
    expect(ask('Turn off Wi-Fi')).toEqual({ do: 'toggle', what: 'wifi', on: false });
    expect(ask('light mode')).toEqual({ do: 'toggle', what: 'dark', on: false });
    expect(ask('set volume to 40%')).toEqual({ do: 'level', what: 'volume', to: 0.4 });
    expect(ask('make the screen brighter')).toEqual({ do: 'level', what: 'brightness', by: 0.15 });
  });
  it('sets timers and alarms', () => {
    expect(ask('set a timer for 10 minutes')).toMatchObject({ do: 'timer', ms: 600000, label: '' });
    expect(ask('set a 1 hour and 20 minute timer')).toMatchObject({ do: 'timer', ms: 4800000 });
    expect(ask('set a timer for 5 minutes called pasta')).toMatchObject({ do: 'timer', ms: 300000, label: 'pasta' });
    expect(ask('wake me up at 6:30 am')).toEqual({ do: 'alarm', hour: 6, minute: 30, label: '' });
    expect(parseDuration('half an hour')).toBe(1800000);
  });
  it('makes reminders, relative and absolute', () => {
    expect(ask('remind me to stretch in 20 minutes')).toEqual({ do: 'remind', title: 'Stretch', due: now.getTime() + 1200000, hasTime: true });
    const r = ask('remind me to call mom tomorrow at 5pm');
    expect(r).toMatchObject({ do: 'remind', title: 'Call mom', hasTime: true });
    expect(new Date((r as { due: number }).due)).toEqual(new Date(2026, 11, 25, 17, 0));
    expect(ask('remind me to buy milk')).toMatchObject({ title: 'Buy milk', due: null });
  });
  it('adds events and reads the calendar', () => {
    const e = ask('schedule lunch with Sam tomorrow at 1pm');
    expect(e).toMatchObject({ do: 'event', title: 'Lunch with Sam', allDay: false });
    expect(new Date((e as { start: number }).start)).toEqual(new Date(2026, 11, 25, 13, 0));
    expect(ask("what's on my calendar tomorrow")).toEqual({ do: 'agenda', when: 'tomorrow' });
  });
  it('does maths, units, time and weather', () => {
    expect(ask('what is 18% of 2,450?')).toEqual({ do: 'math', expr: '18/100*2450' });
    expect(ask('what is 12 times 7')).toMatchObject({ do: 'math' });
    expect(ask('5 miles in km')).toMatchObject({ do: 'convert' });
    expect(ask('what time is it in Tokyo?')).toEqual({ do: 'time', place: 'tokyo' });
    expect(ask('weather in London tomorrow')).toEqual({ do: 'weather', place: 'london', day: 1 });
    expect(ask('will it rain on saturday?')).toEqual({ do: 'weather', place: null, day: 2 });
    expect(ask('how many days until Christmas')).toMatchObject({ do: 'until' });
  });
  it('arranges windows', () => {
    expect(ask('snap window left')).toEqual({ do: 'window', what: 'left' });
    expect(ask('mission control')).toEqual({ do: 'window', what: 'mission' });
    expect(ask('show desktop')).toEqual({ do: 'window', what: 'desktop' });
  });
  it('translates and looks things up', () => {
    expect(ask('translate good morning to French')).toEqual({ do: 'translate', text: 'good morning', to: 'fr', lang: 'french' });
    expect(ask('Who was Ada Lovelace?')).toEqual({ do: 'lookup', topic: 'Ada Lovelace' });
    expect(ask('define serendipity')).toEqual({ do: 'define', word: 'serendipity' });
  });
  it('leaves open questions for the model', () => {
    expect(ask('write a haiku about bridges')).toBeNull();
  });
  it('tells questions from searches', () => {
    expect(isQuestion('notes')).toBe(false);
    expect(isQuestion('system settings')).toBe(false);
    expect(isQuestion('how do bridges stay up')).toBe(true);
    expect(isQuestion('turn on dark mode')).toBe(true);
  });
});

describe('conversions and summaries', () => {
  it('converts both ways, including temperature', () => {
    expect(convert('5 miles in km')!.result).toBeCloseTo(8.04672);
    expect(convert('72 f to c')!.result).toBeCloseTo(22.222, 2);
    expect(convert('0 c in f')!.result).toBeCloseTo(32);
    expect(convert('2 gb in mb')!.result).toBeCloseTo(2000);
    expect(convert('5 miles in kg')).toBeNull();
  });
  it('picks key sentences in order', () => {
    const t = 'The bridge opened in 1937. It is painted orange. The bridge is a suspension bridge with two tall towers. Lunch was nice. Engineers admire the bridge and its towers.';
    const s = keySentences(t, 2);
    expect(s).toContain('bridge');
    expect(s).not.toContain('Lunch');
  });
});
