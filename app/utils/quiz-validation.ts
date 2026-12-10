import { isAlias, isMap, isScalar, isSeq, parseAllDocuments } from 'yaml'
import { z } from 'zod'
import type { IndexedQuestion, Quiz } from '../types/quiz'

const requiredText = z.string().trim().min(1, 'nesmí být prázdné')
const duration = z.number().int().min(1).max(86400)

const questionSchema = z
  .object({
    type: z
      .string()
      .trim()
      .pipe(z.enum(['regular', 'guess'])),
    question: requiredText,
    question_fallback: requiredText.optional(),
    audio: requiredText
      .refine(
        value => !/[\\/]/.test(value) && value !== '.' && value !== '..' && /\.mp3$/i.test(value),
        'musí být název souboru MP3'
      )
      .optional(),
    answer: requiredText,
    answer_notes: requiredText.optional(),
    source: requiredText.optional(),
    duration_seconds: duration.optional(),
  })
  .strict()
  .refine(question => !question.audio || question.question_fallback, {
    path: ['question_fallback'],
    message: 'je povinné pro otázku se zvukem',
  })

const roundSchema = z
  .object({
    title: requiredText,
    questions: z.array(questionSchema).min(1, 'kolo musí obsahovat alespoň jednu otázku'),
  })
  .strict()

const quizSchema = z
  .object({
    schema_version: z.literal(1),
    id: z
      .string()
      .trim()
      .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'musí být stabilní slug z malých ASCII písmen, číslic a pomlček'),
    title: requiredText,
    rules: requiredText.optional(),
    default_duration_seconds: duration,
    rounds: z.array(roundSchema).min(1, 'kvíz musí obsahovat alespoň jedno kolo'),
  })
  .strict()

const standardTags = new Set([
  'tag:yaml.org,2002:str',
  'tag:yaml.org,2002:int',
  'tag:yaml.org,2002:float',
  'tag:yaml.org,2002:bool',
  'tag:yaml.org,2002:null',
])

export class QuizValidationError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'QuizValidationError'
  }
}

function walkYaml(node: unknown, path: string): void {
  if (!node || typeof node !== 'object') return
  const current = node as { tag?: string; items?: unknown[]; value?: unknown }

  if (isAlias(node)) {
    throw new QuizValidationError(`${path}: YAML aliasy nejsou povolené.`)
  }
  if (current.tag && !standardTags.has(current.tag)) {
    throw new QuizValidationError(`${path}: vlastní YAML tagy nejsou povolené.`)
  }
  if (isMap(node)) {
    for (const item of node.items) {
      const key = item.key
      if (isScalar(key) && key.value === '<<') {
        throw new QuizValidationError(`${path}: slučovací klíče YAML nejsou povolené.`)
      }
      const keyName = isScalar(key) && typeof key.value === 'string' ? key.value : '?'
      walkYaml(item.key, `${path}.${keyName}`)
      walkYaml(item.value, `${path}.${keyName}`)
    }
  } else if (isSeq(node)) {
    node.items.forEach((item, index) => walkYaml(item, `${path}[${index}]`))
  }
}

function formatYamlError(error: { message: string; linePos?: Array<{ line: number; col: number }> }): string {
  const position = error.linePos?.[0]
  return position ? `Řádek ${position.line}, sloupec ${position.col}: ${error.message}` : error.message
}

export function parseQuizYaml(source: string): Quiz {
  let documents
  try {
    documents = parseAllDocuments(source, {
      schema: 'core',
      version: '1.2',
      uniqueKeys: true,
      merge: false,
      prettyErrors: true,
    })
  } catch (error) {
    throw new QuizValidationError(error instanceof Error ? error.message : 'Soubor YAML se nepodařilo načíst.')
  }

  if (documents.length !== 1) {
    throw new QuizValidationError('Soubor musí obsahovat právě jeden YAML dokument.')
  }

  const document = documents[0]
  if (!document) throw new QuizValidationError('Soubor musí obsahovat právě jeden YAML dokument.')
  const error = document.errors[0]
  if (error) throw new QuizValidationError(formatYamlError(error))
  const warning = document.warnings[0]
  if (warning) throw new QuizValidationError(formatYamlError(warning))
  walkYaml(document.contents, 'kvíz')

  let parsed: unknown
  try {
    parsed = document.toJS({ maxAliasCount: 0 })
  } catch (error) {
    throw new QuizValidationError(error instanceof Error ? error.message : 'YAML dokument nelze převést.')
  }

  const result = quizSchema.safeParse(parsed)
  if (!result.success) {
    const details = result.error.issues.map(issue => {
      const path = issue.path.length ? issue.path.join('.') : 'kvíz'
      return `${path}: ${issue.message}`
    })
    throw new QuizValidationError(details.join('\n'))
  }
  return result.data as Quiz
}

export function getIndexedQuestions(quiz: Quiz): IndexedQuestion[] {
  return quiz.rounds.flatMap((round, roundIndex) =>
    round.questions.map((question, questionIndex) => ({
      roundIndex,
      questionIndex,
      index: `${roundIndex + 1}.${questionIndex + 1}`,
      round,
      question,
    }))
  )
}

export function getQuestionDuration(quiz: Quiz, question: IndexedQuestion['question']): number {
  return question.duration_seconds ?? quiz.default_duration_seconds
}
