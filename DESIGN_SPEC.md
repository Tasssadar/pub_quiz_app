# Pub quiz application: implementation specification

## Purpose and scope

Build a browser-based quiz presentation for an operator projecting questions and answers to teams. Application code, identifiers, and documentation are in English; all participant-facing and operator-facing application text is in Czech. The interface runs in current desktop and mobile browsers. There is no backend, authentication, team entry, answer collection, or scorekeeping: the host manages scores outside the application.

The first release includes the quiz in `odpovedi_predloha.md`. Further quizzes can be bundled from YAML at build time or imported as YAML in the browser. The application also generates printable blank answer cards for the selected quiz.

Use `nahled-art-deco.html` as the visual reference, not as a functional implementation. Its demo interactions do not define the required state transitions below.

## Technology and deployment

- Use Nuxt 4 with Nuxt UI, TypeScript, and the current Nuxt UI setup compatible with Nuxt 4. Disable SSR (`ssr: false`) and statically generate the application. All quiz interaction, validation, persistence, and printing run in the browser.
- Use Node.js 24 and npm with a committed lockfile. Use the `yaml` package to parse YAML 1.2 and Zod for the single canonical quiz validator shared by build-time and browser code. Keep quiz content as local bundled assets; the running application must not require a network connection beyond loading its own static files.
- Use a multi-stage Docker build: validate and generate the static site in the Node build stage, then serve `.output/public` with `nginxinc/nginx-unprivileged` on port 8080. Configure static SPA fallback to `index.html`. No runtime Node server or mounted quiz file is required.
- The finished project must support `docker build -t pub-quiz .` and `docker run --rm -p 8080:8080 pub-quiz`, after which the app is available at `http://localhost:8080`.
- Keep presentation, quiz validation/loading, session navigation, countdown timing, storage, and answer-card pagination in separate, testable modules. Use Nuxt UI controls where appropriate and ordinary semantic HTML/CSS for the projected slide and print layout.

## Quiz YAML contract

A file contains exactly one quiz. Use these English field names and the following strict schema. Every mapping rejects unknown keys. A required string must contain at least one non-whitespace character. Trim leading and trailing whitespace from strings on ingestion; preserve internal text and line breaks.

| Location | Field | Requirement |
| --- | --- | --- |
| Quiz | `schema_version` | Required integer, exactly `1`. |
| Quiz | `id` | Required stable lowercase ASCII slug matching `^[a-z0-9]+(?:-[a-z0-9]+)*$`. It identifies the quiz across imports and versions. |
| Quiz | `title` | Required non-empty string. |
| Quiz | `rules` | Optional non-empty string, displayed on the category grid. |
| Quiz | `default_duration_seconds` | Required integer from 1 through 86400, inclusive. |
| Quiz | `rounds` | Required non-empty ordered list of round objects. |
| Round | `title` | Required non-empty string. |
| Round | `questions` | Required non-empty ordered list of question objects. |
| Question | `type` | Required string: `regular` or `guess`. |
| Question | `question` | Required non-empty string. |
| Question | `answer` | Required non-empty string. |
| Question | `answer_notes` | Optional non-empty string for acceptable alternatives or judging guidance. |
| Question | `source` | Optional non-empty string naming the answer's source. |
| Question | `duration_seconds` | Optional integer from 1 through 86400; overrides the quiz default. |

Indexes are derived, not stored: the one-based round position followed by the one-based question position, separated by a dot. `2.3` is the third question of the second round. Guessing questions participate in the same ordering and numbering and have the Czech label `Tipovačka`; the 11th question in the first round is `1.11`. There is no fixed number of rounds, questions, or guessing questions.

Treat content fields as text values. Render allowlisted formatting elements in `question` and `answer`, stripping attributes and active elements; other fields are plain text. Parse using the YAML 1.2 core schema. YAML quoted strings and block scalars are allowed. Authors must quote values that would otherwise parse as numbers, booleans, or null when a string is required; date-like values are strings under the core schema. Reject multiple YAML documents, duplicate mapping keys, custom tags, YAML aliases/merge keys, wrong types, null values, missing required fields, unsupported versions, and unknown fields. Treat parser warnings about unresolved or custom tags as errors. Do not silently coerce types or discard unknown fields. YAML comments are allowed.

Example of a valid *short illustrative quiz*, not a replacement for the complete initial quiz:

