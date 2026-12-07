# Sidekick Rules Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A chat sidekick in the session and board screens that turns plain-English instructions into stored, structured sort rules, applied (as proposals only) to the current batch and every later batch.

**Architecture:** Claude parses a message into `NewRule[]`; a pure `decideWithRules` layer wraps the existing `decide()` and applies rules deterministically (guards win, `never_archive` is cautious). The runner re-evaluates a batch from stored Jev answers (no new Jev calls) for preview and apply. Rules live in a new SQLite table, reached through new REST routes and a React `Sidekick` component.

**Tech Stack:** TypeScript, Hono, better-sqlite3, React + Vite, vitest, `@anthropic-ai/sdk` (already installed).

**Spec:** `docs/superpowers/specs/2026-12-07-sidekick-rules-design.md`

## Global Constraints

- Branch `feat/sidekick-rules` (worktree `C:\Users\meera\Github-Projects\jev-sweep-sidekick`) cut from `main`. Never include anything from `local/owner-rules`.
- Rules only ever **propose**; never auto-archive and never write to Gmail directly. Gmail changes happen only through the existing board apply.
- Guards win: financial_exception / money_movement >= `guardNoul`, `automated_sender` < `guardNoul`, `important` >= `guardNoul`, `important` >= `importantQueue`, `needs_reply` >= `needsReplyQueue`, or a failed Jev answer. A guard-tripped email is "held back" and gets the ordinary `decide()` outcome.
- `never_archive`: matching email is never auto-archived or proposed for archive (becomes a filing card with `suggestKeep: true`); if already `archive` in this batch it is moved to `keep`. It also cancels any matching `archive` rule.
- Decisions with `who: 'you'` are never changed by a rule. Statuses `applied`, `skipped`, `failed` are never changed.
- Claude sees only the owner's message and the folder names, never email content.
- Match semantics: all given fields must hold (AND). `domain` matches the domain and its subdomains (`e.pseg.com` yes, `notpseg.com` no), lowercase compare. `sender` is the exact address, lowercase. `subjectAny` is any keyword as a case-insensitive substring. `minAgeDays` is `ageDays >= n`. At least one field required.
- Tie-break among matching rules: `never_archive` first, then newest `createdAt`.
- Commits end with `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`; never override the git email. Never print or request API keys.
- Run `npm test` and `npm run typecheck` before each commit.

## Review Focus

- A lookalike sender (`notpseg.com`) must not match a `pseg.com` rule (Task 1).
- A rule message Claude cannot express (fuzzy, or names a folder that does not exist) yields no rule and a plain reply, never a throw (Task 3).
- Confirming a rule when the batch is `applying`/`applied` saves the rule and moves nothing (Task 4).
- An owner-resolved card or board move is untouched by a later rule (Task 2).
- Anthropic key missing: sidekick endpoint returns 503 with a clear message and the rest of the app works (Task 4); the panel shows that message (Task 5).

## File Structure

- `shared/types.ts` (modify): `Rule`, `NewRule`, `RuleMatch`, `RuleAction`, `SidekickPreview`, `RuleSaveResult`.
- `shared/rules.ts` (create): `describeRule`, `validateNewRules` (shared by server and any client use).
- `server/policy/rules.ts` (create): `ruleMatches`, `decideWithRules`.
- `server/db/repo.ts` (modify): `rules` table and CRUD.
- `server/claude/ruleParser.ts` (create): `RuleParser`, `ClaudeRuleParser`, `FakeRuleParser`.
- `server/session/runner.ts` (modify): use `decideWithRules`, `previewRules`, `applyRules`, `move` option.
- `server/services.ts`, `server/routes.ts` (modify): parser wiring and four routes.
- `web/api.ts` (modify), `web/components/Sidekick.tsx` (create), `web/screens/Session.tsx`, `web/screens/Board.tsx`, `web/styles/app.css` (modify).

---

### Task 1: Rule types and the pure rules layer

**Files:**
- Modify: `shared/types.ts`
- Create: `shared/rules.ts`, `server/policy/rules.ts`
- Test: `tests/server/policy/rules.test.ts`

