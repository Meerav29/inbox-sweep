# Learn from past decisions: suggested rules

Status: design, awaiting approval. Roadmap item "Learn from past decisions" (see ROADMAP.md).

## Intent

The owner wants inbox-sweep to ask less over time. If they have filed Chase statements to Finance several times, the next one should not need a decision. Learning must stay a proposal: nothing leaves the inbox without the owner's approval, and the guards (money, human-written, needs-reply, Jev failed) keep winning.

## Goals

- Notice a repeated, consistent owner choice for a sender domain and offer it as a rule.
- Reuse the sorting rules layer: accepting a suggestion creates an ordinary rule through the existing confirm step.
- Be visible and reversible: the owner sees why it is suggested and can delete the rule from the Rules chip.

## Non-goals

- No hidden pre-selection of card answers and no history fed into Jev's questions (rejected approaches B and C).
- No Claude call to find patterns. History never leaves the machine for this feature.
- No auto-applying. A suggestion does nothing until the owner presses Apply.
- No change to Jev prompts, thresholds, the hardcoded owner rules or the guards.

## Anti-goals (failure even if it works)

- Suggesting a rule from decisions that never happened (dry-run or discarded batches).
- Suggesting a rule for a public mail provider's whole domain (gmail.com and similar), which would sweep up human mail.
- Pestering: a suggestion the owner refused coming back.

## Approaches considered

1. **Compute on demand from the decisions history (chosen).** Query when a batch is reviewed; no learning store; only dismissals are stored.
2. Mine in the background into a suggestions table. Faster to show but can go stale when rules or batches change.
3. Ask Claude to read history and propose rules. Spends tokens, sends mail history to the model, breaks the privacy line.

## Design

**Pattern.** A pattern is a sender domain (host of the sender address, lowercased) plus a destination. Destination maps to a rule action: `archive` to archive, `keep` to keep, `label:X` to file in X.

**Which decisions count.** Rows in `decisions` where `who = 'you'` and `status = 'applied'`, in non-discarded, non-dry-run batches, joined to `emails` on batch and thread for the sender address. The builder must check how approving a Jev proposal on the board is recorded; it counts only if it is recorded as the owner's choice.

**When a pattern qualifies** (my calls, easy to change as constants):
- at least 3 counted decisions for the domain;
- the domain's most recent 5 counted decisions all share one destination (fewer than 5 is fine if all agree);
- no existing rule matches that domain with that action;
- the domain is not a public mail provider (a small fixed list: gmail.com, googlemail.com, outlook.com, hotmail.com, yahoo.com, icloud.com, me.com, aol.com, proton.me, protonmail.com);
- it has not been dismissed (below).

**Dismissals.** New table `suggestion_dismissals(domain, dest, kind, batch_id, created_at)`. `Never suggest this` stores kind `never` and hides that pattern for good. `Not now` stores kind `snooze` with the batch id and hides it for that batch only.

**API.**
- `GET /api/batches/:id/suggestions` returns qualifying patterns, best first (most decisions, then newest), each with the domain, destination, how many past decisions, the draft rule and how many emails in this batch it would match.
- `POST /api/suggestions/dismiss` with `{batchId, domain, dest, kind}`.
- Accepting reuses the existing rules confirm route with the draft rule. It does not need a new write path.

**UI.** One suggestion shows at a time, as a card in the same slot and style as the rule card, on the session and board screens, hidden when the board is read-only or the batch is applying or applied. Text: "You've filed 4 emails from chase.com to Finance. Make it a rule? 2 emails in this batch would be proposed." Buttons: Apply, Not now, Never suggest this. Apply goes through the normal confirm step, so the result is the same as a typed rule: proposals only, guards win. If a typed-rule card is open, the typed rule takes the slot and the suggestion waits.

## Edge cases

- Owner changes their mind: a newer different destination breaks the consistency check, so the suggestion stops.
- Rule deleted later: the pattern can qualify again, since the history still agrees. That is intended; `Never suggest this` is the way to stop it.
- Fewer than 3 decisions, empty history or missing sender address: no suggestion, no error.
- Several qualifying patterns: show one, the next after it is handled.

## Left to the builder

Table and query shapes, file layout, exact card wording within the above, and how the match count is computed (reuse the rules preview).

## Tests that must exist

Qualification thresholds and the consistency check; exclusion of dry-run, discarded and non-owner decisions; public mail domains never suggested; existing-rule suppression; both dismissal kinds; the API; the card (render, Apply, Not now, Never); that applying creates a normal rule and the guards still hold.
