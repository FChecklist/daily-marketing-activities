# Testing history: daily-marketing-activities

Last updated 17 Dec 2026

Product code: P01 (Daily marketing). Repo: FChecklist/daily-marketing-activities, default branch `main`. The sender code is in this repo; the registry rows below cite a local notes folder in the marketing-ledger repo as their source.

## 1. Scope and sources

- **Window:** 18 Oct 2026 to 17 Dec 2026. GitHub run times are UTC dates.
- **Master note (all products, same window):** https://github.com/FChecklist/ops-register/blob/docs/testing-60-days-2026-12-17/portfolio/TESTING-COMMON-2026-12-17.md (this repo is covered in its section 3).
- **Sources used:**
  - Registry rows 4, 5 and 6 in `tests.csv` (ops-register). Each row names a commit SHA that exists in this repo.
  - GitHub Actions run list for this repo: 0 runs in window (read 17 Dec 2026).
  - The repo itself: default branch `main`, latest commit `c8db87b` (merge of PR #4, 28 Nov 2026).
- **Repo's own test commands:** section 6. No test was run to write this page.

## 2. Dated test and check runs

| Date | Layer | What | Count or result | Commit | Source |
|---|---|---|---|---|---|
| 27 Nov 2026 | unit, plus mutation check (auditor run) | Sender tests, with 2 mutations (10 and 2 tests went red, then were reverted) | PASS, 69 pass and 0 fail. The auditor's verdict was FAIL for other Medium findings, not for the tests. | b4196c995 | `tests.csv` row 6; auditor file `AUDIT-dma-1-2026-11-27.md` (cited in registry under the marketing-ledger notes folder, not opened here) |
| 28 Nov 2026 | unit | Sender tests | PASS, 86 pass and 0 fail | 19e612a77 | `tests.csv` row 5; `BUILD-dma-sender-2026-11-28.md` (cited, not opened here) |
| 28 Nov 2026 | unit | Sender tests, version 0.4.0, on `main` after PR #4 | PASS, 99 pass and 0 fail | c8db87bab | `tests.csv` row 4; `BUILD-dma-sender-0.4.0-2026-11-28.md` (cited, not opened here) |

Counts are as written in the registry. They were not re-checked against the test output.

## 3. CI run counts in window

No GitHub Actions runs in window (run list read 17 Dec 2026). The repo has no `.github/` folder.

## 4. Latest run per workflow

No workflow runs in window, so none to report.

## 5. Known failures and flaky results

- **27 Nov 2026, auditor verdict FAIL** (registry row 6 and master note section 3): the FAIL was for other Medium findings. The tests themselves passed (69 of 69). The findings are not listed here.
- **Flaky results:** none recorded in the registry for this repo.
- **Owner-named failures (master note section 15):** none for this repo.

## 6. How to run each suite

These commands are copied from `package.json`. They were not run for this page.

| Suite | Command | Notes |
|---|---|---|
| Unit tests | `bun test` | Runs the files in `test/`: `api.test.js`, `classify.test.js`, `registry.test.js`, `rules.test.js`, `sender.test.js`, `static.test.js`, plus the `test/helpers/` folder. |
| Sync public copy | `node scripts/sync-public.mjs` | Copies files for the public site; not a test. Not run here. |
| Import dry run | `node scripts/import.mjs scripts/fixtures/fake-contacts.csv --dry-run` | Uses a fake fixture file and does not write. Not run here. |

## 7. Gaps and open owner steps

- **CI:** no workflow file in the repo; no runs in window.
- **Live:** no live check of the sender or its pages is recorded in window (master note section 3).
- **Not recorded in window:** security, performance and browser/UI tests.
- **Owner test steps (master note section 19):** none names this repo.

## 8. Master note

https://github.com/FChecklist/ops-register/blob/docs/testing-60-days-2026-12-17/portfolio/TESTING-COMMON-2026-12-17.md
