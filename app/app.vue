<script setup lang="ts">
  import { computed, onBeforeUnmount, onMounted, ref, shallowRef } from 'vue'
  import AnswerCardPrint from './components/AnswerCardPrint.vue'
  import RoundAnswerReview from './components/RoundAnswerReview.vue'
  import type { Quiz, QuizRound } from './types/quiz'
  import { bundledQuizzes } from './utils/bundled-quizzes'
  import { DeadlineTimer, type TimerSnapshot } from './utils/deadline-timer'
  import { resolveQuizCatalog } from './utils/quiz-catalog'
  import {
    getBrowserStorage,
    readStoredSession,
    readUploadedQuizzes,
    writeStoredSession,
    writeUploadedQuizzes,
    type StorageLike,
    type StoredQuiz,
  } from './utils/quiz-storage'
  import { getIndexedQuestions, getQuestionDuration, parseQuizYaml } from './utils/quiz-validation'
  import { renderQuizHtml } from './utils/render-quiz-html'
  import {
    navigate,
    restoreSession,
    toStoredSession,
    type NavigationAction,
    type PresentationState,
  } from './utils/session-navigation'

  type ViewMode = 'grid' | 'presentation' | 'print' | 'review'
  type StatusMessage = { text: string; tone: 'success' | 'error' }

  const defaultQuiz = bundledQuizzes[0]?.quiz
  if (!defaultQuiz) throw new Error('At least one bundled quiz is required.')
  const defaultQuizId = defaultQuiz.id

  const selectedQuizId = ref(defaultQuiz.id)
  const uploaded = shallowRef(new Map<string, StoredQuiz>())
  const storage = shallowRef<StorageLike>()
  const view = ref<ViewMode>('grid')
  const reviewRoundIndex = ref(0)
  const reviewRound = shallowRef<QuizRound>()
  const state = shallowRef<PresentationState>({
    screen: 'grid',
    quizId: defaultQuiz.id,
  })
  const startupWarnings = ref<string[]>([])
  const statusMessage = ref<StatusMessage>()
  const remainingMs = ref(0)
  const durationMs = ref(0)
  const timerPaused = ref(false)
  const timerExpired = ref(false)
  const fileInput = ref<HTMLInputElement>()
  const storageWarningShown = ref(false)
  const timer = new DeadlineTimer()

  const quizEntries = computed(() => resolveQuizCatalog(bundledQuizzes, uploaded.value))
  const activeQuiz = computed(
    () => quizEntries.value.find(({ quiz }) => quiz.id === selectedQuizId.value)?.quiz ?? defaultQuiz
  )
  const totalQuestions = computed(() => getIndexedQuestions(activeQuiz.value).length)
  const roundCountLabel = computed(() => {
    const count = activeQuiz.value.rounds.length
    return `${count} ${count === 1 ? 'kolo' : count > 1 && count < 5 ? 'kola' : 'kol'}`
  })
  const questionCountLabel = computed(() => {
    const count = totalQuestions.value
    return `${count} ${count === 1 ? 'otázka' : count > 1 && count < 5 ? 'otázky' : 'otázek'}`
  })
  const indexedQuestion = computed(() => {
    if (state.value.screen === 'grid') return undefined
    const round = activeQuiz.value.rounds[state.value.roundIndex]
    const item = round?.questions[state.value.questionIndex]
    if (!round || !item) return undefined
    return {
      question: item,
      round,
      roundIndex: state.value.roundIndex,
      questionIndex: state.value.questionIndex,
      index: `${state.value.roundIndex + 1}.${state.value.questionIndex + 1}`,
    }
  })
  const slideCategoryLabel = computed(() =>
    indexedQuestion.value ? `${indexedQuestion.value.roundIndex + 1}. kolo · ${indexedQuestion.value.round.title}` : ''
  )
  const timerText = computed(() => {
    const seconds = Math.ceil(remainingMs.value / 1000)
    const hours = Math.floor(seconds / 3600)
    const minutes = Math.floor((seconds % 3600) / 60)
    const remainder = seconds % 60
    return durationMs.value >= 3600000
      ? `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:${String(remainder).padStart(2, '0')}`
      : `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(remainder).padStart(2, '0')}`
  })
  const timerProgress = computed(() =>
    durationMs.value ? Math.max(0, Math.min(1, remainingMs.value / durationMs.value)) : 0
  )
  const isLastQuestion = computed(() => {
    const current = state.value
    return (
      current.screen === 'question' &&
      current.questionIndex === (activeQuiz.value.rounds[current.roundIndex]?.questions.length ?? 0) - 1
    )
  })
  const nextActionLabel = computed(() => {
    if (state.value.screen === 'question') return isLastQuestion.value ? 'Dokončit otázky' : 'Další otázka'
    if (state.value.screen === 'transition') return 'Konec otázek'
    return 'Další odpověď'
  })
  const canGoPrevious = computed(() => {
    const current = state.value
    if (current.screen === 'transition') return true
    return (current.screen === 'question' || current.screen === 'answer') && current.questionIndex > 0
  })

  function setStatus(text: string, tone: StatusMessage['tone']) {
    statusMessage.value = { text, tone }
  }

  function warnSessionStorage() {
    if (storageWarningShown.value) return
    storageWarningShown.value = true
    startupWarnings.value.push('Stav kvízu nelze uložit; při příštím otevření se nemusí obnovit.')
  }

  function persistSession(nextState = state.value) {
    if (!writeStoredSession(storage.value, toStoredSession(nextState))) warnSessionStorage()
  }

  function applyTimerSnapshot(snapshot: TimerSnapshot) {
    remainingMs.value = snapshot.remainingMs
    durationMs.value = snapshot.durationMs
    timerPaused.value = snapshot.paused
  }

  function startQuestionTimer(quiz: Quiz, nextState: Extract<PresentationState, { screen: 'question' }>) {
    const question = quiz.rounds[nextState.roundIndex]?.questions[nextState.questionIndex]
    if (!question) {
      activateState({ screen: 'grid', quizId: quiz.id })
      return
    }
    timer.start(
      getQuestionDuration(quiz, question) * 1000,
      () => {
        if (state.value.screen !== 'question') return
        remainingMs.value = 0
        timerPaused.value = false
        timerExpired.value = true
      },
      applyTimerSnapshot
    )
  }

  function activateState(nextState: PresentationState) {
    timer.cancel()
    state.value = nextState
    selectedQuizId.value = nextState.quizId
    view.value = nextState.screen === 'grid' ? 'grid' : 'presentation'
    remainingMs.value = 0
    durationMs.value = 0
    timerPaused.value = false
    timerExpired.value = false
    if (nextState.screen === 'question') startQuestionTimer(activeQuiz.value, nextState)
    persistSession(nextState)
  }

  function dispatch(action: NavigationAction) {
    if (view.value !== 'presentation') return
    const nextState = navigate(state.value, action, activeQuiz.value)
    if (nextState !== state.value) activateState(nextState)
  }

  function startRound(roundIndex: number, mode: 'questions' | 'answers') {
    const startState = navigate(state.value, mode, activeQuiz.value)
    if (startState.screen === 'question' || startState.screen === 'answer') {
      activateState({ ...startState, roundIndex, questionIndex: 0 })
    }
  }

  function returnToGrid() {
    activateState({ screen: 'grid', quizId: activeQuiz.value.id })
  }

  function selectQuiz(id: string) {
    if (!quizEntries.value.some(({ quiz }) => quiz.id === id) || id === selectedQuizId.value) return
    timer.cancel()
    selectedQuizId.value = id
    activateState({ screen: 'grid', quizId: id })
    statusMessage.value = undefined
  }

  function onQuizSelectChange(event: Event) {
    const target = event.target
    if (target instanceof HTMLSelectElement) selectQuiz(target.value)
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
      if (!writeUploadedQuizzes(storage.value, nextUploads)) {
        setStatus('Kvíz se nepodařilo uložit do tohoto prohlížeče. Nebyl importován.', 'error')
        return
      }
      uploaded.value = nextUploads
      selectedQuizId.value = quiz.id
      activateState({ screen: 'grid', quizId: quiz.id })
      setStatus(`Kvíz „${quiz.title}“ byl načten.`, 'success')
    } catch (error) {
      setStatus(`Soubor nebyl importován.\n${error instanceof Error ? error.message : String(error)}`, 'error')
    } finally {
      input.value = ''
    }
  }

  function deleteUpload(id: string) {
    const nextUploads = new Map(uploaded.value)
    const removed = nextUploads.get(id)
    if (!removed) return
    nextUploads.delete(id)
    if (!writeUploadedQuizzes(storage.value, nextUploads)) {
      setStatus(`Uložený kvíz „${removed.quiz.title}“ se nepodařilo smazat.`, 'error')
      return
    }
    uploaded.value = nextUploads
    if (selectedQuizId.value === id) {
      const bundledVersion = bundledQuizzes.find(({ quiz }) => quiz.id === id)
      const destination = bundledVersion?.quiz.id ?? defaultQuizId
      selectedQuizId.value = destination
      activateState({ screen: 'grid', quizId: destination })
    }
    setStatus(`Uložený kvíz „${removed.quiz.title}“ byl smazán.`, 'success')
  }

  function onSlideSurfaceClick(event: MouseEvent) {
    const target = event.target
    if (
      target instanceof HTMLElement &&
      target.closest('button, a, input, select, textarea, [role="button"], [role="dialog"]')
    )
      return
    dispatch('next')
  }

  function onKeyboard(event: KeyboardEvent) {
    if (view.value !== 'presentation' || event.defaultPrevented) return
    const target = event.target
    if (
      target instanceof HTMLElement &&
      target.closest('input, select, textarea, button, a, [contenteditable="true"], [role="dialog"], [role="combobox"]')
    )
      return
    if (event.key === 'ArrowRight' || event.key === ' ' || event.code === 'Space') {
      event.preventDefault()
      dispatch('next')
    } else if (event.key === 'ArrowLeft') {
      event.preventDefault()
      dispatch('previous')
    }
  }

  function togglePause() {
    if (state.value.screen !== 'question') return
    if (timer.snapshot().paused) timer.resume()
    else timer.pause()
  }

  function openPrintView() {
    view.value = 'print'
  }

  function openRoundReview(roundIndex: number) {
    const round = activeQuiz.value.rounds[roundIndex]
    if (!round) return
    reviewRoundIndex.value = roundIndex
    reviewRound.value = round
    view.value = 'review'
  }

  function closeRoundReview() {
    view.value = 'grid'
  }

  onMounted(() => {
    storage.value = getBrowserStorage()
    const saved = readUploadedQuizzes(storage.value)
    uploaded.value = saved.uploads
    startupWarnings.value.push(...saved.warnings)
    const session = readStoredSession(storage.value, warning => startupWarnings.value.push(warning))
    const entryExists = (id: string) => quizEntries.value.some(({ quiz }) => quiz.id === id)
    const restoreId = session && entryExists(session.quizId) ? session.quizId : defaultQuiz.id
    selectedQuizId.value = restoreId
    const restored = restoreSession(session?.quizId === restoreId ? session : undefined, activeQuiz.value)
    state.value = restored
    view.value = restored.screen === 'grid' ? 'grid' : 'presentation'
    if (restored.screen === 'question') startQuestionTimer(activeQuiz.value, restored)
    if (!session || session.quizId !== restoreId || restored.screen !== session.screen) persistSession(restored)
    document.addEventListener('keydown', onKeyboard)
  })

  onBeforeUnmount(() => {
    timer.cancel()
    document.removeEventListener('keydown', onKeyboard)
  })
