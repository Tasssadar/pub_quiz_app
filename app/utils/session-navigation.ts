import type { Quiz, StoredSession } from '../types/quiz'

export type PresentationState =
  | { screen: 'grid'; quizId: string }
  | { screen: 'question'; quizId: string; roundIndex: number; questionIndex: number }
  | { screen: 'transition'; quizId: string; roundIndex: number; questionIndex: number }
  | { screen: 'answer'; quizId: string; roundIndex: number; questionIndex: number }

export type NavigationAction = 'next' | 'previous' | 'grid' | 'questions' | 'answers'

function firstPosition() {
  return { roundIndex: 0, questionIndex: 0 }
}

function asQuestion(quizId: string, position: { roundIndex: number; questionIndex: number }): PresentationState {
  return { screen: 'question', quizId, ...position }
}

function asAnswer(quizId: string, position: { roundIndex: number; questionIndex: number }): PresentationState {
  return { screen: 'answer', quizId, ...position }
}

function advanceQuestion(
  quizId: string,
  position: { roundIndex: number; questionIndex: number },
  questionCount: number
): PresentationState {
  return position.questionIndex === questionCount - 1
    ? {
        screen: 'transition',
        quizId,
        roundIndex: position.roundIndex,
        questionIndex: position.questionIndex,
      }
    : asQuestion(quizId, {
        roundIndex: position.roundIndex,
        questionIndex: position.questionIndex + 1,
      })
}

export function navigate(state: PresentationState, action: NavigationAction, quiz: Quiz): PresentationState {
  const id = quiz.id
  if (action === 'grid') return { screen: 'grid', quizId: id }
  if (action === 'questions') return asQuestion(id, firstPosition())
  if (action === 'answers') return asAnswer(id, firstPosition())
  if (state.screen === 'grid') return state
  const questions = quiz.rounds[state.roundIndex]?.questions
  if (!questions?.[state.questionIndex]) return { screen: 'grid', quizId: id }

  if (action === 'next') {
    if (state.screen === 'question') return advanceQuestion(id, state, questions.length)
    if (state.screen === 'transition') return state
    if (state.screen === 'answer') {
      const lastQuestion = questions.length - 1
      return state.questionIndex === lastQuestion
        ? state
        : asAnswer(id, { roundIndex: state.roundIndex, questionIndex: state.questionIndex + 1 })
    }
    return state
  }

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
  if (session.screen === 'hidden')
    return advanceQuestion(quiz.id, { roundIndex, questionIndex }, quiz.rounds[roundIndex].questions.length)
  if (session.screen === 'transition' && questionIndex !== quiz.rounds[roundIndex].questions.length - 1) {
    return { screen: 'grid', quizId: quiz.id }
  }
  return { screen: session.screen, quizId: quiz.id, roundIndex, questionIndex } as PresentationState
}

export function toStoredSession(state: PresentationState): WritableStoredSession {
  if (state.screen === 'grid') return { quizId: state.quizId, screen: 'grid' }
  return {
    quizId: state.quizId,
    screen: state.screen,
    roundIndex: state.roundIndex,
    questionIndex: state.questionIndex,
  }
}
