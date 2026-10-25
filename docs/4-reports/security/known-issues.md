# my-shell — known security issues

Internal ledger for security reviewers: every issue already found, so a review does not flag it
again, and every issue tracked until it is fixed or the owner decides to keep it. Updated by every
security review. Not for outside readers.

**Status** — being on this list does not mean an issue is accepted:

- **open** — a defect we intend to fix; not fixed yet. Add `→ Txxx` once a task exists.
- **fixed, not live** — fixed in code; reaches production with the next release.
- **accepted** — the owner decided to keep it. Only valid with the date of that decision in
  the *Owner decision* column.

*Owner decision* reads "none" until the owner rules on the item. An agent never fills it on
its own judgement — propose the decision and ask.

## Low

| ID | Issue | Status | Owner decision |
|---|---|---|---|
| KI-01 | `AUTH_LOG_LEVEL=DEBUG` makes the sign-in library log typed e-mail addresses, and nothing in the scaffold's env documentation warns against setting it (or `AUTH_LOG_SECRETS`) on a production deployment; fix: one line in the env docs saying both are dev-only and must be unset after debugging. See [the review](../security/2026-09-15-T036-scaffold-ships-the-sign-in-gate-security-design-review.md). | open | none |
