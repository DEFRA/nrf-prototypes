const { test, expect } = require('@playwright/test')
const {
  toFlowGraph,
  journeyGroups,
  journeySections,
  exportSections,
  exportScreens,
  copyVariants,
  previewVariants
} = require('../../app/lib/journey-engine')
const { copyOf, gotoTools } = require('./helpers/journey')
const {
  EDP_NAME,
  loadCertificates
} = require('../../app/lib/nrf-request-to-use-1-1/hooks')
const { levyFor } = require('../../app/lib/edps')
const {
  requestToUse,
  retrieveQuote,
  expectEmailChrome,
  acceptAndSkipVariation,
  chooseDefraUserType,
  signIn,
  continueWithEmail,
  chooseOrganisation,
  reachSignIn
} = require('./helpers/request-to-use')

/**
 * nrf-request-to-use-1-1: retrieving a quote, accepting the levy, signing in
 * with the mock GOV.UK One Login and getting a commitment certificate.
 *
 * Page list, headings, labels, links and error text come from
 * content/nrf-request-to-use-1-1 through the helpers, so these tests follow
 * the journey definition and survive a reword.
 */

const {
  journey,
  base,
  answer,
  option,
  optionLocator,
  fillAnswer,
  answerBox,
  fillField,
  submit,
  act,
  actionLocator,
  link,
  followLink,
  followResearchLink,
  researchLink,
  changeLink,
  expectHeading,
  expectError,
  expectBodyCopy,
  caption,
  heading,
  notificationTitle,
  rowKey,
  rowValue,
  expectFieldError
} = requestToUse

// The development details are the quote journey's own pages, borrowed
// with the way back in `nav` (see content/README.md)
const quote = copyOf('nrf-quote-7-1')
const quotePath = quote.base

