import { reactive } from 'vue'
import type { QuizQuestion } from '../types/quiz'

const assets = import.meta.glob('../../quizz-data/*/*.[mM][pP]3', {
  eager: true,
  query: '?url',
  import: 'default',
}) as Record<string, string>

const failedAssets = reactive(new Set<string>())

export function questionAudioUrl(quizId: string, question: QuizQuestion): string | undefined {
  if (!question.audio) return undefined
  const path = `../../quizz-data/${quizId}/${question.audio}`
  return failedAssets.has(path) ? undefined : assets[path]
}

export function markQuestionAudioFailed(quizId: string, question: QuizQuestion): void {
  if (question.audio) failedAssets.add(`../../quizz-data/${quizId}/${question.audio}`)
}

export function questionText(quizId: string, question: QuizQuestion): string {
  return question.audio && !questionAudioUrl(quizId, question) ? question.question_fallback! : question.question
}

export function questionFallbackText(question: QuizQuestion): string {
  return question.audio ? question.question_fallback! : question.question
}
