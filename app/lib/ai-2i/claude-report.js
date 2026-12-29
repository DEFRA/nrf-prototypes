/**
 * AI 2I: what Claude last said about each page
 *
 * Kept on this machine in .tmp/ai-2i/claude-read.json, with a fingerprint
 * of each page as it was read, so only pages that have changed are read
 * again. Nothing needs marking as fixed: a finding is shown while its words
 * are still on the page.
 */

const fs = require('fs')
const path = require('path')
const { createHash } = require('crypto')
const { REPO_ROOT } = require('./copy')
const { claudeRead, lineOf } = require('./claude-read')

const REPORT_FILE = path.join(REPO_ROOT, '.tmp/ai-2i/claude-read.json')

const fingerprint = (source) =>
  createHash('sha256').update(source).digest('hex')

function readReport(file = REPORT_FILE) {
  try {
    const report = JSON.parse(fs.readFileSync(file, 'utf8'))
    return { pages: {}, ...report }
  } catch (error) {
    return { pages: {} }
  }
}

function writeReport(report, file = REPORT_FILE) {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  const staging = `${file}.${process.pid}`
  fs.writeFileSync(staging, `${JSON.stringify(report, null, 2)}\n`)
  fs.renameSync(staging, file)
}

const isUnread = (entry, report) => {
  const page = report.pages[entry.file]
  return !page || page.fingerprint !== fingerprint(entry.source)
}

/**
 * Claude's findings still on the pages in `entries`, at the line they are
 * on now, leaving out any the house checks also raise
 */
function currentFindings(entries, houseFindings, report = readReport()) {
  const overlaps = (finding) =>
    houseFindings.some(
      ({ file, quote }) =>
        file === finding.file &&
        (quote.includes(finding.quote) || finding.quote.includes(quote))
    )
  return entries.flatMap((entry) => {
    const page = report.pages[entry.file]
    return ((page && page.findings) || []).flatMap((finding) => {
      const line = lineOf(entry, finding.quote)
      return line && !overlaps(finding) ? [{ ...finding, line }] : []
    })
  })
}

/**
 * Have Claude read `entries` and add what it finds to the report. Each
 * page's earlier findings are replaced
 */
async function readAndSave(entries, options, file = REPORT_FILE) {
  const result = await claudeRead(entries, options)
  // Read again now: another check may have finished in the meantime
  const report = readReport(file)
  const at = new Date().toISOString()
  for (const entry of entries) {
    report.pages[entry.file] = {
      fingerprint: fingerprint(entry.source),
      at,
      findings: result.findings.filter((finding) => finding.file === entry.file)
    }
  }
  report.at = at
  report.model = result.model
  writeReport(report, file)
  return result
}

module.exports = {
  REPORT_FILE,
  readReport,
  writeReport,
  isUnread,
  currentFindings,
  readAndSave
}
