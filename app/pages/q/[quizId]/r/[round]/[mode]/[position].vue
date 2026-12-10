<script setup lang="ts">
  import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
  import type { Quiz } from '../../../../../../types/quiz'
  import { DeadlineTimer, type TimerSnapshot } from '../../../../../../utils/deadline-timer'
  import { presentationFromRoute, quizPath } from '../../../../../../utils/quiz-routes'
  import {
    markQuestionAudioFailed,
    questionAudioUrl,
    questionFallbackText,
    questionText,
  } from '../../../../../../utils/quiz-audio'
  import { getQuestionDuration } from '../../../../../../utils/quiz-validation'
  import { renderQuizHtml } from '../../../../../../utils/render-quiz-html'
  import type { NavigationAction } from '../../../../../../utils/session-navigation'

  const props = defineProps<{ quiz: Quiz }>()
  const emit = defineEmits<{ presentationAction: [action: NavigationAction]; presentationExit: [] }>()
  const route = useRoute()
  const state = computed(() =>
    presentationFromRoute(props.quiz, route.params.round, route.params.mode, route.params.position)
  )
  const indexedQuestion = computed(() => {
    const current = state.value
    if (!current) return undefined
    const round = props.quiz.rounds[current.roundIndex]
    const question = round?.questions[current.questionIndex]
    return round && question
      ? { question, round, index: `${current.roundIndex + 1}.${current.questionIndex + 1}` }
      : undefined
  })
  const displayedQuestionText = computed(() => {
    const question = indexedQuestion.value?.question
    if (!question) return ''
    return state.value?.screen === 'answer'
      ? questionFallbackText(question)
      : questionText(props.quiz.id, question)
  })
  const remainingMs = ref(0)
  const durationMs = ref(0)
  const timerPaused = ref(false)
  const timerExpired = ref(false)
  const audioWaiting = ref(false)
  let audio: HTMLAudioElement | undefined
  let audioGeneration = 0
  let audioPlayAttempt = 0
  let audioRepeatTimeout: ReturnType<typeof setTimeout> | undefined
  let audioRepeatRemainingMs: number | undefined
  let audioRepeatDeadline = 0
  const timer = new DeadlineTimer()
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
      current?.screen === 'question' &&
      current.questionIndex === (props.quiz.rounds[current.roundIndex]?.questions.length ?? 0) - 1
    )
  })
  const nextActionLabel = computed(() => {
    if (audioWaiting.value) return 'Spustit zvuk a odpočítávání'
    if (state.value?.screen === 'question') return isLastQuestion.value ? 'Dokončit otázky' : 'Další otázka'
    if (state.value?.screen === 'transition') return 'Konec otázek'
    return 'Další odpověď'
  })
  const canGoPrevious = computed(() => state.value?.screen === 'transition' || (state.value?.questionIndex ?? 0) > 0)

  function applyTimerSnapshot(snapshot: TimerSnapshot) {
    remainingMs.value = snapshot.remainingMs
    durationMs.value = snapshot.durationMs
    timerPaused.value = snapshot.paused
  }

  function stopAudio() {
    audioGeneration += 1
    audioPlayAttempt += 1
    if (audioRepeatTimeout !== undefined) clearTimeout(audioRepeatTimeout)
    audioRepeatTimeout = undefined
    audioRepeatRemainingMs = undefined
    if (audio) {
      audio.onended = null
      audio.pause()
      audio.removeAttribute('src')
      audio.load()
      audio = undefined
    }
  }

  function startTimer() {
    timer.start(
      durationMs.value,
      () => {
        remainingMs.value = 0
        timerPaused.value = false
        timerExpired.value = true
        stopAudio()
      },
      applyTimerSnapshot
    )
  }

  function playAudio() {
    const currentAudio = audio
    if (!currentAudio) return
    const generation = audioGeneration
    const attempt = ++audioPlayAttempt
    const question = indexedQuestion.value?.question
    const quizId = props.quiz.id
    const fail = () => {
      if (generation !== audioGeneration || !question) return
      markQuestionAudioFailed(quizId, question)
      stopAudio()
    }
    currentAudio.onerror = fail
    void currentAudio.play().catch(() => {
      if (attempt === audioPlayAttempt) fail()
    })
  }

  function scheduleAudioRepeat() {
    if (audioRepeatRemainingMs === undefined) return
    audioRepeatDeadline = Date.now() + audioRepeatRemainingMs
    audioRepeatTimeout = setTimeout(() => {
      audioRepeatTimeout = undefined
      audioRepeatRemainingMs = undefined
      if (!audio || timer.snapshot().remainingMs <= 0) return
      audio.currentTime = 0
      playAudio()
    }, audioRepeatRemainingMs)
  }

  watch(
    () => [props.quiz.id, state.value?.screen, state.value?.roundIndex, state.value?.questionIndex] as const,
    () => {
      timer.cancel()
      stopAudio()
      remainingMs.value = 0
      durationMs.value = 0
      timerPaused.value = false
      timerExpired.value = false
      audioWaiting.value = false
      if (state.value?.screen !== 'question' || !indexedQuestion.value) return
      durationMs.value = getQuestionDuration(props.quiz, indexedQuestion.value.question) * 1000
      remainingMs.value = durationMs.value
      audioWaiting.value = Boolean(questionAudioUrl(props.quiz.id, indexedQuestion.value.question))
      if (!audioWaiting.value) startTimer()
    },
    { immediate: true }
  )

  function dispatch(action: NavigationAction) {
    if (action === 'next' && audioWaiting.value && indexedQuestion.value) {
      const url = questionAudioUrl(props.quiz.id, indexedQuestion.value.question)
      audioWaiting.value = false
      if (url) {
        audio = new Audio(url)
        audio.onended = () => {
          audioRepeatRemainingMs = 1000
          if (!timer.snapshot().paused) scheduleAudioRepeat()
        }
        playAudio()
      }
      startTimer()
      return
    }
    if (state.value) emit('presentationAction', action)
  }

  function returnToGrid() {
    emit('presentationExit')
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
    if (!state.value || event.defaultPrevented) return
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
    if (state.value?.screen !== 'question') return
    if (timer.snapshot().paused) {
      timer.resume()
      if (audioRepeatRemainingMs !== undefined) scheduleAudioRepeat()
      else playAudio()
    } else {
      timer.pause()
      audioPlayAttempt += 1
      if (audioRepeatTimeout !== undefined) {
        clearTimeout(audioRepeatTimeout)
        audioRepeatTimeout = undefined
        audioRepeatRemainingMs = Math.max(0, audioRepeatDeadline - Date.now())
      }
      audio?.pause()
    }
  }

  onMounted(() => document.addEventListener('keydown', onKeyboard))
  onBeforeUnmount(() => {
    timer.cancel()
    stopAudio()
    document.removeEventListener('keydown', onKeyboard)
  })
</script>

<template lang="pug">
template(v-if="state")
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
            v-html="renderQuizHtml(displayedQuestionText)"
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
        v-if="state.screen === 'question' && !timerExpired && !audioWaiting",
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
  p.sr-only(v-if="timerExpired", role="status") Čas vypršel
QuizRouteError(v-else, message="Tato pozice v kvízu neexistuje.", :overview="quizPath(quiz.id)")
</template>
