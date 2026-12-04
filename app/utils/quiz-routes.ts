import type { Quiz } from '../types/quiz'
import type { PresentationState } from './session-navigation'

type RouteParam = string | string[] | undefined

export function quizPath(quizId: string): string {
  return `/q/${encodeURIComponent(quizId)}`
}

export function roundIndexFromRoute(value: RouteParam, quiz: Quiz): number | undefined {
  if (typeof value !== 'string' || !/^[1-9]\d*$/.test(value)) return undefined
  const number = Number(value)
  if (!Number.isSafeInteger(number) || !quiz.rounds[number - 1]) return undefined
  return number - 1
}

export function presentationFromRoute(
  quiz: Quiz,
  round: RouteParam,
  mode: RouteParam,
  position: RouteParam
): Exclude<PresentationState, { screen: 'grid' }> | undefined {
  const roundIndex = roundIndexFromRoute(round, quiz)
  if (roundIndex === undefined || (mode !== 'q' && mode !== 'a')) return undefined
  const questions = quiz.rounds[roundIndex]!.questions
  if (mode === 'q' && position === 'end') {
    return { screen: 'transition', quizId: quiz.id, roundIndex, questionIndex: questions.length - 1 }
  }
  if (typeof position !== 'string' || !/^[1-9]\d*$/.test(position)) return undefined
  const number = Number(position)
  if (!Number.isSafeInteger(number) || !questions[number - 1]) return undefined
  return { screen: mode === 'q' ? 'question' : 'answer', quizId: quiz.id, roundIndex, questionIndex: number - 1 }
}

export function presentationPath(state: PresentationState): string {
  const base = quizPath(state.quizId)
  if (state.screen === 'grid') return base
  const round = `${base}/r/${state.roundIndex + 1}`
  if (state.screen === 'transition') return `${round}/q/end`
  return `${round}/${state.screen === 'question' ? 'q' : 'a'}/${state.questionIndex + 1}`
}
