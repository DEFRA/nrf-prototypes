/**
 * Hooks for the content-driven "Assume liability" journey
 * (content/assume-liability-1). The engine (app/lib/journey-engine) renders
 * the pages and follows journey.yaml; this file adds the bits that need code:
 *
 *   - a mock sign in: any GOV.UK One Login email or Government Gateway user
 *     ID signs in as the research participant (the footer's "Participant
 *     details" box), or a stand-in developer, and Sign out forgets it.
 *     Defra ID's "Who do you want to represent?" then picks the
 *     organisation the header shows (with Change organisation)
 *   - whether each jointly liable person is part of that organisation, and
 *     theirs when they are not
 *   - the commitments whose planning permission is granted (`records` in
 *     content/assume-liability-1/records.yaml, re-read when it changes),
 *     each with the signed-in user's role, and
 *     the status of the one they assume liability for kept in the session
 *     (`liabilityProgress`) over the file's own
 *   - the record page opened by ?ref=NRL-123456; each record keeps its own
 *     answers, put aside while another is open (`recordAnswers`)
 *   - the home page's boxes, counting the quotes and commitments by
 *     status, and the list of them all (or one box's worth) they open;
 *     ?ur=1 cuts both down to the ones marked `research: true` for user
 *     research (`researchList`), ?ur=0 brings the rest back
 *   - the quote and commitment pages opened the same way, a quote's link to
 *     request to use the levy and the commitments cancelled
 *     (`cancelledCommitments`: when and why, by NRL reference), which stay
 *     in the table as cancelled
 *   - each commitment's dates (`issued: 60 days ago` counts back from
 *     today; it expires 6 months later) and whether it expires soon or
 *     has expired
 *   - the commitment the council withdraws (`withdrawn` in records.yaml):
 *     hidden until the developer opens the email asking them to cancel it
 *     (withdrawn-email, `commitmentWithdrawn`), then "To be cancelled",
 *     with "To do" on the home page's commitments box, until they do
 *   - a secondary user named as jointly liable signs the record's
 *     assumption document (its `signatories` in records.yaml)
 *   - the jointly liable people, added one at a time (name, then email)
 *     into `liablePeople`, changed in place (?_edit=<n>) or removed
 *   - the signatures the assumption document waits for: the user's own
 *     (`youSigned`, from sign-assumption) and the jointly liable people's
 *     (`signatures`, keyed by email), and the research link that signs for
 *     everyone but the user (assumption-document?_signed=all)
 *
 * Nothing here is real: no passwords are checked or stored.
 */

const fs = require('fs')
const path = require('path')
const yaml = require('js-yaml')
const { interpolate } = require('../journey-engine/markdown')
const { validatePage } = require('../journey-engine/validation')
const { signedInPages } = require('../journey-engine/flow')
const { loadJourney } = require('../journey-engine/loader')
const requestToUseHooks = require('../nrf-request-to-use-1-1/hooks')
const { levyFor, LEVY_PLACEHOLDER } = require('../edps')
const {
  APPLICATION_DAYS,
  daysBefore,
  requestDay
} = require('../research-timeline')

const RECORDS_FILE = path.join(
  __dirname,
  '../../../content/assume-liability-1/records.yaml'
)
const REFERENCE = /^NRL-\d{6}$/i

// A levy under this many pounds is paid in full: no instalments
const INSTALMENTS_FROM = 50000

// A levy paid in instalments is split into this many
const INSTALMENT_COUNT = 3

// A commitment expires this many months after it is issued
const COMMITMENT_MONTHS = 6

// `issued: 60 days ago` in records.yaml
const DAYS_AGO = /^(\d+) days? ago$/i

// The stand-in developer, until the facilitator gives the participant's
// details
const MOCK_NAME = 'Trevor Barker'
const MOCK_BUSINESS = 'Fenland Homes'

// The answers that belong to one record's run through the journey, forgotten
// when another record is opened
const ANSWER_KEYS = [
  'assumeLiability',
  'confirmDetails',
  'remindWhen',
  'reminderDate',
  'howToPay',
  'acceptLevy',
  'agreePayInFull',
  'jointlyLiable',
  'liablePerson',
  'liablePersonEmail',
  'liablePersonIndex',
  'liablePeople',
  'signatures',
  'signAgreement',
  'signature',
  'youSigned',
  'useYourDetails',
  'payerDetails'
]

// Kept by "Reset all quotes and commitments" (the home page's research
// link), with the sign in: whether the research list is on, and the
// participant's own commitment handed over by "What happens next"
// (planning-decision)
const KEPT_ON_RESET = ['researchList', 'grantedCommitment']

const SIGN_IN_KEYS = [
  'account',
  'signInEmail',
  'signInMethod',
  'chosenOrganisation'
]

// The request to use journey a quote is used in and a commitment's
// certificate shown by. When a newer version takes over, change it here.
const REQUEST_TO_USE = '/nrf-request-to-use-1-1'

let cache = {
  mtime: 0,
  store: {
    statuses: {},
    tags: {},
    expiringWithin: 30,
    yourDetails: {},
    records: [],
    quotes: [],
    commitments: []
  }
}

/**
 * records.yaml, re-read whenever it changes so edits show on the next page
 * load without a restart
 */
function loadStore() {
  try {
    const { mtimeMs } = fs.statSync(RECORDS_FILE)
    if (mtimeMs !== cache.mtime) {
      const parsed = yaml.load(fs.readFileSync(RECORDS_FILE, 'utf8')) || {}
      cache = {
        mtime: mtimeMs,
        store: {
          statuses: parsed.statuses || {},
          tags: parsed.tags || {},
          expiringWithin: parsed.expiringWithin || 30,
          yourDetails: parsed.yourDetails || {},
          records: parsed.records || [],
          quotes: parsed.quotes || [],
          commitments: parsed.commitments || []
        }
      }
    }
  } catch (error) {
    console.error('assume-liability-1: cannot read records.yaml', error)
  }
  return cache.store
}

// `month: 'short'` writes it as 2 Nov 2026
function formatDate(value, month = 'long') {
  if (!value) {
    return ''
  }
  const date = value instanceof Date ? value : new Date(value)
  if (Number.isNaN(date.getTime())) {
    return String(value)
  }
  return new Intl.DateTimeFormat('en-GB', {
    day: 'numeric',
    month,
    year: 'numeric'
  }).format(date)
}

const MONTHS = 'Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(' ')

// DD MMM YYYY (02 Nov 2026), as the records table writes it. Built by hand
// since Intl's en-GB short month is "Sept"
function tableDate(value) {
  if (!value) {
    return ''
  }
  const date = value instanceof Date ? value : new Date(value)
  if (Number.isNaN(date.getTime())) {
    return String(value)
  }
  const day = String(date.getDate()).padStart(2, '0')
  return `${day} ${MONTHS[date.getMonth()]} ${date.getFullYear()}`
}

