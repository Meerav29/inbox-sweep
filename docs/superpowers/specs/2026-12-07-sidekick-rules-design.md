# Sorting rules: a bar that teaches the sorter

Date: 2026-12-07. Status: shipped in PR #19. The UI changed after this design was approved: the left-column `Feed | Sidekick` tabs described below were replaced by a bar docked at the bottom of the screen, a proposal card above the board, a **Rules** chip in the header, and a board that doubles as the feed. The product name "Sidekick" was dropped. The rule model, precedence and safety rules below are as built. The shipped UI is described in the README.

## Intent and why

inbox-sweep sorts mail in batches: Jev scores each email, `decide()` turns the scores into auto-archive, a proposal, or a review card. Today the only way to change how it sorts is to edit thresholds or edit `server/policy/decide.ts` (local owner rules are hardcoded there).

The sidekick is a chat in the session UI. The owner types an instruction in plain English ("all PSE&G notices should be archived", "never archive anything from my landlord"). Claude turns it into a **structured rule**, shows what it understood and what it would change in the current batch, and on confirmation saves it. The rule applies to the current batch right away and to every later batch until deleted. The sorter improves through the owner's own words, with no code edits.

This supersedes the original "no chat UI" decision (2026-10-31): the owner chose it on purpose.

## Goals

- (As designed; shipped differently, see Status.) A chat panel in the left sidebar of the session screen and the review board.
- Claude parses one instruction into one or more structured rules, replies with a plain summary and a match count for the current batch, and waits for Apply/Cancel.
- Rules persist in SQLite and apply to all later batches.
- A collapsible rules list in the panel: see, edit (via chat or inline), delete.
- Applying a rule to the current batch only ever **proposes**; nothing reaches Gmail until the existing board approval/apply step.

## Non-goals

- No free-form "plain-English memory" fed to every email (rejected approach B), and no new Jev questions per rule (approach C).
- No rules that act on mail content beyond what the matcher expresses (see Rule shape). Fuzzy requests get a clear "I can't match on that yet" reply.
- No change to Jev prompts, thresholds, or the existing hardcoded owner rules.
- No sending, trashing, or spam-marking. Archive stays the only removal.

## Anti-goals (failure even if it technically works)

- A rule that archives mail the guards would protect (unusual financial mail, human-written mail).
- Anything leaving the inbox without the owner approving it on the board.
- The chat silently changing rules without a confirm step.

## Behaviour

**Rule shape.** A rule is `{ id, match, action, createdAt, source text }`.
- `match`: any combination of sender address or domain (domain includes subdomains, like the existing `isFromDomain`; lookalike domains do not match), subject keywords (case-insensitive, any/all), and minimum age in days. At least one field required.
- `action`: `archive`, `keep` (leave in inbox), `file` into a folder (any enabled folder or existing Gmail label), or `never_archive`.

**Chat flow.** Owner sends a message, server asks Claude (Anthropic SDK, already a dependency) for rules as JSON, validates them, and returns a proposed rule set plus a preview: how many emails in the *current batch* match, and which matched emails are held back by guards and why (named in the reply, e.g. "1 held back: looks like a payment problem"). Preview is a dry computation. Nothing changes until the owner clicks Apply. Cancel discards. Unparseable or unsupported requests get a plain-language reply and no rule.

