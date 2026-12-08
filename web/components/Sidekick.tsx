import { useEffect, useRef, useState } from 'react';
import { api } from '../api';
import { describeRule } from '../../shared/rules';
import type { Rule, SidekickPreview } from '../../shared/types';

interface Msg { id: number; from: 'you' | 'claude'; text: string }

const errText = (e: unknown) => (e instanceof Error && e.message ? e.message : 'Something went wrong. Try again.');

/** Chat panel for plain-English sort rules. Rules only propose: nothing is archived until the owner reviews it. */
export function Sidekick({ batchId }: { batchId: string }) {
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [pending, setPending] = useState<SidekickPreview | null>(null);
  const [rules, setRules] = useState<Rule[]>([]);
  const [open, setOpen] = useState(false);
  const nextId = useRef(0);
  const endRef = useRef<HTMLDivElement>(null);

  const say = (from: Msg['from'], t: string) => setMsgs((m) => [...m, { id: nextId.current++, from, text: t }]);
  const loadRules = () => api.rules().then(setRules).catch(() => {});

  useEffect(() => { void loadRules(); }, []);
  useEffect(() => { endRef.current?.scrollIntoView?.({ block: 'nearest' }); }, [msgs, pending]);

  async function send() {
    const message = text.trim();
    if (!message || busy) return;
    setText('');
    setPending(null);
    say('you', message);
    setBusy(true);
    try {
      const p = await api.sidekick(batchId, message);
      say('claude', p.reply);
      if (p.rules.length > 0) setPending(p);
    } catch (e) {
      say('claude', errText(e));
    } finally {
      setBusy(false);
    }
  }

  async function apply() {
    if (!pending || busy) return;
    setBusy(true);
    try {
      const r = await api.saveRules(batchId, pending.rules);
      say('claude', r.batchOpen
        ? `Saved. Moved ${r.moved} ${r.moved === 1 ? 'email' : 'emails'} to proposals.`
        : 'Saved for future batches. This batch was left alone.');
      setPending(null);
      void loadRules();
    } catch (e) {
      say('claude', errText(e));
    } finally {
      setBusy(false);
    }
  }

  async function remove(rule: Rule) {
    try {
      await api.deleteRule(rule.id);
      setRules((rs) => rs.filter((r) => r.id !== rule.id));
    } catch (e) {
      say('claude', errText(e));
    }
  }

  return (
    <section className="sk" aria-label="Sidekick">
      <div className="lbl"><span>Sidekick</span></div>
      <div className="sk-log" role="log" aria-label="Sidekick conversation">
        {msgs.length === 0 && <p className="sk-empty">Tell me how to sort mail, like "archive anything from news.example.com".</p>}
        {msgs.map((m) => <p key={m.id} className={`sk-msg ${m.from}`}>{m.text}</p>)}
        {pending && (
          <div className="sk-pending">
            <ul className="sk-rules">
              {pending.rules.map((r, i) => <li key={i}>{describeRule(r)}</li>)}
            </ul>
            <p className="sk-count">
              {pending.matches.length} {pending.matches.length === 1 ? 'email' : 'emails'} in this batch would be proposed.
            </p>
            {pending.held.length > 0 && (
              <ul className="sk-held" aria-label="Held back">
                {pending.held.map((h) => <li key={h.threadId}><span className="w">{h.subject}</span> <span>held back: {h.reason}</span></li>)}
              </ul>
            )}
            <div className="sk-actions">
              <button type="button" className="btn dark" disabled={busy} onClick={() => void apply()}>Apply</button>
              <button type="button" className="btn" disabled={busy} onClick={() => setPending(null)}>Cancel</button>
            </div>
          </div>
        )}
        <div ref={endRef} />
      </div>
      <div className="sk-compose">
        <textarea
          aria-label="Message to the sidekick" rows={2} maxLength={2000} value={text} disabled={busy}
          placeholder="Describe a rule"
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void send(); } }}
        />
        <button type="button" className="btn dark" disabled={busy || !text.trim()} onClick={() => void send()}>Send</button>
      </div>
      <div className="sk-saved">
        <button type="button" className="btn ghost" aria-expanded={open} onClick={() => setOpen(!open)}>Rules ({rules.length})</button>
        {open && (
          <ul className="sk-rules">
            {rules.map((r) => (
              <li key={r.id}>
                <span>{describeRule(r)}</span>
                <button type="button" className="btn ghost" aria-label={`Delete rule: ${describeRule(r)}`} onClick={() => void remove(r)}>Delete</button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