function today() {
  return new Date().toISOString().slice(0, 10)
}

// A date from records.yaml: YYYY-MM-DD, or `60 days ago`
function dateOf(value) {
  const match = DAYS_AGO.exec(String(value || '').trim())
  if (match) {
    const date = new Date()
    date.setHours(0, 0, 0, 0)
    date.setDate(date.getDate() - Number(match[1]))
    return date
  }
  return value ? new Date(value) : null
}

/**
 * A red line boundary from the request to use journey's session
 * (`redlineBoundaryPolygon`) as records.yaml writes one: an open ring of
 * [longitude, latitude] pairs, or null when there is none to use
 */
function ringOf(polygon) {
  let coordinates = polygon && polygon.coordinates
  // A GeoJSON polygon's rings rather than the ring on its own
  if (Array.isArray(coordinates) && Array.isArray((coordinates[0] || [])[0])) {
    coordinates = coordinates[0]
  }
  if (!Array.isArray(coordinates)) {
    return null
  }
  const ring = coordinates
    .filter((point) => Array.isArray(point) && point.length >= 2)
    .map(([longitude, latitude]) => [Number(longitude), Number(latitude)])
  const first = ring[0]
  const last = ring[ring.length - 1]
  if (ring.length > 3 && first[0] === last[0] && first[1] === last[1]) {
    ring.pop()
  }
  return ring.length >= 3 ? ring : null
}

// The planning application types the quote asks about (planningType,
// content/nrf-quote-7-1/pages/planning-type.md), as a planning permission
// names them: its type, the suffix of its reference and its description of
// development, for a number of homes
const PLANNING_TYPES = {
  full: {
    label: 'Full planning permission',
    suffix: 'FUL',
    description: (units) =>
      `Full application for ${units} dwellings with access, public open space and drainage`
  },
  outline: {
    label: 'Outline planning permission',
    suffix: 'OUT',
    description: (units) =>
      `Outline application for up to ${units} dwellings with access, public open space and drainage, all other matters reserved`
  },
  hybrid: {
    label: 'Hybrid planning permission',
    suffix: 'HYB',
    description: (units) =>
      `Hybrid application for ${units} dwellings: full permission for the first phase with access, public open space and drainage, and outline permission for the rest`
  }
}

/**
 * The commitment the participant made on the request to use journey (and
 * the quote before it), as the planning decision research aid
 * (planning-decision) hands it over: its NRL reference, number of units,
 * planning application type, red line boundary, the EDP that boundary is
 * in and the levy amount they accepted (or that number of homes at that
 * EDP's rate, app/lib/edps.js), granted today
 */
function grantedCommitmentFrom(data) {
  const units = Number(data.residentialBuildingCount)
  const polygon = data.redlineBoundaryPolygon || {}
  const edp = polygon.intersectingCatchment || data.intersectingCatchment || ''
  const accepted = String(data.levyAmount || '')
  const levy = /^\d[\d,]*$/.test(accepted) ? accepted : levyFor(units, edp)
  return {
    reference: REFERENCE.test(String(data.nrlReference || ''))
      ? String(data.nrlReference).toUpperCase()
      : '',
    units: units > 0 ? units : null,
    planningType: PLANNING_TYPES[data.planningType] ? data.planningType : '',
    boundary: ringOf(polygon),
    edp,
    levyAmount: levy === LEVY_PLACEHOLDER ? '' : levy,
    grantedOn: today()
  }
}

/**
 * The record marked `handover: true` in records.yaml once the council has
 * granted the participant's own commitment (`grantedCommitment`, set by
 * the planning decision research aid): it keeps the record's site and council,
 * but takes the participant's NRL reference, number of units, planning
 * application type, red line boundary, EDP and levy amount (so whether
 * instalments are offered follows their amount), and is granted today. It
 * always shows in a research session.
 */
function handedOver(raw, data) {
  const granted = data.grantedCommitment
  if (!raw.handover || !granted) {
    return raw
  }
  const units = granted.units || raw.units
  const type = PLANNING_TYPES[granted.planningType]
  return {
    ...raw,
    reference: granted.reference || raw.reference,
    research: true,
    units,
    ...(type && {
      planningType: type.label,
      planningReference: String(raw.planningReference || '').replace(
        /\/[A-Z]+$/,
        `/${type.suffix}`
      )
    }),
    // The description of development from the planning permission names
    // the number of homes
    description: type
      ? type.description(units)
      : String(raw.description || '').replace(
          /\b\d[\d,]* dwellings\b/,
          `${units} dwellings`
        ),
    boundary: granted.boundary || raw.boundary,
    edp: granted.edp || raw.edp,
    levyAmount: granted.levyAmount || raw.levyAmount,
    permissionGranted: granted.grantedOn || raw.permissionGranted,
    lastUpdated: granted.grantedOn || raw.lastUpdated
  }
}

// Whether the council has withdrawn a commitment: one with `withdrawn` in
// records.yaml, once the developer has opened the email asking them to
// cancel it (withdrawn-email)
function isWithdrawn(raw, data) {
  return Boolean(raw.withdrawn && data.commitmentWithdrawn)
}

/**
 * A commitment's issue and expiry dates (6 months after it was issued,
 * unless records.yaml gives one) and its status: `cancelled` once the
 * user has cancelled it, else `withdrawn` once the council has withdrawn
 * it (to be cancelled, `withdrawnOn` the day it did), else `active`,
 * `expiring` within the file's `expiringWithin` days of expiring, or
 * `expired`
 */
function commitmentDates(raw, store, data) {
  const issued = dateOf(raw.issued)
  let expires = dateOf(raw.expires)
  if (!expires && issued) {
    expires = new Date(issued)
    expires.setMonth(expires.getMonth() + COMMITMENT_MONTHS)
  }
  const now = new Date()
  now.setHours(0, 0, 0, 0)
  const daysLeft = expires ? Math.round((expires - now) / 86400000) : Infinity
  const cancelled = (data.cancelledCommitments || {})[raw.reference]
  const withdrawnOn = isWithdrawn(raw, data) ? dateOf(raw.withdrawn.on) : null
  let status = 'active'
  if (cancelled) {
    status = 'cancelled'
  } else if (withdrawnOn) {
    status = 'withdrawn'
  } else if (daysLeft < 0) {
    status = 'expired'
  } else if (daysLeft <= store.expiringWithin) {
    status = 'expiring'
  }
  return { issued, expires, status, cancelled, withdrawnOn }
}

/**
 * The research participant, as the facilitator described them in the
 * footer's "Participant details" box: blank strings when nothing was given
 */
