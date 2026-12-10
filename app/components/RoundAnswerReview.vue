<script setup lang="ts">
  import { computed } from 'vue'
  import type { QuizRound } from '../types/quiz'
  import { questionFallbackText } from '../utils/quiz-audio'

  const props = defineProps<{
    round: QuizRound
    roundIndex: number
  }>()

  const indexedQuestions = computed(() =>
    props.round.questions.map((question, questionIndex) => ({
      question,
      index: `${props.roundIndex + 1}.${questionIndex + 1}`,
      details: [question.answer_notes, question.source ? `Zdroj: ${question.source}` : undefined]
        .filter((detail): detail is string => Boolean(detail))
        .join('; '),
    }))
  )
</script>

<template lang="pug">
section.review-view(aria-label="Otázky a odpovědi")
  ol.review-list
    li.review-entry(v-for="item in indexedQuestions", :key="item.index")
      span.review-number {{ item.index }}
      //- eslint-disable vue/no-v-html
      strong.review-answer(v-html="renderQuizHtml(item.question.answer)")
      span.review-question(v-if="item.details") ({{ item.details }})
      span.review-separator
      //- eslint-enable vue/no-v-html
      span.review-detail(v-html="renderQuizHtml(questionFallbackText(item.question))")
</template>
