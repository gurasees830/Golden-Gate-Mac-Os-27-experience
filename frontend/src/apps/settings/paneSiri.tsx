import { useEffect, useState } from 'react';
import { useSettings } from '../../stores/settings';
import { useSiri } from '../../stores/siri';
import { confirmDialog } from '../../stores/system';
import { downloadModel, refreshAi, useAi } from '../../lib/ai';
import { speak } from '../../lib/siri/engine';
import { Group, Popup, Row, Slider, Toggle } from '../../components/ui';
import { PaneHeader } from './Settings';
import { SiriGlyph } from '../siri/Conversation';
import { openApp } from '../../shell/actions';

export function SiriPane() {
  const s = useSettings((x) => x.siri);
  const patch = useSettings((x) => x.patch);
  const ai = useAi();
  const chats = useSiri((x) => x.chats.filter((c) => c.messages.length).length);
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);
  useEffect(() => {
    void refreshAi();
    if (typeof speechSynthesis === 'undefined') return;
    const load = () => setVoices(speechSynthesis.getVoices().filter((v) => v.lang.startsWith('en') || v.lang.startsWith(navigator.language.slice(0, 2))));
    load();
    speechSynthesis.addEventListener('voiceschanged', load);
    return () => speechSynthesis.removeEventListener('voiceschanged', load);
  }, []);
  const status = {
    unknown: 'Checking…',
    unavailable: 'Not available in this browser or on this computer',
    downloadable: 'Available to download',
    downloading: ai.progress != null ? `Downloading… ${Math.round(ai.progress * 100)}%` : 'Downloading…',
    available: 'Ready, runs on this computer',
  }[ai.model];
  return (
    <>
      <div className="flex justify-center mb-2"><SiriGlyph size={58} live /></div>
      <PaneHeader id="siri" title="Siri & Intelligence">Ask for things in Spotlight, from the menu bar or in the Siri app. This is Golden Gate’s own assistant, not Apple’s service.</PaneHeader>
      <Group>
        <Row label="Siri"><Toggle on={s.enabled} onChange={(v) => patch('siri', { enabled: v })} /></Row>
        <Row label="Conversations" sub={chats ? `${chats} saved in this browser` : 'None yet'}>
          <button className="btn" onClick={() => openApp('siri')}>Open Siri</button>
          <button className="btn" disabled={!chats} onClick={async () => { if (await confirmDialog('Delete all Siri conversations?', 'You can’t undo this.', 'Delete', { icon: 'warning' })) useSiri.setState({ chats: [], current: null }); }}>Delete All…</button>
        </Row>
      </Group>
      <Group title="On-Device Intelligence" footer="Uses the AI model built into your browser (currently Chrome 148 or later on a capable computer). Questions stay on this computer. The browser manages the download, which takes several gigabytes.">
        <Row label="Browser AI model" sub={status}>
          {ai.model === 'downloadable' && <button className="btn" onClick={async () => { if (await confirmDialog('Download the on-device AI model?', 'Your browser will download several gigabytes and keep the model on this computer for every site that asks to use it.', 'Download')) void downloadModel(); }}>Download…</button>}
          {ai.model === 'downloading' && <div className="spinner" />}
        </Row>
        <Row label="Answer open questions with it"><Toggle on={s.useModel} disabled={ai.model === 'unavailable'} onChange={(v) => patch('siri', { useModel: v })} /></Row>
        <Row label="Look things up online" sub="Wikipedia, Open‑Meteo and a free dictionary"><Toggle on={s.webAnswers} onChange={(v) => patch('siri', { webAnswers: v })} /></Row>
      </Group>
      <Group title="Voice">
        <Row label="Speak answers"><Toggle on={s.speak} onChange={(v) => patch('siri', { speak: v })} /></Row>
        <Row label="Voice">
          <Popup value={s.voice} onChange={(v) => patch('siri', { voice: v })} style={{ maxWidth: 240 }} options={[{ value: '', label: 'Automatic' }, ...voices.map((v) => ({ value: v.voiceURI, label: `${v.name} (${v.lang})` }))]} />
          <button className="btn" onClick={() => { const on = useSettings.getState().siri.speak; patch('siri', { speak: true }); speak('Hello. This is how I sound.'); patch('siri', { speak: on }); }}>Play</button>
        </Row>
        <Row label="Speaking pace">
          <span className="text-[11px] muted">Slow</span>
          <div className="w-[150px]"><Slider value={s.pace} min={0.7} max={1.5} step={0.05} onChange={(v) => patch('siri', { pace: v })} ariaLabel="Speaking pace" /></div>
          <span className="text-[11px] muted">Fast</span>
        </Row>
        <Row label="Expressivity">
          <span className="text-[11px] muted">Calm</span>
          <div className="w-[150px]"><Slider value={s.expressivity} onChange={(v) => patch('siri', { expressivity: v })} ariaLabel="Expressivity" /></div>
          <span className="text-[11px] muted">Lively</span>
        </Row>
      </Group>
    </>
  );
}