function participantOf(data) {
  const given = (data && data.researchParticipant) || {}
  const firstName = String(given.firstName || '').trim()
  const lastName = String(given.lastName || '').trim()
  return {
    fullName: [firstName, lastName].filter(Boolean).join(' '),
    organisation: String(given.organisation || '').trim()
  }
}

/**
 * The signed-in account. `organisationName` is the organisation chosen on
 * Defra ID's "Who do you want to represent?" (the participant's own until
 * then), shown in the header; `organisationPage` is where its Change
 * organisation link goes (app/views/journey-engine/_signed-in-bar.html)
 */
function accountFor(email, data) {
  const participant = participantOf(data)
  const organisation = participant.organisation || MOCK_BUSINESS
  return {
    fullName: participant.fullName || MOCK_NAME,
    businessName: organisation,
    organisationName: organisation,
    organisationPage: 'choose-organisation',
    email: email || ''
  }
}

/**
 * The answers given for a record: the session's own for the record on
 * screen, the ones put aside when another record was opened for the rest
 * (see switchRecord)
 */
function answersFor(reference, data) {
  if (reference === data.recordReference) {
    return data
  }
  return (data.recordAnswers || {})[reference] || {}
}

/**
 * Everyone who signs a record's assumption document, each with the date
 * they signed (`signedOn`, and `signedShort` as 2 Nov 2026) or '' while
 * the document waits for them. On the primary
 * user's record that is the signed-in user (signed on sign-assumption,
 * `youSigned`) then each jointly liable person they named (signed once
 * `signatures` holds their email). On a secondary user's record it is the
 * record's `signatories` from records.yaml, with the signed-in user where
 * it says `you: true`; `signatures` can sign the others too (the research
 * link on the assumption document).
 */
function signatoriesFor(raw, answers, account) {
  const signatures = answers.signatures || {}
  const you = {
    fullName: account.fullName,
    organisation: account.businessName,
    email: account.email,
    you: true,
    signedOn: formatDate(answers.youSigned),
    signedShort: formatDate(answers.youSigned, 'short')
  }
  const other = (person) => ({
    fullName: person.fullName,
    organisation: person.organisation || account.businessName,
    email: person.email,
    signedOn: formatDate(person.signed || signatures[person.email]),
    signedShort: formatDate(person.signed || signatures[person.email], 'short')
  })
  if (raw.role !== 'primary') {
    return (raw.signatories || []).map((person) =>
      person.you ? you : other(person)
    )
  }
  const people = Array.isArray(answers.liablePeople) ? answers.liablePeople : []
  return [you, ...people.map(other)]
}

/**
 * A status from records.yaml as a tag shows it: its `one` label while
 * the document waits for a single signature, when it has one
 */
function statusFor(store, value, signatories) {
  const status = store.statuses[value] || {}
  const waiting = signatories.filter((person) => !person.signedOn).length
  return {
    value,
    label: (waiting === 1 && status.one) || status.label || value,
    colour: status.colour || 'grey'
  }
}

/**
 * Whether a levy can be paid in instalments. A placeholder amount
 * ('X,XXX') can, as every record could before the amounts were filled in.
 */
function offersInstalments(levyAmount) {
  const pounds = Number(String(levyAmount || '').replace(/[£,\s]/g, ''))
  return !Number.isFinite(pounds) || pounds >= INSTALMENTS_FROM
}

/**
 * A levy split into its instalments, as pounds written out ('25,000'):
 * equal whole pounds, any remainder on the first. A placeholder amount
 * ('X,XXX') gives placeholder instalments.
 */
function instalmentAmounts(levyAmount) {
  const pounds = Number(String(levyAmount || '').replace(/[£,\s]/g, ''))
  if (!levyAmount || !Number.isFinite(pounds)) {
    return Array(INSTALMENT_COUNT).fill('X,XXX')
  }
  const each = Math.floor(pounds / INSTALMENT_COUNT)
  const first = pounds - each * (INSTALMENT_COUNT - 1)
  return [first, ...Array(INSTALMENT_COUNT - 1).fill(each)].map((amount) =>
    amount.toLocaleString('en-GB')
  )
}

/**
 * A record from records.yaml as the pages show it: who signs, its status
 * (moved on by the journey: the primary user's record as they assume
 * liability, a secondary user's once they have signed), dates written
 * out, the boundary in the shape `:::map` draws and the signed-in user's
 * organisation as the developer of their own records
 */
function recordFor(raw, store, data) {
  const progress = (data.liabilityProgress || {})[raw.reference] || {}
  const account = data.account || accountFor('', data)
  const primary = raw.role === 'primary'
  const answers = answersFor(raw.reference, data)
  const signatories = signatoriesFor(raw, answers, account)
  const allSigned = signatories.every((person) => person.signedOn)
  let statusValue = progress.status || raw.status
  const updatedOn = answers.youSigned || progress.updatedOn || raw.lastUpdated
  // A secondary user asked to sign: once they have, the document waits for
  // the others, then it is signed by everyone
  if (!primary && raw.status === 'sign' && answers.youSigned) {
    statusValue = allSigned ? 'signed' : 'signatures'
  }
  // The primary user's document, once everyone has signed it: the payment
  // details are next, then checking and submitting
  if (primary && statusValue === 'signatures' && allSigned) {
    statusValue = answers.payerDetails ? 'submit' : 'payment'
  }
  return {
    ...raw,
    primary,
    signatories,
    developer: raw.developer || (primary ? account.businessName : ''),
    primaryUser: primary ? account.fullName : raw.primaryUser,
    status: statusFor(store, statusValue, signatories),
    // Only the primary user of a record whose planning permission is
    // granted is asked to assume liability
    canAssume: primary && statusValue === 'ready',
    // A levy under £50,000 skips "How would you like to pay?" (journey.yaml)
    instalments: offersInstalments(raw.levyAmount),
    instalmentAmounts: instalmentAmounts(raw.levyAmount),
    permissionGranted: formatDate(raw.permissionGranted),
    liabilityAssumed: formatDate(progress.assumedOn || raw.liabilityAssumed),
    lastUpdated: tableDate(updatedOn),
    updatedOn: dateOf(updatedOn),
    boundary: { coordinates: raw.boundary || [] }
  }
}

// The request to use journey's "Enter your NRL reference" with the quote's
// reference filled in
function requestToUseHref(reference) {
  return `${REQUEST_TO_USE}/quote-reference?_nrl=${encodeURIComponent(reference)}`
}

/**
 * The quotes and commitments under the records, each opening its own page
 * (quote-details, commitment-details), with its status and that status's
 * tag colour from records.yaml (see commitmentDates; a quote is always
 * active). A commitment the council withdraws is left out until it has
 * (isWithdrawn), and is last updated the day it did.
 */
