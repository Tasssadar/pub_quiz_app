<script setup lang="ts">
  import { nextTick, onMounted, ref, watch } from 'vue'
  import type { Quiz } from '../types/quiz'
  import {
    AnswerCardLayoutError,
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
    const headingHeights = new Map<string, number>()
    root.querySelectorAll<HTMLElement>('[data-measure-heading]').forEach(node => {
      const index = node.dataset.roundIndex ?? '0'
      const continued = node.dataset.continuation ?? 'false'
      headingHeights.set(`${index}:${continued}`, toMm(node.getBoundingClientRect().height) + 1.2)
    })
    let labelWidthMm = 20
    root.querySelectorAll<HTMLElement>('[data-measure-label]').forEach(node => {
      labelWidthMm = Math.max(labelWidthMm, toMm(node.getBoundingClientRect().width) + 1)
    })

    const metrics: AnswerCardMetrics = {
      labelWidthMm,
      titleHeightMm,
      headingHeightMm: (roundIndex, continuation) =>
        headingHeights.get(`${roundIndex}:${continuation}`) ?? headingHeights.get(`${roundIndex}:false`) ?? 10,
    }
    try {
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

<template>
  <section class="print-view" aria-labelledby="print-title">
    <div class="print-controls">
      <UButton type="button" color="neutral" variant="outline" class="button" @click="emit('back')"> Zpět </UButton>
      <UButton type="button" color="neutral" class="button button-primary" :disabled="!ready" @click="print">
        Tisknout
      </UButton>
    </div>
    <h1 id="print-title" class="view-heading">Tisk odpovědních archů</h1>
    <p class="print-instructions">
      Tiskněte na výšku, na papír A4, ve skutečné velikosti (100 %). Pro oboustranný tisk zvolte převracení po delší
      hraně a vypněte záhlaví a zápatí prohlížeče. Oboustranný tisk nastavuje prohlížeč a tiskárna; aplikace jej nemůže
      zapnout automaticky. Tiskárna musí tisknout až 8 mm od okraje. Pokud to neumí, uložte arch jako PDF a přizpůsobte
      jej tisknutelné ploše; změna měřítka zmenší karty i prostor pro psaní.
    </p>
    <p v-if="layoutError" class="print-error status-message error" role="alert">
      {{ layoutError }}
    </p>
    <p v-else-if="!ready" class="print-instructions" role="status">Připravuji tiskový náhled…</p>
    <div
      v-if="layout"
      class="print-preview"
      :style="{ '--print-columns': layout.columnsPerSide, '--answer-label-width': `${layout.labelWidthMm}mm` }"
    >
      <article
        v-for="page in layout.pages"
        :key="`${page.sheet}-${page.side}`"
        class="print-page"
        :aria-label="`Arch ${page.sheet}, ${page.side === 'front' ? 'přední' : 'zadní'} strana`"
      >
        <template v-for="panel in 2" :key="panel">
          <section
            class="print-panel"
            :class="{ 'blank-panel': !page.cardSide?.columns.length }"
            :aria-label="page.cardSide?.columns.length ? `Odpovědní karta ${panel}` : 'Prázdná strana'"
          >
            <template v-if="page.cardSide?.columns.length">
              <header class="card-header">
                <h2 class="card-quiz-title">
                  {{ quiz.title }}
                </h2>
                <div class="card-team"><span>Název týmu</span><span class="card-team-line" aria-hidden="true" /></div>
              </header>
              <div class="card-columns">
                <div v-for="(column, columnIndex) in page.cardSide.columns" :key="columnIndex" class="card-column">
                  <section
                    v-for="(category, categoryIndex) in column.categories"
                    :key="`${category.title}-${categoryIndex}`"
                  >
                    <h3 class="card-category">
                      {{ category.title
                      }}<span v-if="category.continuation" class="card-category-continuation"> pokračování</span>
                    </h3>
                    <div v-for="row in category.rows" :key="row.index" class="answer-row">
                      <span class="answer-row-label"
                        >{{ row.index }}<template v-if="row.type === 'guess'"> Tipovačka</template></span
                      >
                      <span class="answer-row-line" aria-hidden="true" />
                    </div>
                  </section>
                </div>
              </div>
              <span v-if="layout.pages.length > 2" class="sheet-label"
                >Arch {{ page.sheet }} · {{ page.side === 'front' ? 'přední' : 'zadní' }} strana</span
              >
            </template>
          </section>
          <div v-if="panel === 1" class="cut-line" aria-hidden="true" />
        </template>
      </article>
    </div>
    <div
      ref="measurer"
      class="measure-box"
      aria-hidden="true"
      :style="{ '--measure-column-width': `${(194 - 8) / 3}mm` }"
    >
      <div class="measure-card-title">
        {{ quiz.title }}
      </div>
      <div
        v-for="(round, roundIndex) in quiz.rounds"
        :key="`${roundIndex}-normal`"
        class="measure-category"
        data-measure-heading
        :data-round-index="roundIndex"
        data-continuation="false"
      >
        {{ round.title }}
      </div>
      <div
        v-for="(round, roundIndex) in quiz.rounds"
        :key="`${roundIndex}-continued`"
        class="measure-category"
        data-measure-heading
        :data-round-index="roundIndex"
        data-continuation="true"
      >
        {{ round.title }} pokračování
      </div>
      <span v-for="item in indexed()" :key="item.index" class="measure-row-label" data-measure-label
        >{{ item.index }}<template v-if="item.question.type === 'guess'"> Tipovačka</template></span
      >
    </div>
  </section>
</template>
