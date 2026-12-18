/* boot.js - plain ES5, loaded BEFORE the app bundle.
   1) polyfills for APIs that old Android System WebView builds (Chrome 64+) lack
   2) loading status + on-screen diagnostics when startup fails or takes too long (~12 s)
   Nothing here may use ES2015+ syntax. */
(function () {
  'use strict';
  var w = window, stage = 'boot', errors = [], finished = false, t0 = new Date().getTime();

  function def(obj, name, fn) {
    if (!obj[name]) {
      try { Object.defineProperty(obj, name, { value: fn, writable: true, configurable: true }); } catch (e) { obj[name] = fn; }
    }
  }

  if (!w.globalThis) w.globalThis = w;
  if (typeof w.WeakRef === 'undefined') {
    w.WeakRef = function (o) { this._o = o; };
    w.WeakRef.prototype.deref = function () { return this._o; };
  }
  if (typeof w.FinalizationRegistry === 'undefined') {
    w.FinalizationRegistry = function () {};
    w.FinalizationRegistry.prototype.register = function () {};
    w.FinalizationRegistry.prototype.unregister = function () {};
  }
  if (w.Element) {
    def(Element.prototype, 'replaceChildren', function () {
      while (this.firstChild) this.removeChild(this.firstChild);
      for (var i = 0; i < arguments.length; i++) {
        var a = arguments[i];
        this.appendChild(typeof a === 'string' ? document.createTextNode(a) : a);
      }
    });
    def(Element.prototype, 'closest', function (s) {
      var el = this;
      while (el && el.nodeType === 1) { if ((el.matches || el.msMatchesSelector).call(el, s)) return el; el = el.parentElement; }
      return null;
    });
  }
  function flat(arr, depth, out) {
    for (var i = 0; i < arr.length; i++) {
      if (Array.isArray(arr[i]) && depth > 0) flat(arr[i], depth - 1, out); else out.push(arr[i]);
    }
    return out;
  }
  def(Array.prototype, 'flat', function (d) { return flat(this, d === undefined ? 1 : d, []); });
  def(Array.prototype, 'flatMap', function (f, t) { return flat(Array.prototype.map.call(this, f, t), 1, []); });
  def(Array.prototype, 'at', function (i) { i = Math.trunc(i) || 0; if (i < 0) i += this.length; return this[i]; });
  def(String.prototype, 'at', function (i) { i = Math.trunc(i) || 0; if (i < 0) i += this.length; return this.charAt(i); });
  def(String.prototype, 'replaceAll', function (a, b) {
    if (a instanceof RegExp) return this.replace(a, b);
    return this.split(String(a)).join(b);
  });
  def(String.prototype, 'trimStart', function () { return this.replace(/^\s+/, ''); });
  def(String.prototype, 'trimEnd', function () { return this.replace(/\s+$/, ''); });
  def(Object, 'fromEntries', function (it) {
    var o = {};
    var arr = Array.isArray(it) ? it : Array.from(it);
    for (var i = 0; i < arr.length; i++) o[arr[i][0]] = arr[i][1];
    return o;
  });
  if (w.Promise) {
    def(Promise, 'allSettled', function (ps) {
      return Promise.all(Array.prototype.map.call(ps, function (p) {
        return Promise.resolve(p).then(function (v) { return { status: 'fulfilled', value: v }; },
          function (e) { return { status: 'rejected', reason: e }; });
      }));
    });
    def(Promise.prototype, 'finally', function (f) {
      var P = this.constructor;
      return this.then(function (v) { return P.resolve(f()).then(function () { return v; }); },
        function (e) { return P.resolve(f()).then(function () { throw e; }); });
    });
  }

  function el(id) { return document.getElementById(id); }

  function chromeVersion() {
    var m = /(?:Chrome|CriOS)\/(\d+[\d.]*)/.exec(navigator.userAgent || '');
    return m ? m[1] : 'unknown';
  }

  function diag(extra) {
    var d = el('boot-diag');
    if (!d) return;
    var txt = 'Stage / مرحله: ' + stage + '\n' +
      (errors.length ? 'Error / خطا: ' + errors.join(' | ') + '\n' : '') +
      (extra ? extra + '\n' : '') +
      'WebView/Chrome: ' + chromeVersion() + '\n' +
      'Screen: ' + (w.innerWidth || 0) + 'x' + (w.innerHeight || 0) + ' @' + (w.devicePixelRatio || 1) + '\n' +
      'Elapsed: ' + Math.round((new Date().getTime() - t0) / 1000) + ' s\n' +
      'Bridge: ' + (w.FMB ? 'yes' : 'no');
    d.textContent = txt;
    d.hidden = false;
    var m = el('boot-msg');
    if (m) m.textContent = 'Startup problem – please send a screenshot / مشکل در شروع – لطفاً اسکرین‌شات بفرستید';
    var s = document.querySelector('.boot-spin');
    if (s) s.style.display = 'none';
    var b = el('boot');
    if (b) b.style.display = 'flex';
  }

  function fail(msg) {
    if (finished) return;
    errors.push(String(msg).slice(0, 300));
    diag();
  }

  w.__boot = {
    step: function (name) {
      stage = name;
      var m = el('boot-msg');
      if (m && !errors.length) m.textContent = 'Loading… ' + name + ' / در حال بارگذاری…';
    },
    done: function () {
      finished = true;
      var b = el('boot');
      if (b && b.parentNode) { b.className += ' boot-out'; setTimeout(function () { if (b.parentNode) b.parentNode.removeChild(b); }, 260); }
    },
    fail: fail
  };

  w.addEventListener('error', function (e) {
    var t = e.target;
    if (t && t !== w && (t.src || t.href)) fail('failed to load ' + (t.src || t.href));
    else fail((e.message || 'error') + (e.lineno ? ' @' + e.lineno + ':' + e.colno : ''));
  }, true);
  w.addEventListener('unhandledrejection', function (e) {
    var r = e && e.reason;
    fail('promise: ' + (r && r.message ? r.message : r));
  });
  setTimeout(function () { if (!finished) diag('Still loading after 12 s'); }, 12000);
})();