function quotesAndCommitmentsFor(store, data) {
  const colour = (status) => store.tags[status] || 'grey'
  const quotes = store.quotes.map((quote) => ({
    type: 'quote',
    status: 'active',
    colour: colour('active'),
    reference: quote.reference,
    site: quote.site,
    research: Boolean(quote.research),
    date: tableDate(quote.created),
    updatedOn: dateOf(quote.created)
  }))
  const commitments = store.commitments
    .filter(
      (commitment) => !commitment.withdrawn || isWithdrawn(commitment, data)
    )
    .map((commitment) => {
      const { issued, status, withdrawnOn } = commitmentDates(
        commitment,
        store,
        data
      )
      const updatedOn = withdrawnOn || issued
      return {
        type: 'commitment',
        status,
        colour: colour(status),
        reference: commitment.reference,
        site: commitment.site,
        research: Boolean(commitment.research),
        date: tableDate(updatedOn),
        updatedOn
      }
    })
  return [...quotes, ...commitments]
}

// Which box on the home page (manage-levy) counts each quote, commitment
// and commitment with planning permission granted. The boxes' words and
// order are the page's `text.cards` (pages/manage-levy.md).
function groupOf(item) {
  if (item.type === 'quote') {
    return 'quotes'
  }
  if (item.type === 'commitment') {
    return ['expired', 'cancelled'].includes(item.status)
      ? 'closed'
      : 'commitments'
  }
  if (item.canAssume) {
    return 'assume'
  }
  return item.status.value === 'liable' ? 'liable' : 'progress'
}

/**
 * Every quote and commitment in one list, most recently updated first:
 * those with planning permission granted (the records), each opening its
 * own page, with its stage (`type`), date, tag and home page box (`group`).
 * In a research session (?ur=1, `researchList`) only those marked
 * `research: true` in records.yaml; the others' pages still open.
 */
function everythingFor(data, routes) {
  const href = (path, reference) =>
    `${path}?ref=${encodeURIComponent(reference)}`
  const granted = data.records.map((record) => ({
    type: 'granted',
    reference: record.reference,
    site: record.site,
    research: Boolean(record.research),
    date: record.lastUpdated,
    updatedOn: record.updatedOn,
    tag: { label: record.status.label, colour: record.status.colour },
    href: href(routes.DEVELOPER_RECORD, record.reference),
    group: groupOf(record),
    status: record.status.value
  }))
  const others = data.quotesAndCommitments.map((item) => ({
    type: item.type,
    reference: item.reference,
    site: item.site,
    research: item.research,
    date: item.date,
    updatedOn: item.updatedOn,
    tag: { status: item.status, colour: item.colour },
    href: href(
      item.type === 'quote' ? routes.QUOTE_DETAILS : routes.COMMITMENT_DETAILS,
      item.reference
    ),
    group: groupOf(item),
    status: item.status
  }))
  const time = (item) => (item.updatedOn ? item.updatedOn.getTime() : 0)
  return [...granted, ...others]
    .filter((item) => !data.researchList || item.research)
    .sort((a, b) => time(b) - time(a))
}

// The box a link to the list asks for (?show=assume), or `all`
function listShowing(cards, value) {
  return Object.prototype.hasOwnProperty.call(cards || {}, value)
    ? value
    : 'all'
}

/**
 * A quote or commitment from records.yaml as its page shows it: dates
 * written out, the boundary in the shape `:::map` draws and, for a
 * commitment, its status (see commitmentDates) with its tag's colour, when
 * and by whom it was withdrawn, and when and why it was cancelled
 */
function detailsFor(raw, store, data) {
  if (!raw) {
    return null
  }
  const details = {
    ...raw,
    created: formatDate(raw.created),
    boundary: { coordinates: raw.boundary || [] }
  }
  if (raw.issued) {
    const { issued, expires, status, cancelled, withdrawnOn } = commitmentDates(
      raw,
      store,
      data
    )
    details.issued = formatDate(issued)
    details.expires = formatDate(expires)
    details.status = status
    details.colour = store.tags[status] || 'grey'
    details.withdrawnBy = raw.withdrawn ? raw.withdrawn.by : ''
    details.withdrawnOn = formatDate(withdrawnOn)
    if (cancelled) {
      details.cancelledOn = formatDate(cancelled.on)
      details.cancelReason = cancelled.reason
    }
  }
  return details
}

/**
 * The records, the record on screen and who signs it, worked out afresh on
 * every page (a preview's sample answers included). `sharedLiability`: the
 * record has more than one person liable (the signing page says so).
 */
function refresh(data) {
  const store = loadStore()
  data.records = store.records.map((raw) =>
    recordFor(handedOver(raw, data), store, data)
  )
  // The participant's own commitment, granted by the council in the
  // planning decision research aid, which permission-email names
  data.grantedRecord = data.grantedCommitment
    ? data.records.find((record) => record.handover) || null
    : null
  data.quotesAndCommitments = quotesAndCommitmentsFor(store, data)
  data.quote = detailsFor(
    store.quotes.find((quote) => quote.reference === data.quoteReference),
    store,
    data
  )
  data.commitment = detailsFor(
    store.commitments.find(
      (commitment) => commitment.reference === data.commitmentReference
    ),
    store,
    data
  )
  // The one the council withdraws, which withdrawn-email names
  data.withdrawnCommitment = detailsFor(
    store.commitments.find((commitment) => commitment.withdrawn),
    store,
    data
  )
  data.record =
    data.records.find((record) => record.reference === data.recordReference) ||
    null
  data.signatories = data.record ? data.record.signatories : []
  // Everyone liable but the lead developer (the first signatory), listed
  // as developers under them in the assumption email
  data.otherSignatories = data.signatories.slice(1)
  data.sharedLiability = data.signatories.length > 1
}

/**
 * Open another record: the answers given for the one on screen are put
 * aside (`recordAnswers`, keyed by NRL reference) and the new record's own
 * come back, so moving between records loses nothing
 */
function switchRecord(data, reference) {
  const stash = (data.recordAnswers = data.recordAnswers || {})
  const current = {}
  for (const key of ANSWER_KEYS) {
    if (data[key] !== undefined) {
      current[key] = data[key]
    }
    delete data[key]
  }
  if (data.recordReference) {
    stash[data.recordReference] = current
  }
  Object.assign(data, stash[reference] || {})
  delete stash[reference]
  data.recordReference = reference
}

function setProgress(data, status) {
  const reference = data.recordReference
  if (!reference) {
    return
  }
  data.liabilityProgress = data.liabilityProgress || {}
  const progress = { status, updatedOn: today() }
  if (status === 'liable') {
    progress.assumedOn = today()
  }
  data.liabilityProgress[reference] = progress
}

