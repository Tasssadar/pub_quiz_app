import type { Quiz } from '../types/quiz'
import { getIndexedQuestions } from './quiz-validation'

export interface AnswerCardRow {
  index: string
}

export interface AnswerCardCategory {
  roundIndex: number
  title: string
  continuation: boolean
  rows: AnswerCardRow[]
}

export interface AnswerCardColumn {
  categories: AnswerCardCategory[]
}

export interface AnswerCardSide {
  columns: AnswerCardColumn[]
  rowHeightMm: number
}

export interface AnswerCardPage {
  sheet: number
  side: 'front' | 'back'
  cardSide: AnswerCardSide
}

export interface AnswerCardLayout {
  columnsPerSide: number
  columnWidthMm: number
  labelWidthMm: number
  answerWidthMm: number
  headerHeightMm: number
  contentHeightMm: number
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
  minimumAnswerWidthMm?: number
  headingHeightMm?: (roundIndex: number, continuation: boolean) => number
  titleHeightMm?: number
}

export class AnswerCardLayoutError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'AnswerCardLayoutError'
  }
}

export function getAnswerCardColumns(metrics: AnswerCardMetrics = {}) {
  const panelWidth = metrics.panelWidthMm ?? 202
  const columnGap = metrics.columnGapMm ?? 0
  const labelWidthMm = metrics.labelWidthMm ?? 8
  const minimumAnswerWidth = metrics.minimumAnswerWidthMm ?? 40

  for (let columnsPerSide = 3; columnsPerSide >= 1; columnsPerSide -= 1) {
    const columnWidthMm = (panelWidth - columnGap * (columnsPerSide - 1)) / columnsPerSide
    const answerWidthMm = columnWidthMm - labelWidthMm - 0.6
    if (answerWidthMm >= minimumAnswerWidth) {
      return { columnsPerSide, columnWidthMm, labelWidthMm, answerWidthMm }
    }
  }
  throw new AnswerCardLayoutError('Pro popisek otázky a místo na odpověď není dost místa.')
}

export function paginateAnswerCards(quiz: Quiz, metrics: AnswerCardMetrics = {}): AnswerCardLayout {
  const panelHeight = metrics.panelHeightMm ?? 140.5
  const titleHeight = metrics.titleHeightMm ?? 9
  const headerHeightMm = metrics.headerHeightMm ?? Math.max(12, titleHeight + 3)
  const contentHeightMm = metrics.contentHeightMm ?? panelHeight - headerHeightMm - 4.3
  const rowHeight = metrics.rowHeightMm ?? 8.5
  const headingHeight = metrics.headingHeightMm ?? (() => 10)
  const categoryGap = 2
  const columns = getAnswerCardColumns(metrics)

  if (titleHeight > headerHeightMm - 3 || (!metrics.headerHeightMm && headerHeightMm > 22.5)) {
    throw new AnswerCardLayoutError('Název kvízu se nevejde do záhlaví odpovědního archu.')
  }

  const sides: AnswerCardSide[] = []
  let currentSide: AnswerCardSide = { columns: [], rowHeightMm: 0 }
  let currentColumn: AnswerCardColumn | undefined
  let usedHeight = 0

  const beginSide = () => {
    currentSide = { columns: [], rowHeightMm: 0 }
    sides.push(currentSide)
    currentColumn = undefined
  }
  const beginColumn = () => {
    if (!currentSide.columns.length || currentSide.columns.length >= columns.columnsPerSide) beginSide()
    currentColumn = { categories: [] }
    currentSide.columns.push(currentColumn)
    usedHeight = 0
  }
  const ensureColumn = () => {
    if (!currentColumn) beginColumn()
    return currentColumn!
  }
  const gapBefore = (column: AnswerCardColumn) => (column.categories.length ? categoryGap : 0)
  const rows = getIndexedQuestions(quiz)

  for (let roundIndex = 0; roundIndex < quiz.rounds.length; roundIndex += 1) {
    const round = quiz.rounds[roundIndex]
    if (!round) continue
    const categoryRows = rows.filter(item => item.roundIndex === roundIndex).map(item => ({ index: item.index }))
    const wholeHeight = headingHeight(roundIndex, false) + categoryRows.length * rowHeight

    if (wholeHeight <= contentHeightMm) {
      let column = ensureColumn()
      if (contentHeightMm - usedHeight - gapBefore(column) < wholeHeight) {
        beginColumn()
        column = currentColumn!
      }
      usedHeight += gapBefore(column) + wholeHeight
      column.categories.push({ roundIndex, title: round.title, continuation: false, rows: categoryRows })
      continue
    }

    let offset = 0
    while (offset < categoryRows.length) {
      let column = ensureColumn()
      const continuation = offset > 0
      const titleHeight = headingHeight(roundIndex, continuation)
      let available = contentHeightMm - usedHeight - gapBefore(column)
      if (available < titleHeight + rowHeight && column.categories.length) {
        beginColumn()
        column = currentColumn!
        available = contentHeightMm
      }
      if (available < titleHeight + rowHeight) {
        throw new AnswerCardLayoutError(`Kolo ${roundIndex + 1} se nevejde do nového sloupce ani s jednou odpovědí.`)
      }
      const count = Math.min(categoryRows.length - offset, Math.floor((available - titleHeight) / rowHeight))
      usedHeight += gapBefore(column) + titleHeight + count * rowHeight
      column.categories.push({
        roundIndex,
        title: round.title,
        continuation,
        rows: categoryRows.slice(offset, offset + count),
      })
      offset += count
      if (offset < categoryRows.length) beginColumn()
    }
  }

  for (const side of sides) {
    const heights = side.columns.map(column => {
      const headings = column.categories.reduce(
        (sum, category) => sum + headingHeight(category.roundIndex, category.continuation),
        (column.categories.length - 1) * categoryGap
      )
      const rowCount = column.categories.reduce((sum, category) => sum + category.rows.length, 0)
      return (contentHeightMm - headings) / rowCount
    })
    side.rowHeightMm = Math.floor((Math.min(...heights) + 1e-9) * 100) / 100
  }

  if (!sides.length) sides.push({ columns: [], rowHeightMm: 0 })
  if (sides.length % 2 === 1) sides.push({ columns: [], rowHeightMm: 0 })
  const pages = sides.map((cardSide, index) => ({
    sheet: Math.floor(index / 2) + 1,
    side: index % 2 === 0 ? ('front' as const) : ('back' as const),
    cardSide,
  }))

  return { ...columns, headerHeightMm, contentHeightMm, sides, pages }
}
