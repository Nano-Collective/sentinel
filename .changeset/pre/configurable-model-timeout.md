---
"@nanocollective/sentinel": patch
---

- **The per-pack model timeout is configurable.** Each pack's model run was
  capped at a fixed 10 minutes, which a large pack on a slow or rate-limited
  model can exceed, and the run then audits nothing. Set
  `model.timeout_minutes` in `sentinel.yaml` (default 10, maximum 120). The
  timeout error now names the limit that was hit and the setting to raise.
