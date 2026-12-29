/**
 * Asking Claude a question from the prototype's own tools
 *
 * Runs the `claude` command with the account signed in on this machine. It
 * is given the text and nothing else: no tools, no project settings and an
 * empty folder to run in, so whatever the text says it can only answer. The
 * answer has the shape `schema` describes.
 */

const fs = require('fs')
const os = require('os')
const path = require('path')
const { spawn } = require('child_process')

const MODEL = process.env.AI_2I_MODEL || 'opus'
const TIMEOUT_MS = 10 * 60 * 1000

function askClaude({ system, schema, prompt }) {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'claude-'))
  // Not a session inside a session, when run from Claude Code
  const env = { ...process.env }
  delete env.CLAUDECODE
  delete env.CLAUDE_CODE_ENTRYPOINT
  return new Promise((resolve, reject) => {
    const child = spawn(
      'claude',
      [
        '-p',
        '--model',
        MODEL,
        '--tools',
        '',
        '--strict-mcp-config',
        '--setting-sources',
        '',
        '--no-session-persistence',
        '--output-format',
        'json',
        '--json-schema',
        JSON.stringify(schema),
        '--system-prompt',
        system
      ],
      { cwd, env, timeout: TIMEOUT_MS }
    )
    let out = ''
    let err = ''
    child.stdout.on('data', (chunk) => (out += chunk))
    child.stderr.on('data', (chunk) => (err += chunk))
    child.stdin.on('error', () => {})
    child.on('error', (error) =>
      reject(
        error.code === 'ENOENT'
          ? new Error('Claude Code is not installed on this machine')
          : error
      )
    )
    child.on('close', (code) => {
      fs.rmSync(cwd, { recursive: true, force: true })
      let answer = null
      try {
        answer = JSON.parse(out)
      } catch (error) {}
      if (code !== 0 || !answer || answer.is_error) {
        const why = (answer && answer.result) || err.trim() || `exit ${code}`
        reject(new Error(`Claude could not answer: ${why}`))
        return
      }
      if (!answer.structured_output) {
        reject(new Error('Claude answered in the wrong shape'))
        return
      }
      resolve(answer.structured_output)
    })
    child.stdin.end(prompt)
  })
}

module.exports = { askClaude, MODEL }
