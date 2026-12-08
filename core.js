/* core.js: shared by every page.
   The only network requests this site makes are to the relay named in config.js.
   Everything that comes back from the relay is treated as untrusted. */
(function () {
  "use strict";

  var C = window.IDEAS_CONFIG || {};
  var qs;
  try { qs = new URLSearchParams(location.search); } catch (e) { qs = { get: function () { return null; } }; }

  var LOCAL = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname);
  var TOPIC = String(C.TOPIC || "");
  var RELAY = String(C.RELAY || "https://ntfy.sh").replace(/\/+$/, "");

  /* Test hooks. A test topic must be named ideas-test-...; the relay can only be
     pointed elsewhere from a page served on this computer. */
  var qt = qs.get("topic");
  if (qt && /^ideas-test-[a-z0-9]{4,40}$/.test(qt)) TOPIC = qt;
  if (qs.get("offline") === "1") RELAY = "https://relay.invalid";
  var qrl = qs.get("relay");
  if (LOCAL && qrl && /^http:\/\/(localhost|127\.0\.0\.1):\d{2,5}$/.test(qrl)) RELAY = qrl;

  /* Font check: ?font=narrow or ?font=arial shows the page as a device without Bahnschrift would. */
  var qf = qs.get("font");
  if (qf === "narrow") document.documentElement.classList.add("f-narrow");
  if (qf === "arial") document.documentElement.classList.add("f-arial");
  if (qf === "wide") document.documentElement.classList.add("f-wide");

  var NS = "ideas:" + TOPIC + ":";

  function load(key, fallback) {
    try {
      var s = localStorage.getItem(key);
      if (s === null || s === undefined) return fallback;
      var v = JSON.parse(s);
      return v === null || v === undefined ? fallback : v;
    } catch (e) { return fallback; }
  }
  function save(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); } catch (e) { /* private mode: carry on */ }
  }

  function rid(n) {
    var a = "abcdefghijklmnopqrstuvwxyz0123456789", out = "", i;
    var buf = new Uint8Array(n);
    try { (window.crypto || window.msCrypto).getRandomValues(buf); }
    catch (e) { for (i = 0; i < n; i++) buf[i] = Math.floor(Math.random() * 256); }
    for (i = 0; i < n; i++) out += a.charAt(buf[i] % 36);
    return out;
  }

  /* One random id per device (and a separate one for the board). No names, nothing personal. */
  function deviceId(role) {
    var key = role === "board" ? "ideas:board-id" : "ideas:device-id";
    var id = load(key, null);
    if (typeof id !== "string" || !/^[a-z0-9]{16,32}$/.test(id)) { id = rid(20); save(key, id); }
    return id;
  }

  /* ---------- validation of anything that arrives ---------- */

  var TEAMS = { A: 1, B: 1, C: 1, D: 1 };
  var SOURCES = { above: 1, below: 1, like: 1, mate: 1 };
  var LIMITS = { heard: 60, ask: 200, ai: 240 };

  function cleanText(s, max) {
    if (typeof s !== "string") return null;
    s = s.replace(/[\u0000-\u001F\u007F-\u009F\u200B-\u200F\u2028-\u202E\u2060-\u206F\uFEFF]/g, " ")
         .replace(/\s+/g, " ").trim();
    if (!s) return null;
    var arr = Array.from ? Array.from(s) : s.split("");
    if (arr.length > max) s = arr.slice(0, max).join("").trim();
    return s || null;
  }
  function int(n, lo, hi) {
    return (typeof n === "number" && isFinite(n) && Math.floor(n) === n && n >= lo && n <= hi) ? n : null;
  }

  /* Takes one raw relay event; returns a clean message object or null. */
  function parse(ev) {
    if (!ev || typeof ev !== "object" || ev.event !== "message") return null;
    if (typeof ev.message !== "string" || ev.message.length > 1500) return null;
    if (ev.attachment) return null;
    var id = (typeof ev.id === "string" && /^[A-Za-z0-9_-]{1,40}$/.test(ev.id)) ? ev.id : null;
    var time = int(ev.time, 1, 4102444800);
    if (!id || time === null) return null;
    var o;
    try { o = JSON.parse(ev.message); } catch (e) { return null; }
    if (!o || typeof o !== "object" || Array.isArray(o) || o.v !== 1) return null;
    if (typeof o.d !== "string" || !/^[a-z0-9]{8,32}$/.test(o.d)) return null;
    var m = { id: id, time: time, d: o.d, k: o.k };
    var n, t;
    switch (o.k) {
      case "c0":
        n = int(o.n, 1, 7); if (n === null) return null; m.n = n; return m;
      case "heard":
        t = cleanText(o.t, LIMITS.heard); if (!t) return null; m.t = t; return m;
      case "pred":
      case "score":
        n = int(o.n, 0, 6);
        if (n === null || typeof o.team !== "string" || !TEAMS[o.team]) return null;
        m.n = n; m.team = o.team; return m;
      case "end":
        n = (o.n === undefined || o.n === null) ? null : int(o.n, 1, 7);
        if (o.n !== undefined && o.n !== null && n === null) return null;
        var src = (o.src === undefined || o.src === null) ? null : (typeof o.src === "string" && SOURCES[o.src] ? o.src : false);
        if (src === false) return null;
        if (n === null && src === null) return null;
        m.n = n; m.src = src; return m;
      case "ask":
        t = cleanText(o.t, LIMITS.ask);
        if (!t || typeof o.team !== "string" || !TEAMS[o.team]) return null;
        m.t = t; m.team = o.team; return m;
      case "ai":
        n = int(o.n, 0, 6); t = cleanText(o.t, LIMITS.ai);
        if (n === null || typeof o.team !== "string" || !TEAMS[o.team]) return null;
        m.n = n; m.team = o.team; m.t = t || ""; return m;
      case "unlock":
        return m;
      case "session":
        n = int(o.since, 1500000000, 4102444800); if (n === null) return null; m.since = n; return m;
      default:
        return null; /* unknown kinds are ignored */
    }
  }

  /* ---------- the relay ---------- */

  function url(path) { return RELAY + "/" + encodeURIComponent(TOPIC) + (path || ""); }

  function fetchT(u, opts, ms) {
    var ctl = (typeof AbortController !== "undefined") ? new AbortController() : null;
    var timer = setTimeout(function () { if (ctl) { try { ctl.abort(); } catch (e) {} } }, ms || 8000);
    opts = opts || {};
    if (ctl) opts.signal = ctl.signal;
    return fetch(u, opts).then(
      function (r) { clearTimeout(timer); return r; },
      function (e) { clearTimeout(timer); throw e; }
    );
  }

  /* One poll. since: "all", a unix time, or a message id. Resolves to
     { msgs: clean messages (at most 200, oldest first), lastId }. */
  function poll(since) {
    var u = url("/json?poll=1&since=" + encodeURIComponent(since || "all"));
    return fetchT(u, { cache: "no-store" }, 9000).then(function (r) {
      if (!r.ok) { var err = new Error("relay"); err.status = r.status; throw err; }
      return r.text();
    }).then(function (txt) {
      if (txt.length > 600000) txt = txt.slice(-600000);
      var lines = txt.split("\n");
      if (lines.length > 600) lines = lines.slice(-600);
      var msgs = [], lastId = null, i, ev, m;
      for (i = 0; i < lines.length; i++) {
        if (!lines[i]) continue;
        try { ev = JSON.parse(lines[i]); } catch (e) { continue; }
        if (ev && typeof ev.id === "string" && /^[A-Za-z0-9_-]{1,40}$/.test(ev.id)) lastId = ev.id;
        m = parse(ev);
        if (m) msgs.push(m);
      }
      if (msgs.length > 200) msgs = msgs.slice(-200);
      return { msgs: msgs, lastId: lastId };
    });
  }

  /* A patient sender. Messages wait in a small queue kept in localStorage.
     One at a time; on any failure it waits and tries again (2 s, 4 s, 8 s ... up to a minute;
     slower after a "too many requests" answer). It never throws and never shows an error.
     onDone(key, result) fires after a message is accepted; onState() after any change. */
  function Sender(name, onDone, onState) {
    var KEY = NS + "outbox:" + name;
    var q = load(KEY, []);
    if (!Array.isArray(q)) q = [];
    var timer = null, busy = false, fails = 0, lastStatus = 0;
    var self = {
      put: function (key, obj) {
        q = q.filter(function (x) { return x.key !== key; });
        q.push({ key: key, body: JSON.stringify(obj) });
        if (q.length > 40) q = q.slice(-40);
        save(KEY, q); fire(); kick(0);
      },
      drop: function (key) {
        q = q.filter(function (x) { return x.key !== key; });
        save(KEY, q); fire();
      },
      pending: function (key) {
        for (var i = 0; i < q.length; i++) if (q[i].key === key) return true;
        return false;
      },
      queued: function (key) { /* the text waiting to go for this key, or null */
        for (var i = 0; i < q.length; i++) if (q[i].key === key) return q[i].body;
        return null;
      },
      size: function () { return q.length; },
      waiting: function () { return fails > 0 && q.length > 0; },
      lastStatus: function () { return lastStatus; },
      nudge: function () { if (q.length && !busy) kick(0); }
    };
    function fire() { if (onState) { try { onState(); } catch (e) {} } }
    function kick(delay) { if (timer) clearTimeout(timer); timer = setTimeout(run, delay); }
    function run() {
      timer = null;
      if (busy || !q.length) return;
      busy = true;
      var item = q[0];
      fetchT(url(""), { method: "POST", body: item.body, cache: "no-store" }, 9000).then(function (r) {
        lastStatus = r.status;
        if (r.status === 429 || r.status >= 500) { var e = new Error("later"); e.status = r.status; throw e; }
        if (!r.ok) return { refused: true };           /* a message the relay will never take */
        return r.json().then(function (j) { return j || {}; }, function () { return {}; });
      }).then(function (res) {
        busy = false; fails = 0;
        q = q.filter(function (x) { return x !== item; });
        save(KEY, q);
        if (onDone && !res.refused) { try { onDone(item.key, res, item.body); } catch (e) {} }
        fire();
        if (q.length) kick(300);
      }).catch(function (e) {
        busy = false; fails++;
        if (!e || !e.status) lastStatus = 0;
        var base = (e && e.status === 429) ? 10000 : 2000;
        var wait = Math.min(60000, base * Math.pow(2, Math.min(fails - 1, 6)));
        wait = wait * (0.75 + Math.random() * 0.5);
        fire();
        kick(wait);
      });
    }
    window.addEventListener("online", function () { self.nudge(); });
    document.addEventListener("visibilitychange", function () { if (!document.hidden) self.nudge(); });
    if (q.length) kick(500);
    return self;
  }

  /* Shrinks an element's font-size (in CSS pixels) until fits() is true. */
  function fitFont(el, maxPx, minPx, fits) {
    var size = maxPx, guard = 0;
    el.style.fontSize = size + "px";
    while (size > minPx && !fits() && guard < 80) {
      size = Math.max(minPx, size * 0.94);
      el.style.fontSize = size + "px";
      guard++;
    }
    return size;
  }

  var unlockAt = Date.parse(C.UNLOCK_AT || "");
  if (isNaN(unlockAt)) unlockAt = Date.UTC(2026, 11, 8, 15, 57, 0);

  window.Ideas = {
    config: C, qs: qs, TOPIC: TOPIC, RELAY: RELAY, NS: NS, LOCAL: LOCAL,
    load: load, save: save, rid: rid, deviceId: deviceId,
    parse: parse, cleanText: cleanText, int: int, LIMITS: LIMITS,
    url: url, poll: poll, Sender: Sender, fitFont: fitFont,
    unlockAt: unlockAt
  };
})();
