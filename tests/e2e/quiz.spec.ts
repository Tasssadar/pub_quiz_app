import { expect, test, type Page } from '@playwright/test'

async function expectAnswerCardsToFit(page: Page) {
  const errors = await page.locator('.print-panel:not(.blank-panel)').evaluateAll(panels => {
    const problems: string[] = []
    const pixelsPerMm = 96 / 25.4
    for (const panel of panels) {
      const content = panel.querySelector('.card-columns')!.getBoundingClientRect()
      const panelBox = panel.getBoundingClientRect()
      const sheetLabel = panel.querySelector('.sheet-label')?.getBoundingClientRect()
      const header = panel.querySelector('.card-header')!.getBoundingClientRect()
      for (const item of panel.querySelectorAll('.card-quiz-title, .card-team')) {
        const itemBox = item.getBoundingClientRect()
        if (itemBox.bottom > header.bottom + 0.1) problems.push('header overflow')
        if (sheetLabel && itemBox.right > sheetLabel.left && itemBox.bottom > sheetLabel.top) {
          problems.push('header label overlap')
        }
      }
      const rows = [...panel.querySelectorAll('.answer-row')]
      const firstHeight = rows[0]?.getBoundingClientRect().height ?? 0
      for (const row of rows) {
        const box = row.getBoundingClientRect()
        const number = row.querySelector<HTMLElement>('.answer-row-label')!
        const answer = row.querySelector('.answer-row-cell')!.getBoundingClientRect()
        const style = getComputedStyle(row)
        if (box.height < 8.5 * pixelsPerMm - 0.1 || Math.abs(box.height - firstHeight) > 0.1) {
          problems.push('row height')
        }
        if (box.bottom > content.bottom + 0.1 || box.right > content.right + 0.1) problems.push('row outside content')
        if (box.bottom > panelBox.bottom - 8 * pixelsPerMm + 0.1) problems.push('row outside printable area')
        if (
          sheetLabel &&
          box.left < sheetLabel.right &&
          box.right > sheetLabel.left &&
          box.top < sheetLabel.bottom &&
          box.bottom > sheetLabel.top
        )
          problems.push('sheet label overlap')
        if (answer.width < 40 * pixelsPerMm - 0.1) problems.push('answer too narrow')
        if (number.scrollWidth > number.clientWidth) problems.push('number clipped')
        if (style.borderBottomStyle !== 'solid' || getComputedStyle(number).borderRightStyle !== 'solid') {
          problems.push('missing cell borders')
        }
      }
      for (const round of panel.querySelectorAll('.card-round')) {
        const heading = round.querySelector('.card-category')!.getBoundingClientRect()
        const table = round.querySelector('.answer-table')!.getBoundingClientRect()
        if (heading.bottom > table.top + 0.1) problems.push('heading overlaps table')
        if (getComputedStyle(round.querySelector('.answer-row')!).borderTopStyle !== 'solid') {
          problems.push('missing table top border')
        }
      }
    }
    return problems
  })
  expect(errors).toEqual([])
}

test.beforeEach(async ({ page }) => {
  await page.goto('/')
  await page.evaluate(() => localStorage.clear())
  await page.reload()
})

test('host can advance through questions and return from the final answer', async ({ page }) => {
  await page.getByRole('button', { name: 'Otázky' }).first().click()
  await expect(page.getByRole('heading', { name: /Jak se jmenuje Popelčin kůň/ })).toBeVisible()
  await expect(page.locator('.timer-value')).toHaveText('01:00')

  await page.getByRole('button', { name: 'Další otázka' }).click()
  await expect(page.getByRole('heading', { name: /Za koho se král Miroslav/ })).toBeVisible()
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
  await page.keyboard.press('ArrowRight')
  await expect(page.getByRole('heading', { name: /Jak se jmenuje mladý čert/ })).toBeVisible()
  await page.locator('.slide').click()
  await expect(page.getByRole('heading', { name: /Kterou surovinu považuje Maruška/ })).toBeVisible()
  await page.getByRole('button', { name: 'Přehled kol' }).click()

  await page.getByRole('button', { name: 'Odpovědi' }).first().click()
  await expect(page.getByText('Jurášek')).toBeVisible()
  for (let index = 0; index < 11; index += 1) {
    await page.getByRole('button', { name: 'Další odpověď' }).click()
  }
  const finalAnswer = await page.locator('.answer-text').textContent()
  await expect(page.locator('.answer-text')).toBeVisible()
  await page.getByRole('button', { name: 'Další odpověď' }).click()
  await expect(page.locator('.answer-text')).toHaveText(finalAnswer ?? '')
  await expect(page.getByRole('heading', { name: 'Vyberte si kolo' })).toBeHidden()
  await page.getByRole('button', { name: 'Předchozí' }).click()
  await expect(page.locator('.answer-text')).not.toHaveText(finalAnswer ?? '')
})

