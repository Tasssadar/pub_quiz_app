import { expect, test } from '@playwright/test'

test.beforeEach(async ({ page }) => {
  await page.goto('/')
  await page.evaluate(() => localStorage.clear())
  await page.reload()
})

test('host can start questions, hide and advance, then show answers from the category grid', async ({ page }) => {
  await page.getByRole('button', { name: 'Otázky' }).first().click()
  await expect(page.getByRole('heading', { name: /Jak se jmenuje Popelčin kůň/ })).toBeVisible()
  await expect(page.locator('.timer-value')).toHaveText('01:00')

  await page.getByRole('button', { name: 'Skrýt otázku' }).click()
  await expect(page.getByText('Pokračujte na další otázku.')).toBeVisible()
  await page.getByRole('button', { name: 'Další otázka' }).click()
  await expect(page.getByRole('heading', { name: /Za koho se král Miroslav/ })).toBeVisible()
  await page.getByRole('button', { name: 'Přehled kol' }).click()

  await page.getByRole('button', { name: 'Odpovědi' }).first().click()
  await expect(page.getByText('Jurášek')).toBeVisible()
  for (let index = 0; index < 11; index += 1) {
    await page.getByRole('button', { name: 'Další odpověď' }).click()
  }
  await expect(page.getByRole('heading', { name: 'Vyberte si kolo' })).toBeVisible()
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
