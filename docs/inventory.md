# Inventory

Everything La Gira depends on outside this repository, and every file inside it that holds configuration. Keep it up to date when you add, rename or retire something. Never write secret values here, only names and where they live.

Last reviewed: 2026-12-26.

## Planning, tickets and AI

| What | Where | Notes |
| --- | --- | --- |
| Ticket system | GitHub Issues: <https://github.com/angelgarrido/la-gira/issues> | One issue per piece of work; branches and PRs reference it (see `CLAUDE.md` → "Branches, commits and PRs"). |
| Board | None yet | Moviola uses a GitHub Projects board; add one here if La Gira gets its own. |
| Claude Code config | `CLAUDE.md`, `.claude/` | Rules, reviewer agents (`pr-`, `security-`, `adversarial-reviewer`), `/commit-push-pr` and settings (attribution off, secrets and deploys blocked). Copied from Moviola on 2026-12-26 and adapted. Personal overrides go in `.claude/settings.local.json`, which git ignores. |
| Claude Code memory | `~/.claude/projects/-Users-angel-code-la-gira/memory/` | Local to this machine, and tied to the folder path. |
| Reference repo | Moviola: <https://github.com/angelgarrido/moviola> (local `~/code/moviola`) | Source of the conventions, CI, SST shape, realtime channel, room tokens, characters and expressions. Code reused from it is copied, not shared (see `CLAUDE.md` → "Code shared with Moviola"). |

## Code and delivery

| What | Where | Notes |
| --- | --- | --- |
| Repository | <https://github.com/angelgarrido/la-gira> | Public. Default branch `main`. Git SHA-256 object format. |
| CI | GitHub Actions, `.github/workflows/ci.yml` | Jobs `checks` (tests with the coverage floor, typecheck, build), `attribution` and `secrets` (gitleaks). No deploy job. |
| Brand assets | `assets/brand/`, `web/public/favicon.svg` | Logo mark and horizontal logo. No brand book yet. |
| Fonts | Google Fonts (Bebas Neue, DM Sans) | Loaded from `web/index.html`, as in Moviola. |
| Branch protection | GitHub → Settings → Branches → `main` | To match Moviola: require a PR (no approval), the CI jobs passing, resolved conversations; no force pushes or deletion; merged branches deleted automatically. |

## AWS

Nothing has been deployed. Shares Moviola's account and profile.

| What | Value |
| --- | --- |
| Login | `npm run sso` → `aws sso login --sso-session=neurobrew` |
| CLI profile | `moviola-temp` (dropped in CI, when `CI` is set) |
| Region | `eu-west-3` (Paris) |
| SST app name | `lagira` |
| Stages | `dev`, `prod`, and personal stages |
| Tags on every resource | `project=lagira`, `owner=angelgarrido`, `managed_by=sst`, `environment=<stage>` |

Resources for each stage (defined in `sst.config.ts`, not deployed yet): `Web` (`sst.aws.StaticSite`), `Api` (`sst.aws.Function`, rooms and tokens only) and `Realtime` (`sst.aws.Realtime`, topics under `lagira/<stage>`).

## Domains

| Stage | Domain |
| --- | --- |
| `prod` | `lagira.agp.cat` |
| any other | `<stage>.lagira.agp.cat` |

DNS is the Route 53 zone `agp.cat` that Moviola already uses (see Moviola's inventory). No records for `lagira` yet; SST creates them on the first deploy.

## Secrets

| Name | Used by | Stored in |
| --- | --- | --- |
| `SecretRoomTokenKey` | `Api`, `Realtime` authorizer (signs and checks room tokens) | SST secret per stage, loaded from `.secrets.<stage>`. Must differ from Moviola's. |

Local files `.secrets`, `.secrets.dev` and `.secrets.prod` are ignored by git; `.secrets.template` lists the keys.

## Third-party services

| Service | Used for | Notes |
| --- | --- | --- |
| Deezer API | Editorial playlists, 30-second previews, covers | Called from the browser with JSONP (no CORS headers). Preview URLs are signed and expire in about 15 minutes. Terms of use not read yet. |
| LRCLIB | Lyrics | Lyrics are copyrighted: private pilot only. |
