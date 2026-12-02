---
"@nanocollective/sentinel": patch
---

- **The run record and dashboard now say why a pack audited nothing.** A pack
  whose model call failed, timed out or never produced valid output was kept
  in the committed record only as `ok: false` on the pack, with no reason, and
  the dashboard's problems column ignored it. A run that audited nothing
  therefore read as a clean estate once the step summary expired. The record
  now carries `packRunErrors` (`repo: pack — reason`), and the dashboard
  counts and shows them alongside load and target errors. Found by Sentinel
  auditing itself (#62, #63).
- **A target pattern that matches no repositories is reported.** A typo'd or
  stale `pattern:` used to audit nothing and leave no trace, so the run
  succeeded over fewer repositories than were configured. It is now a run
  problem naming the pattern (#64).
- **An unreadable workspace directory is reported as unreadable.** A failed
  directory listing was read as an empty directory, which is treated as
  absent and cloned into. It is now an unusable checkout with a reason (#65).
- **Incremental scanning takes a full pass when it can't list untracked
  files.** A failed `git ls-files` was read as "no untracked files", so a new,
  uncommitted file could be left out of the changed set. It now reads as
  "cannot tell", like a failed `git diff` (#66).