function escapeRegExp(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

test.describe('nrf-request-to-use-1-1 preview mode', () => {
  for (const page of journey.pages) {
    test(`${page.id} renders with sample data`, async ({ page: browser }) => {
      const response = await browser.goto(`${page.path}?preview=1`)
      expect(response.status()).toBe(200)
      await expect(browser.locator('.govuk-template')).toBeVisible()
      const headingSelector =
        page.type === 'confirmation'
          ? '.govuk-panel__title'
          : page.type === 'custom'
            ? 'body'
            : 'h1'
      // Up to the first placeholder: a heading may carry an answer
      // ("Your registration for {{ account.businessName }} is complete")
      await expect(browser.locator(headingSelector).first()).toContainText(
        page.content.heading
          .split('{{')[0]
          .replace(/\s+/g, ' ')
          .trim()
          .slice(0, 40)
      )
    })
  }

  test('a preview shows the user signed in only after signing in', async ({
    page
  }) => {
    for (const id of ['review-quote-details', 'sign-in-method']) {
      await page.goto(`${journey.byId.get(id).path}?preview=1`)
      await expect(page.getByRole('link', { name: 'Sign out' })).toHaveCount(0)
    }
    for (const id of ['developer-details', 'check-your-answers']) {
      await page.goto(`${journey.byId.get(id).path}?preview=1`)
      await expect(page.getByRole('link', { name: 'Sign out' })).toHaveCount(1)
    }
  })

  test('an account left in the session shows signed in only after signing in', async ({
    page
  }) => {
    await reachSignIn(page)
    await signIn(page, 'agent@example.com')
    await continueWithEmail(page, 'agent@example.com')
    await chooseOrganisation(page, 'oakwood')
    await expect(page).toHaveURL(`${base}/developer-details`)
    await expect(page.locator('.app-organisation-bar')).toHaveCount(1)

    // Back at the start of the journey, or on its frozen handoff copy, the
    // account is still in the session but the header is signed out
    for (const url of [
      `${base}/start`,
      `${base}/email-sent`,
      `/handoffs/nrf-request-to-use-1-1/latest/email-sent`
    ]) {
      await page.goto(url)
      await expect(page.getByRole('link', { name: 'Sign out' })).toHaveCount(0)
      await expect(page.locator('.app-organisation-bar')).toHaveCount(0)
    }
    await page.goto(`${base}/developer-details`)
    await expect(page.getByRole('link', { name: 'Sign out' })).toHaveCount(1)
  })

  test('check your answers shows the original application for a variation', async ({
    page
  }) => {
    // The sample answers are a variation of a committed application
    await page.goto(`${journey.byId.get('check-your-answers').path}?preview=1`)
    for (const target of ['original-committed', 'original-reference']) {
      await expect(page.locator('main')).toContainText(
        rowKey('check-your-answers', target)
      )
    }
  })

  test('a form page previews one error per required field', async ({
    page
  }) => {
    const form = journey.byId.get('developer-details')
    await page.goto(`${form.path}?preview=1&error=1`)
    const required = form.content.fields.filter((field) => !field.optional)
    const links = page.locator('.govuk-error-summary__list a')
    await expect(links).toHaveCount(required.length)
    for (const field of required) {
      await expect(page.locator(`a[href="#${field.name}"]`)).toHaveCount(1)
    }
  })
})

test.describe('nrf-request-to-use-1-1 validation', () => {
  test('empty submission re-renders with the page error', async ({ page }) => {
    const question = journey.byId.get('have-nrl-reference')
    const response = await page.request.post(question.path, { form: {} })
    expect(response.status()).toBe(200)
    const html = await response.text()
    expect(html).toContain('There is a problem')
    expect(html).toContain(question.content.errors.required)
  })

  test('the reference must look like NRL-123456', async ({ page }) => {
    const reference = journey.byId.get('quote-reference')
    for (const value of ['ABC', 'NRF-123456', '123456', 'NRL123456']) {
      const bad = await page.request.post(reference.path, {
        form: { 'nrf-reference': value }
      })
      expect(await bad.text()).toContain(reference.content.errors.format)
    }
    for (const value of ['NRL-123456', 'nrl-123456']) {
      const good = await page.request.post(reference.path, {
        form: { 'nrf-reference': value },
        maxRedirects: 0
      })
      expect(good.status()).toBe(303)
      expect(good.headers().location).toBe(`${base}/email`)
    }
  })

  test('the password page needs a password and never keeps it', async ({
    page
  }) => {
    const password = journey.byId.get('one-login-password')
    const response = await page.request.post(password.path, { form: {} })
    expect(await response.text()).toContain(password.content.errors.required)
    expect(password.sessionKey).toBeUndefined()
    expect(password.field.startsWith('_')).toBe(true)
  })
})

test.describe('nrf-request-to-use-1-1 happy paths', () => {
  test('a company signs in, gives its address and gets a certificate', async ({
    page
  }) => {
    await retrieveQuote(page)
    // The fixture quote's answers show as their option labels
    const summary = page.locator('.govuk-summary-list')
    await expect(summary).toContainText(quote.option('planning-type', 'full'))
    await expect(summary).toContainText('100')
    await expect(summary).toContainText('Added')
    await expect(summary).toContainText('jane@example.com')

    await submit(page, 'review-quote-details')
    await expect(page).toHaveURL(`${base}/accept-levy`)
    await expect(page.locator('main')).toContainText(
      `£${levyFor(100, EDP_NAME)}`
    )
    await answer(page, 'accept-levy', 'Yes')
    await submit(page, 'accept-levy')
    await expect(page).toHaveURL(`${base}/variation`)

    await answer(page, 'variation', 'No')
    await submit(page, 'variation')
    // The organisation guidance offers the employee invitation email as a
    // user research link, followed in this tab instead of Continue
    await answer(page, 'defra-account-user-type', 'organisation')
    await submit(page, 'defra-account-user-type')
    await expect(page).toHaveURL(`${base}/defra-account-organisation`)
    const invitation = page
      .locator('.app-footer--research')
      .getByRole('link', { name: 'Employee invitation email' })
    await expect(invitation).toHaveAttribute(
      'href',
      `${base}/defra-account-employee-email`
    )
    await expect(invitation).not.toHaveAttribute('target', '_blank')
    // Opening it makes them an invited employee: signing in skips the
    // Defra account registration
    await invitation.click()
    await expect(page).toHaveURL(`${base}/defra-account-employee-email`)
    await expect(page.locator('main')).toContainText('jane@example.com')
    await followLink(page, 'defra-account-employee-email', './$next')
    await signIn(page, 'company@example.com')
    await continueWithEmail(page, 'company@example.com')
    await expect(page).toHaveURL(`${base}/org-address`)
    await expectBodyCopy(page, 'org-address', 'business or organisation')

    // Only the address is asked for: the name comes from the account
    await expect(page.getByRole('textbox')).toHaveCount(5)
    await fillField(page, 'org-address', 'address-line-1', '53 Business Lane')
    await fillField(page, 'org-address', 'town', 'Business')
    await fillField(page, 'org-address', 'postcode', 'LP1 7RF')
    await submit(page, 'org-address')
    await expect(page).toHaveURL(`${base}/review-your-details`)
    await expect(page.locator('.govuk-summary-list')).toContainText(
      'Trevor Barker'
    )
    await expect(
      changeLink(page, 'review-your-details', 'org-address')
    ).toHaveAttribute(
      'href',
      `${base}/org-address?change=true&nav=review-your-details`
    )
    await expect(page.locator('.govuk-summary-list')).toContainText(
      'Fenland Homes'
    )
    await expect(page.locator('.govuk-summary-list')).toContainText(
      '53 Business Lane'
    )
    await submit(page, 'review-your-details')
    await expect(page).toHaveURL(`${base}/read-this`)
    await submit(page, 'read-this')
    await expect(page).toHaveURL(`${base}/check-your-answers`)
    await expect(page.locator('main')).toContainText(
      rowKey('check-your-answers', 'org-address')
    )
    await expect(page.locator('main')).toContainText('Trevor Barker')
    // Not a variation, so nothing about an original application
    for (const target of ['original-committed', 'original-reference']) {
      await expect(page.locator('main')).not.toContainText(
        rowKey('check-your-answers', target)
      )
    }

    // Everyone confirms the declaration box before submitting; it is
    // required and the Delete link is the way out
    await expect(
      actionLocator(page, 'check-your-answers', 'destructive')
    ).toHaveAttribute(
      'href',
      `${quotePath}/delete-quote?nav=${base}/check-your-answers`
    )
    await submit(page, 'check-your-answers')
    await expect(page).toHaveURL(`${base}/check-your-answers`)
    await expectError(page, 'check-your-answers')
    await answer(page, 'check-your-answers', 'Yes')
    await submit(page, 'check-your-answers')
    await expect(page).toHaveURL(`${base}/confirmation`)
    await expect(page.locator('.govuk-panel__body')).toContainText('NRL-')

    // The email and certificate are user research links in the footer
    await followResearchLink(page, 'confirmation', 'request-email')
    await expect(page).toHaveURL(`${base}/request-email`)
    await expectEmailChrome(page)
    await expectHeading(page, 'request-email')
    // The email links to the certificate itself
    await expect(
      page.locator(`main a[href="${base}/commitment-certificate"]`)
    ).toHaveCount(1)

    await page.goBack()
    await followResearchLink(page, 'confirmation', 'commitment-certificate')
    await expect(page).toHaveURL(`${base}/commitment-certificate`)
    await expectHeading(page, 'commitment-certificate')
    await expect(page.locator('.app-boundary-map')).toHaveCount(1)
    // On the service's own layout, with no way back (it opens from the email)
    await expect(page.locator('.govuk-phase-banner')).toHaveCount(1)
    await expect(page.locator('.govuk-back-link')).toHaveCount(0)
    await expect(page.locator('main')).toContainText('Trevor Barker')
    await expect(page.locator('main')).toContainText('53 Business Lane')

    // The print link beside it opens the browser's print window. The page
    // file can switch it off (a # before `printLink`), and the column then
    // collapses unless it also has a contents list
    const { printLink, contentsTitle } = journey.byId.get(
      'commitment-certificate'
    ).content.text
    if (printLink) {
      await page.evaluate(() => {
        window.printed = 0
        window.print = () => {
          window.printed += 1
        }
      })
      await page.getByRole('button', { name: printLink }).click()
      expect(await page.evaluate(() => window.printed)).toBe(1)
    } else {
      await expect(page.locator('.app-print-link')).toHaveCount(0)
      if (!contentsTitle) {
        await expect(page.locator('.app-certificate__aside')).toHaveCount(0)
      }
    }
  })

  test('an agent enters the developer details and can sign out', async ({
    page
  }) => {
    await retrieveQuote(page)
    await submit(page, 'review-quote-details')
    await expect(page).toHaveURL(`${base}/accept-levy`)
    await answer(page, 'accept-levy', 'Yes')
    await submit(page, 'accept-levy')
    await expect(page).toHaveURL(`${base}/variation`)
    await answer(page, 'variation', 'Yes')
    await submit(page, 'variation')
    await expect(page).toHaveURL(`${base}/original-committed`)
    await answer(page, 'original-committed', 'Yes')
    await submit(page, 'original-committed')
    await expect(page).toHaveURL(`${base}/original-reference`)
    await fillAnswer(page, 'original-reference', 'NRL-000001')
    await submit(page, 'original-reference')

    // Who the levy is being requested for comes after the variation
    // questions and walks back through them
    await expect(page).toHaveURL(`${base}/defra-account-user-type`)
    await expectHeading(page, 'defra-account-user-type')
    await expect(
      page.getByRole('link', { name: 'Back', exact: true })
    ).toHaveAttribute('href', `${base}/original-reference`)
    // The answer is required
    await submit(page, 'defra-account-user-type')
    await expectError(page, 'defra-account-user-type')
    await answer(page, 'defra-account-user-type', 'agent')
    await submit(page, 'defra-account-user-type')
    await expect(page).toHaveURL(`${base}/defra-account-agent`)
    await expectHeading(page, 'defra-account-agent')
    await expect(
      page.getByRole('link', { name: 'Back', exact: true })
    ).toHaveAttribute('href', `${base}/defra-account-user-type`)
    await submit(page, 'defra-account-agent')

    // The invitation email from the client's Defra account, addressed to
    // the email given to retrieve the quote, then its link carries on to
    // signing in
    await expect(page).toHaveURL(`${base}/defra-account-agent-email`)
    await expectHeading(page, 'defra-account-agent-email')
    await expectBodyCopy(
      page,
      'defra-account-agent-email',
      'using the email address jane@example.com',
      { retrievalEmail: 'jane@example.com' }
    )
    await followLink(page, 'defra-account-agent-email', './$next')
    await expect(page).toHaveURL(`${base}/sign-in-method`)
    // Reached from the link in the invitation email: nothing to go back to
    await expect(
      page.getByRole('link', { name: 'Back', exact: true })
    ).toHaveCount(0)

    // The account type follows the answer, not the email
    await signIn(page, 'company@example.com')
    await continueWithEmail(page, 'company@example.com')

    // Signed in as an agent: which organisation they represent, before the
    // developer details. The answer is required. The last option stands
    // for the research participant's organisation: with none given it
    // shows the stand-in, as the header does
    await expect(page).toHaveURL(`${base}/defra-choose-organisation`)
    await expectHeading(page, 'defra-choose-organisation')
    // A Defra ID page: its own chrome, no organisation bar yet
    await expect(page).toHaveTitle(/Defra account - GOV.UK$/)
    await expect(page.locator('.app-organisation-bar')).toHaveCount(0)
    await expect(
      optionLocator(page, 'defra-choose-organisation', 'participant')
    ).toHaveCount(1)
    await submit(page, 'defra-choose-organisation')
    await expectError(page, 'defra-choose-organisation')
    await answer(page, 'defra-choose-organisation', 'oakwood')
    await submit(page, 'defra-choose-organisation')

    // The organisation chosen shows in the header from here on
    await expect(page).toHaveURL(`${base}/developer-details`)
    await expect(
      page.getByRole('link', { name: 'Back', exact: true })
    ).toHaveAttribute('href', `${base}/defra-choose-organisation`)
    await expect(page.locator('.app-organisation-bar')).toContainText(
      option('defra-choose-organisation', 'oakwood')
    )
    await expect(
      page.locator('.govuk-service-navigation').getByRole('link', {
        name: 'Sign out'
      })
    ).toHaveCount(1)

    await fillField(page, 'developer-details', 'full-name', 'A Developer')
    await fillField(
      page,
      'developer-details',
      'address-line-1',
      'Development Road'
    )
    await fillField(page, 'developer-details', 'town', 'Development')
    await fillField(page, 'developer-details', 'postcode', 'DV1 6RP')
    await submit(page, 'developer-details')
    await expect(page).toHaveURL(`${base}/review-developer-details`)
    // The organisation bar is on the developer details page only
    await expect(page.locator('.app-organisation-bar')).toHaveCount(0)
    await expect(page.locator('.govuk-summary-list')).toContainText(
      'A Developer'
    )
    // The business name is the organisation chosen, which the agent cannot
    // change here (the header's Change organisation is the way)
    await expect(page.locator('.govuk-summary-list')).toContainText(
      option('defra-choose-organisation', 'oakwood')
    )
    await expect(
      page.locator('.govuk-summary-list a[href*="defra-choose-organisation"]')
    ).toHaveCount(0)
    await submit(page, 'review-developer-details')
    await expect(page).toHaveURL(`${base}/read-this`)
    await submit(page, 'read-this')
    await expect(page).toHaveURL(`${base}/check-your-answers`)
    await expect(page.locator('.govuk-summary-list').first()).toContainText(
      'NRL-000001'
    )
    // Who the levy is for shows as its answer, with no Change link; as on
    // the review page, the agent can change the developer's name but not
    // the business name (the organisation chosen)
    const answers = page.locator('.govuk-summary-list').first()
    await expect(answers).toContainText(
      option('defra-account-user-type', 'agent')
    )
    await expect(
      answers.locator('a[href*="defra-account-user-type"]')
    ).toHaveCount(0)
    await expect(answers).toContainText(
      option('defra-choose-organisation', 'oakwood')
    )
    await expect(
      answers.locator('a[href*="defra-choose-organisation"]')
    ).toHaveCount(0)
    await expect(
      changeLink(page, 'check-your-answers', 'developer-details')
    ).toBeVisible()

    await page
      .locator('.govuk-service-navigation')
      .getByRole('link', { name: 'Sign out' })
      .click()
    await expect(page).toHaveURL(`${base}/start`)
    await page.goto(`${base}/check-your-answers`)
    await expect(page).toHaveURL(`${base}/sign-in-method`)
  })

  test('the One Login pages look like One Login', async ({ page }) => {
    await page.goto(`${base}/one-login-start`)
    await expect(page.locator('.govuk-service-navigation')).toHaveCount(0)
    // The Create button is a link (role button) to the create flow; Sign in
    // is the page's own, secondary, button
    await expect(actionLocator(page, 'one-login-start', 'submit')).toHaveCount(
      1
    )
    await expect(
      actionLocator(page, 'one-login-start', 'secondary')
    ).toHaveClass(/govuk-button--secondary/)
    await page.goto(`${base}/one-login-email`)
    await expect(page.locator('.govuk-service-navigation')).toHaveCount(0)
    await expect(page.locator('.govuk-phase-banner .govuk-tag')).toHaveText(
      'Test'
    )
    await expect(page.getByRole('link', { name: 'Cymraeg' })).toHaveCount(1)
    await expect(
      page.getByRole('link', { name: 'Accessibility statement' })
    ).toHaveCount(1)
    await expect(page).toHaveTitle(/GOV.UK One Login$/)
  })
})

test.describe('nrf-request-to-use-1-1 Defra ID registration', () => {
  // Anyone requesting the levy for themselves as an individual, and sign-in
  // emails containing "new", register a Defra account first; the business or
  // individual answer then decides the account type, with who the levy is
  // being requested for deciding between a company and an agent
  async function registerStart(page, email, userType = 'agent') {
    await reachSignIn(page, userType)
    await signIn(page, email)
    await expect(page).toHaveURL(`${base}/defra-register`)
    // Defra ID chrome: Sign out bar, no phase banner, Defra footer
    await expect(page.locator('.govuk-phase-banner')).toHaveCount(0)
    await expect(
      page.locator('.govuk-service-navigation').getByRole('link', {
        name: 'Sign out'
      })
    ).toHaveCount(1)
    await expect(page.getByRole('link', { name: 'Help' })).toHaveCount(1)
    await expect(page).toHaveTitle(/Defra account - GOV.UK$/)

    await submit(page, 'defra-register')
    await expect(page).toHaveURL(`${base}/defra-terms`)
    await submit(page, 'defra-terms')
    await expect(page).toHaveURL(`${base}/defra-what-we-need`)
    await submit(page, 'defra-what-we-need')
  }

  // Everyone but an invited employee is asked business or individual next
  async function atRegistrationType(page) {
    await expect(page).toHaveURL(`${base}/defra-registration-type`)
    await expect(page.locator('.govuk-caption-l')).toContainText(
      caption('defra-registration-type')
    )
  }

  test('an individual registers, finds their address and continues', async ({
    page
  }) => {
    await registerStart(page, 'new-individual@example.com', 'individual')
    await atRegistrationType(page)
    await answer(page, 'defra-registration-type', 'individual')
    await submit(page, 'defra-registration-type')
    await expect(page).toHaveURL(`${base}/defra-name`)

    await fillField(page, 'defra-name', 'first-name', 'John')
    await fillField(page, 'defra-name', 'last-name', 'Smith')
    await submit(page, 'defra-name')
    await expect(page).toHaveURL(`${base}/defra-telephone`)
    await fillField(page, 'defra-telephone', 'telephone-number', '07387 202019')
    await submit(page, 'defra-telephone')
    await expect(page).toHaveURL(`${base}/defra-postcode`)

    await fillField(page, 'defra-postcode', 'postcode', 'AN1 1AA')
    await submit(page, 'defra-postcode')
    await expect(page).toHaveURL(`${base}/defra-select-address`)
    await expect(page.locator('main')).toContainText('AN1 1AA')
    // Nothing selected is an error
    await submit(page, 'defra-select-address')
    await expectError(page, 'defra-select-address')
    await answer(page, 'defra-select-address', 0)
    await submit(page, 'defra-select-address')
    await expect(page).toHaveURL(`${base}/defra-memorable-word`)

    await fillField(page, 'defra-memorable-word', 'memorable-word', 'sundance')
    await fillField(
      page,
      'defra-memorable-word',
      'hint-question',
      'First school?'
    )
    await expect(page.locator('.govuk-character-count__status')).toContainText(
      'characters remaining'
    )
    await submit(page, 'defra-memorable-word')
    await expect(page).toHaveURL(`${base}/defra-check-answers`)
    const summary = page.locator('.govuk-summary-list')
    await expect(summary.first()).toContainText(
      rowValue('defra-check-answers', 'defra-registration-type')
    )
    await expect(summary.last()).toContainText('John Smith')
    await expect(summary.last()).toContainText('1 Meadow Lane')
    await expect(summary.last()).toContainText('sundance')

    // Changing the address by hand comes back here
    await changeLink(page, 'defra-check-answers', 'defra-postcode').click()
    await expect(page).toHaveURL(/defra-postcode\?change=true/)
    await act(page, 'defra-postcode', 'link')
    await expect(page).toHaveURL(/defra-address-manual/)
    await fillField(
      page,
      'defra-address-manual',
      'address-line-1',
      '1 Manual Street'
    )
    await fillField(page, 'defra-address-manual', 'town', 'Macclesfield')
    await fillField(page, 'defra-address-manual', 'postcode', 'AN1 1AA')
    await submit(page, 'defra-address-manual')
    await expect(page).toHaveURL(`${base}/defra-check-answers`)
    await expect(summary.last()).toContainText('1 Manual Street, Macclesfield')

    await submit(page, 'defra-check-answers')
    // The registration email for an individual, then signing in carries on
    await expect(page).toHaveURL(`${base}/defra-registered-individual`)
    await expectBodyCopy(page, 'defra-registered-individual', 'Hello John,', {
      defraName: { firstName: 'John' }
    })
    await expect(page.locator('main')).toContainText(
      /Contact Support ID is BA\d{6}-[A-Z]\d-\d{4}-[A-Z]\d-\d{4}\./
    )
    await expect(page.locator('main')).not.toContainText('on behalf of')
    await followLink(page, 'defra-registered-individual', './$next')
    await continueWithEmail(page, 'new-individual@example.com')
    await expect(page).toHaveURL(`${base}/individual-address`)
    await expectBodyCopy(page, 'individual-address', 'your own address')
    await fillField(
      page,
      'individual-address',
      'address-line-1',
      '53 Business Lane'
    )
    await fillField(page, 'individual-address', 'town', 'Business')
    await fillField(page, 'individual-address', 'postcode', 'LP1 7RF')
    await submit(page, 'individual-address')
    await expect(page).toHaveURL(`${base}/review-your-details`)
    // The name given at registration, and no business name row
    await expect(page.locator('.govuk-summary-list')).toContainText(
      'John Smith'
    )
    await expect(page.locator('.govuk-summary-list__row')).toHaveCount(2)
  })

  test('a business registers and becomes a company for the organisation they work for', async ({
    page
  }) => {
    await registerStart(page, 'new-company@example.com', 'organisation')
    await atRegistrationType(page)
    await answer(page, 'defra-registration-type', 'business')
    await submit(page, 'defra-registration-type')
    // A business gives the registering person's name and telephone first
    await expect(page).toHaveURL(`${base}/defra-name`)
    await expect(page.locator('.govuk-back-link')).toHaveAttribute(
      'href',
      `${base}/defra-registration-type`
    )
    await fillField(page, 'defra-name', 'first-name', 'Trevor')
    await fillField(page, 'defra-name', 'last-name', 'Barker')
    await submit(page, 'defra-name')
    await expect(page).toHaveURL(`${base}/defra-telephone`)
    await fillField(page, 'defra-telephone', 'telephone-number', '07700 900456')
    await submit(page, 'defra-telephone')
    await expect(page).toHaveURL(`${base}/defra-trading-uk`)
    // The business pages wear the "Your Defra account" bar
    await expect(
      page.locator('.govuk-service-navigation__service-name')
    ).toContainText('Your Defra account')
    await expect(
      page.getByRole('link', { name: 'Manage account' })
    ).toHaveCount(1)
    await expect(page.locator('.govuk-caption-l')).toContainText(
      caption('defra-trading-uk')
    )

    await answer(page, 'defra-trading-uk', 'Yes')
    await submit(page, 'defra-trading-uk')
    await expect(page).toHaveURL(`${base}/defra-has-crn`)
    await answer(page, 'defra-has-crn', 'Yes')
    await submit(page, 'defra-has-crn')
    await expect(page).toHaveURL(`${base}/defra-crn`)
    await fillField(
      page,
      'defra-crn',
      'company-registration-number',
      '09084488'
    )
    await submit(page, 'defra-crn')
    await expect(page).toHaveURL(`${base}/defra-confirm-business`)
    await expect(page.locator('.govuk-inset-text')).toContainText(
      'Fenland Homes'
    )
    await submit(page, 'defra-confirm-business')
    await expect(page).toHaveURL(`${base}/defra-business-contact`)
    await fillField(
      page,
      'defra-business-contact',
      'telephone-number',
      '07387 202019'
    )
    await fillField(
      page,
      'defra-business-contact',
      'email-address',
      'hello@acme.com'
    )
    await submit(page, 'defra-business-contact')
    await expect(page).toHaveURL(`${base}/defra-business-check-answers`)
    await expect(page.locator('main')).toContainText('09084488')
    await expect(page.locator('main')).toContainText('hello@acme.com')
    // The registering person's details are played back
    await expect(page.locator('main')).toContainText('Trevor Barker')
    await expect(page.locator('main')).toContainText('07700 900456')
    await page
      .getByRole('link', { name: 'Change your telephone number' })
      .click()
    await expect(page).toHaveURL(/\/defra-telephone/)
    await submit(page, 'defra-telephone')
    await expect(page).toHaveURL(`${base}/defra-business-check-answers`)

    await submit(page, 'defra-business-check-answers')
    // The registration email for a business names the company
    await expect(page).toHaveURL(`${base}/defra-registered-business`)
    await expectBodyCopy(
      page,
      'defra-registered-business',
      'registered to use Defra online services on behalf of Fenland Homes',
      { account: { businessName: 'Fenland Homes' } }
    )
    await expectBodyCopy(
      page,
      'defra-registered-business',
      'Contact Support ID'
    )
    await followLink(page, 'defra-registered-business', './$next')
    await continueWithEmail(page, 'new-company@example.com')
    await expect(page).toHaveURL(`${base}/org-address`)
    await expectBodyCopy(page, 'org-address', 'business or organisation')
  })

  test('a business registered by an agent is an agent account', async ({
    page
  }) => {
    await registerStart(page, 'new@example.com', 'agent')
    await atRegistrationType(page)
    await answer(page, 'defra-registration-type', 'business')
    await submit(page, 'defra-registration-type')
    await fillField(page, 'defra-name', 'first-name', 'Trevor')
    await fillField(page, 'defra-name', 'last-name', 'Barker')
    await submit(page, 'defra-name')
    await fillField(page, 'defra-telephone', 'telephone-number', '07700 900456')
    await submit(page, 'defra-telephone')
    await answer(page, 'defra-trading-uk', 'No')
    await submit(page, 'defra-trading-uk')
    await expect(page).toHaveURL(`${base}/defra-has-crn`)
    await answer(page, 'defra-has-crn', 'No')
    await submit(page, 'defra-has-crn')
    await expect(page).toHaveURL(`${base}/defra-business-contact`)
    await fillField(
      page,
      'defra-business-contact',
      'telephone-number',
      '07387 202019'
    )
    await fillField(
      page,
      'defra-business-contact',
      'email-address',
      'hello@acme.com'
    )
    await submit(page, 'defra-business-contact')
    await expect(page).toHaveURL(`${base}/defra-business-check-answers`)
    await expect(page.locator('main')).toContainText('Not provided')
    await submit(page, 'defra-business-check-answers')
    await expect(page).toHaveURL(`${base}/defra-registered-business`)
    await followLink(page, 'defra-registered-business', './$next')
    await continueWithEmail(page, 'new@example.com')
    await chooseOrganisation(page)
    await expect(page).toHaveURL(`${base}/developer-details`)
    await expect(page.locator('.app-organisation-bar')).toHaveCount(1)
  })

  test('an invited employee gives their own details and acts for the business', async ({
    page
  }) => {
    await registerStart(page, 'new-employee@example.com', 'organisation')
    // No business or individual question: straight to their own details
    await expect(page).toHaveURL(`${base}/defra-name`)
    await fillField(page, 'defra-name', 'first-name', 'Fabien')
    await fillField(page, 'defra-name', 'last-name', 'Saujot')
    await submit(page, 'defra-name')
    await fillField(page, 'defra-telephone', 'telephone-number', '07387 202019')
    await submit(page, 'defra-telephone')
    await fillField(page, 'defra-postcode', 'postcode', 'AN1 1AA')
    await submit(page, 'defra-postcode')
    await answer(page, 'defra-select-address', 0)
    await submit(page, 'defra-select-address')
    await fillField(page, 'defra-memorable-word', 'memorable-word', 'sundance')
    await fillField(
      page,
      'defra-memorable-word',
      'hint-question',
      'First school?'
    )
    await submit(page, 'defra-memorable-word')
    await expect(page).toHaveURL(`${base}/defra-check-answers`)
    await submit(page, 'defra-check-answers')

    // The employee email: the administrator finishes setting them up
    await expect(page).toHaveURL(`${base}/defra-registered-employee`)
    const business = { account: { businessName: 'Fenland Homes' } }
    await expectHeading(page, 'defra-registered-employee', business)
    await expectBodyCopy(page, 'defra-registered-employee', 'Hello Fabien,', {
      defraName: { firstName: 'Fabien' }
    })
    await expectBodyCopy(
      page,
      'defra-registered-employee',
      'What happens next?'
    )
    await expectBodyCopy(
      page,
      'defra-registered-employee',
      'tasks you can perform on behalf of Fenland Homes',
      business
    )
    // They act for the business, so they get the company's pages
    await followLink(page, 'defra-registered-employee', './$next')
    await continueWithEmail(page, 'new-employee@example.com')
    await expect(page).toHaveURL(`${base}/org-address`)
    await expectBodyCopy(page, 'org-address', 'business or organisation')
  })

  test('signing out from a Defra page forgets the registration', async ({
    page
  }) => {
    await registerStart(page, 'new@example.com')
    await page
      .locator('.govuk-service-navigation')
      .getByRole('link', { name: 'Sign out' })
      .click()
    await expect(page).toHaveURL(`${base}/start`)
    await page.goto(`${base}/defra-name`)
    await expect(page).toHaveURL(`${base}/sign-in-method`)
  })

  test('the read this page comes before check your answers', async ({
    page
  }) => {
    await reachSignIn(page, 'employee')
    await signIn(page, 'company@example.com')
    await continueWithEmail(page, 'company@example.com')
    await fillField(page, 'org-address', 'address-line-1', '53 Business Lane')
    await fillField(page, 'org-address', 'town', 'Business')
    await fillField(page, 'org-address', 'postcode', 'LP1 7RF')
    await submit(page, 'org-address')
    await submit(page, 'review-your-details')

    await expect(page).toHaveURL(`${base}/read-this`)
    await expectHeading(page, 'read-this')
    await expect(
      page.getByRole('link', { name: 'Back', exact: true })
    ).toHaveAttribute('href', `${base}/review-your-details`)
    await submit(page, 'read-this')

    // ...and check your answers goes Back to it
    await expect(page).toHaveURL(`${base}/check-your-answers`)
    await expect(
      page.getByRole('link', { name: 'Back', exact: true })
    ).toHaveAttribute('href', `${base}/read-this`)
  })

  test('an individual always registers, whatever their email', async ({
    page
  }) => {
    await reachSignIn(page, 'individual')
    await signIn(page, 'individual@example.com')
    await expect(page).toHaveURL(`${base}/defra-register`)
  })

  test('an organisation admin registers, whatever their email', async ({
    page
  }) => {
    await reachSignIn(page, 'organisation')
    await signIn(page, 'company@example.com')
    await expect(page).toHaveURL(`${base}/defra-register`)
    await submit(page, 'defra-register')
    await submit(page, 'defra-terms')
    await submit(page, 'defra-what-we-need')
    await atRegistrationType(page)
  })

  test('an invited employee skips registration and is asked for their address', async ({
    page
  }) => {
    await reachSignIn(page, 'employee')
    await signIn(page, 'company@example.com')
    await continueWithEmail(page, 'company@example.com')
    await expect(page).toHaveURL(`${base}/org-address`)
    await submit(page, 'org-address')
    await expect(page).toHaveURL(`${base}/org-address`)
    await expectFieldError(page, 'org-address', 'address-line-1')
  })

  test('who the levy is requested for decides the account type', async ({
    page
  }) => {
    // An individual's email, but the account is for the organisation they
    // work for: a company, which gives its own address
    await reachSignIn(page, 'employee')
    await signIn(page, 'individual@example.com')
    await continueWithEmail(page, 'individual@example.com')
    await expect(page).toHaveURL(`${base}/org-address`)
    await expectBodyCopy(page, 'org-address', 'business or organisation')
  })
})

test.describe('nrf-request-to-use-1-1 with errors switched off', () => {
  test('?errors=false lets every page continue with nothing entered', async ({
    page
  }) => {
    await page.goto(`${base}/have-nrl-reference`)
    await page.getByRole('link', { name: 'Turn errors off' }).click()
    await expect(page).toHaveURL(`${base}/have-nrl-reference?errors=false`)
    await expect(
      page.getByRole('link', { name: 'Turn errors on' })
    ).toHaveCount(1)
    await submit(page, 'have-nrl-reference')
    await expect(page).toHaveURL(`${base}/quote-reference`)
    await submit(page, 'quote-reference')
    await expect(page).toHaveURL(`${base}/email`)
    await submit(page, 'email')
    await expect(page).toHaveURL(`${base}/email-sent`)
    await page.goto(`${base}/retrieve-email`)
    await followLink(page, 'retrieve-email', 'review-quote-details')
    await expect(page).toHaveURL(`${base}/review-quote-details`)
    // Blanks were filled from the sample answers
    await expect(page.locator('.govuk-summary-list')).toContainText(
      'developer@example.com'
    )
    await submit(page, 'review-quote-details')
    await expect(page).toHaveURL(`${base}/accept-levy`)
    await submit(page, 'accept-levy')
    await expect(page).toHaveURL(`${base}/variation`)
    // The sample answers say it is a variation of a committed application
    await submit(page, 'variation')
    await expect(page).toHaveURL(`${base}/original-committed`)
    await submit(page, 'original-committed')
    await expect(page).toHaveURL(`${base}/original-reference`)
    await submit(page, 'original-reference')
    await expect(page).toHaveURL(`${base}/defra-account-user-type`)
    // The sample answer says the levy is for a client
    await submit(page, 'defra-account-user-type')
    await expect(page).toHaveURL(`${base}/defra-account-agent`)
    await submit(page, 'defra-account-agent')
    await expect(page).toHaveURL(`${base}/defra-account-agent-email`)
    await followLink(page, 'defra-account-agent-email', './$next')
    await expect(page).toHaveURL(`${base}/sign-in-method`)
    await submit(page, 'sign-in-method')
    await expect(page).toHaveURL(`${base}/one-login-start`)
    await submit(page, 'one-login-start')
    await submit(page, 'one-login-email')
    await expect(page).toHaveURL(`${base}/one-login-password`)
    await submit(page, 'one-login-password')
    // The sample sign-in email is not the one the quote was retrieved with
    await expect(page).toHaveURL(`${base}/check-email`)
    await submit(page, 'check-email')
    // The sample sign-in email is an agent's, and the sample answer picks
    // the participant's organisation
    await expect(page).toHaveURL(`${base}/defra-choose-organisation`)
    await submit(page, 'defra-choose-organisation')
    await expect(page).toHaveURL(`${base}/developer-details`)
    await submit(page, 'developer-details')
    await expect(page).toHaveURL(`${base}/review-developer-details`)
    await expect(page.locator('.govuk-summary-list')).toContainText(
      'Development Road'
    )

    // The footer link brings the errors back
    await page.goto(`${base}/quote-reference`)
    await page.getByRole('link', { name: 'Turn errors on' }).click()
    await expect(page).toHaveURL(`${base}/quote-reference?errors=true`)
    await fillAnswer(page, 'quote-reference', '')
    await submit(page, 'quote-reference')
    await expect(page.locator('.govuk-error-summary')).toBeVisible()
  })
})

test.describe('nrf-request-to-use-1-1 amending the quote', () => {
  const review = `${base}/review-quote-details`
  const serviceNav = '.govuk-service-navigation__service-name'

  test('changing the units borrows the quote page and comes back', async ({
    page
  }) => {
    await retrieveQuote(page)
    await changeLink(page, 'review-quote-details', `${quotePath}/units`).click()
    await expect(page).toHaveURL(`${quotePath}/units?change=true&nav=${review}`)
    // The borrowed page wears the request-to-use header
    await expect(page.locator(serviceNav)).toContainText(
      `PROTOTYPE - ${journey.serviceName}`
    )
    await expect(
      page.getByRole('link', { name: 'Back', exact: true })
    ).toHaveAttribute('href', review)
    await quote.fillAnswer(page, 'units', '120')
    await quote.submit(page, 'units')
    await expect(page).toHaveURL(review)
    await expect(page.locator('.govuk-summary-list')).toContainText('120')

    await submit(page, 'review-quote-details')
    await expect(page).toHaveURL(`${base}/accept-levy`)
    await expect(page.locator('main')).toContainText(
      `£${levyFor(120, EDP_NAME)}`
    )
  })

  test('a drop-out answer can be taken back and still returns to the review', async ({
    page
  }) => {
    const detour = `change=true&nav=${review}`
    await retrieveQuote(page)
    await changeLink(
      page,
      'review-quote-details',
      `${quotePath}/housing`
    ).click()
    await quote.answer(page, 'housing', 'No')
    await quote.submit(page, 'housing')
    await expect(page).toHaveURL(`${quotePath}/not-housing?${detour}`)
    await quote.expectHeading(page, 'not-housing')
    await page.getByRole('link', { name: 'Back', exact: true }).click()
    await expect(page).toHaveURL(`${quotePath}/housing?${detour}`)
    await quote.answer(page, 'housing', 'Yes')
    await quote.submit(page, 'housing')
    await expect(page).toHaveURL(review)
  })

  test('a drop-out answer left in place shows the drop-out again on Continue', async ({
    page
  }) => {
    const housing = `${quotePath}/housing`
    const housingRow = page
      .locator('.govuk-summary-list__row')
      .filter({ has: changeLink(page, 'review-quote-details', housing) })
      .locator('dd')
      .first()
    await retrieveQuote(page)
    await changeLink(page, 'review-quote-details', housing).click()
    await quote.answer(page, 'housing', 'No')
    await quote.submit(page, 'housing')
    await quote.expectHeading(page, 'not-housing')
    // Back to the question, then Back again to the review page: the answer
    // stays as the user left it
    await page.getByRole('link', { name: 'Back', exact: true }).click()
    await page.getByRole('link', { name: 'Back', exact: true }).click()
    await expect(page).toHaveURL(review)
    await expect(housingRow).toHaveText(
      rowValue('review-quote-details', housing, { isHousing: 'No' })
    )
    // Continue cannot go on with it, and Back returns to the review page
    await submit(page, 'review-quote-details')
    await expect(page).toHaveURL(`${quotePath}/not-housing?nav=${review}`)
    await quote.expectHeading(page, 'not-housing')
    await page.getByRole('link', { name: 'Back', exact: true }).click()
    await expect(page).toHaveURL(review)
  })

  test('changing the boundary starts at draw or upload and comes back', async ({
    page
  }) => {
    const detour = `change=true&nav=${review}`
    const back = page.getByRole('link', { name: 'Back', exact: true })
    await retrieveQuote(page)
    await changeLink(
      page,
      'review-quote-details',
      `${quotePath}/redline-map`
    ).click()
    await expect(page).toHaveURL(`${quotePath}/redline-map?${detour}`)
    await expect(back).toHaveAttribute('href', review)

    // Drawing: the map steps back to the choice, not the review page
    await quote.answer(page, 'redline-map', 'draw')
    await quote.submit(page, 'redline-map')
    await expect(page).toHaveURL(`${quotePath}/map?${detour}`)
    await expect(page.locator('#draw-boundary-config')).toHaveAttribute(
      'data-back-link-path',
      `${quotePath}/redline-map?${detour}`
    )

    // Uploading: the preview steps back to the upload page, and continuing
    // from it returns to the review page
    await page.goto(`${quotePath}/redline-map?${detour}`)
    await quote.answer(page, 'redline-map', 'upload')
    await quote.submit(page, 'redline-map')
    await expect(page).toHaveURL(`${quotePath}/upload-redline?${detour}`)
    await quote.submit(page, 'upload-redline')
    await expect(page).toHaveURL(`${quotePath}/file-preview?${detour}`, {
      timeout: 10000
    })
    await expect(back).toHaveAttribute(
      'href',
      `${quotePath}/upload-redline?${detour}`
    )
    await quote.submit(page, 'file-preview')
    await expect(page).toHaveURL(review)
  })

  test('deleting the quote details uses the quote journey and starts afresh', async ({
    page
  }) => {
    await retrieveQuote(page)
    await changeLink(page, 'review-quote-details', `${quotePath}/units`).click()
    await quote.fillAnswer(page, 'units', '120')
    await quote.submit(page, 'units')
    await submit(page, 'review-quote-details')
    await expect(page).toHaveURL(`${base}/accept-levy`)

    await answer(page, 'accept-levy', 'No')
    await submit(page, 'accept-levy')
    // Back and Cancel return to the question that led here
    const acceptLevy = `${base}/accept-levy`
    await expect(page).toHaveURL(`${quotePath}/delete-quote?nav=${acceptLevy}`)
    await expect(page.locator(serviceNav)).toContainText(
      `PROTOTYPE - ${journey.serviceName}`
    )
    await expect(
      page.getByRole('link', { name: 'Back', exact: true })
    ).toHaveAttribute('href', acceptLevy)
    await expect(
      quote.actionLocator(page, 'delete-quote', 'link')
    ).toHaveAttribute('href', acceptLevy)

    await quote.submit(page, 'delete-quote')
    await expect(page).toHaveURL(`${quotePath}/delete-confirmation`)
    await quote.expectHeading(page, 'delete-confirmation')

    // Retrieving again, even with the same reference, gives the quoted
    // figures afresh rather than the amended ones
    await retrieveQuote(page)
    await expect(page.locator('.govuk-summary-list')).toContainText('100')
    await submit(page, 'review-quote-details')
    await expect(page).toHaveURL(`${base}/accept-levy`)
    await expect(page.locator('main')).toContainText(
      `£${levyFor(100, EDP_NAME)}`
    )
    await expect(optionLocator(page, 'accept-levy', 'No')).not.toBeChecked()
  })

  test('a quote made in the same session fills nothing in, but its reference pulls it up', async ({
    page
  }) => {
    // Make a quote of 120 units (the fixture quote has 100) with direct
    // requests: a map page left open in the browser keeps fetching tiles,
    // and each of those rewrites the session file
    const coordinates = [
      [1.11, 52.56],
      [1.12, 52.56],
      [1.12, 52.57],
      [1.11, 52.57]
    ]
    const answers = [
      ['planning-type', { 'planning-type': 'full' }],
      ['housing', { housing: 'Yes' }],
      ['units', { 'unit-count': '120' }],
      ['redline-map', { 'has-redline-boundary-file': 'draw' }],
      [
        'map',
        {
          'boundary-data': JSON.stringify({
            coordinates,
            center: coordinates[0]
          })
        }
      ],
      ['estimate-email', { email: 'jane@example.com' }]
    ]
    for (const [id, form] of answers) {
      const response = await page.request.post(`${quotePath}/${id}`, {
        form,
        maxRedirects: 0
      })
      expect(response.status(), id).toBe(303)
    }
    await page.goto(`${quotePath}/check-your-answers`)
    await expect(page.locator('.govuk-summary-list')).toContainText('Added')
    await quote.submit(page, 'check-your-answers')
    await expect(page).toHaveURL(`${quotePath}/confirmation`)
    const minted = (await page.locator('.govuk-panel__body').innerText()).match(
      /NRL-\d{6}/
    )[0]

    // The user comes to request to use afresh: nothing is filled in
    await page.goto(`${base}/have-nrl-reference`)
    await answer(page, 'have-nrl-reference', 'Yes')
    await submit(page, 'have-nrl-reference')
    await expect(page).toHaveURL(`${base}/quote-reference`)
    await expect(answerBox(page, 'quote-reference')).toHaveValue('')
    await fillAnswer(page, 'quote-reference', minted)
    await submit(page, 'quote-reference')
    await expect(page).toHaveURL(`${base}/email`)
    await expect(answerBox(page, 'email')).toHaveValue('')

    // Typing the minted reference pulls that quote up
    await retrieveQuote(page, minted)
    await expect(page.locator('.govuk-summary-list')).toContainText('120')

    // Any other reference retrieves the fixture quote instead
    await retrieveQuote(page, 'NRL-000001')
    await expect(page.locator('.govuk-summary-list')).toContainText('100')
  })

  test('the quote email’s link opens "Enter your NRL reference" filled in, with no Back link', async ({
    page
  }) => {
    const back = page.locator('.govuk-back-link')
    // The email as the research footer shows it, with the sample quote
    await page.goto(`${quotePath}/estimate-email-content?preview=1`)
    const reference = (await page.locator('h2').first().innerText()).match(
      /NRL-\d{6}/
    )[0]
    await page.locator(`a[href^="${base}/quote-reference"]`).click()
    await expectHeading(page, 'quote-reference')
    await expect(answerBox(page, 'quote-reference')).toHaveValue(reference)
    await expect(back).toHaveCount(0)
    await submit(page, 'quote-reference')
    await expect(page).toHaveURL(`${base}/email`)

    // Coming through "What would you like to do?" brings the Back link back
    await page.goto(`${base}/what-would-you-like-to-do`)
    await page.goto(`${base}/quote-reference`)
    await expect(back).toHaveCount(1)
  })

  test('a quote with an uploaded boundary shows the file name', async ({
    page
  }) => {
    // Make the quote on nrf-quote-7-1 by uploading (no file: the sample
    // boundary is plotted under a stand-in file name)
    const answers = [
      ['planning-type', { 'planning-type': 'full' }],
      ['housing', { housing: 'Yes' }],
      ['units', { 'unit-count': '120' }],
      ['redline-map', { 'has-redline-boundary-file': 'upload' }],
      ['upload-redline', {}],
      ['estimate-email', { email: 'jane@example.com' }]
    ]
    for (const [id, form] of answers) {
      const response = await page.request.post(`${quotePath}/${id}`, {
        form,
        maxRedirects: 0
      })
      expect(response.status(), id).toBe(303)
    }
    await page.goto(`${quotePath}/check-your-answers`)
    await quote.submit(page, 'check-your-answers')
    await expect(page).toHaveURL(`${quotePath}/confirmation`)
    const minted = (await page.locator('.govuk-panel__body').innerText()).match(
      /NRL-\d{6}/
    )[0]

    const uploaded = {
      hasRedlineBoundaryFile: true,
      redlineFile: 'red-line-boundary.geojson'
    }
    const boundary = `${quotePath}/redline-map`
    await retrieveQuote(page, minted)
    await expect(page.locator('.govuk-summary-list')).toContainText(
      rowValue('review-quote-details', boundary, uploaded)
    )
    await expect(
      changeLink(page, 'review-quote-details', boundary)
    ).toHaveAttribute(
      'href',
      `${boundary}?change=true&nav=${base}/review-quote-details`
    )

    await acceptAndSkipVariation(page)
    await chooseDefraUserType(page, 'employee')
    await signIn(page, 'company@example.com')
    await continueWithEmail(page, 'company@example.com')
    await fillField(page, 'org-address', 'address-line-1', '53 Business Lane')
    await fillField(page, 'org-address', 'town', 'Business')
    await fillField(page, 'org-address', 'postcode', 'LP1 7RF')
    await submit(page, 'org-address')
    await submit(page, 'review-your-details')
    await expect(page).toHaveURL(`${base}/read-this`)
    await submit(page, 'read-this')
    await expect(page).toHaveURL(`${base}/check-your-answers`)
    // Same row as on review-quote-details, but with no Change link: the
    // development details are changed from there
    await expect(page.locator('main')).toContainText(
      rowValue('review-quote-details', boundary, uploaded)
    )
    await expect(
      changeLink(page, 'review-quote-details', boundary)
    ).toHaveCount(0)
  })

  test('the delete link on check your answers also comes back here', async ({
    page
  }) => {
    await retrieveQuote(page)
    await acceptAndSkipVariation(page)
    await chooseDefraUserType(page, 'agent')
    await signIn(page, 'agent@example.com')
    await continueWithEmail(page, 'agent@example.com')
    await chooseOrganisation(page)
    await fillField(page, 'developer-details', 'full-name', 'A Developer')
    await fillField(
      page,
      'developer-details',
      'address-line-1',
      'Development Road'
    )
    await fillField(page, 'developer-details', 'town', 'Development')
    await fillField(page, 'developer-details', 'postcode', 'DV1 6RP')
    await submit(page, 'developer-details')
    await submit(page, 'review-developer-details')
    await expect(page).toHaveURL(`${base}/read-this`)
    await submit(page, 'read-this')
    await expect(page).toHaveURL(`${base}/check-your-answers`)

    const cya = `${base}/check-your-answers`
    // The development details have no Change links here; the warning links
    // to review-quote-details, which comes back here
    await expect(
      changeLink(page, 'review-quote-details', `${quotePath}/planning-type`)
    ).toHaveCount(0)
    await followLink(
      page,
      'check-your-answers',
      'review-quote-details?nav=check-your-answers'
    )
    await expect(page).toHaveURL(
      `${base}/review-quote-details?nav=check-your-answers`
    )
    await submit(page, 'review-quote-details')
    await expect(page).toHaveURL(cya)
    await act(page, 'check-your-answers', 'destructive')
    await expect(page).toHaveURL(`${quotePath}/delete-quote?nav=${cya}`)
    // Signed in as an agent, but the organisation bar is only on the
    // developer details page
    await expect(page.getByRole('link', { name: 'Sign out' })).toHaveCount(1)
    await expect(page.locator('.app-organisation-bar')).toHaveCount(0)
    await quote.act(page, 'delete-quote', 'link')
    await expect(page).toHaveURL(cya)
  })

  test('too many units means not enough capacity', async ({ page }) => {
    await retrieveQuote(page)
    await changeLink(page, 'review-quote-details', `${quotePath}/units`).click()
    await quote.fillAnswer(page, 'units', '16000')
    await quote.submit(page, 'units')
    await expect(page).toHaveURL(review)
    await submit(page, 'review-quote-details')
    await expect(page).toHaveURL(`${base}/not-enough-capacity`)
    // The way out is the Habitat Regulations guidance
    await expect(
      link(
        page,
        'not-enough-capacity',
        'https://www.gov.uk/guidance/habitats-regulations-assessments-protecting-a-european-site'
      )
    ).toHaveCount(1)
  })

  test('no reference sends the user to get a quote', async ({ page }) => {
    // Wherever in the quote journey the page's link points (the content
    // decides: its start page today, the first question before that)
    const body = journey.byId.get('no-nrl-reference').content.body
    const target = [...body.matchAll(/\]\(([^)]+)\)/g)]
      .map(([, href]) => href)
      .find((href) => href.startsWith(`${quotePath}/`))
    expect(target).toBeDefined()
    await page.goto(`${base}/have-nrl-reference`)
    await answer(page, 'have-nrl-reference', 'No')
    await submit(page, 'have-nrl-reference')
    await expect(page).toHaveURL(`${base}/no-nrl-reference`)
    await expectHeading(page, 'no-nrl-reference')
    await followLink(page, 'no-nrl-reference', target)
    await expect(page).toHaveURL(target)
  })

  test('the stand-in reference NRL-000000 does not match a quote', async ({
    page
  }) => {
    await page.goto(`${base}/quote-reference`)
    await fillAnswer(page, 'quote-reference', 'NRL-000000')
    await submit(page, 'quote-reference')
    await expect(page).toHaveURL(`${base}/email`)
    await fillAnswer(page, 'email', 'jane@example.com')
    await submit(page, 'email')
    await expect(page).toHaveURL(`${base}/reference-not-matched`)
    await expectHeading(page, 'reference-not-matched')
    await page.getByRole('link', { name: 'Back', exact: true }).click()
    await expect(page).toHaveURL(`${base}/email`)
  })

  test('the stand-in reference NRL-111111 already has a commitment', async ({
    page
  }) => {
    await page.goto(`${base}/quote-reference`)
    await fillAnswer(page, 'quote-reference', 'NRL-111111')
    await submit(page, 'quote-reference')
    await expect(page).toHaveURL(`${base}/already-committed`)
    await expectHeading(page, 'already-committed')
    await page.getByRole('link', { name: 'Back', exact: true }).click()
    await expect(page).toHaveURL(`${base}/quote-reference`)
  })

  test('the stand-in original reference NRL-000000 does not match our records', async ({
    page
  }) => {
    await page.goto(`${base}/original-reference`)
    await fillAnswer(page, 'original-reference', 'NRL-000000')
    await submit(page, 'original-reference')
    await expect(page).toHaveURL(`${base}/original-reference-not-matched`)
    await expectHeading(page, 'original-reference-not-matched')
    await page.getByRole('link', { name: 'Back', exact: true }).click()
    await expect(page).toHaveURL(`${base}/original-reference`)
    await page.goto(`${base}/original-reference-not-matched`)
    await followLink(
      page,
      'original-reference-not-matched',
      './original-reference'
    )
    await expect(page).toHaveURL(`${base}/original-reference`)
  })

  test('the stand-in original reference NRL-222222 has a red line boundary that does not match', async ({
    page
  }) => {
    await retrieveQuote(page)
    await page.goto(`${base}/original-reference`)
    await fillAnswer(page, 'original-reference', 'NRL-222222')
    await submit(page, 'original-reference')
    await expect(page).toHaveURL(`${base}/original-boundary-not-matched`)
    await expectHeading(page, 'original-boundary-not-matched')
    await expect(page.locator('main')).toContainText('NRL-222222')
    await page.getByRole('link', { name: 'Back', exact: true }).click()
    await expect(page).toHaveURL(`${base}/original-reference`)
    await page.goto(`${base}/original-boundary-not-matched`)
    await followLink(
      page,
      'original-boundary-not-matched',
      './original-reference'
    )
    await expect(page).toHaveURL(`${base}/original-reference`)
    await page.goto(`${base}/original-boundary-not-matched`)
    await followLink(
      page,
      'original-boundary-not-matched',
      './review-quote-details'
    )
    await expect(page).toHaveURL(review)
  })

  test('the email page says the email with the link has been sent', async ({
    page
  }) => {
    await page.goto(`${base}/email`)
    await fillAnswer(page, 'email', 'jane@example.com')
    await submit(page, 'email')
    await expect(page).toHaveURL(`${base}/email-sent`)
    await expect(page.locator('.govuk-panel')).toHaveCount(1)
    await expect(page.locator('main')).toContainText('jane@example.com')
    const email = researchLink(page, 'email-sent', 'retrieve-email')
    await expect(email).not.toHaveAttribute('target', '_blank')
    await email.click()
    await expect(page).toHaveURL(`${base}/retrieve-email`)
  })

  test('an expired retrieval link is a research link on the email', async ({
    page
  }) => {
    await page.goto(`${base}/retrieve-email?preview=1`)
    const expired = researchLink(page, 'retrieve-email', 'link-expired')
    await expect(expired).not.toHaveAttribute('target', '_blank')
    await expired.click()
    await expect(page).toHaveURL(`${base}/link-expired`)
    await expectHeading(page, 'link-expired')
    // Reached from the link in the email, so there is nothing to go back to
    await expect(
      page.getByRole('link', { name: 'Back', exact: true })
    ).toHaveCount(0)
    // Asking for a new link sends the email again
    await page.goto(`${base}/link-expired`)
    await act(page, 'link-expired', 'submit')
    await expect(page).toHaveURL(`${base}/email-sent`)
  })

  test('the journey has no copies of the quote pages', () => {
    for (const id of [
      'planning-type',
      'housing',
      'units',
      'map',
      'delete-quote',
      'delete-confirmation'
    ]) {
      expect(journey.byId.has(id)).toBe(false)
    }
    const graph = toFlowGraph(journey)
    // The quote pages it borrows (its other exits, such as "pay the levy"
    // on the funnel question, leave for other journeys)
    const borrowed = graph.nodes.filter(
      (node) => node.external && node.path.startsWith(`${quotePath}/`)
    )
    expect(borrowed.map((node) => node.path).sort()).toEqual([
      `${quotePath}/delete-quote`,
      `${quotePath}/housing`,
      `${quotePath}/not-housing`,
      `${quotePath}/planning-type`,
      `${quotePath}/redline-map`,
      `${quotePath}/units`,
      `${quotePath}/wrong-permission`
    ])
  })
})