</script>

<template lang="pug">
UApp
  .app-shell
    header.topbar
      .brand(v-if="view !== 'presentation'")
        svg.brand-mark(viewBox="0 0 48 48", fill="none", aria-hidden="true")
          path(d="M24 3 45 24 24 45 3 24 24 3Z", stroke="currentColor", stroke-width="1.5")
          path(d="M24 9 39 24 24 39 9 24 24 9Z", stroke="currentColor")
          path(d="m17 29 7-15 7 15M19 25h10", stroke="currentColor", stroke-width="1.5")
        div
          span.brand-name Pub kvíz
          span.brand-caption České pohádky a filmy
      .slide-header(v-else-if="view === 'presentation'")
        p.slide-category {{ slideCategoryLabel }}
        span.question-number Otázka {{ indexedQuestion?.index }}
      UButton.button(
        v-if="view === 'review'",
        type="button",
        color="neutral",
        variant="outline",
        @click="closeRoundReview"
      ) Přehled kol

    main.content
      section.home(v-if="view === 'grid'", aria-labelledby="home-title")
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
          input#yaml-file.file-picker(
            ref="fileInput",
            type="file",
            accept=".yaml,.yml,text/yaml",
            @change="importQuiz"
          )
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
              UButton.button.button-primary(
                type="button",
                color="neutral",
                @click="startRound(roundIndex, 'questions')"
              ) Otázky
              UButton.button(
                type="button",
                color="neutral",
                variant="outline",
                @click="startRound(roundIndex, 'answers')"
              ) Odpovědi
              UButton.button(type="button", color="neutral", variant="outline", @click="openRoundReview(roundIndex)") Otázky + odpovědi

      RoundAnswerReview(
        v-else-if="view === 'review' && reviewRound",
        :round="reviewRound",
        :round-index="reviewRoundIndex"
      )

      AnswerCardPrint(v-else-if="view === 'print'", :quiz="activeQuiz", @back="view = 'grid'")

      template(v-else)
        .timer(v-if="state.screen === 'question'", aria-label="Zbývající čas")
          span.timer-value(:class="{ 'timer-expired': timerExpired }", aria-live="off") {{ timerText }}
          .timer-track(
            role="progressbar",
            :aria-valuemin="0",
            :aria-valuemax="Math.ceil(durationMs / 1000)",
            :aria-valuenow="Math.ceil(remainingMs / 1000)",
            aria-label="Zbývající čas"
          )
            .timer-fill(:style="{ transform: `scaleX(${timerProgress})` }")

        section.transition-view(
          v-if="state.screen === 'transition'",
          aria-labelledby="transition-title",
          @click="onSlideSurfaceClick"
        )
          h1#transition-title Kolo otázek je u konce
          p Odpovědi můžete spustit z přehledu kol.

        template(v-else)
          .slide-content
            section.slide.mt-6.px-12(
              :class="{ 'slide-answer-context': state.screen === 'answer' }",
              aria-label="Otázka",
              @click="onSlideSurfaceClick"
            )
              .slide-inner
                //- eslint-disable vue/no-v-html
                .question(
                  v-if="state.screen === 'question' || state.screen === 'answer'",
                  role="heading",
                  aria-level="1",
                  v-html="renderQuizHtml(indexedQuestion?.question.question ?? '')"
                )
                //- eslint-enable vue/no-v-html
            section.answer(v-if="state.screen === 'answer'", aria-label="Odpověď", @click="onSlideSurfaceClick")
              //- eslint-disable vue/no-v-html
              .answer-text(v-html="renderQuizHtml(indexedQuestion?.question.answer ?? '')")
              //- eslint-enable vue/no-v-html
              p.answer-detail(v-if="indexedQuestion?.question.answer_notes") {{ indexedQuestion.question.answer_notes }}
              p.answer-detail(v-if="indexedQuestion?.question.source") Zdroj: {{ indexedQuestion.question.source }}

        footer.bottombar
          UButton.button(type="button", color="neutral", variant="outline", @click="returnToGrid")
            svg(viewBox="0 0 24 24", fill="none", stroke="currentColor", stroke-width="1.7", aria-hidden="true")
              path(d="M3 10.5 12 3l9 7.5M5.5 9.5V20h13V9.5M9.5 20v-6h5v6")
            | Přehled kol
          .slide-actions
            UButton.button(
              v-if="state.screen === 'question' && !timerExpired",
              type="button",
              color="neutral",
              variant="outline",
              :aria-label="timerPaused ? 'Pokračovat v odpočítávání' : 'Pozastavit odpočítávání'",
              @click="togglePause"
            ) {{ timerPaused ? 'Pokračovat' : 'Pozastavit' }}
            UButton.button.icon-button(
              type="button",
              color="neutral",
              variant="outline",
              :disabled="!canGoPrevious",
              aria-label="Předchozí",
              @click="dispatch('previous')"
            )
              svg(viewBox="0 0 24 24", fill="none", stroke="currentColor", stroke-width="1.8", aria-hidden="true")
                path(d="m14.5 5-7 7 7 7")
            UButton.button.button-primary.next-button(
              type="button",
              color="neutral",
              :aria-label="nextActionLabel",
              @click="dispatch('next')"
            )
              span.next-label {{ nextActionLabel }}
              svg(viewBox="0 0 24 24", fill="none", stroke="currentColor", stroke-width="1.8", aria-hidden="true")
                path(d="m9.5 5 7 7-7 7")
    p.sr-only(v-if="view === 'presentation' && timerExpired", role="status") Čas vypršel
</template>
