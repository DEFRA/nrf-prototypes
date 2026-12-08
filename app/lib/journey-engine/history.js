/**
 * Journey engine: handoff history
 *
 * A page entry in journey.yaml can carry `handoff: YYYY-MM-DD`, the date its
 * design was handed to development. This module answers whether the page's
 * copy has moved since, so the tools page and the homepage card can say
 * "Ready for dev" or "Changed since handoff" without anyone keeping a list.
 *
 * The answer comes from git: a page has changed when its markdown differs
 * from the markdown at the commit that wrote the `handoff:` line, or has
 * uncommitted edits. The deployed prototype ships without a
 * .git folder, so scripts/content-history.js asks the same questions at
 * build time and writes app/data/content-history.json, which is read here
 * in preference to git when it exists.
 */

const fs = require('fs')
const path = require('path')
const { execFile, execFileSync } = require('child_process')

const REPO_ROOT = path.join(__dirname, '../../..')
const CONTENT_DIR = path.join(REPO_ROOT, 'content')
const MANIFEST_FILE = path.join(REPO_ROOT, 'app/data/content-history.json')
const REPO_URL = 'https://github.com/DEFRA/nrf-prototypes'
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/
const LABELS = {
  ready: 'Ready for dev',
  changed: 'Changed since handoff'
}
// How old the snapshot may get before a page asks for a fresh one in the
// background (catches commits and pulls, which the content watcher misses)
const SNAPSHOT_MS = 10 * 1000
const GIT_OPTIONS = {
  cwd: REPO_ROOT,
  encoding: 'utf8',
  maxBuffer: 64 * 1024 * 1024,
  windowsHide: true
}

let gitAvailable = null
let manifestCache = { mtimeMs: null, manifest: null }

function isHandoffDate(value) {
  return typeof value === 'string' && DATE_RE.test(value)
}

function tagFor(journeyId, on) {
  return `handoff/${journeyId}/${on}`
}

// The frozen copies of a page, served by app/routes/handoffs.js from a
// snapshot of the handoff commit. `latest` is the one to share: each page
// under it shows its own most recent handoff, so the link stays put when
// the page is handed over again. The dated form pins one handoff for good.
const LATEST = 'latest'

function frozenUrlFor(journeyId, pageId) {
  return `/handoffs/${journeyId}/${LATEST}/${pageId}`
}

function datedUrlFor(journeyId, on, pageId) {
  return `/handoffs/${journeyId}/${on}/${pageId}`
}

function git(args, options = {}) {
  const exec = options.exec || execFileSync
  try {
    return exec('git', args, {
      cwd: REPO_ROOT,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore']
    }).trim()
  } catch (error) {
    return null
  }
}

function hasGit(options = {}) {
  if (options.exec) {
    return true
  }
  if (gitAvailable === null) {
    gitAvailable = git(['rev-parse', '--is-inside-work-tree']) === 'true'
  }
  return gitAvailable
}

const indentOf = (line) => line.match(/^\s*/)[0].length
const isBlank = (line) => !line.trim()

/**
 * Where a page's entry sits in the lines of journey.yaml: the index of its
 * `- id:` line, the index after its last line, the column its keys start
 * at and the index of its own `handoff:` line (or -1). Only entries in the
 * top-level `pages:` list count, so a preview variant's `- id:` is never
 * mistaken for a page. Null when the page has no entry.
 */
