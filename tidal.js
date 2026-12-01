/*
 * TIDAL for Samsung Tizen - TizenBrew "mods" module (injected script) - v0.1.1
 *
 * v0.1.1: fewer script-generated events (native OK click, throttled key repeat,
 * lighter page scan). This reduces how "robotic" this script looks to the site;
 * it is NOT a way to hide the TV from the site's bot protection.
 *
 * Written in ES5 on purpose: older Tizen TVs ship an old Chromium.
 * Selectors marked UNVERIFIED were written from memory, not tested on a TV.
 * Press BLUE on the remote to open the diagnostics overlay and check them.
 */
(function () {
  'use strict';

  if (window.__tidalTizenLoaded) { return; }
  window.__tidalTizenLoaded = true;

  /* ------------------------------------------------------------------ */
  /* Config - edit me                                                    */
  /* ------------------------------------------------------------------ */
  var CONFIG = {
    homeUrl: 'https://listen.tidal.com/',
    focusColor: '#00ffff',
    zoomLevels: [1, 1.25, 1.5],   // YELLOW cycles through these (experimental)
    scrollStep: 320,              // px scrolled when no focusable element is left in a direction
    seekSeconds: 10,              // FF / REW
    pointerScan: false,           // also treat cursor:pointer elements as focusable (heavier scan, needs synthetic clicks)
    syntheticClick: false,        // if true, OK on a non-native element fires a script-generated click()
    navMinIntervalMs: 120,        // held direction keys are handled at most this often
    activateMinIntervalMs: 500,   // OK / media-key actions are handled at most this often
    focusable: 'a[href], button, input, select, textarea, summary, ' +
      '[role="button"], [role="link"], [role="tab"], [role="menuitem"], [role="slider"], ' +
      '[tabindex]:not([tabindex="-1"])',
    // UNVERIFIED selectors for the TIDAL player controls
    ui: {
      play:     ['[data-test="play"]', 'button[aria-label="Play"]'],
      pause:    ['[data-test="pause"]', 'button[aria-label="Pause"]'],
      next:     ['[data-test="next"]', 'button[aria-label="Next"]'],
      previous: ['[data-test="previous"]', 'button[aria-label="Previous"]'],
      close:    ['[data-test="close"]', 'button[aria-label="Close"]'],
      search:   ['input[type="search"]', 'input[data-test="search-input"]', 'input[type="text"]']
    }
  };

  // Samsung remote key codes (from memory - confirm with the BLUE diagnostics overlay)
  var KEY = {
    LEFT: 37, UP: 38, RIGHT: 39, DOWN: 40, ENTER: 13, BACK: 10009,
    PLAY: 415, PAUSE: 19, STOP: 413, FF: 417, RW: 412,
    PLAYPAUSE: 10252, NEXT: 10233, PREV: 10232,
    RED: 403, GREEN: 404, YELLOW: 405, BLUE: 406
  };

  var lastFocus = null;
  var debugOn = false;
  var overlay = null;
  var toastTimer = null;
  var zoomIdx = 0;
  var lastNavAt = 0;
  var lastActivateAt = 0;

  /* ------------------------------------------------------------------ */
  /* Helpers                                                             */
  /* ------------------------------------------------------------------ */
  function q(sel, root) {
    try { return (root || document).querySelector(sel); } catch (e) { return null; }
  }

  function storageGet(k) {
    try { return window.localStorage.getItem(k); } catch (e) { return null; }
  }

  function storageSet(k, v) {
    try { window.localStorage.setItem(k, v); } catch (e) { /* storage may be unavailable */ }
  }

  function stop(e) {
    e.preventDefault();
    if (e.stopImmediatePropagation) { e.stopImmediatePropagation(); }
    e.stopPropagation();
  }

  function isVisible(el) {
    var r = el.getBoundingClientRect();
    if (r.width < 4 || r.height < 4) { return false; }
    var cs = window.getComputedStyle(el);
    return cs.visibility !== 'hidden' && cs.display !== 'none' && parseFloat(cs.opacity) > 0.05;
  }

  function inView(r) {
    return r.bottom > 0 && r.right > 0 && r.top < window.innerHeight && r.left < window.innerWidth;
  }

  function tooBig(r) {
    return r.width > window.innerWidth * 0.9 && r.height > window.innerHeight * 0.9;
  }

  function firstVisible(selectors) {
    var i, el;
    for (i = 0; i < selectors.length; i++) {
      el = q(selectors[i]);
      if (el && isVisible(el)) { return el; }
    }
    return null;
  }

  function isTextField(el) {
    if (!el || !el.tagName) { return false; }
    var t = el.tagName.toUpperCase();
    if (t === 'TEXTAREA' || el.isContentEditable) { return true; }
    if (t === 'INPUT') {
      var type = (el.getAttribute('type') || 'text').toLowerCase();
      return ['text', 'search', 'email', 'password', 'url', 'tel', 'number'].indexOf(type) !== -1;
    }
    return false;
  }

  function isSlider(el) {
    if (!el || !el.getAttribute) { return false; }
    return el.getAttribute('role') === 'slider' ||
      (el.tagName === 'INPUT' && (el.getAttribute('type') || '').toLowerCase() === 'range');
  }

  function activationAllowed() {
    var now = Date.now();
    if (now - lastActivateAt < CONFIG.activateMinIntervalMs) { return false; }
    lastActivateAt = now;
    return true;
  }

  function isNativelyFocusable(el) {
    return /^(A|BUTTON|INPUT|SELECT|TEXTAREA|SUMMARY)$/.test(el.tagName);
  }

  /* ------------------------------------------------------------------ */
  /* Toast + diagnostics overlay                                         */
  /* ------------------------------------------------------------------ */
  function createOverlay() {
    if (overlay || !document.body) { return; }
    overlay = document.createElement('div');
    overlay.id = 'tt-overlay';
    document.body.appendChild(overlay);
  }

  function toast(msg, sticky) {
    createOverlay();
    if (!overlay) { return; }
    overlay.textContent = msg;
    overlay.style.display = 'block';
    if (toastTimer) { clearTimeout(toastTimer); toastTimer = null; }
    if (!sticky) {
      toastTimer = setTimeout(function () {
        if (!debugOn && overlay) { overlay.style.display = 'none'; }
      }, 1800);
    }
  }

  function describe(el) {
    if (!el || !el.tagName) { return 'none'; }
    var s = el.tagName.toLowerCase();
    if (el.id) { s += '#' + el.id; }
    if (el.getAttribute('data-test')) { s += '[data-test=' + el.getAttribute('data-test') + ']'; }
    if (el.getAttribute('aria-label')) { s += '[aria-label=' + el.getAttribute('aria-label') + ']'; }
    return s;
  }

  function mediaEl() {
    var list = document.querySelectorAll('video, audio'), i;
    for (i = 0; i < list.length; i++) {
      if (list[i].currentSrc || list[i].src || list[i].readyState > 0) { return list[i]; }
    }
    return list.length ? list[0] : null;
  }

  function debugText(e) {
    var lines = [], names = ['play', 'pause', 'next', 'previous', 'close', 'search'], i;
    var m = mediaEl();
    lines.push('DIAGNOSTICS (BLUE to hide)');
    lines.push('key=' + (e ? e.key : '-') + '  keyCode=' + (e ? e.keyCode : '-'));
    lines.push('focus=' + describe(document.activeElement));
    for (i = 0; i < names.length; i++) {
      lines.push(names[i] + ': ' + (firstVisible(CONFIG.ui[names[i]]) ? 'FOUND' : 'not found'));
    }
    lines.push('media=' + (m ? m.tagName.toLowerCase() + ' paused=' + m.paused + ' t=' + Math.round(m.currentTime) : 'none'));
    lines.push('zoom=' + CONFIG.zoomLevels[zoomIdx] + '  url=' + window.location.host);
    return lines.join('\n');
  }

  /* ------------------------------------------------------------------ */
  /* Focus candidates + spatial navigation                               */
  /* ------------------------------------------------------------------ */
  function getCandidates() {
    var out = [], list, i, el, r, cs;

    list = document.querySelectorAll(CONFIG.focusable);
    for (i = 0; i < list.length; i++) {
      el = list[i];
      if (el.disabled || el.getAttribute('aria-hidden') === 'true') { continue; }
      r = el.getBoundingClientRect();
      if (!inView(r) || tooBig(r) || !isVisible(el)) { continue; }
      out.push(el);
    }

    if (CONFIG.pointerScan) {
      list = document.querySelectorAll('div, li, span, section, article, figure, img');
      for (i = 0; i < list.length; i++) {
        el = list[i];
        r = el.getBoundingClientRect();
        if (!inView(r) || tooBig(r) || r.width < 8 || r.height < 8) { continue; }
        cs = window.getComputedStyle(el);
        if (cs.cursor !== 'pointer') { continue; }
        // keep only the outermost element of a clickable region
        if (el.parentElement && window.getComputedStyle(el.parentElement).cursor === 'pointer') { continue; }
        if (el.closest && el.closest(CONFIG.focusable)) { continue; }
        if (el.querySelector(CONFIG.focusable)) { continue; }
        if (!isVisible(el)) { continue; }
        out.push(el);
      }
    }
    return out;
  }

  function pick(cands, from, dir, useCone) {
    var fr = from.getBoundingClientRect();
    var fx = fr.left + fr.width / 2, fy = fr.top + fr.height / 2;
    var best = null, bestScore = Infinity;
    var i, el, r, dx, dy, primary, secondary, score;

    for (i = 0; i < cands.length; i++) {
      el = cands[i];
      if (el === from) { continue; }
      r = el.getBoundingClientRect();
      dx = (r.left + r.width / 2) - fx;
      dy = (r.top + r.height / 2) - fy;

      if (dir === 'left')       { if (dx > -2) { continue; } primary = -dx; secondary = Math.abs(dy); }
      else if (dir === 'right') { if (dx < 2)  { continue; } primary = dx;  secondary = Math.abs(dy); }
      else if (dir === 'up')    { if (dy > -2) { continue; } primary = -dy; secondary = Math.abs(dx); }
      else                      { if (dy < 2)  { continue; } primary = dy;  secondary = Math.abs(dx); }

      if (useCone && secondary > primary * 2 + 60) { continue; }

      score = primary + secondary * 2;
      if (score < bestScore) { bestScore = score; best = el; }
    }
    return best;
  }

  function firstCandidate(cands) {
    var best = null, bestScore = Infinity, i, r, s;
    for (i = 0; i < cands.length; i++) {
      r = cands[i].getBoundingClientRect();
      s = r.top * 3 + r.left;
      if (s < bestScore) { bestScore = s; best = cands[i]; }
    }
    return best;
  }

  function scrollParent(el, axis) {
    var n = el ? el.parentElement : null, cs, ov, big;
    while (n && n !== document.body && n !== document.documentElement) {
      cs = window.getComputedStyle(n);
      ov = axis === 'x' ? cs.overflowX : cs.overflowY;
      big = axis === 'x' ? n.scrollWidth > n.clientWidth + 4 : n.scrollHeight > n.clientHeight + 4;
      if ((ov === 'auto' || ov === 'scroll') && big) { return n; }
      n = n.parentElement;
    }
    return document.scrollingElement || document.documentElement;
  }

  function scrollDir(from, dir) {
    var axis = (dir === 'left' || dir === 'right') ? 'x' : 'y';
    var sp = scrollParent(from, axis);
    var step = (dir === 'left' || dir === 'up') ? -CONFIG.scrollStep : CONFIG.scrollStep;
    var before = axis === 'x' ? sp.scrollLeft : sp.scrollTop;
    if (axis === 'x') { sp.scrollLeft += step; } else { sp.scrollTop += step; }
    var after = axis === 'x' ? sp.scrollLeft : sp.scrollTop;
    return after !== before;
  }

  function focusEl(el) {
    if (!el.hasAttribute('tabindex') && !isNativelyFocusable(el)) { el.setAttribute('tabindex', '-1'); }
    try { el.focus({ preventScroll: true }); } catch (e) { el.focus(); }
    if (el.scrollIntoViewIfNeeded) { el.scrollIntoViewIfNeeded(true); }
    lastFocus = el;
  }

  function currentEl() {
    var ae = document.activeElement;
    if (ae && ae !== document.body && ae !== document.documentElement) { return ae; }
    if (lastFocus && document.documentElement.contains(lastFocus)) { return lastFocus; }
    return null;
  }

  function move(dir, isRetry) {
    var cands = getCandidates();
    var from = currentEl();
    var target;

    if (!from) {
      target = firstCandidate(cands);
      if (target) { focusEl(target); }
      return;
    }

    target = pick(cands, from, dir, true);
    if (!target) {
      if (scrollDir(from, dir) && !isRetry) {
        setTimeout(function () { move(dir, true); }, 150);
        return;
      }
      target = pick(cands, from, dir, false);
    }
    if (target) { focusEl(target); }
  }

  /* ------------------------------------------------------------------ */
  /* Media + actions                                                     */
  /* ------------------------------------------------------------------ */
  function playPause(mode) { // 'toggle' | 'play' | 'pause'
    var m = mediaEl();
    var wantPlay = mode === 'play' ? true : (mode === 'pause' ? false : (m ? m.paused : true));
    var p;
    if (m) {
      try {
        if (wantPlay) { p = m.play(); if (p && p.catch) { p.catch(function () {}); } }
        else { m.pause(); }
        return;
      } catch (e) { /* fall through to the UI button */ }
    }
    clickFirst(wantPlay ? CONFIG.ui.play : CONFIG.ui.pause);
  }

  function clickFirst(selectors) {
    var btn = firstVisible(selectors);
    if (btn) { btn.click(); return true; }
    return false;
  }

  function seek(delta) {
    var m = mediaEl();
    if (m && isFinite(m.duration)) {
      m.currentTime = Math.max(0, Math.min(m.duration, m.currentTime + delta));
      toast((delta > 0 ? '+' : '') + delta + 's');
    }
  }

  function applyZoom() {
    document.documentElement.style.zoom = String(CONFIG.zoomLevels[zoomIdx]);
  }

  function cycleZoom() {
    zoomIdx = (zoomIdx + 1) % CONFIG.zoomLevels.length;
    applyZoom();
    storageSet('tt-zoom-idx', String(zoomIdx));
    toast('Zoom ' + Math.round(CONFIG.zoomLevels[zoomIdx] * 100) + '%');
  }

  function atHome() {
    return window.location.href.replace(/\/+$/, '') === CONFIG.homeUrl.replace(/\/+$/, '');
  }

  /* ------------------------------------------------------------------ */
  /* Key handling                                                        */
  /* ------------------------------------------------------------------ */
  function onKeyDown(e) {
    var code = e.keyCode;
    var ae = document.activeElement;
    var typing = isTextField(ae);
    var dir = code === KEY.LEFT ? 'left' :
              code === KEY.RIGHT ? 'right' :
              code === KEY.UP ? 'up' :
              code === KEY.DOWN ? 'down' : null;
    var field;

    if (debugOn) { toast(debugText(e), true); }

    if (dir) {
      if ((dir === 'left' || dir === 'right') && (typing || isSlider(ae))) { return; }
      stop(e);
      if (Date.now() - lastNavAt < CONFIG.navMinIntervalMs) { return; }   // swallow key-repeat bursts
      lastNavAt = Date.now();
      move(dir, false);
      return;
    }

    if (code === KEY.ENTER) {
      if (typing) { return; }               // let the TV keyboard open
      if (e.repeat || !activationAllowed()) { stop(e); return; }
      if (ae && ae !== document.body && ae !== document.documentElement) {
        if (isNativelyFocusable(ae)) { return; }   // native Enter => a real (trusted) click
        if (CONFIG.syntheticClick) { stop(e); ae.click(); }
        else if (debugOn) { toast('OK on non-native element: ' + describe(ae) + '\n(set syntheticClick:true to click it)', true); }
      }
      return;
    }

    if (code === KEY.BACK) {
      if (typing) { stop(e); ae.blur(); return; }
      if (clickFirst(CONFIG.ui.close)) { stop(e); return; }
      if (!atHome() && window.history.length > 1) { stop(e); window.history.back(); }
      return;                               // at home: let Tizen close the app
    }

    if (code === KEY.PLAYPAUSE) { stop(e); if (activationAllowed()) { playPause('toggle'); } return; }
    if (code === KEY.PLAY)      { stop(e); if (activationAllowed()) { playPause('play'); } return; }
    if (code === KEY.PAUSE || code === KEY.STOP) { stop(e); if (activationAllowed()) { playPause('pause'); } return; }
    if (code === KEY.NEXT)      { stop(e); if (activationAllowed()) { clickFirst(CONFIG.ui.next); } return; }
    if (code === KEY.PREV)      { stop(e); if (activationAllowed()) { clickFirst(CONFIG.ui.previous); } return; }
    if (code === KEY.FF)        { stop(e); if (activationAllowed()) { seek(CONFIG.seekSeconds); } return; }
    if (code === KEY.RW)        { stop(e); if (activationAllowed()) { seek(-CONFIG.seekSeconds); } return; }

    if (code === KEY.RED)    { stop(e); window.location.href = CONFIG.homeUrl; return; }
    if (code === KEY.GREEN)  {
      stop(e);
      field = firstVisible(CONFIG.ui.search);
      if (field) { focusEl(field); } else { toast('Search field not found'); }
      return;
    }
    if (code === KEY.YELLOW) { stop(e); cycleZoom(); return; }
    if (code === KEY.BLUE) {
      stop(e);
      debugOn = !debugOn;
      if (debugOn) { toast(debugText(e), true); }
      else if (overlay) { overlay.style.display = 'none'; }
      return;
    }
  }

  /* ------------------------------------------------------------------ */
  /* Init                                                                */
  /* ------------------------------------------------------------------ */
  function injectStyle() {
    if (q('#tt-style')) { return; }
    var st = document.createElement('style');
    st.id = 'tt-style';
    st.type = 'text/css';
    st.appendChild(document.createTextNode(
      ':focus{outline:4px solid ' + CONFIG.focusColor + ' !important;outline-offset:3px !important;}' +
      '#tt-overlay{position:fixed;left:16px;bottom:16px;z-index:2147483647;display:none;' +
      'background:rgba(0,0,0,.88);color:#fff;font:14px/1.45 monospace;padding:10px 14px;' +
      'border-radius:8px;max-width:60vw;white-space:pre-wrap;pointer-events:none;}'
    ));
    (document.head || document.documentElement).appendChild(st);
  }

  function init() {
    var saved = parseInt(storageGet('tt-zoom-idx'), 10);
    if (!isNaN(saved) && saved >= 0 && saved < CONFIG.zoomLevels.length) { zoomIdx = saved; }
    injectStyle();
    createOverlay();
    applyZoom();
    document.addEventListener('focusin', function (e) { lastFocus = e.target; }, true);
    toast('TIDAL remote ready - BLUE: diagnostics');
  }

  window.addEventListener('keydown', onKeyDown, true);

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
