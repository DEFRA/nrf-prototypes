/**
 * Hooks for the content-driven LPA journey "Manage commitments to the
 * nature restoration levy" (content/lpa-manage-1). The engine renders the
 * pages and follows journey.yaml; this file adds the bits that need code:
 *
 *   - the officer signing in with the mock TTP sign in (a passcode sent
 *     to their email): the name the
 *     facilitator gave in the footer's "Participant details" box, or a
 *     stand-in, shown in the staff header over "Scarfolk Council" (or the
 *     participant's local planning authority, given in the same box, whose
 *     county then joins every commitment's address and whose name makes
 *     the council's email domain)
 *   - a mock commitment store: content/lpa-manage-1/records.yaml holds the
 *     commitments developers have submitted and the records the council
 *     already has
 *   - the records the officer adds, and every status they change, kept in
 *     the session (`lpaRecords`) over the file's own
 *   - the dashboard's counts and its table of every record, with search,
 *     filters, sortable columns and pages. Commitments sent to the council
 *     that have no record yet (`listed: true` in records.yaml) are in the
 *     table too, for review, their NRL reference linking to adding their
 *     planning application reference
 *   - a commitment the developer made for a variation names the original
 *     application's NRL reference (`originalReference` in records.yaml):
 *     the two records link to each other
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
 *     planning application not linked with another record has a button to
 *     "Enter the planning application reference for this amendment"
 *     (add-amendment), which the record takes and keeps the original. A
 *     hybrid application (part full, part outline) has both buttons
 *   - "Yes, the details match" asks to confirm it with a tick box on a
 *     page of its own (confirm-review) before the record is reviewed
 *   - choosing Refused or Withdrawn asks to confirm it on a page of its
 *     own (planning-refused, withdraw-commitment); withdrawing is final,
 *     like rejecting, and notes the email to the developer on the history
 *   - a commitment whose red line boundary is in another council's area
 *     too (`alsoSentTo` in records.yaml) shows that council's planning
 *     application reference and what it has done on the record, and once
 *     this council grants permission the record waits for the other
 *
 * Nothing here is real: no passcodes are checked or stored.
 */

const fs = require('fs')
const path = require('path')
const yaml = require('js-yaml')
const { message } = require('../journey-engine/validation')
const { loadJourney } = require('../journey-engine/loader')
const { buildContext, buildModel } = require('../journey-engine/router')
const { participantOf } = require('../nrf-request-to-use-1/hooks')
const { certificateContents } = require('../nrf-request-to-use-1-1/hooks')
const { sendShapefile } = require('../map/shapefile')

const RECORDS_FILE = path.join(
  __dirname,
  '../../../content/lpa-manage-1/records.yaml'
)
// Who is signed in when the facilitator has not given the participant's name
const MOCK_OFFICER = 'John Smith'
// How many records the dashboard's table shows, and the full table per page
const RECORDS_PER_PAGE = 10
// The status of a commitment in the table with no record yet, of a record
// an officer has just added, and the stage of its planning application
const PENDING_STATUS = 'for-review'
const ADDED_STATUS = 'in-review'
const ADDED_STAGE = 'applied'
// Rejecting asks which details do not match on its own page, Other with a
// text box
const REJECTED_STATUS = 'rejected'
// Withdrawing (withdraw-commitment) is final too, and the dashboard counts
// it with the rejected commitments
const WITHDRAWN_STATUS = 'withdrawn'
const FINAL_STATUSES = [REJECTED_STATUS, WITHDRAWN_STATUS]
const OTHER_FIELD = 'reject-other'
const OTHER_VALUE = 'other'
// Reviewing the commitment details moves a record on to its planning
// application's stage; putting it off keeps it In review
const REVIEWED_STATUS = 'reviewed'
const REVIEW_LATER = 'review-later'
const PLANNING_STEP = 'planning'
const GRANTED_STAGE = 'granted'
// Refused and Withdrawn are confirmed on pages of their own
// (planning-refused, withdraw-commitment) before the record changes
const REFUSED_STAGE = 'refused'
const WITHDRAWN_STAGE = 'withdrawn'
const CONFIRMED_STAGES = [REFUSED_STAGE, WITHDRAWN_STAGE]
// An outline planning application, once granted, takes reserved matters
// applications, a question a page: each a reference, the matters it is
// for, the number of units when those include layout or scale, and a short
// description. One added here has no stage, so it shows as applied
// (records.yaml's can give theirs a `status`)
const OUTLINE_TYPE = 'Outline planning permission'
// A full planning application's record takes a planning amendment from its
// record page
const FULL_TYPE = 'Full planning permission'
// A hybrid application asks for full permission for part of the site and
// outline permission for the rest, so its record takes both
const HYBRID_TYPE = 'Hybrid planning permission'
const RESERVED_MATTERS_TYPES = [OUTLINE_TYPE, HYBRID_TYPE]
const AMENDMENT_TYPES = [FULL_TYPE, HYBRID_TYPE]
const RESERVED_MATTERS = 'reserved-matters'
// The answers each reserved matters page keeps, cleared when the questions
// start again
const RESERVED_MATTERS_KEYS = [
  'reservedMattersReference',
  'reservedMattersUnits',
  'reservedMattersDescription'
]
// Adding a commitment that has already expired asks first whether its
// planning application arrived before then; when it did not, the
// commitment is rejected (`receivedAfterExpiry` on the record) and the
// council never sees its details: the table dashes them out and the
// record page shows only its history. The answer, as the engine and the
// kit keep it
const RECEIVED_FIELD = 'received-before-expiry'
const RECEIVED_LATE = 'no'
const RECEIVED_KEYS = ['receivedBeforeExpiry', RECEIVED_FIELD]
// Choosing Granted asks for the planning decision details first; the
// answers each page keeps, cleared when the questions start again
const DECISION_KEYS = [
  'decisionReference',
  'decisionUnits',
  'decisionPlanningType',
  'decisionDescription',
  'decisionCommencement',
  'decisionCommencementDate',
  'decisionCommencementText',
  'decision-commencement',
  'commencement-date-day',
  'commencement-date-month',
  'commencement-date-year'
]
// The commencement date question: Yes reveals the date's boxes, which the
// kit keeps as they were typed
const COMMENCEMENT_FIELD = 'decision-commencement'
const COMMENCEMENT_YES = 'yes'
const COMMENCEMENT_DATE = 'commencement-date'
const DATE_PARTS = ['day', 'month', 'year']
const SESSION_KEYS = ['officer', 'signInEmail']
// The council's email domain, for an officer records.yaml gives no email
const JOURNEY_ID = 'lpa-manage-1'
const COUNCIL_DOMAIN = 'scarfolk.gov.uk'
// The words around a council's place name: "Norfolk County Council",
// "Royal Borough of Greenwich", "City of York Council", "Broads Authority"
const COUNCIL_PREFIX = /^(the\s+)?(((royal|london)\s+)?borough|city)\s+of\s+/i
const COUNCIL_SUFFIX =
  /\s+(((metropolitan\s+)?(county|city|district|borough)\s+)?council|(national\s+park\s+)?authority)$/i
