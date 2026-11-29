# Agent rules for RWA Lens

## Boundaries

- This project is ours. You may change anything under `src/`, `tests/`, `fixtures/` and `docs/`.
- Never read, print or commit `.env`. Read the key from the environment at call time.
- Never commit a key, even in a fixture. Fixtures must stay synthetic.
- Do not add a runtime dependency without a reason the README can state in one sentence. The
  current runtime dependency set is intentionally empty.

## Conventions

- TypeScript strict mode with `noUncheckedIndexedAccess` and `exactOptionalPropertyTypes`.
  `npm run build` and `npm run typecheck` must pass.
- ESLint with type-aware rules. `npm run lint` must pass.
- No inline comments in source files. Names, types and small functions carry the meaning.
- Every metric must stay explainable: a formula string in the receipt, the same formula in
  `src/service.ts`, and a test that pins the behaviour.
- Tests must not touch the network. If a test needs API behaviour, inject a fake fetch.

## Validation

```bash
npm run build && npm test && npm run lint && npm run typecheck
```

New metrics need: a computation, a receipt entry, an explanation entry and a test.
