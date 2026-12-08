# Learn From Past Decisions Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Offer the owner a suggested sort rule when their own past choices for a sender domain repeat consistently.

**Architecture:** A pure function picks qualifying patterns from the owner's decision history; the repo supplies that history and stores dismissals; one GET route returns suggestions (each with a draft rule and a match count for the open batch); a card in the rule bar's slot applies one through the existing rules save route.

**Tech Stack:** TypeScript, Hono, better-sqlite3, React, vitest, @testing-library/react.

**Spec:** `docs/superpowers/specs/2026-12-08-learn-from-past-design.md`

## Global Constraints

- Nothing leaves the inbox without owner approval. Applying a suggestion creates an ordinary rule through `POST /api/batches/:id/rules`; rules only propose and the guards still win. Do not touch `decide.ts`, `rules.ts` policy, Jev prompts or thresholds.
- No Claude call and no mail content in this feature. History is read from SQLite only.
- Only the owner's own choices count: `decisions.who = 'you'`, `status = 'applied'`, batch `status != 'discarded'`, batch `dry_run = 0`, and `COALESCE(note,'') != 'dry run'`. An approved Jev proposal keeps `who = 'jev'` and does not count.
- Constants (one place, `server/policy/suggestions.ts`): `MIN_COUNT = 3`, `WINDOW = 5`.
- Public mail domains are never suggested: gmail.com, googlemail.com, outlook.com, hotmail.com, yahoo.com, icloud.com, me.com, aol.com, proton.me, protonmail.com.
- User-facing text avoids "Sidekick". Card buttons are exactly `Apply`, `Not now`, `Never suggest this`.
- Shared types live in `shared/types.ts`. Run `npm run typecheck` and `npx vitest run` before each commit.

## Review Focus

- Public mail domain (gmail.com) with many consistent choices: never suggested (Task 1).
- Dry-run, discarded-batch and Jev-decided rows: never counted (Task 2).
- Sender address uppercase, missing or without `@`: no crash, no suggestion for a bad domain (Tasks 1, 2).
- A `label:X` destination whose folder is disabled or gone: not suggested, since saving would be rejected (Task 3).
- Batch already applying or applied: no suggestions, no error (Task 3).
- Rule deleted later: the pattern can qualify again; `Never suggest this` stops it for good (Tasks 1, 2).

---

### Task 1: Pattern picker (pure)

**Files:**
- Create: `server/policy/suggestions.ts`
- Test: `tests/server/policy/suggestions.test.ts`
- Modify: `shared/types.ts` (add types below)

**Interfaces:**
- Produces, in `shared/types.ts`:
  - `OwnerChoice = { domain: string; dest: Dest }`
  - `SuggestionDismissal = { domain: string; dest: Dest; kind: 'never' | 'snooze'; batchId: string }`
  - `Suggestion = { domain: string; dest: Dest; count: number; rule: NewRule; matches: number }`
- Produces, in `suggestions.ts`:
  - `export const MIN_COUNT = 3; export const WINDOW = 5;`
  - `export function domainOf(fromAddress: string): string | undefined` (lowercased host after the last `@`; undefined if there is no `@` or the host is empty)
  - `export function destToAction(dest: Dest): RuleAction`
  - `export function pickPatterns(history: OwnerChoice[], rules: Rule[], dismissals: SuggestionDismissal[], batchId: string): { domain: string; dest: Dest; count: number }[]` where `history` is newest first.

- [ ] **Step 1: Write the failing tests** in `suggestions.test.ts`. Cases, each asserting `pickPatterns` output or `domainOf`/`destToAction`:
  - three `chase.com`→`label:Finance` choices give `[{domain:'chase.com',dest:'label:Finance',count:3}]`; two give `[]`.
  - consistency: newest-first `[archive, label:Finance, label:Finance, label:Finance]` for one domain gives `[]` (latest 5 disagree); `[Finance x3, archive]` older-than-window case: six choices where the newest five agree and the sixth differs still qualifies with count 5.
  - `gmail.com` with ten consistent choices gives `[]`.
  - an existing rule with `match.domain` equal to the domain (any action, case-insensitive) suppresses it.
  - a `never` dismissal for the same domain and dest suppresses it for any batch; a `snooze` suppresses only when `batchId` matches.
  - ordering: higher count first, ties broken by the domain that appears earliest in `history` (newest).
  - `domainOf('Bills@E.Chase.COM')` is `'e.chase.com'`; `domainOf('nobody')` and `domainOf('x@')` are `undefined`.
  - `destToAction('archive')` is `{kind:'archive'}`, `'keep'` is `{kind:'keep'}`, `'label:Finance'` is `{kind:'file',folder:'Finance'}`.
