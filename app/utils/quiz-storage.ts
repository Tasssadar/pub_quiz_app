import { parseQuizYaml } from './quiz-validation'
import type { Quiz, StoredSession, WritableStoredSession } from '../types/quiz'

export const UPLOADS_KEY = 'pub-quiz.uploads.v1'
export const SESSION_KEY = 'pub-quiz.session.v1'

export interface StorageLike {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
}

export interface StoredQuiz {
  quiz: Quiz
  source: string
}

export function getBrowserStorage(): StorageLike | undefined {
  try {
    return window.localStorage
  } catch {
    return undefined
  }
}

export function readUploadedQuizzes(storage: StorageLike | undefined): {
  uploads: Map<string, StoredQuiz>
  warnings: string[]
  available: boolean
} {
  if (!storage)
    return {
      uploads: new Map(),
      warnings: ['Uložené kvízy nejsou dostupné; přibalený kvíz lze dál používat.'],
      available: false,
    }

  let raw: string | null
  try {
    raw = storage.getItem(UPLOADS_KEY)
  } catch {
    return {
      uploads: new Map(),
      warnings: ['Uložené kvízy se nepodařilo načíst; přibalený kvíz lze dál používat.'],
      available: false,
    }
  }
  if (!raw) return { uploads: new Map(), warnings: [], available: true }

  let value: unknown
  try {
    value = JSON.parse(raw)
  } catch {
    return {
      uploads: new Map(),
      warnings: ['Uložený seznam kvízů je poškozený. Nahrajte kvízy znovu.'],
      available: true,
    }
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return { uploads: new Map(), warnings: ['Uložený seznam kvízů má neplatný formát.'], available: true }
  }

  const uploads = new Map<string, StoredQuiz>()
  const warnings: string[] = []
  for (const [id, source] of Object.entries(value)) {
    if (typeof source !== 'string') {
      warnings.push(`Uložený kvíz „${id}“ nemá platný obsah a byl přeskočen.`)
      continue
    }
    try {
      const quiz = parseQuizYaml(source)
      if (quiz.id !== id) throw new Error(`ID v souboru je „${quiz.id}“, očekává se „${id}“.`)
      uploads.set(id, { quiz, source })
    } catch (error) {
      warnings.push(`Uložený kvíz „${id}“ byl přeskočen: ${error instanceof Error ? error.message : String(error)}`)
    }
  }
  return { uploads, warnings, available: true }
}

export function writeUploadedQuizzes(storage: StorageLike | undefined, uploads: Map<string, StoredQuiz>): boolean {
  if (!storage) return false
  const value = Object.fromEntries([...uploads].map(([id, stored]) => [id, stored.source]))
  try {
    storage.setItem(UPLOADS_KEY, JSON.stringify(value))
    return true
  } catch {
    return false
  }
}

export function readStoredSession(
  storage: StorageLike | undefined,
  onIssue: (message: string) => void = () => undefined
): StoredSession | undefined {
  if (!storage) return undefined
  try {
    const value: unknown = JSON.parse(storage.getItem(SESSION_KEY) ?? 'null')
    if (!value || typeof value !== 'object') return undefined
    const session = value as Partial<StoredSession>
    const screens = ['grid', 'question', 'hidden', 'transition', 'answer']
    if (typeof session.quizId !== 'string' || !screens.includes(session.screen ?? '')) {
      onIssue('Uložený stav kvízu má neplatný formát; otevřel se přehled kol.')
      return undefined
    }
    if (
      session.screen !== 'grid' &&
      (!Number.isInteger(session.roundIndex) || !Number.isInteger(session.questionIndex))
    ) {
      onIssue('Uložená pozice v kvízu je neplatná; otevřel se přehled kol.')
      return undefined
    }
    if (session.screen === 'hidden' && session.hiddenReason !== 'expired' && session.hiddenReason !== 'manual') {
      onIssue('Uložený stav skryté otázky je neplatný; otevřel se přehled kol.')
      return undefined
    }
    return session as StoredSession
  } catch {
    onIssue('Uložený stav kvízu nelze načíst; otevřel se přehled kol.')
    return undefined
  }
}

export function writeStoredSession(storage: StorageLike | undefined, session: WritableStoredSession): boolean {
  if (!storage) return false
  try {
    storage.setItem(SESSION_KEY, JSON.stringify(session))
    return true
  } catch {
    return false
  }
}
