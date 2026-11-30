const { test, expect } = require('@playwright/test')
const { copyOf } = require('./helpers/journey')
const {
  loadStore,
  tableRecords,
  MOCK_OFFICER,
  RECORDS_PER_PAGE
} = require('../../app/lib/lpa-manage-1/hooks')

/**
 * lpa-manage-1: a planning officer signs in with the mock GOV.UK One Login,
 * adds a commitment from an NRL reference, reviews it and sets its
 * planning application's stage, and
 * finds it in the table of records.
 *
 * Headings, labels, buttons and errors come from content/lpa-manage-1
 * through the helpers; references and names come from records.yaml.
 */

const {
  journey,
  base,
  answer,
  fillAnswer,
  submit,
  act,
  changeLink,
  answerBox,
  actionLocator,
  optionLocator,
  option,
  text,
  expectHeading,
  heading,
  expectError,
  expectOnPage,
  pageOf
} = copyOf('lpa-manage-1')

const store = loadStore()
// A commitment the council has no record of yet, and one it already has
const waiting = store.commitments.find((entry) => !entry.record)
const recorded = store.commitments.find((entry) => entry.record)

// Signing in lands on the dashboard, or on "Enter an NRL reference" for a
// council with no records yet (an email with "new" in it)
// Answers the reserved matters questions from the first, and saves them
// on their check answers page, back on the record
async function addReservedMatters(page, answers) {
  await fillAnswer(page, 'reserved-matters-reference', answers.reference)
  await submit(page, 'reserved-matters-reference')
  for (const matter of answers.matters) {
    await answer(page, 'reserved-matters-matters', matter)
  }
  await submit(page, 'reserved-matters-matters')
  if (answers.units) {
    await fillAnswer(page, 'reserved-matters-units', answers.units)
    await submit(page, 'reserved-matters-units')
  }
  await fillAnswer(page, 'reserved-matters-description', answers.description)
  await submit(page, 'reserved-matters-description')
  await act(page, 'reserved-matters-check-answers', 'submit')
}

// Granted asks for the planning decision details; this answers them and
// confirms, back on the dashboard
async function answerDecision(page, planningType = 'outline') {
  await expectHeading(page, 'decision-reference')
  await submit(page, 'decision-reference')
  await fillAnswer(page, 'decision-units', '48')
  await submit(page, 'decision-units')
  await answer(page, 'decision-planning-type', planningType)
  await submit(page, 'decision-planning-type')
  await submit(page, 'decision-description')
  await act(page, 'decision-check-answers', 'submit')
  await expectHeading(page, 'dashboard')
}

async function signIn(page, email = 'officer@scarfolk.gov.uk') {
  await page.goto(`${base}/one-login-email`)
  await expectOnPage(page, 'one-login-email')
  await fillAnswer(page, 'one-login-email', email)
  await submit(page, 'one-login-email')
  await fillAnswer(page, 'one-login-password', 'not-a-real-password')
  await submit(page, 'one-login-password')
  await expectOnPage(
    page,
    email.includes('new') ? 'retrieve-commitment' : 'dashboard'
  )
}

async function retrieve(page, reference) {
  await fillAnswer(page, 'retrieve-commitment', reference)
  await submit(page, 'retrieve-commitment')
}

// Adds the record for a commitment waiting to be added: it starts In review
async function addRecord(page, entry) {
  await page.goto(`${base}/retrieve-commitment`)
  await retrieve(page, entry.reference)
  await fillAnswer(page, 'planning-reference', '26/00005/FUL')
  await submit(page, 'planning-reference')
  await expect(page).toHaveURL(`${base}/view-record?ref=${entry.reference}`)
}

// A filtered table's rows, or the one saying nothing matches
async function expectRows(rows, matching) {
  if (matching.length) {
    await expect(rows).toHaveCount(matching.length)
  } else {
    await expect(rows).toHaveCount(1)
    await expect(rows).toHaveText(text('records', 'noResults'))
  }
}