function forgetLiablePerson(data) {
  delete data.liablePerson
  delete data.liablePersonEmail
  delete data.liablePersonIndex
}

/**
 * A page past signing in opened straight from its address (the tools page,
 * a bookmark, a research facilitator jumping ahead) signs the user in as
 * the participant or stand-in, and a page about the record being assumed
 * opens the primary user's granted record, rather than sending them back
 * to sign in
 */
function context(ctx) {
  const { data, journey, page, preview, query } = ctx
  // ?ur=1 on any page cuts the home page and its list down to the
  // quotes and commitments marked `research: true` in records.yaml, for
  // the rest of the session; ?ur=0 shows them all again
  if (query.ur !== undefined) {
    data.researchList = !['0', 'off', 'false'].includes(String(query.ur))
  }
  delete data.ur
  if (!preview && !data.account) {
    const pages = signedInPages(journey)
    if (page.id === 'choose-organisation' || (pages && pages.has(page.id))) {
      data.account = accountFor('', data)
    }
  }
  refresh(data)
  if (
    !preview &&
    !data.recordReference &&
    page.guard &&
    page.guard.key === 'recordReference'
  ) {
    const ready = data.records.find((record) => record.canAssume)
    if (ready) {
      switchRecord(data, ready.reference)
      refresh(data)
    }
  }
}

// Sign out forgets the account and returns to "How do you want to sign in?"
const signInMethod = {
  routes(router, journey) {
    const routes = { SIGN_OUT: `${journey.basePath}/sign-out` }
    router.get(routes.SIGN_OUT, (req, res) => {
      const data = (req.session && req.session.data) || {}
      for (const key of SIGN_IN_KEYS) {
        delete data[key]
      }
      res.redirect(`${journey.basePath}/sign-in-method`)
    })
    return routes
  }
}

const oneLoginSignIn = {
  process(ctx) {
    // The password field is named _password so the kit never stores it;
    // make sure of that here too
    delete ctx.data._password
    ctx.data.account = accountFor(ctx.data.signInEmail, ctx.data)
  }
}

const governmentGatewaySignIn = {
  process(ctx) {
    ctx.data.account = accountFor('', ctx.data)
  }
}

// Defra ID's "Who do you want to represent?": the organisation chosen goes
// into the header and is the developer on the user's own records. The
// labels are the page's copy; the first names the research participant's
// organisation (or the stand-in), so filling it in gives the name the page
// showed.
const chooseOrganisation = {
  process(ctx, value) {
    const { data, page } = ctx
    const chosen = (page.content.options || []).find(
      (option) => String(option.value) === String(value)
    )
    if (chosen && data.account) {
      const name = interpolate(chosen.label, data, { escape: false }).trim()
      data.account.organisationName = name
      data.account.businessName = name
    }
  }
}

// developer-record?ref=NRL-123456 opens that record, with the answers given
// for it before
const developerRecord = {
  load(ctx) {
    const { data, query, preview } = ctx
    if (preview) {
      return
    }
    const ref = String(query.ref || '')
      .trim()
      .toUpperCase()
    delete data.ref
    if (REFERENCE.test(ref) && ref !== data.recordReference) {
      switchRecord(data, ref)
      refresh(data)
    }
    if (!data.record) {
      return { redirect: ctx.journey.routes.MANAGE_LEVY }
    }
  },
  // Only the primary user of a granted record has the question to answer
  process(ctx) {
    if (!ctx.data.record || !ctx.data.record.canAssume) {
      return { redirect: ctx.page.path }
    }
  }
}

// A commitment's "View commitment certificate" link
// (view-commitment-certificate?ref=NRL-567890, or the commitment open on
// commitment-details): its details go where the request to use journey's
// certificate reads them, then that page opens with a Back link to the
// records, or to the commitment's page when it came from there
// (?_from=commitment-details; see app/lib/nrf-request-to-use-1-1/hooks.js)
//
// The page itself: a box for each group of quotes and commitments
// (`text.cards` in pages/manage-levy.md, in that order), each with how many
// there are, a link to the list showing just them and a caption. A box's
// tag shows while it has something in it, or with `tagWhen: withdrawn`
// only while it holds something at that status. Coming home forgets which
// list was open, so the pages it opens go Back here.
const manageLevy = {
  load(ctx) {
    if (!ctx.preview) {
      delete ctx.data.listShowing
    }
  },
  get(ctx, model) {
    // Shown once, after "When do you want to be reminded?"
    model.reminderSet = ctx.data.reminderSet
    if (!ctx.preview) {
      delete ctx.data.reminderSet
    }
    const cards = model.content.text.cards || {}
    const routes = ctx.journey.routes
    const all = everythingFor(ctx.data, routes)
    model.cards = Object.entries(cards).map(([id, card]) => {
      const items = all.filter((item) => item.group === id)
      const tagged = card.tagWhen
        ? items.filter((item) => item.status === card.tagWhen)
        : items
      return {
        count: items.length,
        label: card.label,
        caption: card.caption,
        // A tag in the box's top right corner (`tag: New`), while there is
        // something in it (or something at its `tagWhen` status)
        tag: tagged.length ? card.tag : '',
        tagColour: card.tagColour,
        href: `${routes.QUOTES_AND_COMMITMENTS}?show=${id}`
      }
    })
    model.listPath = `${routes.QUOTES_AND_COMMITMENTS}?show=all`
  },
  routes(router, journey) {
    const routes = {
      VIEW_CERTIFICATE: `${journey.basePath}/view-commitment-certificate`,
      RESET: `${journey.basePath}/reset`
    }
    // Reset all quotes and commitments (a research link in the footer):
    // forgets every answer this session (the journey's `session:` keys),
    // so every record, quote and commitment is as records.yaml has it,
    // keeping the user signed in, the research list on or off and the
    // participant's details, and opens the home page
    router.get(routes.RESET, (req, res, next) => {
      try {
        const data = (req.session && req.session.data) || {}
        const kept = [...SIGN_IN_KEYS, ...KEPT_ON_RESET]
        for (const key of loadJourney(journey.id).session) {
          if (!kept.includes(key)) {
            delete data[key]
          }
        }
        // Saved before redirecting: the session file is written after the
        // response otherwise, and the home page could read the old one
        req.session.save((error) =>
          error ? next(error) : res.redirect(`${journey.basePath}/manage-levy`)
        )
      } catch (error) {
        next(error)
      }
    })
    router.get(routes.VIEW_CERTIFICATE, (req, res) => {
      const data = (req.session && req.session.data) || {}
      const reference = String(req.query.ref || data.commitmentReference || '')
      const from =
        req.query._from === 'commitment-details'
          ? 'commitment-details'
          : 'manage-levy'
      const store = loadStore()
      const commitment = store.commitments.find(
        (item) => item.reference === reference
      )
      if (!commitment) {
        return res.redirect(`${journey.basePath}/manage-levy`)
      }
      const account = data.account || {}
      const { issued, expires } = commitmentDates(commitment, store, data)
      data.nrlReference = commitment.reference
      data.certificate = {
        issueDate: formatDate(issued),
        expiryDate: formatDate(expires)
      }
      data.levyAmount = commitment.levyAmount
      data.edpName = commitment.edp
      data.residentialBuildingCount = commitment.units
      data.redlineBoundaryPolygon = { coordinates: commitment.boundary || [] }
      data.developerDetails = {
        fullName: account.fullName,
        ...(commitment.address || {})
      }
      res.redirect(`${REQUEST_TO_USE}/commitment-certificate?_from=${from}`)
    })
    return routes
  }
}