const POSTCODE = /^[a-z]{1,2}\d[a-z\d]?\s*\d[a-z]{2}$/i

// ------------------------------------------------------------ The data

let cached = null

// Today in London as YYYY-MM-DD
function todayStamp() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/London' })
    .format(new Date())
    .slice(0, 10)
}

// A commitment's `issued` or `expires` written as `14 days ago`: midnight
// UTC that many days before today, as YAML reads a YYYY-MM-DD date
function relativeDate(value, today) {
  const match = /^(\d+) days? ago$/.exec(String(value).trim())
  if (!match) {
    return value
  }
  const date = new Date(`${today}T00:00:00Z`)
  date.setUTCDate(date.getUTCDate() - Number(match[1]))
  return date
}

function withRelativeDates(entry, today) {
  return {
    ...entry,
    issued: relativeDate(entry.issued, today),
    expires: relativeDate(entry.expires, today)
  }
}

/**
 * records.yaml, re-read whenever it changes so edits show on the next page
 * load without a restart, and each day so its `N days ago` dates move on
 */
function loadStore() {
  let mtime = 0
  try {
    mtime = fs.statSync(RECORDS_FILE).mtimeMs
  } catch (error) {
    return {
      statuses: {},
      planningStages: {},
      planningTypes: {},
      boundaries: {},
      officers: {},
      commitments: []
    }
  }
  const today = todayStamp()
  if (!cached || cached.mtime !== mtime || cached.today !== today) {
    const raw = yaml.load(fs.readFileSync(RECORDS_FILE, 'utf8')) || {}
    cached = {
      mtime,
      today,
      store: {
        statuses: raw.statuses || {},
        planningStages: raw.planningStages || {},
        planningTypes: raw.planningTypes || {},
        boundaries: raw.boundaries || {},
        officers: raw.officers || {},
        commitments: (raw.commitments || []).map((entry) =>
          withRelativeDates(entry, today)
        )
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
    return {
      name: '',
      county: '',
      domain: COUNCIL_DOMAIN,
      label: defaultCouncil()
    }
  }
  const county = placeOf(name)
  const domain = county.toLowerCase().replace(/[^a-z]/g, '')
  return {
    name,
    county,
    domain: domain ? `${domain}.gov.uk` : COUNCIL_DOMAIN,
    // The council's name as the pages give it
    label: name
  }
}

// "North Norfolk" for "North Norfolk District Council"
function placeOf(name) {
  const text = String(name || '').trim()
  return (
    text.replace(COUNCIL_PREFIX, '').replace(COUNCIL_SUFFIX, '').trim() || text
  )
}

// The council the staff header names when the facilitator gave none
function defaultCouncil() {
  const { header } = loadJourney(JOURNEY_ID)
  return (header && header.organisation) || ''
}

/**
 * The other council a commitment was sent to, for one whose red line
 * boundary is in more than one local planning authority's area
 * (`alsoSentTo` in records.yaml): the first of its `councils` that is not
 * the officer's own, with the planning application reference it added and
 * how far it has got. Null for any other commitment.
 */
function otherCouncilOf(entry, store) {
  const sent = entry && entry.alsoSentTo
  if (!sent) {
    return null
  }
  const own = placeOf(store.council && store.council.label).toLowerCase()
  const council = (sent.councils || []).find(
    (item) => placeOf(item.name).toLowerCase() !== own
  )
  if (!council) {
    return null
  }
  const stage = planningStageOf(sent.planningStage || ADDED_STAGE, store)
  return {
    name: council.name,
    planningReference: String(council.planningReference || ''),
    status: statusOf(sent.status || ADDED_STATUS, store),
    planningStage: stage,
    granted: stage.value === GRANTED_STAGE,
    history: (sent.history || []).map((event) => ({
      ...event,
      council: council.name,
      // Its own planning application reference under its "added" entry
      planningReference:
        event.event === 'added'
          ? String(council.planningReference || '')
          : event.planningReference
    }))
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
  for (const entry of store.commitments) {
    if (entry.record) {
      byReference.set(entry.reference, { entry, record: entry.record })
    }
  }
  // Screen wall sample data only: records for commitments records.yaml
  // has sent to the council but not recorded yet, as `lpaSampleRecords`
  // gives them ({ NRL-200214: { planningReference, status, … } })
  for (const [reference, sample] of Object.entries(
    (data && data.lpaSampleRecords) || {}
  )) {
    const entry = store.commitments.find((item) => item.reference === reference)
    if (entry) {
      byReference.set(reference, { entry, record: sample })
    }
  }
  for (const [reference, saved] of Object.entries(
    (data && data.lpaRecords) || {}
  )) {
    byReference.set(reference, { entry: saved.commitment, record: saved })
  }
  // Screen wall sample data only (the canned records have neither): the
  // records `lpaAsAdded` names as they were when added, and those
  // `lpaOverdue` names with an overdue action
  const asAdded = [].concat((data && data.lpaAsAdded) || [])
  const overdue = [].concat((data && data.lpaOverdue) || [])
  for (const item of byReference.values()) {
    if (asAdded.includes(item.entry.reference)) {
      item.record = asAddedRecord(item.record)
    }
    if (overdue.includes(item.entry.reference)) {
      item.record = { ...item.record, overdue: true }
    }
  }
  return [...byReference.values()]
}

// A record as it was when added: in review, with only its first history
// entry
function asAddedRecord(record) {
  return {
    ...record,
    status: ADDED_STATUS,
    history: (record.history || []).slice(0, 1)
  }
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
  // Rejected on arrival: nothing of the commitment shows but its
  // reference, dates and status
  const withheld = Boolean(record.receivedAfterExpiry)
  // A commitment sent to another council too: what that council has done
  // joins the history, though the status and Last modified stay this
  // council's own
  const otherCouncil = otherCouncilOf(entry, store)
  const timeline = [
    ...history,
    ...(otherCouncil ? otherCouncil.history : []).map((event) => ({
      ...event,
      date: toDate(event.at)
    }))
  ].sort((a, b) => (a.date || 0) - (b.date || 0))
  const planningReferences = otherCouncil
    ? [
        {
          reference: otherCouncil.planningReference,
          council: otherCouncil.name
        },
        {
          reference: record.planningReference,
          council: (store.council && store.council.label) || ''
        }
      ]
    : []
  return {
    reference: entry.reference,
    withheld,
    developer: withheld ? '' : entry.developer,
    planningReference: record.planningReference,
    // A planning variation: one added here keeps the planning reference
    // the record was added with; one the developer made names the original
    // application's commitment
    variation: Boolean(
      record.originalPlanningReference || entry.originalReference
    ),
    originalReference: entry.originalReference || '',
    originalPlanningReference: record.originalPlanningReference || '',
    // Granted at some point, even if an amendment has since started the
    // stage again at Applied
    everGranted: history.some(
      (event) => event.event === 'stage' && event.stage === GRANTED_STAGE
    ),
    planningStage: withheld
      ? { value: '', label: '' }
      : planningStageOf(record.planningStage || ADDED_STAGE, store),
    // The details given with Granted (decision-check-answers); a canned
    // one in records.yaml words its planning type in `planningType`
    planningDecision: record.planningDecision
      ? {
          planningTypeLabel: record.planningDecision.planningType,
          ...record.planningDecision,
          commencementDate: formatDate(record.planningDecision.commencementDate)
        }
      : null,
    reservedMatters: (record.reservedMatters || []).map((item) => ({
      reference: item.reference,
      status: planningStageOf(item.status || ADDED_STAGE, store),
      units: item.units || '',
      description: item.description || ''
    })),
    // The other council's name and planning application reference, how
    // far it has got, and both councils' references, each on its own line
    // of the planning details ("PF/26/1873 (North Norfolk District
    // Council)"), the other's first, as it added the commitment first
    otherCouncil,
    // This council's name, as the pages give it
    council: (store.council && store.council.label) || '',
    planningReferences,
    // The same on one line, for the row's `when` and value; the record
    // page swaps it for the lines
    planningReferencesText: planningReferences
      .map((item) => `${item.reference} (${item.council})`)
      .join(', '),
    planningType: entry.planningType,
    planningTypeShort: withheld
      ? ''
      : planningTypeShort(entry.planningType, store),
    overdue: Boolean(record.overdue),
    officer: record.officer,
    status: statusOf(record.status || ADDED_STATUS, store),
    reviewedBy: lastReview ? lastReview.by : '',
    // Why it was rejected, for the email to the developer (rejected-email)
    rejection:
      lastReview && lastReview.status === REJECTED_STATUS
        ? {
            reason: lastReview.reason || '',
            comment: lastReview.comment || ''
          }
        : null,
    lastModified: last ? last.date : null,
    lastModifiedShort: last ? formatDate(last.date, 'short') : '',
    expires,
    expiresShort: formatDate(expires, 'short'),
    expired: Boolean(expires && expires < today),
    timeline: timeline
      .map((event) => ({
        event: event.event,
        status: event.status ? statusOf(event.status, store) : null,
        stage: event.stage ? planningStageOf(event.stage, store) : null,
        planningReference: event.planningReference || '',
        reason: event.reason || '',
        comment: event.comment || '',
        by: event.by,
        // Another council's officer shows their council, not an email
        council: event.council || '',
        email: event.council
          ? ''
          : event.email || officerEmail(event.by, store),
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
 * searched; they have no planning stage or type to filter by.
 */
function pendingRecords(data) {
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
  const record = asAdded ? asAddedRecord(found.record) : found.record
  return recordOf({ entry: found.entry, record }, store)
}

// A commitment sent to the council with no record yet (`listed: true` in
// records.yaml), or null
function pendingEntry(data, reference) {
  if (findRecord(data, reference)) {
    return null
  }
  return (
    loadStore().commitments.find(
      (entry) => entry.listed && entry.reference === reference
    ) || null
  )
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

// The ids of the records table's filter popover, and the search and
// filter over the table, which clearing the filters scrolls to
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
    ? `${journey.routes.PLANNING_REFERENCE}?_add=${reference}`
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
// In each column of the table a record does not show
const NOT_SHOWN = '—'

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

  // A record whose details the council never saw has them dashed out
  function recordRow(record) {
    const shown = (value) => ({ text: record.withheld ? NOT_SHOWN : value })
    return [
      referenceLink(record, recordHref(record, journey)),
      shown(record.developer),
      shown(record.planningStage.label),
      shown(record.planningTypeShort),
      shown(record.officer),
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
    // The other council's, for a commitment sent to two
    ...(record.planningReferences || []).map((item) => item.reference),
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
// `lpaSearch` and opens as a dashboard card does with `lpaCard` in its
// sample data (previewQuery).
function queryOf(ctx, store) {
  const raw = {
    ...(ctx.preview ? previewQuery(ctx.data) : {}),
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

// A screen wall variant's search (`lpaSearch`) and card (`lpaCard`, the
// filters that card on the dashboard opens the records page with), as the
// query keys queryOf reads
function previewQuery(data) {
  const raw = data.lpaSearch ? { _q: data.lpaSearch } : {}
  const card = CARDS.find((item) => item.id === data.lpaCard)
  if (card) {
    for (const [name, value] of Object.entries(card.filters)) {
      raw[`_${name}`] = value === true ? '1' : value
    }
  }
  return raw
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
const signIn = {
  process(ctx) {
    const { data } = ctx
    delete data._passcode
    const email = String(data.signInEmail || '').trim()
    data.officer = {
      fullName: participantOf(data).fullName || MOCK_OFFICER,
      email
    }
  }
}

// Signs in the participant (or the stand-in) with the stand-in's email,
// leaving any email typed on the sign in page as it was
function signInStandIn(data) {
  const signInEmail = data.signInEmail
  data.signInEmail = officerEmail(MOCK_OFFICER, storeFor(data))
  signIn.process({ data })
  data.signInEmail = signInEmail
}

// Every page but the start page and the sign in pages opens straight away
// for someone not signed in (a link to a record shared in a message, say),
// signing them in as the participant or the stand-in rather than sending
// them to sign in first
function context(ctx) {
  const { data, page, preview } = ctx
  if (
    preview ||
    data.officer ||
    page.id === 'start' ||
    page.group === 'sign-in'
  ) {
    return
  }
  signInStandIn(data)
}

// A live scenario from the tools page (`live: true` in journey.yaml) starts
// signed in, as the participant or the stand-in, with the email the
// scenario gives or the stand-in's
function scenario(ctx) {
  const { data } = ctx
  data.signInEmail =
    data.signInEmail || officerEmail(MOCK_OFFICER, storeFor(data))
  signIn.process(ctx)
}

// The pages that show one record, and keep it when they are posted
const RECORD_PAGES = [
  'view-record',
  'confirm-review',
  'reject-commitment',
  'planning-refused',
  'withdraw-commitment',
  'certificate'
]

// A page opened from the screen wall (`?preview=1`) shows sample answers,
// but its links and buttons carry on with the session. So when nobody is
// signed in the officer is, as the participant or the stand-in, with the
// stand-in's email (another journey's sign in may have left one), and a record's page opens the
// record shown. Clicking on then carries on from the screen rather than
// at sign in.
function preview(ctx) {
  const { data, sample, page } = ctx
  if (!data.officer) {
    signInStandIn(data)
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
      return { redirect: ctx.journey.routes.DASHBOARD }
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
      'commitmentEntry',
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

function isExpired(entry) {
  const expires = toDate(entry.expires)
  return Boolean(expires && expires < new Date())
}

// The planning application reference for a commitment with no record yet,
// from its NRL reference in the records table (?_add=NRL-123456): any
// other reference, or one already added, opens the dashboard. A commitment
// that has expired asks whether the application arrived before then
// first. Continuing adds the commitment to the council's records, added by
// the officer now, and the record page says so
const addRecord = {
  load(ctx) {
    const { data } = ctx
    if (ctx.preview || ctx.query._add === undefined) {
      if (ctx.preview) {
        return null
      }
      if (!data.commitmentEntry) {
        return { redirect: ctx.journey.routes.DASHBOARD }
      }
      return isExpired(data.commitmentEntry) && !data.receivedBeforeExpiry
        ? { redirect: ctx.journey.routes.RECEIVED_BEFORE_EXPIRY }
        : null
    }
    const entry = pendingEntry(data, typedReference(ctx.query._add))
    if (!entry) {
      return { redirect: ctx.journey.routes.DASHBOARD }
    }
    data.commitmentEntry = entry
    data.commitment = commitmentOf(entry, storeFor(data))
    delete data.planningReference
    for (const key of RECEIVED_KEYS) {
      delete data[key]
    }
    if (isExpired(entry)) {
      return { redirect: ctx.journey.routes.RECEIVED_BEFORE_EXPIRY }
    }
  },
  process(ctx) {
    const { data } = ctx
    const entry = data.commitmentEntry
    if (!entry) {
      return { redirect: ctx.journey.routes.DASHBOARD }
    }
    const officer = officerName(data)
    const email = signedInEmail(data)
    const added = { event: 'added', by: officer, email, at: nowStamp() }
    // Sent to another council too: both councils' "added" entries on the
    // history give the planning application reference each added
    if (entry.alsoSentTo) {
      added.planningReference = data.planningReference
    }
    data.lpaRecords = data.lpaRecords || {}
    data.lpaRecords[entry.reference] = {
      commitment: entry,
      planningReference: data.planningReference,
      planningStage: ADDED_STAGE,
      officer,
      status: ADDED_STATUS,
      history: [added]
    }
    data.recordReference = entry.reference
    // A variation the developer made a commitment for says which existing
    // record it is linked with, and one sent to another council too says
    // so
    const original = entry.originalReference
    if (original && findRecord(data, original)) {
      data.lpaFlash = 'linked'
      data.lpaFlashReference = original
    } else if (findRecord(data, entry.reference).otherCouncil) {
      data.lpaFlash = 'cross-boundary'
    } else {
      data.lpaFlash = 'added'
    }
    for (const key of ['commitmentEntry', 'planningReference']) {
      delete data[key]
    }
    for (const key of RECEIVED_KEYS) {
      delete data[key]
    }
    return {
      redirect: `${ctx.journey.routes.VIEW_RECORD}?ref=${encodeURIComponent(entry.reference)}`
    }
  }
}

// "Did you receive this application before 18 November 2026?", for a
// commitment that has expired, before its planning application reference.
// No (warned under it that the commitment will be rejected) adds the
// commitment to the records already rejected, with the page's
// `rejectReason` on its history, and returns to the dashboard. The error
// can name the expiry as {expiry}.
const receivedBeforeExpiry = {
  load(ctx) {
    const { data } = ctx
    // The screen wall shows the commitment records.yaml has expired
    if (ctx.preview && data.commitmentEntry) {
      const entry = loadStore().commitments.find(
        (item) => item.reference === data.commitmentEntry.reference
      )
      if (entry) {
        data.commitment = commitmentOf(entry, storeFor(data))
      }
      return null
    }
    if (!data.commitmentEntry || !isExpired(data.commitmentEntry)) {
      return { redirect: ctx.journey.routes.DASHBOARD }
    }
  },
  validate(ctx) {
    const { body, data, page } = ctx
    const value = body[RECEIVED_FIELD]
    if (value) {
      return { ok: true, value }
    }
    const errors = page.content.errors || {}
    const expiry = data.commitment ? data.commitment.expires : ''
    return {
      ok: false,
      error: String(errors.required || '').replace('{expiry}', expiry)
    }
  },
  process(ctx, value) {
    const { data, page } = ctx
    const entry = data.commitmentEntry
    if (value !== RECEIVED_LATE || !entry) {
      return null
    }
    const officer = officerName(data)
    data.lpaRecords = data.lpaRecords || {}
    data.lpaRecords[entry.reference] = {
      commitment: entry,
      officer,
      status: REJECTED_STATUS,
      receivedAfterExpiry: true,
      history: [
        {
          event: 'status',
          status: REJECTED_STATUS,
          reason: page.content.text.rejectReason,
          by: officer,
          email: signedInEmail(data),
          at: nowStamp()
        }
      ]
    }
    data.recordReference = entry.reference
    data.lpaFlash = 'updated'
    for (const key of ['commitmentEntry', ...RECEIVED_KEYS]) {
      delete data[key]
    }
    return { redirect: ctx.journey.routes.DASHBOARD }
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
    (['added', 'linked', 'cross-boundary'].includes(data.lpaFlash) ||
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

// A granted outline or hybrid application whose commitment details are
// reviewed takes reserved matters. A hybrid one granted before an amendment
// was added still does while the amendment is decided: the original
// permission stands alongside it
function takesReservedMatters(record) {
  return Boolean(
    record &&
    RESERVED_MATTERS_TYPES.includes(record.planningType) &&
    stepOf(record) === PLANNING_STEP &&
    (record.planningStage.value === GRANTED_STAGE ||
      (record.planningType === HYBRID_TYPE &&
        record.originalPlanningReference &&
        record.everGranted))
  )
}

// A full or hybrid planning application not linked with another commitment
// (a variation the developer made its own commitment for, or the original
// application's) takes a planning amendment from its record page, unless
// it is rejected or withdrawn
function takesAmendment(data, record) {
  return Boolean(
    record &&
    AMENDMENT_TYPES.includes(record.planningType) &&
    !FINAL_STATUSES.includes(record.status.value) &&
    !linkedRecords(data, record).length
  )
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
function startReservedMatters(data, reference) {
  for (const key of RESERVED_MATTERS_KEYS) {
    delete data[key]
  }
  data.recordReference = reference
  data.reservedMattersRecord = reference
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
  // Below the heading, `body` ({council} and {reference} are the other
  // council's name and planning application reference)
  'cross-boundary': {
    title: 'successTitle',
    text: 'added',
    body: 'addedCrossBoundary'
  },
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
  // matters questions for the record. Download boundary shape file, below
  // the map, sends the record's red line boundary as a zipped shapefile.
  routes(router, journey) {
    const routes = {
      ADD_RESERVED_MATTERS: `${journey.basePath}/add-reserved-matters`,
      ADD_AMENDMENT: `${journey.basePath}/add-amendment`,
      DOWNLOAD_BOUNDARY: `${journey.basePath}/download-boundary`
    }
    router.get(routes.DOWNLOAD_BOUNDARY, (req, res, next) => {
      try {
        const data = (req.session && req.session.data) || {}
        const record = findRecord(data, String(req.query.ref || ''))
        const boundary = record && record.commitment.boundary
        if (!boundary || !(boundary.coordinates || []).length) {
          res.redirect(`${journey.basePath}/dashboard`)
          return
        }
        sendShapefile(
          res,
          `${record.reference}-red-line-boundary`,
          boundary.coordinates,
          {
            NRL_REF: record.reference,
            PLAN_REF: record.planningReference || ''
          }
        )
      } catch (error) {
        next(error)
      }
    })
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
    const references = (data.record && data.record.planningReferencesText) || ''
    for (const group of model.content.rowGroups || []) {
      for (const row of group.rows) {
        if (references && row.value.text === references) {
          row.value = {
            html: data.record.planningReferences
              .map(
                (item) =>
                  `${escapeHtml(item.reference)} (${escapeHtml(item.council)})`
              )
              .join('<br>')
          }
        }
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
      const other = data.record && data.record.otherCouncil
      if (flash.body && other) {
        model.flashBody = String(text[flash.body] || '')
          .replace('{council}', other.name)
          .replace('{reference}', other.planningReference)
      }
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
    if (FINAL_STATUSES.includes(data.record.status.value)) {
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
    // "Yes, the details match" asks to confirm it, rejecting asks why,
    // and Granted asks for the planning decision details: journey.yaml's
    // rules on newStatus lead there
    if (value.choice === REVIEWED_STATUS) {
      delete data.confirmReview
      data.newStatus = value.choice
      return null
    }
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
      // Refused and Withdrawn are confirmed first
      if (CONFIRMED_STAGES.includes(value.choice)) {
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
// amendment". Back returns to the record (journey.yaml), and saving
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
  if (!takesReservedMatters(data.record)) {
    return res.redirect(
      `${journey.routes.VIEW_RECORD}?ref=${encodeURIComponent(data.record.reference)}`
    )
  }
  startReservedMatters(data, data.record.reference)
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
// commitment was updated.
const reservedMattersCheckAnswers = {
  process(ctx) {
    const { data } = ctx
    const reference = data.reservedMattersRecord
    const found = allEntries(data).find(
      (item) => item.entry.reference === reference
    )
    const added = {
      reference: data.reservedMattersReference,
      units: data.reservedMattersUnits,
      description: data.reservedMattersDescription || ''
    }
    for (const key of ['reservedMattersRecord', ...RESERVED_MATTERS_KEYS]) {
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
  }
}

// Confirming the commitment details match the planning application, after
// "Yes, the details match" on the record page: the box must be ticked (the
// engine checks it), and Confirm marks the record reviewed, notes it on
// the history and returns to the dashboard. A record no longer waiting to
// be reviewed opens its own page.
function awaitingReview(record) {
  return Boolean(record && record.status.value === ADDED_STATUS)
}

const confirmReview = {
  load(ctx) {
    const redirect = loadRecord(ctx)
    if (redirect) {
      return redirect
    }
    const { data } = ctx
    delete data[ctx.page.field]
    if (!ctx.preview && !awaitingReview(data.record)) {
      return {
        redirect: `${ctx.journey.routes.VIEW_RECORD}?ref=${encodeURIComponent(data.record.reference)}`
      }
    }
  },
  process(ctx) {
    const { data } = ctx
    delete data.confirmReview
    delete data[ctx.page.field]
    const found = allEntries(data).find(
      (item) => item.entry.reference === data.recordReference
    )
    const record = found && findRecord(data, data.recordReference)
    if (awaitingReview(record)) {
      updateRecord(
        data,
        found,
        { status: REVIEWED_STATUS },
        { event: 'status', status: REVIEWED_STATUS }
      )
    }
    return { redirect: ctx.journey.routes.DASHBOARD }
  }
}

// Which commitment details do not match the planning application, on the
// record's history: the ones ticked, and what was typed for Other. Confirm
// makes the record rejected for good and returns to the dashboard. A record
// already rejected (or gone) goes straight back there.
const rejectCommitment = {
  load(ctx) {
    const redirect = loadRecord(ctx)
    if (redirect) {
      return redirect
    }
    const { data } = ctx
    delete data[OTHER_FIELD]
    if (!ctx.preview && FINAL_STATUSES.includes(data.record.status.value)) {
      return { redirect: ctx.journey.routes.DASHBOARD }
    }
  },
  validate(ctx) {
    const { page, body } = ctx
    const value = []
      .concat(body[page.field] || [])
      .filter((item) => item && item !== '_unchecked')
    if (!value.length) {
      return { ok: false, error: message(page, 'required') }
    }
    if (
      value.includes(OTHER_VALUE) &&
      !String(body[OTHER_FIELD] || '').trim()
    ) {
      return {
        ok: false,
        errors: [
          { field: OTHER_FIELD, message: message(page, 'otherRequired') }
        ]
      }
    }
    return { ok: true, value }
  },
  process(ctx, value) {
    const { data, page, body } = ctx
    const other = value.includes(OTHER_VALUE)
      ? String(body[OTHER_FIELD]).trim()
      : ''
    delete data[OTHER_FIELD]
    delete data[page.field]
    delete data.rejectReason
    const found = allEntries(data).find(
      (item) => item.entry.reference === data.recordReference
    )
    if (
      !found ||
      FINAL_STATUSES.includes(found.record.status || ADDED_STATUS)
    ) {
      return { redirect: ctx.journey.routes.DASHBOARD }
    }
    // The history shows the details as the officer read them
    const event = {
      event: 'status',
      status: REJECTED_STATUS,
      reason: page.content.options
        .filter((option) => value.includes(String(option.value)))
        .map((option) => option.label)
        .join(', ')
    }
    if (other) {
      event.comment = other
    }
    updateRecord(data, found, { status: REJECTED_STATUS }, event)
    return { redirect: ctx.journey.routes.DASHBOARD }
  }
}

// Confirming a planning stage the record page offers (planning-refused,
// withdraw-commitment): the page opens for a record that offers it, and
// Confirm makes the change, notes it on the history and returns to the
// dashboard. A record that no longer offers it opens its own page.
function offers(ctx, record, stage) {
  const viewPage = ctx.journey.byId.get('view-record')
  return Boolean(
    record &&
    stepOf(record) === PLANNING_STEP &&
    optionsFor(viewPage, record).some((option) => option.value === stage)
  )
}

function confirmStage(stage, change) {
  return {
    load(ctx) {
      const redirect = loadRecord(ctx)
      if (redirect) {
        return redirect
      }
      if (!ctx.preview && !offers(ctx, ctx.data.record, stage)) {
        return {
          redirect: `${ctx.journey.routes.VIEW_RECORD}?ref=${encodeURIComponent(ctx.data.record.reference)}`
        }
      }
    },
    process(ctx) {
      const { data } = ctx
      const dashboardPath = ctx.journey.routes.DASHBOARD
      const found = allEntries(data).find(
        (item) => item.entry.reference === data.recordReference
      )
      const record = found && findRecord(data, data.recordReference)
      if (!offers(ctx, record, stage)) {
        return { redirect: dashboardPath }
      }
      const { changes, event } = change(ctx)
      updateRecord(data, found, changes, event)
      return { redirect: dashboardPath }
    }
  }
}

// Refused: the stage changes, and the record then shows an inset about
// judicial review in place of the outcome radios
const planningRefused = confirmStage(REFUSED_STAGE, () => ({
  changes: { planningStage: REFUSED_STAGE },
  event: { event: 'stage', stage: REFUSED_STAGE }
}))

// Withdrawn: final, like rejecting. The history notes the email asking
// the developer to cancel their commitment (the page's `emailSent`).
const withdrawCommitment = confirmStage(WITHDRAWN_STAGE, (ctx) => {
  const text = ctx.page.content.text || {}
  const event = { event: 'status', status: WITHDRAWN_STATUS }
  if (text.emailSent) {
    event.reason = text.emailSent
  }
  return {
    changes: { status: WITHDRAWN_STATUS, planningStage: WITHDRAWN_STAGE },
    event
  }
})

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
    if (data.decisionCommencement === COMMENCEMENT_YES) {
      decision.commencementDate = data.decisionCommencementDate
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

// The day, month and year boxes named `prefix`-day and so on, as typed,
// and the date they make as YYYY-MM-DD ('' when they are not a real date)
function typedDate(body, prefix) {
  const [day, month, year] = DATE_PARTS.map((part) =>
    String(body[`${prefix}-${part}`] || '').trim()
  )
  const parts = { day, month, year }
  if (![day, month, year].every((part) => /^\d+$/.test(part))) {
    return { parts, date: '' }
  }
  const date = new Date(Date.UTC(Number(year), Number(month) - 1, Number(day)))
  const real =
    year.length === 4 &&
    date.getUTCFullYear() === Number(year) &&
    date.getUTCMonth() === Number(month) - 1 &&
    date.getUTCDate() === Number(day)
  return { parts, date: real ? date.toISOString().slice(0, 10) : '' }
}

// "Is there a commencement date set for this development?", among the planning
// decision details. Yes reveals the date, which must be a real one; the
// check answers page shows it as decisionCommencementText
const decisionCommencement = {
  get(ctx, model) {
    const { data } = ctx
    model.dateParts = Object.fromEntries(
      DATE_PARTS.map((part) => [
        part,
        data[`${COMMENCEMENT_DATE}-${part}`] || ''
      ])
    )
  },
  getOnError: true,
  validate(ctx) {
    const { body, page } = ctx
    const messages = page.content.errors || {}
    const fail = (field, key) => ({
      ok: false,
      errors: [{ field, message: messages[key] || messages.required }]
    })
    const value = body[COMMENCEMENT_FIELD]
    if (!value) {
      return fail(COMMENCEMENT_FIELD, 'required')
    }
    if (value !== COMMENCEMENT_YES) {
      return { ok: true, value }
    }
    const { parts, date } = typedDate(body, COMMENCEMENT_DATE)
    const dayField = `${COMMENCEMENT_DATE}-day`
    if (!parts.day && !parts.month && !parts.year) {
      return fail(dayField, 'dateRequired')
    }
    if (!date) {
      return fail(dayField, 'dateInvalid')
    }
    return { ok: true, value }
  },
  process(ctx, value) {
    const { data, body } = ctx
    if (value === COMMENCEMENT_YES) {
      const { date } = typedDate(body, COMMENCEMENT_DATE)
      data.decisionCommencementDate = date
      data.decisionCommencementText = formatDate(date)
    } else {
      delete data.decisionCommencementDate
      delete data.decisionCommencementText
      for (const part of DATE_PARTS) {
        delete data[`${COMMENCEMENT_DATE}-${part}`]
      }
    }
  }
}

// A record's commitment certificate, behind the record page, laid out as
// the developer's certificate is (nrf-request-to-use-1-1), with
// a contents list beside it (`contentsTitle`) and a button back to the
// record in place of its print link
// A record whose details the council never saw has no certificate to
// show: its record page instead
const certificate = {
  load(ctx) {
    const redirect = loadRecord(ctx)
    if (redirect) {
      return redirect
    }
    if (ctx.data.record.withheld && !ctx.preview) {
      return {
        redirect: `${ctx.journey.routes.VIEW_RECORD}?ref=${encodeURIComponent(ctx.data.record.reference)}`
      }
    }
  },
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

// A search for an NRL reference the table has opens it straight away, as
// its link in the table would
function loadRecords(ctx) {
  if (ctx.preview) {
    return
  }
  const reference = typedReference(ctx.query._q)
  const found =
    reference &&
    tableRecords(ctx.data).find((record) => record.reference === reference)
  if (found) {
    return { redirect: recordHref(found, ctx.journey) }
  }
}

// The dashboard's cards, in order: the `{text}Count` and `{text}Caption`
// of its copy, the records page's filters it opens with and which records
// it counts. "For review" counts the commitments waiting for a record and
// "in review" the records waiting to be reviewed. A screen wall variant
// of the records page opens as a card does with `lpaCard: <id>` in its
// sample data.
const isShown = (status) => (record) => record.status.shown === status
const CARDS = [
  {
    id: 'for-review',
    text: 'forReview',
    filters: { status: [PENDING_STATUS] },
    test: isShown(PENDING_STATUS)
  },
  {
    id: 'in-review',
    text: 'inReview',
    filters: { status: [ADDED_STATUS] },
    test: isShown(ADDED_STATUS)
  },
  {
    id: 'active',
    text: 'reviewedActive',
    filters: { status: ['reviewed'], stage: ['applied'] },
    test: (r) => isShown('reviewed')(r) && r.planningStage.value === 'applied'
  },
  {
    id: 'granted',
    text: 'granted',
    filters: { status: ['reviewed'], stage: [GRANTED_STAGE] },
    test: (r) =>
      isShown('reviewed')(r) && r.planningStage.value === GRANTED_STAGE
  },
  {
    id: 'overdue',
    text: 'overdue',
    filters: { overdue: true },
    test: (r) => r.overdue
  },
  {
    id: 'rejected',
    text: 'rejected',
    filters: { status: FINAL_STATUSES },
    test: (r) => FINAL_STATUSES.includes(r.status.shown)
  }
]

// The landing page: counts as cards with a caption, each opening the
// records page filtered to them
const dashboard = {
  load: loadRecords,
  get(ctx, model) {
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
    const recordsPath = ctx.journey.routes.RECORDS
    const all = tableRecords(ctx.data)
    // Each card counts the records the records page shows with its
    // filters set, and links to it with them
    model.cards = CARDS.map((card) => ({
      count: all.filter(card.test).length,
      label: text[`${card.text}Count`],
      caption: text[`${card.text}Caption`],
      href: hrefFor(recordsPath, blankQuery(), card.filters)
    }))
    model.recordsPath = recordsPath
  }
}

// Every record on a page of its own, opened from the dashboard's search,
// cards and View all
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

// The emails the developer gets (placeholders): each shows the record last on
// screen, or the one ?ref= picks
const developerEmail = { load: loadRecord }

module.exports = {
  'sign-in': signOut,
  'sign-in-passcode': signIn,
  'planning-reference': addRecord,
  'received-before-expiry': receivedBeforeExpiry,
  'planning-variation-reference': addVariation,
  'view-record': viewRecord,
  'confirm-review': confirmReview,
  'reject-commitment': rejectCommitment,
  'planning-refused': planningRefused,
  'withdraw-commitment': withdrawCommitment,
  'decision-commencement': decisionCommencement,
  'decision-check-answers': decisionCheckAnswers,
  'reserved-matters-reference': reservedMattersReference,
  'reserved-matters-check-answers': reservedMattersCheckAnswers,
  'accepted-email': developerEmail,
  'rejected-email': developerEmail,
  'expired-email': developerEmail,
  'refused-email': developerEmail,
  certificate,
  dashboard,
  records,
  // Journey-wide: signs in anyone who opens a page past sign in
  context,
  // Journey-wide: a live scenario's sign in (see journey-engine/router.js)
  scenario,
  // Journey-wide: a page opened from the screen wall
  preview,
  // For tests
  loadStore,
  allRecords,
  tableRecords,
  findRecord,
  linkedRecords,
  takesReservedMatters,
  commitmentOf,
  councilOf,
  MOCK_OFFICER,
  RECORDS_PER_PAGE
}
