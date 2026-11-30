/**
 * Hooks for the content-driven LPA journey "Manage commitments to the
 * nature restoration levy" (content/lpa-manage-1). The engine renders the
 * pages and follows journey.yaml; this file adds the bits that need code:
 *
 *   - the officer signing in with the mock GOV.UK One Login: the name the
 *     facilitator gave in the footer's "Participant details" box, or a
 *     stand-in, shown in the staff header over "Scarfolk Council" (or the
 *     participant's local planning authority, given in the same box, whose
 *     county then joins every commitment's address and whose name makes
 *     the council's email domain). An
 *     email with "new" in it stands for a council that has no records yet:
 *     records.yaml's records are hidden and the officer lands on "Enter an
 *     NRL reference" rather than the dashboard
 *   - a mock commitment store: content/lpa-manage-1/records.yaml holds the
 *     commitments developers have submitted and the records the council
 *     already has. Retrieving a reference finds it there, or the commitment
 *     made in nrf-request-to-use-1 this session, or the file's `fallback`
 *   - the records the officer adds, and every status they change, kept in
 *     the session (`lpaRecords`) over the file's own
 *   - the dashboard's counts and its table of every record, with search,
 *     filters, sortable columns and pages. Commitments sent to the council
 *     that have no record yet (`listed: true` in records.yaml) are in the
 *     table too, for review, their NRL reference linking to adding their
 *     planning application reference
 *   - a reference the council already has a record for asks whether it is
 *     a planning variation; one that is takes the new planning application
 *     reference and keeps the original on the record. One for an outline
 *     application asks whether it is reserved matters instead; Yes asks the
 *     reserved matters questions for it, whatever stage it is at
 *   - a commitment the developer made for a variation names the original
 *     application's NRL reference (`originalReference`, from
 *     nrf-request-to-use-1 or records.yaml): the two records link to each
 *     other
 *   - the record page's audit timeline and its review options, which post
 *     back to the page and return to the dashboard, and the full
 *     certificate behind it
 *   - choosing Granted asks for the planning decision details (reference,
 *     units, planning type, address and description) and checks them
 *     before the stage changes
 *   - once the commitment details are reviewed the record page offers the
 *     planning stages possible from the stage the application is at; a
 *     granted outline application has a button (add-reserved-matters, its
 *     own route) to the reserved matters questions, whose check answers
 *     page adds a reserved matters application to the record; a full
 *     planning application not linked with
 *     another record has a button to "Enter the planning application
 *     reference for this amendment" (add-amendment), as if its NRL
 *     reference had been retrieved and said to be an amendment
 *
 * Nothing here is real: no passwords are checked or stored.
 */

const fs = require('fs')
const path = require('path')
const yaml = require('js-yaml')
const { message } = require('../journey-engine/validation')
const { loadJourney } = require('../journey-engine/loader')
const { buildContext, buildModel } = require('../journey-engine/router')
const { participantOf } = require('../nrf-request-to-use-1/hooks')
const { certificateContents } = require('../nrf-request-to-use-1-1/hooks')

const RECORDS_FILE = path.join(
  __dirname,
  '../../../content/lpa-manage-1/records.yaml'
)
const REFERENCE = /^NRL-\d{6}$/
// Who is signed in when the facilitator has not given the participant's name
const MOCK_OFFICER = 'John Smith'
// How many records the dashboard's table shows, and the full table per page
const RECORDS_PER_PAGE = 10
// The status of a commitment in the table with no record yet, of a record
// an officer has just added, and the stage of its planning application
const PENDING_STATUS = 'for-review'
const ADDED_STATUS = 'in-review'
const ADDED_STAGE = 'applied'
// Rejecting asks why on its own page, with an optional comment
const REJECTED_STATUS = 'rejected'
const COMMENT_FIELD = 'reject-comment'
// Reviewing the commitment details moves a record on to its planning
// application's stage; putting it off keeps it In review
const REVIEWED_STATUS = 'reviewed'
const REVIEW_LATER = 'review-later'
const PLANNING_STEP = 'planning'
const GRANTED_STAGE = 'granted'
// An outline planning application, once granted, takes reserved matters
// applications, a question a page: each a reference, the matters it is
// for, the number of units when those include layout or scale, and a short
// description. One added here has no stage, so it shows as applied
// (records.yaml's can give theirs a `status`)
const OUTLINE_TYPE = 'Outline planning permission'
// A full planning application's record takes a planning amendment from its
// record page
const FULL_TYPE = 'Full planning permission'
const RESERVED_MATTERS = 'reserved-matters'
// The answers each reserved matters page keeps, cleared when the questions
// start again
const RESERVED_MATTERS_KEYS = [
  'reservedMattersReference',
  'reservedMattersMatters',
  'reservedMattersUnits',
  'reservedMattersDescription'
]
// The matters that settle how many units there are
const UNIT_MATTERS = ['layout', 'scale']
// Choosing Granted asks for the planning decision details first; the
// answers each page keeps, cleared when the questions start again
const DECISION_KEYS = [
  'decisionReference',
  'decisionUnits',
  'decisionPlanningType',
  'decisionDescription'
]
// "Is this a planning variation?"
const IS_VARIATION = 'yes'
const IS_RESERVED_MATTERS = 'yes'
const SESSION_KEYS = ['officer', 'signInEmail']
// Signing in with an email containing this is a council with no records yet
const NEW_COUNCIL = 'new'
// The council's email domain, for an officer records.yaml gives no email
const COUNCIL_DOMAIN = 'scarfolk.gov.uk'
// The words around a council's place name: "Norfolk County Council",
// "Royal Borough of Greenwich", "City of York Council", "Broads Authority"
const COUNCIL_PREFIX = /^(the\s+)?(((royal|london)\s+)?borough|city)\s+of\s+/i
const COUNCIL_SUFFIX =
  /\s+(((metropolitan\s+)?(county|city|district|borough)\s+)?council|(national\s+park\s+)?authority)$/i
const POSTCODE = /^[a-z]{1,2}\d[a-z\d]?\s*\d[a-z]{2}$/i

// ------------------------------------------------------------ The data

let cached = null

/**
 * records.yaml, re-read whenever it changes so edits show on the next page
 * load without a restart
 */
function loadStore() {
  let mtime = 0
  try {
    mtime = fs.statSync(RECORDS_FILE).mtimeMs
  } catch (error) {
    return {
      statuses: {},
      planningStages: {},
      reservedMatters: {},
      planningTypes: {},
      boundaries: {},
      officers: {},
      commitments: []
    }
  }
  if (!cached || cached.mtime !== mtime) {
    const raw = yaml.load(fs.readFileSync(RECORDS_FILE, 'utf8')) || {}
    cached = {
      mtime,
      store: {
        statuses: raw.statuses || {},
        planningStages: raw.planningStages || {},
        reservedMatters: raw.reservedMatters || {},
        planningTypes: raw.planningTypes || {},
        boundaries: raw.boundaries || {},
        officers: raw.officers || {},
        commitments: raw.commitments || [],
        fallback: raw.fallback || null
      }
    }
  }
  return cached.store
}

/**
 * The council the officer works for: the local planning authority the
 * facilitator gave in the Participant details box, with the county the
 * addresses gain and the email domain its officers have. Without one the
 * council is records.yaml's Scarfolk, which adds no county
 */
function councilOf(data) {
  const name = participantOf(data).lpa
  if (!name) {
    return { name: '', county: '', domain: COUNCIL_DOMAIN }
  }
  const county =
    name.replace(COUNCIL_PREFIX, '').replace(COUNCIL_SUFFIX, '').trim() || name
  const domain = county.toLowerCase().replace(/[^a-z]/g, '')
  return {
    name,
    county,
    domain: domain ? `${domain}.gov.uk` : COUNCIL_DOMAIN
  }
}

/**
 * records.yaml as the pages show it to this session's officer: the file,
 * with their council (see councilOf)
 */
function storeFor(data) {
  return { ...loadStore(), council: councilOf(data) }
}

// YAML reads 2026-09-05 as a Date (midnight UTC) and 2026-09-05T10:12 as a
// string; both become a Date here
function toDate(value) {
  if (value instanceof Date) {
    return value
  }
  if (!value) {
    return null
  }
  const date = new Date(String(value))
  return Number.isNaN(date.getTime()) ? null : date
}

// "5 September 2026", or "5 Sep 2026" in the tables (en-GB's short month
// for September is "Sept")
function formatDate(value, month = 'long') {
  const date = toDate(value)
  if (!date) {
    return ''
  }
  const long = new Intl.DateTimeFormat('en-GB', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'Europe/London'
  }).format(date)
  return month === 'short'
    ? long.replace(/ ([A-Za-z]{3})[a-z]* /, ' $1 ')
    : long
}

function formatTime(value) {
  const date = toDate(value)
  return date
    ? new Intl.DateTimeFormat('en-GB', {
        hour: 'numeric',
        minute: '2-digit',
        hour12: true,
        timeZone: 'Europe/London'
      })
        .format(date)
        .replace(' ', '')
    : ''
}

