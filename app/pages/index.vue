<script setup lang="ts">
  import { bundledQuizzes } from '../utils/bundled-quizzes'
  import { quizPath } from '../utils/quiz-routes'

  const defaultQuiz = bundledQuizzes[0]?.quiz
  if (!defaultQuiz) throw new Error('At least one bundled quiz is required.')
  await navigateTo(quizPath(defaultQuiz.id), { replace: true })
</script>

<template lang="pug">
div
</template>
