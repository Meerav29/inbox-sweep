// @vitest-environment jsdom
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { RuleBar, RuleCard } from '../../web/components/RuleBar';
import { SuggestionCard } from '../../web/components/SuggestionCard';
import { useRuleChat } from '../../web/components/useRuleChat';
import { useSuggestion } from '../../web/components/useSuggestion';
import type { NewRule, Suggestion, SidekickPreview } from '../../shared/types';

function Harness({ batchId }: { batchId: string }) {
  const chat = useRuleChat(batchId);
  const s = useSuggestion(batchId, chat);
  return <><RuleCard chat={chat} /><SuggestionCard s={s} /><RuleBar chat={chat} /></>;
}

const rule: NewRule = { match: { domain: 'news.com' }, action: { kind: 'archive' }, source: 'Suggested from your choices' };
const sug = (o: Partial<Suggestion> = {}): Suggestion => ({ domain: 'news.com', dest: 'archive', count: 4, rule, matches: 2, ...o });
const typed: NewRule = { match: { domain: 'typed.com' }, action: { kind: 'archive' }, source: 'archive typed.com' };
const preview: SidekickPreview = { reply: 'Got it, one rule.', rules: [typed], matches: [], held: [], batchOpen: true };

let calls: { url: string; method: string; body?: any }[] = [];
let queue: { status: number; body: unknown }[];

beforeEach(() => {
  calls = [];
  queue = [{ status: 200, body: [sug()] }];
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET';
    calls.push({ url, method, body: init?.body ? JSON.parse(String(init.body)) : undefined });
    let r: { status: number; body: unknown } = { status: 200, body: { ok: true } };
    if (url === '/api/rules' && method === 'GET') r = { status: 200, body: [] };
    else if (url.endsWith('/suggestions')) r = queue.length > 1 ? queue.shift()! : queue[0];
    else if (url.endsWith('/sidekick')) r = { status: 200, body: preview };
    else if (url.endsWith('/rules') && method === 'POST') r = { status: 200, body: { saved: [], moved: 2, batchOpen: true } };
    return new Response(JSON.stringify(r.body), { status: r.status });
  }));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const suggestionFetches = () => calls.filter((c) => c.url === '/api/batches/b1/suggestions').length;
const card = () => screen.findByRole('region', { name: 'Suggested rule' });

test('shows the sentence, the match line and three buttons for one suggestion', async () => {
  render(<Harness batchId="b1" />);
  await card();
  expect(screen.getByText("You've filed 4 emails from news.com to Archive. Make it a rule?")).toBeTruthy();
  expect(screen.getByText(/2 emails in this batch would be proposed/)).toBeTruthy();
  for (const name of ['Apply', 'Not now', 'Never suggest this']) expect(screen.getByRole('button', { name })).toBeTruthy();
});

test('Apply posts the rule, shows the saved reply and refetches', async () => {
  queue = [{ status: 200, body: [sug()] }, { status: 200, body: [] }];
  render(<Harness batchId="b1" />);
  fireEvent.click(await screen.findByRole('button', { name: 'Apply' }));
  expect(await screen.findByText('Saved. Moved 2 emails to proposals.')).toBeTruthy();
  expect(calls.find((c) => c.url === '/api/batches/b1/rules' && c.method === 'POST')?.body).toEqual({ rules: [rule] });
  await waitFor(() => expect(screen.queryByRole('region', { name: 'Suggested rule' })).toBeNull());
  expect(suggestionFetches()).toBe(2);
  expect(calls.filter((c) => c.url === '/api/rules' && c.method === 'GET').length).toBe(2);
});

test('Not now snoozes and Never dismisses for good, and the card goes after the refetch', async () => {
  for (const [name, kind] of [['Not now', 'snooze'], ['Never suggest this', 'never']] as const) {
    calls = [];
    queue = [{ status: 200, body: [sug()] }, { status: 200, body: [] }];
    render(<Harness batchId="b1" />);
    fireEvent.click(await screen.findByRole('button', { name }));
    await waitFor(() => expect(screen.queryByRole('region', { name: 'Suggested rule' })).toBeNull());
    expect(calls.find((c) => c.url === '/api/suggestions/dismiss')?.body).toEqual({ batchId: 'b1', domain: 'news.com', dest: 'archive', kind });
    cleanup();
  }
});

test('a pending typed proposal keeps the slot until it is cancelled', async () => {
  render(<Harness batchId="b1" />);
  await card();
  fireEvent.change(screen.getByLabelText('Tell Jev how to sort'), { target: { value: 'archive typed.com' } });
  fireEvent.click(screen.getByRole('button', { name: 'Send' }));
  await screen.findByText('Got it, one rule.');
  expect(screen.queryByRole('region', { name: 'Suggested rule' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  expect(await card()).toBeTruthy();
});

test('a failing suggestions request shows nothing and no error', async () => {
  queue = [{ status: 500, body: { error: 'boom' } }];
  render(<Harness batchId="b1" />);
  await waitFor(() => expect(suggestionFetches()).toBe(1));
  expect(screen.queryByRole('region', { name: 'Suggested rule' })).toBeNull();
  expect(screen.queryByText('boom')).toBeNull();
  expect(screen.queryByRole('region', { name: 'Rule' })).toBeNull();
});

test('an action in flight when the batch changes does not overwrite the new batch', async () => {
  let release!: () => void;
  const gate = new Promise<void>((r) => { release = r; });
  const inner = globalThis.fetch as unknown as (u: string, i?: RequestInit) => Promise<Response>;
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    if (url === '/api/suggestions/dismiss') await gate;
    if (url === '/api/batches/b2/suggestions') {
      calls.push({ url, method: 'GET' });
      return new Response(JSON.stringify([sug({ domain: 'other.com' })]), { status: 200 });
    }
    return inner(url, init);
  }));
  const { rerender } = render(<Harness batchId="b1" />);
  fireEvent.click(await screen.findByRole('button', { name: 'Not now' }));
  rerender(<Harness batchId="b2" />);
  await screen.findByText(/from other.com/);
  release();
  await waitFor(() => expect(calls.some((c) => c.url === '/api/suggestions/dismiss')).toBe(true));
  await new Promise((r) => setTimeout(r, 20));
  expect(screen.getByText(/from other.com/)).toBeTruthy();
  expect(calls.filter((c) => c.url === '/api/batches/b1/suggestions').length).toBe(1);
});

test('after a typed rule is applied the suggestions are refetched and a covered one stays gone', async () => {
  render(<Harness batchId="b1" />);
  await card();
  const before = suggestionFetches();
  fireEvent.change(screen.getByLabelText('Tell Jev how to sort'), { target: { value: 'archive news.com' } });
  fireEvent.click(screen.getByRole('button', { name: 'Send' }));
  await screen.findByText('Got it, one rule.');
  queue = [{ status: 200, body: [] }]; // the server now sees a rule covering news.com
  fireEvent.click(screen.getByRole('button', { name: 'Apply rule' }));
  expect(await screen.findByText('Saved. Moved 2 emails to proposals.')).toBeTruthy();
  await waitFor(() => expect(suggestionFetches()).toBeGreaterThan(before));
  fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }));
  expect(screen.queryByRole('region', { name: 'Suggested rule' })).toBeNull();
});

test('a suggestion that matches nothing in this batch says so', async () => {
  queue = [{ status: 200, body: [sug({ matches: 0 })] }];
  render(<Harness batchId="b1" />);
  await card();
  expect(screen.getByText('No emails in this batch match, but it will apply to future batches.')).toBeTruthy();
});
