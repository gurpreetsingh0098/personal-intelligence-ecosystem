# ADR 0001: Start with a modular monolith

- Status: Accepted
- Date: 2026-11-29

## Context

The product spans capture, media processing, AI analysis, retrieval and several specialized workspaces. Starting with many microservices would increase operational and debugging cost before scale or team boundaries are known.

## Decision

Build the application as a TypeScript modular monolith with explicit module boundaries. Keep computationally intensive Python media/AI processing in a separately deployable service because it has a different runtime and resource profile.

## Consequences

- Shared transactions and domain boundaries are simpler initially.
- Module contracts must be enforced to prevent a monolith from becoming tightly coupled.
- Processing workers can scale independently when justified.
- Further service extraction requires evidence and a documented decision.