- [ ] **Step 2: Run** `npx vitest run tests/server/policy/suggestions.test.ts`. Expected: FAIL (module missing).
- [ ] **Step 3: Implement** the types and the four exports. `pickPatterns` groups `history` by domain preserving order, takes each domain's first `WINDOW` entries, requires them all to share one dest and the group's usable count (that window length) to be at least `MIN_COUNT`, then applies the public-domain, rule and dismissal filters.
- [ ] **Step 4: Run** the test file. Expected: PASS.
- [ ] **Step 5: Commit** `feat: pick suggested rules from the owner's past choices`.

### Task 2: History and dismissals in the repo

**Files:**
- Modify: `server/db/repo.ts`
- Test: `tests/server/db/repo.test.ts`

**Interfaces:**
- Consumes: `OwnerChoice`, `SuggestionDismissal`, `domainOf` (Task 1).
- Produces on `Repo`:
  - `ownerChoices(): OwnerChoice[]` newest first (order by `b.created_at DESC, d.n DESC`), counting only the rows the Global Constraints allow, joined to `emails` on batch and thread for the sender address, skipping rows whose `domainOf` is undefined.
  - `addDismissal(d: SuggestionDismissal): void`
  - `listDismissals(): SuggestionDismissal[]`
  - New table `suggestion_dismissals(domain TEXT, dest TEXT, kind TEXT, batch_id TEXT, created_at TEXT)` added to the schema string (`CREATE TABLE IF NOT EXISTS`).

- [ ] **Step 1: Write failing tests** in `repo.test.ts` using the file's `dec`, `email` and `repo.createBatch/saveEmail/saveDecision` helpers (read how existing tests persist decisions). Assert `ownerChoices()`:
  - includes an applied `who:'you'` decision with its sender domain and dest;
  - excludes `who:'jev'`, `status:'proposed'`, `skipped` and `failed` rows;
  - excludes a decision with `note:'dry run'`, a decision in a batch created with dry run on, and a decision in a discarded batch;
  - lowercases the domain and skips an email whose address has no `@`;
  - orders a newer batch's rows before an older batch's.
  And `addDismissal` then `listDismissals` round-trips both kinds.
