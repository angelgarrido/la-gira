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
| 3 | Claude Opus 5.5 is the starting model for every step, and the model must be easy to change per step. Every question stores its language (`lang`). | 2026-12-27 |
| 4 | More quantity and more gossip now, rather than only facts confirmed twice. The source is always kept and always shown. | 2026-12-27 |
| 5 | Every question is linked to the inventory item it is about (artist or group, record, song). | 2026-12-27 |
| 6 | The vote buttons appear on every question: «Me gusta», «No me gusta», «Incorrecta». We count how many times each question was shown and each reaction. | 2026-12-27 |
| 7 | Lyric gaps: take the lyrics from the lyrics source, find the chorus or a well-known passage, let the LLM choose what to hide (two words or a whole line), and store only that short passage as a quotation, with its source. | 2026-12-27 |
| 8 | Prompts are plain files in the repo, versioned. | 2026-12-27 |
| 9 | Async work follows the pattern used in the owner's other project (TODAY): SQS queues with Lambda workers and dead-letter queues, an LLM task registry, no Step Functions. | 2026-12-27 |
| 10 | The admin page gets a questions screen: search, create, edit, hide, reclassify and delete. | 2026-12-27 |

## How it fits the game

1. **Game start.** The host sends the artist and title of the songs in its pool (at most 100) to `POST /bank/questions` with its room token. The API resolves them to entities, returns the active questions for those songs, their records and their artists, ranked (see "Ranking"), and the stored lyric passages for those songs.
2. **Unknown songs.** Songs that have no entity yet, or fewer than `MIN_QUESTIONS` active questions and no recent run, are sent to the `BankCollect` queue. The call returns at once; the game never waits. Those songs use the `quiz.ts` questions and the live «letra» gaps, as today.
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
| `aliases` | Normalised «artist\|title» keys that resolve to this entity (lowercase, no accents or punctuation, "feat." and "remastered" removed) |

**Resolving a track** (artist + title from iTunes or Deezer) to entities is the first step of every run: look up the alias; if it is missing, search MusicBrainz for the recording, its release group and its artists, and create or reuse those entities. If MusicBrainz has nothing, entities are still created from the names alone, without `mbid`, so gossip about an artist missing from MusicBrainz still has somewhere to live.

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

- **Changing a model** is one line here and a deploy. If the owner wants to change it without a deploy, the same profile can be overridden from the admin page (an item in the table); that is a small later step, not needed to start.
- **Prompts** live in `functions/prompts/<task>.v<N>.md`. A change to a prompt is a new file with the next number, so old and new can be compared. Every fact and question stores the `model` and `prompt` that made it, which lets the admin find and hide everything a bad prompt produced.
- **Kill switch and daily cap.** An item in the table turns generation off, and a daily counter caps the number of entities processed per day. Both are checked before any LLM call and shown on the admin page.
- The Anthropic API key is an SST secret (`SecretAnthropicKey`), linked only to the three workers.

## Ranking

The owner wants quantity and gossip now, so corroboration is **not** a ranking factor and a single source is enough. What decides the order:

```
score = interest × topicWeight × freshness × votes
```

| Factor | Value |
| --- | --- |
| `interest` | 1–5 from the extract step |
| `topicWeight` | per topic, a setting on the admin page; `Gossip` and `Story` start highest |
| `freshness` | 1 for facts that are not time-sensitive; for time-sensitive facts it falls with age, and they expire after `GOSSIP_MAX_AGE` (a setting, 3 years to start) |
| `votes` | `(likes + 1) / (likes + dislikes + 2)`; a question never shown starts at 0.5 plus a small bonus, so new questions get played |

A game takes questions at random, weighted by score, so the same top questions don't come up every time.

Accuracy is protected by other means, not by ranking: the check step, the «Incorrecta» button, and the admin screen. When a second site says the same thing, its URL is added to the fact's sources; that is shown but not scored.

**Sources are always shown.** At the reveal the screen shows «Fuente: elmundo.es · 2023» (site name and the year of the fact); the admin screen shows the full URLs. A question without a source is never stored, except questions created by hand on the admin page, whose source is «Equipo de La Gira».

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