**Interfaces:**
- Produces (in `shared/types.ts`):
  - `RuleAction = { kind: 'archive' } | { kind: 'keep' } | { kind: 'file'; folder: string } | { kind: 'never_archive' }`
  - `RuleMatch = { domain?: string; sender?: string; subjectAny?: string[]; minAgeDays?: number }`
  - `NewRule = { match: RuleMatch; action: RuleAction; source: string }` (`source` = the owner's sentence)
  - `Rule = NewRule & { id: string; createdAt: string }`
  - `SidekickPreview = { reply: string; rules: NewRule[]; matches: { threadId: string; subject: string; to: Dest }[]; held: { threadId: string; subject: string; reason: string }[]; batchOpen: boolean }`
  - `RuleSaveResult = { saved: Rule[]; moved: number; batchOpen: boolean }`
- Produces (`shared/rules.ts`): `describeRule(r: NewRule): string` (e.g. `"from pseg.com → archive"`, `"subject has bill, 30+ days old → file in Notices"`); `validateNewRules(raw: unknown, folders: string[]): { rules: NewRule[]; problems: string[] }` (drops a rule with no match field, an unknown action, or a `file` folder not in `folders` case-insensitively, canonicalising the folder name to the listed spelling; each drop adds a plain-language string to `problems`).
- Produces (`server/policy/rules.ts`):
  - `ruleMatches(r: NewRule, email: { fromAddress: string; subject: string }, ageDays: number): boolean`
  - `type RuleVerdict = { outcome: Outcome; ruleId?: string; neverArchive?: boolean; held?: { ruleId: string; reason: string } }`
  - `decideWithRules(a: JevAnswers, ageDays: number, t: Thresholds, email: { fromAddress: string; subject: string }, rules: Rule[]): RuleVerdict`. With no matching rule it returns `{ outcome: decide(a, ageDays, t) }`.

- [ ] **Step 1: Write failing tests** in `tests/server/policy/rules.test.ts` with a helper that builds `JevAnswers` (all nouls 0, then overrides) and a `Rule` factory. Tests, with assertions:
  - `ruleMatches`: `domain:'pseg.com'` matches `a@pseg.com` and `a@e.pseg.com`, not `a@notpseg.com`; `sender` exact/case-insensitive; `subjectAny:['bill']` matches "Your BILL is ready"; `minAgeDays:30` false at 29, true at 30; two fields are ANDed; empty match never matches.
  - `decideWithRules`: matching `archive` rule on a clean automated email → `{kind:'proposed', dest:'archive'}`; `file` → `dest:'label:Notices'`; `keep` → `dest:'keep'`; `financial_exception: 0.6` + matching archive rule → outcome equals `decide()` result and `held.reason` is a non-empty string; `automated_sender: 0.3` → held; `important: 0.75` → held; failed answers → held; `never_archive` on an answers set where `decide()` returns `auto_archive` → `{kind:'queue', card:'filing', suggestKeep:true}` with `neverArchive: true`; `never_archive` plus a matching `archive` rule → still never archives; two matching file rules → newest `createdAt` wins; no rules → equals `decide()`.
  - `validateNewRules`: empty match dropped with a problem; `file` into unknown folder dropped with a problem naming the folder; folder `notices` canonicalised to `Notices`.
- [ ] **Step 2: Run** `npx vitest run tests/server/policy/rules.test.ts`. Expected: FAIL (modules missing).
- [ ] **Step 3: Implement** the types, `shared/rules.ts` and `server/policy/rules.ts` exactly per the Interfaces. Held reasons are fixed strings: `"looks like a payment or money matter"`, `"reads as written by a person"`, `"looks important or needs a reply"`, `"Jev could not read it"`.
- [ ] **Step 4: Run** the same command plus `npm run typecheck`. Expected: PASS.
- [ ] **Step 5: Commit** `feat: sidekick rule types and the rules decision layer`.

---

### Task 2: Storage and runner integration

**Files:**
- Modify: `server/db/repo.ts`, `server/session/runner.ts`
- Test: `tests/server/db/repo.test.ts`, `tests/server/session/runner.test.ts`

**Interfaces:**
- Consumes: Task 1 types and `decideWithRules`.
- Produces on `Repo`: `listRules(): Rule[]` (oldest first), `addRules(rules: NewRule[]): Rule[]` (assigns `id` via `randomUUID`, `createdAt` ISO now), `deleteRule(id: string): boolean`. New table `rules(id TEXT PRIMARY KEY, created_at TEXT NOT NULL, source TEXT NOT NULL, match TEXT NOT NULL, action TEXT NOT NULL)` in `SCHEMA` (JSON columns), created idempotently like the others.
- Produces on `BatchRunner`:
  - `move(batchId, threadId, dest, opts?: { who?: 'jev' | 'you' })`: default stays `'you'`.
  - `previewRules(batchId: string, extra: NewRule[]): { matches: { threadId: string; subject: string; to: Dest }[]; held: { threadId: string; subject: string; reason: string }[] }` (pure: no writes, no events).
  - `applyRules(batchId: string): number` (re-evaluates with `repo.listRules()`, performs the moves, returns how many emails changed).
  - Both use one private `planRules(s, rules)` that, for each email with a Jev answer, calls `decideWithRules` and yields a target: verdict `proposed` → its dest; `neverArchive` with an existing decision whose dest is `archive` → `keep`; otherwise no change. Eligible emails: waiting (queue or current) or decided with `who:'jev'` and status `proposed` or `auto_applied` whose dest differs from the target. Held verdicts go to `held` (only for eligible emails). Preview sets `extra` rules' ids to `preview-<i>` and `createdAt` to now.
- `act()` and the resume path (`decide(...)` at the two existing call sites) switch to `decideWithRules(..., { fromAddress: email.fromAddress, subject: email.subject }, repo.listRules())` and use `.outcome`.

- [ ] **Step 1: Write failing tests.** Repo: `addRules` then `listRules` round-trips match/action/source with ids; `deleteRule` returns true then false; rules survive reopening the db file. Runner (follow the existing `runner.test.ts` setup with the fake inbox and `FakeJev`; pick a fixture sender): with a saved `archive` rule for a fixture sender, a fresh batch records that sender's email as `proposed` → `archive` with `who:'jev'`; `previewRules` for a new rule lists the matching waiting emails and writes nothing (decisions and queue unchanged); `applyRules` turns a waiting card into a `proposed` decision and removes it from the queue; an email resolved by the owner (`who:'you'`) is not in `matches` and unchanged after `applyRules`; an email already `auto_applied` → `archive` is not touched by an `archive` rule but is moved to `keep` by a `never_archive` rule; a guard-tripped email (financial_exception 0.9 via a `JevClient` override) appears in `held` with a reason and is unchanged; a batch with status `applied` is untouched.
- [ ] **Step 2: Run** `npx vitest run tests/server/db/repo.test.ts tests/server/session/runner.test.ts`. Expected: new tests FAIL.
- [ ] **Step 3: Implement** the table, repo methods, runner changes and `move` option per Interfaces. `applyRules` calls `this.move(batchId, threadId, dest, { who: 'jev' })` per planned change; it runs only when the stored status is `running` or `reviewing`.
- [ ] **Step 4: Run** the two test files, then `npm test` and `npm run typecheck`. Expected: all PASS, no regressions.
- [ ] **Step 5: Commit** `feat: store sidekick rules and apply them in the batch runner`.

---

### Task 3: Claude rule parser

**Files:**
- Create: `server/claude/ruleParser.ts`
- Test: `tests/server/claude/ruleParser.test.ts`

**Interfaces:**
- Consumes: `validateNewRules` (Task 1).
- Produces:
  - `ParsedRules = { reply: string; rules: NewRule[] }`
  - `interface RuleParser { parse(message: string, folders: string[]): Promise<ParsedRules> }`
  - `class ClaudeRuleParser implements RuleParser` with `constructor(apiKey: string, model: string, client?: Anthropic)` (same pattern as `ClaudeWriter`)
  - `class FakeRuleParser implements RuleParser` with `constructor(canned?: Record<string, NewRule[]>)`: returns the canned rules for an exact message, else `{ reply: "I can't match on that yet.", rules: [] }`.
  - The system prompt describes the rule JSON schema and asks for `{"reply": string, "rules": [...]}` only; the user turn is the owner's message plus the folder list. Each returned rule gets `source` set to the owner's message by the parser, and the output is passed through `validateNewRules`; `problems` are appended to `reply`. Malformed JSON or an API error yields `{ reply: "Sorry, I couldn't read that. Try rephrasing.", rules: [] }` (never throws).

- [ ] **Step 1: Write failing tests** with a stubbed Anthropic client (`{ messages: { create: async () => ({ content: [{ type: 'text', text }] }) } }`): valid JSON for "all PSE&G notices should be archived" → one rule `{ match:{domain:'pseg.com'}, action:{kind:'archive'}, source:<message> }` and the model's reply; code-fenced JSON still parses; garbage text → empty rules and the apology reply; a `file` rule for a folder not in the list → rule dropped and the reply mentions the folder; the `create` call's `messages` content contains the owner's message and folder names (assert it contains no other field); a thrown client error → apology reply; `FakeRuleParser` canned and unknown cases.
- [ ] **Step 2: Run** `npx vitest run tests/server/claude/ruleParser.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** `ruleParser.ts` per Interfaces (copy `ClaudeWriter`'s fence-stripping approach).
- [ ] **Step 4: Run** the test file and `npm run typecheck`. Expected: PASS.
- [ ] **Step 5: Commit** `feat: Claude parser that turns chat messages into rules`.

---

### Task 4: Services and API routes

**Files:**
- Modify: `server/services.ts`, `server/routes.ts`, `web/api.ts`
- Test: `tests/server/routes.test.ts`

**Interfaces:**
- Consumes: Tasks 1-3.
- Produces: `Services.ruleParser(): RuleParser | null`. `staticServices` takes optional `parser?: RuleParser`; `fakeServices` uses a `FakeRuleParser`; `realServices` returns a `ClaudeRuleParser(keys.anthropic, config.claudeModel)` or `null` without a key.
- Routes (all via the existing `route(...)`/`jsonBody` helpers):
  - `POST /api/batches/:id/sidekick` body `{ message: string }` → `SidekickPreview`. 400 on empty/non-string message. 503 `"The sidekick needs an Anthropic key"` when `ruleParser()` is null. If the batch is open (`OPEN`), `ensureLoaded` then `previewRules`; otherwise `matches`/`held` empty and `batchOpen:false`.
  - `POST /api/batches/:id/rules` body `{ rules: NewRule[] }` → `RuleSaveResult`. Re-validate with `validateNewRules` using the enabled folder names plus Gmail labels when available (400 if nothing valid). Save with `repo.addRules`; if the batch is open, call `runner.applyRules` and return `moved`; otherwise `moved: 0`, `batchOpen: false`.
  - `GET /api/rules` → `Rule[]`. `DELETE /api/rules/:id` → `{ ok: true }`, 404 if unknown.
- `web/api.ts`: `request` accepts `'DELETE'`; add `api.sidekick(batchId, message)`, `api.saveRules(batchId, rules)`, `api.rules()`, `api.deleteRule(id)`.

- [ ] **Step 1: Write failing tests** in `routes.test.ts` (follow its fake-services setup): sidekick returns reply/rules/matches for a canned message; empty message → 400; no parser → 503 with the message; sidekick on an `applied` batch returns `batchOpen:false` and empty matches; confirm saves a rule, returns `moved` equal to the previewed match count, and the board snapshot shows those emails `proposed`; confirm with an invalid rule → 400 and nothing saved; confirm on an `applied` batch saves the rule, `moved: 0`; `GET /api/rules` lists it; `DELETE` removes it and a second `DELETE` is 404.
- [ ] **Step 2: Run** `npx vitest run tests/server/routes.test.ts`. Expected: new tests FAIL.
- [ ] **Step 3: Implement** the wiring, routes and `web/api.ts` additions.
- [ ] **Step 4: Run** `npm test` and `npm run typecheck`. Expected: PASS.
- [ ] **Step 5: Commit** `feat: sidekick API routes and service wiring`.

---

### Task 5: Sidekick panel component

**Files:**
- Create: `web/components/Sidekick.tsx`
- Modify: `web/styles/app.css`
- Test: `tests/web/sidekick.test.tsx`

**Interfaces:**
- Consumes: `api.sidekick`, `api.saveRules`, `api.rules`, `api.deleteRule`, `describeRule`, `ApiError`.
- Produces: `export function Sidekick({ batchId }: { batchId: string })`. Behaviour: message list (owner and Claude bubbles, history in component state only), a text box (Enter sends, button also sends, disabled while a request runs), and after a preview a pending card showing `describeRule` for each rule, the match count and each held-back email with its reason, plus **Apply** and **Cancel**. Apply calls `api.saveRules`, then adds a Claude bubble ("Saved. Moved N emails to proposals." or "Saved for future batches. This batch was left alone." when `batchOpen` is false) and refreshes the rules list. A collapsible "Rules (n)" list shows each rule's `describeRule` with a Delete button. A 503 from `api.sidekick` shows the server's message as a Claude bubble. Zero rules in a preview shows only the reply, no Apply. Use existing CSS tokens; no new colours.

- [ ] **Step 1: Write failing tests** (mock `../../web/api` like the other web tests): sending a message shows the reply, rule description, match count and held reasons; Apply calls `saveRules` with the previewed rules and shows the saved bubble; Cancel clears the pending card without calling `saveRules`; `batchOpen:false` result shows the "left alone" text; a preview with no rules has no Apply button; Delete calls `deleteRule` and removes the row; a 503 `ApiError` message appears in the thread; the send button is disabled while the request is pending.
- [ ] **Step 2: Run** `npx vitest run tests/web/sidekick.test.tsx`. Expected: FAIL.
- [ ] **Step 3: Implement** `Sidekick.tsx` and its CSS.
- [ ] **Step 4: Run** the test file and `npm run typecheck`. Expected: PASS.
- [ ] **Step 5: Commit** `feat: sidekick chat panel`.

---

### Task 6: Place the sidekick in the Session and Board screens

**Files:**
- Modify: `web/screens/Session.tsx`, `web/screens/Board.tsx`, `web/styles/app.css`, `README.md`
- Test: `tests/web/session.test.tsx`, `tests/web/board.test.tsx`

**Interfaces:**
- Consumes: `Sidekick` (Task 5), existing `Ticker`.
- Produces: in `Session`, the left column (`.main` grid first cell) becomes tabs `Feed | Sidekick` (`role="tablist"`); Feed shows the existing `Ticker` unchanged and is the default; switching tabs keeps the Sidekick mounted so the conversation survives. In `Board`, when `readOnly` is false, a left column holds the `Sidekick` only; read-only receipts show no sidekick. The existing mobile breakpoint stacks the column above the stage. README gets a short "Sidekick" section: what it does, that it needs `ANTHROPIC_API_KEY`, and that rules only propose.

- [ ] **Step 1: Write failing tests**: Session renders `Feed` and `Sidekick` tabs with Feed selected and the ticker visible; clicking `Sidekick` shows the chat box; switching back to Feed and again to Sidekick keeps a typed draft/message; Board (not read-only) renders the chat box; Board read-only does not.
- [ ] **Step 2: Run** `npx vitest run tests/web/session.test.tsx tests/web/board.test.tsx`. Expected: new tests FAIL.
- [ ] **Step 3: Implement** the tab bar, board column, CSS and README section.
- [ ] **Step 4: Run** `npm test` and `npm run typecheck`. Then verify in a browser against fake mode: `npm run dev:fake`, open a session, send a message the `FakeRuleParser` knows (canned in `fixtures` or the fake services), Apply, and confirm the board shows the proposals. Expected: PASS and the flow works.
- [ ] **Step 5: Commit** `feat: sidekick tabs on the session screen and a chat column on the board`.

---

## Self-Review

- **Spec coverage:** chat parsing (Task 3), structured rules and match fields (1), guards-win and `never_archive` precedence (1), proposals-only and current-batch application with owner decisions protected (2), persistence across batches (2, 4), preview with held-back reasons (2, 4, 5), Feed/Sidekick tabs and the board column (6), rules list with delete (5), missing key and closed-batch cases (4, 5). Edit-by-chat is covered by sending a new message; no separate inline edit (spec leaves it to the builder).
- **Types:** `NewRule`, `Rule`, `SidekickPreview`, `RuleSaveResult`, `RuleVerdict`, `decideWithRules`, `previewRules`, `applyRules`, `ParsedRules` are named identically wherever used.
- **Open call for the builder:** rule-driven moves use `who: 'jev'` so later rules can still revise them; the Ticker will show them as Jev's decisions.
