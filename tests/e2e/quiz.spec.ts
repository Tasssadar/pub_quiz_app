import { expect, test } from '@playwright/test'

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
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
  await page.emulateMedia({ media: 'print' })
  await expect(page.locator('#print-title')).toBeHidden()
})
