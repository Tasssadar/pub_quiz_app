import { expect, test, type Page } from '@playwright/test'

async function holdNextNavigation(page: Page, path: string) {
  await page.evaluate(path => {
    const root = document.querySelector('#__nuxt') as HTMLElement & {
      __vue_app__: {
        config: {
          globalProperties: { $router: { beforeEach: (guard: (to: { path: string }) => Promise<void>) => void } }
        }
      }
    }
    const testWindow = window as Window & { releaseQuizNavigation?: () => void }
    let held = false
    root.__vue_app__.config.globalProperties.$router.beforeEach(async to => {
      if (to.path !== path || held) return
      held = true
      await new Promise<void>(resolve => (testWindow.releaseQuizNavigation = resolve))
    })
  }, path)
}

async function waitForHeldNavigation(page: Page) {
  await page.waitForFunction(
    () => typeof (window as Window & { releaseQuizNavigation?: () => void }).releaseQuizNavigation === 'function'
  )
}

async function releaseHeldNavigation(page: Page) {
  await page.evaluate(async () => {
    ;(window as Window & { releaseQuizNavigation: () => void }).releaseQuizNavigation()
    await new Promise(resolve => setTimeout(resolve, 0))
  })
}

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
  await page.goto('/?q=czech-fairytales')
})

const audioQuiz = `schema_version: 1
id: e2e-audio-test
title: Zvukový kvíz
default_duration_seconds: 3
rounds:
  - title: Zvuk
    questions:
      - type: regular
        question: Poslechněte si ukázku
        question_fallback: Záložní otázka
        audio: audio.mp3
        answer: Odpověď
      - type: regular
        question: Další otázka
        answer: Další odpověď
`

async function loadAudioQuiz(page: Page, source = audioQuiz) {
  await page.evaluate(
    source => localStorage.setItem('pub-quiz.uploads.v1', JSON.stringify({ 'e2e-audio-test': source })),
    source
  )
  await page.goto('/q/e2e-audio-test/r/1/q/1')
}

test('audio question starts on the next action, pauses with the timer, and stops at expiry', async ({ page }) => {
  await page.addInitScript(() => {
    const NativeAudio = window.Audio
    window.Audio = function (src?: string) {
      const audio = new NativeAudio(src)
      ;(window as Window & { testAudio: HTMLAudioElement }).testAudio = audio
      return audio
    } as typeof Audio
  })
  await page.clock.install()
  await loadAudioQuiz(page)
  await expect(page.getByRole('heading', { name: 'Poslechněte si ukázku' })).toBeVisible()
  await page.clock.fastForward(2000)
  await expect(page.locator('.timer-value')).toHaveText('00:03')
  await page.getByRole('button', { name: 'Spustit zvuk a odpočítávání' }).click()
  await expect
    .poll(() => page.evaluate(() => (window as Window & { testAudio: HTMLAudioElement }).testAudio.paused))
    .toBe(false)
  await page.getByRole('button', { name: 'Pozastavit odpočítávání' }).click()
  expect(await page.evaluate(() => (window as Window & { testAudio: HTMLAudioElement }).testAudio.paused)).toBe(true)
  await page.clock.fastForward(5000)
  await expect(page.locator('.timer-value')).toHaveText('00:03')
  await page.getByRole('button', { name: 'Pokračovat v odpočítávání' }).click()
  await page.clock.fastForward(3000)
  await expect(page.getByRole('status')).toHaveText('Čas vypršel')
  expect(await page.evaluate(() => (window as Window & { testAudio: HTMLAudioElement }).testAudio.paused)).toBe(true)
  await page.getByRole('button', { name: 'Další otázka' }).click()
  await expect(page.getByRole('heading', { name: 'Další otázka' })).toBeVisible()
})

