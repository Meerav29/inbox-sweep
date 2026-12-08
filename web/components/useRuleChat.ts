import { useCallback, useEffect, useMemo, useState } from 'react';
import { api } from '../api';
import type { Rule, SidekickPreview } from '../../shared/types';

const errText = (e: unknown) => (e instanceof Error && e.message ? e.message : 'Something went wrong. Try again.');

/**
 * State behind the rule bar: one message in, one reply or proposal out, plus the saved rules.
 * Rules only propose, so nothing leaves the inbox until the owner reviews the batch.
 */
export function useRuleChat(batchId: string) {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [reply, setReply] = useState<string | null>(null);
  const [pending, setPending] = useState<SidekickPreview | null>(null);
  const [rules, setRules] = useState<Rule[]>([]);
  /** Bumps when a typed rule is saved or a rule deleted, so the suggestion can look again. */
  const [ruleEdits, setRuleEdits] = useState(0);

  const loadRules = useCallback(() => api.rules().then(setRules).catch(() => {}), []);
  useEffect(() => { void loadRules(); }, [loadRules]);
  // A different batch starts a clean conversation.
  useEffect(() => { setText(''); setReply(null); setPending(null); }, [batchId]);

  const send = async () => {
    const message = text.trim();
    if (!message || busy) return;
    setText('');
    setPending(null);
    setReply(null);
    setBusy(true);
    try {
      const p = await api.sidekick(batchId, message);
      setReply(p.reply);
      if (p.rules.length > 0) setPending(p);
    } catch (e) {
      setReply(errText(e));
    } finally {
      setBusy(false);
    }
  };

  const apply = async () => {
    if (!pending || busy) return;
    setBusy(true);
    try {
      const r = await api.saveRules(batchId, pending.rules);
      setReply(r.batchOpen
        ? `Saved. Moved ${r.moved} ${r.moved === 1 ? 'email' : 'emails'} to proposals.`
        : 'Saved for future batches. This batch was left alone.');
      setPending(null);
      void loadRules();
      setRuleEdits((n) => n + 1);
    } catch (e) {
      setReply(errText(e));
    } finally {
      setBusy(false);
    }
  };

  const reload = loadRules;
  const notify = (message: string) => setReply(message);

  const cancel = () => { setPending(null); setReply(null); };

  const remove = async (rule: Rule) => {
    try {
      await api.deleteRule(rule.id);
      setRules((rs) => rs.filter((r) => r.id !== rule.id));
      setRuleEdits((n) => n + 1);
    } catch (e) {
      setReply(errText(e));
    }
  };

  /** Emails the pending rule would move, so the board can outline them. */
  const matched = useMemo(() => new Set((pending?.matches ?? []).map((m) => m.threadId)), [pending]);

  return { text, setText, busy, reply, pending, rules, ruleEdits, matched, send, apply, cancel, remove, reload, notify, dismiss: () => setReply(null) };
}

export type RuleChat = ReturnType<typeof useRuleChat>;
