# Pub quiz app
Nuxt/Vue app for hosting pub quizzes, importing YAML quizzes, and printing answer cards.

# Project map
- The app uses view modes in `app/app.vue` for the grid, presentation, print, and review experiences; it does not use route pages for these screens.
- Quiz categories are `QuizRound`s. YAML definitions are parsed and validated in `app/utils/quiz-validation.ts`; `getIndexedQuestions` provides the paper-sheet index format `round.question`.
- Quiz question and answer fields may contain limited HTML. Pass them through `renderQuizHtml` before using `v-html`; notes and sources are plain text.
- Presentation navigation and saved session state live in `app/utils/session-navigation.ts` and `app/utils/quiz-storage.ts`. A view-only screen should not update the saved presentation session.
- `RoundAnswerReview.vue` intentionally displays each item as index, answer, optional notes/source, then question. Keep its UI test aligned with that order.
- Core tests are in `tests/core.test.ts`; browser flows are in `tests/e2e/quiz.spec.ts`.

# Verification
Use `npm run typecheck`, `npm run lint-fix` and `npm run test` to validate after changes, if they are not trivial.

- In the managed sandbox, `tsx` checks (`npm run test` and `npm run build`) may fail to create an IPC pipe with `EPERM`; `TMPDIR=/private/tmp` alone did not fix it. Retry with sandbox escalation.
- Playwright tests need to run out of sandbox; `NUXT_IGNORE_LOCK=1` allows the test server to start if another Nuxt dev server is running.

# Tests
Be smart about adding tests - don't add tests which just check that a constant from code is still the same, that is useless.
Don't add test for something that is guaranteed by a library or 3rd-party code that you're using (like, JSON serialiazion).
Focus on important behavior or code structure that must keep working even with changes.