/**
 * A quote's or commitment's page opened by ?ref=NRL-456789: `key` is the
 * session key that remembers which one is open, so the pages after it
 * (and a Back link from the quote journey's delete pages) find it again.
 * Anything not in records.yaml goes back to the records.
 */
function openDetails(key, item) {
  return {
    load(ctx) {
      const { data, query, preview, journey } = ctx
      if (preview) {
        return
      }
      const ref = String(query.ref || '')
        .trim()
        .toUpperCase()
      delete data.ref
      if (REFERENCE.test(ref) && ref !== data[key]) {
        data[key] = ref
        refresh(data)
      }
      if (!data[item]) {
        return { redirect: journey.routes.MANAGE_LEVY }
      }
    }
  }
}

// Its Request to use button (quote-details/request-to-use) opens the request
// to use journey with the quote's NRL reference filled in
const quoteDetails = {
  ...openDetails('quoteReference', 'quote'),
  routes(router, journey) {
    const routes = {
      USE_QUOTE: `${journey.basePath}/quote-details/request-to-use`
    }
    router.get(routes.USE_QUOTE, (req, res) => {
      const data = (req.session && req.session.data) || {}
      if (!data.quoteReference) {
        return res.redirect(`${journey.basePath}/manage-levy`)
      }
      res.redirect(requestToUseHref(data.quoteReference))
    })
    return routes
  }
}

const commitmentDetails = openDetails('commitmentReference', 'commitment')

// Every quote and commitment in one table, or those one of the home page's
// boxes counts (?show=assume; ?show=all for everything). The choice is
// kept (`listShowing`), so a page opened from the table goes Back to the
// same list, and coming home forgets it.
const quotesAndCommitments = {
  load(ctx) {
    const { data, query, preview } = ctx
    delete data.show
    if (!preview && query.show) {
      data.listShowing = String(query.show)
    }
  },
  get(ctx, model) {
    const home = ctx.journey.pages.find((page) => page.id === 'manage-levy')
    const cards = (home && home.content.text.cards) || {}
    const showing = listShowing(cards, ctx.data.listShowing)
    const all = everythingFor(ctx.data, ctx.journey.routes)
    model.items =
      showing === 'all' ? all : all.filter((item) => item.group === showing)
    model.filtered = showing !== 'all'
    if (model.filtered) {
      model.listHeading = cards[showing].label
    }
    model.allPath = `${ctx.journey.routes.QUOTES_AND_COMMITMENTS}?show=all`
  }
}

// Cancel commitment: when and why are kept by NRL reference, so it stays
// in "Your quotes and commitments" as cancelled. The reason box starts
// empty for the next one.
const cancelCommitment = {
  process(ctx) {
    const { data } = ctx
    data.cancelledCommitments = {
      ...(data.cancelledCommitments || {}),
      [data.commitmentReference]: { on: today(), reason: data.cancelReason }
    }
    delete data.cancelReason
  }
}

// The email asking the developer to cancel the commitment the council has
// withdrawn: opening it is the council withdrawing it, so it shows on the
// home page as "To be cancelled" from now on
/**
 * "What happens next" (planning-decision), a user research aid between the
 * request to use journey and this one, opened from the footer of that
 * journey's email and commitment certificate. The participant submits their
 * planning application with the certificate, watches it arrive in the
 * council's system and planning permission be granted, then opens the
 * email this journey starts on. Its words are in the template, not
 * content/: like the participant details box, it is not part of the
 * service under test.
 *
 * Open email hands the participant's commitment over (`grantedCommitment`:
 * see handedOver), forgets any earlier run through this journey's records,
 * turns the research list on (as ?ur=1 does) and opens permission-email.
 */
// The desk calendar's pages on planning-decision: from the day the
// application went in, 8 weeks before the decision, to the decision itself
// (app/lib/research-timeline.js)
function calendarPages(decided) {
  const gap = APPLICATION_DAYS / 3
  return [3, 2, 1, 0].map((step) => {
    const days = Math.round(step * gap)
    const date = daysBefore(decided, days)
    return { day: date.getDate(), month: MONTHS[date.getMonth()] }
  })
}

const permissionEmail = {
  routes(router, journey) {
    const routes = {
      PLANNING_DECISION: `${journey.basePath}/planning-decision`,
      OPEN_EMAIL: `${journey.basePath}/planning-decision/open-email`
    }
    router.get(routes.PLANNING_DECISION, (req, res) => {
      const data = (req.session && req.session.data) || {}
      const store = loadStore()
      const base = store.records.find((record) => record.handover) || {}
      const granted = grantedCommitmentFrom(data)
      const record = handedOver(base, { grantedCommitment: granted })
      const account = data.account || {}
      const participant = participantOf(data)
      const certificate = data.certificate || {}
      res.render('assume-liability-1/planning-decision', {
        data,
        commitment: {
          reference: record.reference,
          units: record.units,
          holder: account.fullName || participant.fullName || MOCK_NAME,
          business:
            account.organisationName ||
            account.businessName ||
            participant.organisation ||
            '',
          issueDate: certificate.issueDate || formatDate(requestDay()),
          expiryDate: certificate.expiryDate || ''
        },
        record,
        // The quote the participant retrieved, in the inbox under the rest
        quoteReference: REFERENCE.test(String(data.quoteReference || ''))
          ? String(data.quoteReference).toUpperCase()
          : 'NRL-123456',
        grantedOn: formatDate(granted.grantedOn),
        calendar: calendarPages(granted.grantedOn),
        // The council's Received stamp on the application in its in-tray
        receivedOn: formatDate(
          daysBefore(granted.grantedOn, APPLICATION_DAYS),
          'short'
        ),
        // Two of the council's own applications, under it in the in-tray
        otherRows: [
          { reference: 'NRL-604117', planning: '2026/1187/FUL' },
          { reference: 'NRL-598230', planning: '2026/1102/OUT' }
        ],
        openEmailHref: routes.OPEN_EMAIL,
        homeHref: '/'
      })
    })
    router.get(routes.OPEN_EMAIL, (req, res, next) => {
      const data = (req.session && req.session.data) || {}
      data.grantedCommitment = grantedCommitmentFrom(data)
      data.researchList = true
      for (const key of [
        ...ANSWER_KEYS,
        'recordReference',
        'recordAnswers',
        'liabilityProgress',
        'listShowing'
      ]) {
        delete data[key]
      }
      // Saved before redirecting, as reset does
      req.session.save((error) =>
        error
          ? next(error)
          : res.redirect(`${journey.basePath}/permission-email`)
      )
    })
    return routes
  }
}

