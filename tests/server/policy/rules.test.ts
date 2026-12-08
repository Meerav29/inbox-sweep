import { describe, expect, test } from 'vitest';
import { decide } from '../../../server/policy/decide';
import { decideWithRules, ruleMatches } from '../../../server/policy/rules';
import { describeRule, validateNewRules } from '../../../shared/rules';
import { DEFAULT_SETTINGS, NOUL_IDS } from '../../../shared/types';
import type { JevAnswers, NewRule, NoulId, Rule } from '../../../shared/types';

const T = DEFAULT_SETTINGS.thresholds;

function ans(nouls: Partial<Record<NoulId, number>> = {}, extra: Partial<JevAnswers> = {}): JevAnswers {
  const base = Object.fromEntries(NOUL_IDS.map((k) => [k, 0])) as Record<NoulId, number>;
  base.automated_sender = 0.95;
  base.bulk_marketing = 0.97;
  return { nouls: { ...base, ...nouls }, destination: { choice: 'archive', confidence: 0.9, probabilities: { keep: 0.05 } }, ...extra };
}

let seq = 0;
function rule(match: NewRule['match'], action: NewRule['action'], createdAt = '2026-12-01T00:00:00Z'): Rule {
  seq += 1;
  return { id: `r${seq}`, createdAt, match, action, source: 'test' };
}

const EMAIL = { fromAddress: 'bills@pseg.com', subject: 'Your statement' };

describe('ruleMatches', () => {
  const m = (match: NewRule['match'], email = EMAIL, age = 10) => ruleMatches(rule(match, { kind: 'archive' }), email, age);
  test('domain matches itself and subdomains, not lookalikes', () => {
    expect(m({ domain: 'pseg.com' }, { fromAddress: 'a@pseg.com', subject: '' })).toBe(true);
    expect(m({ domain: 'pseg.com' }, { fromAddress: 'a@e.pseg.com', subject: '' })).toBe(true);
    expect(m({ domain: 'pseg.com' }, { fromAddress: 'a@notpseg.com', subject: '' })).toBe(false);
  });
  test('sender is exact and case-insensitive', () => {
    expect(m({ sender: 'bills@pseg.com' }, { fromAddress: 'Bills@PSEG.com', subject: '' })).toBe(true);
    expect(m({ sender: 'bills@pseg.com' }, { fromAddress: 'x@pseg.com', subject: '' })).toBe(false);
  });
  test('subjectAny is a case-insensitive substring match on any keyword', () => {
    expect(m({ subjectAny: ['bill'] }, { fromAddress: 'a@b.com', subject: 'Your BILL is ready' })).toBe(true);
    expect(m({ subjectAny: ['receipt', 'bill'] }, { fromAddress: 'a@b.com', subject: 'Your BILL is ready' })).toBe(true);
    expect(m({ subjectAny: ['receipt'] }, { fromAddress: 'a@b.com', subject: 'Your BILL is ready' })).toBe(false);
  });
  test('minAgeDays is inclusive', () => {
    expect(m({ minAgeDays: 30 }, EMAIL, 29)).toBe(false);
    expect(m({ minAgeDays: 30 }, EMAIL, 30)).toBe(true);
  });
  test('fields are ANDed', () => {
    expect(m({ domain: 'pseg.com', minAgeDays: 30 }, EMAIL, 29)).toBe(false);
    expect(m({ domain: 'pseg.com', minAgeDays: 30 }, EMAIL, 30)).toBe(true);
  });
  test('empty match never matches', () => expect(m({})).toBe(false));
});

