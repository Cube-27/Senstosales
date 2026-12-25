# Decisions log

Agents log the decisions they make while writing specs and implementing them. Owner decisions belong in
ARCHITECTURE Appendix A; open owner questions belong in OPEN_QUESTIONS.md. What goes here and when to escalate:
`CLAUDE.md` §4–§5. While an orchestrator runs, workers put decisions in their PR body and the implementor copies
them in its tracker commit before `READY`, under the IDs the orchestrator gave at assignment (`CLAUDE.md` §3).

**Where an entry goes:**

- A decision that belongs to one spec goes at the end of that spec's file, `docs/decisions/SPEC-NN.md` (on a spec's
  first decision, create the file with the two-line header the others have). When a PR spans specs, it goes in the
  file of the spec the decision is about.
- Cross-cutting and process decisions (tooling, CI, orchestration, rules for every spec) and every `needs-owner` or
  `pending-owner` entry go in Entries below; open ones are also listed in the index of open items.
- D-IDs are one sequence across all files; the highest in use is
  `grep -rho "^### D-[0-9]*" docs/DECISIONS.md docs/decisions | sort | tail -1`. Older text that says "DECISIONS.md"
  means this log as a whole.

**Statuses:**

- `decided`: made by an agent within its authority. Stands unless the owner overrides it.
- `pending-owner`: a default an agent chose that the owner should confirm. Work proceeds on it.
- `needs-owner`: blocking. Work that depends on it stops until the owner answers.
- `decided-owner`: decided by the owner directly.
- `confirmed` / `overridden`: the owner's answer, with the date.
- `superseded`: replaced by a later entry. Link it.

**Rules:**

- Entries are append-only. To change a decision, add a new entry and mark the old one `superseded`.
- Keep each entry under about ten lines. Don't log trivial choices.
- No customer names and no secrets.

**Template:**

```
### D-NNNN — <title>
- Date: YYYY-MM-DD · Spec/PR: SPEC-NN PR M (#PR) · Status: decided | pending-owner | needs-owner
- Decision: <one or two sentences>
- Alternatives: <what else was considered>
- Why: <reason; cite ARCHITECTURE/spec sections or measured results>
- Reversible: yes | costly | no — <what reversing would take>
- Owner answer: <filled when confirmed or overridden>
```

---

## Index of open items

Items with status `needs-owner` or `pending-owner`. Keep this list current.

None.

---

## Entries

Cross-cutting, process and owner items.

### D-0001 — No release-age quarantine; trust policy no-downgrade

- Date: 2026-10-14 · Spec/PR: SPEC-00 PR 1 · Status: decided-owner
- Decision: `pnpm-workspace.yaml` sets `minimumReleaseAge: 0` with `trustPolicy: no-downgrade` (`trustPolicyIgnoreAfter` one year). There is no `.npmrc` release-age setting.
- Alternatives: pnpm's one-day default quarantine; a longer `minimumReleaseAge`.
- Why: Vite+ ships new dependency versions that a quarantine blocks; `no-downgrade` still refuses a release whose provenance or signature weakens. SPEC-00 §4.2 updated to match.
- Reversible: yes — change two settings in `pnpm-workspace.yaml`.
- Owner answer: Owner decision, 2026-10-14.

### D-0002 — Toolchain: Vite+ (Oxlint, Oxfmt, Vitest), TypeScript 7, no ESLint or Prettier

- Date: 2026-10-14 · Spec/PR: SPEC-00 PR 1 · Status: decided-owner
- Decision: `vp` is the single CLI: Oxlint (`vp lint`, including the C15 limits), Oxfmt (`vp fmt`), Vitest (`vp test`, imports from `vite-plus/test`), `vp staged` hooks. TypeScript 7 strict with `tsc -b`. Vite+ is not version-pinned through a catalog. No ESLint, Prettier or separate hook manager.
- Alternatives: ESLint + Prettier + lefthook; TypeScript 5.x.
- Why: One config and one CLI; Oxlint carries `max-lines` and `complexity` for C15 (SPEC-00 §4.2, README cross-cutting facts).
- Reversible: costly — lint and format configs and every test import would change.
- Owner answer: Owner decision, 2026-10-14.

