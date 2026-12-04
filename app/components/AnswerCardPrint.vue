<script setup lang="ts">
  import { nextTick, onMounted, ref, watch } from 'vue'
  import type { Quiz } from '../types/quiz'
  import {
    AnswerCardLayoutError,
    getAnswerCardColumns,
    paginateAnswerCards,
    type AnswerCardLayout,
    type AnswerCardMetrics,
  } from '../utils/answer-card-layout'
  import { getIndexedQuestions } from '../utils/quiz-validation'

  const props = defineProps<{ quiz: Quiz }>()
  const emit = defineEmits<{ back: [] }>()

  const layout = ref<AnswerCardLayout>()
  const layoutError = ref('')
  const ready = ref(false)
  const measurer = ref<HTMLElement>()

  const indexed = () => getIndexedQuestions(props.quiz)

  async function buildLayout() {
    ready.value = false
    layoutError.value = ''
    layout.value = undefined
    await nextTick()
    if (document.fonts?.ready) await document.fonts.ready
    await nextTick()

    const root = measurer.value
    if (!root) return
    const toMm = (pixels: number) => (pixels * 25.4) / 96
    const title = root.querySelector<HTMLElement>('.measure-card-title')
    const titleHeightMm = title ? toMm(title.getBoundingClientRect().height) : 12
    let labelWidthMm = 8
    root.querySelectorAll<HTMLElement>('[data-measure-label]').forEach(node => {
      labelWidthMm = Math.max(labelWidthMm, toMm(node.getBoundingClientRect().width) + 2.5)
    })

    try {
      const { columnWidthMm } = getAnswerCardColumns({ labelWidthMm })
      root.style.setProperty('--measure-column-width', `${columnWidthMm}mm`)
      const headingHeights = new Map<string, number>()
      root.querySelectorAll<HTMLElement>('[data-measure-heading]').forEach(node => {
        const index = node.dataset.roundIndex ?? '0'
        const continued = node.dataset.continuation ?? 'false'
        headingHeights.set(`${index}:${continued}`, toMm(node.getBoundingClientRect().height) + 1.25)
      })
      const metrics: AnswerCardMetrics = {
        labelWidthMm,
        titleHeightMm: titleHeightMm + 0.05,
        headingHeightMm: (roundIndex, continuation) =>
          headingHeights.get(`${roundIndex}:${continuation}`) ?? headingHeights.get(`${roundIndex}:false`) ?? 10,
      }
      layout.value = paginateAnswerCards(props.quiz, metrics)
      ready.value = true
    } catch (error) {
      layoutError.value =
        error instanceof AnswerCardLayoutError
          ? error.message
          : 'Odpovědní arch nelze rozvrhnout. Zkraťte název nebo názvy kol.'
    }
  }

  function print() {
    window.print()
  }

  onMounted(buildLayout)
  watch(() => props.quiz.id, buildLayout)
</script>

<template lang="pug">
section.print-view(aria-labelledby="print-title")
  .print-controls
    UButton.button(type="button", color="neutral", variant="outline", @click="emit('back')") Zpět
    UButton.button.button-primary(type="button", color="neutral", :disabled="!ready", @click="print") Tisknout
  h1#print-title.view-heading Tisk odpovědních archů
  p.print-instructions Tiskněte na výšku, na papír A4, ve skutečné velikosti (100 %). Pro oboustranný tisk zvolte převracení po delší hraně a vypněte záhlaví a zápatí prohlížeče. Oboustranný tisk nastavuje prohlížeč a tiskárna; aplikace jej nemůže zapnout automaticky. Tiskárna musí tisknout až 4 mm od okraje. Pokud to neumí, uložte arch jako PDF a přizpůsobte jej tisknutelné ploše; změna měřítka zmenší karty i prostor pro psaní.
  p.print-error.status-message.error(v-if="layoutError", role="alert") {{ layoutError }}
  p.print-instructions(v-else-if="!ready", role="status") Připravuji tiskový náhled…
  .print-preview(
    v-if="layout",
    :style="{ '--print-columns': layout.columnsPerSide, '--answer-label-width': `${layout.labelWidthMm}mm`, '--card-header-height': `${layout.headerHeightMm}mm`, '--card-content-height': `${layout.contentHeightMm}mm` }"
  )
    article.print-page(
      v-for="page in layout.pages",
      :key="`${page.sheet}-${page.side}`",
      :aria-label="`Arch ${page.sheet}, ${page.side === 'front' ? 'přední' : 'zadní'} strana`"
    )
      template(v-for="panel in 2", :key="panel")
        section.print-panel(
          :class="{ 'blank-panel': !page.cardSide?.columns.length }",
          :style="{ '--answer-row-height': `${page.cardSide.rowHeightMm}mm` }",
          :aria-label="page.cardSide?.columns.length ? `Odpovědní karta ${panel}` : 'Prázdná strana'"
        )
          template(v-if="page.cardSide?.columns.length")
            header.card-header
              h2.card-quiz-title {{ quiz.title }}
              .card-team
                span Název týmu:
                span.card-team-line(aria-hidden="true")
              span.sheet-label(v-if="layout.pages.length > 2") Arch {{ page.sheet }} · {{ page.side === 'front' ? 'přední' : 'zadní' }} strana
            .card-columns
              .card-column(v-for="(column, columnIndex) in page.cardSide.columns", :key="columnIndex")
                section.card-round(
                  v-for="(category, categoryIndex) in column.categories",
                  :key="`${category.title}-${categoryIndex}`"
                )
                  h3.card-category
                    | {{ category.roundIndex + 1 }}. {{ category.title }}
                    span.card-category-continuation(v-if="category.continuation") {{ ' pokračování' }}
                  .answer-table
                    .answer-row(v-for="row in category.rows", :key="row.index")
                      b.answer-row-label {{ row.index }}
                      span.answer-row-cell(aria-hidden="true")
        .cut-line(v-if="panel === 1", aria-hidden="true")
  .measure-box(ref="measurer", aria-hidden="true", :style="{ '--measure-column-width': `${202 / 3}mm` }")
    .measure-card-title {{ quiz.title }}
    .measure-category(
      v-for="(round, roundIndex) in quiz.rounds",
      :key="`${roundIndex}-normal`",
      data-measure-heading,
      :data-round-index="roundIndex",
      data-continuation="false"
    ) {{ roundIndex + 1 }}. {{ round.title }}
    .measure-category(
      v-for="(round, roundIndex) in quiz.rounds",
      :key="`${roundIndex}-continued`",
      data-measure-heading,
      :data-round-index="roundIndex",
      data-continuation="true"
    )
      | {{ roundIndex + 1 }}. {{ round.title }}
      span.card-category-continuation {{ ' pokračování' }}
    span.measure-row-label(v-for="item in indexed()", :key="item.index", data-measure-label)
      | {{ item.index }}
</template>
