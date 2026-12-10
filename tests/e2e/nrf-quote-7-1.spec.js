const { test, expect } = require('@playwright/test')
const fs = require('fs')
const path = require('path')
const turf = require('@turf/turf')
const yaml = require('js-yaml')
const {
  toFlowGraph,
  previewData,
  previewVariants,
  copyVariants
} = require('../../app/lib/journey-engine')
const { copyOf, gotoTools } = require('./helpers/journey')

/**
 * nrf-quote-7-1: the content-driven port of nrf-quote-6.
 *
 * Page list, headings, labels, links and error text come from
 * content/nrf-quote-7-1 through the helpers, so these tests follow the
 * journey definition and survive a reword.
 */

const {
  journey,
  base,
  answer,
  fillAnswer,
  submit,
  act,
  actionLocator,
  answerBox,
  link,
  followLink,
  followResearchLink,
  changeLink,
  expectHeading,
  error,
  option,
  text
} = copyOf('nrf-quote-7-1')

// The wall shows one card per page plus one per preview variant and one
// per copy variant
const wallCardCount = journey.pages.reduce(
  (count, page) =>
    count + 1 + previewVariants(page).length + copyVariants(page).length,
  0
)

test.describe('nrf-quote-7-1 preview mode', () => {
  for (const page of journey.pages) {
    test(`${page.id} renders with sample data`, async ({ page: browser }) => {
      const response = await browser.goto(`${page.path}?preview=1`)
      expect(response.status()).toBe(200)
      await expect(browser.locator('.govuk-template')).toBeVisible()
      // Confirmations put the heading in a panel; custom pages (the map) place
      // it wherever their template wants, so check the whole body there.
      const headingSelector =
        page.type === 'confirmation'
          ? '.govuk-panel__title'
          : page.type === 'custom'
            ? 'body'
            : 'h1'
      await expect(browser.locator(headingSelector).first()).toContainText(
        page.content.heading.replace(/\s+/g, ' ').slice(0, 40)
      )
    })
  }

  // A shared link to check your answers keeps its sample answers, so the
  // Change links work as they would after answering the questions
  test('check your answers keeps its sample answers for the Change links', async ({
    page
  }) => {
    const summary = journey.byId.get('check-your-answers')
    const sample = previewData(journey, summary)
    await page.goto(`${summary.path}?preview=1`)
    await changeLink(page, 'check-your-answers', 'units').click()
    await expect(page).toHaveURL(/units\?change=true&nav=check-your-answers$/)
    await expect(answerBox(page, 'units')).toHaveValue(
      String(sample.residentialBuildingCount)
    )
    await fillAnswer(page, 'units', '130')
    await submit(page, 'units')
    await expect(page).toHaveURL(`${summary.path}`)
    const rows = page.locator('.govuk-summary-list')
    await expect(rows).toContainText('130')
    await expect(rows).toContainText(sample.estimateEmail)
  })

  test('an embedded preview of check your answers leaves the session alone', async ({
    page
  }) => {
    const summary = journey.byId.get('check-your-answers')
    await page.goto(`${summary.path}?preview=1&embed=1`)
    await expectHeading(page, 'check-your-answers')
    // Without answers the guard sends the visit back to the email question
    await page.goto(summary.path)
    await expect(page).toHaveURL(journey.byId.get('estimate-email').path)
  })

  test('a preview of a question page leaves the session alone', async ({
    page
  }) => {
    await page.goto(`${journey.byId.get('units').path}?preview=1`)
    await expectHeading(page, 'units')
    await page.goto(journey.byId.get('check-your-answers').path)
    await expect(page).toHaveURL(journey.byId.get('estimate-email').path)
  })
})

test.describe('nrf-quote-7-1 error previews', () => {
  // A page with several errors can show each of them: ?error=1 is the
  // required one, ?error=<key> any other in its `errors:` block
  const units = journey.byId.get('units')
  for (const key of Object.keys(units.content.errors)) {
    test(`units previews its '${key}' error`, async ({ page }) => {
      const query = key === 'required' ? '1' : key
      await page.goto(`${units.path}?preview=1&error=${query}`)
      await expect(page.locator('.govuk-error-summary')).toContainText(
        error('units', key)
      )
      await expect(page.locator('.govuk-error-message')).toContainText(
        error('units', key)
      )
    })
  }

  test('a key the page does not define shows the required error', async ({
    page
  }) => {
    await page.goto(`${units.path}?preview=1&error=no-such-error`)
    await expect(page.locator('.govuk-error-summary')).toContainText(
      error('units', 'required')
    )
  })
})

