import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { paginateAnswerCards, AnswerCardLayoutError } from '../app/utils/answer-card-layout'
import { DeadlineTimer, type TimerScheduler } from '../app/utils/deadline-timer'
import { filterKnownQuizCatalog, resolveQuizCatalog } from '../app/utils/quiz-catalog'
import { navigate, type PresentationState } from '../app/utils/session-navigation'
import { presentationFromRoute, presentationPath, roundIndexFromRoute } from '../app/utils/quiz-routes'
import {
  readUploadedQuizzes,
  readKnownQuizzes,
  KNOWN_QUIZZES_KEY,
  UPLOADS_KEY,
  writeKnownQuizzes,
  writeUploadedQuizzes,
  type StorageLike,
  type StoredQuiz,
} from '../app/utils/quiz-storage'
import { getIndexedQuestions, parseQuizYaml, QuizValidationError } from '../app/utils/quiz-validation'
import type { Quiz } from '../app/types/quiz'

const bundledSource = readFileSync(new URL('../quizzes/czech-fairytales.yaml', import.meta.url), 'utf8')
const bundledQuiz = parseQuizYaml(bundledSource)

function makeQuiz(questionCounts: number[], id = 'test-quiz'): Quiz {
  return {
    schema_version: 1,
    id,
    title: 'Testovací kvíz',
    default_duration_seconds: 60,
    rounds: questionCounts.map((count, roundIndex) => ({
      title: `Kolo ${roundIndex + 1}`,
      questions: Array.from({ length: count }, (_, questionIndex) => ({
        type: questionIndex === count - 1 ? ('guess' as const) : ('regular' as const),
        question: `Otázka ${roundIndex + 1}.${questionIndex + 1}`,
        answer: `Odpověď ${roundIndex + 1}.${questionIndex + 1}`,
      })),
    })),
  }
}

function yamlFor(id: string, title = 'Test') {
  return `schema_version: 1\nid: ${id}\ntitle: ${title}\ndefault_duration_seconds: 60\nrounds:\n  - title: Kolo\n    questions:\n      - type: regular\n        question: Testovací otázka\n        answer: Testovací odpověď\n`
}

class MemoryStorage implements StorageLike {
  values = new Map<string, string>()
  failRead = false
  failWrite = false

  getItem(key: string): string | null {
    if (this.failRead) throw new Error('read failed')
    return this.values.get(key) ?? null
  }

  setItem(key: string, value: string): void {
    if (this.failWrite) throw new Error('write failed')
    this.values.set(key, value)
  }
}

class FakeScheduler implements TimerScheduler {
  callbacks = new Map<number, () => void>()
  private nextId = 0

  setInterval(callback: () => void): unknown {
    const id = ++this.nextId
    this.callbacks.set(id, callback)
    return id
  }

  clearInterval(handle: unknown): void {
    this.callbacks.delete(handle as number)
  }

  tick(): void {
    for (const callback of [...this.callbacks.values()]) callback()
  }
}

test('bundled quiz has six rounds, 66 ordered entries, and paired source answers', () => {
  const entries = getIndexedQuestions(bundledQuiz)
  assert.equal(bundledQuiz.rounds.length, 6)
  assert.equal(entries.length, 66)
  assert.equal(entries.find(item => item.index === '2.3')?.question.answer, 'Denička')
  assert.deepEqual(
    entries.filter(item => item.question.type === 'guess').map(item => item.index),
    ['1.11', '2.11', '3.11', '4.11', '5.11', '6.11']
  )
  assert.equal(entries.find(item => item.index === '1.11')?.question.source, 'Národní filmový archiv')
  assert.equal(entries.find(item => item.index === '6.8')?.question.answer_notes, 'Pořadí je libovolné.')
  assert.equal(entries.find(item => item.index === '1.8')?.question.answer_notes, 'Uzná se dřevorubec.')
})

