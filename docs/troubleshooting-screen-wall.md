# Troubleshooting: the screen wall stops loading

What to try when the screen wall (`/tools/journeys/<id>`) loads the first few
cards and then keeps spinning, on one machine but not another.

## How the wall loads its cards

`app/assets/javascripts/tools/screen-wall.js` (`fillQueue`, `pumpFill`,
`fillFrame`) fills the cards **one at a time**, and only as they scroll into
view. Each card fetches its page (`?preview=1&embed=1`) and paints it into
the iframe with `srcdoc`.

The fetch has **no timeout**. If one request never finishes, every card
after it waits forever, so the wall shows a few cards and then spins.

The fix in `200dfe2` (handoff tags no longer stall the server) stopped the
server freezing while it asked git questions. It did not change this queue.

## Things to try, in order

### 1. Make sure the server is really running the new code

Before `200dfe2`, pressing Ctrl+C left the old server running on its port.
If someone pulled, pressed Ctrl+C and restarted, the old process may still be
holding the port and serving the old code.

```bash
lsof -i :3000 -i :2950       # anything listed before the server starts is a leftover
pkill -f govuk-prototype-kit # or kill the listed PIDs
git log -1 --oneline         # should be at or after 200dfe2
npm install                  # in case dependencies changed
npm run dev
```

### 2. Open the wall without the live-reload layer

The kit runs the app itself on **port 2950** (its port minus 50, see
`node_modules/govuk-prototype-kit/listen-on-port.js`). Browser-sync runs on
3000 in front of it and adds its live-reload script to every HTML page,
including each card's preview.

Open `http://localhost:2950/tools/journeys/<id>` instead of `:3000`.

- **If the wall loads fully on 2950**, the problem is browser-sync's
  connections. Each card opens one for live reload. When websockets are
  blocked (a managed-laptop security agent such as Zscaler or Netskope, a
  browser extension, or a different browser), they fall back to long-lived
  HTTP requests. Chrome allows only 6 connections to one host, so after about
  5 cards everything else queues. That matches "first few, then spins". As a
  workaround, use 2950 (it works normally, just without live reload).
- **If it also hangs on 2950**, go to step 3.

### 3. Look for requests stuck on "Pending" in DevTools

Open DevTools, go to the Network tab and reload the wall.

- **Lots of pending `/browser-sync/socket.io/...transport=polling`
  requests**: it's the connection limit from step 2.
- **One page URL stuck**: that page is hanging on the server. Watch the
  terminal for errors when the wall stalls. Check `.env` too: with
  `IMPACT_ASSESSOR_*` or `NRF_BACKEND_*` values set and no VPN, calls to
  those services can hang.

### 4. Quick checks

- Try an incognito window (no extensions).
- Try a different browser.
- Try `127.0.0.1` in place of `localhost`.

## Possible code fixes

Once the cause is known:

- **Give each card a timeout** (say 15 seconds, with `AbortController`) so
  one stuck card no longer blocks the rest. Worth doing whatever the cause.
- **Load the previews without the browser-sync script**, so the wall stops
  opening a live-reload connection per card.
- **Stop loading each card twice.** `fillFrame` sets the iframe's `src`
  (which loads the page) and also fetches the same page for `srcdoc`.