test.describe('journey tools', () => {
  // The sign-in and account pages come from the shared provider folders,
  // so the tools page folds each provider into one card and one node and
  // draws its screens in a section of its own
  const groups = journeyGroups(journey)
  const sections = journeySections(journey)

  test('the shared provider folders are the groups', () => {
    expect(groups.map((group) => group.id)).toEqual([
      'one-login',
      'government-gateway',
      'defra-id'
    ])
    // The engine's default titles for the provider folders
    expect(groups.map((group) => group.title)).toEqual([
      'GOV.UK One Login',
      'Government Gateway',
      'Defra ID'
    ])
    const grouped = groups.reduce((sum, group) => sum + group.pages.length, 0)
    expect(grouped).toBe(
      journey.pages.filter((page) => page.shared !== true && page.shared).length
    )
    // The main path goes through One Login as one step
    expect(sections.main.graph.mainChain).toContain('group:one-login')
    expect(sections.main.graph.mainChain).not.toContain('one-login-email')
    // Each group starts where the journey enters it
    expect(sections.groups.map((group) => group.levels[0].pages[0].id)).toEqual(
      ['one-login-start', 'government-gateway-sign-in', 'defra-register']
    )
    for (const group of sections.groups) {
      expect(group.levels.some((row) => row.unreachable)).toBe(false)
    }
  })

  test('flow and screen wall page lists every screen once', async ({
    page
  }) => {
    const response = await gotoTools(page, journey.id)
    expect(response.status()).toBe(200)
    // One card per page, plus one per preview or copy variant a page has
    const cards = journey.pages.reduce(
      (count, page) =>
        count + 1 + previewVariants(page).length + copyVariants(page).length,
      0
    )
    await expect(page.locator('iframe')).toHaveCount(cards)
    // Thumbnails are embedded previews (no user research footer); the Open
    // links are plain previews, which show it
    await expect(page.locator('iframe').first()).toHaveAttribute(
      'data-src',
      /\?preview=1&embed=1$/
    )
    await expect(page.locator('.wall-card__shield').first()).toHaveAttribute(
      'href',
      /\?preview=1$/
    )
    await expect(page.locator('.wall-card--group')).toHaveCount(
      sections.main.graph.nodes.filter((node) => node.kind === 'group').length
    )
    for (const group of groups) {
      const section = page.locator(`#group-${group.id}`)
      await expect(section.locator('h2')).toHaveText(group.title)
      await expect(section.locator('iframe')).toHaveCount(group.pages.length)
    }
    // A group card links to its section
    await expect(
      page.locator('.wall-card--group a[href="#group-one-login"]').first()
    ).toHaveCount(1)
  })

  test('the JPG export can pick sections', async ({ request }) => {
    expect(exportSections(journey).map((section) => section.id)).toEqual([
      'main',
      ...groups.map((group) => group.id)
    ])
    // Everything, once, filed by section (a preview or copy variant adds a
    // screen of its own beside its page)
    const all = exportScreens(journey, { includeErrors: false })
    expect(
      all
        .filter((screen) => !screen.copy && !screen.variant)
        .map((screen) => screen.id)
        .sort()
    ).toEqual(journey.pages.map((page) => page.id).sort())
    expect(
      all.filter((screen) => screen.variant).map((screen) => screen.id)
    ).toEqual(
      journey.pages.flatMap((page) => previewVariants(page).map(() => page.id))
    )
    expect(
      all.filter((screen) => screen.copy).map((screen) => screen.id)
    ).toEqual(
      journey.pages.flatMap((page) => copyVariants(page).map(() => page.id))
    )
    expect(all[0].file).toBe('main/01-start.jpg')
    // One group on its own, numbered from 1
    const oneLogin = exportScreens(journey, {
      includeErrors: false,
      sections: ['one-login']
    })
    expect(oneLogin.map((screen) => screen.id).sort()).toEqual(
      groups.find((group) => group.id === 'one-login').pages.sort()
    )
    expect(oneLogin[0].file).toBe('one-login/01-one-login-start.jpg')
    // The form's checkboxes are there, all ticked; nothing ticked is refused
    const response = await request.get(
      `/tools/journeys/${journey.id}/screens.zip?section=nothing`
    )
    expect(response.status()).toBe(400)
  })

  test('flow diagrams render every node', async ({ page }) => {
    await gotoTools(page, journey.id)
    await expect(
      page.locator('#flow-diagram[data-rendered="true"]')
    ).toHaveCount(1, { timeout: 20000 })
    for (const group of groups) {
      await expect(
        page.locator(`#flow-diagram-group-${group.id}[data-rendered="true"]`)
      ).toHaveCount(1, { timeout: 20000 })
    }
    const expected =
      sections.main.graph.nodes.length +
      sections.groups.reduce((sum, group) => sum + group.graph.nodes.length, 0)
    await expect(page.locator('.flow-node')).toHaveCount(expected)
    await expect(page.locator('.flow-node--group')).toHaveCount(
      sections.main.graph.nodes.filter((node) => node.kind === 'group').length
    )
    // The full graph is still what flow.json and flow.mmd describe
    expect(toFlowGraph(journey).nodes.length).toBeGreaterThan(
      sections.main.graph.nodes.length
    )
  })
})