test('audio repeats after a one-second gap that pauses with the timer', async ({ page }) => {
  await page.addInitScript(() => {
    const testWindow = window as Window & { testAudio: HTMLAudioElement; playCount: number }
    const NativeAudio = window.Audio
    testWindow.playCount = 0
    window.Audio = function (src?: string) {
      const audio = new NativeAudio(src)
      testWindow.testAudio = audio
      return audio
    } as typeof Audio
    HTMLMediaElement.prototype.play = () => {
      testWindow.playCount += 1
      return Promise.resolve()
    }
  })
  const startTime = new Date('2026-01-01T00:00:00Z')
  await page.clock.install({ time: startTime })
  await page.clock.pauseAt(startTime)
  await loadAudioQuiz(page)
  await page.getByRole('button', { name: 'Spustit zvuk a odpočítávání' }).click()
  await page.evaluate(() =>
    (window as Window & { testAudio: HTMLAudioElement }).testAudio.dispatchEvent(new Event('ended'))
  )
  await page.clock.fastForward(400)
  await page.getByRole('button', { name: 'Pozastavit odpočítávání' }).click()
  await page.clock.fastForward(3000)
  expect(await page.evaluate(() => (window as Window & { playCount: number }).playCount)).toBe(1)
  await page.getByRole('button', { name: 'Pokračovat v odpočítávání' }).click()
  await page.clock.fastForward(599)
  expect(await page.evaluate(() => (window as Window & { playCount: number }).playCount)).toBe(1)
  await page.clock.fastForward(1)
  expect(await page.evaluate(() => (window as Window & { playCount: number }).playCount)).toBe(2)

  await page.clock.fastForward(1400)
  await page.evaluate(() =>
    (window as Window & { testAudio: HTMLAudioElement }).testAudio.dispatchEvent(new Event('ended'))
  )
  await page.clock.fastForward(1000)
  await expect(page.getByRole('status')).toHaveText('Čas vypršel')
  expect(await page.evaluate(() => (window as Window & { playCount: number }).playCount)).toBe(2)
})

test('missing audio uses fallback on questions, answers and reviews', async ({ page }) => {
  await page.clock.install()
  await loadAudioQuiz(page, audioQuiz.replace('audio: audio.mp3', 'audio: missing.mp3'))
  await expect(page.getByRole('heading', { name: 'Záložní otázka' })).toBeVisible()
  await page.clock.fastForward(1000)
  await expect(page.locator('.timer-value')).toHaveText('00:02')
  await page.goto('/q/e2e-audio-test/r/1/a/1')
  await expect(page.getByRole('heading', { name: 'Záložní otázka' })).toBeVisible()
  await page.goto('/q/e2e-audio-test/r/1/review')
  await expect(page.locator('.review-detail').first()).toHaveText('Záložní otázka')
})

test('keyboard starts audio and leaving a playing slide stops it', async ({ page }) => {
  await page.addInitScript(() => {
    const NativeAudio = window.Audio
    window.Audio = function (src?: string) {
      const audio = new NativeAudio(src)
      ;(window as Window & { testAudio: HTMLAudioElement }).testAudio = audio
      return audio
    } as typeof Audio
  })
  await loadAudioQuiz(page)
  await expect(page.getByRole('button', { name: 'Spustit zvuk a odpočítávání' })).toBeVisible()
  await page.keyboard.press('ArrowRight')
  await expect
    .poll(() => page.evaluate(() => (window as Window & { testAudio: HTMLAudioElement }).testAudio.paused))
    .toBe(false)
  await page.keyboard.press('ArrowRight')
  await expect(page.getByRole('heading', { name: 'Další otázka' })).toBeVisible()
  expect(await page.evaluate(() => (window as Window & { testAudio: HTMLAudioElement }).testAudio.paused)).toBe(true)
  await page.keyboard.press('ArrowLeft')
  await expect(page.getByRole('button', { name: 'Spustit zvuk a odpočítávání' })).toBeVisible()
})

