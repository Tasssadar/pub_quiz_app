import type { Quiz, StoredSession } from '../types/quiz'

export type PresentationState =
  | { screen: 'grid'; quizId: string }
  | { screen: 'question'; quizId: string; roundIndex: number; questionIndex: number }
  | { screen: 'hidden'; quizId: string; roundIndex: number; questionIndex: number; hiddenReason: 'expired' | 'manual' }
  | { screen: 'transition'; quizId: string; roundIndex: number; questionIndex: number }
  | { screen: 'answer'; quizId: string; roundIndex: number; questionIndex: number }

export type NavigationAction = 'next' | 'previous' | 'expire' | 'grid' | 'questions' | 'answers'

function firstPosition() {
  return { roundIndex: 0, questionIndex: 0 }
}

function asQuestion(quizId: string, position: { roundIndex: number; questionIndex: number }): PresentationState {
  return { screen: 'question', quizId, ...position }
}

function asAnswer(quizId: string, position: { roundIndex: number; questionIndex: number }): PresentationState {
  return { screen: 'answer', quizId, ...position }
}

export function navigate(state: PresentationState, action: NavigationAction, quiz: Quiz): PresentationState {
  const id = quiz.id
  if (action === 'grid') return { screen: 'grid', quizId: id }
  if (action === 'questions') return asQuestion(id, firstPosition())
  if (action === 'answers') return asAnswer(id, firstPosition())
  if (action === 'expire') {
    if (state.screen !== 'question') return state
    return {
      screen: 'hidden',
      quizId: id,
      roundIndex: state.roundIndex,
      questionIndex: state.questionIndex,
      hiddenReason: 'expired',
    }
  }
  if (state.screen === 'grid') return state
  const questions = quiz.rounds[state.roundIndex]?.questions
  if (!questions?.[state.questionIndex]) return { screen: 'grid', quizId: id }

  if (action === 'next') {
    if (state.screen === 'question') {
      return {
        screen: 'hidden',
        quizId: id,
        roundIndex: state.roundIndex,
        questionIndex: state.questionIndex,
        hiddenReason: 'manual',
      }
    }
    if (state.screen === 'hidden') {
      const lastQuestion = questions.length - 1
      return state.questionIndex === lastQuestion
        ? { screen: 'transition', quizId: id, roundIndex: state.roundIndex, questionIndex: state.questionIndex }
        : asQuestion(id, { roundIndex: state.roundIndex, questionIndex: state.questionIndex + 1 })
    }
    if (state.screen === 'transition') return asAnswer(id, { roundIndex: state.roundIndex, questionIndex: 0 })
    if (state.screen === 'answer') {
      const lastQuestion = questions.length - 1
      return state.questionIndex === lastQuestion
        ? { screen: 'grid', quizId: id }
        : asAnswer(id, { roundIndex: state.roundIndex, questionIndex: state.questionIndex + 1 })
    }
    return state
  }

  if (state.screen === 'hidden')
    return asQuestion(id, { roundIndex: state.roundIndex, questionIndex: state.questionIndex })
  if (state.screen === 'transition') {
    return asQuestion(id, { roundIndex: state.roundIndex, questionIndex: questions.length - 1 })
  }
  if (state.screen === 'question') {
    return state.questionIndex > 0
      ? asQuestion(id, { roundIndex: state.roundIndex, questionIndex: state.questionIndex - 1 })
      : state
  }
  if (state.screen === 'answer') {
    return state.questionIndex > 0
      ? asAnswer(id, { roundIndex: state.roundIndex, questionIndex: state.questionIndex - 1 })
      : state
  }
  return state
}

export function restoreSession(session: StoredSession | undefined, quiz: Quiz): PresentationState {
  if (!session || session.quizId !== quiz.id) return { screen: 'grid', quizId: quiz.id }
  if (session.screen === 'grid') return { screen: 'grid', quizId: quiz.id }
  const { roundIndex, questionIndex } = session
  if (roundIndex === undefined || questionIndex === undefined || !quiz.rounds[roundIndex]?.questions[questionIndex]) {
    return { screen: 'grid', quizId: quiz.id }
  }
  if (session.screen === 'hidden') {
    return {
      screen: 'hidden',
      quizId: quiz.id,
      roundIndex,
      questionIndex,
      hiddenReason: session.hiddenReason ?? 'manual',
    }
  }
  if (session.screen === 'transition' && questionIndex !== quiz.rounds[roundIndex].questions.length - 1) {
    return { screen: 'grid', quizId: quiz.id }
  }
  return { screen: session.screen, quizId: quiz.id, roundIndex, questionIndex } as PresentationState
}

export function toStoredSession(state: PresentationState): StoredSession {
  if (state.screen === 'grid') return { quizId: state.quizId, screen: 'grid' }
  if (state.screen === 'hidden')
    return {
      quizId: state.quizId,
      screen: state.screen,
      roundIndex: state.roundIndex,
      questionIndex: state.questionIndex,
      hiddenReason: state.hiddenReason,
    }
  return {
    quizId: state.quizId,
    screen: state.screen,
    roundIndex: state.roundIndex,
    questionIndex: state.questionIndex,
  }
}
