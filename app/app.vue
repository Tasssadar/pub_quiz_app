<script setup lang="ts">
  import { computed, onBeforeUnmount, onMounted, ref, shallowRef } from 'vue'
  import AnswerCardPrint from './components/AnswerCardPrint.vue'
  import type { Quiz } from './types/quiz'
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

  type ViewMode = 'grid' | 'presentation' | 'print'
  type StatusMessage = { text: string; tone: 'success' | 'error' }

  const defaultQuiz = bundledQuizzes[0]?.quiz
  if (!defaultQuiz) throw new Error('At least one bundled quiz is required.')
  const defaultQuizId = defaultQuiz.id

  const selectedQuizId = ref(defaultQuiz.id)
  const uploaded = shallowRef(new Map<string, StoredQuiz>())
  const storage = shallowRef<StorageLike>()
  const view = ref<ViewMode>('grid')
  const state = shallowRef<PresentationState>({
    screen: 'grid',
    quizId: defaultQuiz.id,
  })
  const startupWarnings = ref<string[]>([])
  const statusMessage = ref<StatusMessage>()
  const remainingMs = ref(0)
  const durationMs = ref(0)
  const timerPaused = ref(false)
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
  const canGoPrevious = computed(() => {
    const current = state.value
    if (current.screen === 'hidden' || current.screen === 'transition') return true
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
        activateState(navigate(state.value, 'expire', quiz))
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
    if (!session || session.quizId !== restoreId || (restored.screen === 'grid' && session.screen !== 'grid'))
      persistSession(restored)
    document.addEventListener('keydown', onKeyboard)
  })

  onBeforeUnmount(() => {
    timer.cancel()
    document.removeEventListener('keydown', onKeyboard)
  })
</script>

