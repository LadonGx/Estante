# Feature specs

One file per feature: `NN-<feature-name>.md` (e.g. `01-monorepo-scaffold.md`). Written during planning, **before** any code. Agents implement exactly what the spec says.

## Template

```md
# NN — <Feature name>

**Phase:** N · **Status:** planned | in progress | done
**Depends on:** NN-..., NN-...

## Goal
One paragraph: what the user can do when this is done.

## Scope
- ...

## Out of scope
- ...

## Contract
Data shapes (Zod schemas in `packages/shared`), interfaces, routes or events that other parts rely on.

## Files / ownership
Which folders this feature touches. One owner agent per file.

## Acceptance criteria
- [ ] Verifiable item (behavior, not "make it nice")
- [ ] ...

## Tests
What must be covered and with which fixtures (public-domain or self-made files only).

## Design
Mockup(s) in `docs/design/phase-N/feat-NN-*` this feature follows, if any. `DESIGN.md` wins over any image.
```
