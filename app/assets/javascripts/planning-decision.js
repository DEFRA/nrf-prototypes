// "What happens next" (app/views/assume-liability-1/planning-decision.html):
// a user research aid. "Submit planning application with commitment
// certificate" plays the planning application through the council's in-tray
// to the email in the participant's inbox, by adding `is-…` classes to the
// page one after another (the styles in _planning-decision.scss do the
// moving). "Skip to the email" jumps to the end; "Watch again" starts over.
// With reduced motion it plays at a fraction of the time, without movement.

;(function () {
  var root = document.querySelector('[data-module="planning-decision"]')
  if (!root) {
    return
  }
  root.classList.add('app-pd--js')

  var reduce =
    window.matchMedia &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  // Every step's time below is multiplied by this: 2 plays it at half the
  // speed it was first written for (about 20 seconds from Submit to the
  // email), giving the participant time to read each change
  var pace = reduce ? 0.5 : 2

  var submit = root.querySelector('[data-pd-submit]')
  var open = root.querySelector('[data-pd-open]')
  var again = root.querySelector('[data-pd-again]')
  var skip = root.querySelector('[data-pd-skip]')
  var certificate = root.querySelector('.app-pd__certificate')

  // Each step: when it happens (ms after Submit), the classes it adds, and
  // which place and headline it brings to the front
  var STEPS = [
    { at: 0, flags: ['started', 'attaching'] },
    { at: 900, flags: ['sent', 'wire-1'], headline: 'council' },
    { at: 1900, flags: ['received', 'check-1'], actor: 'council' },
    { at: 2700, flags: ['check-2'] },
    { at: 3500, flags: ['reviewed', 'check-3'] },
    { at: 4500, flags: ['later'] },
    { at: 6600, flags: ['granted', 'check-4'], headline: 'granted' },
    { at: 8600, flags: ['wire-2'] },
    { at: 9600, flags: ['emailed'], actor: 'inbox', headline: 'email' }
  ]
  var ALL_FLAGS = STEPS.reduce(function (all, step) {
    return all.concat(step.flags)
  }, [])

  var timers = []

  function showHeadline(name, focus) {
    var headlines = root.querySelectorAll('[data-headline]')
    for (var i = 0; i < headlines.length; i++) {
      headlines[i].hidden = headlines[i].getAttribute('data-headline') !== name
    }
    if (focus) {
      var title = root.querySelector(
        '[data-headline="' + name + '"] .app-pd__title'
      )
      if (title) {
        title.focus({ preventScroll: true })
      }
    }
  }

  // On a narrow screen the places are stacked down the page, so each one
  // is brought into view as something starts happening in it
  function follow(actor) {
    if (!window.matchMedia('(max-width: 1000px)').matches) {
      return
    }
    var place = root.querySelector('.app-pd__actor--' + actor)
    if (place) {
      place.scrollIntoView({
        block: 'center',
        behavior: reduce ? 'auto' : 'smooth'
      })
    }
  }

  function apply(step, jumping) {
    step.flags.forEach(function (flag) {
      root.classList.add('is-' + flag)
    })
    if (step.actor) {
      root.setAttribute('data-actor', step.actor)
      if (!jumping) {
        follow(step.actor)
      }
    }
    if (step.headline) {
      showHeadline(step.headline)
    }
  }

  function finish() {
    root.classList.add('is-done')
    open.focus({ preventScroll: true })
    open.scrollIntoView({
      block: 'nearest',
      behavior: reduce ? 'auto' : 'smooth'
    })
  }

  function clear() {
    timers.forEach(clearTimeout)
    timers = []
  }

  function play() {
    clear()
    // The certificate's space closes from its real height, not the
    // stylesheet's 320px, so it starts closing as soon as it moves
    if (certificate) {
      certificate.style.setProperty(
        '--app-pd-certificate-height',
        certificate.offsetHeight + 'px'
      )
      // Drawn at that height before the transition starts
      void certificate.offsetHeight
    }
    STEPS.forEach(function (step) {
      timers.push(
        setTimeout(function () {
          apply(step)
        }, step.at * pace)
      )
    })
    var last = STEPS[STEPS.length - 1].at
    timers.push(setTimeout(finish, (last + 700) * pace))
  }

  function jumpToEnd() {
    clear()
    root.classList.add('is-instant')
    STEPS.forEach(function (step) {
      apply(step, true)
    })
    finish()
    // Back to animating once the jump has been drawn
    window.requestAnimationFrame(function () {
      window.requestAnimationFrame(function () {
        root.classList.remove('is-instant')
      })
    })
  }

  function reset() {
    clear()
    root.classList.add('is-instant')
    ALL_FLAGS.concat(['done']).forEach(function (flag) {
      root.classList.remove('is-' + flag)
    })
    root.setAttribute('data-actor', 'you')
    if (certificate) {
      certificate.style.removeProperty('--app-pd-certificate-height')
    }
    showHeadline('ready', true)
    window.requestAnimationFrame(function () {
      window.requestAnimationFrame(function () {
        root.classList.remove('is-instant')
        submit.focus({ preventScroll: true })
      })
    })
  }

  submit.addEventListener('click', play)
  skip.addEventListener('click', jumpToEnd)
  again.addEventListener('click', reset)
})()