test.describe('nrf-request-to-use-1-1 creating an account', () => {
  // The mock identity providers each live in their own shared folder
  const providers = {
    'one-login-': 'one-login',
    'government-gateway-': 'government-gateway',
    'defra-': 'defra-id'
  }

  test('the identity provider pages are shared from their own folders', () => {
    for (const page of journey.pages) {
      // The "who are you requesting to use the levy for" pages before sign
      // in are the journey's own, not the mock Defra ID
      if (page.id.startsWith('defra-account')) {
        expect(page.shared).toBeFalsy()
        continue
      }
      const prefix = Object.keys(providers).find((p) => page.id.startsWith(p))
      if (!prefix) {
        continue
      }
      const folder = providers[prefix]
      expect(page.shared).toBe(folder)
      expect(page.contentFile).toBe(`content/shared/${folder}/${page.id}.md`)
    }
    expect(journey.byId.get('defra-name').shared).toBe('defra-id')
  })

  test('the password pages keep nothing and need every field', async ({
    page
  }) => {
    for (const id of [
      'one-login-create-password',
      'government-gateway-create-password',
      'government-gateway-sign-in'
    ]) {
      const form = journey.byId.get(id)
      expect(form.sessionKey).toBeUndefined()
      expect(form.content.fields.length).toBeGreaterThan(1)
      for (const field of form.content.fields) {
        expect(field.name.startsWith('_')).toBe(true)
      }
      const response = await page.request.post(form.path, { form: {} })
      expect(response.status()).toBe(200)
      const html = await response.text()
      expect(html).toContain('There is a problem')
      for (const field of form.content.fields) {
        expect(html).toContain(field.errors.required)
      }
    }
  })

  async function createOneLogin(page, email) {
    await reachSignIn(page)
    await answer(page, 'sign-in-method', 'one-login')
    await submit(page, 'sign-in-method')
    await expect(page).toHaveURL(`${base}/one-login-start`)
    // The Create button is a link (role button) to the create flow; Sign in
    // still submits
    await act(page, 'one-login-start', 'submit')
    await expect(page).toHaveURL(`${base}/one-login-create-email`)
    await expect(page).toHaveTitle(/GOV.UK One Login$/)

    await fillAnswer(page, 'one-login-create-email', email)
    await submit(page, 'one-login-create-email')
    await expect(page).toHaveURL(`${base}/one-login-check-email`)
    await expect(page.locator('.govuk-inset-text')).toContainText(email)
    await fillAnswer(page, 'one-login-check-email', '123456')
    await submit(page, 'one-login-check-email')
    await expect(page).toHaveURL(`${base}/one-login-create-password`)

    await fillField(
      page,
      'one-login-create-password',
      '_password',
      'not-a-real-password1'
    )
    await fillField(
      page,
      'one-login-create-password',
      '_password-confirm',
      'not-a-real-password1'
    )
    await submit(page, 'one-login-create-password')
    await expect(page).toHaveURL(`${base}/one-login-security-codes`)
  }

  test('creating a One Login with an authenticator app signs in', async ({
    page
  }) => {
    await createOneLogin(page, 'agent@example.com')
    await answer(page, 'one-login-security-codes', 'app')
    await submit(page, 'one-login-security-codes')
    await expect(page).toHaveURL(`${base}/one-login-authenticator`)
    await expect(page.locator('img[src$="one-login-qr-code.svg"]')).toHaveCount(
      1
    )
    await expect(
      actionLocator(page, 'one-login-authenticator', 'link')
    ).toHaveAttribute('href', `${base}/one-login-security-codes`)
    await fillAnswer(page, 'one-login-authenticator', '123456')
    await submit(page, 'one-login-authenticator')
    await expect(page).toHaveURL(`${base}/one-login-created`)
    await submit(page, 'one-login-created')
    await continueWithEmail(page, 'agent@example.com')
    // The email is an agent's, so on to choosing the organisation they
    // represent and the developer details, signed in
    await chooseOrganisation(page)
    await expect(page).toHaveURL(`${base}/developer-details`)
    await expect(
      page.locator('.govuk-service-navigation').getByRole('link', {
        name: 'Sign out'
      })
    ).toHaveCount(1)
  })

  test('security codes by text message ask for a phone number', async ({
    page
  }) => {
    await createOneLogin(page, 'new-individual@example.com')
    await answer(page, 'one-login-security-codes', 'sms')
    await submit(page, 'one-login-security-codes')
    await expect(page).toHaveURL(`${base}/one-login-phone-number`)
    await fillAnswer(page, 'one-login-phone-number', '07700 900123')
    await submit(page, 'one-login-phone-number')
    await expect(page).toHaveURL(`${base}/one-login-check-phone`)
    await expect(page.locator('main')).toContainText('07700 900123')
    await fillAnswer(page, 'one-login-check-phone', '123456')
    await submit(page, 'one-login-check-phone')
    await expect(page).toHaveURL(`${base}/one-login-created`)
    await submit(page, 'one-login-created')
    // An email containing "new" still registers a Defra account first
    await expect(page).toHaveURL(`${base}/defra-register`)
  })

  async function reachGateway(page) {
    await reachSignIn(page)
    await answer(page, 'sign-in-method', 'government-gateway')
    await submit(page, 'sign-in-method')
    await expect(page).toHaveURL(`${base}/government-gateway-sign-in`)
    // Government Gateway chrome: its own bar, language toggle, no phase
    // banner, the notification banner above the heading
    await expect(
      page.locator('.govuk-service-navigation__service-name')
    ).toContainText('Government Gateway')
    await expect(page.locator('.govuk-phase-banner')).toHaveCount(0)
    await expect(
      page.getByRole('link', { name: 'Cymraeg', exact: true })
    ).toHaveCount(1)
    await expect(page.locator('.govuk-notification-banner__title')).toHaveText(
      notificationTitle('government-gateway-sign-in')
    )
    await expect(page).toHaveTitle(
      new RegExp(
        `${escapeRegExp(heading('government-gateway-sign-in'))} - GOV.UK$`
      )
    )
  }

  test('signing in with Government Gateway reads the user ID', async ({
    page
  }) => {
    await reachGateway(page)
    await fillField(page, 'government-gateway-sign-in', '_user-id', 'company')
    await fillField(
      page,
      'government-gateway-sign-in',
      '_password',
      'not-a-real-password'
    )
    await submit(page, 'government-gateway-sign-in')
    // The account is for a client, so an agent chooses the organisation
    // they represent and enters the developer details whatever the user ID
    // says
    await chooseOrganisation(page)
    await expect(page).toHaveURL(`${base}/developer-details`)
  })

  test('creating Government Gateway sign in details mints a user ID', async ({
    page
  }) => {
    await reachGateway(page)
    // A link written as ./government-gateway-email resolves to this journey
    await followLink(
      page,
      'government-gateway-sign-in',
      './government-gateway-email'
    )
    await expect(page).toHaveURL(`${base}/government-gateway-email`)
    await fillAnswer(page, 'government-gateway-email', 'agent@example.com')
    await submit(page, 'government-gateway-email')
    await expect(page).toHaveURL(`${base}/government-gateway-confirm-email`)
    await expect(page.locator('main')).toContainText('agent@example.com')
    await fillAnswer(page, 'government-gateway-confirm-email', 'DNCLRK')
    await submit(page, 'government-gateway-confirm-email')
    await expect(page).toHaveURL(`${base}/government-gateway-email-confirmed`)
    await submit(page, 'government-gateway-email-confirmed')
    await expect(page).toHaveURL(`${base}/government-gateway-name`)
    await fillAnswer(page, 'government-gateway-name', 'Jane Agent')
    await submit(page, 'government-gateway-name')
    await expect(page).toHaveURL(`${base}/government-gateway-create-password`)
    await fillField(
      page,
      'government-gateway-create-password',
      '_password',
      'three random words'
    )
    await fillField(
      page,
      'government-gateway-create-password',
      '_password-confirm',
      'three random words'
    )
    await submit(page, 'government-gateway-create-password')
    await expect(page).toHaveURL(`${base}/government-gateway-user-id`)
    await expect(page.locator('.govuk-panel__body')).toHaveText(
      /^\s*(\d\d ){5}\d\d\s*$/
    )
    await expect(page.locator('main')).toContainText('agent@example.com')
    await submit(page, 'government-gateway-user-id')
    await continueWithEmail(page, 'agent@example.com')
    await chooseOrganisation(page)
    await expect(page).toHaveURL(`${base}/developer-details`)
  })
})