test.describe('nrf-quote-7-1 validation', () => {
  test('empty submission re-renders with the page error', async ({ page }) => {
    const planningType = journey.byId.get('planning-type')
    const response = await page.request.post(planningType.path, { form: {} })
    expect(response.status()).toBe(200)
    const html = await response.text()
    expect(html).toContain('There is a problem')
    expect(html).toContain(planningType.content.errors.required)
  })

  test('the private beta sign-up turns away only the uninvited', async ({
    page
  }) => {
    const signup = journey.byId.get('private-beta-signup')
    const { notInvited } = yaml.load(
      fs.readFileSync(
        path.join(__dirname, '../../content/nrf-quote-7-1/private-beta.yaml'),
        'utf8'
      )
    )
    const post = (email) =>
      page.request.post(signup.path, { form: { email }, maxRedirects: 0 })

    for (const [email, key] of [
      ['', 'required'],
      ['not-an-email', 'format'],
      [notInvited[0], 'notInBeta']
    ]) {
      const response = await post(email)
      expect(response.status()).toBe(200)
      expect(await response.text()).toContain(signup.content.errors[key])
    }

    const response = await post('anyone@example.org')
    expect(response.status()).toBe(303)
    expect(response.headers().location).toBe(journey.byId.get('start').path)
  })
})

// The first questions of the quote, up to the boundary page
async function answerDevelopmentDetails(page, planningType = 'full') {
  await answer(page, 'planning-type', planningType)
  await submit(page, 'planning-type')
  await expect(page).toHaveURL(/housing/)

  await answer(page, 'housing', 'Yes')
  await submit(page, 'housing')
  await expect(page).toHaveURL(/units/)

  await fillAnswer(page, 'units', '100')
  await submit(page, 'units')
  await expect(page).toHaveURL(/redline-map/)
}