```yaml
schema_version: 1
id: ukazkovy-kviz
title: Ukázkový kvíz
rules: Každá správná odpověď je za jeden bod.
default_duration_seconds: 60
rounds:
  - title: Česká pohádková klasika
    questions:
      - type: regular
        question: Jak se jmenuje Popelčin kůň ve filmu Tři oříšky pro Popelku?
        answer: Jurášek
      - type: guess
        question: Kterého dne, měsíce a roku měly Tři oříšky pro Popelku oficiální distribuční premiéru?
        answer: 16. listopadu 1973.
        answer_notes: Rozhoduje nejmenší rozdíl ve dnech.
        source: Národní filmový archiv
        duration_seconds: 90
```

The example guessing question is indexed `1.2` because the example contains only two questions. In the complete initial quiz it is `1.11`.

### Initial bundled quiz

Create `quizzes/czech-fairytales.yaml` with ID `czech-fairytales`, the title and rules from `odpovedi_predloha.md`, and the following six rounds in their source order:

1. Česká pohádková klasika
2. Vánoční televizní pohádky
3. České komedie a vánoční stálice
4. Kdo koho hrál
5. Poznej film podle hlášky nebo písničky
6. Večerníčky

Each round has ten regular questions followed by its one guessing question: 66 questions total. Use the source's Czech question wording and match each question to its corresponding entry under `Klíč pro moderátora`. Preserve accepted alternatives, nearest-date instructions, and named sources in `answer_notes` and `source` where present. Keep the rules stating that each regular answer is worth one point and the closest guess earns one point, including ties.

Do not treat page headers such as `Pub kvíz | 1` as content. Source formatting puts round 1's question 10 and its guessing question on the same line, as well as the answer pairs 4.1/4.2 and 6.1/6.2; these are separate entries. The supplied source remains authoritative rather than the HTML preview. In particular, 2.3 is the question about the star in `O vánoční hvězdě`, with answer `Denička`. Use `default_duration_seconds: 60` and no question overrides in this initial quiz.

### Bundled and uploaded quizzes

- Discover `.yaml` and `.yml` files in `quizzes/` at build time; include at least the initial quiz. Validate every file with the same parser and schema used for uploads. Fail the build with the filename and actionable field paths if a file is invalid or two bundled quizzes use the same ID. Sort bundled files by filename for a deterministic default.
- On the category grid, offer a quiz selector and a file picker for YAML uploads. Parse and validate the complete file before changing the current selection or saved data. Show a Czech error with useful field paths for invalid files and leave the previous quizzes and session intact.
- Persist the original validated YAML for multiple uploads in browser `localStorage`, keyed by quiz ID. Uploading an existing uploaded ID replaces that upload. If an upload shares a bundled ID, show one selector entry using the uploaded version; deleting the upload exposes the bundled version again.
- A successful upload selects that quiz and opens its category grid. Provide an individual delete action for uploaded quizzes. Deleting the selected upload returns to its bundled version if one exists, otherwise selects the first bundled quiz; show the selected quiz's grid. Deleting any other upload leaves the selection alone.
- Treat persistence as local to the browser and device. If an upload cannot be saved, report a Czech error and do not claim it was imported or replace the prior version. If deletion cannot be saved, retain the upload and selection and show a Czech error. Catch storage access and read exceptions at startup; keep bundled quizzes usable in memory and warn that saved data is unavailable. If session persistence fails, keep the current in-memory session usable and warn that it may not be restored.
- Revalidate stored YAML at startup. Skip corrupt or invalid uploads, retain other valid uploads, and show an actionable Czech warning. If a previously selected quiz or slide no longer exists, fall back to a valid selected quiz's grid; if that quiz no longer exists, select the first bundled quiz. Never render unvalidated uploaded content as HTML.

## Operator interface

### Visual and accessibility requirements

Use the Art Deco preview's warm cream background, dark brown/charcoal text, restrained gold lines, geometric details, serif display typography, and understated controls. Approximate reference colors: background `#f8f3e8`, text `#28231e`, accent `#8a5a23`, and dark controls `#342c25`. Use system/locally available fonts; do not depend on externally hosted fonts or decorative images. Keep decoration subordinate to the content.