test('round review lists every indexed question and answer and returns to the grid', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.getByRole('button', { name: 'Otázky + odpovědi' }).nth(1).click()

  await expect(page.getByRole('button', { name: 'Přehled kol' })).toBeVisible()
  const entries = page.locator('.review-entry')
  await expect(entries).toHaveCount(11)
  await expect(entries.nth(0).locator('.review-number')).toHaveText('2.1')
  await expect(entries.nth(0).locator('.review-answer')).toHaveText('Jablko.')
  await expect(entries.nth(0).locator('.review-detail')).toContainText('Jaký plod spadne na zem')
  await expect(entries.nth(8).locator('.review-question')).toContainText('Uzná se hrnčíř.')
  await expect(entries.nth(8).locator(':scope > *')).toHaveClass([
    'review-number',
    'review-answer',
    'review-question',
    'review-separator',
    'review-detail',
  ])
  await expect(entries.nth(10).locator('.review-number')).toHaveText('2.11')
  await expect(entries.nth(10).locator('.review-question')).toContainText('Česká televize')
  await expect(page.locator('.review-label, .review-title, .review-toolbar')).toHaveCount(0)
  expect(await page.evaluate(() => document.documentElement.scrollHeight)).toBeLessThanOrEqual(900)
  const positions = await entries.evaluateAll(nodes =>
    nodes.map(node => {
      const { left, top } = node.getBoundingClientRect()
      return { left, top }
    })
  )
  expect(positions[1]?.top).toBeGreaterThan(positions[0]?.top ?? 0)
  expect(positions[1]?.left).toBeCloseTo(positions[0]?.left ?? 0, 0)
  expect(positions.some(position => position.left > (positions[0]?.left ?? 0))).toBe(true)

  await page.setViewportSize({ width: 390, height: 844 })
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)

  const session = await page.evaluate(() => JSON.parse(localStorage.getItem('pub-quiz.session.v1') ?? 'null'))
  expect(session).toMatchObject({ screen: 'grid' })
  await page.getByRole('button', { name: 'Přehled kol' }).click()
  await expect(page.getByRole('heading', { name: 'Vyberte si kolo' })).toBeVisible()
})

test('next at the end of questions stays on the transition and previous returns to the last question', async ({
  page,
}) => {
  await page.getByRole('button', { name: 'Otázky' }).first().click()
  for (let index = 0; index < 10; index += 1) {
    await page.getByRole('button', { name: 'Další otázka' }).click()
  }
  await expect(page.locator('.question-number')).toHaveText('Otázka 1.11')
  await page.getByRole('button', { name: 'Dokončit otázky' }).click()
  await expect(page.getByRole('heading', { name: 'Kolo otázek je u konce' })).toBeVisible()

  await page.getByRole('button', { name: 'Konec otázek' }).click()
  await expect(page.getByRole('heading', { name: 'Kolo otázek je u konce' })).toBeVisible()
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
  await page.keyboard.press('ArrowRight')
  await expect(page.getByRole('heading', { name: 'Kolo otázek je u konce' })).toBeVisible()
  await page.locator('.transition-view').click()
  await expect(page.getByRole('heading', { name: 'Kolo otázek je u konce' })).toBeVisible()

  await page.getByRole('button', { name: 'Předchozí' }).click()
  await expect(page.locator('.question-number')).toHaveText('Otázka 1.11')
})

test('timer expiry leaves the question visible at zero and announces the timeout', async ({ page }) => {
  await page.clock.install()
  await page.reload()
  await page.getByRole('button', { name: 'Otázky' }).first().click()

  await page.clock.fastForward(60_100)

  await expect(page.locator('.timer-value')).toHaveText('00:00')
  await expect(page.locator('.timer-value')).toHaveClass(/timer-expired/)
  await expect(page.locator('.timer-value')).toHaveCSS('animation-name', 'timer-blink')
  await expect(page.getByRole('heading', { name: /Jak se jmenuje Popelčin kůň/ })).toBeVisible()
  await expect(page.getByRole('status')).toHaveText('Čas vypršel')
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await expect(page.locator('.timer-value')).toHaveCSS('animation-name', 'none')
  await page.getByRole('button', { name: 'Další otázka' }).click()
  await expect(page.getByRole('heading', { name: /Za koho se král Miroslav/ })).toBeVisible()
})

