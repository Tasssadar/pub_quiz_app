<script setup lang="ts">
  import { ref, watch } from 'vue'
  import { quizPath } from '../utils/quiz-routes'

  const route = useRoute()
  const router = useRouter()
  const { entries, warnings, rememberQuiz } = useQuizCatalog()
  const queryError = ref<string>()

  watch(
    () => route.query.q,
    async quizId => {
      queryError.value = undefined
      if (quizId === undefined) return
      if (typeof quizId !== 'string') {
        queryError.value = 'Odkaz neobsahuje jedno platné ID kvízu.'
        return
      }
      if (!entries.value.some(entry => entry.quiz.id === quizId)) {
        queryError.value = `Kvíz „${quizId}“ není v tomto prohlížeči dostupný.`
        return
      }
      rememberQuiz(quizId)
      await router.replace(quizPath(quizId))
    },
    { immediate: true }
  )
</script>

<template lang="pug">
section.home(aria-labelledby="home-title")
  .home-intro
    div
      p.eyebrow Pub kvíz
      h1#home-title.view-heading.home-title Vyberte kvíz
      p.home-description Otevřete odkaz na kvíz nebo nahrajte jeho YAML soubor.

  QuizCatalogControls

  p.status-message.error(v-if="queryError", role="alert") {{ queryError }}
  p.status-message.warning(v-for="(warning, index) in warnings", :key="`warning-${index}`", role="status") {{ warning }}
</template>
