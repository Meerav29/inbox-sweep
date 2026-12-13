# inbox-sweep

Get your Gmail to inbox zero, and keep it there, a batch at a time.

inbox-sweep goes through your inbox 10 to 50 emails at a time, oldest first. A decision model ([Jev](https://typesafe.ai/) from TypeSafe) reads each email. Clear junk gets archived. Anything it isn't sure about becomes a quick card you answer with 1, 2 or 3. Nothing is filed into a folder until you approve it.

It runs on your own machine with your own accounts. Nothing is hosted.

![A review card with Jev's top three guesses](docs/screenshots/session.png)

## Try it in 1 minute (no accounts needed)

Fake mode uses a made-up inbox, so you can click around before connecting anything. You need Node 22.12 or newer.

```sh
git clone https://github.com/Meerav29/inbox-sweep.git
cd inbox-sweep
npm install
npm run dev:fake
```

Then open http://localhost:5173 and press **Start session**.

## Use it on your own inbox

Copy `.env.example` to `.env` (or run `npm run doctor -- --init-env` to do it) and add three sets of keys:

1. **Google:** a client ID and secret for your own OAuth client from the Google Cloud console. [Step-by-step](docs/details.md#google).
2. **TypeSafe:** an API key from [typesafe.ai](https://typesafe.ai/) so Jev can make the decisions.
3. **Anthropic (optional):** an API key so each card can say why it's asking, and so you can type your own [sorting rules](#sorting-rules). Claude Haiku writes that text, and cards still work without it.

Run `npm run doctor` to check each key and the Gmail connection. It prints the exact redirect URI to give Google.

Then run `npm run dev`, open http://localhost:5173, and the Setup screen has you connect Gmail and pick the folders it's allowed to file into.

Do your first run with **Dry run** ticked on Home. You'll see every decision without anything changing in Gmail.

## How it decides

- **Sure archives:** clear junk, or an old notice whose moment has passed (an expired code, a delivery that already arrived), is archived right away.
- **Review cards:** if Jev isn't sure, you get a card with its top three guesses and how confident it is in each.
- **Important mail:** anything that looks like it needs you goes to the front of the queue and stays in your inbox.
- **Your rules:** anything you've told the [rule bar](#sorting-rules) applies on top of this, but never to mail that needs you.
- **The board:** at the end of a batch you can drag anything to a different place, and folder moves only happen when you press **Apply**.

![The end-of-batch board](docs/screenshots/board.png)

The Home screen keeps a running count of what's been archived, filed and asked.

![The Home dashboard](docs/screenshots/dashboard.png)

## Sorting rules

A bar at the bottom of the session and review screens lets you teach inbox-sweep your own rules in plain English, like "all PSE&G notices should be archived". The batch board is also the live feed: each email shows who put it there, Jev or you.

It needs `ANTHROPIC_API_KEY` in your `.env` to turn your sentence into a rule. Without the key, the bar says so and everything else works as before. In fake mode there is no key, so the bar understands one canned sentence: "Archive everything from northwind.example.com".

Examples: "archive anything from news.example.com", "never archive mail from my landlord", "file receipts from fabrikam.example.com into Receipts". A rule can match a sender or domain, subject words and a minimum age, and can archive, keep in inbox, file into a folder, or block archiving. [How rules work](docs/details.md#sorting-rules).

Rules only propose. Each rule shows a preview first (what it matches, and any emails held back as too important to move). When you press Apply rule, matching emails in the current batch become proposals on the board, and nothing leaves your inbox until you approve them there. Saved rules also apply to later batches, and you can delete them from the **Rules** chip in the header.

**Suggested rules.** When you have filed three or more emails from the same sender domain to the same place yourself, and your last five choices there agree, a card offers to make it a rule. **Apply** saves it, **Not now** hides it for this batch, and **Never suggest this** stops suggesting it. Your history stays on this machine, and nothing is applied unless you press Apply.

## Safe by design

- It **never deletes** anything, and never marks anything as spam. The worst case is an archived email that's still in All Mail.
- Your API keys and Gmail token stay on your machine. The browser never sees them.
- Email bodies are never saved. Only details like the sender, subject and date are kept, in a local SQLite file under `data/`.
- Email content does go to TypeSafe (every email) and Anthropic (only the ones you're asked about). [What's sent where](docs/details.md#privacy).

## Make it yours

The rules live in [`server/policy/decide.ts`](server/policy/decide.ts), and the questions Jev is asked are in [`server/jev/questions.ts`](server/jev/questions.ts). Thresholds, the Gmail search and your folders can all be changed. [docs/details.md](docs/details.md) has the full setup guide, every setting, and exactly how each rule works.

## License

MIT. See [LICENSE](LICENSE).

## Optional local WAV to editable text

Run this standalone helper from the repository root with a trusted local service executable.
It runs independently of inbox sorting and requires no mail accounts. For example, to
open the result in an unsaved Vim buffer, replace the executable variable with your own:

```sh
node tools/transcribe.mjs reply.wav "$LOCAL_SERVICE_EXE" | vim -n -i NONE -
```

Supply an absolute executable path followed by any required arguments. Use a direct
foreground process that runs offline and exits on stdin EOF. Avoid secrets in arguments.
The helper passes a limited environment and a fresh 64-character hex token on stdin
followed by a newline. The service must print one line like `{"port":49152}` after
binding a private ephemeral port on 127.0.0.1. It must accept a bearer-authenticated
POST to `/v1/transcribe` with raw `audio/wav` and respond with HTTP 200, Content-Length,
`application/json` and `{"schema_version":1,"text":"Edit me"}`.

Use a regular RIFF WAV file up to 16 MiB. The service validates the audio. The helper
allows 180 seconds for startup and transcription and 64 KiB for the response. It writes
UTF-8 text to stdout only on success. Review it before use. Terminals and editors may
retain text. Use only on a trusted computer. Run the synthetic test with
`node --test tools/check-transcribe.mjs`.
