import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../api';
import type { Suggestion } from '../../shared/types';
import type { RuleChat } from './useRuleChat';

/**
 * The one rule inbox-sweep suggests from the owner's own past choices.
 * A failed or odd suggestions response means no suggestion, silently. A typed rule keeps the slot.
 */
export function useSuggestion(batchId: string, chat: RuleChat) {
  const [list, setList] = useState<Suggestion[]>([]);
  const [busy, setBusy] = useState(false);
  const latest = useRef(0);
  const batchRef = useRef(batchId);
  batchRef.current = batchId;

  const refetch = useCallback(async () => {
    const mine = ++latest.current;
    let next: Suggestion[] = [];
    try {
      const got = await api.suggestions(batchId);
      if (Array.isArray(got)) next = got;
    } catch { /* no suggestion */ }
    if (mine === latest.current) setList(next);
  }, [batchId]);

  useEffect(() => {
    setList([]);
    void refetch();
    return () => { latest.current++; };
  }, [refetch]);

  // A typed rule saved (or any rule deleted) may change what is already covered, so look again.
  const editsSeen = useRef(chat.ruleEdits);
  useEffect(() => {
    if (editsSeen.current === chat.ruleEdits) return;
    editsSeen.current = chat.ruleEdits;
    void refetch();
  }, [chat.ruleEdits, refetch]);

  const first = list[0] ?? null;
  const current = chat.pending || chat.reply ? null : first;

  const run = async (act: (s: Suggestion, same: () => boolean) => Promise<void>) => {
    if (!current || busy) return;
    const started = batchId;
    const same = () => batchRef.current === started;
    setBusy(true);
    try {
      await act(current, same);
    } catch (e) {
      if (same()) chat.notify(e instanceof Error && e.message ? e.message : 'Something went wrong. Try again.');
    } finally {
      if (same()) await refetch();
      setBusy(false);
    }
  };

  const apply = () => run(async (s, same) => {
    const r = await api.saveRules(batchId, [s.rule]);
    await chat.reload();
    if (!same()) return;
    chat.notify(r.batchOpen
      ? `Saved. Moved ${r.moved} ${r.moved === 1 ? 'email' : 'emails'} to proposals.`
      : 'Saved for future batches. This batch was left alone.');
  });
  const notNow = () => run((s) => api.dismissSuggestion(batchId, s, 'snooze').then(() => {}));
  const never = () => run((s) => api.dismissSuggestion(batchId, s, 'never').then(() => {}));

  return { current, busy, apply, notNow, never };
}
