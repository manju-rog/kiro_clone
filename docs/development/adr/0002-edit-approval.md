# ADR 0002: Safe Code Editing with Approval

## Context
Code changes must be reviewable, testable, and revertible.

## Decision
Generate minimal diffs with an Edit Engine, validate in sandbox, create branches, and surface PRs for approval.

## Consequences
- Safer changes with clear risk/test plans.
- Requires git integration and sandbox execution.

