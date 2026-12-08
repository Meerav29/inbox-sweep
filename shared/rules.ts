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

/** Normalises a domain the way Gmail addresses read: "@PSEG.com." and "a@pseg.com" both mean pseg.com. Null if unusable. */
function cleanDomain(v: string): string | null {
  let d = v.trim().toLowerCase();
  if (d.includes('@')) d = d.slice(d.lastIndexOf('@') + 1);
  d = d.replace(/^\.+|\.+$/g, '');
  return d && !/\s/.test(d) && d.includes('.') ? d : null;
}

/** "Name <A@B.com>" and "a@b.com" both give a@b.com. */
function cleanSender(v: string): string {
  const t = v.trim();
  const angled = /<([^<>]*)>/.exec(t);
  return (angled ? angled[1] : t).trim().toLowerCase();
}

/** Returns the cleaned match, or null (after noting why in `problems`) when a field is unusable. A bad field never widens a rule. */
function cleanMatch(raw: unknown, problems: string[]): RuleMatch | null {
  const m: RuleMatch = {};
  if (!isObj(raw)) return m;
  if (typeof raw.domain === 'string' && raw.domain.trim()) {
    const d = cleanDomain(raw.domain);
    if (!d) { problems.push(`Skipped a rule with a sender domain I could not use ("${raw.domain.trim()}"). A domain looks like pseg.com.`); return null; }
    m.domain = d;
  }
  if (typeof raw.sender === 'string' && raw.sender.trim()) {
    const s = cleanSender(raw.sender);
    if (s) m.sender = s;
  }
  if (raw.subjectAny !== undefined && raw.subjectAny !== null) {
    const list = typeof raw.subjectAny === 'string' ? [raw.subjectAny] : raw.subjectAny;
    if (!Array.isArray(list) || list.some((w) => typeof w !== 'string')) {
      problems.push('Skipped a rule whose subject words I could not read.');
      return null;
    }
    const words = (list as string[]).map((w) => w.trim()).filter((w) => w !== '');
    if (words.length) m.subjectAny = words;
  }
  if (raw.minAgeDays !== undefined && raw.minAgeDays !== null) {
    const n = typeof raw.minAgeDays === 'string' && raw.minAgeDays.trim() !== '' ? Number(raw.minAgeDays) : raw.minAgeDays;
    if (typeof n !== 'number' || !Number.isFinite(n) || n < 0) {
      problems.push('Skipped a rule whose minimum age in days I could not read.');
      return null;
    }
    if (n > 0) m.minAgeDays = n; // 0 days filters nothing, so it counts as not provided
  }
  return m;
}

/** Keeps the rules that are usable and says, in plain words, why each other one was dropped. */
export function validateNewRules(raw: unknown, folders: string[]): { rules: NewRule[]; problems: string[] } {
  const rules: NewRule[] = [];
  const problems: string[] = [];
  for (const item of Array.isArray(raw) ? raw : []) {
    const r = isObj(item) ? item : {};
    const match = cleanMatch(r.match, problems);
    if (!match) continue;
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
