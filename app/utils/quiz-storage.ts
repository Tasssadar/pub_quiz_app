import { parseQuizYaml } from './quiz-validation'
import type { Quiz } from '../types/quiz'

export const UPLOADS_KEY = 'pub-quiz.uploads.v1'
export const KNOWN_QUIZZES_KEY = 'pub-quiz.known.v1'

export interface StorageLike {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
}

export interface StoredQuiz {
  quiz: Quiz
  source: string
}

export function readKnownQuizzes(storage: StorageLike | undefined): {
  quizIds: Set<string>
  warnings: string[]
  available: boolean
} {
  if (!storage) return { quizIds: new Set(), warnings: [], available: false }

  let raw: string | null
  try {
    raw = storage.getItem(KNOWN_QUIZZES_KEY)
  } catch {
    return {
      quizIds: new Set(),
      warnings: ['Známé kvízy se nepodařilo načíst.'],
      available: false,
    }
  }
  if (!raw) return { quizIds: new Set(), warnings: [], available: true }

  let value: unknown
  try {
    value = JSON.parse(raw)
  } catch {
    return { quizIds: new Set(), warnings: ['Seznam známých kvízů je poškozený.'], available: true }
  }
  if (!Array.isArray(value)) {
    return { quizIds: new Set(), warnings: ['Seznam známých kvízů má neplatný formát.'], available: true }
  }

  const quizIds = new Set<string>()
  const warnings: string[] = []
  for (const id of value) {
    if (typeof id === 'string' && id.trim()) quizIds.add(id)
    else warnings.push('Neplatný záznam v seznamu známých kvízů byl přeskočen.')
  }
  return { quizIds, warnings, available: true }
}

export function writeKnownQuizzes(storage: StorageLike | undefined, quizIds: ReadonlySet<string>): boolean {
  if (!storage) return false
  try {
    storage.setItem(KNOWN_QUIZZES_KEY, JSON.stringify([...quizIds].sort()))
    return true
  } catch {
    return false
  }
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