test.describe('nrf-quote-7-1 happy path', () => {
  test('draws a boundary and reaches confirmation', async ({ page }) => {
    // Pick a point inside the first nutrient catchment so the map check passes
    const catchments = JSON.parse(
      fs.readFileSync(
        path.join(
          __dirname,
          '../../app/assets/map-layers/catchments_nn_catchments_03_2024.geojson'
        ),
        'utf8'
      )
    )
    const [lng, lat] = turf.pointOnFeature(catchments.features[0]).geometry
      .coordinates
    const d = 0.002
    const square = [
      [lng - d, lat - d],
      [lng + d, lat - d],
      [lng + d, lat + d],
      [lng - d, lat + d],
      [lng - d, lat - d]
    ]

    await page.goto(`${base}/start`)
    await page.getByRole('button', { name: 'Start now' }).click()
    await expect(page).toHaveURL(/what-would-you-like-to-do/)

    // The shared funnel page: the quote answer stays in this journey
    await answer(page, 'what-would-you-like-to-do', 'quote')
    await submit(page, 'what-would-you-like-to-do')
    await expect(page).toHaveURL(/planning-type/)

    await answerDevelopmentDetails(page)

    await answer(page, 'redline-map', 'draw')
    await submit(page, 'redline-map')
    await expect(page).toHaveURL(/\/map$/)

    // Bypass the drawing UI: set the hidden boundary field and submit the form
    await page.locator('#boundary-data').waitFor({ state: 'attached' })
    // Let the map's module scripts finish loading before submitting. Each
    // one carries the session cookie, and the kit's file-backed session
    // store deletes a session whose file it catches mid-write, so a form
    // POST that overlaps them can lose every earlier answer (seen in CI).
    await page.waitForLoadState('networkidle')
    await page.evaluate((coordinates) => {
      const input = document.getElementById('boundary-data')
      input.value = JSON.stringify({ coordinates, center: coordinates[0] })
      document.getElementById('map-form').submit()
    }, square)
    await expect(page).toHaveURL(/estimate-email$/)

    await fillAnswer(page, 'estimate-email', 'jane.smith@example.com')
    await submit(page, 'estimate-email')
    await expect(page).toHaveURL(/check-your-answers/)

    // The summary shows the option's label, not the stored value
    const summary = page.locator('.govuk-summary-list')
    await expect(summary).toContainText(option('planning-type', 'full'))
    await expect(summary).toContainText('100')
    await expect(summary).toContainText('Added')
    await expect(summary).toContainText('jane.smith@example.com')

    await submit(page, 'check-your-answers')
    await expect(page).toHaveURL(/confirmation/)
    await expect(page.locator('.govuk-panel__body')).toContainText('NRL-')

    // The email, a user research link in the footer, wears the bare crown
    // header, not the service's chrome
    await followResearchLink(page, 'confirmation', 'estimate-email-content')
    await expect(page).toHaveURL(/estimate-email-content/)
    await expect(page.locator('.govuk-header')).toHaveCount(1)
    await expect(page.locator('.govuk-service-navigation')).toHaveCount(0)
    await expect(page.locator('.govuk-phase-banner')).toHaveCount(0)
    await expect(page.locator('.govuk-back-link')).toHaveCount(0)
    await expect(page.locator('main')).toContainText('NRL-')

    // The Defra account guidance now lives in the request-to-use journey,
    // after the variation questions: nothing here links to it any more
    await expect(page.locator('main')).not.toContainText('Defra account')
  })

  test('uploads a boundary file, sees it checked and previewed', async ({
    page
  }) => {
    // A square inside the live Broads/Wensum EDP
    const ring = [
      [1.162, 52.6845],
      [1.165, 52.6845],
      [1.165, 52.6875],
      [1.162, 52.6875],
      [1.162, 52.6845]
    ]
    const geojson = (coordinates) =>
      Buffer.from(
        JSON.stringify({
          type: 'Feature',
          properties: {},
          geometry: { type: 'Polygon', coordinates: [coordinates] }
        })
      )

    await page.goto(`${base}/planning-type`)
    await answerDevelopmentDetails(page)
    await answer(page, 'redline-map', 'upload')
    await submit(page, 'redline-map')
    await expect(page).toHaveURL(/upload-redline$/)

    await page.locator('input[type="file"]').setInputFiles({
      name: 'site.geojson',
      mimeType: 'application/geo+json',
      buffer: geojson(ring)
    })
    await submit(page, 'upload-redline')

    // The spinner page moves on by itself
    await expect(page).toHaveURL(/checking-file$/)
    await expectHeading(page, 'checking-file')
    await expect(page).toHaveURL(/file-preview$/, { timeout: 10000 })
    await expectHeading(page, 'file-preview')
    await expect(page.locator('.govuk-list--bullet')).toContainText(
      'Broadland Ramsar and River Wensum SAC'
    )
    await expect(page.locator('.govuk-list--bullet')).toContainText(
      '(100% of boundary)'
    )
    await expect(page.locator('#boundary-map')).toBeAttached()
    await submit(page, 'file-preview')
    await expect(page).toHaveURL(/estimate-email$/)
    await expect(
      page.getByRole('link', { name: 'Back', exact: true })
    ).toHaveAttribute('href', `${base}/file-preview`)

    // Nothing is checked: a file that is not GeoJSON still reaches the
    // preview, plotted with the sample boundary
    await page.goto(`${base}/upload-redline`)
    await page.locator('input[type="file"]').setInputFiles({
      name: 'site.kml',
      mimeType: 'application/vnd.google-earth.kml+xml',
      buffer: Buffer.from('<kml></kml>')
    })
    await submit(page, 'upload-redline')
    await expect(page).toHaveURL(/file-preview$/, { timeout: 10000 })
    await expectHeading(page, 'file-preview')

    // Continuing without choosing a file is not an error: the preview shows
    // the sample boundary
    await page.goto(`${base}/upload-redline`)
    await submit(page, 'upload-redline')
    await expect(page).toHaveURL(/file-preview$/, { timeout: 10000 })
    await expectHeading(page, 'file-preview')
    await expect(page.locator('.govuk-error-summary')).toHaveCount(0)

    // A GeoJSON polygon outside every EDP still reaches the preview, with
    // the sample boundary standing in
    await page.goto(`${base}/upload-redline`)
    await page.locator('input[type="file"]').setInputFiles({
      name: 'nottingham.geojson',
      mimeType: 'application/geo+json',
      buffer: geojson([
        [-1.1544, 52.9518],
        [-1.1444, 52.9518],
        [-1.1444, 52.9578],
        [-1.1544, 52.9578],
        [-1.1544, 52.9518]
      ])
    })
    await submit(page, 'upload-redline')
    await expect(page).toHaveURL(/file-preview$/, { timeout: 10000 })
    await expect(page.locator('.govuk-list--bullet')).toContainText(
      'Broadland Ramsar and River Wensum SAC'
    )

    // The error states live on the screen wall as preview variants
    await page.goto(`${base}/file-preview?preview=1&variant=overlapping`)
    await expect(page.getByRole('heading', { level: 1 })).toContainText(
      text('file-preview', 'errorHeading')
    )
    await expect(page.locator('main')).toContainText(
      error('file-preview', 'selfIntersecting')
    )
    await expect(
      page.getByRole('link', { name: text('file-preview', 'uploadAgain') })
    ).toHaveAttribute('href', `${base}/redline-map`)
    await expect(
      page.getByRole('button', {
        name: journey.byId.get('file-preview').content.button
      })
    ).toHaveCount(0)
  })

  test('changing an answer returns to check your answers', async ({ page }) => {
    await page.goto(`${base}/start`)
    await page.getByRole('button', { name: 'Start now' }).click()
    await answer(page, 'what-would-you-like-to-do', 'quote')
    await submit(page, 'what-would-you-like-to-do')
    await answer(page, 'planning-type', 'hybrid')
    await submit(page, 'planning-type')
    await answer(page, 'housing', 'Yes')
    await submit(page, 'housing')
    await fillAnswer(page, 'units', '12')
    await submit(page, 'units')

    // Jump straight to email (the guard only needs an email to show CYA)
    await page.goto(`${base}/estimate-email`)
    await fillAnswer(page, 'estimate-email', 'a@b.com')
    await submit(page, 'estimate-email')
    await expect(page).toHaveURL(/check-your-answers/)

    // The boundary's Change link goes back to the draw-or-upload choice, so
    // the user can switch method
    await expect(
      changeLink(page, 'check-your-answers', 'redline-map')
    ).toHaveAttribute(
      'href',
      `${base}/redline-map?change=true&nav=check-your-answers`
    )
    await changeLink(page, 'check-your-answers', 'redline-map').click()
    await expect(
      page.getByRole('link', { name: 'Back', exact: true })
    ).toHaveAttribute('href', `${base}/check-your-answers`)
    // Drawing instead steps back to the choice, not straight to the summary,
    // and the choice still returns to the summary
    const detour = 'change=true&nav=check-your-answers'
    await answer(page, 'redline-map', 'draw')
    await submit(page, 'redline-map')
    await expect(page).toHaveURL(/map\?change=true&nav=check-your-answers/)
    await expect(page.locator('#draw-boundary-config')).toHaveAttribute(
      'data-back-link-path',
      `${base}/redline-map?${detour}`
    )
    await page.goto(`${base}/redline-map?change=true&nav=check-your-answers`)

    // Switching to upload keeps the way back through the spinner page
    await answer(page, 'redline-map', 'upload')
    await submit(page, 'redline-map')
    await expect(page).toHaveURL(
      /upload-redline\?change=true&nav=check-your-answers/
    )
    await expect(
      page.getByRole('link', { name: 'Back', exact: true })
    ).toHaveAttribute('href', `${base}/redline-map?${detour}`)
    await page.locator('input[type="file"]').setInputFiles({
      name: 'site.geojson',
      mimeType: 'application/geo+json',
      buffer: Buffer.from('{}')
    })
    await submit(page, 'upload-redline')
    await expect(page).toHaveURL(/checking-file\?change=true&nav=/)
    await expect(page).toHaveURL(
      /file-preview\?change=true&nav=check-your-answers/,
      { timeout: 10000 }
    )
    await expect(
      page.getByRole('link', { name: 'Back', exact: true })
    ).toHaveAttribute('href', `${base}/upload-redline?${detour}`)
    await submit(page, 'file-preview')
    await expect(page).toHaveURL(/check-your-answers$/)
    await expect(page.locator('.govuk-summary-list')).toContainText(
      'site.geojson'
    )

    await changeLink(page, 'check-your-answers', 'units').click()
    await expect(page).toHaveURL(/units\?change=true&nav=check-your-answers/)
    await expect(
      page.getByRole('link', { name: 'Back', exact: true })
    ).toHaveAttribute('href', `${base}/check-your-answers`)
    await fillAnswer(page, 'units', '25')
    await submit(page, 'units')
    await expect(page).toHaveURL(/check-your-answers$/)
    await expect(page.locator('.govuk-summary-list')).toContainText('25')

    // The delete page's Back and Cancel still mean check your answers here
    // (`$summary` with no `nav` from another journey)
    await act(page, 'check-your-answers', 'destructive')
    await expect(page).toHaveURL(`${base}/delete-quote`)
    await expect(
      page.getByRole('link', { name: 'Back', exact: true })
    ).toHaveAttribute('href', `${base}/check-your-answers`)
    await expect(actionLocator(page, 'delete-quote', 'link')).toHaveAttribute(
      'href',
      `${base}/check-your-answers`
    )
    await expect(
      page.locator('.govuk-service-navigation__service-name')
    ).toContainText(`PROTOTYPE - ${journey.serviceName}`)
  })
})

