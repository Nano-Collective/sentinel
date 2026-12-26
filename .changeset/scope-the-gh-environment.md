---
"@nanocollective/sentinel": patch
---

- **`gh` no longer inherits the whole environment.** Every `gh` spawn (listing
  repositories, cloning them, filing and updating issues) was handed a copy of
  the parent environment, so a process that needs only the GitHub token also
  received the model API key, the Actions OIDC token and any registry or cloud
  credential the runner held. It now gets an allowlist, as the model subprocess
  already did: process essentials, the variables `gh` reads for authentication
  and its settings, CA bundles, and git's SSH settings. Closes #83.