On a projected screen, the question and answer are the most prominent elements, with large type and generous spacing. Show a readable numeric countdown and progress bar for active questions. On phones, reflow the grid and controls, maintain usable touch targets, and permit vertical scrolling for long content rather than clipping it. Category and question identifiers must remain readable at all sizes. Maintain strong text/background contrast, visible keyboard focus, semantic headings and buttons, accessible names for icon controls, and reduced-motion support. Do not announce each timer tick to screen readers; announce expiration once.

### Category grid

Show the selected quiz's title, optional rules, quiz selector, YAML upload/delete controls, and the print-answer-cards action. Display categories in source order. Each card shows its one-based category number and title, with separate `Otázky` and `Odpovědi` actions. Starting questions immediately shows the first question and starts its timer. Starting answers immediately shows the first question and answer with no timer. The grid is also the destination after the final answer.

### Slide content

Every question, hidden-question, and answer screen displays the category number and title plus the question index. For `guess`, also display `Tipovačka`. A question screen displays its text, countdown, progress bar, and a pause/resume control. A hidden-question screen removes the question text and displays `Čas vypršel` after an automatic expiry or `Otázka skryta` after an operator action. Both retain the identifiers and show that the operator can continue. An answer screen displays the original question, the correct answer, and any answer notes and source, without a timer. Notes and sources must not appear during question presentation.

Provide visible previous, next, and return-to-grid controls. Pause/resume is available only while a question is visible. The question-to-answer transition shows the category and a clear `Zobrazit odpovědi` action; it does not reveal an answer until the operator advances.

### Navigation state machine

`Next` means the visible next control, Right Arrow, Space, or a click/tap on the main slide surface. `Previous` means the visible previous control or Left Arrow. The slide surface excludes buttons and other interactive elements; operating those elements must not accidentally advance the quiz.

| Current state | Next | Previous |
| --- | --- | --- |
| Visible question, running or paused | Stop the timer and hide this question. | Show the previous question with a fresh running timer; on the first question, do nothing. |
| Hidden question | Show the next question with a fresh running timer; after the last question, show the transition screen. | Replay this same question with a fresh running timer. |
| Transition after the final question | Show the first answer. | Replay the final question with a fresh running timer. |
| Answer | Show the next answer; after the last answer, return to the category grid. | Show the previous answer; on the first answer, do nothing. |

While a question is visible, countdown expiration automatically moves to its hidden state and waits for operator input. Nothing advances automatically to another question or answer. Returning to the grid stops any active countdown. A new question, replay, or backward navigation starts its full configured duration; an individual question override takes precedence over the quiz default.

Handle keyboard shortcuts when the presentation is active. Do not intercept shortcuts while the operator is typing, using a selector, or interacting with a dialog. Space on a focused button must activate that button normally. Prevent slide taps from firing when the operator uses pause, navigation, or other controls.

### Timer and restoration

Calculate the remaining time against a deadline rather than counting interval callbacks, so throttled or background tabs do not extend an active countdown. When paused, preserve the remaining duration; resuming creates a new deadline for that remainder. Expiry, hiding, navigation, and returning home must cancel or invalidate old timers so an earlier callback cannot change the current screen.

Persist the selected quiz and current screen, round, and question whenever navigation changes; for a hidden question, also persist whether it expired or was hidden by the operator. On reload or browser restart:

- Restore a visible question with its full configured duration, running, even if it was paused before reload.
- Restore a hidden question as hidden; restore the transition or answer screen without a timer.
- Restore the category grid if that was the current screen. If the stored session is malformed or points outside the selected quiz, use the recovery behavior described above.

Do not persist countdown ticks. Switching quizzes or replacing the selected quiz starts on the selected quiz's grid.

## Printable team answer cards

### Operator workflow

The category grid has a Czech action such as `Tisk odpovědních archů`. It opens a print-preview view generated from the currently selected, validated quiz, including uploaded quizzes. Provide `Tisknout` and `Zpět` controls; `Tisknout` opens the browser's print dialog, allowing the operator to print or save as PDF. The print view does not change the quiz session.

Include concise Czech print instructions: A4 portrait, 100%/actual size, two-sided printing with flip on the long edge, and browser headers/footers disabled. Printer duplex availability is controlled by the browser and printer; the application must not claim it can enable duplex automatically.

### Physical layout