// Local time as YYYY-MM-DDTHH:MM, the way records.yaml writes it
function nowStamp() {
  const now = new Date()
  const pad = (n) => String(n).padStart(2, '0')
  return (
    `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}` +
    `T${pad(now.getHours())}:${pad(now.getMinutes())}`
  )
}

function addMonths(date, months) {
  const next = new Date(date.getTime())
  next.setMonth(next.getMonth() + months)
  return next
}

function isoDate(date) {
  return date.toISOString().slice(0, 10)
}

function boundaryOf(entry, store) {
  if (entry.boundary && typeof entry.boundary === 'object') {
    return entry.boundary
  }
  if (Array.isArray(entry.coordinates)) {
    return { coordinates: entry.coordinates }
  }
  const ring = store.boundaries[entry.boundary]
  return ring ? { coordinates: ring } : null
}

/**
 * An address with the participant's county (see councilOf) before its
 * postcode, or at the end when it has none, unless a line already says it
 */
function withCounty(address, council) {
  const county = council && council.county
  const lines = address.filter(Boolean).map(String)
  if (
    !county ||
    lines.some((line) => line.toLowerCase() === county.toLowerCase())
  ) {
    return lines
  }
  const last = lines.length - 1
  if (last >= 0 && POSTCODE.test(lines[last].trim())) {
    return [...lines.slice(0, last), county, lines[last]]
  }
  return [...lines, county]
}

/**
 * A commitment as the pages show it (see partials/commitment-details.md):
 * dates written out, address lines apart, the boundary ready for `:::map`
 */
function commitmentOf(entry, store) {
  const address = withCounty([].concat(entry.address || []), store.council)
  return {
    reference: entry.reference,
    developer: entry.developer,
    // Who made the commitment, then the business it was made for (blank
    // for one an individual made in nrf-request-to-use-1)
    fullName: entry.fullName || '',
    businessName:
      entry.businessName === undefined ? entry.developer : entry.businessName,
    address: {
      line1: address[0] || '',
      line2: address[1] || '',
      line3: address[2] || '',
      line4: address[3] || '',
      line5: address[4] || '',
      // On one line, as the certificate gives it
      text: address.filter(Boolean).join(', ')
    },
    planningType: entry.planningType,
    units: entry.units,
    edp: entry.edp,
    levyAmount: entry.levyAmount,
    issued: formatDate(entry.issued),
    expires: formatDate(entry.expires),
    boundary: boundaryOf(entry, store)
  }
}

/**
 * A status as the pages show it. `value` is what the record stores (the
 * radio it ticks); `shown` is the status of the tables, tags and filter,
 * which differs for one with `shownAs` in records.yaml
 */
function statusOf(value, store) {
  const status = store.statuses[value] || {}
  const shown = status.shownAs || value
  const look = store.statuses[shown] || status
  return {
    value,
    shown,
    label: look.label || shown,
    colour: look.colour || 'grey'
  }
}

// An officer's email on the history: records.yaml's `officers`, or their
// name at the council's domain
function officerEmail(name, store) {
  if (!name) {
    return ''
  }
  const domain = (store.council && store.council.domain) || COUNCIL_DOMAIN
  const listed = store.officers[name]
  if (listed) {
    // At the participant's council when the facilitator gave one
    return String(listed).replace(`@${COUNCIL_DOMAIN}`, `@${domain}`)
  }
  const local = String(name)
    .trim()
    .toLowerCase()
    .replace(/[^a-z\s-]/g, '')
    .replace(/\s+/g, '.')
  return local ? `${local}@${domain}` : ''
}

// Who the officer is: the participant, even when the facilitator gave
// their name after signing in (as the staff header shows them), or the
// name they signed in with, or the stand-in
function officerName(data) {
  return (
    participantOf(data).fullName ||
    (data.officer && data.officer.fullName) ||
    MOCK_OFFICER
  )
}

// The email the officer signed in with, for the history of what they do
function signedInEmail(data) {
  return (data.officer && data.officer.email) || ''
}

/**
 * Every record the council has: the file's, then the ones the officer
 * added or changed this session (`lpaRecords`, keyed by NRL reference),
 * which win. Each is { reference, source (the commitment entry), record }.
 */
function allEntries(data) {
  const store = loadStore()
  const byReference = new Map()
  const newCouncil = Boolean(data && data.officer && data.officer.newCouncil)
  for (const entry of store.commitments) {
    if (entry.record && !newCouncil) {
      byReference.set(entry.reference, { entry, record: entry.record })
    }
  }
  for (const [reference, saved] of Object.entries(
    (data && data.lpaRecords) || {}
  )) {
    byReference.set(reference, { entry: saved.commitment, record: saved })
  }
  return [...byReference.values()]
}

// "Full" for "Full planning permission": the tables' short name
function planningTypeShort(planningType, store) {
  return store.planningTypes[planningType] || planningType || ''
}

function planningStageOf(value, store) {
  return { value, label: store.planningStages[value] || value }
}

/**
 * A record as the pages show it: its commitment, status tag, planning
 * application stage, who added and last reviewed it, and its audit
 * timeline, newest first
 */
function recordOf({ entry, record }, store, today = new Date()) {
  const history = (record.history || []).map((event) => ({
    ...event,
    date: toDate(event.at)
  }))
  const last = history[history.length - 1]
  const reviews = history.filter((event) => event.event === 'status')
  const lastReview = reviews[reviews.length - 1]
  const expires = toDate(entry.expires)
  return {
    reference: entry.reference,
    developer: entry.developer,
    planningReference: record.planningReference,
    // A planning variation: one added here keeps the planning reference
    // the record was added with; one the developer made names the original
    // application's commitment
    variation: Boolean(
      record.originalPlanningReference || entry.originalReference
    ),
    originalReference: entry.originalReference || '',
    originalPlanningReference: record.originalPlanningReference || '',
    planningStage: planningStageOf(record.planningStage || ADDED_STAGE, store),
    // The details given with Granted (decision-check-answers); a canned
    // one in records.yaml words its planning type in `planningType`
    planningDecision: record.planningDecision
      ? {
          planningTypeLabel: record.planningDecision.planningType,
          ...record.planningDecision
        }
      : null,
    reservedMatters: (record.reservedMatters || []).map((item) => ({
      reference: item.reference,
      status: planningStageOf(item.status || ADDED_STAGE, store),
      matters: (item.matters || []).map(
        (value) => store.reservedMatters[value] || value
      ),
      units: item.units || '',
      description: item.description || ''
    })),
    planningType: entry.planningType,
    planningTypeShort: planningTypeShort(entry.planningType, store),
    overdue: Boolean(record.overdue),
    officer: record.officer,
    status: statusOf(record.status || ADDED_STATUS, store),
    reviewedBy: lastReview ? lastReview.by : '',
    lastModified: last ? last.date : null,
    lastModifiedShort: last ? formatDate(last.date, 'short') : '',
    expires,
    expiresShort: formatDate(expires, 'short'),
    expired: Boolean(expires && expires < today),
    timeline: history
      .map((event) => ({
        event: event.event,
        status: event.status ? statusOf(event.status, store) : null,
        stage: event.stage ? planningStageOf(event.stage, store) : null,
        planningReference: event.planningReference || '',
        reason: event.reason || '',
        comment: event.comment || '',
        by: event.by,
        email: event.email || officerEmail(event.by, store),
        date: formatDate(event.date),
        time: formatTime(event.date),
        datetime: event.date ? event.date.toISOString() : ''
      }))
      .reverse(),
    commitment: commitmentOf(entry, store)
  }
}

/**
 * The records a record is linked to: the original application's, for a
 * commitment the developer made for a variation, and every variation's
 * that names this one. Each is { reference, relation, recorded } (relation
 * `original` or `variation`; `recorded` when the council has that record,
 * so the page can link to it).
 */
function linkedRecords(data, record) {
  const entries = allEntries(data)
  const links = []
  if (record.originalReference) {
    links.push({
      reference: record.originalReference,
      relation: 'original',
      recorded: entries.some(
        (item) => item.entry.reference === record.originalReference
      )
    })
  }
  for (const item of entries) {
    if (item.entry.originalReference === record.reference) {
      links.push({
        reference: item.entry.reference,
        relation: 'variation',
        recorded: true
      })
    }
  }
  return links
}

function allRecords(data) {
  const store = storeFor(data)
  return allEntries(data).map((item) => recordOf(item, store))
}

/**
 * The commitments sent to the council that it has no record of yet
 * (`listed: true` in records.yaml), as rows of the dashboard's table: the
 * NRL reference, for review, last modified when the developer submitted
 * it (when it was issued), and when it expires. Only their reference is
 * searched; they have no planning stage or type to filter
 * by. A council with no records yet has none.
 */