test('playback failure switches to the fallback and normal navigation', async ({ page }) => {
  await page.addInitScript(() => {
    HTMLMediaElement.prototype.play = () => Promise.reject(new Error('Playback failed'))
  })
  await loadAudioQuiz(page)
  await page.locator('.slide').click()
  await expect(page.getByRole('heading', { name: 'Záložní otázka' })).toBeVisible()
  await page.locator('.slide').click()
  await expect(page.getByRole('heading', { name: 'Další otázka' })).toBeVisible()
  await page.evaluate(() => {
    const root = document.querySelector('#__nuxt') as HTMLElement & {
      __vue_app__: { config: { globalProperties: { $router: { push: (path: string) => Promise<void> } } } }
    }
    return root.__vue_app__.config.globalProperties.$router.push('/q/e2e-audio-test/r/1/review')
  })
  await expect(page.locator('.review-detail').first()).toHaveText('Záložní otázka')
})

test('quizzes stay hidden until opened by query or quiz route', async ({ page }) => {
  await page.evaluate(() => localStorage.clear())
  await page.goto('/')
  await expect(page).toHaveURL('/')
  await expect(page.getByRole('heading', { name: 'Vyberte kvíz' })).toBeVisible()
  await expect(page.locator('#quiz-select option[value="czech-fairytales"]')).toHaveCount(0)
  await expect(page.locator('#quiz-select')).toBeDisabled()

  await page.goto('/?q=not-a-quiz')
  await expect(page).toHaveURL('/?q=not-a-quiz')
  await expect(page.getByRole('alert')).toContainText('není v tomto prohlížeči dostupný')
  expect(await page.evaluate(() => localStorage.getItem('pub-quiz.known.v1'))).toBeNull()

  await page.goto('/?q=czech-fairytales')
  await expect(page).toHaveURL('/q/czech-fairytales')
  await expect(page.locator('#quiz-select')).toHaveValue('czech-fairytales')
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('pub-quiz.known.v1') ?? '[]'))).toContain(
    'czech-fairytales'
  )
  await page.reload()
  await expect(page.locator('#quiz-select')).toHaveValue('czech-fairytales')

  await page.evaluate(() => localStorage.clear())
  await page.goto('/q/czech-fairytales/answer-card')
  await expect(page.locator('.print-page')).toHaveCount(2)
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('pub-quiz.known.v1') ?? '[]'))).toContain(
    'czech-fairytales'
  )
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

  await expect(page.getByRole('link', { name: 'Přehled kol' })).toBeVisible()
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

  await expect(page).toHaveURL('/q/czech-fairytales/r/2/review')
  await page.reload()
  await expect(page.locator('.review-entry')).toHaveCount(11)
  await page.getByRole('link', { name: 'Přehled kol' }).click()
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
  await expect(page.locator('.timer-value')).toHaveText('01:00')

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

test('legacy saved sessions do not override the URL', async ({ page }) => {
  await page.evaluate(() => {
    localStorage.setItem(
      'pub-quiz.session.v1',
      JSON.stringify({
        quizId: 'czech-fairytales',
        screen: 'question',
        roundIndex: 0,
        questionIndex: 3,
      })
    )
  })
  await page.goto('/?q=czech-fairytales')
  await expect(page).toHaveURL('/q/czech-fairytales')
  await expect(page.getByRole('heading', { name: 'Vyberte si kolo' })).toBeVisible()
  await page.goto('/q/czech-fairytales/r/1/a/1')
  await expect(page.getByText('Jurášek')).toBeVisible()
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('pub-quiz.session.v1') ?? 'null'))
  expect(saved.questionIndex).toBe(3)
})