- Each printed A4 page is portrait, 210 × 297 mm, with two identical landscape A5 card panels arranged one above the other. Mark the horizontal cut at 148.5 mm unobtrusively. Keep content at least 8 mm from the outside paper edges and cut line.
- On each populated card side show the quiz title, a blank `Název týmu` field, and the relevant category headings and answer rows. Each question has exactly one blank writing row labeled with its derived index; mark guessing rows `Tipovačka`. Do not print question wording, answers, answer notes, or sources.
- Use a clean, high-contrast black-on-white layout suitable for an ordinary monochrome printer. On each card side, use up to three columns in reading order, with at least 7 mm row height and at least 40 mm of usable answer-line width. Keep headers and labels legible; never clip or overlap them. Wrap long titles and headings.
- For the initial quiz, arrange rounds 1–3 on the front and rounds 4–6 on the back. Each card therefore has all 66 indexed rows. Both top and bottom panels on a given sheet side have identical content.
- Lay out arbitrary quizzes in category and question order. Keep a category together when it fits in a fresh column; otherwise continue it in the next column or card side with its heading repeated and marked `pokračování`. Add further sheets rather than reducing the minimum writing space. A fresh column must fit its category heading and at least one answer row after the card header. When the current column cannot fit the next category or row, advance to a fresh column; if that column cannot fit the heading and a row, terminate with a Czech print-layout error instead of advancing indefinitely. Also report an error if a title cannot fit in a fresh panel or a row label cannot fit alongside the minimum answer-line width, rather than clipping content.
- Pair successive card sides as front and back of each A4 sheet. Emit print pages in sheet order: sheet 1 front, sheet 1 back, sheet 2 front, sheet 2 back, and so on. Duplicate each side into both panels. If the number of card sides is odd, emit a blank final reverse page so subsequent sheets remain correctly paired. Mark multi-sheet card sides with their sheet number so the two sets can be collated after cutting.
- Generate the same fixed-mm layout for on-screen preview and print. Wait for fonts/layout before measuring category headings and paginating; use `@page { size: A4 portrait; margin: 0; }`, force A4 page breaks, and hide application controls when printing. The 8 mm safe area accommodates printer non-printable margins up to 8 mm. Printers requiring larger margins can clip the output at actual size; the instructions should tell the operator to use a suitable printer or save to PDF and fit to the printable area, noting that scaling reduces card and writing-space dimensions.

## Verification and acceptance

Use automated unit tests for the shared YAML validator, upload/storage resolution, navigation state machine, timer behavior with a controllable clock, and print pagination/imposition. Use browser tests for the primary operator flow and responsive rendering; manually inspect print preview/PDF at actual size because printer and browser settings vary.

At minimum verify:

1. The initial quiz builds and validates with six ordered rounds and 66 correctly paired questions/answers. Check the source's same-line entries, 2.3/`Denička`, and all six `*.11` guessing questions. Rules, answer alternatives, and source names survive transcription.
2. Valid minimal and multi-round quizzes load, including an unquoted date-like string under the YAML 1.2 core schema. Missing fields, unknown fields, duplicate YAML keys, custom or unresolved tags, bad types, multiple documents, invalid durations, unsupported versions, and duplicate bundled IDs fail with useful errors. Invalid replacement uploads do not destroy prior data.
3. Multiple uploads persist across browser restarts; same-ID replacement and bundled override work; deleting an override restores the bundled quiz. Failed deletion preserves the upload and selection; storage access failures leave bundled quizzes usable. Corrupt entries produce usable recovery behavior.
4. Starting questions immediately starts the correct timer. Expiry hides the question; early Next hides it; the following Next advances. Previous from hidden replays the same question, pause/resume preserves remaining time, and old timer callbacks cannot affect another slide. Test the final transition, direct answers from home, and final answer returning home.
5. Reload restores each state as specified, including a full running countdown for a previously paused question. Keyboard, touch, and button controls work without double navigation; long Czech text remains readable on desktop projection and narrow phones.
6. For the initial quiz, print preview and PDF contain two matching sets, each with all 66 indexes exactly once, rounds 1–3 on the front and 4–6 on the back, no answer key, correct card placement, and the cut line. Test a long quiz that spans multiple sheets, a category split, an odd number of card sides, and long headings without clipped rows. A fresh column unable to fit a heading plus one row must terminate with an error, never loop.
7. Build and run the Docker image using the documented commands; load the site and its bundled quiz from port 8080 without a backend or external assets.
