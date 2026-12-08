// @vitest-environment jsdom
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { RuleBar, RuleCard, RulesChip } from '../../web/components/RuleBar';
import { useRuleChat } from '../../web/components/useRuleChat';
import type { NewRule, Rule, RuleSaveResult, SidekickPreview } from '../../shared/types';

function Harness({ batchId }: { batchId: string }) {
  const chat = useRuleChat(batchId);
  return <><RulesChip chat={chat} /><RuleCard chat={chat} /><RuleBar chat={chat} /></>;
}

const rule: NewRule = { match: { domain: 'news.com' }, action: { kind: 'archive' }, source: 'archive news.com' };
const stored: Rule = { ...rule, id: 'r1', createdAt: '2026-12-07T00:00:00Z' };
const preview = (o: Partial<SidekickPreview> = {}): SidekickPreview => ({
  reply: 'Got it, one rule.', rules: [rule],
  matches: [{ threadId: 't1', subject: 'Daily digest', to: 'archive' }, { threadId: 't2', subject: 'Weekly digest', to: 'archive' }],
  held: [{ threadId: 't3', subject: 'Bill overdue', reason: 'looks like a payment problem' }], batchOpen: true, ...o,
});

type Reply = { status: number; body: unknown };
let calls: { url: string; method: string; body?: any }[] = [];
let rulesList: Rule[];
let sidekickReply: () => Promise<Reply>;
let saveReply: Reply;
let rulesStatus: number;

beforeEach(() => {
  calls = [];
  rulesList = [stored];
  rulesStatus = 200;
  sidekickReply = async () => ({ status: 200, body: preview() });
  saveReply = { status: 200, body: { saved: [stored], moved: 2, batchOpen: true } satisfies RuleSaveResult };
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET';
    calls.push({ url, method, body: init?.body ? JSON.parse(String(init.body)) : undefined });
    let r: Reply = { status: 200, body: { ok: true } };
    if (url === '/api/rules' && method === 'GET') r = { status: rulesStatus, body: rulesStatus === 200 ? rulesList : { error: 'nope' } };
    else if (url.endsWith('/sidekick')) r = await sidekickReply();
    else if (url.endsWith('/rules') && method === 'POST') r = saveReply;
    else if (method === 'DELETE') rulesList = [];
    return new Response(JSON.stringify(r.body), { status: r.status });
  }));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const box = () => screen.getByLabelText('Tell Jev how to sort') as HTMLTextAreaElement;
async function send(text = 'archive news.com') {
  fireEvent.change(box(), { target: { value: text } });
  fireEvent.click(screen.getByRole('button', { name: 'Send' }));
}
const thread = () => screen.getByRole('region', { name: 'Rule' });

test('a sent message shows the reply, rule, match count and held reasons', async () => {
  render(<Harness batchId="b1" />);
  await send();
  expect(await screen.findByText('Got it, one rule.')).toBeTruthy();
  expect(screen.getByText('from news.com → archive')).toBeTruthy();
  expect(screen.getByText(/2 emails in this batch would be proposed. It will apply to future batches too./)).toBeTruthy();
  expect(screen.getByText('Bill overdue')).toBeTruthy();
  expect(screen.getByText(/looks like a payment problem/)).toBeTruthy();
  expect(calls.find((c) => c.url.endsWith('/sidekick'))?.body).toEqual({ message: 'archive news.com' });
});

test('a rule that matches nothing says so and still promises future batches', async () => {
  sidekickReply = async () => ({ status: 200, body: preview({ matches: [], held: [] }) });
  render(<Harness batchId="b1" />);
  await send();
  expect(await screen.findByText('No emails in this batch match, but it will apply to future batches.')).toBeTruthy();
});

test('Enter sends, Shift+Enter does not', async () => {
  render(<Harness batchId="b1" />);
  fireEvent.change(box(), { target: { value: 'hello' } });
  fireEvent.keyDown(box(), { key: 'Enter', shiftKey: true });
  expect(calls.some((c) => c.url.endsWith('/sidekick'))).toBe(false);
  fireEvent.keyDown(box(), { key: 'Enter' });
  await screen.findByText('Got it, one rule.');
  expect(box().value).toBe('');
});