describe('decideWithRules', () => {
  const pseg = { domain: 'pseg.com' };
  test('archive rule proposes archive', () =>
    expect(decideWithRules(ans(), 10, T, EMAIL, [rule(pseg, { kind: 'archive' })]).outcome).toEqual({ kind: 'proposed', dest: 'archive' }));
  test('file rule proposes the label', () =>
    expect(decideWithRules(ans(), 10, T, EMAIL, [rule(pseg, { kind: 'file', folder: 'Notices' })]).outcome).toEqual({ kind: 'proposed', dest: 'label:Notices' }));
  test('keep rule proposes keep', () =>
    expect(decideWithRules(ans(), 10, T, EMAIL, [rule(pseg, { kind: 'keep' })]).outcome).toEqual({ kind: 'proposed', dest: 'keep' }));

  const heldCases: [string, JevAnswers, string][] = [
    ['financial_exception', ans({ financial_exception: 0.6 }), 'looks like a payment or money matter'],
    ['money_movement', ans({ money_movement: 0.6 }), 'looks like a payment or money matter'],
    ['automated_sender', ans({ automated_sender: 0.3 }), 'reads as written by a person'],
    ['important', ans({ important: 0.75 }), 'looks important or needs a reply'],
    ['needs_reply', ans({ needs_reply: 0.8 }), 'looks important or needs a reply'],
    ['failed', ans({}, { failed: true }), 'Jev could not read it'],
  ];
  test.each(heldCases)('guard %s holds the rule and keeps the ordinary outcome', (_n, a, reason) => {
    const r = rule(pseg, { kind: 'archive' });
    const v = decideWithRules(a, 10, T, EMAIL, [r]);
    expect(v.outcome).toEqual(decide(a, 10, T));
    expect(v.held).toEqual({ ruleId: r.id, reason });
    expect(v.ruleId).toBeUndefined();
  });

  test('never_archive turns an auto-archive into a keep-suggested queue card', () => {
    const a = ans();
    expect(decide(a, 30, T)).toEqual({ kind: 'auto_archive' });
    const r = rule(pseg, { kind: 'never_archive' });
    expect(decideWithRules(a, 30, T, EMAIL, [r])).toEqual({ outcome: { kind: 'queue', card: 'filing', suggestKeep: true }, ruleId: r.id, neverArchive: true });
  });
  test('never_archive cancels a matching archive rule', () => {
    const v = decideWithRules(ans(), 30, T, EMAIL, [rule(pseg, { kind: 'archive' }, '2026-12-05T00:00:00Z'), rule(pseg, { kind: 'never_archive' }, '2026-12-01T00:00:00Z')]);
    expect(v.neverArchive).toBe(true);
    expect(v.outcome).toEqual({ kind: 'queue', card: 'filing', suggestKeep: true });
  });
  test('never_archive still lets a matching file rule propose its folder', () => {
    const v = decideWithRules(ans(), 30, T, EMAIL, [rule(pseg, { kind: 'never_archive' }), rule(pseg, { kind: 'file', folder: 'Notices' })]);
    expect(v.outcome).toEqual({ kind: 'proposed', dest: 'label:Notices' });
    expect(v.neverArchive).toBe(true);
  });
  test('never_archive still lets a matching keep rule propose keep', () => {
    const v = decideWithRules(ans(), 30, T, EMAIL, [rule(pseg, { kind: 'never_archive' }), rule(pseg, { kind: 'keep' })]);
    expect(v.outcome).toEqual({ kind: 'proposed', dest: 'keep' });
    expect(v.neverArchive).toBe(true);
  });
  test('never_archive plus an archive rule on an auto-archive base gives the keep-suggested filing card', () => {
    const a = ans();
    expect(decide(a, 30, T)).toEqual({ kind: 'auto_archive' });
    const v = decideWithRules(a, 30, T, EMAIL, [rule(pseg, { kind: 'never_archive' }), rule(pseg, { kind: 'archive' })]);
    expect(v.outcome).toEqual({ kind: 'queue', card: 'filing', suggestKeep: true });
    expect(v.neverArchive).toBe(true);
  });
  test('never_archive plus a file rule on a guard-tripped email is held and never archives', () => {
    const a = ans({ financial_exception: 0.6 });
    const f = rule(pseg, { kind: 'file', folder: 'Notices' });
    const v = decideWithRules(a, 30, T, EMAIL, [rule(pseg, { kind: 'never_archive' }), f]);
    expect(v.held).toEqual({ ruleId: f.id, reason: 'looks like a payment or money matter' });
    expect(v.outcome.kind).not.toBe('auto_archive');
    expect(v.outcome).not.toEqual({ kind: 'proposed', dest: 'archive' });
    expect(v.neverArchive).toBe(true);
  });
  test('newest createdAt wins between two file rules', () => {
    const v = decideWithRules(ans(), 10, T, EMAIL, [
      rule(pseg, { kind: 'file', folder: 'Old' }, '2026-12-01T00:00:00Z'),
      rule(pseg, { kind: 'file', folder: 'New' }, '2026-12-03T00:00:00Z'),
    ]);
    expect(v.outcome).toEqual({ kind: 'proposed', dest: 'label:New' });
  });
  test('no rules, or none matching, equals decide()', () => {
    expect(decideWithRules(ans(), 30, T, EMAIL, [])).toEqual({ outcome: decide(ans(), 30, T) });
    expect(decideWithRules(ans(), 30, T, EMAIL, [rule({ domain: 'other.com' }, { kind: 'archive' })])).toEqual({ outcome: decide(ans(), 30, T) });
  });
});

