/**
 * AI 2I: telling a Slack channel what a push brought
 *
 * Uses an incoming webhook: a private link that posts to one channel, kept
 * in .env as AI_2I_SLACK_WEBHOOK. Without it nothing is sent.
 */

const { toIssues } = require('./issues')

const PUBLIC_BASE_URL =
  process.env.PUBLIC_BASE_URL ||
  'https://nrf-prototypes.ext-test.cdp.defra.gov.uk'
// The rest are at /tools/2i/pushes, so a big push is not a wall of text
const MOST = 10

// The three characters Slack reads as its own, so copy cannot make a link
// or notify the whole channel
const plain = (text) =>
  String(text)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')

function issueText(issue) {
  const label = issue.level === 'fix' ? 'Fix' : 'Consider'
  const suggested = issue.suggestion
    ? `\nSuggestion: “${plain(issue.suggestion)}”`
    : ''
  const places = issue.places
    .map(({ name, href }) =>
      href
        ? `<${plain(PUBLIC_BASE_URL + href)}|${plain(name).replace(/\|/g, '/')}>`
        : plain(name)
    )
    .join(', ')
  return `*${label}:* “${plain(issue.quote)}”\n${plain(issue.message)}${suggested}\n${places}`
}

/**
 * The message for a push, or null when it brought nothing to look at
 */
function slackMessage(push) {
  const issues = toIssues(push.findings.filter((finding) => finding.isNew))
  if (!issues.length) {
    return null
  }
  const who = plain(push.authors.join(' and ') || 'Someone')
  const things = issues.length === 1 ? 'new thing' : 'new things'
  const more = issues.length - MOST
  return {
    text: [
      `*AI 2I: ${who} pushed copy, ${issues.length} ${things} to look at*`,
      ...issues.slice(0, MOST).map(issueText),
      ...(more > 0 ? [`And ${more} more.`] : [])
    ].join('\n\n'),
    unfurl_links: false
  }
}

const webhook = () => (process.env.AI_2I_SLACK_WEBHOOK || '').trim()

/**
 * Post to the channel. Errors never include the link: whoever has it can
 * post there
 */
async function postToSlack(message, url = webhook()) {
  if (!url.startsWith('https://hooks.slack.com/')) {
    throw new Error(
      'AI_2I_SLACK_WEBHOOK should start with https://hooks.slack.com/'
    )
  }
  let response
  try {
    response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(message),
      signal: AbortSignal.timeout(20 * 1000)
    })
  } catch (error) {
    throw new Error('Could not reach Slack')
  }
  if (!response.ok) {
    throw new Error(`Slack said no: ${response.status}`)
  }
}

module.exports = {
  hasSlack: () => Boolean(webhook()),
  slackMessage,
  postToSlack
}
