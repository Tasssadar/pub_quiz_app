import type { StoredQuiz } from './quiz-storage'

export interface QuizCatalogEntry extends StoredQuiz {
  uploaded: boolean
}

export function resolveQuizCatalog(
  bundled: readonly StoredQuiz[],
  uploaded: ReadonlyMap<string, StoredQuiz>
): QuizCatalogEntry[] {
  const entries = bundled.map(({ quiz, source }) => {
    const replacement = uploaded.get(quiz.id)
    return { quiz: replacement?.quiz ?? quiz, source: replacement?.source ?? source, uploaded: Boolean(replacement) }
  })
  const ids = new Set(bundled.map(({ quiz }) => quiz.id))
  for (const [id, entry] of [...uploaded].sort(([left], [right]) => left.localeCompare(right))) {
    if (!ids.has(id)) entries.push({ ...entry, uploaded: true })
  }
  return entries
}

export function filterKnownQuizCatalog(
  entries: readonly QuizCatalogEntry[],
  knownIds: ReadonlySet<string>
): QuizCatalogEntry[] {
  return entries.filter(entry => entry.uploaded || knownIds.has(entry.quiz.id))
}