function pendingRecords(data) {
  if (data && data.officer && data.officer.newCouncil) {
    return []
  }
  const store = storeFor(data)
  const recorded = new Set(allEntries(data).map((item) => item.entry.reference))
  return store.commitments
    .filter((entry) => entry.listed && !recorded.has(entry.reference))
    .map((entry) => {
      const expires = toDate(entry.expires)
      return {
        reference: entry.reference,
        pending: true,
        developer: '',
        planningStage: { value: '', label: '' },
        planningTypeShort: '',
        reservedMatters: [],
        officer: '',
        overdue: false,
        status: statusOf(PENDING_STATUS, store),
        lastModified: toDate(entry.issued),
        lastModifiedShort: formatDate(entry.issued, 'short'),
        expires,
        expiresShort: formatDate(expires, 'short')
      }
    })
}

// Every row of the dashboard's table: the records, then the commitments
// waiting for a planning application reference
function tableRecords(data) {
  return [...allRecords(data), ...pendingRecords(data)]
}

// `asAdded` shows the record as it was when added: in review, with only
// its first history entry
function findRecord(data, reference, asAdded = false) {
  const store = storeFor(data)
  const found = allEntries(data).find(
    (item) => item.entry.reference === reference
  )
  if (!found) {
    return null
  }
  const record = asAdded
    ? {
        ...found.record,
        status: ADDED_STATUS,
        history: (found.record.history || []).slice(0, 1)
      }
    : found.record
  return recordOf({ entry: found.entry, record }, store)
}

/**
 * The commitment an NRL reference retrieves: one in records.yaml, the one
 * made in nrf-request-to-use-1 this session, or (when the file has one)
 * the fallback wearing the reference typed. Null when there is none.
 */
function findCommitmentEntry(data, reference) {
  const store = loadStore()
  const listed = store.commitments.find(
    (entry) => entry.reference === reference
  )
  if (listed) {
    return listed
  }
  if (data.nrlReference && String(data.nrlReference) === reference) {
    return requestToUseEntry(data)
  }
  if (store.fallback) {
    const issued = new Date()
    return {
      ...store.fallback,
      reference,
      issued: store.fallback.issued || isoDate(issued),
      expires: store.fallback.expires || isoDate(addMonths(issued, 6))
    }
  }
  return null
}

// The commitment the developer submitted in nrf-request-to-use-1, from the
// answers that journey left in the session
function requestToUseEntry(data) {
  const developer = data.developerDetails || data.yourAddress || {}
  const account = data.account || {}
  const certificate = data.certificate || {}
  const polygon = data.redlineBoundaryPolygon || {}
  const planningTypes = { full: 'Full planning permission' }
  return {
    reference: String(data.nrlReference),
    developer:
      account.businessName || developer.fullName || account.fullName || '',
    fullName: developer.fullName || account.fullName || '',
    // As the developer's certificate shows it: only for a business or agent
    businessName: ['agent', 'company'].includes(account.accountType)
      ? account.organisationName || account.businessName || ''
      : '',
    address: [
      developer.addressLine1,
      developer.addressLine2,
      developer.town,
      developer.postcode
    ].filter(Boolean),
    planningType: planningTypes[data.planningType] || data.planningType,
    units: data.residentialBuildingCount,
    edp: data.edpName || polygon.intersectingCatchment,
    levyAmount: data.levyAmount,
    // A variation of an application that already has a commitment
    originalReference:
      data.isVariation === 'Yes' && data.originalCommitted === 'Yes'
        ? String(data.originalReference || '')
            .trim()
            .toUpperCase()
        : '',
    issued: certificate.issueDate || new Date(),
    expires: certificate.expiryDate || addMonths(new Date(), 6),
    boundary: polygon.coordinates ? { coordinates: polygon.coordinates } : null
  }
}

// ------------------------------------------------------- Tables and search

const byText = (field) => (a, b) =>
  String(field(a) || '').localeCompare(String(field(b) || ''))
const byDate = (field) => (a, b) => (field(a) || 0) - (field(b) || 0)

// The tables' columns in order: each one's key in the page's `text.columns`
// and how sorting by it compares two records (ascending)
const COLUMNS = [
  { key: 'reference', compare: byText((r) => r.reference) },
  { key: 'developer', compare: byText((r) => r.developer) },
  { key: 'stage', compare: byText((r) => r.planningStage.label) },
  { key: 'planningType', compare: byText((r) => r.planningTypeShort) },
  { key: 'officer', compare: byText((r) => r.officer) },
  { key: 'lastModified', compare: byDate((r) => r.lastModified) },
  { key: 'expires', compare: byDate((r) => r.expires) },
  { key: 'status', compare: byText((r) => r.status.label) }
]
const DEFAULT_SORT = 'lastModified'
const DEFAULT_DIR = 'desc'
const newestFirst = (a, b) => (b.lastModified || 0) - (a.lastModified || 0)

// The ids of the dashboard's cards, which their links scroll to, its
// filter's popover, and the search and filter over the table, which
// clearing the filters scrolls to
const CARDS_ID = 'record-counts'
const FILTER_ID = 'record-filters'
const CONTROLS_ID = 'record-search'

// The filters' checkbox groups: each one's query key and the values it can
// take, with their labels, from records.yaml
const FILTERS = ['status', 'stage', 'type']

function filterOptions(store) {
  const types = [...new Set(Object.values(store.planningTypes))]
  return {
    status: Object.entries(store.statuses)
      .filter(([, status]) => !status.shownAs)
      .map(([value, status]) => ({ value, text: status.label || value })),
    stage: Object.entries(store.planningStages).map(([value, label]) => ({
      value,
      text: label
    })),
    type: types.map((label) => ({ value: label.toLowerCase(), text: label }))
  }
}

// What each filter compares a record by
const FILTER_VALUES = {
  status: (record) => record.status.shown,
  stage: (record) => record.planningStage.value,
  type: (record) => record.planningTypeShort.toLowerCase()
}

function sortRecords(records, query) {
  const column = COLUMNS.find((c) => c.key === query.sort)
  // Newest first breaks ties (the sort is stable)
  const sorted = records.slice().sort(newestFirst)
  if (!column) {
    return sorted
  }
  const sign = query.dir === 'asc' ? 1 : -1
  return sorted.sort((a, b) => sign * column.compare(a, b))
}

// Where a record's NRL reference in the table leads: its page, or for a
// commitment with no record yet, adding its planning application reference
function recordHref(record, journey) {
  const reference = encodeURIComponent(record.reference)
  return record.pending
    ? `${journey.routes.RETRIEVE_COMMITMENT}?_add=${reference}`
    : `${journey.routes.VIEW_RECORD}?ref=${reference}`
}

// Rows of govukTable for the records, with the page's own column copy.
// `headFor` makes a column heading sortable. `focusOnly` focuses the
// reference link when it is the only row, so Enter opens the record. A
// commitment with no record yet links its reference and, across the
// developer, stage, type and officer columns, the words to add its
// planning application reference to the same page. They act as one
// link: the second is hidden from keyboards and screen readers (the
// first carries its words) and the two hover and focus together.
function tableFor(records, text, journey, headFor, focusOnly) {
  const autofocus = focusOnly && records.length === 1 ? ' autofocus' : ''
  const columns = text.columns || {}
  const statusCell = (record) => ({
    html:
      `<strong class="govuk-tag govuk-tag--${escapeHtml(record.status.colour)}">` +
      `${escapeHtml(record.status.label)}</strong>`
  })
  const referenceLink = (record, href) => ({
    html:
      `<a class="govuk-link govuk-link--no-visited-state govuk-!-font-weight-bold" ` +
      `href="${href}"${autofocus}>${escapeHtml(record.reference)}</a>`
  })
  const pendingRow = (record) => {
    const href = recordHref(record, journey)
    const link =
      'govuk-link govuk-link--no-visited-state app-staff-pending-link'
    return [
      {
        html:
          `<a class="${link} govuk-!-font-weight-bold" href="${href}"${autofocus}>` +
          `${escapeHtml(record.reference)}<span class="govuk-visually-hidden">: ` +
          `${escapeHtml(text.addPlanningReference)}</span></a>`
      },
      {
        html:
          `<a class="${link}" href="${href}" tabindex="-1" aria-hidden="true">` +
          `${escapeHtml(text.addPlanningReference)}</a>`,
        colspan: 4
      },
      { text: record.lastModifiedShort },
      { text: record.expiresShort },
      statusCell(record)
    ]
  }
  return {
    head: COLUMNS.map((column) => {
      const label = columns[column.key] || column.key
      return headFor ? headFor(column.key, label) : { text: label }
    }),
    rows: records.map((record) =>
      record.pending ? pendingRow(record) : recordRow(record)
    )
  }

  function recordRow(record) {
    return [
      referenceLink(record, recordHref(record, journey)),
      { text: record.developer },
      { text: record.planningStage.label },
      { text: record.planningTypeShort },
      { text: record.officer },
      { text: record.lastModifiedShort },
      { text: record.expiresShort },
      statusCell(record)
    ]
  }
}

