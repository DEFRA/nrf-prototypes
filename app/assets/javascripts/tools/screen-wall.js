// Zoom, export and copy-link controls for the journey screen wall
// (/tools/journeys/<journey>)
;(function () {
  const slider = document.getElementById('wall-scale')
  const label = document.getElementById('wall-scale-value')
  const wall = document.getElementById('screen-wall')
  if (!slider || !wall) {
    return
  }

  const STORAGE_KEY = 'journey-tools-wall-scale'

  function apply(value) {
    const scale = parseFloat(value)
    wall.querySelectorAll('.wall-card').forEach(function (card) {
      card.style.setProperty('--wall-scale', scale)
    })
    if (label) {
      label.textContent = Math.round(scale * 100) + '%'
    }
  }

  let initial = slider.value
  try {
    const saved = window.localStorage.getItem(STORAGE_KEY)
    if (saved) {
      initial = saved
      slider.value = saved
    }
  } catch (error) {
    // localStorage unavailable; use the default
  }
  apply(initial)

  slider.addEventListener('input', function () {
    apply(slider.value)
    try {
      window.localStorage.setItem(STORAGE_KEY, slider.value)
    } catch (error) {
      // ignore
    }
  })

  // The export drives a headless browser server-side, so hold the button
  // while the zip is being built to stop a double click launching two
  const exportButton = document.getElementById('wall-export')
  if (exportButton) {
    const idleText = exportButton.textContent
    const busyText = exportButton.getAttribute('data-busy-text') || idleText
    const BUSY_MS = 30000
    exportButton.addEventListener('click', function (event) {
      if (exportButton.getAttribute('aria-disabled') === 'true') {
        event.preventDefault()
        return
      }
      exportButton.textContent = busyText
      exportButton.setAttribute('aria-disabled', 'true')
      exportButton.classList.add('govuk-button--disabled')
      window.setTimeout(function () {
        exportButton.textContent = idleText
        exportButton.removeAttribute('aria-disabled')
        exportButton.classList.remove('govuk-button--disabled')
      }, BUSY_MS)
    })
  }

  // Copy the published URL of a screen to the clipboard, with a moment of
  // feedback on the button. Falls back to execCommand for plain-http hosts,
  // where navigator.clipboard is unavailable.
  function writeClipboard(text) {
    if (navigator.clipboard && window.isSecureContext) {
      return navigator.clipboard.writeText(text)
    }
    return new Promise(function (resolve, reject) {
      const area = document.createElement('textarea')
      area.value = text
      area.setAttribute('readonly', '')
      area.style.position = 'fixed'
      area.style.left = '-9999px'
      document.body.appendChild(area)
      area.select()
      let copied = false
      try {
        copied = document.execCommand('copy')
      } catch (error) {
        copied = false
      }
      document.body.removeChild(area)
      if (copied) {
        resolve()
      } else {
        reject(new Error('Copy failed'))
      }
    })
  }

  const FEEDBACK_MS = 1500
  const STATES = [
    'wall-card__copy--busy',
    'wall-card__copy--copied',
    'wall-card__copy--failed'
  ]

  // A moment of feedback on a card button: the state colours it and the
  // text appears in the tooltip beside it, then both clear. Pass no
  // duration to hold the state until the next call (for "Exporting…")
  function feedback(button, state, text, idleTitle, duration) {
    window.clearTimeout(button.feedbackTimer)
    button.classList.remove.apply(button.classList, STATES)
    button.classList.add('wall-card__copy--' + state)
    button.setAttribute('data-feedback', text)
    button.setAttribute('title', text)
    if (duration) {
      button.feedbackTimer = window.setTimeout(function () {
        button.classList.remove('wall-card__copy--' + state)
        button.setAttribute('data-feedback', '')
        button.setAttribute('title', idleTitle)
      }, duration)
    }
  }

  function copyLink(button) {
    const url = button.getAttribute('data-copy-url')
    if (!url) {
      return
    }
    writeClipboard(url).then(
      function () {
        feedback(button, 'copied', 'Copied', 'Copy link', FEEDBACK_MS)
      },
      function () {
        feedback(button, 'failed', 'Copy failed', 'Copy link', FEEDBACK_MS)
      }
    )
  }

  // Export one screen as a JPG. The server drives a headless browser, so
  // this takes a few seconds: fetch the file so the button can say so,
  // then hand it to the browser as a download
  function exportScreen(button) {
    if (button.classList.contains('wall-card__copy--busy')) {
      return
    }
    const idleTitle = 'Export screen as JPG'
    feedback(button, 'busy', 'Exporting…', idleTitle)
    window
      .fetch(withStamp(button))
      .then(function (response) {
        if (!response.ok) {
          return response.text().then(function (text) {
            throw new Error(text || response.statusText)
          })
        }
        return response.blob()
      })
      .then(function (blob) {
        const objectUrl = window.URL.createObjectURL(blob)
        const link = document.createElement('a')
        link.href = objectUrl
        link.download = button.getAttribute('download') || fileName(button.href)
        document.body.appendChild(link)
        link.click()
        document.body.removeChild(link)
        window.setTimeout(function () {
          window.URL.revokeObjectURL(objectUrl)
        }, 1000)
        feedback(button, 'copied', 'Exported', idleTitle, FEEDBACK_MS)
      })
      .catch(function (error) {
        feedback(button, 'failed', 'Export failed', idleTitle, FEEDBACK_MS * 2)
        // Hovering the button says why, such as Chromium not installed
        button.setAttribute('title', 'Export failed: ' + error.message)
        window.console.error('Screen export failed', error)
      })
  }

  // The card's "Stamp with today's date" box adds ?stamp=1 to the export
  function withStamp(button) {
    const box = button
      .closest('.wall-card__actions')
      .querySelector('.wall-card__stamp input')
    if (!box || !box.checked) {
      return button.href
    }
    const url = new URL(button.href, window.location.href)
    url.searchParams.set('stamp', '1')
    return url.toString()
  }

  // The route names the file in Content-Disposition, but a download from
  // a blob URL needs a name of its own: use the journey, page, copy variant
  // (page~b, as the file is named) and preview variant
  function fileName(href) {
    const url = new URL(href, window.location.href)
    const parts = url.pathname.split('/')
    const journey = parts[parts.length - 3]
    const page = parts[parts.length - 1].replace(/\.jpg$/, '')
    const copy = url.searchParams.get('copy')
    const variant = url.searchParams.get('variant')
    const error = url.searchParams.get('error') === '1'
    const handoff = url.searchParams.get('handoff') === '1'
    return (
      [
        journey,
        copy ? page + '~' + copy : page,
        variant,
        error ? 'error' : '',
        handoff ? 'handoff' : ''
      ]
        .filter(Boolean)
        .join('-') + '.jpg'
    )
  }

  function withEmbed(url) {
    if (!url) {
      return url
    }
    if (/[?&]embed=1(?:&|$)/.test(url)) {
      return url
    }
    return url + (url.indexOf('?') >= 0 ? '&' : '?') + 'embed=1'
  }

  function withBase(html) {
    const base = '<base href="' + window.location.origin + '/">'
    const start = html.toLowerCase().indexOf('<head')
    const end = start === -1 ? -1 : html.indexOf('>', start)
    if (end === -1) {
      return base + html
    }
    return html.slice(0, end + 1) + base + html.slice(end + 1)
  }

  // Cursor's browser blocks nested localhost documents (chrome-error).
  // Fetch the preview as HTML and paint it with srcdoc. One card at a
  // time, and only those in view, so the kit does not OOM.
  const fillQueue = []
  let filling = false

  function pumpFill() {
    if (filling) {
      return
    }
    const job = fillQueue.shift()
    if (!job) {
      return
    }
    // A card the menu has already switched to another view is filled (or
    // filling) with that view: loading the queued one would undo the choice
    if (job.frame.fillToken) {
      pumpFill()
      return
    }
    filling = true
    fillFrame(job.frame, job.url, function () {
      filling = false
      pumpFill()
    })
  }

  function enqueueFill(frame, url) {
    fillQueue.push({ frame: frame, url: url })
    pumpFill()
  }

  // The longest one card may hold up the queue: a request that never
  // finishes would otherwise leave every card after it spinning
  const FILL_TIMEOUT_MS = 15000

  // Load the page in the iframe itself. Only a fallback: on :3000 the
  // page then carries browser-sync's live-reload script, and every card
  // with one holds a connection open (the browser allows only six to one
  // host). The fetch below gets the page without it.
  function loadDirectly(frame, src) {
    frame.removeAttribute('srcdoc')
    frame.setAttribute('src', src)
  }

  // A page with a map (@defra/interactive-map) cannot run from srcdoc: its
  // tile worker will not load there and the document's origin is "null".
  // Those few cards load directly, live-reload script and all.
  const MAP_ASSETS = '/plugin-assets/%40defra%2Finteractive-map'

  // The cards carry data-src, not src, so the browser does not load each
  // page as well as the fetch
  function fillFrame(frame, url, done) {
    const finish = done || function () {}
    if (!frame || !url) {
      finish()
      return
    }
    const src = withEmbed(url)
    frame.setAttribute('data-src', src)
    if (!window.fetch) {
      loadDirectly(frame, src)
      finish()
      return
    }
    const token = String(Date.now()) + Math.random()
    frame.fillToken = token
    const controller = window.AbortController ? new AbortController() : null
    const timer = window.setTimeout(function () {
      if (controller) {
        controller.abort()
      }
    }, FILL_TIMEOUT_MS)
    window
      .fetch(src, {
        credentials: 'same-origin',
        signal: controller ? controller.signal : undefined
      })
      .then(function (response) {
        if (!response.ok) {
          throw new Error(response.statusText)
        }
        return response.text()
      })
      .then(function (html) {
        if (frame.fillToken !== token) {
          return
        }
        if (html.indexOf(MAP_ASSETS) !== -1) {
          loadDirectly(frame, src)
          return
        }
        frame.srcdoc = withBase(html)
      })
      .catch(function () {
        if (frame.fillToken === token) {
          loadDirectly(frame, src)
        }
      })
      .then(function () {
        window.clearTimeout(timer)
        finish()
      })
  }

  function watchFrames() {
    const frames = Array.from(
      document.querySelectorAll(
        '.wall-card__frame iframe[src], .wall-card__frame iframe[data-src]'
      )
    )
    const enqueue = function (frame) {
      enqueueFill(
        frame,
        frame.getAttribute('data-src') || frame.getAttribute('src')
      )
    }
    if (!window.IntersectionObserver) {
      frames.slice(0, 4).forEach(enqueue)
      return
    }
    const seen = new WeakSet()
    const observer = new IntersectionObserver(
      function (entries) {
        entries.forEach(function (entry) {
          if (!entry.isIntersecting) {
            return
          }
          const frame = entry.target
          if (seen.has(frame)) {
            return
          }
          seen.add(frame)
          observer.unobserve(frame)
          enqueue(frame)
        })
      },
      { root: null, rootMargin: '600px', threshold: 0.01 }
    )
    frames.forEach(function (frame) {
      observer.observe(frame)
    })
  }

  // A card's menu offers what to show in its preview: the live page, its
  // error state or the copy as handed over. The preview swaps in place and
  // Open, Copy link and Export follow the chosen view
  function showView(input) {
    const card = input.closest('.wall-card')
    if (!card) {
      return
    }
    const url = input.getAttribute('data-url')
    const frame = card.querySelector('.wall-card__frame iframe')
    const shield = card.querySelector('.wall-card__shield')
    const open = card.querySelector('.wall-card__open')
    const copy = card.querySelector('.wall-card__copy[data-copy-url]')
    const exportLink = card.querySelector('.wall-card__export')
    const showing = card.querySelector('.wall-card__showing')
    if (frame && url) {
      fillFrame(frame, url)
    }
    if (shield && url) {
      shield.href = url
    }
    if (open && url) {
      open.href = url
    }
    if (copy) {
      copy.setAttribute('data-copy-url', input.getAttribute('data-copy') || '')
    }
    if (exportLink) {
      exportLink.href = input.getAttribute('data-export') || exportLink.href
    }
    if (showing) {
      const label = input.getAttribute('data-label') || ''
      showing.textContent = label
      showing.hidden = !label
    }
    card.setAttribute('data-view', input.value)
  }

  // Picking an error in the select under "Error state" moves that radio's
  // links to the chosen error and shows it
  function pickError(select) {
    const option = select.options[select.selectedIndex]
    const radio = select
      .closest('.wall-card__views')
      .querySelector('input[type=radio][value=error]')
    if (!option || !radio) {
      return
    }
    ;['url', 'copy', 'export', 'label'].forEach(function (name) {
      radio.setAttribute(
        'data-' + name,
        option.getAttribute('data-' + name) || ''
      )
    })
    radio.checked = true
    showView(radio)
  }

  document.addEventListener('change', function (event) {
    const input = event.target
    if (!input.matches) {
      return
    }
    if (input.matches('.wall-card__views input[type=radio]')) {
      showView(input)
    } else if (input.matches('.wall-card__error-pick')) {
      pickError(input)
    }
  })

  // One menu open at a time, and a click anywhere else closes it
  document.addEventListener('click', function (event) {
    const inside = event.target.closest('.wall-card__menu')
    document
      .querySelectorAll('.wall-card__menu[open]')
      .forEach(function (menu) {
        if (menu !== inside) {
          menu.removeAttribute('open')
        }
      })
  })

  // The "Ready for dev" table: tick frozen pages and copy their links in
  // one go, one per line in table order, to paste onto a story
  const copyFrozen = document.getElementById('handoffs-copy')
  const copyStatus = document.getElementById('handoffs-copy-status')
  const pickAll = document.getElementById('handoff-pick-all')
  if (copyFrozen) {
    const picks = Array.from(document.querySelectorAll('.handoffs__pick'))
    const picked = function () {
      return picks.filter(function (box) {
        return box.checked
      })
    }
    const refresh = function () {
      const count = picked().length
      copyFrozen.textContent =
        count === 0
          ? 'Copy frozen URLs'
          : 'Copy ' + count + ' frozen URL' + (count === 1 ? '' : 's')
      copyFrozen.disabled = count === 0
      copyFrozen.setAttribute('aria-disabled', String(count === 0))
      if (pickAll) {
        pickAll.checked = count > 0 && count === picks.length
        pickAll.indeterminate = count > 0 && count < picks.length
      }
    }
    const status = function (text, failed) {
      window.clearTimeout(copyStatus.feedbackTimer)
      copyStatus.textContent = text
      copyStatus.classList.toggle('handoffs__status--failed', !!failed)
      copyStatus.feedbackTimer = window.setTimeout(function () {
        copyStatus.textContent = ''
      }, FEEDBACK_MS * 2)
    }
    if (pickAll) {
      pickAll.disabled = picks.length === 0
      pickAll.addEventListener('change', function () {
        picks.forEach(function (box) {
          box.checked = pickAll.checked
        })
        refresh()
      })
    }
    picks.forEach(function (box) {
      box.addEventListener('change', refresh)
    })
    copyFrozen.addEventListener('click', function () {
      const urls = picked().map(function (box) {
        return box.value
      })
      if (!urls.length) {
        return
      }
      writeClipboard(urls.join('\n')).then(
        function () {
          status(
            'Copied ' + urls.length + ' URL' + (urls.length === 1 ? '' : 's')
          )
        },
        function () {
          status('Copy failed', true)
        }
      )
    })
    refresh()
  }

  // Marking a page ready for dev (local only) writes its journey.yaml and
  // reloads the wall, which has to come back where it was: scrolled to the
  // same place, each wall at the same sideways scroll, the card's menu open
  const RESTORE_KEY = 'journey-tools-wall-restore'

  function remember(card) {
    try {
      window.sessionStorage.setItem(
        RESTORE_KEY,
        JSON.stringify({
          path: window.location.pathname,
          x: window.scrollX,
          y: window.scrollY,
          walls: Array.from(document.querySelectorAll('.screen-wall')).map(
            function (element) {
              return element.scrollLeft
            }
          ),
          card: card.id
        })
      )
    } catch (error) {
      // sessionStorage unavailable; the wall reloads at the top
    }
  }

  function restore() {
    let saved = null
    try {
      saved = JSON.parse(window.sessionStorage.getItem(RESTORE_KEY))
      window.sessionStorage.removeItem(RESTORE_KEY)
    } catch (error) {
      return
    }
    if (!saved || saved.path !== window.location.pathname) {
      return
    }
    document.querySelectorAll('.screen-wall').forEach(function (element, i) {
      element.scrollLeft = saved.walls[i] || 0
    })
    window.scrollTo(saved.x, saved.y)
    const card = saved.card && document.getElementById(saved.card)
    const menu = card && card.querySelector('.wall-card__menu')
    if (menu) {
      menu.open = true
      const focus = menu.querySelector('.wall-card__mark-title')
      if (focus) {
        focus.setAttribute('tabindex', '-1')
        focus.focus({ preventScroll: true })
      }
    }
  }

  function markHandoff(button) {
    const section = button.closest('.wall-card__mark')
    const status = section.querySelector('.wall-card__mark-status')
    const action = button.getAttribute('data-mark-action')
    if (button.disabled) {
      return
    }
    section.querySelectorAll('[data-mark-action]').forEach(function (other) {
      other.disabled = true
    })
    const idleText = button.textContent
    status.textContent = ''
    button.textContent = 'Saving…'
    window
      .fetch(section.getAttribute('data-mark-url') + '/' + action, {
        method: 'POST'
      })
      .then(function (response) {
        if (!response.ok) {
          return response.text().then(function (text) {
            throw new Error(text || response.statusText)
          })
        }
        remember(button.closest('.wall-card'))
        window.location.reload()
      })
      .catch(function (error) {
        status.textContent = 'Could not save: ' + error.message
        window.console.error('Marking ready for dev failed', error)
        button.textContent = idleText
        section
          .querySelectorAll('[data-mark-action]')
          .forEach(function (other) {
            other.disabled = false
          })
      })
  }

  restore()
  watchFrames()

  // Group sections have walls of their own below the main one, so listen
  // on the document rather than the main wall
  document.addEventListener('click', function (event) {
    const markButton = event.target.closest('[data-mark-action]')
    if (markButton) {
      event.preventDefault()
      markHandoff(markButton)
      return
    }
    const exportButton = event.target.closest('.wall-card__export')
    if (exportButton) {
      if (!window.fetch || !window.URL || !window.URL.createObjectURL) {
        // Let the plain download link do the job
        return
      }
      event.preventDefault()
      exportScreen(exportButton)
      return
    }
    const button = event.target.closest('.wall-card__copy')
    if (!button) {
      return
    }
    event.preventDefault()
    copyLink(button)
  })
})()