describe('validateNewRules', () => {
  const folders = ['Notices', 'Travel'];
  test('drops a rule with an empty match', () => {
    const { rules, problems } = validateNewRules([{ match: {}, action: { kind: 'archive' } }], folders);
    expect(rules).toEqual([]);
    expect(problems).toHaveLength(1);
  });
  test('drops a file rule into an unknown folder and names it', () => {
    const { rules, problems } = validateNewRules([{ match: { domain: 'a.com' }, action: { kind: 'file', folder: 'Taxes' } }], folders);
    expect(rules).toEqual([]);
    expect(problems[0]).toContain('Taxes');
  });
  test('drops an unknown action', () => {
    const { rules, problems } = validateNewRules([{ match: { domain: 'a.com' }, action: { kind: 'delete' } }], folders);
    expect(rules).toEqual([]);
    expect(problems).toHaveLength(1);
  });
  test('canonicalises the folder spelling and defaults source', () => {
    const { rules, problems } = validateNewRules([{ match: { domain: 'A.com' }, action: { kind: 'file', folder: 'notices' } }], folders);
    expect(problems).toEqual([]);
    expect(rules).toEqual([{ match: { domain: 'a.com' }, action: { kind: 'file', folder: 'Notices' }, source: '' }]);
  });
});

describe('validateNewRules normalisation and strictness', () => {
  const one = (match: unknown) => validateNewRules([{ match, action: { kind: 'archive' } }], []);
  test.each([
    ['@pseg.com', 'pseg.com'], ['PSEG.com.', 'pseg.com'], ['a@pseg.com', 'pseg.com'], ['  @News.Example.com. ', 'news.example.com'],
  ])('cleans domain %s', (input, want) => {
    const { rules, problems } = one({ domain: input });
    expect(problems).toEqual([]);
    expect(rules[0].match).toEqual({ domain: want });
  });
  test('extracts the address from Name <addr>', () => {
    expect(one({ sender: 'Name <A@B.com>' }).rules[0].match).toEqual({ sender: 'a@b.com' });
  });
  test.each(['pseg', 'pseg .com', 'a b.com'])('rejects domain %s', (d) => {
    const { rules, problems } = one({ domain: d });
    expect(rules).toEqual([]);
    expect(problems).toHaveLength(1);
  });
  test('coerces a string subjectAny and a numeric-string minAgeDays', () => {
    expect(one({ domain: 'a.com', subjectAny: 'bill', minAgeDays: '30' }).rules[0].match)
      .toEqual({ domain: 'a.com', subjectAny: ['bill'], minAgeDays: 30 });
  });
  test.each([
    [{ domain: 'a.com', subjectAny: [1, 2] }],
    [{ domain: 'a.com', subjectAny: 5 }],
    [{ domain: 'a.com', minAgeDays: -3 }],
    [{ domain: 'a.com', minAgeDays: 'soon' }],
    [{ domain: 'a.com', minAgeDays: Infinity }],
    [{ domain: 'a.com', minAgeDays: true }],
  ])('drops the rule (not the field) for bad optional field %j', (match) => {
    const { rules, problems } = one(match);
    expect(rules).toEqual([]);
    expect(problems).toHaveLength(1);
  });
  test('minAgeDays 0 counts as not provided', () => {
    expect(one({ minAgeDays: 0 }).rules).toEqual([]);
    expect(one({ minAgeDays: 0 }).problems).toHaveLength(1);
    expect(one({ domain: 'a.com', minAgeDays: 0 }).rules[0].match).toEqual({ domain: 'a.com' });
  });
});

describe('describeRule', () => {
  test('reads plainly', () => {
    expect(describeRule({ match: { domain: 'pseg.com' }, action: { kind: 'archive' }, source: '' })).toBe('from pseg.com → archive');
    expect(describeRule({ match: { subjectAny: ['bill'], minAgeDays: 30 }, action: { kind: 'file', folder: 'Notices' }, source: '' }))
      .toBe('subject has bill, 30+ days old → file in Notices');
  });
});