test('YAML core strings are trimmed while internal text is retained', () => {
  const source = `schema_version: 1\nid: '  sample-quiz  '\ntitle: '  Ukázka  '\ndefault_duration_seconds: 60\nrounds:\n  - title: '  První kolo  '\n    questions:\n      - type: ' regular '\n        question: |\n          První řádek\n          Druhý řádek\n        answer: 2024-07-16\n`
  const quiz = parseQuizYaml(source)
  assert.equal(quiz.id, 'sample-quiz')
  assert.equal(quiz.title, 'Ukázka')
  assert.equal(quiz.rounds[0].questions[0].type, 'regular')
  assert.match(quiz.rounds[0].questions[0].question, /První řádek\nDruhý řádek/)
  assert.equal(quiz.rounds[0].questions[0].answer, '2024-07-16')
})

test('YAML validator rejects invalid documents with actionable errors', () => {
  const invalidSources = [
    yamlFor('test-quiz').replace('title: Test\n', ''),
    `${yamlFor('test-quiz')}extra: true\n`,
    yamlFor('test-quiz').replace('schema_version: 1', 'schema_version: 1\nschema_version: 1'),
    yamlFor('test-quiz').replace('title: Test', 'title: !custom Test'),
    yamlFor('test-quiz')
      .replace('title: Test', 'title: &title Test')
      .replace('answer: Testovací odpověď', 'answer: *title'),
    `${yamlFor('test-quiz')}---\nother: document\n`,
    yamlFor('test-quiz').replace('default_duration_seconds: 60', 'default_duration_seconds: 0'),
    yamlFor('test-quiz').replace('schema_version: 1', 'schema_version: 2'),
    yamlFor('test-quiz').replace('type: regular', 'type: 42'),
  ]
  for (const source of invalidSources) assert.throws(() => parseQuizYaml(source), QuizValidationError)
  assert.throws(
    () => parseQuizYaml(yamlFor('test-quiz').replace('question: Testovací otázka', 'question:')),
    /rounds\.0\.questions\.0\.question/
  )
})

test('audio questions require fallback text and an MP3 filename', () => {
  const source = yamlFor('test-quiz').replace(
    'question: Testovací otázka',
    'question: Poslechněte si ukázku\n        audio: ukazka.mp3\n        question_fallback: Záložní otázka'
  )
  assert.equal(parseQuizYaml(source).rounds[0].questions[0].question_fallback, 'Záložní otázka')
  assert.throws(
    () => parseQuizYaml(source.replace('        question_fallback: Záložní otázka\n', '')),
    /question_fallback/
  )
  for (const filename of ['../ukazka.mp3', 'ukazka.wav', '']) {
    assert.throws(() => parseQuizYaml(source.replace('audio: ukazka.mp3', `audio: '${filename}'`)), QuizValidationError)
  }
})

test('uploaded quiz persistence tolerates corrupt entries and preserves previous values on write failure', () => {
  const storage = new MemoryStorage()
  storage.values.set(
    UPLOADS_KEY,
    JSON.stringify({
      saved: yamlFor('saved', 'Uložený'),
      corrupt: 'not: [valid',
    })
  )
  const loaded = readUploadedQuizzes(storage)
  assert.equal(loaded.uploads.size, 1)
  assert.equal(loaded.uploads.get('saved')?.quiz.title, 'Uložený')
  assert.match(loaded.warnings[0], /corrupt/)

  const next = new Map(loaded.uploads)
  next.set('other', { quiz: parseQuizYaml(yamlFor('other')), source: yamlFor('other') })
  assert.equal(writeUploadedQuizzes(storage, next), true)
  assert.equal(readUploadedQuizzes(storage).uploads.size, 2)
  storage.failWrite = true
  assert.equal(writeUploadedQuizzes(storage, loaded.uploads), false)
  assert.equal(readUploadedQuizzes(storage).uploads.size, 2)
})

