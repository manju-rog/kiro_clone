# ADR 0001: Model Routing Strategy

## Context
Forge must route tasks to heterogeneous LLM providers with fallbacks, retries, and budgets.

## Decision
Use a `ModelRouter` with pluggable providers, circuit breakers, retries, and cost tracking.

## Consequences
- Easy to add providers; policies declarative per task type.
- Requires cost repo and policy validation.

