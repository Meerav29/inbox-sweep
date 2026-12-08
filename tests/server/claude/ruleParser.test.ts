import { describe, it, expect, vi, afterEach } from 'vitest';
import type Anthropic from '@anthropic-ai/sdk';
import { ClaudeRuleParser, FakeRuleParser } from '../../../server/claude/ruleParser';

const APOLOGY = "Sorry, I couldn't read that. Try rephrasing.";
const MESSAGE = 'all PSE&G notices should be archived';

function stub(text: string) {
  const calls: any[] = [];
  const client = { messages: { create: async (args: any) => { calls.push(args); return { content: [{ type: 'text', text }] }; } } };
  return { client: client as unknown as Anthropic, calls };
}

const valid = JSON.stringify({
  reply: 'Got it, I will archive PSE&G mail.',
  rules: [{ match: { domain: 'pseg.com' }, action: { kind: 'archive' } }],
});

describe('ClaudeRuleParser', () => {
  it('turns valid JSON into rules with the owner message as source', async () => {
    const { client } = stub(valid);
    const out = await new ClaudeRuleParser('k', 'm', client).parse(MESSAGE, ['Bills']);
    expect(out.reply).toBe('Got it, I will archive PSE&G mail.');
    expect(out.rules).toEqual([{ match: { domain: 'pseg.com' }, action: { kind: 'archive' }, source: MESSAGE }]);
  });

  it('overwrites a source the model supplied', async () => {
    const { client } = stub(JSON.stringify({ reply: 'ok', rules: [{ match: { domain: 'a.com' }, action: { kind: 'keep' }, source: 'made up' }] }));
    const out = await new ClaudeRuleParser('k', 'm', client).parse(MESSAGE, []);
    expect(out.rules[0].source).toBe(MESSAGE);
  });

  it('parses code-fenced JSON', async () => {
    const { client } = stub('```json\n' + valid + '\n```');
    const out = await new ClaudeRuleParser('k', 'm', client).parse(MESSAGE, []);
    expect(out.rules).toHaveLength(1);
  });

  it('returns the apology for garbage text', async () => {
    const { client } = stub('I think you want to archive things.');
    expect(await new ClaudeRuleParser('k', 'm', client).parse(MESSAGE, [])).toEqual({ reply: APOLOGY, rules: [] });
  });

  it('returns the apology for JSON that is not the expected shape', async () => {
    const { client } = stub('[1,2]');
    expect(await new ClaudeRuleParser('k', 'm', client).parse(MESSAGE, [])).toEqual({ reply: APOLOGY, rules: [] });
  });

  it('drops a file rule for an unknown folder and says so in the reply', async () => {
    const { client } = stub(JSON.stringify({ reply: 'Filing it.', rules: [{ match: { domain: 'x.com' }, action: { kind: 'file', folder: 'Taxes' } }] }));
    const out = await new ClaudeRuleParser('k', 'm', client).parse('file x.com in Taxes', ['Bills']);
    expect(out.rules).toEqual([]);
    expect(out.reply).toContain('Filing it.');
    expect(out.reply).toContain('Taxes');
  });

  it('sends only the owner message and folder names to Claude', async () => {
    const { client, calls } = stub(valid);
    await new ClaudeRuleParser('k', 'mod', client).parse(MESSAGE, ['Bills', 'Travel']);
    expect(calls).toHaveLength(1);
    expect(calls[0].model).toBe('mod');
    expect(calls[0].messages).toHaveLength(1);
    const content = calls[0].messages[0].content as string;
    expect(content).toContain(MESSAGE);
    expect(content).toContain('Bills');
    expect(content).toContain('Travel');
    expect(content.replace(MESSAGE, '').replace('Bills', '').replace('Travel', '')).not.toMatch(/subject|body|from:/i);
    expect(calls[0].system).toContain('subjectAny');
    expect(calls[0].system).toContain('never_archive');
  });

  describe('client failures', () => {
    afterEach(() => vi.restoreAllMocks());
    const UNREACHABLE = "I couldn't reach Claude just now. Try again in a moment.";

    it('says Claude could not be reached when the client throws, and logs only the message', async () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      const client = { messages: { create: async () => { throw new Error('rate limited'); } } } as unknown as Anthropic;
      const out = await new ClaudeRuleParser('sk-secret-key', 'm', client).parse(MESSAGE, []);
      expect(out).toEqual({ reply: UNREACHABLE, rules: [] });
      expect(warn).toHaveBeenCalledTimes(1);
      const logged = JSON.stringify(warn.mock.calls);
      expect(logged).toContain('rate limited');
      expect(logged).not.toContain('sk-secret-key');
      expect(logged).not.toContain(MESSAGE);
    });

    it('keeps the apology for unparseable output and does not warn', async () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      const { client } = stub('nonsense');
      expect(await new ClaudeRuleParser('k', 'm', client).parse(MESSAGE, [])).toEqual({ reply: APOLOGY, rules: [] });
      expect(warn).not.toHaveBeenCalled();
    });
  });
});

describe('FakeRuleParser', () => {
  it('returns canned rules for an exact message', async () => {
    const rules = [{ match: { domain: 'a.com' }, action: { kind: 'archive' as const }, source: 'hi' }];
    expect((await new FakeRuleParser({ hi: rules }).parse('hi', [])).rules).toEqual(rules);
  });
  it('says it cannot match unknown messages', async () => {
    expect(await new FakeRuleParser().parse('what', [])).toEqual({ reply: "I can't match on that yet.", rules: [] });
  });
});
