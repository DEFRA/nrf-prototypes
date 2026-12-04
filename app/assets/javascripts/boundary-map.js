/*
  Boundary map for the journey engine's `:::map` block.

  The engine renders the saved red line boundary as an inline SVG so the
  page works without JavaScript and in print. When the production map
  plugin (@defra/interactive-map, served by the kit from /plugin-assets/)
  is on the page, this script draws the same boundary on a small read-only
  basemap instead, looking like the location plan on a planning
  application: the Ordnance Survey Black and white style, which draws OS
  MasterMap (building outlines, plot boundaries, house numbers and road
  names) at site scale. The style JSON goes through the
  app/routes/os-base-map.js proxy, so it needs an OS key on the server (the
  script tag carries data-has-os-key); without one the keyless OpenFreeMap
  Positron style, the nearest street map in greys, stands in.

  Inside an element with data-boundary-map-controls (the LPA record page)
  the map can be moved about: zoom, the map styles the quote
  maps offer (shared-helpers/styles.js, Black and white still first) and a
  Reset view button that fits the boundary again. Scrolling over it scrolls
  the page until someone selects the map: hovering darkens it and says so,
  and the scroll wheel zooms from a click on it until the pointer leaves.
*/
;(function () {
  var script = document.currentScript
  var hasOsKey = Boolean(
    script && script.getAttribute('data-has-os-key') === 'true'
  )
  var hasAerial = Boolean(
    script && script.getAttribute('data-has-aerial') === 'true'
  )
  var STYLES_MODULE =
    '/public/javascripts/interactive-map/shared-helpers/styles.js'
  var PLANNING_STYLE = {
    id: 'black-and-white',
    label: 'Black and white',
    url: '/public/data/vts/OS_VTS_3857_Black_and_White.json',
    attribution:
      '&copy; Crown copyright and database rights ' +
      new Date().getFullYear() +
      ' Ordnance Survey',
    backgroundColor: '#ffffff',
    showAttributionOnMobile: true
  }
  var KEYLESS_STYLE = {
    id: 'positron',
    label: 'Streets',
    url: 'https://tiles.openfreemap.org/styles/positron',
    attribution: 'OpenFreeMap &copy; OpenMapTiles Data from OpenStreetMap',
    backgroundColor: '#ffffff',
    showAttributionOnMobile: true
  }
  // Over the map on hover until it has been selected
  var SELECT_HINT = 'Select the map to zoom'
  // Rotate anticlockwise, on the Reset view button
  var RESET_ICON =
    '<path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/>' +
    '<path d="M3 3v5h5"/>'
  // The red line as the production draw tool draws it, a little heavier so
  // it reads at this size
  var BOUNDARY_COLOUR = '#d4351c'
  var BOUNDARY_FILL = 'rgba(212, 53, 28, 0.1)'
  var BOUNDARY_WIDTH = 3
  // Room around the boundary, as a share of the frame's shorter side
  var FIT_PADDING_RATIO = 0.2
  // Zoomed in no further than this, so the smallest sites still show the
  // streets around them (about 1:1250, a planning location plan's scale)
  var FIT_MAX_ZOOM = 18

  // A MapLibre web worker has no page URL to resolve the OS style's
  // relative tile and font paths against (see
  // interactive-map/shared-helpers/to-absolute-url.js)
  function transformRequest(url) {
    return {
      url:
        typeof url === 'string' && url.charAt(0) === '/'
          ? window.location.origin + url
          : url
    }
  }

  function boundsOf(ring) {
    var west = Infinity
    var south = Infinity
    var east = -Infinity
    var north = -Infinity
    ring.forEach(function (point) {
      west = Math.min(west, point[0])
      east = Math.max(east, point[0])
      south = Math.min(south, point[1])
      north = Math.max(north, point[1])
    })
    return [west, south, east, north]
  }

  // The quote maps' styles with Black and white moved to the front, so the
  // map opens as before. Without an OS key the keyless styles follow
  // Positron, given the Black and white thumbnail it looks like.
  function stylesWithControls() {
    return import(STYLES_MODULE).then(function (module) {
      var styles = module.getMapStyles({
        hasOsKey: hasOsKey,
        hasAerial: hasAerial,
        production: true
      })
      var first = hasOsKey
        ? styles.filter(function (style) {
            return style.id === PLANNING_STYLE.id
          })[0]
        : Object.assign({}, KEYLESS_STYLE, {
            label: 'Light',
            thumbnail: '/public/data/vts/thumbnails/black-and-white.jpg'
          })
      return [first].concat(
        styles.filter(function (style) {
          return style.id !== first.id
        })
      )
    })
  }

  function fitBoundary(map, canvas, bounds, animate) {
    var padding = Math.round(
      Math.min(canvas.clientWidth, canvas.clientHeight) * FIT_PADDING_RATIO
    )
    map.fitBounds(
      [
        [bounds[0], bounds[1]],
        [bounds[2], bounds[3]]
      ],
      { padding: padding, maxZoom: FIT_MAX_ZOOM, animate: Boolean(animate) }
    )
  }

  function drawMap(figure) {
    var defra = window.defra
    if (!defra || !defra.InteractiveMap || !defra.maplibreProvider) {
      return
    }
    if (
      figure.closest('[data-boundary-map-controls]') &&
      typeof defra.mapStylesPlugin === 'function'
    ) {
      stylesWithControls().then(
        function (styles) {
          figure.classList.add('app-boundary-map--controls')
          renderMap(figure, styles)
        },
        function () {
          renderMap(figure, null)
        }
      )
    } else {
      renderMap(figure, null)
    }
  }

  // The scroll wheel zooms only once the map has been selected, so a page
  // scrolled with the pointer over it carries on scrolling. Until then
  // hovering darkens the map (not its buttons) and says how.
  function zoomOnSelect(figure, maplibreMap) {
    if (!maplibreMap.scrollZoom || !maplibreMap.getContainer) {
      return
    }
    var hint = document.createElement('div')
    hint.className = 'app-boundary-map__select-hint'
    hint.setAttribute('aria-hidden', 'true')
    hint.textContent = SELECT_HINT
    maplibreMap.getContainer().appendChild(hint)

    function select(selected) {
      if (selected) {
        maplibreMap.scrollZoom.enable()
      } else {
        maplibreMap.scrollZoom.disable()
      }
      figure.classList.toggle('app-boundary-map--selected', selected)
    }
    select(false)
    figure.addEventListener('pointerdown', function () {
      select(true)
    })
    figure.addEventListener('mouseleave', function () {
      select(false)
    })
  }

  // `styles` (the map styles to choose from) turns the controls on
  function renderMap(figure, styles) {
    var defra = window.defra
    var ring
    try {
      ring = JSON.parse(figure.getAttribute('data-coordinates'))
    } catch (error) {
      return
    }
    if (!Array.isArray(ring) || ring.length < 4) {
      return
    }
    var canvas = figure.querySelector('.app-boundary-map__canvas')
    var svg = figure.querySelector('.app-boundary-map__svg')
    if (!canvas) {
      return
    }
    canvas.id =
      canvas.id || 'boundary-map-' + Math.random().toString(36).slice(2)
    canvas.hidden = false

    var geojson = {
      type: 'FeatureCollection',
      features: [
        {
          type: 'Feature',
          id: 1,
          properties: { name: 'Red line boundary' },
          geometry: { type: 'Polygon', coordinates: [ring] }
        }
      ]
    }
    var plugins = []
    if (typeof defra.datasetsPlugin === 'function') {
      plugins.push(
        defra.datasetsPlugin({
          datasets: [
            {
              id: 'red-line-boundary',
              label: 'Red line boundary',
              geojson: geojson,
              minZoom: 0,
              maxZoom: 24,
              showInKey: false,
              showInMenu: false,
              style: {
                stroke: BOUNDARY_COLOUR,
                strokeWidth: BOUNDARY_WIDTH,
                fill: BOUNDARY_FILL
              }
            }
          ]
        })
      )
    }
    if (typeof defra.scaleBarPlugin === 'function') {
      plugins.push(defra.scaleBarPlugin({ units: 'metric' }))
    }
    if (styles) {
      plugins.push(defra.mapStylesPlugin({ mapStyles: styles }))
    }

    var bounds = boundsOf(ring)
    try {
      var map = new defra.InteractiveMap(canvas.id, {
        behaviour: 'inline',
        mapProvider: defra.maplibreProvider(),
        mapLabel: 'Red line boundary of the development',
        mapStyle: styles
          ? styles[0]
          : hasOsKey
            ? PLANNING_STYLE
            : KEYLESS_STYLE,
        bounds: bounds,
        containerHeight: '100%',
        urlPosition: 'none',
        // Without controls a picture, not something to move about: no
        // control buttons
        enableMapControls: Boolean(styles),
        enableZoomControls: Boolean(styles),
        transformRequest: transformRequest,
        plugins: plugins
      })
      // The boundary is the only dataset, so no Layers button (as on the
      // quote's uploaded boundary preview)
      if (styles) {
        map.on('datasets:ready', function () {
          map.toggleButtonState('datasetsLayers', 'hidden', true)
        })
      }
      map.on('map:ready', function (event) {
        if (event && event.map && typeof event.map.fitBounds === 'function') {
          fitBoundary(event.map, canvas, bounds)
          if (styles) {
            zoomOnSelect(figure, event.map)
            map.addButton('resetView', {
              label: 'Reset view',
              iconSvgContent: RESET_ICON,
              mobile: { slot: 'top-left' },
              tablet: { slot: 'top-left' },
              desktop: { slot: 'top-left' },
              onClick: function () {
                fitBoundary(event.map, canvas, bounds, true)
              }
            })
          }
        }
        // The SVG is not an HTML element, so it has no `hidden` property:
        // the attribute (and the stylesheet) hide it
        if (svg) {
          svg.setAttribute('hidden', '')
        }
        // Says when the basemap tiles and the boundary have all been drawn,
        // so the JPG export (journey-engine/screenshots.js) can wait for it
        // rather than guess
        if (event && event.map && typeof event.map.once === 'function') {
          event.map.once('idle', function () {
            figure.setAttribute('data-map-drawn', 'true')
          })
        }
      })
    } catch (error) {
      canvas.hidden = true
      if (window.console && console.warn) {
        console.warn('Boundary map could not be drawn', error)
      }
    }
  }

  function init() {
    var figures = document.querySelectorAll('[data-module="app-boundary-map"]')
    Array.prototype.forEach.call(figures, drawMap)
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init)
  } else {
    init()
  }
})()