### D-0016 — The UI freeze covers flows and on-screen elements

- Date: 2026-10-14 · Spec/PR: — · Status: decided-owner
- Decision: Frozen means the user flows and the set of on-screen elements: no flow changes and no added or removed elements, routes, labels or columns. Minor visual changes are allowed when they reduce maintenance, improve performance or increase consistency (e.g. shadcn/ui defaults where the difference is cosmetic, unified spacing and states). CSV/Excel layouts stay frozen cell for cell.
- Alternatives: Pixel-level match to legacy with only bug, accessibility, usability and consistency fixes (rev 1.1 wording).
- Why: A pixel match would make every shadcn/ui default a deviation (D-0015) with no benefit to users. ARCHITECTURE §1, §2 C7, §12.2 and A-2 (rev 1.2), CLAUDE.md C7, INV-66, INV-67, `docs/specs/README.md`, SPEC-14 and SPEC-15/16/17 (§1 and screenshot criteria) updated.
- Reversible: yes — reword C7 back.
- Owner answer: Owner decision, 2026-10-14.

### D-0018 — No Python in the repo tooling

- Date: 2026-10-14 · Spec/PR: tooling PR (#10) · Status: decided
- Decision: The merge guard is TypeScript (`tools/orchestrator/src/merge-guard.ts`, run by `node` with no build step, behaviour identical to `merge_guard.py`); the hook in `.claude/settings.json` denies when `node` or the script fails. The orchestrator tests are Vitest under `tools/orchestrator/test/`, including `bash -n` over `tools/orchestrator/*.sh`, so the `tools` CI job and `pnpm check:tools` fold into `check`. The shell scripts parse JSON with `node`. `ruff.toml`, `tools/tests/` and the uv/ruff/pytest steps are deleted; ARCHITECTURE rev 1.4 drops the C15 ruff C90 mention.
- Alternatives: Keep Python for the repo tools only (a second toolchain, uv on every machine and CI runner).
- Why: One language and one toolchain (Vite+) for the whole TypeScript project.
- Reversible: yes — tooling only.
- Owner answer: Owner decision, 2026-10-14.

### D-0019 — Node 26

- Date: 2026-10-14 · Spec/PR: tooling PR (#10) · Status: decided
- Decision: Node 26 everywhere: CI `setup-node` 26, `engines` `node >=26`, `@types/node` `^26`, and the Node 26 SEA sidecar (ARCHITECTURE rev 1.4: §3, §13, §16, A-4; SPEC-00, SPEC-01, SPEC-20).
- Alternatives: Stay on Node 24 LTS.
- Why: Node 26 becomes LTS in late October 2026, before the desktop release; it is installed on the build machine.
- Reversible: costly — the SEA sidecar and CI move together.
- Owner answer: Owner decision, 2026-10-14.

### D-0203 — Retarget stacked PRs to the merged PR's base

- Date: 2026-10-15 · Spec/PR: orchestrator tools (#48) · Status: decided
- Decision: Before merging, `merge_pr.sh` retargets each open PR based on the PR's branch to that PR's own base, not a hard-coded `main`.
- Alternatives: Always retarget to `main`.
- Why: GitHub deletes a merged PR's branch and closes the PRs based on it (#43 on #42). The PR's base is `main` in the usual case, keeps a longer stack intact, and needs no config value.
- Reversible: yes.

### D-0204 — Retarget before the merge, refuse on failure

- Date: 2026-10-15 · Spec/PR: orchestrator tools (#48) · Status: decided
- Decision: The retarget runs before `gh pr merge`; a failed list or retarget refuses the merge.
- Alternatives: Retarget after the merge, or warn and merge anyway.
- Why: After the merge the stacked PRs are already closed. If the merge then fails, the retargeted PRs only point at the base they would need anyway.
- Reversible: yes.

### D-0230 — The concurrent-batch rule is a skill rule, not a tools/checks scan

- Date: 2026-10-15 · Spec/PR: process (#52) · Status: decided
- Decision: The concurrent batch race (#37, #40, #50) is prevented by a skill rule (`/review-pr` §2.2, `/implement-pr` §4) and the regression test it requires, not by a `tools/checks` scan.
- Alternatives: A text scan that pairs status-guarded UPDATEs with audit inserts.
- Why: The guard (repositories) and the audit insert (shared service helper) are in different modules and joined at runtime; status filters also appear in reads and bulk updates; and a scan cannot see whether a guard fails the batch. It would be noisy and incomplete.
- Reversible: yes.

### D-0231 — The concurrent-batch rule sits in review-pr §2.2 Correctness

- Date: 2026-10-15 · Spec/PR: process (#52) · Status: decided
- Decision: The rule is part of `/review-pr` §2.2 (Correctness), not only reached through §2.6 (Recurring findings).
- Alternatives: Rely on the RECURRING.md row alone.
- Why: Reviewers then apply it to every write use case.
- Reversible: yes.

### D-0257 — Test helpers feed child stdin from a file, never a pipe

- Date: 2026-10-15 · Spec/PR: process fix (#57) · Status: decided
- Decision: `run()` in `tools/orchestrator/test/shell.ts` gives the child a temp file as stdin (empty when there is no input) instead of spawnSync's `input` pipe.
- Alternatives: Drain stdin in the hook command (changes production for a test); catch EPIPE in `run()` (hides failures, in effect a retry); special-case the one test (other callers keep the race).
- Why: A child that exits without reading stdin races the pipe write, and on Linux the lost race is an EPIPE (23 and 34 of 400 loaded runs failed before, 0 of 1,200 after); a file has no write to race.
- Reversible: yes.

### D-0343 — SPEC-00 §4.7 drops the `tools` required check

- Date: 2026-10-15 · Spec/PR: CodeAnt triage · Status: superseded by D-0517
- Decision: The ruleset's required checks are `check`, `licenses`, `real-data-scan`, then `build`, `audit`, `e2e`, `desktop` as each exists. `tools` is removed from SPEC-00 §4.7; the PR 1 row keeps its historical job list.
- Alternatives: Leave the spec as written (H1 applied from it would wait forever on a job nobody runs).
- Why: D-0018 folded the `tools` CI job into `check`; `ci.yml` has no `tools` job (CodeAnt on #10).
- Reversible: yes.

### D-0344 — Reviewers judge every CodeAnt inline finding

- Date: 2026-10-15 · Spec/PR: CodeAnt triage · Status: decided
- Decision: `/review-pr` §2.8: the reviewer waits for CodeAnt's review of the head commit, judges each inline finding (Nitpicks and PR Risk summaries skipped) with the same buckets as its own, and replies on each thread. A backfill triage of the 90 inline findings on merged PRs fixed the nine still valid (D-0343 among them) and logged two edge cases (EC-52, EC-53) in one PR.
- Alternatives: A merge-script check for unanswered bot threads (a second gate on a third-party bot's comment format).
- Why: Findings were triaged only when an agent happened to read them; CodeAnt caught defects our review missed (#37, #40, #50).
- Reversible: yes.

### D-0396 — D1's 100-parameter limit: chunk at the call site, refuse at the port

- Date: 2026-10-15 · Spec/PR: SPEC-07 PR 6 + SPEC-05 follow-ups (#80) · Status: decided
- Decision: Lists of rows or ids are chunked with `insertRows`, `idRuns` and `inBatches` (`packages/db`); `wrapDrizzle` refuses any statement binding more than 100 parameters before it runs, on every executor.
- Alternatives: Chunk automatically inside the port.
- Why: Built SQL can't be split safely in general; refusing at the port makes node:sqlite fail where D1 would, so every test catches a missed chunk.
- Reversible: yes.

### D-0400 — Remove the PreToolUse guards hook

- Date: 2026-10-15 · Spec/PR: SPEC-07 PR 6 + SPEC-05 follow-ups (#80) · Status: decided
- Decision: The hook in `.claude/settings.json` and the guard code only it ran (`guards.ts`, `merge-guard.ts`, `path-guard.ts`) and their tests are removed. `merge_pr.sh` stays the only merge path and `new_worktree.sh` the only way to create a worktree; INV-89 is enforced by `merge_pr.sh`, rulesets and review. ARCHITECTURE revision 1.7.
- Alternatives: Keep the hook.
- Why: Owner decision.
- Reversible: yes.

### D-0401 — One PR per batch of related rows

- Date: 2026-10-15 · Spec/PR: SPEC-07 PR 6 + SPEC-05 follow-ups (#80) · Status: decided
- Decision: One PR covers a batch of related ready rows, normally all ready rows of one spec or of adjacent specs touching the same code, 30-80 files or about 1500-4000 lines, on branch `spec-NN/pr-A-B-<name>`; one `/simplify` pass and one review per PR (CLAUDE.md §3, the skills).
- Alternatives: One row per PR.
- Why: Owner direction.
- Reversible: yes.

### D-0402 — At most two Vitest workers locally

- Date: 2026-10-15 · Spec/PR: SPEC-07 PR 6 + SPEC-05 follow-ups (#80) · Status: decided
- Decision: `vite.config.ts` sets `maxWorkers: 2` when `CI` is unset; CI keeps Vitest's default. Tests run through `pnpm test`, never `npx`.
- Alternatives: Cap CI too.
- Why: Several agents test at once on one machine (owner priority); CI time stays as it was.
- Reversible: yes.

### D-0414 — Docs-only changes skip the code jobs

- Date: 2026-10-15 · Spec/PR: SPEC-14 PRs 5-8 (#82) · Status: decided
- Decision: A pull request whose changed paths all match `docs/**`, `*.md` or `.claude/skills/**` skips check, licenses, build, audit and e2e through a first `changes` job and job-level `if:`; the `changes` job runs `vp fmt --check` on those files; an empty or failed diff and every push to main run everything. `CI_FIRST_JOB` is `changes`.
- Alternatives: Workflow-level `paths-ignore`.
- Why: Owner direction; failing open keeps a skipped `check` from hiding code changes.
- Reversible: yes.

### D-0465 — Decisions log split per spec

- Date: 2026-10-15 · Spec/PR: process (#85) · Status: decided
- Decision: Spec decisions live in `docs/decisions/SPEC-NN.md`; `docs/DECISIONS.md` keeps the rules, template, open items and cross-cutting/process entries. One D-ID sequence. The split put each entry in the file of the first spec its `Spec/PR` field names, except the process entries kept here and D-0397 (SPEC-05).
- Alternatives: One file with a per-spec index; per-PR files.
- Why: Agents read only their spec's decisions instead of 217 KB.
- Reversible: yes — concatenate the files.

### D-0466 — Done specs collapse to one line in ACTIVE.md

- Date: 2026-10-15 · Spec/PR: process (#85) · Status: decided
- Decision: A spec whose rows are all done becomes one line under "Done specs" (spec, PR numbers); its open notes move to "Follow-ups" unless a row not done already carries them. Agents read ACTIVE.md, ARCHITECTURE.md and DECISIONS.md by section, never in full (`CLAUDE.md` §1).
- Alternatives: Keep full tables.
- Why: Startup reads drop from about 88k tokens to about 10–15k.
- Reversible: yes — the rows are in git history.

### D-0515 — No React effects in web code

- Date: 2026-10-15 · Spec/PR: quality batch (#89) · Status: decided
- Decision: `vp lint` refuses `useEffect` and `useLayoutEffect` everywhere in `apps/web`: named or aliased imports (`no-restricted-imports` `importNames`) and `React.` members (`no-restricted-properties`). `lint-boundaries.test.ts` probes it. The alternatives are in ENGINEERING "No React effects".
- Alternatives: A text scan in `tools/checks`.
- Why: Owner rule. The lint rule catches aliases and member access.
- Reversible: yes.

### D-0516 — How web code replaces effects

- Date: 2026-10-15 · Spec/PR: quality batch (#89) · Status: decided
- Decision: The handler that picks files starts an upload run (`startUpload`), and `FileUploadModal` reads it with `useSyncExternalStore`. A document listener tied to an element's lifetime lives in that element's ref callback. A query acts on its own result through `meta.onSuccess`/`meta.onError`, which the `QueryCache` calls once per fetch.
- Alternatives: A module-level store for the search dialog's open state; toasts from a global store.
- Why: No effects, and no module state that leaks between tests.
- Reversible: yes.

### D-0517 — One implementor bot pass covers CodeAnt, CodeRabbit and SonarCloud

- Date: 2026-10-15 · Spec/PR: quality batch (#89) · Status: decided
- Decision: `/implement-pr` §6.1: once CI is green and before the reviewer starts, the implementor reads CodeAnt and CodeRabbit inline findings and SonarCloud's PR issues (public API) once. It fixes the valid ones, replies on each thread and lists the rest under the PR body's `## Bot findings`. `/review-pr` §2.8 judges that list and runs no second pass. Supersedes D-0344.
- Alternatives: The reviewer keeps CodeAnt and the implementor reads Sonar.
- Why: Owner direction: one pass, with its fixes in before the single review.
- Reversible: yes.

### D-0518 — Sonar rules that misread the codebase are excluded by rule and path

- Date: 2026-10-15 · Spec/PR: quality batch (#89) · Status: decided
- Decision: `.sonarcloud.properties` lists `sonar.issue.ignore.multicriteria` entries, each scoped by rule and path with its reason, and excludes generated files. ENGINEERING "Patterns the analysers flag" gives one do/don't line for each recurring valid pattern. No lint rule mirrors Sonar. Automatic analysis did not apply the multicriteria entries on #89, so the owner copies them into the Sonar UI (H9).
- Alternatives: Oxlint rules mirroring Sonar (dropped on owner correction).
- Why: Owner direction: Sonar already checks the patterns, and every PR carried 10+ issues.
- Reversible: yes.

### D-0545 — `pnpm start` runs the app locally; the node entry stops cleanly on SIGINT/SIGTERM

- Date: 2026-10-15 · Spec/PR: owner request (#91) · Status: decided
- Decision: The root `start` script builds `apps/web`, then runs `tools/start/src/start.ts`, a separate workspace package with no dependencies. That script spawns the node entry and turns its `SENSTO_PORT` line into `SenstoSales is running at http://127.0.0.1:<port>  (Ctrl+C to stop)`. The entry takes its stdin-close shutdown on SIGINT and SIGTERM. It registers the handlers before writing the port line, and the close waits until the daily backup job has started. The stdout protocol and C10 are unchanged.
- Alternatives: a detached child plus signal forwarding in the script (only `pnpm start` would stop cleanly); putting the script in `tools/release` (that package is about releases).
- Why: Owner asked for one command to run the app. Handling the signals in the entry gives a clean stop however it is run.
- Reversible: yes.

### D-0646 — Built assets are cached for good; index.html is checked on each load

- Date: 2026-10-16 · Spec/PR: E2E round 3 (#99) · Status: decided
- Decision: The SPA server sends `Cache-Control: public, max-age=31536000, immutable` for `assets/*` (content-hashed names) and `no-cache` for `index.html` and other files.
- Alternatives: No cache headers (every load fetched every script and font again).
- Why: N-PERF-UI: the dashboard and SRV screens settled over 1 s, with fonts queued behind API work.
- Reversible: yes.

### D-0672 — An assistant in the app answers typed and spoken questions

- Date: 2026-12-25 · Spec/PR: A-30 · Status: decided (owner)
- Decision: Claude (`claude-opus-5-6`) answers through five read-only tools; Groq (`whisper-large-v3`) turns speech into text. Claude fills in a question as data (filters, groups, totals, sort) over ten datasets and our own code runs it over whole tables in memory. Results are shown, charted and exported by the app, so their figures are never retyped by the model. Both services are called with `fetch`, without an SDK. This part changes nothing; saving, editing and deleting, each after one confirmation, come in a later PR.
- Alternatives: Fixed voice commands (the owner wanted "a more smarter agent"); SQL written by the model (runs model output, forbidden by CLAUDE.md §2); speech recognition on the PC (a large download, turned down by the owner); a paid Indian speech service (turned down by the owner).
- Why: Owner: "i want to turn the whole app agentic voice led"; "access to all data"; "business data leak is not a concern and claude API cost is also not a concern".
- Reversible: yes.

### D-0673 — What the audit before v0.3.0 changed

- Date: 2026-12-25 · Spec/PR: release audit · Status: decided
- Decision:
  - The assistant may write its sentence and its table with the lookup (`say`, `show`). The app fills in the figures and ends the question there, unless the result is empty, zero, limited or an average, which the model must see first. A wrong document number gets the close ones. A new question ends the call of the one before.
  - A new job or a restore first ends the job rows a closed app left behind (EC-28), which had blocked every later job.
  - A backup is checked before it counts; a damaged data file makes none, so good backups are not rotated away.
  - A GEMC number a person typed stays when the page of the order, which never had one, is read again. One that came from the remarks follows the remarks (INV-19).
  - `INSPECTION AT BHEL` is a value of INSPECTION BY, not a label. Orders stored earlier show it once their page is read again.
  - The theme and the searches are kept in cookies, since the address of the app has a new port at each start.
- Alternatives: Stream the reply (the first word came 3 ms before the last); a smaller or faster model (wrong figures, or its own notes shown as the answer).
- Why: Measured: on everyday questions the median went from about 6.5 s to about 3.5 s with the same figures.
- Reversible: yes.

### D-0674 — GST already in the rate, orders closed early, and what is left to send

- Date: 2026-12-25 · Spec/PR: A-31 · Status: decided (owner)
- Decision:
  - An order whose remarks say that the rate, price or value includes GST is treated as a GEMC order for its rates, with or without a GEMC number. Only a clear sentence counts, so `NOT INCLUSIVE OF GST` and a column's name (`PO RATE INCLUDING GST COLUMN`) do not.
  - An order with PO STATUS 2, whose lots BHEL marks `PO Short Closed`, has nothing left to send and is Closed.
  - Home's quantity left to send is the balance (INV-114 revised), and its late line says on how many orders the late deliveries are.
  - `synchronous=FULL`: about 1.7 ms more for each save.
  - The printed invoice rate stays at two decimals.
- Alternatives: Take any order that names GEM as GST-inclusive (some such orders do not say it); correct stored orders in a migration (data changes are not allowed there): an order is corrected when its page is read again.
- Why: Owner, 2026-12-25: "yes to all", to these questions from the audit.
- Reversible: yes.

### D-0675 — No pager under a table of ten rows or fewer

- Date: 2026-12-25 · Spec/PR: §12.3 · Status: decided (owner)
- Decision: The pager shows only when a table has more than ten rows, the smallest page, or is on a later page. A list keeps the empty place, since a filter can bring the pager back (C8); the table of a document's own lines ends without it.
- Alternatives: Remove the place in lists too (the table would change height as a filter is typed).
- Why: Owner: "we dont need to show this unless there is enough data".
- Reversible: yes.