test('known quiz persistence tolerates malformed entries and writes sorted IDs', () => {
  const storage = new MemoryStorage()
  storage.values.set(KNOWN_QUIZZES_KEY, JSON.stringify(['czech-fairytales', 42, '', 'missing-quiz']))
  const loaded = readKnownQuizzes(storage)
  assert.deepEqual([...loaded.quizIds], ['czech-fairytales', 'missing-quiz'])
  assert.equal(loaded.warnings.length, 2)

  assert.equal(writeKnownQuizzes(storage, new Set(['z-quiz', 'a-quiz'])), true)
  assert.deepEqual(JSON.parse(storage.values.get(KNOWN_QUIZZES_KEY) ?? 'null'), ['a-quiz', 'z-quiz'])
  assert.deepEqual([...readKnownQuizzes(storage).quizIds], ['a-quiz', 'z-quiz'])

  storage.values.set(KNOWN_QUIZZES_KEY, '{')
  assert.match(readKnownQuizzes(storage).warnings[0], /poškozený/)
  storage.failWrite = true
  assert.equal(writeKnownQuizzes(storage, new Set(['quiz'])), false)
})

test('catalog applies bundled overrides and keeps uploaded-only quizzes sorted', () => {
  const bundled: StoredQuiz[] = [
    { quiz: makeQuiz([1], 'one'), source: 'bundled one' },
    { quiz: makeQuiz([1], 'two'), source: 'bundled two' },
  ]
  const uploads = new Map<string, StoredQuiz>([
    ['one', { quiz: { ...makeQuiz([2], 'one'), title: 'Přepsaný' }, source: 'uploaded one' }],
    ['z-upload', { quiz: makeQuiz([1], 'z-upload'), source: 'z' }],
    ['a-upload', { quiz: makeQuiz([1], 'a-upload'), source: 'a' }],
  ])
  const catalog = resolveQuizCatalog(bundled, uploads)
  assert.deepEqual(
    catalog.map(entry => entry.quiz.id),
    ['one', 'two', 'a-upload', 'z-upload']
  )
  assert.equal(catalog[0].quiz.title, 'Přepsaný')
  assert.equal(catalog[0].uploaded, true)
  assert.equal(catalog[1].source, 'bundled two')
})

test('picker catalog hides bundled quizzes until known while keeping uploads visible', () => {
  const bundled: StoredQuiz[] = [
    { quiz: makeQuiz([1], 'one'), source: 'bundled one' },
    { quiz: makeQuiz([1], 'two'), source: 'bundled two' },
  ]
  const uploads = new Map<string, StoredQuiz>([['upload', { quiz: makeQuiz([1], 'upload'), source: 'uploaded' }]])
  const entries = resolveQuizCatalog(bundled, uploads)
  assert.deepEqual(
    filterKnownQuizCatalog(entries, new Set()).map(entry => entry.quiz.id),
    ['upload']
  )
  assert.deepEqual(
    filterKnownQuizCatalog(entries, new Set(['two'])).map(entry => entry.quiz.id),
    ['two', 'upload']
  )
})

test('navigation stops at the end of questions and answers while preserving previous navigation', () => {
  const quiz = makeQuiz([2, 2])
  let state: PresentationState = { screen: 'grid', quizId: quiz.id }
  state = navigate(state, 'questions', quiz)
  state = { ...state, roundIndex: 1 }
  assert.equal(state.screen, 'question')
  assert.equal(state.roundIndex, 1)

  state = navigate(state, 'next', quiz)
  assert.deepEqual(state, {
    screen: 'question',
    quizId: quiz.id,
    roundIndex: 1,
    questionIndex: 1,
  })
  state = navigate(state, 'previous', quiz)
  assert.deepEqual(state, { screen: 'question', quizId: quiz.id, roundIndex: 1, questionIndex: 0 })
  state = navigate(state, 'next', quiz)
  state = navigate(state, 'next', quiz)
  assert.equal(state.screen, 'transition')
  const questionsEnded = state
  state = navigate(state, 'next', quiz)
  assert.equal(state, questionsEnded)
  state = navigate(state, 'previous', quiz)
  assert.deepEqual(state, { screen: 'question', quizId: quiz.id, roundIndex: 1, questionIndex: 1 })
  state = navigate(state, 'next', quiz)
  assert.equal(state.screen, 'transition')
  state = navigate(state, 'grid', quiz)
  assert.deepEqual(state, { screen: 'grid', quizId: quiz.id })
  state = navigate(state, 'answers', quiz)
  assert.deepEqual(state, { screen: 'answer', quizId: quiz.id, roundIndex: 0, questionIndex: 0 })
  state = navigate(state, 'next', quiz)
  assert.deepEqual(state, { screen: 'answer', quizId: quiz.id, roundIndex: 0, questionIndex: 1 })
  const finalAnswer = state
  state = navigate(state, 'next', quiz)
  assert.equal(state, finalAnswer)
  state = navigate(state, 'previous', quiz)
  assert.deepEqual(state, { screen: 'answer', quizId: quiz.id, roundIndex: 0, questionIndex: 0 })
})

