export type QuestionType = 'regular' | 'guess'

export interface QuizQuestion {
  type: QuestionType
  question: string
  question_fallback?: string
  audio?: string
  answer: string
  answer_notes?: string
  source?: string
  duration_seconds?: number
}

export interface QuizRound {
  title: string
  questions: QuizQuestion[]
}

export interface Quiz {
  schema_version: 1
  id: string
  title: string
  rules?: string
  default_duration_seconds: number
  rounds: QuizRound[]
}

export interface IndexedQuestion {
  roundIndex: number
  questionIndex: number
  index: string
  round: QuizRound
  question: QuizQuestion
}
