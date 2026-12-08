import { useState } from 'react';
import { describeRule } from '../../shared/rules';
import type { RuleChat } from './useRuleChat';

/** What the rule would do to this batch, in plain words. */
export function matchLine(n: number): string {
  if (n === 0) return 'No emails in this batch match, but it will apply to future batches.';
  return `${n} ${n === 1 ? 'email' : 'emails'} in this batch would be proposed. It will apply to future batches too.`;
}

/** The proposal (or a one-line reply) from the bar, shown in the page where the owner is already looking. */
export function RuleCard({ chat }: { chat: RuleChat }) {
  const { pending, reply, busy } = chat;
  if (!pending && !reply) return null;
  return (
    <section className={pending ? 'rc prop' : 'rc'} aria-label="Rule" aria-live="polite">
      {pending ? (
        <>
          {reply && <p>{reply}</p>}
          <ul className="rc-rules">{pending.rules.map((r, i) => <li key={i}>{describeRule(r)}</li>)}</ul>
          <p className="rc-sub">{matchLine(pending.matches.length)}</p>
          {pending.held.length > 0 && (
            <ul className="rc-held" aria-label="Held back">
              {pending.held.map((h) => <li key={h.threadId}><span className="w">{h.subject}</span> <span>held back: {h.reason}</span></li>)}
            </ul>
          )}
          <div className="rc-actions">
            <button type="button" className="btn dark" disabled={busy} onClick={() => void chat.apply()}>Apply rule</button>
            <button type="button" className="btn" disabled={busy} onClick={chat.cancel}>Cancel</button>
          </div>
        </>
      ) : (
        <div className="rc-line">
          <span>{reply}</span>
          <button type="button" className="btn ghost" onClick={chat.dismiss}>Dismiss</button>
        </div>
      )}
    </section>
  );
}

/** Saved rules, behind a header chip. */
export function RulesChip({ chat }: { chat: RuleChat }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="rchip">
      <button type="button" className="btn" aria-expanded={open} onClick={() => setOpen(!open)}>Rules {chat.rules.length}</button>
      {open && (
        <div className="rchip-pop" role="group" aria-label="Saved rules">
          {chat.rules.length === 0 && <p className="rc-sub">No rules yet. Tell Jev how to sort below.</p>}
          <ul className="rc-rules">
            {chat.rules.map((r) => (
              <li key={r.id}>
                <span>{describeRule(r)}</span>
                <button type="button" className="btn ghost" aria-label={`Delete rule: ${describeRule(r)}`} onClick={() => void chat.remove(r)}>Delete</button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

/** Docked at the bottom of the screen. Plain-English sort rules go in here. */
export function RuleBar({ chat }: { chat: RuleChat }) {
  const { text, busy } = chat;
  return (
    <div className="rbar">
      <textarea
        aria-label="Tell Jev how to sort" rows={1} maxLength={2000} value={text} disabled={busy}
        placeholder="Tell Jev how to sort, like archive anything from news.example.com"
        onChange={(e) => chat.setText(e.target.value)}
        onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void chat.send(); } }}
      />
      <button type="button" className="btn dark" disabled={busy || !text.trim()} onClick={() => void chat.send()}>Send</button>
    </div>
  );
}