test.describe('nrf-request-to-use-1-1 dummy certificates', () => {
  // content/nrf-request-to-use-1-1/certificates.yaml: one link per
  // certificate, for stakeholders
  const { certificates } = loadCertificates()

  test('?ref= shows that certificate and leaves the session alone', async ({
    page
  }) => {
    test.skip(!certificates.length, 'certificates.yaml lists none')
    const [first] = certificates
    await page.goto(`${base}/commitment-certificate?ref=${first.reference}`)
    await expectHeading(page, 'commitment-certificate')
    const main = page.locator('main')
    await expect(main).toContainText(first.reference)
    await expect(main).toContainText(first.fullName)
    await expect(main).toContainText(`${first.units} unit`)
    await expect(page.locator('.app-boundary-map')).toHaveCount(1)
    // Stakeholders' certificates show no price, only the placeholder
    await expect(main).toContainText('£X,XXX')

    // Without ?ref= the page is the session's again: no certificate of the
    // file's
    await page.goto(`${base}/commitment-certificate`)
    await expect(page.locator('main')).not.toContainText(first.reference)
  })

  test('a reference the file does not hold goes to the start', async ({
    page
  }) => {
    await page.goto(`${base}/commitment-certificate?ref=NRL-000000`)
    await expect(page).toHaveURL(`${base}/start`)
  })
})

