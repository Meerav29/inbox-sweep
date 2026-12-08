import type { Dest, OwnerChoice, Rule, RuleAction, SuggestionDismissal } from '../../shared/types';

export const MIN_COUNT = 3;
export const WINDOW = 5;

const PUBLIC_DOMAINS = new Set([
  'gmail.com', 'googlemail.com', 'outlook.com', 'hotmail.com', 'yahoo.com',
  'icloud.com', 'me.com', 'aol.com', 'proton.me', 'protonmail.com',
]);

export function domainOf(fromAddress: string): string | undefined {
  const at = fromAddress.lastIndexOf('@');
  if (at < 0) return undefined;
  // Same rule as cleanDomain in shared/rules.ts, so a suggested rule is never one that saving rejects.
  const host = fromAddress.slice(at + 1).trim().toLowerCase().replace(/^\.+|\.+$/g, '');
  return host !== '' && !/\s/.test(host) && host.includes('.') ? host : undefined;
}

export function destToAction(dest: Dest): RuleAction {
  if (dest === 'archive') return { kind: 'archive' };
  if (dest === 'keep') return { kind: 'keep' };
  return { kind: 'file', folder: dest.slice('label:'.length) };
}

/** `history` is newest first. Returns domains whose latest choices consistently went to one dest. */
export function pickPatterns(
  history: OwnerChoice[],
  rules: Rule[],
  dismissals: SuggestionDismissal[],
  batchId: string,
): { domain: string; dest: Dest; count: number }[] {
  const byDomain = new Map<string, Dest[]>();
  for (const c of history) {
    const list = byDomain.get(c.domain);
    if (list) list.push(c.dest);
    else byDomain.set(c.domain, [c.dest]);
  }
  const ruled = new Set(rules.flatMap((r) => (r.match.domain !== undefined ? [r.match.domain.toLowerCase()] : [])));
  const dismissed = (domain: string, dest: Dest) =>
    dismissals.some((d) => d.domain === domain && d.dest === dest && (d.kind === 'never' || d.batchId === batchId));

  const picked: { domain: string; dest: Dest; count: number }[] = [];
  for (const [domain, dests] of byDomain) {
    const recent = dests.slice(0, WINDOW);
    const dest = recent[0]!;
    if (recent.length < MIN_COUNT || recent.some((d) => d !== dest)) continue;
    if (PUBLIC_DOMAINS.has(domain) || ruled.has(domain) || dismissed(domain, dest)) continue;
    picked.push({ domain, dest, count: recent.length });
  }
  // Map iteration keeps first-seen (newest) order and sort is stable, so ties stay newest first.
  return picked.sort((a, b) => b.count - a.count);
}