test('presentation URLs round-trip valid positions and reject invalid routes', () => {
  const quiz = makeQuiz([2, 1])
  const question = { screen: 'question', quizId: quiz.id, roundIndex: 0, questionIndex: 1 } as const
  const answer = { screen: 'answer', quizId: quiz.id, roundIndex: 1, questionIndex: 0 } as const
  const transition = { screen: 'transition', quizId: quiz.id, roundIndex: 0, questionIndex: 1 } as const
  assert.equal(presentationPath(question), '/q/test-quiz/r/1/q/2')
  assert.equal(presentationPath(answer), '/q/test-quiz/r/2/a/1')
  assert.equal(presentationPath(transition), '/q/test-quiz/r/1/q/end')
  assert.deepEqual(presentationFromRoute(quiz, '1', 'q', '2'), question)
  assert.deepEqual(presentationFromRoute(quiz, '2', 'a', '1'), answer)
  assert.deepEqual(presentationFromRoute(quiz, '1', 'q', 'end'), transition)
  for (const value of ['0', '-1', '01', '1.5', '3', '9007199254740992']) {
    assert.equal(roundIndexFromRoute(value, quiz), undefined)
  }
  for (const [round, mode, position] of [
    ['1', 'q', '0'],
    ['1', 'q', '3'],
    ['1', 'a', 'end'],
    ['1', 'invalid', '1'],
    ['2', 'a', '2'],
  ])
    assert.equal(presentationFromRoute(quiz, round, mode, position), undefined)
})

test('deadline timer pauses by remaining time, resumes against a new deadline, and expires once', () => {
  let now = 0
  let expired = 0
  const scheduler = new FakeScheduler()
  const timer = new DeadlineTimer(() => now, scheduler)
  const snapshots: number[] = []
  timer.start(
    1000,
    () => expired++,
    snapshot => snapshots.push(snapshot.remainingMs)
  )
  now = 400
  scheduler.tick()
  timer.pause()
  assert.equal(timer.snapshot().remainingMs, 600)
  assert.equal(timer.snapshot().paused, true)
  now = 10000
  scheduler.tick()
  assert.equal(expired, 0)
  timer.resume()
  now = 10599
  scheduler.tick()
  assert.equal(timer.snapshot().remainingMs, 1)
  now = 10600
  scheduler.tick()
  scheduler.tick()
  assert.equal(expired, 1)
  assert.ok(snapshots.length >= 4)
})

test('cancelled timer callbacks cannot expire a later question', () => {
  let now = 0
  let expired = 0
  const scheduler = new FakeScheduler()
  const timer = new DeadlineTimer(() => now, scheduler)
  timer.start(100, () => expired++)
  const oldCallback = [...scheduler.callbacks.values()][0]
  timer.start(1000, () => expired++)
  now = 200
  oldCallback()
  assert.equal(expired, 0)
  assert.equal(timer.snapshot().remainingMs, 800)
  timer.cancel()
})