const withdrawnEmail = {
  load(ctx) {
    if (!ctx.preview) {
      ctx.data.commitmentWithdrawn = true
      refresh(ctx.data)
    }
  }
}

// A levy under £50,000 is never asked how it will be paid (its review
// page's Change link included): it is paid in full
const howToPay = {
  load(ctx) {
    const { data, preview, journey } = ctx
    if (!preview && data.record && !data.record.instalments) {
      data.howToPay = 'one-off'
      return { redirect: journey.routes.PAY_IN_FULL }
    }
  }
}

// "On a specific date" on remind-later: the day, month and year boxes
const DATE_PARTS = ['day', 'month', 'year']

function dateFieldsOf(page) {
  return DATE_PARTS.map((part) => `${page.field}-date-${part}`)
}

// The reminder's date as YYYY-MM-DD: 6 months, 1 year or 2 years from
// today, or the date entered. `error` names what is wrong with an entered
// date: required, invalid or past (`text.date.errors` in the page's copy).
function reminderDateFrom(page, body) {
  const choice = body[page.field]
  const months = { '6-months': 6, '1-year': 12, '2-years': 24 }[choice]
  if (months) {
    const date = new Date()
    date.setMonth(date.getMonth() + months)
    return { date: date.toISOString().slice(0, 10) }
  }
  const raw = dateFieldsOf(page).map((name) => String(body[name] || '').trim())
  if (raw.every((part) => !part)) {
    return { error: 'required' }
  }
  if (raw.some((part) => !/^\d+$/.test(part)) || raw[2].length !== 4) {
    return { error: 'invalid' }
  }
  const [day, month, year] = raw.map(Number)
  const date = new Date(Date.UTC(year, month - 1, day))
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    return { error: 'invalid' }
  }
  if (date.toISOString().slice(0, 10) <= today()) {
    return { error: 'past' }
  }
  return { date: date.toISOString().slice(0, 10) }
}

// When do you want to be reminded? "On a specific date" needs a real date
// in the future. Continue keeps the date and leaves a success banner for
// the home page (`text.confirmation`).
const remindLater = {
  validate(ctx) {
    const { page, body } = ctx
    const result = validatePage(page, body)
    if (!result.ok) {
      return { ...result, values: body }
    }
    if (result.value === 'date') {
      const { error } = reminderDateFrom(page, body)
      if (error) {
        const errors = (page.content.text.date || {}).errors || {}
        const message = errors[error]
        return {
          ok: false,
          errors: [{ field: dateFieldsOf(page)[0], message }],
          error: message,
          values: body
        }
      }
    }
    return result
  },
  get(ctx, model) {
    model.dateFields = dateFieldsOf(ctx.page)
    // The date entered before, split into its boxes
    const saved = ctx.data.remindWhen === 'date' && ctx.data.reminderDate
    model.savedDate = saved ? saved.split('-').map(Number).reverse() : []
  },
  getOnError: true,
  process(ctx) {
    const { data, page, body } = ctx
    data.reminderDate = reminderDateFrom(page, body).date
    data.reminderSet = String(page.content.text.confirmation || '')
      .replace('{date}', formatDate(data.reminderDate))
      .replace('{reference}', data.recordReference)
  }
}

// No forgets anyone added; Yes with nobody added yet starts a fresh person
const anyoneElse = {
  process(ctx) {
    const { data } = ctx
    if (data.jointlyLiable !== 'yes') {
      delete data.liablePeople
      delete data.signatures
      // Nobody else to send it to: the document waits for the user alone
      setProgress(data, 'signatures')
    }
    forgetLiablePerson(data)
  }
}

// ?_new=1 (Add another person) starts a fresh person; ?_edit=<n> (a Change
// link on the list) fills the pages with that person's details
const liablePersonName = {
  load(ctx) {
    const { data, query, preview } = ctx
    if (preview) {
      return
    }
    if (query._new !== undefined) {
      forgetLiablePerson(data)
    }
    const index = Number.parseInt(query._edit, 10)
    const person = (data.liablePeople || [])[index]
    if (person) {
      data.liablePersonIndex = index
      data.liablePerson = {
        fullName: person.fullName,
        sameOrganisation: person.organisation ? 'no' : 'yes',
        organisation: person.organisation
      }
      data.liablePersonEmail = person.email
    }
  },
  // The organisation's name is required once No is chosen, and forgotten
  // when Yes is. The messages may name the user's organisation.
  validate(ctx) {
    const { page, body, data } = ctx
    const result = validatePage(page, body)
    const errors = result.ok ? [] : [...result.errors]
    const orgField = page.content.fields.find(
      (field) => field.name === 'organisation'
    )
    if (
      body['same-organisation'] === 'no' &&
      !String(body.organisation || '').trim()
    ) {
      errors.push({
        field: orgField.name,
        message: (orgField.errors || {}).required
      })
    }
    if (errors.length) {
      const named = errors.map((item) => ({
        ...item,
        message: interpolate(item.message, data, { escape: false })
      }))
      return { ok: false, errors: named, error: named[0].message, values: body }
    }
    const value = { ...result.value }
    if (value.sameOrganisation !== 'no') {
      delete value.organisation
    }
    return { ok: true, value }
  },
  // The same for the error state on the screen wall (?preview=1&error=1)
  get(ctx, model) {
    if (model.errors && model.errors.length) {
      model.errors = model.errors.map((item) => ({
        ...item,
        message: interpolate(item.message, ctx.data, { escape: false })
      }))
      model.error = model.errors[0].message
    }
  }
}

