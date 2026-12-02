---
"@nanocollective/sentinel": patch
---

- **Packs stop timing out by exploring the repository.** The prompt never
  said whether the files under audit were the whole scope, and a model with
  read tools took them as a sample. It re-read files already in the prompt,
  surveyed the rest of the repository, and kept reconsidering the same
  candidates until the per-pack timeout cut it off with nothing reported.
  Each tool round also re-sends the whole prompt, so the exploration cost
  far more than the audit. The prompt now says, before the files, that they
  are the complete scope, shown in full, and that another file is worth
  reading only to settle one specific finding.
- **The generated `agents.config.json` disables four more Nanocoder tools:**
  `browser` (network access), and `write_tasks`, `write_walkthrough` and
  `lsp_format_document` (they write files). These tools ship in Nanocoder
  1.32, and an audit over untrusted code has no use for any of them.

  **If you upgrade:** existing installs keep their `agents.config.json`. Add
  those four names to `disabledTools` yourself.
