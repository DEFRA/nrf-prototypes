const fs = require('fs')
const path = require('path')
const { test, expect } = require('@playwright/test')
const { git } = require('../../app/lib/journey-engine/history')

/**
 * /tools/history: the journey's screens on any day, and why they changed.
 * It reads the whole of git, which a shallow checkout (the Test workflow's)
 * does not have. Nothing here saves a reason: that is a committed file.
 */

const PAGE = '/tools/history'
const shallow = git(['rev-parse', '--is-shallow-repository']).trim() === 'true'
const REASONS = path.join(
  __dirname,
  '../../content/design-history/reasons.yaml'
)

test.describe('design history view', () => {
  test.skip(shallow, 'needs the whole git history')

  const load = async (request) => (await request.get(`${PAGE}/data`)).json()
  const longest = ({ pages }) =>
    pages
      .filter(({ part }) => !part)
      .reduce((a, b) => (b.changes.length > a.changes.length ? b : a))

  test('shows the screens as they were on the day', async ({
    page,
    request
  }) => {
    const errors = []
    page.on('pageerror', (error) => errors.push(error.message))
    const { families } = await load(request)
    const [family] = families
    const story = longest(family)
    const day = story.changes[1].date
    await page.goto(`${PAGE}#journey=${family.id}&day=${day}`)
    const there = family.pages.filter((each) => {
      const last = each.changes.filter(({ date }) => date <= day).pop()
      return last && last.shown
    })
    await expect(page.locator('.card:visible')).toHaveCount(there.length)
    await expect(page.locator('.card iframe.is-in').first()).toBeAttached()

    await page.locator('#on').click()
    await expect(page).not.toHaveURL(new RegExp(`day=${day}`))
    expect(errors).toEqual([])
  })

  test('steps through one page and comes back', async ({ page, request }) => {
    const { families } = await load(request)
    const story = longest(families[0])
    const id = encodeURIComponent(story.changes[1].id)
    await page.goto(`${PAGE}#journey=${families[0].id}&change=${id}`)
    await expect(page.locator('#close-up')).toBeVisible()
    await expect(page.locator('.dots button')).toHaveCount(story.changes.length)
    await page.getByRole('button', { name: 'Later', exact: true }).click()
    await expect(page.locator('.dots button').nth(2)).toHaveAttribute(
      'aria-current',
      'true'
    )
    await page.keyboard.press('Escape')
    await expect(page.locator('#close-up')).toBeHidden()
  })

  test('draws an old page without touching the session', async ({
    request
  }) => {
    const { families } = await load(request)
    const change = longest(families[0]).changes[0]
    const answer = await request.get(
      `${PAGE}/page?_id=${encodeURIComponent(change.id)}`
    )
    expect(answer.status()).toBe(200)
    expect(answer.url()).toContain(`${PAGE}/at/`)
    const past = new URL(answer.url())
    // Only ever a preview: the page itself is not on offer
    expect((await request.get(past.pathname)).status()).toBe(404)
    expect((await request.post(past.pathname)).status()).toBe(404)
  })

  test('refuses a reason that does not stand up', async ({ request }) => {
    const before = fs.readFileSync(REASONS, 'utf8')
    const { families } = await load(request)
    const change = longest(families[0]).changes[0].id
    const say = async (body) =>
      (await request.post(`${PAGE}/reason`, { data: body })).status()
    expect(await say({ _change: 'no/page@2026-01-01' })).toBe(404)
    expect(await say({ _change: change, _reason: 'whim' })).toBe(400)
    expect(await say({ _change: change, _reason: 'research' })).toBe(400)
    expect(
      await say({
        _change: change,
        _reason: 'research',
        _findings: ['made-up-01']
      })
    ).toBe(400)
    expect(fs.readFileSync(REASONS, 'utf8')).toBe(before)
  })
})
