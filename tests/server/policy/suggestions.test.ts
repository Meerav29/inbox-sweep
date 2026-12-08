import { describe, expect, test } from 'vitest';
import { destToAction, domainOf, pickPatterns } from '../../../server/policy/suggestions';
import type { Dest, OwnerChoice, Rule, SuggestionDismissal } from '../../../shared/types';

const ch = (domain: string, dest: Dest): OwnerChoice => ({ domain, dest });
const many = (domain: string, dest: Dest, n: number) => Array.from({ length: n }, () => ch(domain, dest));

function rule(domain: string, action: Rule['action'] = { kind: 'archive' }): Rule {
  return { id: 'r1', createdAt: '2026-12-01T00:00:00Z', match: { domain }, action, source: 'test' };
}

describe('pickPatterns', () => {
  test('three consistent choices qualify, two do not', () => {
    expect(pickPatterns(many('chase.com', 'label:Finance', 3), [], [], 'b1')).toEqual([{ domain: 'chase.com', dest: 'label:Finance', count: 3 }]);
    expect(pickPatterns(many('chase.com', 'label:Finance', 2), [], [], 'b1')).toEqual([]);
  });

  test('the latest five must agree', () => {
    const disagree = [ch('chase.com', 'archive'), ...many('chase.com', 'label:Finance', 3)];
    expect(pickPatterns(disagree, [], [], 'b1')).toEqual([]);
  });

  test('a sixth, older, differing choice is outside the window', () => {
    const h = [...many('chase.com', 'label:Finance', 5), ch('chase.com', 'archive')];
    expect(pickPatterns(h, [], [], 'b1')).toEqual([{ domain: 'chase.com', dest: 'label:Finance', count: 5 }]);
  });

  test('public mail domains are never suggested', () => {
    expect(pickPatterns(many('gmail.com', 'archive', 10), [], [], 'b1')).toEqual([]);
  });

  test('an existing rule on the domain suppresses it, any action, any case', () => {
    const h = many('chase.com', 'archive', 3);
    expect(pickPatterns(h, [rule('Chase.COM', { kind: 'keep' })], [], 'b1')).toEqual([]);
  });

  test('a never dismissal suppresses for any batch; a snooze only for its batch', () => {
    const h = many('chase.com', 'archive', 3);
    const d = (kind: 'never' | 'snooze'): SuggestionDismissal => ({ domain: 'chase.com', dest: 'archive', kind, batchId: 'b1' });
    expect(pickPatterns(h, [], [d('never')], 'b2')).toEqual([]);
    expect(pickPatterns(h, [], [d('snooze')], 'b1')).toEqual([]);
    expect(pickPatterns(h, [], [d('snooze')], 'b2')).toHaveLength(1);
  });

  test('a dismissal for a different dest does not suppress', () => {
    const h = many('chase.com', 'archive', 3);
    expect(pickPatterns(h, [], [{ domain: 'chase.com', dest: 'keep', kind: 'never', batchId: 'b1' }], 'b1')).toHaveLength(1);
  });

  test('orders by count, then by the domain seen newest', () => {
    const h = [...many('a.com', 'archive', 3), ...many('b.com', 'archive', 4), ...many('c.com', 'archive', 4)];
    expect(pickPatterns(h, [], [], 'b1').map((p) => p.domain)).toEqual(['b.com', 'c.com', 'a.com']);
  });
});

describe('domainOf', () => {
  test('lowercases the host after the last @', () => {
    expect(domainOf('Bills@E.Chase.COM')).toBe('e.chase.com');
  });
  test('undefined without @ or with an empty host', () => {
    expect(domainOf('nobody')).toBeUndefined();
    expect(domainOf('x@')).toBeUndefined();
  });
  test('undefined for a host cleanDomain would reject (no dot, or only dots after trimming)', () => {
    expect(domainOf('x@localhost')).toBeUndefined();
    expect(domainOf('x@.')).toBeUndefined();
    expect(domainOf('x@a b.com')).toBeUndefined();
    expect(domainOf('x@news.com.')).toBe('news.com');
  });
});

describe('destToAction', () => {
  test('maps each dest', () => {
    expect(destToAction('archive')).toEqual({ kind: 'archive' });
    expect(destToAction('keep')).toEqual({ kind: 'keep' });
    expect(destToAction('label:Finance')).toEqual({ kind: 'file', folder: 'Finance' });
  });
});
