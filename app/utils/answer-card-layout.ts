import type { Quiz, QuestionType } from '../types/quiz'
import { getIndexedQuestions } from './quiz-validation'

export interface AnswerCardRow {
  index: string
  type: QuestionType
}

export interface AnswerCardCategory {
  title: string
  continuation: boolean
  rows: AnswerCardRow[]
}

export interface AnswerCardColumn {
  categories: AnswerCardCategory[]
}

export interface AnswerCardSide {
  columns: AnswerCardColumn[]
}

export interface AnswerCardPage {
  sheet: number
  side: 'front' | 'back'
  cardSide?: AnswerCardSide
}

export interface AnswerCardLayout {
  columnsPerSide: number
  columnWidthMm: number
  labelWidthMm: number
  answerLineWidthMm: number
  sides: AnswerCardSide[]
  pages: AnswerCardPage[]
}

export interface AnswerCardMetrics {
  panelWidthMm?: number
  panelHeightMm?: number
  headerHeightMm?: number
  contentHeightMm?: number
  columnGapMm?: number
  rowHeightMm?: number
  labelWidthMm?: number
  labelGapMm?: number
  minimumAnswerLineWidthMm?: number
  headingHeightMm?: (roundIndex: number, continuation: boolean) => number
  titleHeightMm?: number
}

export class AnswerCardLayoutError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'AnswerCardLayoutError'
  }
}

export function paginateAnswerCards(quiz: Quiz, metrics: AnswerCardMetrics = {}): AnswerCardLayout {
  const panelWidth = metrics.panelWidthMm ?? 194
  const panelHeight = metrics.panelHeightMm ?? 132.5
  const headerHeight = metrics.headerHeightMm ?? 22.5
  const contentHeight = metrics.contentHeightMm ?? panelHeight - headerHeight - 2
  const columnGap = metrics.columnGapMm ?? 4
  const rowHeight = metrics.rowHeightMm ?? 7
  const labelWidth = metrics.labelWidthMm ?? 20
  const labelGap = metrics.labelGapMm ?? 2
  const minimumLine = metrics.minimumAnswerLineWidthMm ?? 40
  const headingHeight = metrics.headingHeightMm ?? (() => 10)
  const columnWidthFor = (count: number) => (panelWidth - columnGap * (count - 1)) / count

  if ((metrics.titleHeightMm ?? 12) > headerHeight - 3) {
    throw new AnswerCardLayoutError('Název kvízu se nevejde do záhlaví odpovědního archu.')
  }

  let columnsPerSide = 0
  for (let count = 3; count >= 1; count -= 1) {
    const width = columnWidthFor(count)
    if (width - labelWidth - labelGap >= minimumLine) {
      columnsPerSide = count
      break
    }
  }
  if (!columnsPerSide) {
    throw new AnswerCardLayoutError('Pro popisek otázky a řádek na odpověď není dost místa.')
  }

  const columnWidthMm = columnWidthFor(columnsPerSide)
  const answerLineWidthMm = columnWidthMm - labelWidth - labelGap
  const sides: AnswerCardSide[] = []
  let currentSide: AnswerCardSide = { columns: [] }
  let currentColumn: AnswerCardColumn | undefined
  let usedHeight = 0

  const beginSide = () => {
    currentSide = { columns: [] }
    sides.push(currentSide)
    currentColumn = undefined
  }
  const beginColumn = () => {
    if (!currentSide.columns.length || currentSide.columns.length >= columnsPerSide) beginSide()
    currentColumn = { categories: [] }
    currentSide.columns.push(currentColumn)
    usedHeight = 0
  }
  const ensureColumn = () => {
    if (!currentColumn || currentSide.columns.length >= columnsPerSide) beginColumn()
    return currentColumn!
  }
  const rows = getIndexedQuestions(quiz)

  for (let roundIndex = 0; roundIndex < quiz.rounds.length; roundIndex += 1) {
    const round = quiz.rounds[roundIndex]
    if (!round) continue
    const categoryRows = rows
      .filter(item => item.roundIndex === roundIndex)
      .map(item => ({ index: item.index, type: item.question.type }))
    const wholeHeight = headingHeight(roundIndex, false) + categoryRows.length * rowHeight

    if (wholeHeight <= contentHeight) {
      let column = ensureColumn()
      if (contentHeight - usedHeight < wholeHeight) {
        beginColumn()
        column = currentColumn!
      }
      column.categories.push({ title: round.title, continuation: false, rows: categoryRows })
      usedHeight += wholeHeight
      continue
    }

    let offset = 0
    while (offset < categoryRows.length) {
      let column = ensureColumn()
      const continued = offset > 0
      const titleHeight = headingHeight(roundIndex, continued)
      const available = contentHeight - usedHeight
      if (available < titleHeight + rowHeight) {
        beginColumn()
        column = currentColumn!
      }
      const freshTitleHeight = headingHeight(roundIndex, offset > 0)
      const freshAvailable = contentHeight - usedHeight
      if (freshAvailable < freshTitleHeight + rowHeight) {
        throw new AnswerCardLayoutError(`Kolo ${roundIndex + 1} se nevejde do nového sloupce ani s jednou odpovědí.`)
      }
      const count = Math.min(categoryRows.length - offset, Math.floor((freshAvailable - freshTitleHeight) / rowHeight))
      column.categories.push({
        title: round.title,
        continuation: offset > 0,
        rows: categoryRows.slice(offset, offset + count),
      })
      usedHeight += freshTitleHeight + count * rowHeight
      offset += count
      if (offset < categoryRows.length) beginColumn()
    }
  }

  if (!sides.length) sides.push({ columns: [] })
  if (sides.length % 2 === 1) sides.push({ columns: [] })
  const pages = sides.map((cardSide, index) => ({
    sheet: Math.floor(index / 2) + 1,
    side: index % 2 === 0 ? ('front' as const) : ('back' as const),
    cardSide,
  }))

  return { columnsPerSide, columnWidthMm, labelWidthMm: labelWidth, answerLineWidthMm, sides, pages }
}
