#!/usr/bin/env node
/**
 * AI 2I after a push, on this Mac.
 *
 *   npm run 2i:watch -- on       check GitHub every 5 minutes, from now on
 *   npm run 2i:watch -- off      stop
 *   npm run 2i:watch -- status   is it on, and when did it last look
 *   npm run 2i:watch -- now      look once
 *
 * `on` adds a launchd job for this user, so it starts again after a
 * restart, and one missed while the Mac slept runs when it wakes. Claude
 * runs with the account signed in here. See docs/ai-2i.md.
 */

const fs = require('fs')
const os = require('os')
const path = require('path')
const { execFileSync } = require('child_process')
const { REPO_ROOT } = require('../app/lib/ai-2i/copy')
const { checkForPush, readState } = require('../app/lib/ai-2i/pushes')

const LABEL = 'nrf-prototypes.ai-2i'
const PLIST = path.join(os.homedir(), 'Library/LaunchAgents', `${LABEL}.plist`)
const LOG = path.join(REPO_ROOT, '.tmp/ai-2i/watch.log')
const EVERY_SECONDS = 5 * 60
const DOMAIN = `gui/${process.getuid ? process.getuid() : ''}`

const xml = (text) =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

function plist() {
  const strings = (list) =>
    list.map((item) => `    <string>${xml(item)}</string>`).join('\n')
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>${LABEL}</string>
  <key>ProgramArguments</key>
  <array>
${strings([process.execPath, __filename, 'now'])}
  </array>
  <key>WorkingDirectory</key>
  <string>${xml(REPO_ROOT)}</string>
  <key>EnvironmentVariables</key>
  <dict>
    <key>PATH</key>
    <string>${xml(process.env.PATH)}</string>
  </dict>
  <key>StartInterval</key>
  <integer>${EVERY_SECONDS}</integer>
  <key>RunAtLoad</key>
  <true/>
  <key>ProcessType</key>
  <string>Background</string>
  <key>StandardOutPath</key>
  <string>${xml(LOG)}</string>
  <key>StandardErrorPath</key>
  <string>${xml(LOG)}</string>
</dict>
</plist>
`
}

function launchctl(...args) {
  try {
    execFileSync('launchctl', args, { stdio: 'ignore' })
    return true
  } catch (error) {
    return false
  }
}

const isOn = () => launchctl('print', `${DOMAIN}/${LABEL}`)

// The words go in as arguments, never as part of the script
function notify(title, message) {
  if (process.platform !== 'darwin') {
    return
  }
  try {
    execFileSync('osascript', [
      '-e',
      'on run argv',
      '-e',
      'display notification (item 2 of argv) with title (item 1 of argv)',
      '-e',
      'end run',
      title,
      message
    ])
  } catch (error) {}
}

const count = (n, one, many) => `${n} ${n === 1 ? one : many}`

function on() {
  if (process.platform !== 'darwin') {
    throw new Error('The watcher needs a Mac')
  }
  fs.mkdirSync(path.dirname(PLIST), { recursive: true })
  fs.mkdirSync(path.dirname(LOG), { recursive: true })
  launchctl('bootout', `${DOMAIN}/${LABEL}`)
  fs.writeFileSync(PLIST, plist())
  if (!launchctl('bootstrap', DOMAIN, PLIST)) {
    throw new Error(`Could not start it. The job is at ${PLIST}`)
  }
  console.log('On. Checking GitHub every 5 minutes, and after a restart.')
  console.log('What it finds: http://localhost:3000/tools/2i/pushes')
  console.log('To stop: npm run 2i:watch -- off')
}

function off() {
  launchctl('bootout', `${DOMAIN}/${LABEL}`)
  fs.rmSync(PLIST, { force: true })
  console.log('Off.')
}

function status() {
  const { checkedAt, failure } = readState()
  console.log(isOn() ? 'On' : 'Off')
  console.log(
    checkedAt
      ? `Last looked: ${new Date(checkedAt).toLocaleString('en-GB')}`
      : 'It has not looked yet'
  )
  if (failure) {
    console.log(`Last problem: ${failure}`)
  }
}

async function now() {
  const { status, push, error, firstTime } = await checkForPush()
  const says = {
    busy: 'Another check is running',
    offline: error,
    'nothing-new': 'Nothing new on main',
    started: 'Ready. The next push will be read',
    'no-copy': 'A push with no copy to read',
    failed: error
  }
  if (status === 'failed' && firstTime) {
    notify('AI 2I could not read a push', `${error}. It will keep trying.`)
  }
  if (!push) {
    // The 5-minute job stays quiet when nothing is new, so its log is
    // readable. Anyone else asking gets an answer
    const isJob = process.env.XPC_SERVICE_NAME === LABEL
    if (status !== 'nothing-new' || !isJob) {
      console.log(`${new Date().toISOString()} ${says[status]}`)
    }
    return
  }
  const fresh = push.findings.filter((finding) => finding.isNew).length
  const who = push.authors.join(' and ') || 'Someone'
  const summary = `${count(push.files, 'page', 'pages')} read, ${count(fresh, 'new thing', 'new things')} to look at`
  console.log(`${push.at} ${who} pushed: ${summary}`)
  notify(`AI 2I: ${who} pushed copy`, summary)
}

const commands = { on, off, status, now }
const command = commands[process.argv[2] || 'status']
if (!command) {
  console.error('Use on, off, status or now')
  process.exit(1)
}
Promise.resolve()
  .then(command)
  .catch((error) => {
    console.error(error.message)
    process.exit(1)
  })