test('Enter during IME composition does not send, and the box is capped at 2000 characters', async () => {
  render(<Harness batchId="b1" />);
  fireEvent.change(box(), { target: { value: 'konnichiwa' } });
  fireEvent.keyDown(box(), { key: 'Enter', isComposing: true });
  expect(calls.some((c) => c.url.endsWith('/sidekick'))).toBe(false);
  expect(box().maxLength).toBe(2000);
});

test('Apply saves the previewed rules and says what moved, then refreshes the rules', async () => {
  render(<Harness batchId="b1" />);
  await send();
  fireEvent.click(await screen.findByRole('button', { name: 'Apply rule' }));
  expect(await screen.findByText('Saved. Moved 2 emails to proposals.')).toBeTruthy();
  const save = calls.find((c) => c.url === '/api/batches/b1/rules' && c.method === 'POST');
  expect(save?.body).toEqual({ rules: [rule] });
  expect(screen.queryByRole('button', { name: 'Apply rule' })).toBeNull();
  expect(calls.filter((c) => c.url === '/api/rules' && c.method === 'GET').length).toBe(2);
});

test('Cancel clears the pending card without saving', async () => {
  render(<Harness batchId="b1" />);
  await send();
  fireEvent.click(await screen.findByRole('button', { name: 'Cancel' }));
  expect(screen.queryByRole('button', { name: 'Apply rule' })).toBeNull();
  expect(calls.some((c) => c.url.endsWith('/rules') && c.method === 'POST')).toBe(false);
});

test('a closed batch says it was left alone', async () => {
  saveReply = { status: 200, body: { saved: [stored], moved: 0, batchOpen: false } };
  render(<Harness batchId="b1" />);
  await send();
  fireEvent.click(await screen.findByRole('button', { name: 'Apply rule' }));
  expect(await screen.findByText('Saved for future batches. This batch was left alone.')).toBeTruthy();
});

test('a preview with no rules shows only the reply', async () => {
  sidekickReply = async () => ({ status: 200, body: preview({ reply: 'I could not turn that into a rule.', rules: [], matches: [], held: [] }) });
  render(<Harness batchId="b1" />);
  await send('what is the weather');
  expect(await screen.findByText('I could not turn that into a rule.')).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Apply rule' })).toBeNull();
  expect(screen.queryByRole('button', { name: 'Cancel' })).toBeNull();
});

test('Delete removes a rule from the list', async () => {
  render(<Harness batchId="b1" />);
  const toggle = await screen.findByRole('button', { name: /Rules 1/ });
  expect(toggle.getAttribute('aria-expanded')).toBe('false');
  fireEvent.click(toggle);
  expect(screen.getByText('from news.com → archive')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Delete rule: from news.com → archive' }));
  await waitFor(() => expect(screen.queryByText('from news.com → archive')).toBeNull());
  expect(calls.some((c) => c.url === '/api/rules/r1' && c.method === 'DELETE')).toBe(true);
  expect(screen.getByRole('button', { name: /Rules 0/ })).toBeTruthy();
});

test('a 503 shows the server message in the thread', async () => {
  sidekickReply = async () => ({ status: 503, body: { error: 'Sorting rules need an Anthropic key in .env.' } });
  render(<Harness batchId="b1" />);
  await send();
  expect(await screen.findByText('Sorting rules need an Anthropic key in .env.')).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Apply rule' })).toBeNull();
});

test('a failed Apply shows the message and keeps the pending card', async () => {
  saveReply = { status: 400, body: { error: 'Rules were invalid.' } };
  render(<Harness batchId="b1" />);
  await send();
  fireEvent.click(await screen.findByRole('button', { name: 'Apply rule' }));
  expect(await screen.findByText('Rules were invalid.')).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Apply rule' })).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Cancel' })).toBeTruthy();
});

test('Send is disabled while a request is pending', async () => {
  let release!: (r: Reply) => void;
  sidekickReply = () => new Promise<Reply>((res) => { release = res; });
  render(<Harness batchId="b1" />);
  await send();
  const btn = screen.getByRole('button', { name: 'Send' }) as HTMLButtonElement;
  expect(btn.disabled).toBe(true);
  expect(box().disabled).toBe(true);
  release({ status: 200, body: preview() });
  await screen.findByText('Got it, one rule.');
  expect(box().disabled).toBe(false);
});

test('a failing rules load does not break the panel', async () => {
  rulesStatus = 500;
  render(<Harness batchId="b1" />);
  expect(await screen.findByRole('button', { name: /Rules 0/ })).toBeTruthy();
  expect(box()).toBeTruthy();
});
