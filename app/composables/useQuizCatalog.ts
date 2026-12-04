import { computed } from 'vue'
import { bundledQuizzes } from '../utils/bundled-quizzes'
import { resolveQuizCatalog } from '../utils/quiz-catalog'
import { getBrowserStorage, readUploadedQuizzes, writeUploadedQuizzes, type StoredQuiz } from '../utils/quiz-storage'

export function useQuizCatalog() {
  const catalog = useState('quiz-catalog', () => readUploadedQuizzes(getBrowserStorage()))
  const uploads = computed(() => catalog.value.uploads)
  const entries = computed(() => resolveQuizCatalog(bundledQuizzes, uploads.value))

  function saveUploads(next: Map<string, StoredQuiz>): boolean {
    if (!writeUploadedQuizzes(getBrowserStorage(), next)) return false
    catalog.value.uploads = next
    return true
  }

  return { uploads, entries, warnings: computed(() => catalog.value.warnings), saveUploads }
}
