//
// A thin client for Mural's public REST API, used to draw journey flows on a
// Mural board (scripts/mural-flow.js, scripts/mural-test.js). Local only: the
// app registered in Mural (MURAL_CLIENT_ID + MURAL_CLIENT_SECRET in .env)
// signs in through app/routes/mural.js, which keeps the tokens in
// .tmp/mural-tokens.json.
// Access tokens last 15 minutes; api() swaps the refresh token for a new
// one when Mural says the old one has expired.
//
// https://developers.mural.co/public/docs/oauth
//

const fs = require('fs')
const path = require('path')

const API_BASE = 'https://app.mural.co/api/public/v1'
const AUTHORIZE_URL = `${API_BASE}/authorization/oauth2/`
const TOKEN_URL = `${API_BASE}/authorization/oauth2/token`
const TOKEN_FILE = path.join(__dirname, '../../../.tmp/mural-tokens.json')

// Only what drawing a flow needs: read and write the board, and see who
// signed in. These must match the scopes ticked on the Mural app
const SCOPES = ['murals:read', 'murals:write', 'identity:read']

function credentials() {
  const clientId = process.env.MURAL_CLIENT_ID
  const clientSecret = process.env.MURAL_CLIENT_SECRET
  if (!clientId || !clientSecret) {
    return null
  }
  return { clientId, clientSecret }
}

function authorizeUrl(redirectUri, state) {
  const params = new URLSearchParams({
    client_id: credentials().clientId,
    redirect_uri: redirectUri,
    scope: SCOPES.join(' '),
    response_type: 'code',
    state
  })
  return `${AUTHORIZE_URL}?${params}`
}

async function requestToken(fields) {
  const { clientId, clientSecret } = credentials()
  const response = await fetch(TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      ...fields
    })
  })
  const body = await response.json().catch(() => ({}))
  if (!response.ok) {
    throw new Error(
      `Mural token request failed (${response.status}): ${JSON.stringify(body)}`
    )
  }
  const tokens = {
    accessToken: body.access_token,
    refreshToken: body.refresh_token || fields.refresh_token,
    expiresAt: Date.now() + (body.expires_in || 900) * 1000
  }
  fs.mkdirSync(path.dirname(TOKEN_FILE), { recursive: true })
  fs.writeFileSync(TOKEN_FILE, JSON.stringify(tokens, null, 2), {
    mode: 0o600
  })
  return tokens
}

function exchangeCode(code, redirectUri) {
  return requestToken({
    code,
    redirect_uri: redirectUri,
    grant_type: 'authorization_code'
  })
}

function readTokens() {
  if (!fs.existsSync(TOKEN_FILE)) {
    throw new Error(
      'Not signed in to Mural. Open http://localhost:3000/mural/sign-in first'
    )
  }
  return JSON.parse(fs.readFileSync(TOKEN_FILE, 'utf8'))
}

async function freshTokens() {
  const tokens = readTokens()
  // A minute's grace so a token never expires part way through a request
  if (tokens.expiresAt - Date.now() > 60 * 1000) {
    return tokens
  }
  return requestToken({
    refresh_token: tokens.refreshToken,
    grant_type: 'refresh_token'
  })
}

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

async function api(method, apiPath, body, attempt = 1) {
  const { accessToken } = await freshTokens()
  const response = await fetch(`${API_BASE}${apiPath}`, {
    method,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      Accept: 'application/json',
      ...(body ? { 'Content-Type': 'application/json' } : {})
    },
    body: body ? JSON.stringify(body) : undefined
  })
  // Drawing a whole journey can run into Mural's rate limit: wait as long as
  // it asks (or a little longer each time) and try again
  if (response.status === 429 && attempt <= 5) {
    const retryAfter = Number(response.headers.get('retry-after'))
    await wait((retryAfter || attempt * 5) * 1000)
    return api(method, apiPath, body, attempt + 1)
  }
  const text = await response.text()
  const json = text ? JSON.parse(text) : null
  if (!response.ok) {
    throw new Error(
      `Mural ${method} ${apiPath} failed (${response.status}): ${text}`
    )
  }
  // Mural wraps most answers in { value: … }; lists that run to more than
  // one page add a `next` token, so keep those whole
  const wrapped = json && Object.keys(json).length === 1 && 'value' in json
  return wrapped ? json.value : json
}

// Uploads a JPG or PNG to the board's asset store and places it as an image
// widget. Mural hands back a one-time Azure blob URL to PUT the file to
async function addImage(muralId, buffer, { extension = 'jpg', ...widget }) {
  const asset = await api('POST', `/murals/${muralId}/assets`, {
    fileExtension: extension
  })
  const upload = await fetch(asset.url, {
    method: 'PUT',
    headers: asset.headers || { 'x-ms-blob-type': 'BlockBlob' },
    body: buffer
  })
  if (!upload.ok) {
    throw new Error(`Uploading the image to Mural failed (${upload.status})`)
  }
  return api('POST', `/murals/${muralId}/widgets/image`, {
    name: asset.name,
    ...widget
  })
}

// https://app.mural.co/t/<workspace>/m/<workspace>/<number>/<hash> → the API's
// mural id, "<workspace>.<number>"
function muralIdFromUrl(url) {
  const match = String(url).match(/\/m\/([^/]+)\/(\d+)/)
  if (!match) {
    throw new Error(`Not a Mural board URL: ${url}`)
  }
  return `${match[1]}.${match[2]}`
}

module.exports = {
  credentials,
  authorizeUrl,
  exchangeCode,
  api,
  addImage,
  muralIdFromUrl
}
