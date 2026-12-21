# Release Review Rules - learn-mcp-step-21

Every release must be reviewed against these rules before production approval:
- [Blocking] Matches approved plan.md with no unapproved scope changes.
- [Blocking] Tenant isolation, auth scopes, and secrets verified (no secrets committed).
- [Blocking] Architecture boundaries in ARCHITECTURE.md pass (bash scripts/check-architecture.sh).
- [Blocking] Tool schemas, descriptions, and annotations are accurate.
- [Important] VERIFICATION.md matches the commit being released.
- [Minor] Docs and NOTES.md are up to date.
