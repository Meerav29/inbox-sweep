# Roadmap

What inbox-sweep might do next. These are ideas that have been written down, not promises or a schedule. For what already ships, see the [README](README.md) and [docs/details.md](docs/details.md).

## Planned

### Learn from past decisions
Feed the owner's history back to Jev as extra state, for example "you filed this sender to Finance/Statements the last 4 times", so it asks less over time. The decision log already records what was proposed and what the owner chose. Learning stays a proposal, never a silent action.

### Auto-file once trusted
Let a folder opt in to filing without a board approval once the owner has trusted it, per folder. Today nothing leaves the inbox until the owner approves it on the board, and that stays the default.

### Promotions and Social tabs
Triage scans Primary only, because Gmail already holds Promotions and Social mail out of the way. Add an option to sweep those tabs too.

### Richer rule matching
Sorting rules match on four things: sender domain, exact sender, subject keywords and minimum age. A request the matcher can't express gets a clear "I can't match on that yet" reply. Widen the matcher, for example with other fields or combinations, while keeping the guards: rules only propose, and money, human-written and needs-reply mail are never overridden.

## Not planned
Hosting or multiple users, replying to or composing mail, deleting or marking spam, and mail providers other than Gmail. The original design lists these as non-goals.

## Already built
`npm run doctor`, the `/setup` skill, the `/refine` skill, batch sizes up to 200 and the sorting rules bar.
