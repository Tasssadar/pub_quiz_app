

# Verification
Use `npm run typecheck`, `npm run lint-fix` and `npm run test` to validate after changes, if they are not trivial.

- In the managed sandbox, `tsx` checks (`npm run test` and `npm run build`) may fail to create an IPC pipe with `EPERM`; `TMPDIR=/private/tmp` alone did not fix it. Retry with sandbox escalation.
- Playwright tests need to run out of sandbox; `NUXT_IGNORE_LOCK=1` allows the test server to start if another Nuxt dev server is running.
