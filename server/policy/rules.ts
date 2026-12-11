import { decide } from './decide';
import type { Dest, JevAnswers, NewRule, Outcome, Rule, Thresholds } from '../../shared/types';

export type RuleVerdict = { outcome: Outcome; ruleId?: string; neverArchive?: boolean; held?: { ruleId: string; reason: string } };

type EmailFacts = { fromAddress: string; subject: string; upcoming?: boolean };

export function ruleMatches(r: NewRule, email: EmailFacts, ageDays: number): boolean {
  const { domain, sender, subjectAny, minAgeDays } = r.match;
  if (domain === undefined && sender === undefined && !subjectAny?.length && minAgeDays === undefined) return false;
  const from = email.fromAddress.trim().toLowerCase();
  if (domain !== undefined) {
    const d = domain.toLowerCase();
    const host = from.slice(from.lastIndexOf('@') + 1);
    if (host !== d && !host.endsWith(`.${d}`)) return false;
  }
  if (sender !== undefined && from !== sender.toLowerCase()) return false;
  if (subjectAny?.length) {
    const s = email.subject.toLowerCase();
    if (!subjectAny.some((k) => s.includes(k.toLowerCase()))) return false;
  }
  if (minAgeDays !== undefined && ageDays < minAgeDays) return false;
  return true;
}

/** Why Jev's answers keep a rule from acting, or undefined when no guard trips. */
function guardReason(a: JevAnswers, t: Thresholds): string | undefined {
  if (a.failed) return 'Jev could not read it';
  const n = a.nouls;
  if (n.financial_exception >= t.guardNoul || n.money_movement >= t.guardNoul) return 'looks like a payment or money matter';
  if (n.automated_sender < t.guardNoul) return 'reads as written by a person';
  if (n.important >= t.guardNoul || n.important >= t.importantQueue || n.needs_reply >= t.needsReplyQueue) return 'looks important or needs a reply';
  return undefined;
}

function destFor(r: NewRule): Dest | undefined {
  switch (r.action.kind) {
    case 'archive': return 'archive';
    case 'keep': return 'keep';
    case 'file': return `label:${r.action.folder}`;
    case 'never_archive': return undefined;
  }
}

/** Rules only ever propose: the ordinary decide() outcome stands whenever a guard trips. */
export function decideWithRules(a: JevAnswers, ageDays: number, t: Thresholds, email: EmailFacts, rules: Rule[]): RuleVerdict {
  const base = decide(a, ageDays, t, email.upcoming);
  const matching = rules.filter((r) => ruleMatches(r, email, ageDays));
  if (matching.length === 0) return { outcome: base };

  const never = matching.find((r) => r.action.kind === 'never_archive');
  // never_archive cancels archive rules and any archive outcome; file and keep rules still apply.
  const downgrade = (o: Outcome): Outcome =>
    never && (o.kind === 'auto_archive' || (o.kind === 'proposed' && o.dest === 'archive'))
      ? { kind: 'queue', card: 'filing', suggestKeep: true }
      : o;
  const flag = never ? { neverArchive: true as const } : {};

  const candidates = matching.filter((r) => r.action.kind !== 'never_archive' && !(never && r.action.kind === 'archive'));
  const winner = [...candidates].sort((x, y) => y.createdAt.localeCompare(x.createdAt))[0];
  if (!winner) return { outcome: downgrade(base), ruleId: never!.id, ...flag };

  const reason = guardReason(a, t);
  if (reason) return { outcome: downgrade(base), held: { ruleId: winner.id, reason }, ...flag };
  return { outcome: { kind: 'proposed', dest: destFor(winner)! }, ruleId: winner.id, ...flag };
}