test.describe('lpa-manage-1: manage commitments', () => {
  test('the start page leads to signing in', async ({ page }) => {
    await page.goto(`${base}/${journey.start}`)
    await expectHeading(page, 'start')
    await page.getByRole('button', { name: 'Start now' }).click()
    await expectOnPage(page, 'one-login-email')
  })

  test('the staff header shows the service, the officer and the council', async ({
    page
  }) => {
    await signIn(page)
    const header = page.locator('.app-staff-header')
    await expect(header).toContainText(journey.serviceName)
    await expect(header).toContainText(MOCK_OFFICER)
    await expect(header).toContainText(journey.header.organisation)
    await expect(page.locator('.govuk-phase-banner')).toBeVisible()

    // The one dropdown, the officer's, holds the menu and account links
    await expect(page.locator('.app-staff-header__toggle')).toHaveCount(1)
    const toggle = page.locator('.app-staff-header__toggle')
    const panel = page.locator('#app-staff-header-account')
    await expect(panel).toBeHidden()
    await toggle.click()
    await expect(toggle).toHaveAttribute('aria-expanded', 'true')
    await expect(panel).toBeVisible()
    for (const link of [
      ...journey.header.menu.links,
      ...journey.header.account
    ]) {
      await expect(panel.getByRole('link', { name: link.text })).toBeVisible()
    }
  })

  // The footer's Participant details box asks for the council here, in
  // place of the organisation. Its labels are prototype chrome, not copy
  test('the participant’s name and council replace the stand-ins', async ({
    page
  }) => {
    await page.goto(`${base}/${journey.start}?participant`)
    const dialog = page.locator('#research-participant')
    await expect(dialog).toBeVisible()
    await expect(dialog.getByLabel('Organisation or client')).toHaveCount(0)
    await dialog.getByLabel('First name').fill('Ada')
    await dialog.getByLabel('Last name').fill('Lovelace')
    await dialog
      .getByLabel('Local planning authority')
      .fill('Breckland District Council')
    await dialog.getByRole('button', { name: 'Use these details' }).click()
    await expect(dialog).toBeHidden()

    await signIn(page)
    const header = page.locator('.app-staff-header')
    await expect(header).toContainText('Ada Lovelace')
    await expect(header).toContainText('Breckland District Council')
    await expect(header).not.toContainText(journey.header.organisation)

    // The council's county joins the developer's address, before the
    // postcode, on its certificate
    const postcode = [].concat(recorded.address).pop()
    await page.goto(`${base}/certificate?ref=${recorded.reference}`)
    await expect(page.locator('main')).toContainText(`Breckland, ${postcode}`)
  })

  test('adds a commitment from an NRL reference', async ({ page }) => {
    await signIn(page)
    // From the header's menu
    const create = journey.header.menu.links.find((link) =>
      link.href.startsWith('retrieve-commitment')
    )
    await page.locator('.app-staff-header__toggle').click()
    await page
      .locator('#app-staff-header-account')
      .getByRole('link', { name: create.text })
      .click()
    await expectHeading(page, 'retrieve-commitment')
    await expect(page.locator('.govuk-back-link')).toHaveAttribute(
      'href',
      `${base}/dashboard`
    )

    await submit(page, 'retrieve-commitment')
    await expectError(page, 'retrieve-commitment', 'required')
    await retrieve(page, 'NRL-12')
    await expectError(page, 'retrieve-commitment', 'format')

    // The planning reference follows straight on and adds the record: no
    // confirm or check your answers page
    await retrieve(page, waiting.reference)
    await expectHeading(page, 'planning-reference')
    await fillAnswer(page, 'planning-reference', '26/00001/FUL')
    await submit(page, 'planning-reference')

    await expect(page).toHaveURL(`${base}/view-record?ref=${waiting.reference}`)
    await expectHeading(page, 'view-record', { record: waiting })
    await expect(page.locator('main')).toContainText('26/00001/FUL')
    await expect(page.locator('.govuk-notification-banner')).toContainText(
      text('view-record', 'added')
    )
    const timeline = page.locator('.app-timeline')
    await expect(timeline).toContainText(text('view-record', 'timelineAdded'))
    await expect(timeline).toContainText(MOCK_OFFICER)
    // with the email they signed in with
    await expect(timeline.locator('.app-timeline__email')).toHaveText(
      '(officer@scarfolk.gov.uk)'
    )
    // No review option is chosen for the officer
    await expect(page.locator('input[name="new-status"]:checked')).toHaveCount(
      0
    )

    // The new record leads the table of every record, a link from the
    // dashboard
    await actionLocator(page, 'view-record', 'link').click()
    await expectHeading(page, 'dashboard')
    await page.getByRole('link', { name: text('dashboard', 'viewAll') }).click()
    await expectHeading(page, 'records')
    await expect(
      page.locator('.app-staff-table tbody tr').first()
    ).toContainText(waiting.reference)
  })

  test('an NRL reference already in the records may be a planning variation', async ({
    page
  }) => {
    // The record page's row for the original planning application
    const { rows } = pageOf('view-record').content
    const originalKey = rows.find((row) =>
      String(row.value).includes('record.originalPlanningReference')
    ).key
    const variationKey = rows.find(
      (row) =>
        row.when &&
        row.when.key === 'record.originalPlanningReference' &&
        row.when.truthy &&
        String(row.value).includes('record.planningReference }}')
    ).key
    const main = page.locator('main')
    await signIn(page)

    // Not a variation: back to the NRL reference, holding the one typed,
    // to correct it
    await page.goto(`${base}/retrieve-commitment`)
    await retrieve(page, recorded.reference)
    await expectHeading(page, 'planning-variation')
    await submit(page, 'planning-variation')
    await expectError(page, 'planning-variation', 'required')
    await answer(page, 'planning-variation', 'no')
    await submit(page, 'planning-variation')
    await expectHeading(page, 'retrieve-commitment')
    await expect(
      page.locator('input[name="commitment-reference"]')
    ).toHaveValue(recorded.reference)

    // A variation takes the new planning application reference and keeps
    // the original
    await page.goto(`${base}/retrieve-commitment`)
    await retrieve(page, recorded.reference)
    await answer(page, 'planning-variation', 'yes')
    await submit(page, 'planning-variation')
    await expectHeading(page, 'planning-variation-reference')
    await fillAnswer(
      page,
      'planning-variation-reference',
      recorded.record.planningReference
    )
    await submit(page, 'planning-variation-reference')
    await expectError(page, 'planning-variation-reference', 'same')
    await fillAnswer(page, 'planning-variation-reference', '26/00003/VAR')
    await submit(page, 'planning-variation-reference')

    await expect(page).toHaveURL(
      `${base}/view-record?ref=${recorded.reference}`
    )
    await expect(page.locator('.govuk-notification-banner')).toContainText(
      text('view-record', 'variationAdded')
    )
    await expect(main).toContainText(originalKey)
    await expect(main).toContainText(recorded.record.planningReference)
    // The new reference is the variation's
    await expect(
      page
        .locator('.govuk-summary-list__row')
        .filter({ hasText: '26/00003/VAR' })
        .locator('.govuk-summary-list__key')
    ).toHaveText(variationKey)
    await expect(page.locator('.app-timeline__item').first()).toContainText(
      text('view-record', 'timelineVariation')
    )
  })

  test('an NRL reference already in the records for an outline application may be reserved matters', async ({
    page
  }) => {
    // One not granted yet, which only this route opens the page for
    const outline = store.commitments.find(
      (entry) =>
        entry.record &&
        entry.record.status !== 'rejected' &&
        entry.record.planningStage === 'applied' &&
        store.planningTypes[entry.planningType] === 'Outline'
    )
    await signIn(page)

    // No: back to the NRL reference, holding the one typed
    await page.goto(`${base}/retrieve-commitment`)
    await retrieve(page, outline.reference)
    await expectHeading(page, 'planning-reserved-matters')
    await submit(page, 'planning-reserved-matters')
    await expectError(page, 'planning-reserved-matters', 'required')
    await answer(page, 'planning-reserved-matters', 'no')
    await submit(page, 'planning-reserved-matters')
    await expectHeading(page, 'retrieve-commitment')
    await expect(
      page.locator('input[name="commitment-reference"]')
    ).toHaveValue(outline.reference)

    // Yes: add the reserved matters, then the dashboard says so
    await retrieve(page, outline.reference)
    await answer(page, 'planning-reserved-matters', 'yes')
    await submit(page, 'planning-reserved-matters')
    await expectHeading(page, 'reserved-matters-reference')
    await page.getByRole('link', { name: 'Back' }).click()
    await expectHeading(page, 'planning-reserved-matters')
    await submit(page, 'planning-reserved-matters')
    await addReservedMatters(page, {
      reference: '2026/0888/REM',
      matters: ['layout'],
      units: '40',
      description: 'Phase 1 (40 homes)'
    })
    // Back on the dashboard, its banner linking to the commitment
    await expectHeading(page, 'dashboard')
    const banner = page.locator('.govuk-notification-banner')
    await expect(banner).toContainText(
      text('dashboard', 'updated').replace('{reference}', outline.reference)
    )
    await banner
      .getByRole('link', { name: text('dashboard', 'viewRecord') })
      .click()
    await expect(page.locator('main')).toContainText('2026/0888/REM')
  })

  test('the history gives each officer’s email', async ({ page }) => {
    const { officers } = loadStore()
    await signIn(page)
    await page.goto(`${base}/view-record?ref=${recorded.reference}`)
    const items = page.locator('.app-timeline__item')
    const count = await items.count()
    for (let i = 0; i < count; i++) {
      const by = recorded.record.history[count - 1 - i].by
      await expect(items.nth(i).locator('.app-timeline__email')).toHaveText(
        `(${officers[by]})`
      )
    }
  })

  test('a variation’s commitment and the original’s record link to each other', async ({
    page
  }) => {
    const linkedKey = pageOf('view-record').content.rows.find((row) =>
      String(row.value).includes('record.linkedText')
    ).key
    const variation = store.commitments.find(
      (entry) => entry.originalReference && !entry.record
    )
    const row = page
      .locator('.govuk-summary-list__row')
      .filter({ hasText: linkedKey })
    await signIn(page)

    // Adding the variation's commitment links it to the original's record
    await page.goto(`${base}/retrieve-commitment`)
    await retrieve(page, variation.reference)
    await fillAnswer(page, 'planning-reference', '26/00004/VAR')
    await submit(page, 'planning-reference')
    await expect(page.locator('.govuk-notification-banner')).toContainText(
      text('view-record', 'addedLinked').replace(
        '{reference}',
        variation.originalReference
      )
    )
    await expect(row).toContainText(
      `${variation.originalReference} (${text('view-record', 'linkedOriginal')})`
    )

    // and the original's record links back
    await row.getByRole('link', { name: variation.originalReference }).click()
    await expectHeading(page, 'view-record', {
      record: { reference: variation.originalReference }
    })
    await expect(row).toContainText(
      `${variation.reference} (${text('view-record', 'linkedVariation')})`
    )
    await row.getByRole('link', { name: variation.reference }).click()
    await expect(page).toHaveURL(
      `${base}/view-record?ref=${variation.reference}`
    )
  })

  test('the full certificate sits behind the record', async ({ page }) => {
    await signIn(page)
    await page.goto(`${base}/view-record?ref=${recorded.reference}`)
    await page
      .getByRole('button', { name: text('view-record', 'viewCertificate') })
      .click()
    await expect(page).toHaveURL(
      `${base}/certificate?ref=${recorded.reference}`
    )
    await expectHeading(page, 'certificate')
    await expect(page.locator('main')).toContainText(recorded.edp)
    await expect(page.locator('.app-boundary-map')).toHaveCount(1)

    const crumbs = page.locator('.govuk-breadcrumbs')
    // The trail ends on this page, as text rather than a link
    const current = crumbs.locator('[aria-current="page"]')
    await expect(current).toHaveText(heading('certificate'))
    await expect(current.getByRole('link')).toHaveCount(0)
    await crumbs.getByRole('link', { name: recorded.reference }).click()
    await expectHeading(page, 'view-record', { record: recorded })

    // The button beside the certificate leads back to the record too
    await page.goto(`${base}/certificate?ref=${recorded.reference}`)
    await page
      .getByRole('button', { name: text('certificate', 'backToRecord') })
      .click()
    await expectHeading(page, 'view-record', { record: recorded })
  })

  test('reviews a record, then sets its planning application stage', async ({
    page
  }) => {
    const forReview = waiting
    const viewPath = `${base}/view-record?ref=${forReview.reference}`
    const items = page.locator('.app-timeline__item')
    const radios = page.locator('input[name="new-status"]')
    await signIn(page)
    await addRecord(page, forReview)
    await page.goto(viewPath)
    const entries = await items.count()

    // In review: the three review options, none chosen
    await expect(radios).toHaveCount(3)
    await expect(page.locator('input[name="new-status"]:checked')).toHaveCount(
      0
    )
    await submit(page, 'view-record')
    await expectError(page, 'view-record', 'required')

    // Later keeps it In review, notes it on the timeline and returns to
    // the dashboard, which says so
    await answer(page, 'view-record', 'review-later')
    await submit(page, 'view-record')
    await expectHeading(page, 'dashboard')
    await expect(page.locator('.govuk-notification-banner')).toContainText(
      text('dashboard', 'updated').replace('{reference}', forReview.reference)
    )
    // with a link back to it
    await expect(
      page
        .locator('.govuk-notification-banner')
        .getByRole('link', { name: text('dashboard', 'viewRecord') })
    ).toHaveAttribute('href', viewPath)
    // and it leads the table of every record
    await page.goto(`${base}/records`)
    const row = page.locator('.app-staff-table tbody tr').first()
    await expect(row).toContainText(forReview.reference)
    await expect(row).toContainText(store.statuses['in-review'].label)
    await page.goto(viewPath)
    await expect(items).toHaveCount(entries + 1)
    await expect(items.first()).toContainText(
      text('view-record', 'timelineReviewLater')
    )

    // Reviewing moves it on: the options become the planning stages
    // possible from Applied, and the history says so in sentence case
    await answer(page, 'view-record', 'reviewed')
    await submit(page, 'view-record')
    await expectHeading(page, 'dashboard')
    await page.goto(viewPath)
    await expect(page.locator('h1 .govuk-tag')).toHaveText(
      store.statuses.reviewed.label
    )
    await expect(items.first()).toContainText(
      `${text('view-record', 'timelineStatus')} ${store.statuses.reviewed.label.toLowerCase()}`
    )
    await expect(radios).toHaveCount(3)
    for (const value of ['granted', 'refused', 'withdrawn']) {
      await expect(optionLocator(page, 'view-record', value)).toHaveCount(1)
    }
    await expect(page.locator('legend')).toHaveText(
      text('view-record', 'planningLegend')
    )
    await expect(page.locator('#new-status-hint')).toHaveCount(0)
    await submit(page, 'view-record')
    await expectError(page, 'view-record', 'stageRequired')
    await answer(page, 'view-record', 'refused')
    await submit(page, 'view-record')
    await expectHeading(page, 'dashboard')
    const stage = store.planningStages.refused
    await page.goto(`${base}/records`)
    await expect(row).toContainText(stage)
    await page.goto(viewPath)
    await expect(items).toHaveCount(entries + 3)
    await expect(items.first()).toContainText(
      `${text('view-record', 'timelineStage')} ${stage.toLowerCase()}`
    )
    await expect(page.locator('h1 .govuk-tag')).toHaveText(
      store.statuses.reviewed.label
    )
    // Refused: under appeal or under judicial review
    await expect(radios).toHaveCount(2)
    await expect(
      optionLocator(page, 'view-record', 'under-appeal')
    ).toHaveCount(1)
    await expect(
      optionLocator(page, 'view-record', 'judicial-review')
    ).toHaveCount(1)
  })

  test('rejecting asks why and is final', async ({ page }) => {
    const forReview = waiting
    const viewPath = `${base}/view-record?ref=${forReview.reference}`
    await signIn(page)
    await addRecord(page, forReview)
    await page.goto(viewPath)
    const entries = await page.locator('.app-timeline__item').count()

    await answer(page, 'view-record', 'rejected')
    await submit(page, 'view-record')
    await expectHeading(page, 'reject-commitment')
    await expect(page.locator('.govuk-warning-text')).toContainText(
      text('reject-commitment', 'rejectWarning')
    )
    // The link beside Confirm goes back without rejecting
    await actionLocator(page, 'reject-commitment', 'link').click()
    await expectHeading(page, 'view-record', { record: forReview })
    await answer(page, 'view-record', 'rejected')
    await submit(page, 'view-record')
    await submit(page, 'reject-commitment')
    await expectError(page, 'reject-commitment', 'required')
    await answer(page, 'reject-commitment', 'mismatch')
    await page
      .getByLabel(text('reject-commitment', 'commentLabel'), { exact: true })
      .fill('The boundary does not match the application')
    await submit(page, 'reject-commitment')
    await expectHeading(page, 'dashboard')

    await page.goto(viewPath)
    const rejected = store.statuses.rejected.label
    await expect(page.locator('h1 .govuk-tag')).toHaveText(rejected)
    const latest = page.locator('.app-timeline__item').first()
    await expect(latest).toContainText(
      `${text('view-record', 'timelineStatus')} ${rejected.toLowerCase()}`
    )
    await expect(latest).toContainText(option('reject-commitment', 'mismatch'))
    await expect(latest).toContainText(
      'The boundary does not match the application'
    )
    await expect(page.locator('.app-timeline__item')).toHaveCount(entries + 1)

    // A rejected record's status cannot change: a warning replaces the
    // radios
    await expect(page.locator('.govuk-warning-text')).toContainText(
      text('view-record', 'rejectedFinal')
    )
    await expect(optionLocator(page, 'view-record', 'rejected')).toHaveCount(0)
  })

  test('a granted application asks to hear of a judicial review', async ({
    page
  }) => {
    const granted = store.commitments.find(
      (entry) =>
        entry.record &&
        entry.record.status === 'reviewed' &&
        entry.record.planningStage === 'granted' &&
        store.planningTypes[entry.planningType] !== 'Outline'
    )
    await signIn(page)
    await page.goto(`${base}/view-record?ref=${granted.reference}`)

    // No radios: an inset with a link takes their place, and no reserved
    // matters, as it is not an outline application
    await expect(page.locator('input[name="new-status"]')).toHaveCount(0)
    const inset = page.locator('.govuk-inset-text')
    await expect(inset).toContainText(text('view-record', 'grantedText'))
    await expect(
      inset.getByRole('link', { name: text('view-record', 'judicialReview') })
    ).toHaveAttribute('href', '#')
    await expect(
      page.getByRole('button', {
        name: text('view-record', 'addReservedMatters')
      })
    ).toHaveCount(0)
  })

  test('granted asks for the planning decision details first', async ({
    page
  }) => {
    const applied = store.commitments.find(
      (entry) =>
        entry.record &&
        entry.record.status === 'reviewed' &&
        entry.record.planningStage === 'applied'
    )
    const viewPath = `${base}/view-record?ref=${applied.reference}`
    const items = page.locator('.app-timeline__item')
    await signIn(page)
    await page.goto(viewPath)
    const entries = await items.count()
    await answer(page, 'view-record', 'granted')
    await submit(page, 'view-record')

    // The reference starts as the planning application's
    await expectHeading(page, 'decision-reference')
    await expect(page.locator('.govuk-caption-l')).toContainText(
      applied.reference
    )
    await expect(answerBox(page, 'decision-reference')).toHaveValue(
      applied.record.planningReference
    )
    await submit(page, 'decision-reference')

    // Units and planning type start blank
    await expect(answerBox(page, 'decision-units')).toHaveValue('')
    await submit(page, 'decision-units')
    await expectError(page, 'decision-units')
    await fillAnswer(page, 'decision-units', '48')
    await submit(page, 'decision-units')
    await submit(page, 'decision-planning-type')
    await expectError(page, 'decision-planning-type')
    await answer(page, 'decision-planning-type', 'full')
    await submit(page, 'decision-planning-type')

    // The description is optional
    await expectHeading(page, 'decision-description')
    await fillAnswer(page, 'decision-description', 'Erection of 52 dwellings')
    await submit(page, 'decision-description')
    await expectHeading(page, 'decision-check-answers')
    const summary = page.locator('.govuk-summary-list')
    await expect(summary).toContainText(applied.record.planningReference)
    await expect(summary).toContainText(
      option('decision-planning-type', 'full')
    )

    // A change returns to the check page
    await changeLink(page, 'decision-check-answers', 'decision-units').click()
    await fillAnswer(page, 'decision-units', '52')
    await submit(page, 'decision-units')
    await expectHeading(page, 'decision-check-answers')
    await expect(summary).toContainText('52')

    // Nothing changes until Confirm, which sets the stage to Granted
    await page.goto(viewPath)
    await expect(items).toHaveCount(entries)
    await page.goBack()
    await act(page, 'decision-check-answers', 'submit')
    await expectHeading(page, 'dashboard')
    await page.goto(viewPath)
    await expect(items.first()).toContainText(
      `${text('view-record', 'timelineStage')} ${store.planningStages.granted.toLowerCase()}`
    )

    // The record's planning details show the decision's
    const details = page.locator('.govuk-summary-list').nth(1)
    await expect(details).toContainText(
      option('decision-planning-type', 'full')
    )
    await expect(details).toContainText('52')
    await expect(details).toContainText('Erection of 52 dwellings')
  })

  test('a granted outline application takes reserved matters', async ({
    page
  }) => {
    const outline = (entry) =>
      entry.record &&
      entry.record.status === 'reviewed' &&
      store.planningTypes[entry.planningType] === 'Outline'
    const notGranted = store.commitments.find(
      (entry) => outline(entry) && entry.record.planningStage === 'applied'
    )
    const granted = store.commitments.find(
      (entry) =>
        outline(entry) &&
        entry.record.planningStage === 'granted' &&
        (entry.record.reservedMatters || []).length
    )
    const addButton = page.getByRole('button', {
      name: text('view-record', 'addReservedMatters')
    })
    const startReservedMatters = async () => {
      await addButton.click()
      await expectHeading(page, 'reserved-matters-reference')
    }
    await signIn(page)

    // Not until the outline application is granted
    await page.goto(`${base}/view-record?ref=${notGranted.reference}`)
    await expect(addButton).toHaveCount(0)
    await answer(page, 'view-record', 'granted')
    await submit(page, 'view-record')
    await answerDecision(page)
    await page.goto(`${base}/view-record?ref=${notGranted.reference}`)
    await expect(addButton).toHaveCount(1)

    // A question a page, captioned with the record; Back returns to it
    await startReservedMatters()
    await expect(page.locator('.govuk-caption-l')).toContainText(
      notGranted.reference
    )
    await page.getByRole('link', { name: 'Back' }).click()
    await expectHeading(page, 'view-record', { record: notGranted })

    // One already granted lists its reserved matters in the planning
    // details
    const viewPath = `${base}/view-record?ref=${granted.reference}`
    await page.goto(viewPath)
    const [existing] = granted.record.reservedMatters
    const details = page.locator('.govuk-summary-list').nth(1)
    await expect(details).toContainText(existing.reference)
    await expect(details).toContainText(existing.description)
    const entries = await page.locator('.app-timeline__item').count()

    // Every question needs an answer; the same reference twice is refused
    await startReservedMatters()
    await submit(page, 'reserved-matters-reference')
    await expectError(page, 'reserved-matters-reference', 'required')
    await fillAnswer(page, 'reserved-matters-reference', existing.reference)
    await submit(page, 'reserved-matters-reference')
    await expectError(page, 'reserved-matters-reference', 'added')
    await fillAnswer(page, 'reserved-matters-reference', '2026/0577/REM')
    await submit(page, 'reserved-matters-reference')
    await submit(page, 'reserved-matters-matters')
    await expectError(page, 'reserved-matters-matters', 'required')

    // Landscaping alone does not change the number of units, so it is not
    // asked
    await answer(page, 'reserved-matters-matters', 'landscaping')
    await submit(page, 'reserved-matters-matters')
    await submit(page, 'reserved-matters-description')
    await expectError(page, 'reserved-matters-description', 'required')
    await fillAnswer(
      page,
      'reserved-matters-description',
      'Phase 2 (120 homes)'
    )
    await submit(page, 'reserved-matters-description')
    await expectHeading(page, 'reserved-matters-check-answers')
    await expect(
      changeLink(
        page,
        'reserved-matters-check-answers',
        'reserved-matters-units'
      )
    ).toHaveCount(0)

    // Adding layout asks for them, then returns to check the answers
    await changeLink(
      page,
      'reserved-matters-check-answers',
      'reserved-matters-matters'
    ).click()
    await answer(page, 'reserved-matters-matters', 'layout')
    await submit(page, 'reserved-matters-matters')
    await expectHeading(page, 'reserved-matters-units')
    await fillAnswer(page, 'reserved-matters-units', '120')
    await submit(page, 'reserved-matters-units')
    await expectHeading(page, 'reserved-matters-check-answers')
    await expect(page.locator('main')).toContainText('120')

    await act(page, 'reserved-matters-check-answers', 'submit')
    // Back on the dashboard, its banner linking to the commitment
    await expectHeading(page, 'dashboard')
    const banner = page.locator('.govuk-notification-banner')
    await expect(banner).toContainText(
      text('dashboard', 'updated').replace('{reference}', granted.reference)
    )
    await banner
      .getByRole('link', { name: text('dashboard', 'viewRecord') })
      .click()
    await expectHeading(page, 'view-record', { record: granted })
    await expect(details).toContainText(existing.reference)
    await expect(details).toContainText('2026/0577/REM')
    await expect(details).toContainText(store.reservedMatters.landscaping)
    await expect(details).toContainText(
      text('view-record', 'reservedMattersUnits').replace('{units}', '120')
    )
    await expect(details).toContainText('Phase 2 (120 homes)')
    const items = page.locator('.app-timeline__item')
    await expect(items).toHaveCount(entries + 1)
    await expect(items.first()).toContainText(
      text('view-record', 'timelineReservedMatters')
    )
    await expect(items.first()).toContainText('2026/0577/REM')
    // Still granted, ready for another
    await expect(addButton).toHaveCount(1)
  })

  test('a full planning application not linked with another record takes an amendment', async ({
    page
  }) => {
    const full = (entry) =>
      entry.record && store.planningTypes[entry.planningType] === 'Full'
    const linked = store.commitments.find(
      (entry) => full(entry) && entry.originalReference
    )
    const original = store.commitments.find(
      (entry) => entry.reference === linked.originalReference
    )
    const rejected = store.commitments.find(
      (entry) => full(entry) && entry.record.status === 'rejected'
    )
    const outline = store.commitments.find(
      (entry) =>
        entry.record && store.planningTypes[entry.planningType] === 'Outline'
    )
    const unlinked = store.commitments.find(
      (entry) =>
        full(entry) &&
        entry.record.status !== 'rejected' &&
        !entry.record.originalPlanningReference &&
        !entry.originalReference &&
        !store.commitments.some(
          (other) => other.record && other.originalReference === entry.reference
        )
    )
    const addButton = page.getByRole('button', {
      name: text('view-record', 'addAmendment')
    })
    const { rows } = pageOf('view-record').content
    const variationKey = rows.find(
      (row) =>
        row.when &&
        row.when.key === 'record.originalPlanningReference' &&
        row.when.truthy &&
        String(row.value).includes('record.planningReference }}')
    ).key
    await signIn(page)

    // Not for a record linked with another, a rejected one or an outline
    // application
    for (const entry of [linked, original, rejected, outline]) {
      await page.goto(`${base}/view-record?ref=${entry.reference}`)
      await expectHeading(page, 'view-record', { record: entry })
      await expect(addButton).toHaveCount(0)
    }

    // Back returns to the record
    const viewPath = `${base}/view-record?ref=${unlinked.reference}`
    await page.goto(viewPath)
    const entries = await page.locator('.app-timeline__item').count()
    await addButton.click()
    await expectHeading(page, 'planning-variation-reference')
    await page.getByRole('link', { name: 'Back' }).click()
    await expectHeading(page, 'view-record', { record: unlinked })

    await addButton.click()
    await submit(page, 'planning-variation-reference')
    await expectError(page, 'planning-variation-reference', 'required')
    await fillAnswer(page, 'planning-variation-reference', '2026/0610/VAR')
    await submit(page, 'planning-variation-reference')

    await expect(page).toHaveURL(viewPath)
    await expect(page.locator('.govuk-notification-banner')).toContainText(
      text('view-record', 'variationAdded')
    )
    await expect(
      page
        .locator('.govuk-summary-list__row')
        .filter({ hasText: '2026/0610/VAR' })
        .locator('.govuk-summary-list__key')
    ).toHaveText(variationKey)
    await expect(page.locator('main')).toContainText(
      unlinked.record.planningReference
    )
    const items = page.locator('.app-timeline__item')
    await expect(items).toHaveCount(entries + 1)
    await expect(items.first()).toContainText(
      text('view-record', 'timelineVariation')
    )
    await expect(items.first()).toContainText('2026/0610/VAR')
  })

  test('the dashboard’s cards open the records filtered to them', async ({
    page
  }) => {
    await signIn(page)
    await expectHeading(page, 'dashboard')
    await expect(page.locator('.govuk-back-link')).toHaveCount(0)

    const records = tableRecords({})
    const counted = [
      records.filter((r) => r.status.shown === 'for-review'),
      records.filter((r) => r.status.shown === 'in-review'),
      records.filter(
        (r) =>
          r.status.shown === 'reviewed' && r.planningStage.value === 'applied'
      ),
      records.filter(
        (r) =>
          r.status.shown === 'reviewed' && r.planningStage.value === 'granted'
      ),
      records.filter((r) => r.overdue),
      records.filter((r) => r.status.shown === 'rejected')
    ]
    const labels = [
      'forReviewCount',
      'inReviewCount',
      'reviewedActiveCount',
      'grantedCount',
      'overdueCount',
      'rejectedCount'
    ]
    const cards = page.locator('.app-staff-card')
    await expect(cards).toHaveCount(6)
    for (const [index, matching] of counted.entries()) {
      await expect(cards.nth(index)).toContainText(String(matching.length))
      await expect(cards.nth(index)).toContainText(
        text('dashboard', labels[index])
      )
    }

    // Overdue actions: the records page filtered to them
    await cards.nth(4).getByRole('link').click()
    await expectHeading(page, 'records')
    const rows = page.locator('.app-staff-table tbody tr')
    await expectRows(rows, counted[4])

    // The filter's button counts the filters set; clearing them shows
    // every record again
    const summary = page.locator('.app-staff-table-controls__filter')
    await expect(summary).toHaveText(`${text('records', 'filterSummary')} (1)`)
    // Clear filters sits beside the count (the filter's own is in its
    // closed popover)
    const clear = page
      .locator('.app-staff-table-footer')
      .getByRole('link', { name: text('records', 'clearFilters') })
    await clear.click()
    await expect(summary).toHaveText(text('records', 'filterSummary'))
    await expect(clear).toHaveCount(0)
    await expect(rows).toHaveCount(Math.min(records.length, RECORDS_PER_PAGE))

    // Reviewed with active planning applications: two filters at once
    await page.goto(`${base}/dashboard`)
    await cards.nth(2).getByRole('link').click()
    await expect(rows).toHaveCount(counted[2].length)
    await expect(summary).toHaveText(`${text('records', 'filterSummary')} (2)`)
    await expect(
      page.getByLabel(store.statuses.reviewed.label, { exact: true })
    ).toBeChecked()
    await expect(
      page.getByLabel(store.planningStages.applied, { exact: true })
    ).toBeChecked()
  })

  test('the records page searches, filters, sorts and pages the records', async ({
    page
  }) => {
    await signIn(page)
    await page.goto(`${base}/records`)
    await expectHeading(page, 'records')
    const records = tableRecords({})
    const rows = page.locator('.app-staff-table tbody tr')
    await expect(rows).toHaveCount(Math.min(records.length, RECORDS_PER_PAGE))

    // Sorting by a heading, then the other way; the pages keep the sort
    const heading = page.locator('.app-staff-table th', {
      hasText: text('records', 'columns').reference
    })
    await heading.getByRole('link').click()
    await expect(heading).toHaveAttribute('aria-sort', 'ascending')
    const references = records.map((record) => record.reference).sort()
    await expect(rows.first()).toContainText(references[0])
    await heading.getByRole('link').click()
    await expect(heading).toHaveAttribute('aria-sort', 'descending')
    await expect(rows.first()).toContainText(references[references.length - 1])
    await page.locator('.govuk-pagination__next a').click()
    await expect(page).toHaveURL(
      `${base}/records?_sort=reference&_dir=desc&_page=2`
    )
    const second = references
      .slice()
      .reverse()
      .slice(RECORDS_PER_PAGE, RECORDS_PER_PAGE * 2)
    await expect(rows).toHaveCount(second.length)
    await expect(rows.last()).toContainText(second[second.length - 1])

    // Filtering by planning application stage
    await page.locator('.app-staff-table-controls__filter').click()
    // Its Close button closes it again
    const filter = page.locator('#record-filters')
    await expect(filter).toBeVisible()
    await filter
      .getByRole('button', { name: text('records', 'filterClose') })
      .click()
    await expect(filter).toBeHidden()
    await page.locator('.app-staff-table-controls__filter').click()
    await page.getByLabel(store.planningStages.granted, { exact: true }).check()
    await page
      .getByRole('button', { name: text('records', 'applyFilters') })
      .click()
    const granted = records.filter(
      (record) => record.planningStage.value === 'granted'
    )
    await expect(rows).toHaveCount(granted.length)

    // Searching keeps the filter
    await page
      .getByLabel(text('records', 'searchLabel'), { exact: true })
      .fill(granted[0].developer)
    await page
      .getByRole('button', { name: text('records', 'searchButton') })
      .click()
    await expect(rows).toHaveCount(
      granted.filter((record) => record.developer === granted[0].developer)
        .length
    )

    // Searching from the dashboard for an NRL reference, typed however,
    // opens that commitment straight away
    const added = records.find((record) => !record.pending)
    await page.goto(`${base}/dashboard`)
    await page
      .getByLabel(text('dashboard', 'searchLabel'), { exact: true })
      .fill(added.reference.replace('-', ' ').toLowerCase())
    await page.keyboard.press('Enter')
    await expect(page).toHaveURL(
      `${base}/view-record?ref=${encodeURIComponent(added.reference)}`
    )

    // Any other search that finds one record focuses its link, so Enter
    // opens it
    const only = records.find(
      (record) =>
        !record.pending &&
        records.filter((other) => other.developer === record.developer)
          .length === 1
    )
    await page.goto(`${base}/dashboard`)
    await page
      .getByLabel(text('dashboard', 'searchLabel'), { exact: true })
      .fill(only.developer)
    await page.keyboard.press('Enter')
    await expectHeading(page, 'records')
    await expect(rows).toHaveCount(1)
    await expect(page.getByRole('link', { name: only.reference })).toBeFocused()
    await page.keyboard.press('Enter')
    await expect(page).toHaveURL(
      new RegExp(`ref=${encodeURIComponent(only.reference)}`)
    )

    await page.goto(`${base}/records?_q=no-such-record`)
    await expect(page.locator('main')).toContainText(
      text('records', 'noResults')
    )
    // An NRL reference nobody sent the council finds nothing too
    await page.goto(`${base}/records?_q=nrl%20999999`)
    await expect(page.locator('main')).toContainText(
      text('records', 'noResults')
    )
  })

  test('a commitment with no record yet is in the table, ready for its planning reference', async ({
    page
  }) => {
    await signIn(page)
    const pending = store.commitments.find(
      (entry) => entry.listed && !entry.record
    )
    // For review, saying its planning application reference is needed
    await page.goto(`${base}/records?_status=for-review`)
    const row = page
      .locator('.app-staff-table tbody tr')
      .filter({ hasText: pending.reference })
    await expect(row).toContainText(text('records', 'addPlanningReference'))
    await expect(row).toContainText(store.statuses['for-review'].label)
    await expect(
      row.getByRole('link', { name: pending.reference })
    ).toHaveAttribute('href', new RegExp('/retrieve-commitment\\?_add='))

    // Searching for its reference, typed however, goes straight to its
    // planning application reference, whose Back returns to the records
    // page
    await page.goto(
      `${base}/records?_q=${encodeURIComponent(pending.reference.replace('-', ' '))}`
    )
    await expectHeading(page, 'planning-reference')
    // with its NRL reference over the heading
    await expect(page.locator('h1 .govuk-caption-l')).toHaveText(
      pending.reference
    )
    await expect(page.locator('.govuk-back-link')).toHaveAttribute(
      'href',
      `${base}/records`
    )
    await fillAnswer(page, 'planning-reference', '26/00003/FUL')
    await submit(page, 'planning-reference')
    await expect(page).toHaveURL(
      new RegExp(`ref=${encodeURIComponent(pending.reference)}`)
    )

    // Now it is a record, In review, and searching for it opens it
    await page.goto(`${base}/records?_status=in-review`)
    const added = page
      .locator('.app-staff-table tbody tr')
      .filter({ hasText: pending.reference })
    await expect(added).not.toContainText(
      text('records', 'addPlanningReference')
    )
    await expect(added).toContainText(store.statuses['in-review'].label)
    await page.goto(
      `${base}/records?_q=${encodeURIComponent(pending.reference)}`
    )
    await expect(page).toHaveURL(
      `${base}/view-record?ref=${encodeURIComponent(pending.reference)}`
    )
  })

  test('the dashboard’s "Cards and table" copy variant keeps the table below the cards', async ({
    page
  }) => {
    await signIn(page)
    await page.goto(`${base}/dashboard?copy=table`)
    await expectHeading(page, 'dashboard')
    const records = tableRecords({})
    await expect(page.locator('.app-staff-table tbody tr')).toHaveCount(
      Math.min(records.length, RECORDS_PER_PAGE)
    )
    // Its overdue card filters the table on the same page
    await page.locator('.app-staff-card').nth(3).getByRole('link').click()
    await expect(page).toHaveURL(new RegExp(`${base}/dashboard\\?_overdue=1`))
    await expectRows(
      page.locator('.app-staff-table tbody tr'),
      records.filter((r) => r.overdue)
    )
  })

  test('a council with no records yet goes straight to adding one', async ({
    page
  }) => {
    await signIn(page, 'new-officer@scarfolk.gov.uk')
    await expectHeading(page, 'retrieve-commitment')
    // Nothing to go back to, and the dashboard sends the officer here too
    await expect(page.locator('.govuk-back-link')).toHaveCount(0)
    await page.goto(`${base}/dashboard`)
    await expectOnPage(page, 'retrieve-commitment')

    // The council's first record is the only one in the table
    await retrieve(page, recorded.reference)
    await expectHeading(page, 'planning-reference')
    await fillAnswer(page, 'planning-reference', '26/00002/FUL')
    await submit(page, 'planning-reference')
    await expectHeading(page, 'view-record', { record: recorded })
    await page.goto(`${base}/records`)
    await expectHeading(page, 'records')
    const rows = page.locator('.app-staff-table tbody tr')
    await expect(rows).toHaveCount(1)
    await expect(rows.first()).toContainText(recorded.reference)
  })

  test('the footer’s Reset all commitments forgets the session’s changes', async ({
    page
  }) => {
    await signIn(page)
    await page.goto(`${base}/retrieve-commitment`)
    await retrieve(page, waiting.reference)
    await fillAnswer(page, 'planning-reference', '26/00004/FUL')
    await submit(page, 'planning-reference')
    await expectHeading(page, 'view-record', { record: waiting })

    const reset = journey.research.find((link) =>
      link.href.endsWith('/reset-commitments')
    )
    await page.getByRole('link', { name: reset.text }).click()
    // Still signed in, on the dashboard, and the commitment is gone again
    await expectHeading(page, 'dashboard')
    await page.goto(`${base}/records?_q=${waiting.reference}`)
    await expect(page.locator('.app-staff-table tbody tr')).not.toContainText(
      '26/00004/FUL'
    )
    await page.goto(`${base}/view-record?ref=${waiting.reference}`)
    await expect(page.locator('main')).not.toContainText('26/00004/FUL')
  })

  test('signing out returns to the start page', async ({ page }) => {
    await signIn(page)
    await page.goto(`${base}/sign-out`)
    await expectOnPage(page, 'start')
    await page.goto(`${base}/dashboard`)
    await expectOnPage(page, 'one-login-email')
  })
})
