/**
 * Design history: rounds, findings and reasons
 *
 *   content/design-history/rounds.yaml    when we tested what (committed)
 *   content/design-history/reasons.yaml   why each change was made (committed)
 *   research/findings/<round>.yaml        what we heard (this machine only)
 *   research/suggestions.json             reasons Claude proposes (likewise)
 *
 * The repository is public and findings are about people, so a finding's
 * words never leave research/, which git ignores. A reason names a finding
 * by its reference.
 */

const fs = require('fs')
const path = require('path')
const yaml = require('js-yaml')

const REPO_ROOT = path.join(__dirname, '../../..')
const HISTORY_DIR = path.join(REPO_ROOT, 'content/design-history')
const RESEARCH_DIR = path.join(REPO_ROOT, 'research')

const REASONS = {
  research: 'User research',
  policy: 'Policy or legal',
  content: 'Content design',
  design: 'Design',
  fix: 'Fix'
}
const ID_RE = /^[a-z0-9][a-z0-9-]*$/

// Headings we know, by what they hold. First match wins, left to right
const COLUMNS = {
  ref: /^(id|ref(erence)?|no\.?|number|#|finding (id|ref|no\.?|number))$/i,
  finding:
    /^((key |main )?(finding|insight|observation|issue|problem|what (happened|we (saw|heard|learned|found)))s?|description|summary)$/i,
  page: /^(page|screen|step|page name|where|location|page\/screen|screen\/page)s?$/i,
  journey: /^(journey|service|prototype|flow)s?$/i,
  theme: /^(theme|category|topic|type|tag)s?$/i,
  evidence:
    /^(evidence|detail|note|observed behaviour|behaviour|observed behaviour ?[/&] ?evidence|what happened)s?$/i,
  severity: /^(severity|priority|rating|importance)$/i,
  impact: /^(impact|consequence|effect|why it matters)s?$/i,
  recommendation:
    /^(recommendation|recommended (action|change)|action|suggestion|next step|what (we|to) (will )?(do|change))s?$/i
}
// Never read, whatever is in them
const PRIVATE =
  /participant|\bname\b|e-?mail|phone|contact|quote|verbatim|organisation|company|employer|address|job|role|recording|video|transcript|\bage\b|gender|disab|access need/i

function readYaml(file, key) {
  if (!fs.existsSync(file)) {
    return []
  }
  // Dates stay as they are written
  const data = yaml.load(fs.readFileSync(file, 'utf8'), {
    schema: yaml.JSON_SCHEMA
  })
  return (data && data[key]) || []
}

function writeFile(file, text) {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  const staging = `${file}.${process.pid}`
  fs.writeFileSync(staging, text)
  fs.renameSync(staging, file)
}

const dump = (value) =>
  yaml.dump(value, { lineWidth: -1, schema: yaml.JSON_SCHEMA })

/**
 * Contact details written into the text of a finding. Names cannot be
 * found this way, which is why findings stay on this machine
 */
function scrub(text) {
  return text
    .replace(/[^\s@<>(),;]+@[^\s@<>(),;]+\.[^\s@<>(),;]+/g, '[email removed]')
    .replace(/(?:\+44\s?|\b0)(?:\d[\s-]?){8,10}\d?\b/g, '[phone removed]')
    .replace(/\b[A-Z]{1,2}\d[A-Z\d]?\s?\d[A-Z]{2}\b/g, '[postcode removed]')
}

/**
 * Which column holds what. `chosen` overrides the guess:
 * { finding: 'What we saw' }. Returns { at, header, ignored, kept }
 */
function matchColumns(rows, chosen = {}) {
  const clean = (cell) =>
    String(cell || '')
      .replace(/\s+/g, ' ')
      .trim()
  for (const [header, cells] of rows.slice(0, 20).entries()) {
    const headings = cells.map(clean)
    const at = {}
    for (const [field, pattern] of Object.entries(COLUMNS)) {
      const index = chosen[field]
        ? headings.findIndex(
            (heading) => heading.toLowerCase() === chosen[field].toLowerCase()
          )
        : headings.findIndex(
            (heading, i) =>
              pattern.test(heading) &&
              !PRIVATE.test(heading) &&
              !Object.values(at).includes(i)
          )
      if (index !== -1) {
        at[field] = index
      }
    }
    if (at.finding !== undefined) {
      const used = new Set(Object.values(at))
      return {
        at,
        header,
        kept: Object.fromEntries(
          Object.entries(at).map(([field, i]) => [field, headings[i]])
        ),
        ignored: headings.filter((heading, i) => heading && !used.has(i))
      }
    }
  }
  return null
}

/**
 * The findings in a sheet's rows. A finding keeps its reference when the
 * sheet is imported again (`before`), even if rows have moved
 */
function toFindings(rows, columns, round, before = []) {
  const { at, header } = columns
  const cell = (row, field) =>
    at[field] === undefined
      ? ''
      : scrub(
          String(row[at[field]] || '')
            .replace(/\s+/g, ' ')
            .trim()
        )
  const known = new Map(before.map((finding) => [finding.finding, finding.id]))
  const taken = new Set()
  const claim = (id) => {
    if (!id || taken.has(id)) {
      return null
    }
    taken.add(id)
    return id
  }
  const items = rows
    .slice(header + 1)
    .map((row) => ({
      ref: cell(row, 'ref'),
      finding: cell(row, 'finding'),
      page: cell(row, 'page'),
      journey: cell(row, 'journey'),
      theme: cell(row, 'theme'),
      evidence: cell(row, 'evidence'),
      impact: cell(row, 'impact'),
      severity: cell(row, 'severity'),
      recommendation: cell(row, 'recommendation')
    }))
    .filter(({ finding }) => finding)
  // The sheet's own references first, then the ones given last time, so a
  // new row never takes a number already in use
  const ids = items.map(({ ref }) => {
    const slug = ref
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
    return (
      slug && claim(slug.startsWith(`${round}-`) ? slug : `${round}-${slug}`)
    )
  })
  items.forEach((item, i) => {
    ids[i] = ids[i] || claim(known.get(item.finding))
  })
  before.forEach(({ id }) => taken.add(id))
  let next = 1
  return items.map(({ ref, ...item }, i) => {
    while (!ids[i]) {
      ids[i] = claim(`${round}-${String(next++).padStart(2, '0')}`)
    }
    return Object.fromEntries(
      Object.entries({ id: ids[i], ...item }).filter(([, value]) => value)
    )
  })
}

function readRounds(dir = HISTORY_DIR) {
  return readYaml(path.join(dir, 'rounds.yaml'), 'rounds').sort((a, b) =>
    String(a.from).localeCompare(String(b.from))
  )
}

const findingsFile = (round, dir = RESEARCH_DIR) => {
  if (!ID_RE.test(round)) {
    throw new Error('A round is a short name such as r3')
  }
  return path.join(dir, 'findings', `${round}.yaml`)
}

const readFindings = (round, dir) =>
  readYaml(findingsFile(round, dir), 'findings')

function writeFindings(round, findings, dir) {
  writeFile(
    findingsFile(round, dir),
    `# Findings from ${round}, imported from a spreadsheet. Never commit this:\n# the repository is public.\n${dump({ findings })}`
  )
}

function readReasons(dir = HISTORY_DIR) {
  return readYaml(path.join(dir, 'reasons.yaml'), 'reasons')
}

/**
 * Save the list of reasons. The notes above it stay; the list itself is
 * written afresh, newest change first
 */
function writeReasons(reasons, dir) {
  const file = path.join(dir, 'reasons.yaml')
  const text = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : ''
  const start = text.search(/^reasons:/m)
  const above = start === -1 ? text : text.slice(0, start)
  const sorted = [...reasons].sort((a, b) => {
    const [pageA, dayA] = a.change.split('@')
    const [pageB, dayB] = b.change.split('@')
    return dayB.localeCompare(dayA) || pageA.localeCompare(pageB)
  })
  writeFile(file, `${above}${dump({ reasons: sorted })}`)
}

/**
 * Say why a change was made, replacing any reason it had
 */
function setReason(entry, dir = HISTORY_DIR) {
  if (!REASONS[entry.reason]) {
    throw new Error(`Not a reason: ${entry.reason}`)
  }
  if (entry.reason === 'research' && !(entry.findings || []).length) {
    throw new Error('User research needs a finding')
  }
  const kept = Object.fromEntries(
    Object.entries(entry).filter(([, value]) =>
      Array.isArray(value) ? value.length : value
    )
  )
  writeReasons(
    readReasons(dir)
      .filter(({ change }) => change !== entry.change)
      .concat(kept),
    dir
  )
}

/** Take a reason back, so the change waits for one again */
function removeReason(change, dir = HISTORY_DIR) {
  writeReasons(
    readReasons(dir).filter((reason) => reason.change !== change),
    dir
  )
}

const suggestionsFile = (dir = RESEARCH_DIR) =>
  path.join(dir, 'suggestions.json')

function readSuggestions(dir) {
  try {
    return JSON.parse(fs.readFileSync(suggestionsFile(dir), 'utf8'))
  } catch (error) {
    return {}
  }
}

function writeSuggestions(suggestions, dir) {
  writeFile(suggestionsFile(dir), `${JSON.stringify(suggestions, null, 2)}\n`)
}

module.exports = {
  REASONS,
  RESEARCH_DIR,
  HISTORY_DIR,
  scrub,
  matchColumns,
  toFindings,
  readRounds,
  readFindings,
  writeFindings,
  readReasons,
  setReason,
  removeReason,
  readSuggestions,
  writeSuggestions
}