**Precedence (inside `decide()`).**
1. Safety guards win over archive/file rules. The guard set is the same one `decide()` uses today, with the configured thresholds: `financial_exception` or `money_movement` >= `guardNoul`, `automated_sender` < `guardNoul`, `important` >= `guardNoul`, plus the existing `important`/`needs_reply` review-card checks. A rule-matched email that trips any of them is not acted on by the rule and gets whatever `decide()` returns as if the rule did not exist (usually a review card). It is reported as held back with the reason, so `decide()` must return a reason for each. Rationale: owner chose "guards win" for PSE&G-style mail. *(Builder-check answer, my call.)*
2. `never_archive` rules make the sorter more cautious: a matching email is never auto-archived or proposed for archive. If the ordinary outcome would be archive, it becomes a filing review card instead; if it is already auto-archived in this batch, it is proposed back to `keep` (inbox). It beats Jev's own archive and any archive rule. *(My call.)*
3. Otherwise a matching `archive`/`keep`/`file` rule results in a **proposal** to that destination (never auto-archive).
4. If several rules match, `never_archive` first, then the most recently created rule. (Builder's call to refine; document it.)
5. Failed Jev answers (`a.failed`) still go to a card.

**Applying to the current batch.** On Apply, the server re-runs `decide()` over the batch using Jev answers already stored in the `jev_answers` table, with the new rules. No new Jev calls. For each email whose outcome changes:
- still waiting (in the queue or current card): becomes a proposed decision to the rule's destination;
- decided by Jev (`who: 'jev'`, auto-applied or proposed) with a different destination than the rule's: updated through the same path as a board move (`BatchRunner.move`). If Jev already chose the rule's destination, nothing changes (no un-archive/re-archive churn);
- decided by the owner (`who: 'you'`, a card they resolved or a board move): **never changed by a rule**, and not counted as a match in the preview;
- skipped, failed, or already `applied` in Gmail: untouched.
If the batch is `applying` or `applied`, confirming a rule saves it for future batches only and the chat tells the owner the current batch was left alone. *(My calls.)*
Emails fetched later in the same batch are evaluated with the rules as they arrive.
Dry-run batches behave as today (decisions recorded, Gmail untouched).

**Persistence.** New `rules` table. Rules apply to every later batch; each batch's evaluation reads the current rule set. Deleting a rule stops it applying to future decisions and does not retroactively change decisions already made.

**UI.**
- (As designed; superseded, see Status.) Session screen: left column gets tabs `Feed | Sidekick`. Feed is today's Ticker, unchanged. Sidekick shows the conversation, a pending-rule card with Apply/Cancel, a collapsible "Rules (n)" list with delete, and a message box.
- Board screen: a left column with the sidekick only (no Feed).
- Mobile: follows the existing single-column breakpoint; sidekick opens as a tab/section.
- Conversation history lives in the browser for the session; only confirmed rules are stored server-side.
- Match the existing design tokens (`web/styles/tokens.css`), no new design language.

## Constraints

- Stack as is: Hono server, React + Vite web, better-sqlite3, vitest. Hand-written UI layer, no new frameworks.
- Claude is called through the existing Anthropic SDK. A working `ANTHROPIC_API_KEY` is required (the runtime already needs it for card text); with no key the sidekick shows a clear "needs an Anthropic key" message and the rest of the app works.
- The owner's personal rules live on the local branch `local/owner-rules` and must not be in this PR. Branch from `main`.
- Keys are never printed or requested in chat (AGENTS.md).
- Commits use the global git email; do not override it.

## Approaches considered

- **A. Claude parses, code matches (chosen).** Deterministic, cheap, auditable, reuses stored Jev answers so guards apply for free. Limited to what the matcher expresses.
- **B. Claude matches each email.** Handles fuzzy instructions but is slow, costs a call per email per rule, nondeterministic, and needs separate guard checks. Rejected.
- **C. Jev scores each rule as a new question.** Consistent with the design but adds a Jev call to every email forever and is overkill for sender rules. Rejected.

Owner picked A.

## Decisions by the owner

- Applying to the current batch only proposes (option A).
- Rules are structured (option A).
- Guards win over archive/file rules.
- Actions: archive, keep, file into a folder, and `never_archive`.
- Sidebar on the **left**, as tabs (superseded after review by a bottom bar; see Status).

## Left to the builder

- Exact rule JSON schema, validation, and the Claude prompt (must reject injection-like content in email data: Claude sees only the owner's message and the folder list, never email bodies).
- Table schema and migration, API routes (suggest `POST /api/batches/:id/sidekick` to preview, `POST .../rules` to confirm, `GET/DELETE /api/rules`), and how the preview and apply reuse `decide()`.
- Rule conflict tie-breaking details, subject-keyword matching semantics, and how "file into a folder" resolves names against folder settings and Gmail labels (call out when a name matches nothing).
- Event/refresh strategy so the board and queue update after Apply (a snapshot event is fine).
- Test plan: unit tests for matching and precedence (including guard-wins and never_archive), repo tests, route tests with the fake mail/Jev (`INBOX_SWEEP_FAKE=1`), UI tests for the tabs and the confirm flow, and a Claude-parser test using a stubbed client.
- Edit-by-chat versus inline edit for existing rules: choose the simpler one that works.