function escapeHtml(value) {
  return String(value === undefined || value === null ? '' : value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

// Search matches the NRL reference (typed however: "nrl 123456" finds
// NRL-123456), developer, planning reference or officer, ignoring case and
// spaces
function matches(record, query) {
  const wanted = query.toLowerCase().replace(/\s+/g, '')
  if (!wanted) {
    return true
  }
  if (typedReference(query) === record.reference) {
    return true
  }
  return [
    record.reference,
    record.developer,
    record.planningReference,
    record.originalPlanningReference,
    ...record.reservedMatters.map((item) => item.reference),
    record.officer
  ].some((value) =>
    String(value || '')
      .toLowerCase()
      .replace(/\s+/g, '')
      .includes(wanted)
  )
}

function matchesFilters(record, query) {
  if (query.overdue && !record.overdue) {
    return false
  }
  return FILTERS.every(
    (name) =>
      !query[name].length || query[name].includes(FILTER_VALUES[name](record))
  )
}

// The records table with nothing searched, filtered or sorted
function blankQuery() {
  return {
    q: '',
    sort: DEFAULT_SORT,
    dir: DEFAULT_DIR,
    page: 1,
    status: [],
    stage: [],
    type: [],
    overdue: false
  }
}

// ?_q=, ?_sort=, ?_dir=, ?_page=, ?_status=, ?_stage=, ?_type= and
// ?_overdue= (the kit never keeps a query key starting with `_` in the
// session, so a search never follows the officer around). Values no
// filter offers are dropped. A screen wall variant searches with
// `lpaSearch` in its sample data.
function queryOf(ctx, store) {
  const raw = {
    ...(ctx.preview && ctx.data.lpaSearch ? { _q: ctx.data.lpaSearch } : {}),
    ...ctx.query
  }
  const options = filterOptions(store)
  const pick = (name) => {
    const allowed = new Set(options[name].map((option) => option.value))
    return [...new Set([].concat(raw[`_${name}`] || []).map(String))].filter(
      (value) => allowed.has(value)
    )
  }
  const page = parseInt(raw._page, 10)
  const sort = COLUMNS.some((column) => column.key === raw._sort)
    ? String(raw._sort)
    : DEFAULT_SORT
  const dir = ['asc', 'desc'].includes(raw._dir)
    ? raw._dir
    : sort === DEFAULT_SORT
      ? DEFAULT_DIR
      : 'asc'
  return {
    ...blankQuery(),
    q: String(raw._q || '').trim(),
    sort,
    dir,
    page: Number.isFinite(page) && page > 0 ? page : 1,
    status: pick('status'),
    stage: pick('stage'),
    type: pick('type'),
    overdue: [].concat(raw._overdue || []).includes('1')
  }
}

// A link to the records table showing `query` with `changes` made to it
function hrefFor(path, query, changes = {}) {
  const next = { ...query, ...changes }
  const params = new URLSearchParams()
  if (next.q) {
    params.set('_q', next.q)
  }
  for (const name of FILTERS) {
    for (const value of next[name]) {
      params.append(`_${name}`, value)
    }
  }
  if (next.overdue) {
    params.set('_overdue', '1')
  }
  if (next.sort !== DEFAULT_SORT || next.dir !== DEFAULT_DIR) {
    params.set('_sort', next.sort)
    params.set('_dir', next.dir)
  }
  if (next.page > 1) {
    params.set('_page', String(next.page))
  }
  const search = params.toString()
  return search ? `${path}?${search}` : path
}

/**
 * govukPagination for the records table: every page number when there are
 * few, otherwise the first, the last and those either side of the current
 * one with ellipses between. Each link keeps the search, filters and sort.
 */
function paginationFor(query, pages, path) {
  if (pages < 2) {
    return null
  }
  const href = (page) => hrefFor(path, query, { page })
  const items = []
  for (let page = 1; page <= pages; page += 1) {
    const near = Math.abs(page - query.page) <= 1
    if (page === 1 || page === pages || near) {
      items.push({
        number: page,
        href: href(page),
        current: page === query.page
      })
    } else if (!items[items.length - 1].ellipsis) {
      items.push({ ellipsis: true })
    }
  }
  return {
    items,
    previous: query.page > 1 ? { href: href(query.page - 1) } : null,
    next: query.page < pages ? { href: href(query.page + 1) } : null
  }
}

// A column heading that sorts the table by it: ascending first, then the
// other way each time it is chosen again. The sort starts at page 1.
function sortableHead(query, path) {
  return (key, label) => {
    const current = query.sort === key
    const dir = current && query.dir === 'asc' ? 'desc' : 'asc'
    return {
      html:
        `<a class="app-sort-link" href="${escapeHtml(hrefFor(path, query, { sort: key, dir, page: 1 }))}">` +
        `${escapeHtml(label)}</a>`,
      attributes: {
        'aria-sort': current
          ? query.dir === 'asc'
            ? 'ascending'
            : 'descending'
          : 'none'
      }
    }
  }
}

// The filter's checkbox groups, and how many filters are set
function filtersFor(query, text, store, path) {
  const options = filterOptions(store)
  const legends = {
    status: text.filterStatus,
    stage: text.filterStage,
    type: text.filterType
  }
  const groups = FILTERS.map((name) => ({
    name: `_${name}`,
    legend: legends[name],
    items: options[name].map((option) => ({
      ...option,
      checked: query[name].includes(option.value)
    }))
  }))
  // One for each box ticked, shown on the button that opens the filter
  const count =
    FILTERS.reduce((total, name) => total + query[name].length, 0) +
    (query.overdue ? 1 : 0)
  return {
    groups,
    count,
    id: FILTER_ID,
    // Clear filters keeps the search and the sort
    clearHref: `${hrefFor(path, {
      ...blankQuery(),
      q: query.q,
      sort: query.sort,
      dir: query.dir
    })}#${CONTROLS_ID}`
  }
}

// ------------------------------------------------------------ Page hooks

// Signing in: the officer is the participant, or the stand-in
const oneLoginSignIn = {
  process(ctx) {
    const { data } = ctx
    delete data._password
    const email = String(data.signInEmail || '').trim()
    data.officer = {
      fullName: participantOf(data).fullName || MOCK_OFFICER,
      email,
      newCouncil: email.toLowerCase().includes(NEW_COUNCIL)
    }
    // journey.yaml sends an officer with no records to "Enter an NRL
    // reference" rather than the dashboard
    data.officer.hasRecords = allEntries(data).length > 0
  }
}

// A live scenario from the tools page (`live: true` in journey.yaml) starts
// signed in, as the participant or the stand-in, with the email the
// scenario gives or the stand-in's
function scenario(ctx) {
  const { data } = ctx
  data.signInEmail =
    data.signInEmail || officerEmail(MOCK_OFFICER, storeFor(data))
  oneLoginSignIn.process(ctx)
}

// The pages that show one record, and keep it when they are posted
const RECORD_PAGES = ['view-record', 'reject-commitment', 'certificate']

// A page opened from the screen wall (`?preview=1`) shows sample answers,
// but its links and buttons carry on with the session. So when nobody is
// signed in the officer is, as the participant or the stand-in, with the
// stand-in's email (another journey's sign in may have left one that
// would open a council with no records), and a record's page opens the
// record shown. Clicking on then carries on from the screen rather than
// at sign in.
function preview(ctx) {
  const { data, sample, page } = ctx
  if (!data.officer) {
    const signInEmail = data.signInEmail
    data.signInEmail = officerEmail(MOCK_OFFICER, storeFor(data))
    oneLoginSignIn.process({ data })
    data.signInEmail = signInEmail
  }
  if (RECORD_PAGES.includes(page.id) && sample.recordReference) {
    data.recordReference = sample.recordReference
  }
  // The planning decision questions carry on for the record shown
  if (page.id.startsWith('decision-') && !data.decisionRecord) {
    data.decisionRecord = sample.decisionRecord
  }
  // and the reserved matters questions for theirs
  if (page.id.startsWith('reserved-matters-') && !data.reservedMattersRecord) {
    data.reservedMattersRecord = sample.reservedMattersRecord
    data.recordReference = sample.reservedMattersRecord
  }
}

// Sign out, registered once at boot; the header's `$signOut` link. It
// returns to the start page.
//
// Reset all commitments (the footer's user research link): forgets every
// record added or changed and every answer this session (the journey's
// `session:` keys), keeping the officer signed in and the participant's
// details, and opens the dashboard as records.yaml has it.
const signOut = {
  routes(router, journey) {
    const routes = {
      SIGN_OUT: `${journey.basePath}/sign-out`,
      RESET: `${journey.basePath}/reset-commitments`
    }
    router.get(routes.SIGN_OUT, (req, res) => {
      const data = (req.session && req.session.data) || {}
      for (const key of SESSION_KEYS) {
        delete data[key]
      }
      res.redirect(`${journey.basePath}/start`)
    })
    router.get(routes.RESET, (req, res, next) => {
      try {
        const data = (req.session && req.session.data) || {}
        for (const key of loadJourney(journey.id).session) {
          if (!SESSION_KEYS.includes(key)) {
            delete data[key]
          }
        }
        res.redirect(`${journey.basePath}/dashboard`)
      } catch (error) {
        next(error)
      }
    })
    return routes
  }
}

// "Retrieve commitment details": NRL-123456 (or just the six digits). One
// the council already has a record for asks whether it is a planning
// variation, or reserved matters for an outline application (journey.yaml),
// rather than adding it again.
const retrieveCommitment = {
  // The box shows the reference last typed in it, so Back and "No" (to
  // correct it) keep it. The menu's "Create a commitment" starts
  // afresh with ?_new=1, which empties it. In the dashboard's table, the
  // NRL reference of a commitment with no record yet links here with
  // ?_add=NRL-123456: it is retrieved as if typed here and the
  // officer goes straight on to its planning application reference, whose
  // Back returns to the dashboard.
  load(ctx) {
    if (ctx.preview) {
      return
    }
    if (ctx.query._add !== undefined) {
      const reference = typedReference(ctx.query._add)
      if (
        reference &&
        !findRecord(ctx.data, reference) &&
        findCommitmentEntry(ctx.data, reference)
      ) {
        retrieveCommitment.process(ctx, reference)
        ctx.data[ctx.page.sessionKey] = reference
        ctx.data.commitmentFromTable = true
        return { redirect: ctx.journey.routes.PLANNING_REFERENCE }
      }
      return { redirect: ctx.journey.routes.DASHBOARD }
    }
    if (ctx.query._new) {
      ctx.data[ctx.page.sessionKey] = ''
    }
  },
  // With no records there is no dashboard to go back to
  get(ctx, model) {
    if (!ctx.preview && !allEntries(ctx.data).length) {
      model.backLink = null
    }
  },
  validate(ctx) {
    const { page, body, data } = ctx
    const typed = String(body[page.field] || '')
      .trim()
      .toUpperCase()
      .replace(/\s+/g, '')
    if (!typed) {
      return { ok: false, error: message(page, 'required') }
    }
    const reference = /^\d{6}$/.test(typed) ? `NRL-${typed}` : typed
    if (!REFERENCE.test(reference)) {
      return { ok: false, error: message(page, 'format') }
    }
    if (!findRecord(data, reference) && !findCommitmentEntry(data, reference)) {
      return { ok: false, error: message(page, 'notFound') }
    }
    return { ok: true, value: reference }
  },
  process(ctx, reference) {
    const { data } = ctx
    const recorded = findRecord(data, reference)
    const entry = recorded
      ? allEntries(data).find((item) => item.entry.reference === reference)
          .entry
      : findCommitmentEntry(data, reference)
    data.commitmentEntry = entry
    data.commitment = commitmentOf(entry, storeFor(data))
    data.commitmentRecorded = Boolean(recorded)
    data.commitmentOutline = Boolean(
      recorded && recorded.planningType === OUTLINE_TYPE
    )
    delete data.planningVariation
    delete data.planningReservedMatters
    delete data.amendmentFromRecord
    delete data.commitmentFromTable
    if (recorded) {
      data.record = recorded
    }
  }
}

// "Is this a planning variation?" for a commitment the council already has
// a record for. No returns to "Enter an NRL reference", which still holds
// the reference typed so the officer can correct it.
const planningVariation = {
  process(ctx, answer) {
    const { data } = ctx
    if (answer !== IS_VARIATION) {
      for (const key of [
        'commitmentEntry',
        'commitmentRecorded',
        'planningVariation'
      ]) {
        delete data[key]
      }
    }
  }
}

// "Are you adding a reserved matters application to this commitment?" for an
// outline application the council already has a record for. Yes asks the
// reserved matters questions for the record (journey.yaml); No returns to
// "Enter an NRL reference", as planningVariation does.
const planningReservedMatters = {
  process(ctx, answer) {
    const { data } = ctx
    if (answer === IS_RESERVED_MATTERS) {
      startReservedMatters(data, data.commitmentEntry.reference, false)
      return
    }
    for (const key of [
      'commitmentEntry',
      'commitmentRecorded',
      'commitmentOutline',
      'planningReservedMatters'
    ]) {
      delete data[key]
    }
  }
}

// The new planning application reference for a planning variation: the
// record takes it, keeps the one it was added with (only the first, if it
// is varied again) and starts its new application at Applied
const addVariation = {
  validate(ctx) {
    const { page, body, data } = ctx
    const typed = String(body[page.field] || '').trim()
    if (!typed) {
      return { ok: false, error: message(page, 'required') }
    }
    const found = data.commitmentEntry
      ? findRecord(data, data.commitmentEntry.reference)
      : null
    if (
      found &&
      typed.replace(/\s+/g, '').toUpperCase() ===
        String(found.planningReference || '')
          .replace(/\s+/g, '')
          .toUpperCase()
    ) {
      return { ok: false, error: message(page, 'same') }
    }
    return { ok: true, value: typed }
  },
  process(ctx, reference) {
    const { data } = ctx
    const entry = data.commitmentEntry
    const found = entry
      ? allEntries(data).find(
          (item) => item.entry.reference === entry.reference
        )
      : null
    if (!found) {
      return { redirect: ctx.journey.routes.RETRIEVE_COMMITMENT }
    }
    const { record } = found
    updateRecord(
      data,
      found,
      {
        planningReference: reference,
        originalPlanningReference:
          record.originalPlanningReference || record.planningReference,
        planningStage: ADDED_STAGE
      },
      { event: 'variation', planningReference: reference }
    )
    data.recordReference = entry.reference
    data.lpaFlash = 'variation'
    for (const key of [
      'commitmentReference',
      'commitmentEntry',
      'commitmentRecorded',
      'planningVariation',
      'planningVariationReference',
      'amendmentFromRecord'
    ]) {
      delete data[key]
    }
    return {
      redirect: `${ctx.journey.routes.VIEW_RECORD}?ref=${encodeURIComponent(entry.reference)}`
    }
  }
}

// The planning application reference: continuing adds the commitment to
// the council's records, added by the officer now, and the record page
// says so
const addRecord = {
  process(ctx) {
    const { data } = ctx
    const entry = data.commitmentEntry
    if (!entry) {
      return { redirect: ctx.journey.routes.RETRIEVE_COMMITMENT }
    }
    const officer = officerName(data)
    const email = signedInEmail(data)
    data.lpaRecords = data.lpaRecords || {}
    data.lpaRecords[entry.reference] = {
      commitment: entry,
      planningReference: data.planningReference,
      planningStage: ADDED_STAGE,
      officer,
      status: ADDED_STATUS,
      history: [{ event: 'added', by: officer, email, at: nowStamp() }]
    }
    data.recordReference = entry.reference
    if (data.officer) {
      data.officer.hasRecords = true
    }
    // A variation the developer made a commitment for says which existing
    // record it is linked with
    const original = entry.originalReference
    if (original && findRecord(data, original)) {
      data.lpaFlash = 'linked'
      data.lpaFlashReference = original
    } else {
      data.lpaFlash = 'added'
    }
    // "Create a commitment" starts afresh
    for (const key of [
      'commitmentReference',
      'commitmentEntry',
      'commitmentFromTable',
      'planningReference'
    ]) {
      delete data[key]
    }
    return {
      redirect: `${ctx.journey.routes.VIEW_RECORD}?ref=${encodeURIComponent(entry.reference)}`
    }
  }
}

// The record ?ref=NRL-123456 picks, or the one last on screen, for the
// record page and its certificate. It is remembered for the status radios.
function loadRecord(ctx) {
  const { data, query } = ctx
  const reference = String(query.ref || data.recordReference || '')
  delete data.ref
  // On the screen wall a record under a "just added" banner, or the one
  // `lpaAsAdded` names, shows as it was when added, whatever has happened
  // to it since
  const asAdded =
    ctx.preview &&
    (['added', 'linked'].includes(data.lpaFlash) ||
      data.lpaAsAdded === reference)
  const record = reference ? findRecord(data, reference, asAdded) : null
  if (!record) {
    return ctx.preview ? null : { redirect: ctx.journey.routes.DASHBOARD }
  }
  data.recordReference = reference
  data.record = record
  data.commitment = record.commitment
  return null
}

// The record page's linked records, and "NRL-101178 (original planning
// application)" for its linked record row, which viewRecord.get turns into
// links
function withLinks(data, page) {
  if (!data.record) {
    return
  }
  const text = page.content.text || {}
  const labels = {
    original: text.linkedOriginal,
    variation: text.linkedVariation
  }
  data.record.links = linkedRecords(data, data.record).map((link) => ({
    ...link,
    label: labels[link.relation] || link.relation
  }))
  data.record.linkedText = data.record.links
    .map((link) => `${link.reference} (${link.label})`)
    .join(', ')
}

// Which review options a record offers: the first step's (options with no
// `step`) until its commitment details are reviewed, then the planning
// application stages (`step: planning`)
function stepOf(record) {
  return record && record.status.value === REVIEWED_STATUS ? PLANNING_STEP : ''
}

// A granted outline application whose commitment details are reviewed
// takes reserved matters
function takesReservedMatters(record) {
  return Boolean(
    record &&
    record.planningType === OUTLINE_TYPE &&
    stepOf(record) === PLANNING_STEP &&
    record.planningStage.value === GRANTED_STAGE
  )
}

// An outline application's record the officer has just said Yes to
// "Are you adding a reserved matters application to this commitment?" for, from
// "Enter an NRL reference": it takes reserved matters whatever its stage
function addingReservedMattersTo(data, record) {
  return Boolean(
    record &&
    record.planningType === OUTLINE_TYPE &&
    data.planningReservedMatters === IS_RESERVED_MATTERS &&
    data.commitmentEntry &&
    data.commitmentEntry.reference === record.reference
  )
}

// A full planning application not linked with another commitment
// (a variation the developer made its own commitment for, or the original
// application's) takes a planning amendment from its record page, unless
// it is rejected
function takesAmendment(data, record) {
  return Boolean(
    record &&
    record.planningType === FULL_TYPE &&
    record.status.value !== REJECTED_STATUS &&
    !linkedRecords(data, record).length
  )
}

// Whether a record's Add a reserved matters application button opens the
// reserved matters questions
function opensReservedMatters(data, record) {
  return takesReservedMatters(record) || addingReservedMattersTo(data, record)
}

// "Appearance, layout and scale"
function mattersText(labels) {
  const words = labels.map((label, index) =>
    index ? label.toLowerCase() : label
  )
  return words.length > 1
    ? `${words.slice(0, -1).join(', ')} and ${words[words.length - 1]}`
    : words.join('')
}

// The record's reserved matters as one line, for the planning details row
// (which only shows when there are some); viewRecord.get swaps it for a list
function withReservedMatters(data) {
  if (data.record) {
    data.record.reservedMattersText = data.record.reservedMatters
      .map((item) => item.reference)
      .join(', ')
  }
}

// `text` is the record page's, whose reservedMattersUnits words the number
// of units ("{units} units")
function reservedMattersHtml(record, text) {
  const items = record.reservedMatters.map(
    (item) =>
      `<li><span class="govuk-!-font-weight-bold">${escapeHtml(item.reference)}</span>` +
      ` (${escapeHtml(item.status.label)})` +
      (item.matters.length
        ? `<br>${escapeHtml(mattersText(item.matters))}`
        : '') +
      (item.units
        ? `<br>${escapeHtml(String(text.reservedMattersUnits || '').replace('{units}', item.units))}`
        : '') +
      (item.description ? `<br>${escapeHtml(item.description)}` : '') +
      '</li>'
  )
  const spaced = items.length > 1 ? ' govuk-list--spaced' : ''
  return `<ul class="govuk-list${spaced}">${items.join('')}</ul>`
}

// Reference typed, ignoring case and spaces
function sameReference(a, b) {
  const plain = (value) =>
    String(value || '')
      .replace(/\s+/g, '')
      .toUpperCase()
  return plain(a) === plain(b)
}

// The reserved matters questions start afresh for a record, from its page
// or from "Are you adding a reserved matters application to this developer
// record?" (whose Back link the first question keeps)
function startReservedMatters(data, reference, fromRecord) {
  for (const key of RESERVED_MATTERS_KEYS) {
    delete data[key]
  }
  data.recordReference = reference
  data.reservedMattersRecord = reference
  data.reservedMattersFromRecord = fromRecord
}

// Whether the reserved matters ticked settle the number of units
function needsUnits(matters) {
  return [].concat(matters || []).some((value) => UNIT_MATTERS.includes(value))
}

// The options for the record's step; a planning stage option only at the
// stages in its `stages`
function optionsFor(page, record) {
  const step = stepOf(record)
  return page.content.options.filter(
    (option) =>
      (option.step || '') === step &&
      (!option.stages || option.stages.includes(record.planningStage.value))
  )
}

// The error for no option chosen, by step
const REQUIRED_ERRORS = {
  '': 'required',
  [PLANNING_STEP]: 'stageRequired'
}

// Writes a change to a record: its new fields and the event for its
// history, by the officer now
function updateRecord(data, found, changes, event) {
  const officer = officerName(data)
  const { record } = found
  data.lpaRecords = data.lpaRecords || {}
  data.lpaRecords[found.entry.reference] = {
    ...record,
    ...changes,
    commitment: found.entry,
    history: [
      ...(record.history || []),
      { ...event, by: officer, email: signedInEmail(data), at: nowStamp() }
    ]
  }
  data.lpaFlash = 'updated'
}

// The record page's success banners: the `text:` keys of each one's title
// and words ({reference} is lpaFlashReference)
const FLASHES = {
  added: { title: 'successTitle', text: 'added' },
  linked: { title: 'successTitle', text: 'addedLinked' },
  variation: { title: 'variationAddedTitle', text: 'variationAdded' }
}

// The record page: a flash message says a record was just added. The
// review options open with none chosen and post back here; Confirm returns
// to the dashboard, which says the record was updated. Reviewing the
// details later keeps the record In review and notes it on the timeline;
// reviewing them moves it on to its planning application's stage, and
// choosing the stage it is at already changes nothing. Rejecting asks why
// on reject-commitment and is final: a rejected record shows a warning in
// place of the radios, and a post for it changes nothing. A granted
// outline application has a button to the reserved matters questions
// (add-reserved-matters) below its planning details.
const viewRecord = {
  // The page showing "Select ..." offers only the record's options too
  getOnError: true,
  // The Add a reserved matters application button starts the reserved
  // matters questions for the record
  routes(router, journey) {
    const routes = {
      ADD_RESERVED_MATTERS: `${journey.basePath}/add-reserved-matters`,
      ADD_AMENDMENT: `${journey.basePath}/add-amendment`
    }
    router.get(routes.ADD_AMENDMENT, (req, res, next) => {
      try {
        addAmendment(req, res, loadJourney(journey.id))
      } catch (error) {
        next(error)
      }
    })
    router.get(routes.ADD_RESERVED_MATTERS, (req, res, next) => {
      try {
        addReservedMatters(req, res, loadJourney(journey.id))
      } catch (error) {
        next(error)
      }
    })
    return routes
  },
  load(ctx) {
    // The screen wall's stage error needs a record past its review
    if (ctx.preview && ctx.previewError === 'stageRequired') {
      const shown = allRecords(ctx.data).find(
        (record) =>
          stepOf(record) === PLANNING_STEP &&
          optionsFor(ctx.page, record).length
      )
      if (shown) {
        ctx.data.recordReference = shown.reference
      }
    }
    const redirect = loadRecord(ctx)
    if (redirect) {
      return redirect
    }
    const { data } = ctx
    // The kit keeps the last post's field in the session
    delete data[ctx.page.field]
    if (!ctx.preview) {
      delete data.newStatus
    }
    withLinks(data, ctx.page)
    withReservedMatters(data)
  },
  get(ctx, model) {
    const { data, page } = ctx
    // Each linked record the council has opens its page, and the reserved
    // matters are a list
    const links = (data.record && data.record.links) || []
    const reservedMatters =
      (data.record && data.record.reservedMattersText) || ''
    for (const group of model.content.rowGroups || []) {
      for (const row of group.rows) {
        if (reservedMatters && row.value.text === reservedMatters) {
          row.value = {
            html: reservedMattersHtml(data.record, model.content.text)
          }
        }
        if (links.length && row.value.text === data.record.linkedText) {
          row.value = {
            html: links
              .map((link) => {
                const reference = escapeHtml(link.reference)
                const shown = link.recorded
                  ? `<a class="govuk-link" href="${ctx.journey.routes.VIEW_RECORD}?ref=${encodeURIComponent(link.reference)}">${reference}</a>`
                  : reference
                return `${shown} (${escapeHtml(link.label)})`
              })
              .join('<br>')
          }
        }
      }
    }
    const flash = FLASHES[data.lpaFlash]
    if (flash) {
      const text = model.content.text
      model.flash = data.lpaFlash
      model.flashTitle = text[flash.title]
      model.flashText = String(text[flash.text] || '').replace(
        '{reference}',
        String(data.lpaFlashReference || '')
      )
    }
    delete data.lpaFlash
    delete data.lpaFlashReference
    // The items line up with the page's options
    const offered = new Set(optionsFor(page, data.record))
    model.content.items = model.content.items.filter((item, index) =>
      offered.has(page.content.options[index])
    )
    model.planningStep = stepOf(data.record) === PLANNING_STEP
    if (takesReservedMatters(data.record)) {
      model.reservedMattersHref = `${ctx.journey.routes.ADD_RESERVED_MATTERS}?ref=${encodeURIComponent(data.record.reference)}`
    }
    if (takesAmendment(data, data.record)) {
      model.amendmentHref = `${ctx.journey.routes.ADD_AMENDMENT}?ref=${encodeURIComponent(data.record.reference)}`
    }
    // The screen wall's error states, as a post would show them
    if (ctx.preview && ctx.previewError) {
      model.errors = [
        { field: page.field, message: message(page, ctx.previewError) }
      ]
    }
  },
  // `load` does not run before a post, so the record is found again here
  // for the page to show with any error
  validate(ctx) {
    const { page, body, data } = ctx
    data.record = data.recordReference
      ? findRecord(data, data.recordReference)
      : null
    if (!data.record) {
      return { ok: true }
    }
    withLinks(data, page)
    withReservedMatters(data)
    data.commitment = data.record.commitment
    if (data.record.status.value === REJECTED_STATUS) {
      return { ok: true, value: null }
    }
    const choice = String(body[page.field] || '')
    data.newStatus = choice
    const step = stepOf(data.record)
    const allowed = optionsFor(page, data.record).map((option) =>
      String(option.value)
    )
    if (!allowed.includes(choice)) {
      return {
        ok: false,
        errors: [
          { field: page.field, message: message(page, REQUIRED_ERRORS[step]) }
        ]
      }
    }
    return { ok: true, value: { step, choice } }
  },
  process(ctx, value) {
    const { data } = ctx
    const reference = data.recordReference
    const found = allEntries(data).find(
      (item) => item.entry.reference === reference
    )
    delete data.newStatus
    delete data[ctx.page.field]
    const dashboardPath = ctx.journey.routes.DASHBOARD
    if (!found || !value) {
      return { redirect: dashboardPath }
    }
    // Rejecting asks why, and Granted asks for the planning decision
    // details: journey.yaml's rules on newStatus lead there
    if (value.choice === REJECTED_STATUS) {
      delete data.rejectReason
      data.newStatus = value.choice
      return null
    }
    const record = found.record
    const changes = {}
    let event
    if (value.step === PLANNING_STEP) {
      if ((record.planningStage || ADDED_STAGE) === value.choice) {
        return { redirect: dashboardPath }
      }
      // Granted asks for the planning decision details first, starting
      // with the record's planning application reference
      if (value.choice === GRANTED_STAGE) {
        for (const key of DECISION_KEYS) {
          delete data[key]
        }
        data.decisionRecord = reference
        data.decisionReference = record.planningReference
        data.newStatus = value.choice
        return null
      }
      changes.planningStage = value.choice
      event = { event: 'stage', stage: value.choice }
    } else if (value.choice === REVIEW_LATER) {
      event = { event: REVIEW_LATER }
    } else {
      changes.status = value.choice
      event = { event: 'status', status: value.choice }
    }
    updateRecord(data, found, changes, event)
    return { redirect: dashboardPath }
  }
}

// The record page's Add a planning amendment button: the record's
// commitment goes to "Enter the planning application reference for this
// amendment" as if the officer had retrieved its NRL reference and said it
// was an amendment. Back returns to the record (journey.yaml), and saving
// returns to it with the success banner (addVariation).
function addAmendment(req, res, journey) {
  const page = journey.byId.get('view-record')
  const ctx = buildContext(req, res, journey, page)
  const { data } = ctx
  if (!data.officer) {
    return res.redirect(journey.routes.DASHBOARD)
  }
  const redirect = loadRecord(ctx)
  if (redirect) {
    return res.redirect(redirect.redirect)
  }
  const found = allEntries(data).find(
    (item) => item.entry.reference === data.record.reference
  )
  if (!found || !takesAmendment(data, data.record)) {
    return res.redirect(
      `${journey.routes.VIEW_RECORD}?ref=${encodeURIComponent(data.record.reference)}`
    )
  }
  data.commitmentEntry = found.entry
  data.commitmentRecorded = true
  data.planningVariation = IS_VARIATION
  data.amendmentFromRecord = true
  delete data.planningVariationReference
  return res.redirect(journey.routes.PLANNING_VARIATION_REFERENCE)
}

// The record page's Add a reserved matters application button: the
// reserved matters questions start for the record, whose page Back and
// Cancel return to. Any record that does not take them opens instead.
function addReservedMatters(req, res, journey) {
  const page = journey.byId.get('view-record')
  const ctx = buildContext(req, res, journey, page)
  const { data } = ctx
  if (!data.officer) {
    return res.redirect(journey.routes.DASHBOARD)
  }
  const redirect = loadRecord(ctx)
  if (redirect) {
    return res.redirect(redirect.redirect)
  }
  if (!opensReservedMatters(data, data.record)) {
    return res.redirect(
      `${journey.routes.VIEW_RECORD}?ref=${encodeURIComponent(data.record.reference)}`
    )
  }
  startReservedMatters(data, data.record.reference, true)
  return res.redirect(journey.routes.RESERVED_MATTERS_REFERENCE)
}

// The reserved matters application's planning application reference: not
// one the record already has
const reservedMattersReference = {
  validate(ctx) {
    const { page, body, data } = ctx
    const typed = String(body[page.field] || '').trim()
    if (!typed) {
      return { ok: false, error: message(page, 'required') }
    }
    const record = findRecord(data, data.reservedMattersRecord)
    if (
      record &&
      (sameReference(record.planningReference, typed) ||
        record.reservedMatters.some((item) =>
          sameReference(item.reference, typed)
        ))
    ) {
      return { ok: false, error: message(page, 'added') }
    }
    return { ok: true, value: typed }
  }
}

// Submit on the reserved matters check answers page: the application joins
// the record's reserved matters and its history, and the dashboard says the
// commitment was updated. The number of units is kept only while layout or scale is ticked.
const reservedMattersCheckAnswers = {
  process(ctx) {
    const { data } = ctx
    const reference = data.reservedMattersRecord
    const found = allEntries(data).find(
      (item) => item.entry.reference === reference
    )
    const matters = [].concat(data.reservedMattersMatters || [])
    const added = {
      reference: data.reservedMattersReference,
      matters,
      description: data.reservedMattersDescription || ''
    }
    if (needsUnits(matters)) {
      added.units = data.reservedMattersUnits
    }
    for (const key of [
      'reservedMattersRecord',
      'reservedMattersFromRecord',
      ...RESERVED_MATTERS_KEYS
    ]) {
      delete data[key]
    }
    if (!found) {
      return { redirect: ctx.journey.routes.DASHBOARD }
    }
    updateRecord(
      data,
      found,
      { reservedMatters: [...(found.record.reservedMatters || []), added] },
      { event: RESERVED_MATTERS, planningReference: added.reference }
    )
    // The dashboard says the commitment was updated, with a link back to it
    data.recordReference = reference
    // From "Enter an NRL reference": "Create a commitment" starts afresh
    for (const key of [
      'commitmentReference',
      'commitmentEntry',
      'commitmentRecorded',
      'commitmentOutline',
      'planningReservedMatters'
    ]) {
      delete data[key]
    }
  }
}

// Why the commitment details are rejected: a reason and an optional
// comment, both on the record's history. Confirm rejects the record for
// good and returns to the dashboard. A record already rejected (or gone)
// goes straight back there.
const rejectCommitment = {
  load(ctx) {
    const redirect = loadRecord(ctx)
    if (redirect) {
      return redirect
    }
    const { data } = ctx
    delete data[COMMENT_FIELD]
    if (!ctx.preview && data.record.status.value === REJECTED_STATUS) {
      return { redirect: ctx.journey.routes.DASHBOARD }
    }
  },
  process(ctx, reason) {
    const { data, page, body } = ctx
    const comment = String(body[COMMENT_FIELD] || '').trim()
    delete data[COMMENT_FIELD]
    delete data.rejectReason
    const found = allEntries(data).find(
      (item) => item.entry.reference === data.recordReference
    )
    if (!found || (found.record.status || ADDED_STATUS) === REJECTED_STATUS) {
      return { redirect: ctx.journey.routes.DASHBOARD }
    }
    // The history shows the reason as the officer read it
    const option = page.content.options.find(
      (item) => String(item.value) === String(reason)
    )
    const event = { event: 'status', status: REJECTED_STATUS }
    if (option) {
      event.reason = option.label
    }
    if (comment) {
      event.comment = comment
    }
    updateRecord(data, found, { status: REJECTED_STATUS }, event)
    return { redirect: ctx.journey.routes.DASHBOARD }
  }
}

// The planning decision details given with Granted. Confirm sets the stage
// to Granted and keeps the details on the record and its history;
// journey.yaml returns to the dashboard, which says the record was updated.
const decisionCheckAnswers = {
  process(ctx) {
    const { data } = ctx
    const reference = data.decisionRecord
    const found = allEntries(data).find(
      (item) => item.entry.reference === reference
    )
    // The planning type as the question words it, for the record's
    // planning details
    const { options = [] } = ctx.journey.pages.find(
      (page) => page.id === 'decision-planning-type'
    ).content
    const typeOption = options.find(
      (option) => String(option.value) === String(data.decisionPlanningType)
    )
    const decision = {
      reference: data.decisionReference,
      units: data.decisionUnits,
      planningType: data.decisionPlanningType,
      planningTypeLabel: typeOption ? typeOption.label : '',
      description: data.decisionDescription || ''
    }
    for (const key of ['decisionRecord', ...DECISION_KEYS]) {
      delete data[key]
    }
    if (found) {
      updateRecord(
        data,
        found,
        { planningStage: GRANTED_STAGE, planningDecision: decision },
        { event: 'stage', stage: GRANTED_STAGE }
      )
      data.recordReference = reference
    }
  }
}

// A record's commitment certificate, behind the record page, laid out as
// the developer's certificate is (nrf-request-to-use-1-1), with
// a contents list beside it (`contentsTitle`) and a button back to the
// record in place of its print link
const certificate = {
  load: loadRecord,
  get(ctx, model) {
    const sections = certificateContents(model)
    model.contents = model.content.text.contentsTitle ? sections : []
  }
}

// What was typed as an NRL reference ("nrl 123456", "NRL123456" or a bare
// "123456" is NRL-123456), or '' when it is not one
function typedReference(typed) {
  const digits = String(typed || '')
    .toUpperCase()
    .replace(/\s+/g, '')
    .match(/^(?:NRL-?)?(\d{6})$/)
  return digits ? `NRL-${digits[1]}` : ''
}

// The records table on `path`: every record (with the commitments waiting
// for a planning application reference), searched, filtered, sorted by its
// column headings and paged, from the page's own `text:`. The dashboard and
// the records page both show it.
function fillTable(ctx, model, path, store, all, query) {
  const { text } = model.content
  const records = sortRecords(
    all.filter(
      (record) => matches(record, query.q) && matchesFilters(record, query)
    ),
    query
  )
  const pages = Math.max(1, Math.ceil(records.length / RECORDS_PER_PAGE))
  query.page = Math.min(query.page, pages)
  const from = (query.page - 1) * RECORDS_PER_PAGE
  const shown = records.slice(from, from + RECORDS_PER_PAGE)
  model.tablePath = path
  model.search = query
  model.resultCount = records.length
  // "Showing 11 to 14 of 14 records", from the page's `showing` text
  model.showing = String(text.showing || '')
    .replace('{from}', String(from + 1))
    .replace('{to}', String(from + shown.length))
    .replace('{total}', String(records.length))
  model.pagination = paginationFor(query, pages, path)
  model.filters = filtersFor(query, text, store, path)
  model.clearSearchHref = hrefFor(path, query, { q: '', page: 1 })
  // A search that finds one record focuses its link, so Enter opens it
  model.table = tableFor(
    shown,
    text,
    ctx.journey,
    sortableHead(query, path),
    Boolean(query.q) && records.length === 1
  )
}

// A council with no records yet adds its first one instead
// A search for an NRL reference the table has opens it straight away, as
// its link in the table would
function loadRecords(ctx) {
  if (ctx.preview) {
    return
  }
  if (!allEntries(ctx.data).length) {
    return { redirect: ctx.journey.routes.RETRIEVE_COMMITMENT }
  }
  const reference = typedReference(ctx.query._q)
  const found =
    reference &&
    tableRecords(ctx.data).find((record) => record.reference === reference)
  if (found) {
    return { redirect: recordHref(found, ctx.journey) }
  }
}

// The landing page: counts as cards with a caption, each opening the
// records page filtered to them (`recordsHref`). Its `table` copy variant
// has the records table below the cards, each card filtering it (`href`).
const dashboard = {
  load: loadRecords,
  get(ctx, model) {
    const store = loadStore()
    const { text } = model.content
    // After Confirm on a record page: "NRL-123456 has been updated"
    // and, when the page's copy has `viewRecord`, a link back to it
    if (ctx.data.lpaFlash === 'updated') {
      const reference = String(ctx.data.recordReference || '')
      model.flash = String(text.updated || '').replace('{reference}', reference)
      if (text.viewRecord) {
        model.flashLink = {
          text: text.viewRecord,
          href: `${ctx.journey.routes.VIEW_RECORD}?ref=${encodeURIComponent(reference)}`
        }
      }
      delete ctx.data.lpaFlash
    }
    const path = ctx.journey.routes.DASHBOARD
    const recordsPath = ctx.journey.routes.RECORDS
    const all = tableRecords(ctx.data)
    const query = queryOf(ctx, store)
    // Each card counts the records the table shows with its filters set.
    // Its link scrolls the cards to the top of the window so the table
    // shows beneath them, and the card is active while the table has
    // exactly its filters (whatever is searched, sorted or paged).
    // `recordsHref` opens the records page with the same filters.
    const sameValues = (a = [], b = []) =>
      a.length === b.length && a.every((value) => b.includes(value))
    const card = (label, caption, filters, test) => ({
      count: all.filter(test).length,
      label,
      caption,
      href: `${hrefFor(path, blankQuery(), filters)}#${CARDS_ID}`,
      recordsHref: hrefFor(recordsPath, blankQuery(), filters),
      active:
        FILTERS.every((name) => sameValues(query[name], filters[name])) &&
        query.overdue === Boolean(filters.overdue)
    })
    const isStatus = (status) => (r) => r.status.shown === status
    // With an `inReviewCount` card in the page's copy, "for review" counts
    // only the commitments waiting for a record and "in review" the records
    // waiting to be reviewed, and rejected comes last. Without one (the
    // `table` copy variant) one card counts both, in the earlier order.
    const split = Boolean(text.inReviewCount)
    const forReview = split
      ? card(
          text.forReviewCount,
          text.forReviewCaption,
          { status: [PENDING_STATUS] },
          isStatus(PENDING_STATUS)
        )
      : card(
          text.forReviewCount,
          text.forReviewCaption,
          { status: [PENDING_STATUS, ADDED_STATUS] },
          (r) => isStatus(PENDING_STATUS)(r) || isStatus(ADDED_STATUS)(r)
        )
    const inReview =
      split &&
      card(
        text.inReviewCount,
        text.inReviewCaption,
        { status: [ADDED_STATUS] },
        isStatus(ADDED_STATUS)
      )
    const rejected = card(
      text.rejectedCount,
      text.rejectedCaption,
      { status: ['rejected'] },
      isStatus('rejected')
    )
    const active = card(
      text.reviewedActiveCount,
      text.reviewedActiveCaption,
      { status: ['reviewed'], stage: ['applied'] },
      (r) => isStatus('reviewed')(r) && r.planningStage.value === 'applied'
    )
    // Only with a `grantedCount` in the page's copy
    const granted =
      text.grantedCount &&
      card(
        text.grantedCount,
        text.grantedCaption,
        { status: ['reviewed'], stage: [GRANTED_STAGE] },
        (r) =>
          isStatus('reviewed')(r) && r.planningStage.value === GRANTED_STAGE
      )
    const overdue = card(
      text.overdueCount,
      text.overdueCaption,
      { overdue: true },
      (r) => r.overdue
    )
    model.cards = (
      split
        ? [forReview, inReview, active, granted, overdue, rejected]
        : [forReview, rejected, active, granted, overdue]
    ).filter(Boolean)
    model.recordsPath = recordsPath
    fillTable(ctx, model, path, store, all, query)
  }
}

// Every record on a page of its own: the table without the cards, opened
// from the dashboard's search, cards and View all
const records = {
  load: loadRecords,
  get(ctx, model) {
    const store = loadStore()
    const path = ctx.journey.routes.RECORDS
    fillTable(
      ctx,
      model,
      path,
      store,
      tableRecords(ctx.data),
      queryOf(ctx, store)
    )
  }
}

module.exports = {
  'one-login-email': signOut,
  'one-login-password': oneLoginSignIn,
  'retrieve-commitment': retrieveCommitment,
  'planning-reference': addRecord,
  'planning-variation': planningVariation,
  'planning-variation-reference': addVariation,
  'planning-reserved-matters': planningReservedMatters,
  'view-record': viewRecord,
  'reject-commitment': rejectCommitment,
  'decision-check-answers': decisionCheckAnswers,
  'reserved-matters-reference': reservedMattersReference,
  'reserved-matters-check-answers': reservedMattersCheckAnswers,
  certificate,
  dashboard,
  records,
  // Journey-wide: a live scenario's sign in (see journey-engine/router.js)
  scenario,
  // Journey-wide: a page opened from the screen wall
  preview,
  // For tests
  loadStore,
  allRecords,
  tableRecords,
  findRecord,
  findCommitmentEntry,
  linkedRecords,
  commitmentOf,
  councilOf,
  MOCK_OFFICER,
  RECORDS_PER_PAGE
}