test('browser history and direct URLs restore each view and restart question timers', async ({ page }) => {
  await page.clock.install()
  await page.getByRole('button', { name: 'Otázky' }).first().click()
  await expect(page).toHaveURL('/q/czech-fairytales/r/1/q/1')
  await page.clock.fastForward(15_000)
  await expect(page.locator('.timer-value')).toHaveText('00:45')
  await page.getByRole('button', { name: 'Další otázka' }).click()
  await expect(page).toHaveURL('/q/czech-fairytales/r/1/q/2')
  await page.goBack()
  await expect(page.locator('.timer-value')).toHaveText('01:00')
  await expect(page.getByRole('heading', { name: /Jak se jmenuje Popelčin kůň/ })).toBeVisible()
  await page.goForward()
  await expect(page.getByRole('heading', { name: /Za koho se král Miroslav/ })).toBeVisible()
  await page.reload()
  await expect(page.locator('.timer-value')).toHaveText('01:00')
  await page.goto('/q/czech-fairytales/r/1/q/end')
  await expect(page.getByRole('heading', { name: 'Kolo otázek je u konce' })).toBeVisible()
  await page.getByRole('button', { name: 'Předchozí' }).click()
  await expect(page).toHaveURL('/q/czech-fairytales/r/1/q/11')
  await page.goBack()
  await expect(page.getByRole('heading', { name: 'Kolo otázek je u konce' })).toBeVisible()
  await page.goto('/q/czech-fairytales/answer-card')
  await expect(page.locator('.print-page')).toHaveCount(2)
  await page.reload()
  await expect(page.locator('.print-page')).toHaveCount(2)
  await page.goBack()
  await expect(page.getByRole('heading', { name: 'Kolo otázek je u konce' })).toBeVisible()
})

test('invalid positions and unavailable uploaded quizzes keep their URLs and provide recovery', async ({ page }) => {
  for (const path of [
    '/q/czech-fairytales/r/0/q/1',
    '/q/czech-fairytales/r/1/a/999',
    '/q/czech-fairytales/r/9/review',
  ]) {
    await page.goto(path)
    await expect(page).toHaveURL(path)
    await expect(page.getByRole('alert')).toBeVisible()
    await expect(page.getByRole('link', { name: 'Přehled kol' }).last()).toHaveAttribute('href', '/q/czech-fairytales')
  }
  await page.goto('/q/not-imported/r/1/q/1')
  await expect(page).toHaveURL('/q/not-imported/r/1/q/1')
  await expect(page.getByRole('alert')).toContainText('importujte')
  await page.getByRole('link', { name: 'Přehled kol' }).click()
  await expect(page.getByRole('heading', { name: 'Vyberte si kolo' })).toBeVisible()
})

test('rapid presentation actions follow their order and create history entries', async ({ page }) => {
  await page.goto('/q/czech-fairytales/r/1/q/1')
  await expect(page.locator('.timer-value')).toBeVisible()
  await page.evaluate(() => {
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }))
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }))
  })
  await expect(page).toHaveURL('/q/czech-fairytales/r/1/q/3')
  await expect(page.getByRole('heading', { name: /Jak se jmenuje mladý čert/ })).toBeVisible()

  const previousQuestion = page.waitForURL('**/q/czech-fairytales/r/1/q/2')
  await page.evaluate(() => {
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }))
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }))
  })
  await previousQuestion
  await expect(page).toHaveURL('/q/czech-fairytales/r/1/q/3')
  await page.goBack()
  await expect(page).toHaveURL('/q/czech-fairytales/r/1/q/2')

  await page.evaluate(() => {
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }))
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }))
    document.querySelector<HTMLButtonElement>('.bottombar > button')!.click()
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }))
  })
  await expect(page).toHaveURL('/q/czech-fairytales')
  await page.getByRole('button', { name: 'Tisk odpovědních archů' }).click()
  await expect(page).toHaveURL('/q/czech-fairytales/answer-card')
})

test('browser Back cancels queued actions even when it targets the pending slide', async ({ page }) => {
  await page.goto('/q/czech-fairytales/r/1/q/1')
  await page.getByRole('button', { name: 'Další otázka' }).click()
  await expect(page).toHaveURL('/q/czech-fairytales/r/1/q/2')
  await expect(page.getByRole('heading', { name: /Za koho se král Miroslav/ })).toBeVisible()

  await holdNextNavigation(page, '/q/czech-fairytales/r/1/q/1')
  await page.evaluate(() => {
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }))
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }))
  })
  await waitForHeldNavigation(page)
  await page.goBack()
  await expect(page).toHaveURL('/q/czech-fairytales/r/1/q/1')
  await releaseHeldNavigation(page)
  await expect(page).toHaveURL('/q/czech-fairytales/r/1/q/1')
})

