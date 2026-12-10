<script setup lang="ts">
  import { computed } from 'vue'
  import type { Quiz } from '../../../../../types/quiz'
  import { quizPath, roundIndexFromRoute } from '../../../../../utils/quiz-routes'

  const props = defineProps<{ quiz: Quiz }>()
  const route = useRoute()
  const roundIndex = computed(() => roundIndexFromRoute(route.params.round, props.quiz))
  const round = computed(() => (roundIndex.value === undefined ? undefined : props.quiz.rounds[roundIndex.value]))
</script>

<template lang="pug">
RoundAnswerReview(
  v-if="round && roundIndex !== undefined",
  :round="round",
  :round-index="roundIndex"
)
QuizRouteError(v-else, message="Toto kolo v kvízu neexistuje.", :overview="quizPath(quiz.id)")
</template>