// Adds the person to the list, or updates the one being changed. An email
// already on the list is refused (`errors.duplicate` in the page's copy).
const liablePersonEmail = {
  process(ctx) {
    const { data, page } = ctx
    const people = Array.isArray(data.liablePeople)
      ? [...data.liablePeople]
      : []
    const index = Number.isInteger(data.liablePersonIndex)
      ? data.liablePersonIndex
      : -1
    const email = String(data.liablePersonEmail || '').trim()
    const taken = people.some(
      (person, i) =>
        i !== index && person.email.toLowerCase() === email.toLowerCase()
    )
    if (taken) {
      return { error: page.content.errors.duplicate }
    }
    const person = {
      fullName: data.liablePerson.fullName,
      organisation:
        data.liablePerson.sameOrganisation === 'no'
          ? data.liablePerson.organisation || ''
          : '',
      email
    }
    if (people[index]) {
      if (data.signatures && people[index].email !== email) {
        delete data.signatures[people[index].email]
      }
      people[index] = person
    } else {
      people.push(person)
    }
    data.liablePeople = people
    forgetLiablePerson(data)
  }
}

// The list's Remove links (liable-people-check/remove?_index=<n>); removing
// the last person returns to "Is there anyone else...?"
const liablePeopleCheck = {
  routes(router, journey) {
    const routes = {
      REMOVE_LIABLE_PERSON: `${journey.basePath}/liable-people-check/remove`
    }
    router.get(routes.REMOVE_LIABLE_PERSON, (req, res) => {
      const data = (req.session && req.session.data) || {}
      const people = Array.isArray(data.liablePeople) ? data.liablePeople : []
      const index = Number.parseInt(req.query._index, 10)
      if (people[index]) {
        if (data.signatures) {
          delete data.signatures[people[index].email]
        }
        people.splice(index, 1)
      }
      if (!people.length) {
        delete data.liablePeople
        return res.redirect(`${journey.basePath}/anyone-else`)
      }
      res.redirect(`${journey.basePath}/liable-people-check`)
    })
    return routes
  },
  // Save and continue sends the assumption document to everyone listed
  process(ctx) {
    ctx.data.signatures = ctx.data.signatures || {}
    setProgress(ctx.data, 'signatures')
  }
}

// The research links that sign for everyone else on the document
// (?_signed=all; the user signs for themselves on sign-assumption, from
// Continue to sign) and that take the user's own signature off it again
// (?_unsign=you), and each Remind link on the main liable
// person's record (?_remind=<n>, a mock: the page says a reminder went to
// them). Continue only once everyone has
// signed.
const assumptionDocument = {
  load(ctx) {
    const { data, query, preview, page } = ctx
    if (preview) {
      return
    }
    // Only the main liable person reminds the others
    const reminded = data.signatories[Number.parseInt(query._remind, 10)]
    if (reminded && !reminded.you && data.record && data.record.primary) {
      data.reminderSent = reminded.fullName
      return { redirect: page.path }
    }
    if (query._unsign === 'you') {
      delete data.youSigned
      delete data.signAgreement
      delete data.signature
      return { redirect: page.path }
    }
    if (query._signed !== 'all') {
      return
    }
    data.signatures = data.signatures || {}
    for (const person of data.signatories) {
      if (!person.you && person.email) {
        data.signatures[person.email] = data.signatures[person.email] || today()
      }
    }
    return { redirect: page.path }
  },
  get(ctx, model) {
    const { data } = ctx
    model.primary = Boolean(data.record && data.record.primary)
    const waiting = data.signatories.filter((person) => !person.signedOn)
    const you = data.signatories.find((person) => person.you)
    model.youSigned = Boolean(you && you.signedOn)
    // The main liable person can remind anyone else still to sign
    model.canRemind = model.primary && waiting.some((person) => !person.you)
    model.waitingCount = waiting.length
    model.allSigned = waiting.length === 0
    // The tags come from records.yaml, like the record's own: the
    // document's, and each person's while it waits for them
    const store = loadStore()
    model.documentStatus = statusFor(
      store,
      model.allSigned ? 'signed' : 'signatures',
      data.signatories
    )
    model.personWaiting = statusFor(store, 'signatures', [{}])
    // Shown once, after a Remind link or signing
    model.reminderSent = data.reminderSent
    delete data.reminderSent
    model.justSigned = Boolean(data.justSigned)
    delete data.justSigned
  },
  // Only the primary user goes on to the payment details
  process(ctx) {
    const { record, signatories } = ctx.data
    if (
      !record ||
      !record.primary ||
      signatories.some((person) => !person.signedOn)
    ) {
      return { redirect: ctx.page.path }
    }
  }
}

// Agreeing signs the assumption document for the user, who returns to
// it with a success banner
const signAssumption = {
  process(ctx) {
    ctx.data.youSigned = today()
    ctx.data.justSigned = true
  }
}

// Yes fills the payment details with the user's own: their name,
// organisation and email address (blank if they signed in without one, as
// through Government Gateway), and its address and Company Registration Number from
// records.yaml (`yourDetails`), keeping any VAT registration or purchase
// order number already entered. No leaves every field blank.
const useYourDetails = {
  process(ctx) {
    const { data } = ctx
    if (data.useYourDetails === 'yes') {
      const account = data.account || accountFor('', data)
      data.payerDetails = {
        ...(data.payerDetails || {}),
        payerName: account.fullName,
        businessName: account.businessName,
        emailAddress: account.email || '',
        ...loadStore().yourDetails
      }
    } else {
      delete data.payerDetails
    }
  }
}

// Confirm and submit: the record's liability is assumed
const reviewLiability = {
  process(ctx) {
    setProgress(ctx.data, 'liable')
  }
}

// The liability notice, on the request to use journey's commitment
// certificate template: that page's hook gives its contents list and print
// link (app/lib/nrf-request-to-use-1-1/hooks.js). Opened from the email it
// has no Back link; from a record's "View liability notice" button
// (?_from=developer-record) it goes Back to the record.
const liabilityNotice = {
  get(ctx, model) {
    requestToUseHooks['commitment-certificate'].get(ctx, model)
    if (ctx.query._from === 'developer-record') {
      model.backLink = ctx.journey.routes.DEVELOPER_RECORD
    }
  }
}

module.exports = {
  context,
  'liability-notice': liabilityNotice,
  'sign-in-method': signInMethod,
  'one-login-password': oneLoginSignIn,
  'government-gateway-sign-in': governmentGatewaySignIn,
  'choose-organisation': chooseOrganisation,
  'manage-levy': manageLevy,
  'quotes-and-commitments': quotesAndCommitments,
  'developer-record': developerRecord,
  'quote-details': quoteDetails,
  'commitment-details': commitmentDetails,
  'cancel-commitment': cancelCommitment,
  'permission-email': permissionEmail,
  'withdrawn-email': withdrawnEmail,
  'remind-later': remindLater,
  'how-to-pay': howToPay,
  'anyone-else': anyoneElse,
  'liable-person-name': liablePersonName,
  'liable-person-email': liablePersonEmail,
  'liable-people-check': liablePeopleCheck,
  'assumption-document': assumptionDocument,
  'sign-assumption': signAssumption,
  'use-your-details': useYourDetails,
  'review-liability': reviewLiability
}
