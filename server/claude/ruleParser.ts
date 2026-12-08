import Anthropic from '@anthropic-ai/sdk';
import type { NewRule } from '../../shared/types';
import { validateNewRules } from '../../shared/rules';

export type ParsedRules = { reply: string; rules: NewRule[] };
export interface RuleParser { parse(message: string, folders: string[]): Promise<ParsedRules> }

const APOLOGY = "Sorry, I couldn't read that. Try rephrasing.";
const UNREACHABLE = "I couldn't reach Claude just now. Try again in a moment.";

const SYSTEM = `You turn an email owner's chat message into structured inbox rules. You see only their message and their folder names, never any email.
Reply with JSON only, no other text: {"reply": string, "rules": [...]}.
"reply" is one or two plain sentences telling the owner what you understood.
Each rule is {"match": {...}, "action": {...}}.
match may use any of these fields, and at least one is required:
- "domain": the sender's domain, like "pseg.com"
- "sender": one full sender address, like "bills@pseg.com"
- "subjectAny": a list of words or phrases; the rule applies if the subject contains any of them
- "minAgeDays": the email must be at least this many days old
action is one of:
- {"kind": "archive"}: remove it from the inbox
- {"kind": "keep"}: leave it in the inbox
- {"kind": "file", "folder": "<one of the owner's folders>"}: move it into that folder
- {"kind": "never_archive"}: never archive these, even if other rules would
Only ask for what these fields can express. If the request is fuzzy or needs anything else (for example "emails that seem important", message content, or a folder that is not listed), return "rules": [] and set "reply" to say you can't match on that yet. Never invent folders.`;

function parseReply(raw: string): { reply: string; rules: unknown } | null {
  const body = raw.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
  let v: unknown;
  try { v = JSON.parse(body); } catch { return null; }
  if (typeof v !== 'object' || v === null || Array.isArray(v)) return null;
  const o = v as Record<string, unknown>;
  if (typeof o.reply !== 'string') return null;
  return { reply: o.reply, rules: o.rules };
}

export class ClaudeRuleParser implements RuleParser {
  private client: Anthropic;
  constructor(apiKey: string, private model: string, client?: Anthropic) {
    this.client = client ?? new Anthropic({ apiKey });
  }
  async parse(message: string, folders: string[]): Promise<ParsedRules> {
    let res;
    try {
      res = await this.client.messages.create({
        model: this.model, max_tokens: 800, system: SYSTEM,
        messages: [{ role: 'user', content: `Folders: ${folders.length ? folders.join(', ') : '(none)'}\nMessage: ${message}` }],
      });
    } catch (e) {
      // The message only: never the key or the request body.
      console.warn(`Sidekick: the Claude call failed: ${e instanceof Error ? e.message : 'unknown error'}`);
      return { reply: UNREACHABLE, rules: [] };
    }
    const text = res.content.flatMap((b) => (b.type === 'text' ? [b.text] : [])).join('');
    const parsed = parseReply(text);
    if (!parsed) return { reply: APOLOGY, rules: [] };
    const { rules, problems } = validateNewRules(parsed.rules, folders);
    return {
      reply: [parsed.reply, ...problems].join(' '),
      rules: rules.map((r) => ({ ...r, source: message })),
    };
  }
}

export class FakeRuleParser implements RuleParser {
  constructor(private canned: Record<string, NewRule[]> = {}) {}
  async parse(message: string, _folders: string[] = []): Promise<ParsedRules> {
    const rules = this.canned[message];
    if (rules) return { reply: 'Got it.', rules };
    return { reply: "I can't match on that yet.", rules: [] };
  }
}