- [ ] **Step 2: Run** `npx vitest run tests/server/db/repo.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** the table and the three methods with prepared statements, following the style of `listRules`.
- [ ] **Step 4: Run** the file. Expected: PASS.
- [ ] **Step 5: Commit** `feat: owner choice history and suggestion dismissals`.

### Task 3: Suggestion routes

**Files:**
- Modify: `server/routes.ts`, `web/api.ts`
- Test: `tests/server/routes.test.ts`

**Interfaces:**
- Consumes: `pickPatterns`, `destToAction` (Task 1); `repo.ownerChoices/listRules/listDismissals/addDismissal` (Task 2); existing `ruleTargets()`, `known`, `OPEN`, `ensureLoaded`, `rt.runner.previewRules`.
- Produces:
  - `GET /api/batches/:id/suggestions` returning `Suggestion[]`. Empty array when the batch is not open (status not in `OPEN`) or there is no runtime. Each suggestion's `rule` is `{match:{domain}, action: destToAction(dest), source: \`Learned from your past choices: ${count} emails from ${domain} to ${label}\`}` where `label` is `archive`, `keep` or the folder name; `matches` is `runner.previewRules(id,[rule]).matches.length`. Suggestions whose `label:X` folder is not in `ruleTargets()` (case-insensitive) are dropped.
  - `POST /api/suggestions/dismiss` with body `{batchId, domain, dest, kind}`; 400 if `kind` is not `'never'`/`'snooze'` or other fields are not strings; 404-style `known(batchId)` check; responds `{ok:true}`.
  - In `web/api.ts`: `suggestions(batchId: string): Promise<Suggestion[]>` and `dismissSuggestion(batchId: string, s: {domain: string; dest: Dest}, kind: 'never' | 'snooze'): Promise<{ok:true}>`.

- [ ] **Step 1: Write failing tests** in a new `describe('suggestions')` in `routes.test.ts`, reusing the sidekick describe's setup (batch with emails, a way to persist owner decisions in earlier batches; read how that block builds its server and batch):
  - three past applied owner choices for a domain give one suggestion with the right `rule` and a `matches` count equal to this batch's matching emails;
  - after a `never` dismissal the list is empty; after a `snooze` dismissal it is empty for that batch and present for a new one;
  - a suggestion whose folder is not an enabled folder or label is dropped;
  - an existing rule for the domain suppresses it;
  - a batch in `applied` status returns `[]`;
  - a bad `kind` returns 400.
- [ ] **Step 2: Run** `npx vitest run tests/server/routes.test.ts -t suggestions`. Expected: FAIL.
- [ ] **Step 3: Implement** the two routes next to the rules routes and the two client functions next to `saveRules`. Order of results follows `pickPatterns`.
- [ ] **Step 4: Run** the full file. Expected: PASS.
- [ ] **Step 5: Commit** `feat: suggestion routes`.

### Task 4: Suggestion card and docs

**Files:**
- Create: `web/components/useSuggestion.ts`, `web/components/SuggestionCard.tsx`
- Modify: `web/components/useRuleChat.ts` (also return `reload: () => Promise<void>` that refreshes rules, and `notify: (text: string) => void` that sets the reply line), `web/screens/Session.tsx`, `web/screens/Board.tsx`, `web/styles/app.css` (reuse `.rc` classes; no new colours), `README.md`, `docs/details.md`
- Test: `tests/web/suggestion.test.tsx`

**Interfaces:**
- Consumes: `api.suggestions`, `api.dismissSuggestion`, `api.saveRules` (Task 3 and existing); `RuleChat` from `useRuleChat`.
- Produces:
  - `useSuggestion(batchId: string, chat: RuleChat)` returning `{ current: Suggestion | null; busy: boolean; apply(): Promise<void>; notNow(): Promise<void>; never(): Promise<void> }`. It fetches on `batchId` change and after each action, shows only the first suggestion, and returns `current: null` while `chat.pending` or `chat.reply` is set so a typed rule keeps the slot. A failed fetch yields no suggestion silently. `apply` calls `api.saveRules(batchId, [current.rule])`, then `chat.reload()` and `chat.notify(...)` with the same two sentences `useRuleChat.apply` uses ("Saved. Moved N emails to proposals." / "Saved for future batches. This batch was left alone."), then refetches. `notNow`/`never` call `api.dismissSuggestion` with `'snooze'`/`'never'`, then refetch.
  - `SuggestionCard({ s }: { s: ReturnType<typeof useSuggestion> })` rendering `null` when `s.current` is null, else a `<section className="rc prop" aria-label="Suggested rule">` with the text `You've filed ${count} emails from ${domain} to ${dest label}. Make it a rule?`, then the `matchLine` wording adapted (use `matchLine` from `RuleBar.tsx`), and the three buttons.
  - Mounted in `Session.tsx` and `Board.tsx` directly after `<RuleCard chat={chat} />`, in the same read-only guard on the board.

- [ ] **Step 1: Write failing tests** in `suggestion.test.tsx` modelled on `rulebar.test.tsx` (stub `fetch`; a Harness rendering `RuleCard`, `SuggestionCard` and `RuleBar` with both hooks):
  - the card text and three buttons render for one suggestion;
  - Apply posts `{rules:[rule]}` to `/api/batches/b1/rules`, then shows the saved reply and refetches suggestions;
  - Not now posts `kind:'snooze'`, Never posts `kind:'never'`, and the card disappears after the refetch returns `[]`;
  - while a typed-rule proposal is pending, no suggestion card shows; after Cancel it does;
  - a suggestions request failing (500) renders no card and no error;
  - a zero-match suggestion uses the "No emails in this batch match" wording.
- [ ] **Step 2: Run** `npx vitest run tests/web/suggestion.test.tsx`. Expected: FAIL.
- [ ] **Step 3: Implement** the hook, the card, the `useRuleChat` additions and the two screen mounts. Existing `rulebar`, `session` and `board` tests must still pass; if their fetch stubs do not know the suggestions URL, make the hook tolerate it (treated as a failed fetch) rather than editing those tests.
- [ ] **Step 4: Docs.** Add a short "Suggested rules" paragraph to the Sorting rules section of `README.md` and `docs/details.md`: what triggers a suggestion (3 or more of your own choices, last 5 agree), the three buttons, that history stays on the machine, and that nothing is applied without Apply.
- [ ] **Step 5: Run** `npm run typecheck` and `npx vitest run`. Expected: all pass.
- [ ] **Step 6: Commit** `feat: suggested rules card and docs`.
