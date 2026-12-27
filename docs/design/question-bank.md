# Design: question bank (#12)

Status: **proposal, not built**. First written 2026-12-26; rewritten 2026-12-27 with the owner's decisions. Nothing here is code yet.

## Goal

Better questions than the ones `quiz.ts` builds from track metadata, kept between games and rated by the players. A background pipeline looks for facts about artists, records and songs (open data, music news and gossip), turns the best ones into questions with an LLM, and stores them. Each game takes stored questions for the songs in its pool; songs nobody has played yet are queued, so the bank grows with every game and each song is processed once.

The same pipeline must later serve Moviola (films instead of songs), so nothing in it is specific to music except the collectors.

## Decisions so far

| # | Decision | Date |
| --- | --- | --- |
| 1 | No Deezer content goes to the LLM. Facts come from open data and from allowed websites; the bank is keyed on our own entities, not on Deezer ids. | 2026-12-27 |
| 2 | One DynamoDB table is the exception to "no database" (the `Data` table added with the admin page, #29). | 2026-12-27 |
| 3 | Claude Opus 5.5 is the starting model for every step, and the model must be easy to change per step; a change through a deploy is enough. Every question stores its language (`lang`). | 2026-12-27 |
| 4 | More quantity and more gossip now: one source is enough. A fact that other, independent sites also state ranks higher. The source is always kept and always shown, with its link. | 2026-12-27 |
| 5 | Every question is linked to the inventory item it is about (artist or group, record, song). | 2026-12-27 |
| 6 | The vote buttons appear on every question: «Me gusta», «No me gusta», «Incorrecta». We count how many times each question was shown and each reaction. | 2026-12-27 |
| 7 | Lyric gaps: take the lyrics from the lyrics source, find the chorus or a well-known passage, let the LLM choose what to hide (two words or a whole line), and store only that short passage, with its source. | 2026-12-27 |
| 8 | Prompts are plain files in the repo, versioned. | 2026-12-27 |
| 9 | Async work follows the pattern used in the owner's other project (TODAY): SQS queues with Lambda workers and dead-letter queues, an LLM task registry, no Step Functions. | 2026-12-27 |
| 10 | The admin page gets a questions screen: search, create, edit, hide, reclassify and delete, behind the same admin secret as the rooms screen (`SecretAdminKey`). | 2026-12-27 |
| 11 | Enough questions: 5 per song, 10 per record, 20 per artist. An entity where nothing new was found is marked so it is not searched again and again. | 2026-12-27 |
| 12 | Keep the budget casual: at most 100 entities a day, and each game queues at most 5 songs, 2 records and 2 artists. | 2026-12-27 |
| 13 | When the search keeps finding sites that are not on the list, the admin can see them and add more sources. | 2026-12-27 |
| 14 | An import format (JSON Lines) to start the bank with a list of about 1,000 songs or artists, made outside the pipeline at a controlled cost. | 2026-12-27 |

## How it fits the game

1. **Game start.** The host sends the artist and title of the songs in its pool (at most 100) to `POST /bank/questions` with its room token. The API resolves them to entities, returns the active questions for those songs, their records and their artists, ranked (see "Ranking"), and the stored lyric passages for those songs.
2. **Unknown songs.** Songs, records and artists below their target (see "When it runs") and not marked as exhausted are sent to the `BankCollect` queue. The call returns at once; the game never waits. Those songs use the `quiz.ts` questions and the live «letra» gaps, as today.
3. **In the game.** A minigame takes a bank question first when there is one. The question and its source are sent to the snapshot only at the reveal (the source can give the answer away).
4. **Votes.** See "Votes". The host sends the counts at the end of each minigame in one `POST /bank/votes`.

## Inventory: what a question is about

Everything hangs on **entities**. An entity is one thing a question can be about.

```ts
enum EntityKind { Artist = 'artist', Record = 'record', Song = 'song' }   // Moviola adds Film, Person
enum Domain { Music = 'music', Film = 'film' }
```

| Field | Meaning |
| --- | --- |
| `id` | Our id (`ent_<random>`), stable forever |
| `domain`, `kind` | `music` + `artist` / `record` / `song` |
| `name` | As shown on screen («Rosalía», «Motomami», «Despechá») |
| `mbid` | MusicBrainz id when we found one (artist, release group, recording); empty otherwise |
| `parents` | A song points to its record(s) and artist(s); a record points to its artist(s) |
| `lang` | Main language of the song, when known (from MusicBrainz or the lyrics) |
| canonical fields | From MusicBrainz only: year, country, type, members, record type, track count (see below) |
| `mergedInto` | Set when the admin merged this entity into another |
| `aliases` | Normalised «artist\|title» keys that resolve to this entity (lowercase, no accents or punctuation, "feat." and "remastered" removed) |

**Resolving a track** (artist + title from iTunes or Deezer) to entities is the first step of every run: look up the alias; if it is missing, search MusicBrainz for the recording, its release group and its artists, and create or reuse those entities. If MusicBrainz has nothing, entities are still created from the names alone, without `mbid`, so gossip about an artist missing from MusicBrainz still has somewhere to live.

**Canonical data.** It matters, for three reasons: the same song comes from iTunes and Deezer with different titles («Despechá», «DESPECHÁ», «Despechá - Single»); a remaster, a live version and the original must be one song, or its questions are split and its count never fills; and the facts the LLM extracts need something to be checked against. So:

- **The MusicBrainz id is the canonical identity** when there is one: two aliases that resolve to the same `mbid` are the same entity. A remaster, a live take or a radio edit resolves to the original recording's work when MusicBrainz links them.
- **The entity keeps a few canonical fields** from MusicBrainz, not from the LLM: release year, country, type (person or group), members, record type (album, single, EP), track count. They are the answers to `Number` and `Choice` questions about plain facts, and the check step drops a fact that contradicts them (a release year that disagrees with MusicBrainz).
- **The name shown on screen** is MusicBrainz's name, unless the admin changes it.
- **Duplicates are merged on the admin screen:** pick two entities, keep one; questions, facts, passages and aliases move to it, and the other stays as a pointer so old links still resolve.
- **Entities without `mbid`** keep the name they came with and get an `mbid` later if a new run finds one (then any duplicate is merged automatically).

**Linking a question.** Every fact and every question has one `about` entity (what it is about) and the `related` entities above it, copied at write time. A question about a song is used when that song is in the pool; a question about a record or an artist is used when any of its songs is. The extraction step must name the entity of each fact ("this fact is about the record, not the song"); the write step keeps that link, and the check step refuses a question whose text is about a different entity than its link.

## The pipeline

```
POST /bank/questions ──► BankCollect queue ──► Collect worker
                                                 1 Resolve  (MusicBrainz → entities)
                                                 2 Queries  (code, from templates)
                                                 3 Search   (Claude web search, allowed sites)
                                                 4 Filter   (inventory: drop URLs already read)
                                                 5 Read     (our fetch, robots.txt, hash)
                                                 6 Extract  (LLM: facts, each linked to an entity)
                                               ──► BankWrite queue ──► Write worker
                                                 7 Write    (LLM: questions in every kind that fits)
                                                 8 Check    (LLM: question against its fact)
                                               ──► BankLyrics queue ──► Lyrics worker
                                                 9 Passage  (code finds the chorus, LLM picks the gaps)
```

### When it runs

| Trigger | What it queues |
| --- | --- |
| **Game start** | Songs of the pool (and their records and artists) that are below their target and not marked as exhausted. Processed within minutes, ready for the next game. |
| **Every night** (`sst.aws.Cron`, 04:00 Madrid) | With what is left of the day's cap, in this order: the entities played most in the last 7 days that are still below target; then the top songs of each category's chart (iTunes RSS) not yet in the bank, so popular songs are ready before anyone plays them; then a gossip refresh for the most played artists (new articles only, see "Inventory of sources"). |
| **Admin** | «Buscar ahora» on an entity, which ignores the exhausted mark. |

All three go through the same queues and count against the same daily cap; the nightly run uses what the day left over.

**Budget rules** (settings on the admin page, kept small on purpose):

| Rule | Value |
| --- | --- |
| Entities processed per day, all triggers together | **100** |
| Queued by one game | at most **5 songs, 2 records, 2 artists**, the ones from the pool with the fewest questions first |
| Pages read per entity and run | at most 10 |
| Kill switch | stops every trigger at once |

An entity counts once per run, whatever it finds. When the day's cap is used up, the rest waits for the next day; the game never notices.

**Targets:** an entity stops being queued when it has enough active questions: **5 for a song, 10 for a record, 20 for an artist** (settings on the admin page).

**Exhausted mark.** When a run finds no new facts for an entity (no new pages, or pages with nothing usable), the entity gets `exhaustedUntil`: 30 days the first time, then 90, then 180. Until then no trigger queues it, so we don't pay for searching the same empty corners again and again. A run that finds something clears the mark. The admin sees the mark and can clear it.

### Steps

1. **Resolve.** As above. MusicBrainz allows about one request per second per client and asks for a descriptive User-Agent, so the collect worker runs with a concurrency of 1.
2. **Queries.** Built in code, never by the LLM, from templates per entity kind and in two languages (Spanish and the song's language), for example `"{artista}" curiosidades`, `"{artista}" anécdotas`, `"{canción}" "{artista}" historia de la canción`, `"{disco}" grabación`, `"{artist}" "{song}" meaning interview`. Templates are a list in code, so adding one is a one-line change.
3. **Search.** Claude's web search tool with `allowed_domains` set to the allowed sites (see "Sites"), so the results are real pages and never URLs the model remembers. We keep only the result URLs from this step.
4. **Filter.** Drop every URL already in the inventory of sources (see "Inventory of sources") and every site not on the list.
5. **Read.** Our own `fetch` from the worker, not the model's: it honours `robots.txt`, gives us the page text to hash, and keeps the inventory exact. Pages over a size limit are cut. The text is sent to the next step and **never stored**.
6. **Extract.** One LLM call per page. Input: the page text, the entities we are working on, and the facts we already hold for them (so it returns only new ones). Output (JSON schema, structured outputs), per fact:
   - `about`: which of the given entities it is about
   - `statement`: the fact in our own words, in Spanish, no copied sentences
   - `topic`: `Gossip`, `Story` (how the song was made, anecdotes), `Career`, `Record`, `Charts`, `Live`, `Trivia`
   - `interest`: 1–5, how surprising it would be at a party
   - `refersTo`: the date or year the fact is about, if any
   - `timeSensitive`: true when it may stop being true (relationships, "currently", records about to be broken)
7. **Write.** One LLM call per entity with its new facts. For each good fact it writes the question in every kind that fits (not all kinds fit every fact). The text must name the year when `timeSensitive` («En 2023, ¿con quién…?»).
8. **Check.** A second LLM call, with a different prompt, gets each question, its answer and the fact statement, and answers: does the question follow from the fact, is the answer the only right one, is it about the linked entity, does it give itself away. Failures are dropped and counted per prompt version, so a bad prompt shows up in the numbers.
9. **Passage.** See "Lyric passages".

### Kinds of question

```ts
enum QuestionKind {
	Open = 'open',            // shouted, the group judges: «¿De qué país es el grupo?»
	Choice = 'choice',        // four options on the phones
	Number = 'number',        // closest wins: «¿En qué año…?», «¿Cuántas semanas fue número 1?»
	TrueFalse = 'true-false', // «Este disco se grabó en una semana»
	Truths = 'truths',        // dos verdades y una mentira (#10)
}
```

`Open` and `Choice` share the same item: a question always stores its answer and three wrong options, so a minigame can show it either way. The timeline («línea de tiempo») already covers ordering.

### Difficulty

```ts
enum Difficulty { Easy = 'easy', Medium = 'medium', Hard = 'hard' }
```

- **Estimated** by the write step for each question (would most people at a party know it?).
- **Measured** in play: the host already knows, after the group judges or the phones answer, whether someone got it right. It sends `asked` and `correct` with the votes. Once a question has been asked 5 times, its measured rate replaces the estimate: over 60 % right is easy, under 25 % is hard.
- **Used** to keep a game balanced: a game aims for about half easy, a third medium and the rest hard, and never three hard questions in a row. A `Choice` question counts one level easier than the same question shown `Open`.
- It does **not** change who gets which question; the help for the player in last place stays on the board (the 1–4 die and the plain-square bonus), not in the questions.

### Why queues, and why no workflow engine

Same reasoning as the owner's other project (ADR-0080 there): each step takes seconds, the flow is linear, nothing waits for a person. SQS gives retries (3 attempts) and a dead-letter queue; each worker reports partial batch failures so only the failed messages come back. Each run is recorded as a `run` item per entity with the status of each step, which is what the admin screen shows and what stops a song from being queued twice. Step Functions would be a second record of the same state, with more infrastructure and no capability we need. We reconsider it if we switch to the Batch API (results take minutes to hours) or a step outgrows 15 minutes.

Three queues instead of one because the workers have different timeouts and limits: Collect is slow (network) and limited by MusicBrainz; Write and Lyrics are only LLM calls.

### LLM task registry

One table in code, as in the other project's ai-router: callers name a task, never a model.

```ts
enum BankTask { Extract = 'extract', Write = 'write', Check = 'check', Passage = 'passage' }

const TASKS: Record<BankTask, TaskProfile> = {
	[BankTask.Extract]: { model: 'claude-opus-5-5', maxOutputTokens: 4000, effort: 'medium', timeoutMs: 60_000, prompt: 'extract.v1.md', schema: ExtractOutput },
	…
}
```

- **Changing a model** is one line here and a deploy (enough for now, decided 2026-12-27).
- **Prompts** live in `functions/prompts/<task>.v<N>.md`. A change to a prompt is a new file with the next number, so old and new can be compared. Every fact and question stores the `model` and `prompt` that made it, which lets the admin find and hide everything a bad prompt produced.
- **Kill switch and daily cap.** An item in the table turns generation off, and a daily counter caps the number of entities processed per day. Both are checked before any LLM call and shown on the admin page.
- The Anthropic API key is an SST secret (`SecretAnthropicKey`), linked only to the three workers.

## Ranking

The owner wants quantity and gossip now, so a single source is enough to store and play a fact. A fact that other sites also state ranks higher; what counts is how many **different, independent** sites state it, not which site it is. What decides the order:

```
score = interest × topicWeight × freshness × corroboration × votes
```

| Factor | Value |
| --- | --- |
| `interest` | 1–5 from the extract step |
| `topicWeight` | per topic, a setting on the admin page; `Gossip` and `Story` start highest |
| `freshness` | 1 for facts that are not time-sensitive; for time-sensitive facts it falls with age, and they expire after `GOSSIP_MAX_AGE` (a setting, 3 years to start) |
| `corroboration` | 1 for one site, 1.25 for two, 1.5 for three or more. Counted by distinct site, so two pages from the same site count once, and a page that only repeats another site's story (the extract step says when a page names its own source) counts for that source, not as a new one |
| `votes` | `(likes + 1) / (likes + dislikes + 2)`; a question never shown starts at 0.5 plus a small bonus, so new questions get played |

A game takes questions at random, weighted by score, so the same top questions don't come up every time.

When the extract step finds a fact we already hold (it gets our existing facts as input), it does not create a new fact: it adds the page to that fact's sources, which is how corroboration grows. Accuracy is protected mainly by the check step, the «Incorrecta» button and the admin screen.

**Sources are always shown, with the link.** At the reveal the screen shows «Fuente: hola.com · 2023» (site and year of the fact), and every phone shows the same line as a link to the page, so anyone can open it. With several sources the screen names the first and «+2 más»; the phones list them all. The admin screen shows the full URLs. A question without a source is never stored, except questions created by hand on the admin page, whose source is «Equipo de La Gira».

## Which question, and when

The game, not the API, chooses; the host holds the questions it got at game start and never puts one in the snapshot before it is asked.

1. **Which minigames use the bank:** «quiz» and «duelo» use `Open` or `Choice` questions; «dos verdades y una mentira» (#10) uses `Truths`; `Number` and `TrueFalse` get their own quick rounds later. «letra» uses the stored lyric passages.
2. **Which question:** the minigame draws a track from the pool as it does today, then looks at the bank questions about that song, its record and its artist, in the kinds it can use. It draws one at random, weighted by score. If there is none, it uses the `quiz.ts` question for that track, as today.
3. **No repeats:** a question is asked at most once per game. The host also remembers the ids of the last 300 questions shown on that device (`localStorage`) and skips them while there are others, so the same group does not get the same questions next weekend.
4. **Balance:** at most two questions in a row about the same artist, and the difficulty mix in "Difficulty".
5. **What the snapshot carries:** the question text when it is asked; the answer, the source line and the link at the reveal.

## Votes

On every question, after the reveal, each phone shows three buttons for a few seconds: **👍 Me gusta**, **👎 No me gusta**, **⚠️ Incorrecta**. Nobody has to press anything, and the game does not wait.

- The host counts **`shown`** (one per question shown on the screen) and each reaction, one per phone per question, and sends them at the end of the minigame. The API adds them with `UpdateItem ADD`, so votes from two rooms at once never get lost.
- The questions `quiz.ts` builds from metadata get the buttons too. Their votes are counted per template (for example "which album is this song on"), since those questions are not stored one by one.
- **Retiring:** a question is hidden automatically when `wrong >= 2`, or when it has been shown at least 5 times and `dislikes - likes >= 3`. Hidden questions stay in the table so the pipeline does not generate them again, and the admin can bring them back.

Votes are anonymous: nothing about the player, the phone or the room is stored.

## Lyric passages (the chorus with gaps)

The owner's decision: get the lyrics from the lyrics source, find the chorus or a well-known passage, let the LLM choose the gaps, and keep only that passage.

1. **Fetch** the synced lyrics from LRCLIB, as the game already does.
2. **Find candidates in code.** In synced lyrics the chorus is the block of lines that repeats; code finds repeated blocks and keeps up to three candidates of 2–4 lines (the most repeated first, then the opening lines).
3. **The LLM chooses.** It gets the candidates and returns which one is the best known and **which to hide**: either two words, or one whole line, by its own judgement. It answers with line and word positions, never with text, so the passage itself is never rewritten by the model. Code checks the positions, rebuilds the gapped version and refuses anything that does not match the original exactly.
4. **Store only the passage:** at most 4 lines, in the song's original language, with `lang`, the LRCLIB id it came from, the line range, the gap positions, and the source shown on screen («Letra: LRCLIB»).

This replaces the random lines that «letra» uses today when a stored passage exists; the live random gaps stay as the fallback.

## Inventory of sources

Every page the pipeline has looked at is recorded, whether it gave facts or not, so it is never fetched or read by the model twice.

| Field | Meaning |
| --- | --- |
| key | `source#<sha256 of the cleaned URL>` (lowercase host, no tracking parameters, no fragment) |
| `url`, `site` | As found |
| `entities` | The entities it was read for |
| `fetchedAt`, `contentHash` | When, and a hash of the text (not the text) |
| `status` | `Used`, `NoFacts`, `Blocked` (robots.txt or 403), `Error`, `Removed` (by the admin), `Imported` |
| `facts` | How many facts came out of it |

- News and gossip pages are never fetched again.
- Reference pages (Wikipedia and similar) may be fetched again after `REFETCH_MONTHS` (a setting, 12 to start), and are only read again when the hash has changed.
- An `Error` page is retried at most twice, on later runs.

## The table

All in the existing `Data` table (pk/sk), next to the rooms:

| Item | pk | sk |
| --- | --- | --- |
| Entity | `entity#<id>` | `meta` |
| Alias | `alias#<kind>#<normalised artist\|title>` | `meta` |
| MusicBrainz pointer | `mbid#<mbid>` | `meta` |
| Fact | `entity#<id>` | `fact#<id>` |
| Question | `entity#<id>` | `q#<id>` |
| Lyric passage | `entity#<song id>` | `lyric#<id>` |
| Source | `source#<hash>` | `meta` |
| Run (step status, `exhaustedUntil`, misses so far) | `entity#<id>` | `run` |
| Template votes | `template#<name>` | `votes` |
| Settings (kill switch, cap, weights) | `bank` | `settings` |

A question item holds: `kind`, `lang`, `text`, `answer`, `options`, `about`, `related`, `facts` (fact ids), `sources` (URLs and sites), `topic`, `refersTo`, `expiresAt`, `status` (`Active`, `Hidden`, `Deleted`), `model`, `prompt`, `difficulty` (estimated), `createdBy` (`pipeline`, `admin` or `import`), `createdAt`, `editedAt`, `shown`, `asked`, `correct`, `likes`, `dislikes`, `wrong`.

One read per entity (`pk = entity#<id>`) brings its questions, facts and passages together, which is what the game start needs. Aliases and MusicBrainz pointers are small items that point to an entity, so finding one needs no index or scan; an entity and its pointers are written in one transaction that fails if a pointer already points elsewhere, so two writers can't make a duplicate. The kind is part of the alias, so a title track and its album («Motomami») stay two entities.

Queue priorities, highest first: `admin` («Buscar ahora»), `game`, `nightly`, `seed` (imports and seed lists). The admin search starts as a filtered scan: at a few thousand questions it costs nothing. A secondary index (by status and date) comes when the bank is large enough to need it.

## Import

To start with a bank instead of an empty table, the admin can import a file made outside the pipeline: by hand, by a script, or by an external LLM run under its own budget (for example a batch job). The import itself calls no LLM and costs nothing beyond the table writes.

**Format:** JSON Lines (`.jsonl`), one object per line, UTF-8, at most 5 MB per file (split bigger ones). Every line has `"v": 1` and a `type`. Lines refer to each other with a `ref`, a free slug that only has to be unique inside the file (`rosalia`, `rosalia/motomami`, `rosalia/despecha`).

```jsonl
{"v":1,"type":"artist","ref":"rosalia","name":"Rosalía","mbid":"…","country":"ES","artistType":"person","lang":"es"}
{"v":1,"type":"record","ref":"rosalia/motomami","name":"Motomami","artists":["rosalia"],"year":2022,"recordType":"album"}
{"v":1,"type":"song","ref":"rosalia/despecha","name":"Despechá","artists":["rosalia"],"records":["rosalia/motomami"],"year":2022,"lang":"es"}
{"v":1,"type":"question","about":"rosalia/despecha","kind":"choice","lang":"es","text":"¿En qué ciudad se grabó el videoclip de «Despechá»?","answer":"Mallorca","options":["Ibiza","Cádiz","Lanzarote"],"topic":"story","difficulty":"medium","refersTo":"2022","timeSensitive":false,"sources":["https://…"]}
```

| `type` | Required | Optional |
| --- | --- | --- |
| `artist` | `ref`, `name` | `mbid`, `country` (ISO 3166), `artistType` (`person`, `group`), `members` (names), `lang` |
| `record` | `ref`, `name`, `artists` (refs) | `mbid`, `year`, `recordType` (`album`, `single`, `ep`, `compilation`), `tracks` |
| `song` | `ref`, `name`, `artists` (refs) | `mbid`, `records` (refs), `year`, `lang` |
| `question` | `about` (ref), `kind`, `lang`, `text`, `answer`, `sources` (at least one `https` URL) | `options` (exactly 3 wrong ones; required for `choice` and `truths`), `topic`, `difficulty`, `refersTo`, `timeSensitive` |

Per `kind`: `choice` needs exactly 3 wrong `options`; `open` takes none or 3 (so it can also be shown as a choice); `truths` takes the lie as `answer` and the 2 true statements as `options`; `number` needs a number as `answer`; `true-false` needs `"true"` or `"false"`. No option may repeat the answer. Defaults: `topic` `trivia`, `difficulty` `medium`, `timeSensitive` false. A ready-to-copy example is `docs/examples/bank-import.jsonl`, and a test keeps it valid.

Values of `kind`, `topic`, `difficulty`, `artistType` and `recordType` are the enum values listed in this document. Lines can come in any order; a ref used before it is defined is fine.

**A seed list** is the same file with only `artist`, `record` and `song` lines and no questions: «start with these 1,000 songs». Every entity in it is queued for the pipeline at low priority, so it goes through within the daily cap (1,000 songs at 100 a day take ten days) and never spends more than the cap allows.

**What the import does:**

1. **Validates the whole file first** and stops if anything is wrong, with the line number and the reason: unknown `type` or enum value, missing required field, a ref that is never defined or defined twice, a question without a source, a source that is not `https`, text over the limits (question 200 characters, answer 80, option 80).
2. **Resolves entities:** an entity with an `mbid` already in the table, or whose alias (normalised artist + title) is, is reused instead of duplicated; the file's fields only fill the fields that are empty.
3. **Writes** the new entities and questions. Imported questions are `createdBy: import`, start with zero votes, and their `model` and `prompt` are whatever the file's optional `meta` line says (`{"v":1,"type":"meta","source":"chatgpt batch 2027-01","model":"…"}`), so a bad import can be found and hidden as a whole.
4. **Sources:** each URL is added to the inventory of sources as `Imported`, so the pipeline does not read it again. The import does not fetch the pages; questions from sites off the allowed list are still imported, but flagged on the admin screen.
5. **Reports:** entities created and reused, questions written, questions skipped as duplicates (same entity and same normalised text), entities queued.

A **dry run** option does steps 1 and 2 and the report, without writing anything.

## Admin: questions screen

On the hidden admin page (#29), behind the same admin secret (`SecretAdminKey`), and nothing more for now:

- **Search** by text, entity (artist, record, song), kind, topic, language, status, source site, model or prompt version; sort by score, votes, «Incorrecta» count or date.
- **Create** a question by hand: kind, text, answer, options, entity, language. Its source is «Equipo de La Gira».
- **Edit** text, answer and options. If the answer changes, `wrong` goes back to 0. The item keeps `editedAt`.
- **Hide / show.** Hidden questions are never played.
- **Reclassify:** kind, topic, language, or the entity it is linked to.
- **Entities:** rename, merge duplicates, clear the exhausted mark, «Buscar ahora».
- **Delete.** The question is marked `Deleted` and its text cleared, rather than removed, so the pipeline does not write it again from the same fact.
- **Sources:** pages read, the allowed sites, «Sitios sugeridos», «Comprobar», «Añadir / Descartar», «Buscar fuentes» (see "Sites").
- **Pipeline:** queued and failed runs (dead-letter queue), the kill switch, the daily cap, topic weights, targets per entity kind.
- **Lyric passages:** list and delete.
- **Import:** upload a `.jsonl` file, dry run first, then import (see "Import").

## Moviola

The pipeline is the same for films; only these change: the entity kinds (`Film`, `Person`), the resolver (Wikidata or TMDB instead of MusicBrainz), the query templates and the allowed sites. Every item has `domain`. The plan is to build it in La Gira first and, when Moviola needs it, decide whether it becomes a small service of its own that both games call, instead of copying it. That is the first real case for shared code between the two games.

## Cost

Prices from the Anthropic model list cached on 2026-10-06; check them before building. Opus 5.5 costs $4 per million input tokens and $20 per million output tokens. Each entity is processed once, so the cost is per new song, not per game. The pages read in the extract step dominate the input. Web search has its own per-search price on top of the tokens, not yet checked. **None of this is measured:** the first run on 50 songs gives the real cost per song, the number of useful pages per search, and how many questions survive the check.

## How it will be tested

- Pure logic as unit tests, with no network: URL cleaning and hashing, alias normalisation, query templates, ranking, retiring, chorus detection, gap validation, and the parsing of each LLM output schema (good, broken and malicious outputs).
- The workers behind ports (MusicBrainz, search, fetch, LLM, store) with fakes in the tests, as the engine does with `Deps`.
- The 50-song run by hand, after deploy, with the results reviewed on the admin screen.

## Not in scope (for now)

- Personalisation by group.
- Questions about the lyrics' meaning generated from the full lyrics (only short passages, as above).
- Corroboration as a ranking factor (decision 4).

## Sites

The search only returns pages from the allowed list, and the read step fetches only those. A site goes on the list only if its `robots.txt` does not shut out AI agents (`ClaudeBot`, `Claude-SearchBot`, `Claude-User`, `anthropic-ai`), since its text is sent to Claude. The read step also checks `robots.txt` for every URL before fetching it, because a site can close single sections.

**First list** (robots.txt checked on 2026-12-27, the root path only; each site's terms of use not read yet):

| Site | Kind | Language |
| --- | --- | --- |
| es.wikipedia.org, en.wikipedia.org | Reference | es, en |
| allmusic.com | Reference, biographies, reviews | en |
| setlist.fm | Concerts, what was played where | en |
| songfacts.com | Stories behind songs | en |
| lahiguera.net (Musicalia) | Spanish charts and music news | es |
| efeeme.com | Spanish music press, history | es |
| mondosonoro.com | Spanish music press | es |
| muzikalia.com | Spanish music press | es |
| mariskalrock.com | Rock and metal | es |
| es.rollingstone.com | Music press (Rolling Stone en Español) | es |
| remezcla.com | Latin music | en |
| rtve.es | Public broadcaster (Radio 3, news) | es |
| europafm.com, ondacero.es | Radio: music news, interviews | es |
| europapress.es | News agency, culture and celebrity | es |
| hola.com | Gossip | es |
| bekia.es | Gossip | es |
| telecinco.es | TV, celebrity | es |
| lavozdegalicia.es | Newspaper | es |
| infobae.com, clarin.com | Latin American press, celebrity | es |

**Checked and left out** because their `robots.txt` blocks one or more AI agents: genius.com, songmeanings.com, whosampled.com, officialcharts.com, billboard.com, rollingstone.com, nme.com, pitchfork.com, people.com, peopleenespanol.com, eonline.com, jenesaispop.com, los40.com, cadena100.es, cadenadial.com, diezminutos.es, vanitatis.elconfidencial.com, vogue.es, elle.com, elmundo.es, elpais.com, abc.es, 20minutos.es, lavanguardia.com, theguardian.com, bbc.co.uk.

**Could not check** (the site refused the request): lecturas.com, semana.es, cuore.es, discogs.com, elperiodico.com. They stay off the list until checked from the worker.

The list lives in the settings item (it starts with the list above) so the admin can add or take off a site without a deploy. Robots.txt changes, so the worker reads it again at least once a week.

**Finding more sources.** The normal search only looks at allowed sites, so it can't show what it is missing. So one search in ten runs **without** the site filter, and for that one the worker keeps only the result domains, never reads the pages. It counts, per domain, how many times it came up and for which entities. On the admin page:

- **Sitios sugeridos:** domains that keep coming up and are not on the list, most frequent first, with an example URL.
- **Comprobar:** checks the domain's `robots.txt` for the AI agents and shows the result.
- **Añadir / Descartar:** adding puts it on the list from the next run; discarding hides it from the suggestions. Sites already left out for their robots.txt are shown as blocked, so it is clear why.
- **Buscar fuentes** for one entity: runs a search without the filter now and shows the domains found, without reading anything.

## Open questions for the owner

1. ~~Which sites go on the allowed list?~~ First list above; to confirm.
2. ~~Model change through a deploy, or from the admin page?~~ A deploy is enough.
3. ~~How many questions before an entity stops being queued?~~ 5 per song, 10 per record, 20 per artist, plus the exhausted mark.
4. ~~Lyric passages~~ Accepted.
5. Is the first list of sites good, and are there sites you read that are missing?
6. ~~Nightly run and daily cap~~ 04:00, 100 entities a day, 5 songs + 2 records + 2 artists per game. Reading pages dominates the cost: about 10 pages of about 5,000 tokens is about $0.20 per entity in input alone at the Opus price, so a full day of 100 would be about $20. That is an estimate; the 50-song run gives the real figure, and the cap can go down from the admin page.
