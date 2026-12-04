import { parseQuizYaml } from './quiz-validation'

const sources = import.meta.glob('../../quizzes/*.{yaml,yml}', {
  eager: true,
  query: '?raw',
  import: 'default',
}) as Record<string, string>

export const bundledQuizzes = Object.entries(sources)
  .sort(([left], [right]) => left.localeCompare(right))
  .map(([filename, source]) => ({ filename, source, quiz: parseQuizYaml(source) }))

export const bundledQuizIds = new Set(bundledQuizzes.map(({ quiz }) => quiz.id))
