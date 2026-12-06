<script setup lang="ts">
  import { computed, onBeforeUnmount, onMounted, watch } from 'vue'
  import { isNavigationFailure, NavigationFailureType } from 'vue-router'
  import { bundledQuizzes } from '../../utils/bundled-quizzes'
  import { presentationFromRoute, presentationPath, quizPath } from '../../utils/quiz-routes'
  import { navigate, type NavigationAction } from '../../utils/session-navigation'

  const route = useRoute()
  const router = useRouter()
  const { entries, rememberQuiz } = useQuizCatalog()
  const quiz = computed(() => entries.value.find(entry => entry.quiz.id === route.params.quizId)?.quiz)
  watch(
    () => quiz.value?.id,
    quizId => {
      if (quizId) rememberQuiz(quizId)
    },
    { immediate: true }
  )
  const defaultQuiz = bundledQuizzes[0]?.quiz
  if (!defaultQuiz) throw new Error('At least one bundled quiz is required.')
  const defaultOverview = quizPath(defaultQuiz.id)
  const presentation = computed(() =>
    quiz.value
      ? presentationFromRoute(quiz.value, route.params.round, route.params.mode, route.params.position)
      : undefined
  )
  const round = computed(() =>
    quiz.value && presentation.value ? quiz.value.rounds[presentation.value.roundIndex] : undefined
  )
  const isReview = computed(() => route.name?.toString().endsWith('-review') && quiz.value)

  const actions: { action: NavigationAction; revision: number }[] = []
  let processing = false
  let active = true
  let exitPending = false
  let popPending = false
  let revision = 0
  let pendingPath: string | undefined
  const removeGuard = router.beforeEach(to => {
    if (to.fullPath !== pendingPath) revision += 1
  })
  const removeAfterEach = router.afterEach((_to, _from, failure) => {
    if (!failure || !isNavigationFailure(failure, NavigationFailureType.cancelled)) popPending = false
  })

  function onPopState() {
    revision += 1
    popPending = true
  }

  async function dispatch(action: NavigationAction) {
    if (exitPending || popPending) return
    actions.push({ action, revision })
    if (processing) return
    processing = true
    try {
      while (actions.length && active) {
        const nextAction = actions.shift()!
        if (nextAction.revision !== revision) continue
        const currentRoute = router.currentRoute.value
        const currentQuiz = quiz.value
        if (!currentQuiz || currentQuiz.id !== currentRoute.params.quizId) continue
        const current = presentationFromRoute(
          currentQuiz,
          currentRoute.params.round,
          currentRoute.params.mode,
          currentRoute.params.position
        )
        if (!current) continue
        const next = navigate(current, nextAction.action, currentQuiz)
        if (next === current) continue
        pendingPath = presentationPath(next)
        try {
          await router.push(pendingPath)
        } finally {
          pendingPath = undefined
        }
      }
    } finally {
      processing = false
    }
  }

  async function returnToGrid() {
    if (exitPending || !quiz.value) return
    exitPending = true
    revision += 1
    try {
      await router.push(quizPath(quiz.value.id))
    } finally {
      exitPending = false
    }
  }

  onMounted(() => window.addEventListener('popstate', onPopState))
  onBeforeUnmount(() => {
    active = false
    window.removeEventListener('popstate', onPopState)
    removeGuard()
    removeAfterEach()
  })
</script>

<template lang="pug">
.app-shell
  header.topbar
    .slide-header(v-if="presentation && round")
      p.slide-category {{ presentation.roundIndex + 1 }}. kolo · {{ round.title }}
      span.question-number Otázka {{ presentation.roundIndex + 1 }}.{{ presentation.questionIndex + 1 }}
    .brand(v-else)
      svg.brand-mark(viewBox="0 0 48 48", fill="none", aria-hidden="true")
        path(d="M24 3 45 24 24 45 3 24 24 3Z", stroke="currentColor", stroke-width="1.5")
        path(d="M24 9 39 24 24 39 9 24 24 9Z", stroke="currentColor")
        path(d="m17 29 7-15 7 15M19 25h10", stroke="currentColor", stroke-width="1.5")
      div
        span.brand-name Pub kvíz
        span.brand-caption České pohádky a filmy
    UButton.button(v-if="isReview && quiz", type="button", color="neutral", variant="outline", :to="quizPath(quiz.id)") Přehled kol
  main.content
    NuxtPage(v-if="quiz", :quiz="quiz", @presentation-action="dispatch", @presentation-exit="returnToGrid")
    QuizRouteError(
      v-else,
      message="Tento kvíz není v tomto prohlížeči dostupný. Pokud jde o nahraný kvíz, importujte jej znovu v přehledu kol.",
      :overview="defaultOverview"
    )
</template>
