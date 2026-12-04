<script setup lang="ts">
  import type { Quiz } from '../../../types/quiz'
  import { quizPath } from '../../../utils/quiz-routes'

  defineProps<{ quiz: Quiz }>()
</script>

<template lang="pug">
AnswerCardPrint(:quiz="quiz", @back="navigateTo(quizPath(quiz.id))")
</template>