test('slide keys cannot cancel an in-progress browser Back navigation', async ({ page }) => {
  await page.goto('/q/czech-fairytales/r/1/q/1')
  await page.getByRole('button', { name: 'Další otázka' }).click()
  await expect(page).toHaveURL('/q/czech-fairytales/r/1/q/2')
  await expect(page.getByRole('heading', { name: /Za koho se král Miroslav/ })).toBeVisible()
  await holdNextNavigation(page, '/q/czech-fairytales/r/1/q/1')

  const back = page.goBack()
  await waitForHeldNavigation(page)
  await page.evaluate(() => document.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true })))
  await releaseHeldNavigation(page)
  await back
  await expect(page).toHaveURL('/q/czech-fairytales/r/1/q/1')
  await page.getByRole('button', { name: 'Další otázka' }).click()
  await expect(page).toHaveURL('/q/czech-fairytales/r/1/q/2')
})

test('uploaded quiz links become usable after import and recover after deletion', async ({ page }) => {
  const quizUrl = '/q/history-quiz/r/1/q/1'
  await page.goto(quizUrl)
  await expect(page.getByRole('alert')).toContainText('importujte')
  await page.getByRole('link', { name: 'Přehled kol' }).click()
  const yaml = `schema_version: 1
id: history-quiz
title: Historie kvízu
default_duration_seconds: 30
rounds:
  - title: První kolo
    questions:
      - type: regular
        question: Testovací otázka
        answer: Testovací odpověď
`
  await page
    .locator('#yaml-file')
    .setInputFiles({ name: 'history.yaml', mimeType: 'text/yaml', buffer: Buffer.from(yaml) })
  await expect(page).toHaveURL('/q/history-quiz')
  await expect(page.getByRole('status')).toHaveText('Kvíz „Historie kvízu“ byl načten.')
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('pub-quiz.known.v1') ?? '[]'))).toContain(
    'history-quiz'
  )
  await page.goBack()
  await expect(page).toHaveURL('/q/czech-fairytales')
  await page.goBack()
  await expect(page).toHaveURL(quizUrl)
  await expect(page.getByRole('heading', { name: 'Testovací otázka' })).toBeVisible()
  await page.reload()
  await expect(page.getByRole('heading', { name: 'Testovací otázka' })).toBeVisible()
  await page.getByRole('button', { name: 'Přehled kol' }).click()
  await page.locator('#quiz-select').selectOption('czech-fairytales')
  await expect(page).toHaveURL('/q/czech-fairytales')
  await page.goBack()
  await expect(page.locator('#quiz-select')).toHaveValue('history-quiz')
  await page.getByRole('button', { name: 'Smazat uložený kvíz Historie kvízu' }).click()
  await expect(page).toHaveURL('/q/czech-fairytales')
  await expect(page.getByRole('status')).toHaveText('Uložený kvíz „Historie kvízu“ byl smazán.')
  await page.goBack()
  await expect(page).toHaveURL('/q/history-quiz')
  await expect(page.getByRole('alert')).toContainText('importujte')
})

test('review and answer card participate in browser history', async ({ page }) => {
  await page.getByRole('button', { name: 'Otázky + odpovědi' }).first().click()
  await expect(page).toHaveURL('/q/czech-fairytales/r/1/review')
  await page.goBack()
  await expect(page.getByRole('heading', { name: 'Vyberte si kolo' })).toBeVisible()
  await page.goForward()
  await expect(page.locator('.review-entry')).toHaveCount(11)
  await page.getByRole('link', { name: 'Přehled kol' }).click()
  await page.getByRole('button', { name: 'Tisk odpovědních archů' }).click()
  await expect(page).toHaveURL('/q/czech-fairytales/answer-card')
  await page.goBack()
  await expect(page.getByRole('heading', { name: 'Vyberte si kolo' })).toBeVisible()
  await page.goForward()
  await expect(page.locator('.print-page')).toHaveCount(2)
})

test('category and print layouts remain usable on a narrow viewport', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/')
  await page.evaluate(() => localStorage.clear())
  await page.goto('/?q=czech-fairytales')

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