test('print layout puts initial rounds 1–3 and 4–6 on paired card sides', () => {
  const layout = paginateAnswerCards(bundledQuiz, { headingHeightMm: () => 10 })
  assert.equal(layout.columnsPerSide, 3)
  assert.ok(Math.abs(layout.answerWidthMm - (202 / 3 - 8 - 0.6)) < 0.001)
  assert.equal(layout.pages.length, 2)
  assert.ok(Math.abs(layout.contentHeightMm - 124.2) < 0.001)
  const titles = layout.sides.map(side =>
    side.columns.flatMap(column => column.categories.map(category => category.title))
  )
  assert.deepEqual(
    titles[0],
    bundledQuiz.rounds.slice(0, 3).map(round => round.title)
  )
  assert.deepEqual(
    titles[1],
    bundledQuiz.rounds.slice(3).map(round => round.title)
  )
  for (const side of layout.sides) {
    assert.ok(side.rowHeightMm > 8.5)
    assert.ok(side.rowHeightMm * 11 + 10 <= layout.contentHeightMm)
    const rows = side.columns.flatMap(column =>
      column.categories.flatMap(category => category.rows.map(row => row.index))
    )
    assert.equal(rows.length, 33)
    assert.equal(new Set(rows).size, 33)
  }
})

test('print layout fills each side uniformly and uses all available columns', () => {
  const layout = paginateAnswerCards(makeQuiz([4, 4, 4, 4, 4, 4]), { headingHeightMm: () => 10 })
  const side = layout.sides[0]!
  assert.equal(layout.pages.length, 2)
  assert.deepEqual(
    side.columns.map(column => column.categories.length),
    [2, 2, 2]
  )
  assert.ok(side.rowHeightMm > 8.5)
  assert.ok(side.rowHeightMm * 8 + 20 + 2 <= layout.contentHeightMm)
  assert.ok(layout.contentHeightMm - (side.rowHeightMm * 8 + 20 + 2) < 0.1)

  const uneven = paginateAnswerCards(makeQuiz([11, 3, 11, 2]), { headingHeightMm: () => 10 })
  assert.equal(uneven.sides[0]?.columns.length, 3)
  assert.ok(uneven.sides[0]!.rowHeightMm * 11 + 10 <= uneven.contentHeightMm)
})

test('print layout preserves writing width for wider question numbers', () => {
  const quiz = makeQuiz([1])
  const three = paginateAnswerCards(quiz, { labelWidthMm: 8 })
  const two = paginateAnswerCards(quiz, { labelWidthMm: 30 })
  const one = paginateAnswerCards(quiz, { labelWidthMm: 80 })
  assert.deepEqual([three.columnsPerSide, two.columnsPerSide, one.columnsPerSide], [3, 2, 1])
  for (const layout of [three, two, one]) assert.ok(layout.answerWidthMm >= 40)
})

test('print pagination splits oversized categories, adds a blank reverse, and grows for long quizzes', () => {
  const splitQuiz = makeQuiz([20])
  const split = paginateAnswerCards(splitQuiz, { headingHeightMm: () => 10 })
  assert.equal(split.pages.length, 2)
  assert.equal(split.pages[1].cardSide?.columns.length, 0)
  const parts = split.pages[0].cardSide!.columns.flatMap(column => column.categories)
  assert.equal(parts.length, 2)
  assert.equal(parts[1].continuation, true)
  assert.equal(parts.flatMap(part => part.rows).length, 20)
  assert.deepEqual(
    parts.flatMap(part => part.rows.map(row => row.index)),
    Array.from({ length: 20 }, (_, i) => `1.${i + 1}`)
  )
  assert.ok(split.sides[0]!.rowHeightMm >= 8.5)

  const longQuiz = makeQuiz([20, 20, 20, 20, 20, 20])
  const longLayout = paginateAnswerCards(longQuiz, { headingHeightMm: () => 10 })
  assert.ok(longLayout.pages.length > 2)
  assert.equal(longLayout.pages.at(-1)?.sheet, Math.ceil(longLayout.pages.length / 2))
})

test('print pagination reports titles, labels, or headings that cannot fit safely', () => {
  const quiz = makeQuiz([1])
  assert.throws(() => paginateAnswerCards(quiz, { titleHeightMm: 30 }), AnswerCardLayoutError)
  assert.throws(() => paginateAnswerCards(quiz, { labelWidthMm: 165 }), AnswerCardLayoutError)
  assert.throws(() => paginateAnswerCards(quiz, { headingHeightMm: () => 120 }), AnswerCardLayoutError)
})
