//
// Signs in to Mural so the scripts can draw journey flows on a board (see
// app/lib/mural/client.js). Local only: without MURAL_CLIENT_ID and
// MURAL_CLIENT_SECRET in .env, as on the hosted prototype, both pages 404.
// The Mural app's redirect URL is http://localhost:3000/mural/callback.
//

const crypto = require('crypto')
const govukPrototypeKit = require('govuk-prototype-kit')
const router = govukPrototypeKit.requests.setupRouter()

const mural = require('../lib/mural/client')

const CALLBACK_PATH = '/mural/callback'

// The kit serves the app on an internal port behind browser-sync, so the
// request's host is not the one the browser (and Mural's redirect) uses
function redirectUri() {
  return `http://localhost:${process.env.PORT || 3000}${CALLBACK_PATH}`
}

router.get('/mural/sign-in', (req, res) => {
  if (!mural.credentials()) {
    res.status(404).type('text/plain').send('Mural is not set up')
    return
  }
  const state = crypto.randomBytes(16).toString('hex')
  req.session.muralState = state
  const url = mural.authorizeUrl(redirectUri(), state)
  // ?link signs in as an account that lives on another machine (the Defra
  // one, on the remote desktop): open the link there, then paste the
  // localhost address it fails to load back into this browser
  if (req.query.link !== undefined) {
    res
      .type('text/plain')
      .send(
        `Open this link in the browser signed in to the Mural account you want:\n\n${url}\n\n` +
          'After you approve, that browser goes to a localhost:3000/mural/callback address it cannot load. ' +
          'Copy that whole address and paste it into this browser within a few minutes.'
      )
    return
  }
  res.redirect(url)
})

router.get(CALLBACK_PATH, async (req, res) => {
  if (!mural.credentials()) {
    res.status(404).type('text/plain').send('Mural is not set up')
    return
  }
  if (req.query.error) {
    res
      .status(400)
      .type('text/plain')
      .send(
        `Mural said no: ${req.query.error} ${req.query.error_description || ''}`
      )
    return
  }
  if (!req.query.state || req.query.state !== req.session.muralState) {
    res
      .status(400)
      .type('text/plain')
      .send('Sign-in state did not match; try again')
    return
  }
  delete req.session.muralState
  try {
    await mural.exchangeCode(String(req.query.code), redirectUri())
    const me = await mural.api('GET', '/users/me')
    const who = me.value || me
    res
      .type('text/plain')
      .send(
        `Signed in to Mural as ${who.firstName} ${who.lastName} (${who.email}). You can close this tab.`
      )
  } catch (error) {
    res.status(500).type('text/plain').send(error.message)
  }
})

module.exports = router
