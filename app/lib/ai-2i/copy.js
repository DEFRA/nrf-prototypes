/**
 * AI 2I: the words of a page, with the line each one is on
 *
 * A check should read what a user reads. This takes a page's markdown file
 * and keeps its copy (body, hint, options, errors, buttons, summary rows),
 * leaving out YAML comments, setting names, values the engine stores,
 * conditions, addresses and {{ placeholders }}. Line numbers are kept so a
 * finding can say exactly where it is.
 */

const fs = require('fs')
const path = require('path')
const yaml = require('js-yaml')
const {
  CONTENT_DIR,
  loadJourney,
  getJourneyIds
} = require('../journey-engine/loader')
const { getJourneys } = require('../../config/shared/journeys')

const REPO_ROOT = path.join(__dirname, '../../..')
const STYLE_FILE = path.join(CONTENT_DIR, '2i/house-style.yaml')

// Settings whose value is for the engine, not the reader
const SETTINGS = new Set(
  `type value field sessionKey when equals notEquals in notIn truthy falsy
  isSet key-id id href goto page include layout autocomplete inputmode width
  rows-id name stages step bodyFirst shared format pattern min max gt gte lt
  lte between spellcheck prefix suffix classes class template then-page all
  any icon accept rowsCount action target anchor`.split(/\s+/)
)

function readStyle() {
  const style = yaml.load(fs.readFileSync(STYLE_FILE, 'utf8')) || {}
  return {
    terms: style.terms || [],
    settled: style.settled || [],
    words: style.words || [],
    mocks: style.mocks || []
  }
}

// Same length as what it replaces, so columns and lines still match
const blank = (text) => text.replace(/[^\n]/g, ' ')

function unquote(text) {
  const quoted = text.match(/^(['"])([\s\S]*)\1$/)
  return quoted
    ? quoted[1] === "'"
      ? quoted[2].replace(/''/g, "'")
      : quoted[2]
    : text
}

// The words of one frontmatter line, or null when it holds none. `depth`
// is a list of { indent, key } for the settings the line sits inside
function frontmatterCopy(line, inside) {
  if (/^\s*(#.*)?$/.test(line)) {
    return null
  }
  const indent = line.match(/^[\s-]*/)[0].length
  while (inside.length && inside[inside.length - 1].indent >= indent) {
    inside.pop()
  }
  const setting = line.match(/^([\s-]*)([A-Za-z][\w-]*):(?:\s+(.*))?$/)
  if (setting) {
    const [, , key, value = ''] = setting
    // Summary rows say `value: '{{ ... }}'`, which is a placeholder, while
    // an option's `value:` is what gets stored: neither is copy. A `key:`
    // is a row's label, unless it is naming a session key in a condition
    inside.push({ indent, key })
    if (
      SETTINGS.has(key) ||
      inside.some((parent) => SETTINGS.has(parent.key)) ||
      (key === 'key' && !/[A-Z ]/.test(value.charAt(0)))
    ) {
      return null
    }
    const text = value.trim()
    if (!text || /^[|>][+-]?$/.test(text) || /^[[{]/.test(text)) {
      return null
    }
    return /^(true|false|\d+)$/.test(text) ? null : unquote(text)
  }
  if (inside.some((parent) => SETTINGS.has(parent.key))) {
    return null
  }
  const item = line.replace(/^\s*(-\s+)?/, '').trim()
  return /^[[{]/.test(item) ? null : unquote(item)
}

/**
 * The copy of a markdown file as [{ line, text, part }], `part` being
 * `setting` (frontmatter) or `body`. `text` has placeholders blanked out;
 * `raw` is the line as written.
 */
function copyLines(source) {
  const lines = source.split(/\r?\n/)
  const found = []
  const inside = []
  let part = lines[0] === '---' ? 'setting' : 'body'
  lines.forEach((raw, i) => {
    if (raw === '---' && part === 'setting') {
      part = i === 0 ? 'setting' : 'body'
      return
    }
    const words = part === 'setting' ? frontmatterCopy(raw, inside) : raw
    if (words === null || !words.trim()) {
      return
    }
    const text = words
      .replace(/<!--.*?-->/g, blank)
      .replace(/\{\{.*?\}\}/g, blank)
      // Keep a link's words, not its address
      .replace(/\]\([^)]*\)/g, (link) => `]${' '.repeat(link.length - 1)}`)
      .replace(/https?:\/\/\S+/g, blank)
    if (part === 'body' && /^\s*:::/.test(raw)) {
      // Only a details block's words are read; the rest is a setting
      const details = raw.match(/^\s*:::\s*details\s+(.*)$/)
      if (details) {
        found.push({ line: i + 1, text: details[1], raw, part })
      }
      return
    }
    found.push({ line: i + 1, text, raw, part })
  })
  return found
}

/**
 * Where a page can be looked at: its first page in the latest journeys
 */
function pagesByFile(journeyIds) {
  const pages = new Map()
  for (const id of journeyIds) {
    let journey
    try {
      journey = loadJourney(id)
    } catch (error) {
      continue
    }
    for (const page of journey.pages) {
      const copies = [page].concat(page.copyVariants || [])
      for (const copy of copies) {
        const file = copy.contentFile
        if (file && !pages.has(file.split(path.sep).join('/'))) {
          pages.set(file.split(path.sep).join('/'), {
            journeyId: id,
            journeyName: journey.name,
            pageId: page.id,
            path: page.path,
            query: copy === page ? '' : `&_copy=${copy.id}`,
            heading: page.content && page.content.heading
          })
        }
      }
    }
  }
  return pages
}

// The newest version of each family; older ones are kept as they were
function latestJourneyIds() {
  const content = new Set(getJourneyIds())
  const latest = new Map()
  for (const journey of getJourneys()) {
    if (!content.has(journey.id)) {
      continue
    }
    const best = latest.get(journey.family)
    if (!best || Number(journey.version) > Number(best.version)) {
      latest.set(journey.family, journey)
    }
  }
  return [...latest.values()].map((journey) => journey.id)
}

function markdownIn(dir) {
  if (!fs.existsSync(dir)) {
    return []
  }
  return fs
    .readdirSync(dir, { withFileTypes: true })
    .flatMap((entry) =>
      entry.isDirectory()
        ? markdownIn(path.join(dir, entry.name))
        : entry.name.endsWith('.md') && !/^readme\.md$/i.test(entry.name)
          ? [path.join(dir, entry.name)]
          : []
    )
    .sort()
}

/**
 * Every copy file AI 2I looks after: the latest version of each journey
 * and the shared pages, without the mocks unless asked for. Each is
 * { file, source, lines, page }, `file` relative to the repository. `root`
 * is another copy of the repository to read, such as a past commit's
 */
function collectCopy({
  mocks = false,
  style = readStyle(),
  root = REPO_ROOT
} = {}) {
  const ids = latestJourneyIds()
  const pages = pagesByFile(ids)
  const isMock = (file) =>
    style.mocks.some((name) => file.startsWith(`content/shared/${name}/`))
  return [...ids, 'shared']
    .flatMap((id) => markdownIn(path.join(root, 'content', id)))
    .map((full) => path.relative(root, full).split(path.sep).join('/'))
    .filter((file) => mocks || !isMock(file))
    .map((file) => {
      const source = fs.readFileSync(path.join(root, file), 'utf8')
      return {
        file,
        source,
        lines: copyLines(source),
        page: pages.get(file) || null
      }
    })
}

module.exports = {
  REPO_ROOT,
  STYLE_FILE,
  readStyle,
  copyLines,
  collectCopy,
  latestJourneyIds
}
