<script setup lang="ts">
  import { computed } from 'vue'
  import type { Quiz } from '../../../types/quiz'
  import { bundledQuizzes } from '../../../utils/bundled-quizzes'
  import { quizPath } from '../../../utils/quiz-routes'
  import { getIndexedQuestions, parseQuizYaml } from '../../../utils/quiz-validation'

  const props = defineProps<{ quiz: Quiz }>()
  const router = useRouter()
  const { uploads: uploaded, entries: quizEntries, warnings: startupWarnings, saveUploads } = useQuizCatalog()
  const statusMessage = useState<{ text: string; tone: 'success' | 'error' } | undefined>(
    'quiz-status',
    () => undefined
  )
  const activeQuiz = computed(() => props.quiz)
  const selectedQuizId = computed(() => props.quiz.id)
  const roundCountLabel = computed(() => {
    const count = props.quiz.rounds.length
    return `${count} ${count === 1 ? 'kolo' : count > 1 && count < 5 ? 'kola' : 'kol'}`
  })
  const questionCountLabel = computed(() => {
    const count = getIndexedQuestions(props.quiz).length
    return `${count} ${count === 1 ? 'otázka' : count > 1 && count < 5 ? 'otázky' : 'otázek'}`
  })

  function onQuizSelectChange(event: Event) {
    const target = event.target
    if (!(target instanceof HTMLSelectElement) || target.value === props.quiz.id) return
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
      const nextUploads = new Map(uploaded.value)
      nextUploads.set(quiz.id, { quiz, source })
      if (!saveUploads(nextUploads)) {
        statusMessage.value = {
          text: 'Kvíz se nepodařilo uložit do tohoto prohlížeče. Nebyl importován.',
          tone: 'error',
        }
        return
      }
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

  function deleteUpload(id: string) {
    const nextUploads = new Map(uploaded.value)
    const removed = nextUploads.get(id)
    if (!removed) return
    nextUploads.delete(id)
    if (!saveUploads(nextUploads)) {
      statusMessage.value = { text: `Uložený kvíz „${removed.quiz.title}“ se nepodařilo smazat.`, tone: 'error' }
      return
    }
    if (props.quiz.id === id) {
      const destination = bundledQuizzes.find(({ quiz }) => quiz.id === id)?.quiz.id ?? bundledQuizzes[0]!.quiz.id
      void router.push(quizPath(destination))
    }
    statusMessage.value = { text: `Uložený kvíz „${removed.quiz.title}“ byl smazán.`, tone: 'success' }
  }

  function startRound(roundIndex: number, mode: 'questions' | 'answers') {
    void router.push(`${quizPath(props.quiz.id)}/r/${roundIndex + 1}/${mode === 'questions' ? 'q' : 'a'}/1`)
  }

  function openPrintView() {
    void router.push(`${quizPath(props.quiz.id)}/answer-card`)
  }

  function openRoundReview(roundIndex: number) {
    void router.push(`${quizPath(props.quiz.id)}/r/${roundIndex + 1}/review`)
  }
</script>

<template lang="pug">
section.home(aria-labelledby="home-title")
  .home-intro
    div
      p.eyebrow {{ activeQuiz.title }}
      h1#home-title.view-heading.home-title Vyberte si kolo
      p.home-description Spusťte otázky, odpovědi nebo otevřete přehled obojího.
    span.home-kicker {{ roundCountLabel }} · {{ questionCountLabel }}

  .home-tools(aria-label="Správa kvízů")
    label.sr-only(for="quiz-select") Vybraný kvíz
    select#quiz-select.quiz-select(:value="selectedQuizId", @change="onQuizSelectChange")
      option(v-for="entry in quizEntries", :key="entry.quiz.id", :value="entry.quiz.id")
        | {{ entry.quiz.title }}{{ entry.uploaded ? ' · nahraný' : '' }}
    label.file-label(for="yaml-file") Importovat YAML
    input#yaml-file.file-picker(type="file", accept=".yaml,.yml,text/yaml", @change="importQuiz")
    UButton.button(type="button", color="neutral", variant="outline", @click="openPrintView") Tisk odpovědních archů

  .uploaded-list(v-if="uploaded.size", aria-label="Nahrané kvízy")
    span Uložené kvízy:
    template(v-for="entry in quizEntries.filter(item => item.uploaded)", :key="entry.quiz.id")
      span {{ entry.quiz.title }}
      UButton.delete-upload(
        type="button",
        color="error",
        variant="link",
        :aria-label="`Smazat uložený kvíz ${entry.quiz.title}`",
        @click="deleteUpload(entry.quiz.id)"
      ) Smazat

  p.status-message.warning(v-for="(warning, index) in startupWarnings", :key="`warning-${index}`", role="status") {{ warning }}
  p.status-message(
    v-if="statusMessage",
    :class="statusMessage.tone",
    :role="statusMessage.tone === 'error' ? 'alert' : 'status'"
  ) {{ statusMessage.text }}
  p.rules(v-if="activeQuiz.rules") {{ activeQuiz.rules }}

  .cards
    article.card(v-for="(round, roundIndex) in activeQuiz.rounds", :key="`${activeQuiz.id}-${roundIndex}`")
      p.card-number {{ roundIndex + 1 }}. kolo
      h2.card-title {{ round.title }}
      .card-actions
        UButton.button.button-primary(type="button", color="neutral", @click="startRound(roundIndex, 'questions')") Otázky
        UButton.button(type="button", color="neutral", variant="outline", @click="startRound(roundIndex, 'answers')") Odpovědi
        UButton.button(type="button", color="neutral", variant="outline", @click="openRoundReview(roundIndex)") Otázky + odpovědi
</template>