test.describe('nrf-request-to-use-1-1 signing in with another email', () => {
  test('a different email is checked, and can be swapped by signing in again', async ({
    page
  }) => {
    // The quote was retrieved with jane@example.com (retrieveQuote)
    await reachSignIn(page)
    await signIn(page, 'agent@example.com')
    await expect(page).toHaveURL(`${base}/check-email`)
    await expectHeading(page, 'check-email')
    await expect(page.locator('main')).toContainText('agent@example.com')
    // Reached straight after signing in: nothing to go back to
    await expect(
      page.getByRole('link', { name: 'Back', exact: true })
    ).toHaveCount(0)
    await submit(page, 'check-email')
    await expectError(page, 'check-email')

    // A different email signs out and starts signing in again
    await answer(page, 'check-email', 'different-email')
    await submit(page, 'check-email')
    await expect(page).toHaveURL(`${base}/sign-in-method`)
    await expect(page.getByRole('link', { name: 'Sign out' })).toHaveCount(0)
    await expect(
      optionLocator(page, 'sign-in-method', 'one-login')
    ).not.toBeChecked()

    // The email the quote was retrieved with goes straight on
    await signIn(page, 'jane@example.com')
    await expect(page).toHaveURL(`${base}/defra-choose-organisation`)
  })

  test('continuing keeps the email signed in with', async ({ page }) => {
    await reachSignIn(page)
    await signIn(page, 'agent@example.com')
    await continueWithEmail(page, 'agent@example.com')
    await expect(page).toHaveURL(`${base}/defra-choose-organisation`)
    await expect(page.getByRole('link', { name: 'Sign out' })).toHaveCount(1)
  })

  test('a Government Gateway user ID is not an email, so is not checked', async ({
    page
  }) => {
    await reachSignIn(page)
    await answer(page, 'sign-in-method', 'government-gateway')
    await submit(page, 'sign-in-method')
    await fillField(page, 'government-gateway-sign-in', '_user-id', 'agent')
    await fillField(
      page,
      'government-gateway-sign-in',
      '_password',
      'not-a-real-password'
    )
    await submit(page, 'government-gateway-sign-in')
    await expect(page).toHaveURL(`${base}/defra-choose-organisation`)
  })
})