test('legacy hidden sessions resume at the following question and are rewritten', async ({ page }) => {
  await page.evaluate(() => {
    localStorage.setItem(
      'pub-quiz.session.v1',
      JSON.stringify({
        quizId: 'czech-fairytales',
        screen: 'hidden',
        roundIndex: 0,
        questionIndex: 0,
        hiddenReason: 'expired',
      })
    )
  })
  await page.reload()

  await expect(page.getByRole('heading', { name: /Za koho se král Miroslav/ })).toBeVisible()
  const session = await page.evaluate(() => JSON.parse(localStorage.getItem('pub-quiz.session.v1') ?? 'null'))
  expect(session).toMatchObject({ screen: 'question', roundIndex: 0, questionIndex: 1 })
})

test('category and print layouts remain usable on a narrow viewport', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/')
  await page.evaluate(() => localStorage.clear())
  await page.reload()

  await expect(page.locator('.card')).toHaveCount(6)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
  await page.getByRole('button', { name: 'Otázky' }).first().click()
  await expect(page.getByRole('heading', { name: /Jak se jmenuje Popelčin kůň/ })).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)

  await page.getByRole('button', { name: 'Přehled kol' }).click()
  await page.getByRole('button', { name: 'Tisk odpovědních archů' }).click()
  await expect(page.locator('.print-page')).toHaveCount(2)
  await expect(page.locator('.answer-row')).toHaveCount(132)
  await expect(page.locator('.card-category').first()).toHaveText('1. Česká pohádková klasika')
  await expect(page.locator('.print-preview')).not.toContainText('Tipovačka')
  const bottomMargins = await page.locator('.print-panel:not(.blank-panel)').evaluateAll(panels =>
    panels.map(panel => {
      const bottom = Math.max(
        ...[...panel.querySelectorAll('.answer-row')].map(row => row.getBoundingClientRect().bottom)
      )
      return ((panel.getBoundingClientRect().bottom - bottom) * 25.4) / 96
    })
  )
  expect(bottomMargins.every(margin => margin >= 8.2 && margin < 8.6)).toBe(true)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
  await page.emulateMedia({ media: 'print' })
  await expect(page.locator('#print-title')).toBeHidden()
  await expectAnswerCardsToFit(page)
})

test('answer cards fit long headings and continued rounds across multiple sheets', async ({ page }) => {
  const questions = Array.from({ length: 24 }, (_, index) =>
    [
      `      - type: ${index === 23 ? 'guess' : 'regular'}`,
      `        question: Otázka ${index + 1}`,
      '        answer: Odpověď',
    ].join('\n')
  ).join('\n')
  const rounds = Array.from(
    { length: 6 },
    (_, index) =>
      `  - title: Dlouhý název kategorie číslo ${index + 1} s mnoha slovy pro zalomení\n    questions:\n${questions}`
  ).join('\n')
  const yaml = `schema_version: 1\nid: long-print-test\ntitle: Dlouhý název kvízu pro kontrolu záhlaví a zalomení\ndefault_duration_seconds: 60\nrounds:\n${rounds}\n`
  await page
    .locator('#yaml-file')
    .setInputFiles({ name: 'long.yaml', mimeType: 'text/yaml', buffer: Buffer.from(yaml) })
  await page.getByRole('button', { name: 'Tisk odpovědních archů' }).click()
  await expect(page.locator('.answer-row')).toHaveCount(288)
  expect(await page.locator('.print-page').count()).toBeGreaterThan(2)
  await expect(page.locator('.card-category-continuation').first()).toBeVisible()
  const headings = await page.locator('.card-round').evaluateAll(rounds =>
    rounds.map(round => ({
      heading: round.querySelector('.card-category')!.textContent!.trim(),
      number: round.querySelector('.answer-row-label')!.textContent!.trim().split('.')[0],
    }))
  )
  for (const { heading, number } of headings) expect(heading.startsWith(`${number}. `)).toBe(true)
  await expect(page.locator('.print-preview')).not.toContainText('Tipovačka')
  const labels = await page.locator('.answer-row-label').allTextContents()
  for (let round = 1; round <= 6; round += 1) {
    for (let question = 1; question <= 24; question += 1) {
      expect(labels.filter(label => label.trim() === `${round}.${question}`)).toHaveLength(2)
    }
  }
  await page.emulateMedia({ media: 'print' })
  await expectAnswerCardsToFit(page)
})
