import type { NewRule, RuleAction, RuleMatch } from './types';

function describeMatch(m: RuleMatch): string {
  const parts: string[] = [];
  if (m.domain) parts.push(`from ${m.domain}`);
  if (m.sender) parts.push(`from ${m.sender}`);
  if (m.subjectAny?.length) parts.push(`subject has ${m.subjectAny.join(' or ')}`);
  if (m.minAgeDays !== undefined) parts.push(`${m.minAgeDays}+ days old`);
  return parts.join(', ');
}

function describeAction(a: RuleAction): string {
  switch (a.kind) {
    case 'archive': return 'archive';
    case 'keep': return 'keep in inbox';
    case 'file': return `file in ${a.folder}`;
    case 'never_archive': return 'never archive';
  }
}

export function describeRule(r: NewRule): string {
  return `${describeMatch(r.match)} → ${describeAction(r.action)}`;
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

function cleanMatch(raw: unknown): RuleMatch {
  const m: RuleMatch = {};
  if (!isObj(raw)) return m;
  if (typeof raw.domain === 'string' && raw.domain.trim()) m.domain = raw.domain.trim().toLowerCase();
  if (typeof raw.sender === 'string' && raw.sender.trim()) m.sender = raw.sender.trim().toLowerCase();
  if (Array.isArray(raw.subjectAny)) {
    const words = raw.subjectAny.filter((w): w is string => typeof w === 'string' && w.trim() !== '').map((w) => w.trim());
    if (words.length) m.subjectAny = words;
  }
  if (typeof raw.minAgeDays === 'number' && Number.isFinite(raw.minAgeDays) && raw.minAgeDays >= 0) m.minAgeDays = raw.minAgeDays;
  return m;
}

/** Keeps the rules that are usable and says, in plain words, why each other one was dropped. */
export function validateNewRules(raw: unknown, folders: string[]): { rules: NewRule[]; problems: string[] } {
  const rules: NewRule[] = [];
  const problems: string[] = [];
  for (const item of Array.isArray(raw) ? raw : []) {
    const r = isObj(item) ? item : {};
    const match = cleanMatch(r.match);
    if (Object.keys(match).length === 0) { problems.push('Skipped a rule that did not say which emails it applies to.'); continue; }
    const source = typeof r.source === 'string' ? r.source : '';
    const a = isObj(r.action) ? r.action : {};
    if (a.kind === 'archive' || a.kind === 'keep' || a.kind === 'never_archive') {
      rules.push({ match, action: { kind: a.kind }, source });
    } else if (a.kind === 'file') {
      const asked = typeof a.folder === 'string' ? a.folder.trim() : '';
      const folder = folders.find((f) => f.toLowerCase() === asked.toLowerCase());
      if (!folder) { problems.push(`Skipped a rule that files into "${asked}", which is not one of your folders.`); continue; }
      rules.push({ match, action: { kind: 'file', folder }, source });
    } else {
      problems.push('Skipped a rule that did not say what to do with the emails.');
    }
  }
  return { rules, problems };
}
