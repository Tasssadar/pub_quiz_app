<script setup lang="ts">
  import { computed } from 'vue'
  import { quizPath } from '../utils/quiz-routes'
  import { parseQuizYaml } from '../utils/quiz-validation'

  const props = defineProps<{ currentQuizId?: string }>()
  const router = useRouter()
  const { uploads, knownEntries, saveUploads, rememberQuiz } = useQuizCatalog()
  const statusMessage = useState<{ text: string; tone: 'success' | 'error' } | undefined>(
    'quiz-status',
    () => undefined
  )
  const selectedQuizId = computed(() =>
    knownEntries.value.some(entry => entry.quiz.id === props.currentQuizId) ? props.currentQuizId : ''
  )

  function onQuizSelectChange(event: Event) {
    const target = event.target
    if (!(target instanceof HTMLSelectElement) || !target.value || target.value === props.currentQuizId) return
    statusMessage.value = undefined
    void router.push(quizPath(target.value))
  }

  async function importQuiz(event: Event) {
    const input = event.target as HTMLInputElement
    const file = input.files?.[0]
    if (!file) return
    try {
      const source = await file.text()
      const quiz = parseQuizYaml(source)
      const nextUploads = new Map(uploads.value)
      nextUploads.set(quiz.id, { quiz, source })
      if (!saveUploads(nextUploads)) {
        statusMessage.value = {
          text: 'Kvíz se nepodařilo uložit do tohoto prohlížeče. Nebyl importován.',
          tone: 'error',
        }
        return
      }
      rememberQuiz(quiz.id)
      await router.push(quizPath(quiz.id))
      statusMessage.value = { text: `Kvíz „${quiz.title}“ byl načten.`, tone: 'success' }
    } catch (error) {
      statusMessage.value = {
        text: `Soubor nebyl importován.\n${error instanceof Error ? error.message : String(error)}`,
        tone: 'error',
      }
    } finally {
      input.value = ''
    }
  }
</script>

<template lang="pug">
.home-tools(aria-label="Správa kvízů")
  label.sr-only(for="quiz-select") Vybraný kvíz
  select#quiz-select.quiz-select(
    :value="selectedQuizId",
    :disabled="!knownEntries.length",
    @change="onQuizSelectChange"
  )
    option(value, disabled) Vyberte uložený kvíz
    option(v-for="entry in knownEntries", :key="entry.quiz.id", :value="entry.quiz.id")
      | {{ entry.quiz.title }}{{ entry.uploaded ? ' · nahraný' : '' }}
  label.file-label(for="yaml-file") Importovat YAML
  input#yaml-file.file-picker(type="file", accept=".yaml,.yml,text/yaml", @change="importQuiz")
  slot

p.status-message(
  v-if="statusMessage",
  :class="statusMessage.tone",
  :role="statusMessage.tone === 'error' ? 'alert' : 'status'"
) {{ statusMessage.text }}
</template>
