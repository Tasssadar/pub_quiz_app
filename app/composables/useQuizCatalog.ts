import { computed } from 'vue'
import { bundledQuizzes } from '../utils/bundled-quizzes'
import { filterKnownQuizCatalog, resolveQuizCatalog } from '../utils/quiz-catalog'
import {
  getBrowserStorage,
  readKnownQuizzes,
  readUploadedQuizzes,
  writeKnownQuizzes,
  writeUploadedQuizzes,
  type StoredQuiz,
} from '../utils/quiz-storage'

const KNOWN_WRITE_WARNING = 'Známé kvízy se nepodařilo uložit do tohoto prohlížeče.'

export function useQuizCatalog() {
  const catalog = useState('quiz-catalog', () => {
    const storage = getBrowserStorage()
    const uploaded = readUploadedQuizzes(storage)
    const known = readKnownQuizzes(storage)
    return {
      uploads: uploaded.uploads,
      knownIds: known.quizIds,
      warnings: [...new Set([...uploaded.warnings, ...known.warnings])],
    }
  })
  const uploads = computed(() => catalog.value.uploads)
  const entries = computed(() => resolveQuizCatalog(bundledQuizzes, uploads.value))
  const knownEntries = computed(() => filterKnownQuizCatalog(entries.value, catalog.value.knownIds))

  function saveUploads(next: Map<string, StoredQuiz>): boolean {
    if (!writeUploadedQuizzes(getBrowserStorage(), next)) return false
    catalog.value.uploads = next
    return true
  }

  function rememberQuiz(id: string): boolean {
    if (!entries.value.some(entry => entry.quiz.id === id)) return false
    if (catalog.value.knownIds.has(id)) return true

    const next = new Set(catalog.value.knownIds)
    next.add(id)
    catalog.value.knownIds = next
    if (!writeKnownQuizzes(getBrowserStorage(), next)) {
      if (!catalog.value.warnings.includes(KNOWN_WRITE_WARNING)) {
        catalog.value.warnings.push(KNOWN_WRITE_WARNING)
      }
      return false
    }
    return true
  }

  return {
    uploads,
    entries,
    knownEntries,
    warnings: computed(() => catalog.value.warnings),
    saveUploads,
    rememberQuiz,
  }
}
