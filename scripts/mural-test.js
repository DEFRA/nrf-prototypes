#!/usr/bin/env node

/**
 * Tries out drawing a journey flow on a Mural board: checks who is signed in
 * and that the board can be read, then places the first two screens of a
 * journey (rendered by the running prototype) with an arrow between them.
 *
 * Usage (with `npm run dev` running and after signing in at
 * http://localhost:3000/mural/sign-in):
 *   node scripts/mural-test.js <mural board URL> [journey] [from-page] [to-page]
 */

require('dotenv').config()
const mural = require('../app/lib/mural/client')

const PROTOTYPE = `http://localhost:${process.env.PORT || 3000}`
const SCREEN_WIDTH = 360
const GAP = 160

// Width and height from a JPEG's start-of-frame marker
function jpegSize(buffer) {
  let offset = 2
  while (offset < buffer.length) {
    const marker = buffer[offset + 1]
    const length = buffer.readUInt16BE(offset + 2)
    if (marker >= 0xc0 && marker <= 0xc3) {
      return {
        height: buffer.readUInt16BE(offset + 5),
        width: buffer.readUInt16BE(offset + 7)
      }
    }
    offset += 2 + length
  }
  throw new Error('Could not read the size of the screenshot')
}

async function screen(journey, pageId) {
  const url = `${PROTOTYPE}/tools/journeys/${journey}/screens/${pageId}.jpg`
  const response = await fetch(url)
  if (!response.ok) {
    throw new Error(`${url} answered ${response.status}`)
  }
  const buffer = Buffer.from(await response.arrayBuffer())
  return { buffer, ...jpegSize(buffer) }
}

const valueOf = (response) => response?.value || response

async function main() {
  const [boardUrl, journey = 'nrf-quote-7-1', fromId, toId] =
    process.argv.slice(2)
  if (!boardUrl) {
    console.error(
      'Usage: node scripts/mural-test.js <mural board URL> [journey] [from-page] [to-page]'
    )
    process.exit(1)
  }
  const muralId = mural.muralIdFromUrl(boardUrl)

  const me = valueOf(await mural.api('GET', '/users/me'))
  console.log(`Signed in as ${me.firstName} ${me.lastName}`)

  const board = valueOf(await mural.api('GET', `/murals/${muralId}`))
  console.log(`Board: "${board.title || '(untitled)'}" (${muralId})`)

  // The journey's first link, unless two pages were named
  const flow = await (
    await fetch(`${PROTOTYPE}/tools/journeys/${journey}/flow.json`)
  ).json()
  const edge = fromId
    ? { fromId, toId }
    : flow.transitions.onPage.find((t) => t.fromId === 'start')

  const widgets = []
  for (const [index, pageId] of [edge.fromId, edge.toId].entries()) {
    const shot = await screen(journey, pageId)
    const height = Math.round((shot.height / shot.width) * SCREEN_WIDTH)
    const image = valueOf(
      await mural.addImage(muralId, shot.buffer, {
        x: index * (SCREEN_WIDTH + GAP),
        y: 0,
        width: SCREEN_WIDTH,
        height,
        border: true,
        showCaption: false
      })
    )
    console.log(`Placed ${pageId} (widget ${image.id})`)
    widgets.push({ ...image, x: index * (SCREEN_WIDTH + GAP), height })
  }

  // From the middle of the first screen's right edge to the second's left.
  // Mural draws the arrowhead at the first point, so the points (and the
  // widgets they hang on) run from the page the arrow leads to back to the
  // page it leaves
  const [from, to] = widgets
  const startX = from.x + SCREEN_WIDTH
  const y = 200
  const arrow = valueOf(
    await mural.api('POST', `/murals/${muralId}/widgets/arrow`, {
      x: startX,
      y,
      width: GAP,
      height: 1,
      points: [
        { x: GAP, y: 0 },
        { x: 0, y: 0 }
      ],
      startRefId: to.id,
      endRefId: from.id,
      arrowType: 'straight',
      style: { strokeColor: '#0B0C0CFF', strokeWidth: 3 }
    })
  )
  console.log(`Drew an arrow (widget ${arrow.id})`)
}

main().catch((error) => {
  console.error(error.message)
  process.exit(1)
})