test.describe('journey tools', () => {
  test('flow and screen wall page lists every screen', async ({ page }) => {
    const response = await gotoTools(page, journey.id)
    expect(response.status()).toBe(200)
    await expect(page.locator('iframe')).toHaveCount(wallCardCount)
  })

  test('screen wall shows a card per preview variant', async ({ page }) => {
    await gotoTools(page, journey.id)
    await page.getByRole('tab', { name: 'Screens' }).click()
    const variants = previewVariants(journey.byId.get('file-preview'))
    expect(variants.length).toBeGreaterThan(0)
    await expect(page.locator('.wall-card--variant')).toHaveCount(
      variants.length
    )
    await expect(
      page.locator('.wall-card--variant iframe').first()
    ).toHaveAttribute('data-src', /file-preview\?preview=1&embed=1&variant=/)
  })

  test('a card menu can show the error state in place', async ({ page }) => {
    await gotoTools(page, journey.id)
    await page.getByRole('tab', { name: 'Screens' }).click()
    const card = page.locator('#screen-planning-type')
    await card.locator('.wall-card__menu-button').click()
    await card.locator('.wall-card__views input[value=error]').check()
    await expect(card.locator('iframe')).toHaveAttribute(
      'data-src',
      /planning-type\?preview=1&error=1&embed=1$/
    )
    await expect(card.locator('.wall-card__showing')).toHaveText('Error state')
    await expect(card.locator('.wall-card__open')).toHaveAttribute(
      'href',
      /planning-type\?preview=1&error=1$/
    )
  })

  test('a card menu picks which error to show from a select', async ({
    page
  }) => {
    const units = journey.byId.get('units')
    const keys = Object.keys(units.content.errors)
    expect(keys.length).toBeGreaterThan(1)
    await gotoTools(page, journey.id)
    await page.getByRole('tab', { name: 'Screens' }).click()
    const card = page.locator('#screen-units')
    await card.locator('.wall-card__menu-button').click()
    // One "Error state" view, with a select for which of the page's errors
    await expect(
      card.locator('.wall-card__views input[value=error]')
    ).toHaveCount(1)
    const pick = card.locator('.wall-card__error-pick')
    await expect(pick.locator('option')).toHaveCount(keys.length)
    await expect(pick.locator('option[value=max]')).toContainText(
      error('units', 'max')
    )
    await pick.selectOption('max')
    await expect(
      card.locator('.wall-card__views input[value=error]')
    ).toBeChecked()
    await expect(card.locator('iframe')).toHaveAttribute(
      'data-src',
      /units\?preview=1&error=max&embed=1$/
    )
    await expect(card.locator('.wall-card__showing')).toHaveText('Error: max')
    await expect(card.locator('.wall-card__export')).toHaveAttribute(
      'href',
      /screens\/units\.jpg\?error=max$/
    )
  })

  test('screen wall places branch screens beside the page they branch from', async ({
    page
  }) => {
    await gotoTools(page, journey.id)
    await page.getByRole('tab', { name: 'Screens' }).click()
    const rowWith = (id) =>
      page.locator('.wall-level', {
        has: page.locator('.wall-card__id', { hasText: id })
      })
    await expect(
      rowWith('planning-type').locator('.wall-card__id', {
        hasText: 'wrong-permission'
      })
    ).toHaveCount(1)
    await expect(
      rowWith('housing').locator('.wall-card__id', { hasText: 'not-housing' })
    ).toHaveCount(1)
    await expect(rowWith('housing').locator('.wall-card__via')).toContainText(
      'isHousing is No'
    )
  })

  test('a page reached only by research links sits beside the last page that offers it', async ({
    page
  }) => {
    // The quote email is offered as a facilitator shortcut on the funnel
    // page and again from the confirmation; it belongs with the latter
    await gotoTools(page, journey.id)
    await page.getByRole('tab', { name: 'Screens' }).click()
    const row = page.locator('.wall-level', {
      has: page.locator('#screen-confirmation')
    })
    await expect(
      row.locator('.wall-card__id', { hasText: 'estimate-email-content' })
    ).toHaveCount(1)
    await expect(
      row.locator('#screen-estimate-email-content .wall-card__via')
    ).toContainText('From confirmation')
  })

  test('flow diagram keeps the default path on one row', async ({ page }) => {
    await gotoTools(page, journey.id)
    // ELK is loaded from a CDN, so give the layout a moment
    await expect(
      page.locator('#flow-diagram[data-rendered="true"]')
    ).toHaveCount(1, { timeout: 20000 })
    // Every page plus one node per exit to another journey
    await expect(page.locator('.flow-node')).toHaveCount(
      toFlowGraph(journey).nodes.length
    )
    const rows = await page
      .locator('.flow-node[data-main-chain="true"]')
      .evaluateAll((rects) => rects.map((r) => r.getAttribute('y')))
    expect(rows.length).toBeGreaterThan(1)
    expect(new Set(rows).size).toBe(1)
  })

  test('flow diagram is visible when the Flow tab is opened', async ({
    page
  }) => {
    await gotoTools(page, journey.id)
    await expect(
      page.locator('#flow-diagram[data-rendered="true"]')
    ).toHaveCount(1, { timeout: 20000 })
    await page.getByRole('tab', { name: 'Flow' }).click()
    const svg = page.locator('#flow-diagram svg')
    await expect(svg).toBeVisible()
    const width = await svg.evaluate((el) => el.getBoundingClientRect().width)
    expect(width).toBeGreaterThan(100)
    // Nodes are sized from labels measured at load; a hidden tab must not
    // collapse them to nothing. The diagram is scaled to fit its container,
    // so the guard is generous: a collapsed node measures a few pixels
    const node = await page
      .locator('.flow-node')
      .first()
      .evaluate((el) => el.getBoundingClientRect())
    expect(node.width).toBeGreaterThan(20)
    expect(node.height).toBeGreaterThan(10)
  })

  test('screen wall does not scroll when embedded pages take focus', async ({
    page
  }) => {
    await page.goto(`/tools/journeys/${journey.id}`)
    await page.getByRole('tab', { name: 'Screens' }).click()
    // The map preview focuses its boundary panel heading once the saved
    // boundary check completes; that must not move the wall. Cards load
    // only near the viewport, so bring the map's card into view first.
    const mapSelector = `iframe[title="${journey.byId.get('map').content.title}"]`
    await page.locator(mapSelector).scrollIntoViewIfNeeded()
    const scrolledTo = await page.evaluate(() => window.scrollY)
    const mapFrame = page.frameLocator(mapSelector)
    await expect(
      mapFrame.locator('[data-boundary-info-results]:not([hidden])')
    ).toHaveCount(1, { timeout: 30000 })
    await page.waitForTimeout(500)
    expect(await page.evaluate(() => window.scrollY)).toBe(scrolledTo)
  })

  test('flow.json has the figma-journey shape', async ({ request }) => {
    const response = await request.get(
      `/tools/journeys/${journey.id}/flow.json`
    )
    expect(response.status()).toBe(200)
    const flow = await response.json()
    expect(flow.startNodeId).toBe(journey.start)
    expect(flow.screens).toHaveLength(journey.pages.length)
    expect(flow.transitions.onPage.length).toBeGreaterThan(0)
  })
})
