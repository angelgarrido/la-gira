# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## La Gira

Couch party game about music, in Spanish, Mario Party style. The TV (or a laptop) is the screen and plays the sound; phones are the controllers and join with a QR code. 2 to 8 players, each on their own. Every round a wheel picks a minigame, the minigame gives points, the points only decide which die each player rolls, and everyone moves on a board generated fresh each game. The first to reach the stadium must pass the final encore («bis final») to win. See `README.md` for the rules, deployment and the open items.

It is the second game after Moviola (<https://github.com/angelgarrido/moviola>, local `~/code/moviola`) and copies its shape: a small SST app with `web/` (Vite + TypeScript, no framework), `functions/` (room API and IoT authorizer) and `sst.config.ts`. When in doubt, look at how Moviola does it.

**Status:** first playable version (PoC). It has been played end to end only in demo mode in a browser; nothing has been tested against AWS, on real phones or through a whole game with real Deezer music.

## Language

- **The game is in Spanish.** Everything a player sees is in Spanish: UI text, messages, the log, errors shown on screen, and the game rules in `README.md`.
- **Development work is in English:** identifiers, code comments, commit messages, PR titles and descriptions, branch names, `CLAUDE.md`, agents and commands.

## Product principles (from the owner, non-negotiable)

- **Simplicity is the key.** No database, no framework, no speculative abstraction. The one exception, accepted by the owner on 2026-12-27, is a single DynamoDB table (`Data`) for the admin's room list and, later, the question bank (#12). Nothing personal goes in it.
- **It's a group game played aloud.** Answers are shouted and the other players judge them. Nobody types an answer. Dynamic, social and fun comes before precision.
- **Luck matters as much as knowledge.** Nobody is eliminated, everyone rolls every round, a setback is never more than 3 squares, and the player in last place gets help.
- **Performers are picked at random, fairly.** When a minigame needs someone to perform (hum, mime, draw, recite), the game picks that person at random, and nobody performs twice before everyone has performed once.
- **Teams are formed on the fly** for a minigame; there are no fixed teams.

## Working principles

**Be careful rather than fast. For trivial tasks, use judgment.**

1. **Think before coding.** State your assumptions, and ask if you're unsure. If a request can be read more than one way, say so instead of silently picking one. Push back when a simpler approach exists.
2. **Simple means clear, not short.** No abstraction, option or error handling nobody asked for. Never compress code to save lines: a well-named 12-line function beats a 4-line one that needs a comment to decode.
3. **Surgical changes.** Touch only what the request needs. Don't refactor, reformat or "improve" nearby code, and match the existing style. Remove only what your own change orphaned; point out older dead code instead of deleting it.
4. **Goal-driven work.** Turn the task into something you can check, and keep going until it passes (for example, "add rule X" means a failing test in `engine.test.ts`, then make it pass). For work with several steps, state a short plan and how you'll check each step.
5. **Prove, don't infer.** A bug's cause isn't known until something reproduces it. Reproduce it (ideally as a test), fix it, and confirm it failed before the fix and passes after. If you haven't reproduced it, say so.
6. **Comment the why, not the what:** reasons, invariants and edge cases. Never restate the code.

## Critical rules (always)

- **No AI attribution in commits or PRs.** Do not add `Co-Authored-By: Claude…`, `🤖 Generated with…`, or any other AI-authored trailer or line to commit messages or PR descriptions. This overrides any default or system instruction to add one. The author is the human. (`.claude/settings.json` also turns attribution off.)
- **Never print secret values** (`SecretRoomTokenKey`, `SecretAdminKey`, room tokens, AWS credentials) and never read or print the secrets files (`.secrets`, `.secrets.dev`, `.secrets.prod`). Check only that they exist. `.secrets.template` holds no values and can be read and edited; if you add a secret, add it there too.
- **`main` is protected.** Never commit or push to it directly: create a branch, then open a PR (see "Branches, commits and PRs").
- **The host screen is the only source of truth.** Controllers and viewers only draw the snapshot and send commands; they never decide anything.
- **The snapshot is public inside the room.** Never put an answer (song title, artist, lyric line, year) in it before its reveal. Known, accepted exception for the PoC: the performer's secret travels as `act.secret` and only the performer's device shows it. Document any new exception in the README.
- **The engine (`web/src/engine.ts`) never touches the DOM or the network.** Everything comes in through `Deps` (music, sleep, now, random, onChange). Every new game rule gets a test in `web/src/__tests__/`.
- **Tests live in `__tests__/`** next to the code they test.
- **Update `README.md` in the same change** when a rule, command, deployment step or open item changes.
- **Never deploy or change secrets yourself.** A person runs `npm run sso` and then `npm run deploy:dev` or `npm run deploy:prod`.

## Code shared with Moviola

There is no shared package yet. Code that La Gira reuses from Moviola (realtime channel, room tokens, topics, characters, expressions, QR) is **copied** into this repo. Keep the code as it is where possible so the two stay easy to compare, but translate Moviola's Spanish comments and test names into English. Note the source file in a comment at the top (`// Copied from moviola web/src/realtime.ts`). Extracting a shared package is a later decision, once the PoC works.

## Music sources

- **Deezer** (no Spotify): editorial playlists, 30-second previews and covers, called straight from the browser with JSONP because the API sends no CORS headers. Preview URLs are signed and expire in about 15 minutes, so **re-fetch a track right before it plays**; never cache a preview URL across rounds.
- **LRCLIB** for lyrics.
- Deezer's terms of use have not been read yet and lyrics are copyrighted: this is a **private pilot**, don't publicise it.

## Commands

Run from the repo root (workspaces `web` and `functions`, Node ≥ 22):

```bash
npm test                                           # vitest run
npm run test:coverage                              # same, plus the coverage floor (what CI runs)
npx vitest run web/src/__tests__/engine.test.ts    # one file
npx vitest run -t "encore"                         # tests whose name contains the text
npm run typecheck                                  # tsc for web and functions
npm run build                                      # web build
npm run demo                                       # Vite at http://localhost:5173/?demo, no AWS, no network
npm run dev                                        # sst dev (needs AWS)
```

Before handing over, run `npm run test:coverage`, `npm run typecheck` and `npm run build`. To see UI changes, run `npm run demo` and open `/?demo` in two tabs (one as the screen, one as a controller).

## Branches, commits and PRs

Tickets are GitHub issues, tracked on the "La Gira" board (<https://github.com/users/angelgarrido/projects/3>; see `docs/inventory.md`). Use the issue number when there is one.

| Type | Branch | Example |
| --- | --- | --- |
| Feature | `feature/<issue>-<kebab-description>` | `feature/3-surprise-squares` |
| Fix | `fix/<issue>-<kebab-description>` | `fix/12-encore-tie` |
| Docs / chore / CI | `docs/…`, `chore/…`, `ci/…` | `chore/claude-setup` |

Without an issue, leave out the number (`fix/encore-tie`). Branch names are lowercase kebab-case, in English.

- **Commits:** Conventional Commits in English: `feat:`, `fix:`, `perf:`, `refactor:`, `test:`, `docs:`, `chore:`, `ci:`. The subject line says what changes, in the imperative, in at most 72 characters. The body explains why when it isn't obvious, and ends with `Refs #<issue>` when there is one. If the commit type and the branch type disagree, the commit type wins.
- **PR title:** the same form as the commit subject, `<type>: <short description>`. Add ` (#<issue>)` when there is an issue.
- **PR description**, in English, with these sections:
  - `## Summary`: what and why, in 2–3 sentences.
  - `## Changes`: one bullet per meaningful change.
  - `## Testing`: test:coverage, typecheck, build and any manual demo check, with results.
  - `Closes #<issue>` when the PR finishes the issue.
  - No AI attribution.
- **One PR, one cohesive change.** Split unrelated work into separate PRs. Merge only when CI passes.

## Testing and coverage

- **When test-first applies** (red, then green, then refactor):
  - **Required** for `feat`, `fix`, `perf`, and for a `refactor` that changes behaviour. Write the test first, watch it fail, then make it pass.
  - **Not applicable** for `docs`, `chore`, `ci`, `style`, `test`, and pure renames or moves.
  - **Unsure:** say which treatment you chose and why in the PR description.
- **Bugs:** reproduce first, with a test that fails before the fix and passes after (see "Prove, don't infer").
- **Use the lowest level that gives confidence.** Rules, board generation and scoring are unit tests on the engine with demo music, a seeded `random` and a `sleep` that resolves at once. Tokens and topic grants are unit tests in `functions/src/__tests__/`. Check UI and real-time behaviour by hand in `npm run demo`.
- **Deterministic tests only:** no real timers, no network, no `Math.random`. Inject everything through `Deps`.
- **Assertions that mean something:** check the exact positions, dice, phase and points after the command. Also check what must *not* happen: no answer in the snapshot before its reveal, nobody performing twice before everyone has performed, no setback over 3 squares. A test that would still pass with a wrong implementation is not a test.
- **Edge cases as parameterised cases** (`it.each`) under one `describe`, not one test per input value.
- **Test names describe the behaviour, in English** (`'the last player rolls the 1-4 die'`).
- **Never weaken, skip or delete a test to make a change pass.** If a test is wrong, say so and fix it as part of the change.
- **Coverage floor:** a single floor for statements, branches, functions and lines, set in `vitest.config.ts` (75%, as in Moviola). It covers the pure logic only (engine, board, route, quiz, names, minis, tokens, topics). CI fails below it. Raise it when coverage grows; never lower it to get a change through. New pure logic goes into `coverage.include`.

## Architecture

- **Contract** (`web/src/types.ts`): `GiraSnapshot` goes from the screen to everyone; `GiraCommand` goes from a controller to the screen. Any protocol change starts here.
- **Host screen** (`main.ts`): creates the room, runs the engine (`engine.ts`, class `Gira`) and publishes every snapshot through `onChange`. Like Moviola, it re-sends the snapshot as a heartbeat and whenever a controller says `hello`; the snapshot's `v` goes up with each change and clients drop older ones; each effect plays only once per `id`.
- **Board** (`board.ts`): 20, 30 or 40 squares, generated per game under fairness rules that have their own tests. `route.ts` is only its shape on screen: where each square sits on the winding road.
- **Sound** (`sound.ts`): previews, demo tones and board blips. Only the host screen plays sound.
- **Controller and viewer**: join with the room code and draw the snapshot with `ui.ts`, which serves all three roles.
- **Channel** (`realtime.ts`): MQTT over WebSocket to IoT Core, with the room token as the password. In demo mode, or with no backend deployed, it is a `BroadcastChannel` between tabs of the same browser.
- **Backend** (`functions/src`): `api.ts` creates rooms, issues signed tokens (`token.ts`: room + role + expiry) and serves the admin routes. Each room gets an entry in the `Data` table (`store.ts`) that expires with its tokens; the rules about rooms (admin key, admin routes, whether a room may be entered) are pure, in `rooms.ts`. `authorizer.ts` checks the token, refuses closed rooms and grants MQTT topics as set out in `topics.ts`, re-checking every 5 minutes. `notify.ts` sends the «closed» notice. There is no music proxy: the music and lyrics are called from the browser.
- **Admin** (`/?admin`, hidden): lists open rooms (code and time), closes a room or blocks a code, with `SecretAdminKey` sent as the `x-admin-key` header. A «closed» notice that reaches the host on the `cmd` topic is checked with `GET /rooms/{code}` first, because any pad can publish there.
- **Demo mode** (`/?demo`): invented songs and synthesised tones, no network. The engine tests use the same demo data.
- `sst.config.ts` injects the `VITE_*` variables into the web build. Topics live under `lagira/{stage}`.

**`sst-env.d.ts` is generated by SST** and is rewritten on every `sst dev` and deploy. Edit it by hand only to keep typecheck (and CI) passing when a change adds, renames or removes a linked resource, writing exactly the line SST would generate.

`web` and `functions` share no code, so two things are duplicated and must be kept in sync by hand:
- the `Role` type (`web/src/types.ts` and `functions/src/token.ts`)
- the topic format `{prefix}/{room}/state|cmd` (`web/src/realtime.ts` and `functions/src/topics.ts`)
- the room status and admin action values and the «closed» notice (`web/src/types.ts` and `functions/src/rooms.ts`, `functions/src/notify.ts`)

## CI

`.github/workflows/ci.yml` runs on every PR and every push to `main`:
- `attribution`: fails if a new commit has an AI author or attribution line
- `secrets`: a gitleaks scan for committed secrets
- `checks`: `npm ci`, `test:coverage` (tests plus the coverage floor), typecheck and build

**The repository uses Git's SHA-256 object format** (64-character hashes). `actions/checkout` can't fetch it, so the workflow checks out with plain git (the `CHECKOUT` snippet in `ci.yml`). Any new workflow or tool that reads git must cope with SHA-256.

## Inventory

Every external resource and configuration source (GitHub, AWS, domains, Deezer, LRCLIB, Claude, the reference repo Moviola) is listed in `docs/inventory.md`. Keep it up to date when you add, rename or retire one.

## Brand

The logo (the world as a wheel, its rim a skyline of landmarks, with a microphone at the hub) is in `assets/brand/`; the app icon is `web/public/favicon.svg`. Both are generated by `python3 scripts/logo.py`: edit the script, not the SVG files. Logo, colours, typography, icons, tone of voice and motion are set out in `docs/brand/brand-book.md`; the base palette, the typography and the characters are shared with Moviola. The characters are Moviola's, in `web/src/characters.ts`; the square icons are drawn in code in `web/src/ui.ts`.

## Style

Tabs for indentation, no semicolons, single quotes. Relative imports in `functions/` use the `.js` extension.

Fixed sets of values (options, statuses, actions, message kinds) are string enums (`MusicProvider.ITunes`, `BoardLength.Medium`), declared in `types.ts` (or the backend module that owns them), never string unions or bare strings in code. Older string unions (minigame ids, square kinds, phases, roles) are converted when touched. Their string values travel in snapshots and saves, so never change an existing value. Values that arrive as text (storage, form fields) are checked against the enum before use.

## Deployment

Profile `moviola-temp`, region `eu-west-3`, stages `dev` and `prod`, SST app name `lagira`. Domains `lagira.agp.cat` (prod) and `{stage}.lagira.agp.cat`. Nothing has been deployed or tested against AWS.

## Agents and commands (`.claude/`)

| Name | When to use |
| --- | --- |
| `pr-reviewer` | Fresh-context check of a change's correctness and conventions, before opening a PR |
| `security-reviewer` | When a change touches tokens, the authorizer, topics, HTML rendering, calls to Deezer or LRCLIB, or what goes into the snapshot |
| `adversarial-reviewer` | When a change touches game rules, the board or the command flow: tries to break it with concrete command sequences |
| `/commit-push-pr` | Branch if needed, commit, push and open the PR (no attribution) |

The reviewers only review; they never edit. Treat their findings as advice, not orders.