function findEntry(lines, pageId) {
  const pagesAt = lines.findIndex((line) => /^pages:\s*(#.*)?$/.test(line))
  if (pagesAt === -1) {
    return null
  }
  const idPattern = /^(\s*-\s+)id:\s*['"]?([^'"#\s]+)['"]?\s*(#.*)?$/
  let dashIndent = null
  for (let i = pagesAt + 1; i < lines.length; i++) {
    const line = lines[i]
    if (/^\S/.test(line) && !line.startsWith('#')) {
      return null
    }
    const match = line.match(idPattern)
    if (!match) {
      continue
    }
    if (dashIndent === null) {
      dashIndent = indentOf(line)
    }
    if (indentOf(line) !== dashIndent || match[2] !== pageId) {
      continue
    }
    const keyColumn = match[1].length
    // The entry runs until a line no deeper than its dash: the next entry,
    // a comment above it or the next top-level key
    let end = i + 1
    while (
      end < lines.length &&
      (isBlank(lines[end]) || indentOf(lines[end]) > dashIndent)
    ) {
      end++
    }
    while (end > i + 1 && isBlank(lines[end - 1])) {
      end--
    }
    const keyPattern = new RegExp(`^ {${keyColumn}}handoff:`)
    let handoffAt = -1
    for (let j = i + 1; j < end; j++) {
      if (keyPattern.test(lines[j])) {
        handoffAt = j
      }
    }
    return { start: i, end, keyColumn, handoffAt }
  }
  return null
}

/**
 * The 1-based line number of the `handoff:` key inside a page's entry in
 * journey.yaml, or null when the page has none. Works on the raw text so
 * the line can be blamed.
 */
function handoffLine(yamlText, pageId) {
  const entry = findEntry(yamlText.split('\n'), pageId)
  return entry && entry.handoffAt !== -1 ? entry.handoffAt + 1 : null
}

/*
 * The answers come from a snapshot of git. Asking per page took four git
 * processes a page, run while the server waited: 276 for the homepage and
 * 146 for one screen wall, every ten seconds and after every save. The
 * snapshot answers every page of every journey from a fixed handful of
 * calls (status, one log of content/, a blame per journey.yaml that hands
 * pages over and one cat-file), and the running app takes it in the
 * background so a page never waits on git.
 *
 * A page has changed when its copy now (committed or not) differs from
 * its copy at the commit that wrote its `handoff:` line. Comparing the
 * files themselves means an edit later put back, such as on a branch
 * merged since, leaves the page ready for dev.
 */

let snapshot = null
let refreshing = null
let refreshAgain = false

// Git paths use forward slashes; contentFile uses the platform's
const gitPath = (file) => file.split(path.sep).join('/')
const isZeroCommit = (commit) => !commit || /^0+$/.test(commit)

/**
 * The questions a snapshot needs, as a generator that yields git argument
 * lists (or { args, input }) and is sent back each answer, null on
 * failure, so the same steps run synchronously or in the background
 */
function* readSnapshot() {
  const status = yield [
    'status',
    '--porcelain',
    '-z',
    '--untracked-files=all',
    '--',
    'content'
  ]
  const uncommitted = new Set()
  const entries = (status || '').split('\0')
  for (let i = 0; i < entries.length; i++) {
    if (entries[i].length > 3) {
      uncommitted.add(entries[i].slice(3))
      // A rename or copy is followed by the path it came from
      if (/^[RC]/.test(entries[i])) {
        i++
      }
    }
  }

  // When each file under content/ was last committed, newest first
  const log = yield ['log', '--format=%x01%cI', '--name-only', '--', 'content']
  const lastChanged = new Map()
  let date = null
  for (const line of (log || '').split('\n')) {
    if (line.startsWith('\x01')) {
      date = line.slice(1)
    } else if (line && !lastChanged.has(line)) {
      lastChanged.set(line, date)
    }
  }

  // Who wrote each line of every journey.yaml that hands pages over
  const blamed = new Map()
  const stampCommits = new Set()
  let ids = []
  try {
    ids = fs.readdirSync(CONTENT_DIR).sort()
  } catch (error) {}
  for (const id of ids) {
    let text
    try {
      text = fs.readFileSync(path.join(CONTENT_DIR, id, 'journey.yaml'), 'utf8')
    } catch (error) {
      continue
    }
    if (!/^\s*handoff:/m.test(text)) {
      continue
    }
    const blame = yield [
      'blame',
      '--porcelain',
      '--',
      `content/${id}/journey.yaml`
    ]
    const lines = []
    const times = new Map()
    let commit = null
    let lineNo = 0
    for (const line of (blame || '').split('\n')) {
      const header = line.match(/^([0-9a-f]{40}) \d+ (\d+)(?: \d+)?$/)
      if (header) {
        commit = header[1]
        lineNo = Number(header[2])
      } else if (line.startsWith('committer-time ')) {
        times.set(commit, Number(line.slice('committer-time '.length)))
      } else if (line.startsWith('\t')) {
        lines[lineNo - 1] = { commit, text: line.slice(1) }
      }
    }
    for (const line of lines) {
      if (!line) {
        continue
      }
      const time = times.get(line.commit)
      line.at = time ? new Date(time * 1000).toISOString() : null
      if (/^\s*handoff:/.test(line.text) && !isZeroCommit(line.commit)) {
        stampCommits.add(line.commit)
      }
    }
    blamed.set(id, lines)
  }

  // Which version of every file each handoff commit and HEAD hold
  const files = [...lastChanged.keys()].sort()
  const asked = []
  for (const commit of ['HEAD', ...[...stampCommits].sort()]) {
    for (const file of files) {
      asked.push(`${commit}:${file}`)
    }
  }
  const objects = yield {
    args: ['cat-file', '--batch-check=%(objectname)'],
    input: asked.length ? `${asked.join('\n')}\n` : ''
  }
  const blobs = new Map()
  const answers = (objects || '').split('\n')
  asked.forEach((key, i) => {
    if (/^[0-9a-f]{40}$/.test(answers[i] || '')) {
      blobs.set(key, answers[i])
    }
  })

  return {
    at: Date.now(),
    uncommitted,
    lastChanged,
    blamed,
    blobs
  }
}

function runSync(steps, exec = execFileSync) {
  let step = steps.next()
  while (!step.done) {
    const { args, input } = Array.isArray(step.value)
      ? { args: step.value }
      : step.value
    let out = null
    try {
      out = exec('git', args, {
        ...GIT_OPTIONS,
        input,
        stdio: ['pipe', 'pipe', 'ignore']
      })
    } catch (error) {}
    step = steps.next(typeof out === 'string' ? out : null)
  }
  return step.value
}

async function runAsync(steps) {
  let step = steps.next()
  while (!step.done) {
    const { args, input } = Array.isArray(step.value)
      ? { args: step.value }
      : step.value
    const out = await new Promise((resolve) => {
      const child = execFile('git', args, GIT_OPTIONS, (error, stdout) =>
        resolve(error ? null : stdout)
      )
      child.stdin.on('error', () => {})
      child.stdin.end(input || '')
    })
    step = steps.next(out)
  }
  return step.value
}

/**
 * Take a fresh snapshot in the background, resolving when it is in use. A
 * call while one is running asks for one more run after it and shares its
 * promise
 */
function refreshHistory() {
  if (!hasGit()) {
    return Promise.resolve()
  }
  if (refreshing) {
    refreshAgain = true
    return refreshing
  }
  refreshing = (async () => {
    do {
      refreshAgain = false
      try {
        snapshot = await runAsync(readSnapshot())
      } catch (error) {
        console.warn(`handoff history: git snapshot failed (${error.message})`)
      }
    } while (refreshAgain)
    refreshing = null
  })()
  return refreshing
}

// The snapshot to answer from now: taken while the page waits only the
// first time, then refreshed in the background when old while the last
// one keeps answering
function currentSnapshot() {
  if (!snapshot) {
    snapshot = runSync(readSnapshot())
  } else if (!refreshing && Date.now() - snapshot.at > SNAPSHOT_MS) {
    refreshHistory()
  }
  return snapshot
}

/**
 * Whether a page's copy has moved since its handoff, read from a snapshot
 */
function snapshotHistory(journey, page, snap) {
  const file = gitPath(page.contentFile)
  const lines = snap.blamed.get(journey.id) || []
  const yamlText = lines.map((line) => (line ? line.text : '')).join('\n')
  const line = handoffLine(yamlText, page.id)
  const stamp = line ? lines[line - 1] : null
  const stampCommit = stamp && !isZeroCommit(stamp.commit) ? stamp.commit : null
  const uncommitted = snap.uncommitted.has(file)
  let changed = false
  if (stampCommit) {
    // Edits after a committed stamp count, committed or not. Edits
    // alongside an uncommitted stamp are part of the same handoff
    const then = snap.blobs.get(`${stampCommit}:${file}`)
    const now = snap.blobs.get(`HEAD:${file}`)
    changed = then !== now || uncommitted
  }
  return {
    stampedAt: stampCommit ? stamp.at : null,
    stampCommit,
    lastChanged: snap.lastChanged.get(file) || null,
    changed,
    uncommitted,
    source: 'git'
  }
}

function readManifest(options = {}) {
  if (options.manifest !== undefined) {
    return options.manifest
  }
  let mtimeMs
  try {
    mtimeMs = fs.statSync(MANIFEST_FILE).mtimeMs
  } catch (error) {
    return null
  }
  if (manifestCache.manifest && manifestCache.mtimeMs === mtimeMs) {
    return manifestCache.manifest
  }
  try {
    const manifest = JSON.parse(fs.readFileSync(MANIFEST_FILE, 'utf8'))
    manifestCache = { mtimeMs, manifest }
    return manifest
  } catch (error) {
    return null
  }
}

/**
 * The commit the tag handoff/<journey>/<date> points at, or null when there
 * is no such tag (not pushed yet, or the date was never handed over). The
 * deployed manifest carries the tags; locally git is asked.
 */
function tagCommit(journeyId, on, options = {}) {
  const tag = tagFor(journeyId, on)
  const manifest = readManifest(options)
  if (manifest && manifest.tags) {
    return manifest.tags[tag] || null
  }
  if (!hasGit(options)) {
    return null
  }
  return (
    git(
      ['rev-parse', '--verify', '--quiet', `refs/tags/${tag}^{commit}`],
      options
    ) || null
  )
}

/**
 * Every handoff tag in the repository: { 'handoff/<journey>/<date>': sha }.
 * An annotated tag resolves to the commit it points at.
 */
function collectTags() {
  const out = git([
    'for-each-ref',
    '--format=%(refname:short) %(objectname) %(*objectname)',
    'refs/tags/handoff/'
  ])
  const tags = {}
  for (const line of (out || '').split('\n')) {
    const [tag, object, target] = line.trim().split(/\s+/)
    if (tag && object) {
      tags[tag] = target || object
    }
  }
  return tags
}

function history(journey, page, options) {
  const key = `${journey.id}/${page.id}`
  const manifest = readManifest(options)
  if (manifest && manifest.pages && manifest.pages[key]) {
    return { ...manifest.pages[key], source: 'manifest' }
  }
  if (options.exec) {
    return snapshotHistory(journey, page, runSync(readSnapshot(), options.exec))
  }
  if (hasGit()) {
    return snapshotHistory(journey, page, currentSnapshot())
  }
  return {
    stampedAt: null,
    stampCommit: null,
    lastChanged: null,
    changed: undefined,
    uncommitted: false,
    source: null
  }
}

/**
 * Everything the UI needs about one page's handoff, or null when the page
 * carries no `handoff:`. `options.exec` and `options.manifest` are for
 * tests; leave them out in the app.
 */
function pageHandoff(journey, page, options = {}) {
  if (!isHandoffDate(page.handoff)) {
    return null
  }
  const detail = history(journey, page, options)
  const tag = tagFor(journey.id, page.handoff)
  return {
    id: page.id,
    path: page.path,
    contentFile: page.contentFile,
    on: page.handoff,
    tag,
    tagUrl: `${REPO_URL}/tree/${tag}`,
    fileUrl: `${REPO_URL}/blob/${tag}/${page.contentFile}`,
    // The page rendered from the copy at the handoff commit; nothing to
    // freeze until the date is committed
    frozenUrl: detail.stampCommit ? frozenUrlFor(journey.id, page.id) : null,
    datedUrl: detail.stampCommit
      ? datedUrlFor(journey.id, page.handoff, page.id)
      : null,
    label: detail.changed ? LABELS.changed : LABELS.ready,
    lastChangedOn: detail.lastChanged ? detail.lastChanged.slice(0, 10) : null,
    ...detail
  }
}

/**
 * The handoffs of a whole journey, newest first.
 */
function journeyHandoffs(journey, options = {}) {
  return journey.pages
    .map((page) => pageHandoff(journey, page, options))
    .filter(Boolean)
    .sort((a, b) => (a.on < b.on ? 1 : a.on > b.on ? -1 : 0))
}

/**
 * The manifest scripts/content-history.js writes: every handoff of every
 * journey, answered from git now so the deployed prototype can answer
 * without it.
 */
function collectHistory(journeys) {
  const snap = runSync(readSnapshot())
  const pages = {}
  for (const journey of journeys) {
    for (const page of journey.pages) {
      if (!isHandoffDate(page.handoff)) {
        continue
      }
      const { stampedAt, stampCommit, lastChanged, changed, uncommitted } =
        snapshotHistory(journey, page, snap)
      pages[`${journey.id}/${page.id}`] = {
        on: page.handoff,
        stampedAt,
        stampCommit,
        lastChanged,
        changed,
        uncommitted
      }
    }
  }
  return { generatedAt: new Date().toISOString(), pages, tags: collectTags() }
}

module.exports = {
  REPO_ROOT,
  REPO_URL,
  MANIFEST_FILE,
  LABELS,
  isHandoffDate,
  tagFor,
  LATEST,
  frozenUrlFor,
  datedUrlFor,
  git,
  hasGit,
  findEntry,
  handoffLine,
  tagCommit,
  pageHandoff,
  journeyHandoffs,
  collectHistory,
  refreshHistory
}
