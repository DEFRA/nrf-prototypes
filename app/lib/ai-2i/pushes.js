/**
 * AI 2I: reading what was pushed
 *
 * Asks GitHub for the latest `main` and, when copy has changed since last
 * time, reads those pages as pushed. It only fetches: the files being
 * worked on, the branch and GitHub are never touched. What it found is kept
 * in .tmp/ai-2i/pushes.json for /tools/2i/pushes.
 */

const fs = require('fs')
const os = require('os')
const path = require('path')
const { execFileSync } = require('child_process')
const { REPO_ROOT } = require('./copy')
const { check, askClaude } = require('./index')
const { readDecisions, decisionFor } = require('./decisions')

const FOLDER = path.join(REPO_ROOT, '.tmp/ai-2i')
const PUSHES_FILE = path.join(FOLDER, 'pushes.json')
const LOCK_FILE = path.join(FOLDER, 'watch.lock')
const BRANCH = 'origin/main'
const KEEP = 20
// How many times a push is tried before it is kept without Claude's read
// (offline, signed out, or out of usage). At one try every five minutes
// this is about two hours
const TRIES = 24
// A check that has held the lock this long has died
const LOCK_MS = 30 * 60 * 1000

function git(args, options = {}) {
  return execFileSync('git', args, {
    cwd: REPO_ROOT,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
    stdio: ['pipe', 'pipe', 'pipe'],
    // Never wait for a password nobody is there to type
    env: { ...process.env, GIT_TERMINAL_PROMPT: '0' },
    ...options
  })
}

function readState(file = PUSHES_FILE) {
  try {
    return { seen: null, pushes: [], ...JSON.parse(fs.readFileSync(file)) }
  } catch (error) {
    return { seen: null, pushes: [] }
  }
}

function writeState(state, file = PUSHES_FILE) {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  const staging = `${file}.${process.pid}`
  fs.writeFileSync(staging, `${JSON.stringify(state, null, 2)}\n`)
  fs.renameSync(staging, file)
}

const squash = (text) => text.replace(/\s+/g, ' ')

function sourceAt(commit, file) {
  try {
    return git(['show', `${commit}:${file}`])
  } catch (error) {
    // Not there in that commit
    return ''
  }
}

// content/ as it was at a commit, in a folder of its own
function extract(commit) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ai-2i-push-'))
  const archive = git(['archive', '--format=tar', commit, '--', 'content'], {
    encoding: 'buffer'
  })
  execFileSync('tar', ['-x', '-C', dir], { input: archive })
  return dir
}

function isAncestor(commit) {
  try {
    git(['merge-base', '--is-ancestor', commit, BRANCH])
    return true
  } catch (error) {
    return false
  }
}

/**
 * What a push changed: who by, and which copy files
 */
function describe(from, to) {
  const range = `${from}..${to}`
  const commits = git([
    'log',
    '--no-merges',
    '--format=%h%x09%an%x09%s',
    range,
    '--',
    'content/*.md'
  ])
    .split('\n')
    .filter(Boolean)
    .map((line) => {
      const [hash, author, subject] = line.split('\t')
      return { hash, author, subject }
    })
  const files = git(['diff', '--name-only', from, to, '--', 'content/*.md'])
    .split('\n')
    .filter(Boolean)
  return {
    commits,
    files,
    authors: [...new Set(commits.map((commit) => commit.author))]
  }
}

/**
 * Read one push. The findings whose words were not on the page before it
 * are `isNew`: they are what the person pushing wants to hear about
 */
async function readPush(from, to, { claude = true } = {}) {
  const { commits, files, authors } = describe(from, to)
  if (!files.length) {
    return null
  }
  const only = new Set(files)
  const root = extract(to)
  try {
    if (claude) {
      await askClaude({ only, root })
    }
    const result = check({ only, root })
    if (!result.files) {
      // Only older versions or the sign-in mocks changed
      return null
    }
    const before = new Map(
      files.map((file) => [file, squash(sourceAt(from, file))])
    )
    return {
      id: to.slice(0, 12),
      from,
      to,
      at: new Date().toISOString(),
      authors,
      commits,
      files: result.files,
      claude,
      findings: result.open.map((finding) => ({
        ...finding,
        isNew: !(before.get(finding.file) || '').includes(squash(finding.quote))
      }))
    }
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
  }
}

function takeLock() {
  fs.mkdirSync(FOLDER, { recursive: true })
  try {
    if (Date.now() - fs.statSync(LOCK_FILE).mtimeMs > LOCK_MS) {
      fs.rmSync(LOCK_FILE, { force: true })
    }
  } catch (error) {}
  try {
    fs.writeFileSync(LOCK_FILE, String(process.pid), { flag: 'wx' })
    return true
  } catch (error) {
    return false
  }
}

/**
 * Look for a push since last time and read it. Resolves with
 * { status, push?, error? }. The first look only notes where `main` is.
 */
async function checkForPush() {
  if (!takeLock()) {
    return { status: 'busy' }
  }
  try {
    try {
      git(['fetch', '--quiet', 'origin', 'main'], { timeout: 60 * 1000 })
    } catch (error) {
      return { status: 'offline', error: 'Could not reach GitHub' }
    }
    const head = git(['rev-parse', BRANCH]).trim()
    const state = readState()
    state.checkedAt = new Date().toISOString()
    if (state.seen === head) {
      writeState(state)
      return { status: 'nothing-new' }
    }
    if (!state.seen || !isAncestor(state.seen)) {
      writeState({ ...state, seen: head, tries: 0 })
      return { status: 'started' }
    }
    const tries = state.tries || 0
    let push
    let failure = null
    try {
      push = await readPush(state.seen, head)
    } catch (error) {
      failure = error.message
      if (tries + 1 < TRIES) {
        writeState({ ...state, tries: tries + 1, failure })
        return { status: 'failed', error: failure, firstTime: tries === 0 }
      }
      push = await readPush(state.seen, head, { claude: false })
    }
    const pushes = push ? [push, ...state.pushes].slice(0, KEEP) : state.pushes
    writeState({ ...state, pushes, seen: head, tries: 0, failure })
    return push ? { status: 'read', push } : { status: 'no-copy' }
  } finally {
    fs.rmSync(LOCK_FILE, { force: true })
  }
}

/**
 * The pushes read so far, newest first, with the findings that still
 * stand: the words are still on `main` and nobody has left them as they are
 */
function recentPushes() {
  const { pushes, checkedAt, failure } = readState()
  const decisions = readDecisions()
  const now = new Map()
  const stands = (finding) => {
    if (!now.has(finding.file)) {
      now.set(finding.file, squash(sourceAt(BRANCH, finding.file)))
    }
    return (
      now.get(finding.file).includes(squash(finding.quote)) &&
      !decisionFor(finding, decisions)
    )
  }
  return {
    checkedAt: checkedAt || null,
    failure: failure || null,
    pushes: pushes.map((push) => ({
      ...push,
      raised: push.findings.length,
      findings: push.findings.filter(stands)
    }))
  }
}

module.exports = {
  PUSHES_FILE,
  checkForPush,
  readPush,
  recentPushes,
  readState
}