<template>
  <UApp>
    <div class="app-shell">
      <header class="topbar">
        <div v-if="view !== 'presentation'" class="brand">
          <svg class="brand-mark" viewBox="0 0 48 48" fill="none" aria-hidden="true">
            <path d="M24 3 45 24 24 45 3 24 24 3Z" stroke="currentColor" stroke-width="1.5" />
            <path d="M24 9 39 24 24 39 9 24 24 9Z" stroke="currentColor" />
            <path d="m17 29 7-15 7 15M19 25h10" stroke="currentColor" stroke-width="1.5" />
          </svg>
          <div><span class="brand-name">Pub kvíz</span><span class="brand-caption">České pohádky a filmy</span></div>
        </div>
        <div v-else class="slide-header">
          <p class="slide-category">{{ slideCategoryLabel }}</p>
          <span class="question-number">Otázka {{ indexedQuestion?.index }}</span>
        </div>
      </header>

      <main class="content">
        <section v-if="view === 'grid'" class="home" aria-labelledby="home-title">
          <div class="home-intro">
            <div>
              <p class="eyebrow">
                {{ activeQuiz.title }}
              </p>
              <h1 id="home-title" class="view-heading home-title">Vyberte si kolo</h1>
              <p class="home-description">Vyberte kolo a spusťte otázky nebo přejděte přímo k odpovědím.</p>
            </div>
            <span class="home-kicker">{{ roundCountLabel }} · {{ questionCountLabel }}</span>
          </div>

          <div class="home-tools" aria-label="Správa kvízů">
            <label class="sr-only" for="quiz-select">Vybraný kvíz</label>
            <select
              id="quiz-select"
              class="quiz-select"
              :value="selectedQuizId"
              @change="selectQuiz(($event.target as HTMLSelectElement).value)"
            >
              <option v-for="entry in quizEntries" :key="entry.quiz.id" :value="entry.quiz.id">
                {{ entry.quiz.title }}{{ entry.uploaded ? ' · nahraný' : '' }}
              </option>
            </select>
            <label for="yaml-file" class="file-label">Importovat YAML</label>
            <input
              id="yaml-file"
              ref="fileInput"
              class="file-picker"
              type="file"
              accept=".yaml,.yml,text/yaml"
              @change="importQuiz"
            />
            <UButton type="button" color="neutral" variant="outline" class="button" @click="openPrintView">
              Tisk odpovědních archů
            </UButton>
          </div>

          <div v-if="uploaded.size" class="uploaded-list" aria-label="Nahrané kvízy">
            <span>Uložené kvízy:</span>
            <template v-for="entry in quizEntries.filter(item => item.uploaded)" :key="entry.quiz.id">
              <span>{{ entry.quiz.title }}</span>
              <UButton
                type="button"
                color="error"
                variant="link"
                class="delete-upload"
                :aria-label="`Smazat uložený kvíz ${entry.quiz.title}`"
                @click="deleteUpload(entry.quiz.id)"
              >
                Smazat
              </UButton>
            </template>
          </div>

          <p
            v-for="(warning, index) in startupWarnings"
            :key="`warning-${index}`"
            class="status-message warning"
            role="status"
          >
            {{ warning }}
          </p>
          <p
            v-if="statusMessage"
            class="status-message"
            :class="statusMessage.tone"
            :role="statusMessage.tone === 'error' ? 'alert' : 'status'"
          >
            {{ statusMessage.text }}
          </p>
          <p v-if="activeQuiz.rules" class="rules">
            {{ activeQuiz.rules }}
          </p>

          <div class="cards">
            <article
              v-for="(round, roundIndex) in activeQuiz.rounds"
              :key="`${activeQuiz.id}-${roundIndex}`"
              class="card"
            >
              <p class="card-number">{{ roundIndex + 1 }}. kolo</p>
              <h2 class="card-title">
                {{ round.title }}
              </h2>
              <div class="card-actions">
                <UButton
                  type="button"
                  color="neutral"
                  class="button button-primary"
                  @click="startRound(roundIndex, 'questions')"
                >
                  Otázky
                </UButton>
                <UButton
                  type="button"
                  color="neutral"
                  variant="outline"
                  class="button"
                  @click="startRound(roundIndex, 'answers')"
                >
                  Odpovědi
                </UButton>
              </div>
            </article>
          </div>
        </section>

        <AnswerCardPrint v-else-if="view === 'print'" :quiz="activeQuiz" @back="view = 'grid'" />

        <template v-else>
          <div v-if="state.screen === 'question'" class="timer" aria-label="Zbývající čas">
            <span class="timer-value" aria-live="off">{{ timerText }}</span>
            <div
              class="timer-track"
              role="progressbar"
              :aria-valuemin="0"
              :aria-valuemax="Math.ceil(durationMs / 1000)"
              :aria-valuenow="Math.ceil(remainingMs / 1000)"
              aria-label="Zbývající čas"
            >
              <div class="timer-fill" :style="{ transform: `scaleX(${timerProgress})` }" />
            </div>
          </div>

          <section
            v-if="state.screen === 'transition'"
            class="transition-view"
            aria-labelledby="transition-title"
            @click="onSlideSurfaceClick"
          >
            <h1 id="transition-title">Kolo otázek je u konce</h1>
            <p>Pokračujte na odpovědi tohoto kvízu.</p>
            <UButton type="button" color="neutral" class="button button-primary" @click="dispatch('next')">
              Zobrazit odpovědi
            </UButton>
          </section>

          <template v-else>
            <div class="slide-content">
              <section
                class="slide mt-6 px-12"
                :class="{ 'slide-answer-context': state.screen === 'answer' }"
                aria-label="Otázka"
                @click="onSlideSurfaceClick"
              >
                <div class="slide-inner">
                  <!-- eslint-disable vue/no-v-html -->
                  <div
                    v-if="state.screen === 'question' || state.screen === 'answer'"
                    class="question"
                    role="heading"
                    aria-level="1"
                    v-html="renderQuizHtml(indexedQuestion?.question.question ?? '')"
                  ></div>
                  <!-- eslint-enable vue/no-v-html -->
                  <div v-else-if="state.screen === 'hidden'">
                    <p class="expired">
                      {{ state.hiddenReason === 'expired' ? 'Čas vypršel' : '' }}
                    </p>
                    <p class="expired-note">Pokračujte na další otázku.</p>
                  </div>
                </div>
              </section>

              <section
                v-if="state.screen === 'answer'"
                class="answer"
                aria-label="Odpověď"
                @click="onSlideSurfaceClick"
              >
                <!-- eslint-disable vue/no-v-html -->
                <div class="answer-text" v-html="renderQuizHtml(indexedQuestion?.question.answer ?? '')"></div>
                <!-- eslint-enable vue/no-v-html -->
                <p v-if="indexedQuestion?.question.answer_notes" class="answer-detail">
                  {{ indexedQuestion.question.answer_notes }}
                </p>
                <p v-if="indexedQuestion?.question.source" class="answer-detail">
                  Zdroj: {{ indexedQuestion.question.source }}
                </p>
              </section>
            </div>
          </template>

          <footer class="bottombar">
            <UButton type="button" color="neutral" variant="outline" class="button" @click="returnToGrid">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true">
                <path d="M3 10.5 12 3l9 7.5M5.5 9.5V20h13V9.5M9.5 20v-6h5v6" />
              </svg>
              Přehled kol
            </UButton>
            <div class="slide-actions">
              <UButton
                v-if="state.screen === 'question'"
                type="button"
                color="neutral"
                variant="outline"
                class="button"
                :aria-label="timerPaused ? 'Pokračovat v odpočítávání' : 'Pozastavit odpočítávání'"
                @click="togglePause"
              >
                {{ timerPaused ? 'Pokračovat' : 'Pozastavit' }}
              </UButton>
              <UButton
                type="button"
                color="neutral"
                variant="outline"
                class="button icon-button"
                :disabled="!canGoPrevious"
                aria-label="Předchozí"
                @click="dispatch('previous')"
              >
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true">
                  <path d="m14.5 5-7 7 7 7" />
                </svg>
              </UButton>
              <UButton
                type="button"
                color="neutral"
                class="button button-primary next-button"
                :aria-label="
                  state.screen === 'question'
                    ? 'Skrýt otázku'
                    : state.screen === 'hidden'
                      ? 'Další otázka'
                      : state.screen === 'transition'
                        ? 'Zobrazit odpovědi'
                        : 'Další odpověď'
                "
                @click="dispatch('next')"
              >
                <span class="next-label">{{
                  state.screen === 'question'
                    ? 'Skrýt otázku'
                    : state.screen === 'hidden'
                      ? 'Další otázka'
                      : state.screen === 'transition'
                        ? 'Zobrazit odpovědi'
                        : 'Další odpověď'
                }}</span>
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true">
                  <path d="m9.5 5 7 7-7 7" />
                </svg>
              </UButton>
            </div>
          </footer>
        </template>
      </main>
      <p
        v-if="view === 'presentation' && state.screen === 'hidden' && state.hiddenReason === 'expired'"
        class="sr-only"
        role="status"
      >
        Čas vypršel
      </p>
    </div>
  </UApp>
</template>
