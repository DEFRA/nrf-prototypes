const { test, expect } = require('@playwright/test')
const fs = require('fs')
const os = require('os')
const path = require('path')
const FileStore = require('../../app/lib/session-store')

/**
 * The session file store (app/lib/session-store.js). Requests for one
 * session overlap: a slow asset with a query string (MapLibre's worker,
 * `?v=6.14.0`) saves the session it read before the user pressed Continue,
 * and must not write back over the answer saved meanwhile.
 */

function storeIn(dir) {
  const store = new FileStore({ path: dir })
  const promised = (call) =>
    new Promise((resolve, reject) => {
      call((error, value) => (error ? reject(error) : resolve(value)))
    })
  return {
    get: (id) => promised((done) => store.get(id, done)),
    set: (id, session) => promised((done) => store.set(id, session, done)),
    file: (id) =>
      JSON.parse(fs.readFileSync(path.join(dir, `${id}.json`), 'utf8'))
  }
}

const cookie = () => ({
  originalMaxAge: 60000,
  expires: new Date(Date.now() + 60000).toISOString()
})

test.describe('session store', () => {
  let dir
  let store

  test.beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nrf-sessions-'))
    store = storeIn(dir)
  })

  test.afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true })
  })

  test('a slow asset request keeps the answer saved while it loaded', async () => {
    await store.set('one', {
      cookie: cookie(),
      data: { officer: 'Officer', stale: 'yes' }
    })
    const asset = await store.get('one')
    const page = await store.get('one')
    page.data.decisionRecord = 'NRL-100903'
    delete page.data.stale
    await store.set('one', page)
    asset.data.v = '6.14.0'
    await store.set('one', asset)

    const now = await store.get('one')
    expect(now.data.decisionRecord).toBe('NRL-100903')
    expect(now.data).not.toHaveProperty('stale')
    expect(now.data.v).toBe('6.14.0')
    expect(now.data.officer).toBe('Officer')
  })

  test('saves that overlap keep both changes', async () => {
    await store.set('two', { cookie: cookie(), data: {} })
    const first = await store.get('two')
    const second = await store.get('two')
    first.data.one = 1
    second.data.two = 2
    await Promise.all([store.set('two', first), store.set('two', second)])

    const now = await store.get('two')
    expect(now.data).toEqual({ one: 1, two: 2 })
  })

  test('the file holds no load token and keeps strings encoded', async () => {
    const expires = cookie().expires
    await store.set('three', {
      cookie: { originalMaxAge: 60000, expires },
      data: {}
    })
    const loaded = await store.get('three')
    loaded.data.name = 'Ada'
    await store.set('three', loaded)

    const file = store.file('three')
    expect(Object.keys(file)).not.toContain('_loadToken')
    expect(Buffer.from(file.data.name, 'base64').toString()).toBe('Ada')
    expect(Buffer.from(file.cookie.expires, 'base64').toString()).toBe(expires)
  })
})