**Legal risk, stated once.** A quotation is allowed under Spanish law (art. 32 LPI) for analysis, comment or critical judgement, with the source cited; a party game is not clearly one of those uses, and a song's lyrics are short, so even a chorus can count as a substantial part of the work. Storing passages is therefore an accepted risk of the private pilot, like playing lyrics today, and must be reviewed before anything public. Mitigations: only short passages, never whole lyrics, always with the source, and the admin can delete any passage.

This replaces the random lines that «letra» uses today when a stored passage exists; the live random gaps stay as the fallback.

## Inventory of sources

Every page the pipeline has looked at is recorded, whether it gave facts or not, so it is never fetched or read by the model twice.

| Field | Meaning |
| --- | --- |
| key | `source#<sha256 of the cleaned URL>` (lowercase host, no tracking parameters, no fragment) |
| `url`, `site` | As found |
| `entities` | The entities it was read for |
| `fetchedAt`, `contentHash` | When, and a hash of the text (not the text) |
| `status` | `Used`, `NoFacts`, `Blocked` (robots.txt or 403), `Error`, `Removed` (by the admin) |
| `facts` | How many facts came out of it |

- News and gossip pages are never fetched again.
- Reference pages (Wikipedia and similar) may be fetched again after `REFETCH_MONTHS` (a setting, 12 to start), and are only read again when the hash has changed.
- An `Error` page is retried at most twice, on later runs.

## The table

All in the existing `Data` table (pk/sk), next to the rooms:

| Item | pk | sk |
| --- | --- | --- |
| Entity | `entity#<id>` | `meta` |
| Alias | `alias#<normalised artist\|title>` | `meta` |
| Fact | `entity#<id>` | `fact#<id>` |
| Question | `entity#<id>` | `q#<id>` |
| Lyric passage | `entity#<song id>` | `lyric#<id>` |
| Source | `source#<hash>` | `meta` |
| Run | `entity#<id>` | `run` |
| Template votes | `template#<name>` | `votes` |
| Settings (kill switch, cap, weights) | `bank` | `settings` |

A question item holds: `kind`, `lang`, `text`, `answer`, `options`, `about`, `related`, `facts` (fact ids), `sources` (URLs and sites), `topic`, `refersTo`, `expiresAt`, `status` (`Active`, `Hidden`, `Deleted`), `model`, `prompt`, `createdBy` (`pipeline` or `admin`), `createdAt`, `editedAt`, `shown`, `likes`, `dislikes`, `wrong`.

One read per entity (`pk = entity#<id>`) brings its questions, facts and passages together, which is what the game start needs. The admin search starts as a filtered scan: at a few thousand questions it costs nothing. A secondary index (by status and date) comes when the bank is large enough to need it.

## Admin: questions screen

On the hidden admin page (#29), behind the same admin key:

- **Search** by text, entity (artist, record, song), kind, topic, language, status, source site, model or prompt version; sort by score, votes, «Incorrecta» count or date.
- **Create** a question by hand: kind, text, answer, options, entity, language. Its source is «Equipo de La Gira».
- **Edit** text, answer and options. If the answer changes, `wrong` goes back to 0. The item keeps `editedAt`.
- **Hide / show.** Hidden questions are never played.
- **Reclassify:** kind, topic, language, or the entity it is linked to.
- **Delete.** The question is marked `Deleted` and its text cleared, rather than removed, so the pipeline does not write it again from the same fact.
- **Sources:** list, and remove a site from future runs.
- **Pipeline:** queued and failed runs (dead-letter queue), the kill switch, the daily cap, topic weights.
- **Lyric passages:** list and delete.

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

## Open questions for the owner

1. Which news and gossip sites go on the allowed list? Wikipedia (es, en) and the music press of each language are the obvious start.
2. Is a model change through a deploy enough to start, or should the admin page be able to change it from day one?
3. `MIN_QUESTIONS` (how many active questions a song needs before it stops being queued): 5 to start?
4. Do you accept the lyric passages as a stated legal risk of the private pilot (see "Lyric passages")?
