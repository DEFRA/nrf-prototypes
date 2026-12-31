const { test, expect } = require('@playwright/test')
const { copyOf } = require('./helpers/journey')
const {
  loadStore,
  tableRecords,
  findRecord,
  takesReservedMatters,
  commitmentOf,
  councilOf,
  MOCK_OFFICER,
  RECORDS_PER_PAGE
} = require('../../app/lib/lpa-manage-1/hooks')

/**
 * lpa-manage-1: a planning officer signs in with a passcode sent to their
 * email (mock TTP),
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
  pageOf,
  error
} = copyOf('lpa-manage-1')

const store = loadStore()
// A commitment sent to the council with no record yet (not a variation,
// which links to another record), and one it already has
const waiting = store.commitments.find(
  (entry) => entry.listed && !entry.record && !entry.originalReference
)
const recorded = store.commitments.find((entry) => entry.record)
// One sent to the council that has already expired (records.yaml keeps it
// two weeks past its expiry), as the pages show it
const expired = store.commitments.find(
  (entry) => entry.listed && !entry.record && entry.expires < new Date()
)
const expiredCommitment = commitmentOf(expired, {
  ...store,
  council: councilOf({})
})

// Signing in lands on the dashboard
// Answers the reserved matters questions from the first, and saves them
// on their check answers page, back on the record
async function addReservedMatters(page, answers) {
  await fillAnswer(page, 'reserved-matters-reference', answers.reference)
  await submit(page, 'reserved-matters-reference')
  await fillAnswer(page, 'reserved-matters-units', answers.units)
  await submit(page, 'reserved-matters-units')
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
  await answer(page, 'decision-commencement', 'no')
  await submit(page, 'decision-commencement')
  await act(page, 'decision-check-answers', 'submit')
  await expectHeading(page, 'dashboard')
}

async function signIn(page, email = 'officer@scarfolk.gov.uk') {
  await page.goto(`${base}/sign-in`)
  await expectOnPage(page, 'sign-in')
  await fillAnswer(page, 'sign-in', email)
  await submit(page, 'sign-in')
  await fillAnswer(page, 'sign-in-passcode', '123456')
  await submit(page, 'sign-in-passcode')
  await expectOnPage(page, 'dashboard')
}

// Adds the record for a commitment waiting to be added, found by searching
// the table for it: it starts In review
async function addRecord(page, entry) {
  await page.goto(`${base}/records?_q=${entry.reference}`)
  await expectHeading(page, 'planning-reference')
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
    await expectOnPage(page, 'sign-in')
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

  test('adds a commitment from the table', async ({ page }) => {
    await signIn(page)
    // Its NRL reference in the table for review leads to its planning
    // reference, which adds the record: no confirm or check your answers
    // page
    await page.goto(`${base}/records?_status=for-review`)
    await page.getByRole('link', { name: waiting.reference }).click()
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
    await addRecord(page, variation)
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

    // The details matching asks to confirm it with a tick box first; the
    // link beside Confirm goes back without changing anything
    await answer(page, 'view-record', 'reviewed')
    await submit(page, 'view-record')
    await expectHeading(page, 'confirm-review')
    await submit(page, 'confirm-review')
    await expectError(page, 'confirm-review', 'required')
    await act(page, 'confirm-review', 'link')
    await expectHeading(page, 'view-record', { record: forReview })
    await expect(page.locator('h1 .govuk-tag')).toHaveText(
      store.statuses['in-review'].label
    )

    // Confirming moves it on: the options become the planning stages
    // possible from Applied, and the history says so in sentence case
    await answer(page, 'view-record', 'reviewed')
    await submit(page, 'view-record')
    await answer(page, 'confirm-review', 'confirmed')
    await submit(page, 'confirm-review')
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
    // Refused asks to confirm it first; the link beside Confirm goes back
    // without changing anything
    await answer(page, 'view-record', 'refused')
    await submit(page, 'view-record')
    await expectHeading(page, 'planning-refused')
    await expect(page.locator('.govuk-warning-text')).toHaveCount(1)
    await act(page, 'planning-refused', 'link')
    await expectHeading(page, 'view-record', { record: forReview })
    await answer(page, 'view-record', 'refused')
    await submit(page, 'view-record')
    await act(page, 'planning-refused', 'submit')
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
    // Refused: an inset asking to hear of a judicial review takes the
    // radios' place
    await expect(radios).toHaveCount(0)
    const inset = page.locator('.govuk-inset-text')
    await expect(inset).toContainText(text('view-record', 'refusedText'))
    await expect(
      inset.getByRole('link', { name: text('view-record', 'judicialReview') })
    ).toHaveCount(1)
  })

  test('withdrawing warns about the email and is final', async ({ page }) => {
    const reviewed = store.commitments.find(
      (entry) =>
        entry.record &&
        entry.record.status === 'reviewed' &&
        (entry.record.planningStage || 'applied') === 'applied'
    )
    const viewPath = `${base}/view-record?ref=${reviewed.reference}`
    await signIn(page)
    await page.goto(viewPath)
    const entries = await page.locator('.app-timeline__item').count()

    await answer(page, 'view-record', 'withdrawn')
    await submit(page, 'view-record')
    await expectHeading(page, 'withdraw-commitment')
    await expect(page.locator('.govuk-warning-text')).toHaveCount(1)
    await act(page, 'withdraw-commitment', 'submit')
    await expectHeading(page, 'dashboard')

    await page.goto(viewPath)
    const withdrawn = store.statuses.withdrawn.label
    await expect(page.locator('h1 .govuk-tag')).toHaveText(withdrawn)
    await expect(page.locator('.app-timeline__item')).toHaveCount(entries + 1)
    const latest = page.locator('.app-timeline__item').first()
    await expect(latest).toContainText(
      `${text('view-record', 'timelineStatus')} ${withdrawn.toLowerCase()}`
    )
    await expect(latest).toContainText(text('withdraw-commitment', 'emailSent'))
    // Final, like rejecting: a warning replaces the radios
    await expect(page.locator('.govuk-warning-text')).toContainText(
      text('view-record', 'withdrawnFinal')
    )
    await expect(page.locator('input[name="new-status"]')).toHaveCount(0)
  })

  test('rejecting asks which details do not match and is final', async ({
    page
  }) => {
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
    // Other opens a text box, which cannot be left empty
    const other = page.getByLabel(text('reject-commitment', 'otherLabel'), {
      exact: true
    })
    await expect(other).toBeHidden()
    await answer(page, 'reject-commitment', 'units')
    await answer(page, 'reject-commitment', 'other')
    await submit(page, 'reject-commitment')
    await expectError(page, 'reject-commitment', 'otherRequired')
    await expect(
      optionLocator(page, 'reject-commitment', 'units')
    ).toBeChecked()
    await expect(other).toBeVisible()
    await other.fill('The access road is different')
    await submit(page, 'reject-commitment')
    await expectHeading(page, 'dashboard')

    await page.goto(viewPath)
    const rejected = store.statuses.rejected.label
    await expect(page.locator('h1 .govuk-tag')).toHaveText(rejected)
    const latest = page.locator('.app-timeline__item').first()
    await expect(latest).toContainText(
      `${text('view-record', 'timelineStatus')} ${rejected.toLowerCase()}`
    )
    await expect(latest).toContainText(option('reject-commitment', 'units'))
    await expect(latest).toContainText('The access road is different')
    await expect(page.locator('.app-timeline__item')).toHaveCount(entries + 1)

    // A rejected record's status cannot change: a warning replaces the
    // radios
    await expect(page.locator('.govuk-warning-text')).toContainText(
      text('view-record', 'rejectedFinal')
    )
    await expect(optionLocator(page, 'view-record', 'rejected')).toHaveCount(0)

    // The email to the developer gives the details and what was typed
    await page.goto(`${base}/rejected-email`)
    const email = page.locator('main')
    await expect(email).toContainText(forReview.reference)
    await expect(email).toContainText(option('reject-commitment', 'units'))
    await expect(email).toContainText('The access road is different')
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

  test('a commitment sent to two councils shows the other’s and waits for it once granted', async ({
    page
  }) => {
    // Its red line boundary is in another council's area too, and that
    // council has already added and reviewed it
    const shared = store.commitments.find(
      (entry) => entry.listed && entry.alsoSentTo
    )
    const other = shared.alsoSentTo.councils[0]
    const words = (key) =>
      text('view-record', key)
        .replace('{council}', other.name)
        .replace('{reference}', other.planningReference)
    await signIn(page)
    await addRecord(page, shared)

    // The banner says so, the record is flagged and both councils'
    // planning application references are listed, the other's first
    await expect(page.locator('.govuk-notification-banner')).toContainText(
      words('addedCrossBoundary')
    )
    await expect(page.locator('.govuk-inset-text').first()).toHaveText(
      words('alsoSentTo')
    )
    const references = page
      .locator('.govuk-summary-list__row')
      .filter({ hasText: other.planningReference })
      .locator('.govuk-summary-list__value')
    await expect(references).toContainText(
      `${other.planningReference} (${other.name})`
    )
    await expect(references).toContainText('26/00005/FUL')
    // and the other council's steps are on the history, under its name
    const items = page.locator('.app-timeline__item')
    await expect(items).toHaveCount(1 + shared.alsoSentTo.history.length)
    await expect(items.last().locator('.app-timeline__byline')).toContainText(
      `(${other.name})`
    )
    await expect(items.last()).toContainText(other.planningReference)

    // Reviewed and granted here, it waits for the other council in place
    // of the judicial review inset
    await answer(page, 'view-record', 'reviewed')
    await submit(page, 'view-record')
    await answer(page, 'confirm-review', 'confirmed')
    await submit(page, 'confirm-review')
    await page.goto(`${base}/view-record?ref=${shared.reference}`)
    await answer(page, 'view-record', 'granted')
    await submit(page, 'view-record')
    await answerDecision(page, 'full')
    await page.goto(`${base}/view-record?ref=${shared.reference}`)
    await expect(page.locator('.govuk-inset-text').last()).toHaveText(
      words('waitingForCouncil')
    )
    await expect(
      page.getByRole('link', { name: text('view-record', 'judicialReview') })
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

    // Yes to a commencement date asks for a real one
    const commencement = 'decision-commencement'
    await expectHeading(page, commencement)
    await submit(page, commencement)
    await expectError(page, commencement)
    await answer(page, commencement, 'yes')
    await submit(page, commencement)
    await expectError(page, commencement, 'dateRequired')
    await page.getByLabel('Day').fill('31')
    await page.getByLabel('Month').fill('2')
    await page.getByLabel('Year').fill('2027')
    await submit(page, commencement)
    await expectError(page, commencement, 'dateInvalid')
    await page.getByLabel('Day').fill('1')
    await page.getByLabel('Month').fill('3')
    await submit(page, commencement)
    await expectHeading(page, 'decision-check-answers')
    const summary = page.locator('.govuk-summary-list')
    await expect(summary).toContainText(applied.record.planningReference)
    await expect(summary).toContainText(
      option('decision-planning-type', 'full')
    )
    await expect(summary).toContainText('1 March 2027')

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
    await expect(details).toContainText('1 March 2027')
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

    // The reference and units need an answer (the description is
    // optional); the same reference twice is refused
    await startReservedMatters()
    await submit(page, 'reserved-matters-reference')
    await expectError(page, 'reserved-matters-reference', 'required')
    await fillAnswer(page, 'reserved-matters-reference', existing.reference)
    await submit(page, 'reserved-matters-reference')
    await expectError(page, 'reserved-matters-reference', 'added')
    await fillAnswer(page, 'reserved-matters-reference', '2026/0577/REM')
    await submit(page, 'reserved-matters-reference')
    await submit(page, 'reserved-matters-units')
    await expectError(page, 'reserved-matters-units', 'required')
    await fillAnswer(page, 'reserved-matters-units', '100')
    await submit(page, 'reserved-matters-units')
    await fillAnswer(
      page,
      'reserved-matters-description',
      'Phase 2 (120 homes)'
    )
    await submit(page, 'reserved-matters-description')
    await expectHeading(page, 'reserved-matters-check-answers')

    // Changing the number of units returns to check the answers
    await changeLink(
      page,
      'reserved-matters-check-answers',
      'reserved-matters-units'
    ).click()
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

  test('a granted hybrid application takes reserved matters and an amendment', async ({
    page
  }) => {
    const hybrid = store.commitments.find(
      (entry) =>
        entry.record &&
        store.planningTypes[entry.planningType] === 'Hybrid' &&
        entry.record.planningStage === 'granted'
    )
    const viewPath = `${base}/view-record?ref=${hybrid.reference}`
    const button = (key) =>
      page.getByRole('button', { name: text('view-record', key) })
    await signIn(page)

    await page.goto(viewPath)
    await button('addReservedMatters').click()
    await expectHeading(page, 'reserved-matters-reference')
    await addReservedMatters(page, {
      reference: '2026/0633/REM',
      units: '150',
      description: 'Phase 2'
    })
    await page.goto(viewPath)
    await expect(page.locator('.govuk-summary-list').nth(1)).toContainText(
      '2026/0633/REM'
    )

    await button('addAmendment').click()
    await fillAnswer(page, 'planning-variation-reference', '2026/0640/VAR')
    await submit(page, 'planning-variation-reference')
    await expect(page).toHaveURL(viewPath)
    await expect(page.locator('.govuk-summary-list').nth(1)).toContainText(
      '2026/0640/VAR'
    )

    // The original permission stands while the amendment is decided, so
    // reserved matters can still be added
    await button('addReservedMatters').click()
    await expectHeading(page, 'reserved-matters-reference')
  })

  test('a hybrid application amended before it is granted takes no reserved matters', () => {
    const hybrid = store.commitments.find(
      (entry) =>
        entry.record && store.planningTypes[entry.planningType] === 'Hybrid'
    )
    const amended = (history) =>
      findRecord(
        {
          lpaRecords: {
            [hybrid.reference]: {
              ...hybrid.record,
              commitment: hybrid,
              planningStage: 'applied',
              originalPlanningReference: hybrid.record.planningReference,
              history
            }
          }
        },
        hybrid.reference
      )
    const { history } = hybrid.record
    const ungranted = history.filter((event) => event.stage !== 'granted')
    expect(takesReservedMatters(amended(history))).toBe(true)
    expect(takesReservedMatters(amended(ungranted))).toBe(false)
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
      records.filter((r) => ['rejected', 'withdrawn'].includes(r.status.shown))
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
    ).toHaveAttribute('href', new RegExp('/planning-reference\\?_add='))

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

    // Its planning reference page, or any other reference's, now opens the
    // dashboard
    for (const reference of [pending.reference, 'NRL-999999']) {
      await page.goto(`${base}/planning-reference?_add=${reference}`)
      await expectHeading(page, 'dashboard')
    }
  })

  test('an expired commitment received after it expired is rejected', async ({
    page
  }) => {
    const question = 'received-before-expiry'
    await signIn(page)
    // Searching for its NRL reference opens the question, not the planning
    // reference
    await page.goto(`${base}/records?_q=${expired.reference}`)
    await expectHeading(page, question, { commitment: expiredCommitment })

    await submit(page, question)
    await expect(page.locator('.govuk-error-summary')).toContainText(
      error(question).replace('{expiry}', expiredCommitment.expires)
    )

    // No warns that it will be rejected, and Continue rejects it
    const warning = page.getByText(text(question, 'rejectWarning'))
    await expect(warning).toBeHidden()
    await answer(page, question, 'no')
    await expect(warning).toBeVisible()
    await submit(page, question)
    await expectHeading(page, 'dashboard')

    await page.goto(`${base}/view-record?ref=${expired.reference}`)
    await expect(page.locator('h1 .govuk-tag')).toHaveText(
      store.statuses.rejected.label
    )
    await expect(page.locator('.app-timeline')).toContainText(
      text(question, 'rejectReason')
    )
    // The council never saw its details: the record shows only its
    // history and the warning, with no certificate to open
    await expect(page.locator('.govuk-summary-list')).toHaveCount(0)
    await expect(page.locator('.app-boundary-map')).toHaveCount(0)
    await expect(page.locator('main')).toContainText(
      text('view-record', 'rejectedFinal')
    )
    await page.goto(`${base}/certificate?ref=${expired.reference}`)
    await expect(page).toHaveURL(`${base}/view-record?ref=${expired.reference}`)
    // and the table dashes them out
    await page.goto(`${base}/records?_status=rejected`)
    const row = page
      .locator('.app-staff-table tbody tr')
      .filter({ hasText: expired.reference })
    await expect(row).not.toContainText(expired.developer)
    await expect(row.locator('td').filter({ hasText: '—' })).toHaveCount(4)
  })

  test('an expired commitment received before it expired is added as usual', async ({
    page
  }) => {
    const question = 'received-before-expiry'
    await signIn(page)
    await page.goto(`${base}/records?_q=${expired.reference}`)
    await answer(page, question, 'yes')
    await submit(page, question)
    await expectHeading(page, 'planning-reference')
    await fillAnswer(page, 'planning-reference', '26/00031/FUL')
    await submit(page, 'planning-reference')
    await expect(page).toHaveURL(`${base}/view-record?ref=${expired.reference}`)
    await expect(page.locator('h1 .govuk-tag')).toHaveText(
      store.statuses['in-review'].label
    )
  })

  test('the footer’s Reset all commitments forgets the session’s changes', async ({
    page
  }) => {
    await signIn(page)
    await addRecord(page, waiting)

    const reset = journey.research.find((link) =>
      link.href.endsWith('/reset-commitments')
    )
    await page.getByRole('link', { name: reset.text }).click()
    // Still signed in, on the dashboard, and the commitment is waiting for
    // review again
    await expectHeading(page, 'dashboard')
    await page.goto(`${base}/records?_status=for-review`)
    await expect(
      page
        .locator('.app-staff-table tbody tr')
        .filter({ hasText: waiting.reference })
    ).toContainText(text('records', 'addPlanningReference'))
    await page.goto(`${base}/view-record?ref=${waiting.reference}`)
    await expectHeading(page, 'dashboard')
  })

  test('signing out returns to the start page', async ({ page }) => {
    await signIn(page)
    await page.goto(`${base}/sign-out`)
    await expectOnPage(page, 'start')
  })

  test('a link to a record opens it without signing in first', async ({
    page
  }) => {
    await page.goto(`${base}/view-record?ref=${recorded.reference}`)
    await expect(page).toHaveURL(/\/view-record\?ref=/)
    await expect(page.locator('h1')).toContainText(recorded.reference)
    await expect(page.locator('.app-staff-header')).toContainText(MOCK_OFFICER)
  })
})
