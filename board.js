/* board.js: the classroom projector.
   Holds one stream to the relay and also asks again every 15 seconds in case the stream drops.
   Never shows an error to the room: if the relay cannot be reached it says "offline" in small
   grey type and keeps what it has. The last state is kept in localStorage, so a reload loses nothing. */
(function () {
  "use strict";
  var I = window.Ideas;
  if (!I) return;

  var KEY = I.NS + "board";
  var me = I.deviceId("board");
  var st = I.load(KEY, null);
  if (!st || typeof st !== "object") st = {};
  if (!Array.isArray(st.log)) st.log = [];
  st.cut = (st.cut && typeof st.cut.time === "number") ? st.cut : null;
  st.view = (st.view >= 1 && st.view <= 4) ? st.view : 1;
  st.own = !!st.own;
  st.machine = !!st.machine;
  st.ai = (st.ai && typeof st.ai === "object") ? st.ai : null;
  st.unlocked = st.unlocked || 0;
  st.lastId = st.lastId || null;
  st.pend = st.pend || 0;
  function keep() { I.save(KEY, st); }

  var demo = I.qs.get("demo") === "1";
  var seen = {};
  st.log.forEach(function (m) { seen[m.id] = 1; });

  var TITLES = { 1: "What the room heard", 2: "Predicted. Got.", 3: "Where the best ideas came from", 4: "Confident?" };
  var SRC = [["above", "Above the halfway mark"], ["below", "Below the halfway mark"], ["like", "The what-it's-like list"], ["mate", "Something a teammate said"]];
  var MACHINE_LINE = "Speech-recognition software heard: \u201COh my God!\u201D";

  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined && text !== null) e.textContent = String(text);
    return e;
  }
  function U() { return Math.min(window.innerWidth / 100, window.innerHeight / 56.25); }
  var $view = document.getElementById("view");
  var $vt = document.getElementById("vt");
  var $say = document.getElementById("say");
  var $keys = document.getElementById("keys");

  /* ---------- taking messages in ---------- */

  function setCut(time, id) {
    st.cut = { time: time, id: id || null };
    st.log = st.log.filter(function (x) { return x.time >= time; });
    if (st.unlocked && st.unlocked < time) st.unlocked = 0;
  }

  /* Returns true if the board changed. */
  function accept(m) {
    if (!m || seen[m.id]) return false;
    if (m.k === "session") {
      if (m.d === me) {
        if (st.pend && m.since === st.pend && !(st.cut && st.cut.id)) { setCut(m.time, m.id); seen[m.id] = 1; return true; }
        return false;
      }
      if (st.own) return false;                       /* this board runs its own sessions */
      if (st.cut && m.time <= st.cut.time) return false;
      setCut(m.time, m.id); seen[m.id] = 1;
      return true;
    }
    if (st.cut && m.time < st.cut.time) return false; /* older than the session: ignored */
    if (m.k === "unlock") {
      seen[m.id] = 1;
      if (m.time > st.unlocked) { st.unlocked = m.time; return true; }
      return false;
    }
    var key = (m.k === "ai") ? "ai|" + m.team : m.k + "|" + m.d;
    for (var i = 0; i < st.log.length; i++) {
      if (st.log[i].key === key) {
        if (st.log[i].time > m.time) { seen[m.id] = 1; return false; }
        st.log.splice(i, 1);
        break;
      }
    }
    m.key = key;
    st.log.push(m);
    seen[m.id] = 1;
    while (st.log.length > 200) st.log.shift();
    return true;
  }

  function takeAll(msgs) {
    var changed = false;
    for (var i = 0; i < msgs.length; i++) if (accept(msgs[i])) changed = true;
    return changed;
  }

  /* ---------- demo data (never sent anywhere) ---------- */

  function demoLog() {
    var out = [], t = 1, i;
    function add(d, k, o) { o.id = "demo" + (t++); o.time = t; o.d = d; o.k = k; out.push(o); }
    var heard = ["A bird, maybe", "R2-D2", "Someone whistling through a straw", "A dial-up modem", "Whistles. No words.", "A slide whistle falling over", "Wind in a gate", "Aliens, politely"];
    var c0 = [3, 4, 4, 5, 2, 5, 4, 6], c1 = [4, 5, 5, 6, 4, 5, 6, 6];
    var src = ["below", "mate", "below", "above", "below", "like", "mate", "below"];
    for (i = 0; i < 8; i++) {
      add("demo" + i, "c0", { n: c0[i] });
      add("demo" + i, "heard", { t: heard[i] });
      add("demo" + i, "end", { n: c1[i], src: src[i] });
    }
    add("demo0", "pred", { team: "A", n: 5 }); add("demo0", "score", { team: "A", n: 3 });
    add("demo3", "pred", { team: "B", n: 6 }); add("demo3", "score", { team: "B", n: 6 });
    add("demo6", "pred", { team: "C", n: 4 }); add("demo6", "score", { team: "C", n: 5 });
    add("demoai", "ai", { team: "A", n: 4, t: "" });
    return out;
  }

  /* ---------- working it out ---------- */

  function derive() {
    var log = (demo ? demoLog() : st.log).slice().sort(function (a, b) { return a.time - b.time; });
    var d = { heard: [], teams: {}, src: { above: 0, below: 0, like: 0, mate: 0 }, c0: [0, 0, 0, 0, 0, 0, 0, 0], c1: [0, 0, 0, 0, 0, 0, 0, 0], phones: 0 };
    var phones = {};
    function team(t) { return d.teams[t] || (d.teams[t] = { pred: null, score: null, ai: null }); }
    log.forEach(function (m) {
      if (m.k !== "ai") phones[m.d] = 1;
      if (m.k === "heard") d.heard.push(m.t);
      else if (m.k === "c0") d.c0[m.n]++;
      else if (m.k === "end") { if (m.n) d.c1[m.n]++; if (m.src) d.src[m.src]++; }
      else if (m.k === "pred") team(m.team).pred = m.n;
      else if (m.k === "score") team(m.team).score = m.n;
      else if (m.k === "ai") team(m.team).ai = m.n;
    });
    d.phones = Object.keys(phones).length;
    return d;
  }

  /* ---------- drawing ---------- */

  function empty(flow) { return el("p", "empty voice" + (flow ? " flow" : ""), "Nothing yet."); }

  function drawHeard(d) {
    if (!d.heard.length && !st.machine) { $view.appendChild(empty()); return; }
    var box = el("div", "heard"), inner = el("div", "in");
    d.heard.forEach(function (t) { inner.appendChild(el("p", "", t)); });
    if (st.machine) inner.appendChild(el("p", "machine", MACHINE_LINE));
    box.appendChild(inner);
    $view.appendChild(box);
    var u = U();
    I.fitFont(inner, 8.4 * u, 2.2 * u, function () { return inner.offsetHeight <= box.clientHeight; });
  }

  function drawPG(d) {
    var names = Object.keys(d.teams).sort();
    var rows = names.map(function (n) { return { name: "Team " + n, pred: d.teams[n].pred, score: d.teams[n].score, ai: d.teams[n].ai }; });
    if (st.ai) rows.push({ name: "Team AI", pred: st.ai.p, score: st.ai.g, ai: null });
    if (!rows.length) { $view.appendChild(empty()); return; }
    var anyAI = rows.some(function (r) { return r.ai !== null && r.ai !== undefined; });
    var box = el("div", "pg");
    var head = el("div", "r head");
    ["", "Predicted", "Got", "The gap", anyAI ? "The machine said" : ""].forEach(function (t) { head.appendChild(el("div", "", t)); });
    box.appendChild(head);
    $view.appendChild(box);
    var u = U();
    var size = Math.min(11.4 * u, (($view.clientHeight - head.offsetHeight) / rows.length) * 0.9);
    function num(v, cls) {
      var has = (v !== null && v !== undefined);
      return el("div", cls + (has ? "" : " none"), has ? v : "\u2013");
    }
    rows.forEach(function (r) {
      var row = el("div", "r");
      row.style.fontSize = size + "px";
      row.appendChild(el("div", "team", r.name));
      row.appendChild(num(r.pred, "num"));
      row.appendChild(num(r.score, "num"));
      var gap = el("div", "gap");
      if (r.pred !== null && r.pred !== undefined && r.score !== null && r.score !== undefined) {
        var g = r.score - r.pred;
        gap.appendChild(document.createTextNode(String(Math.abs(g))));
        gap.appendChild(el("small", "", g === 0 ? "as predicted" : (g < 0 ? "fewer than predicted" : "more than predicted")));
        if (g === 0) gap.className = "gap zero";
      }
      row.appendChild(gap);
      var mach = el("div", "mach");
      if (r.ai !== null && r.ai !== undefined) mach.textContent = String(r.ai);
      row.appendChild(mach);
      box.appendChild(row);
    });
  }

  function drawFrom(d) {
    var box = el("div", "from");
    var max = 0, total = 0;
    SRC.forEach(function (s) { max = Math.max(max, d.src[s[0]]); total += d.src[s[0]]; });
    if (!total) box.appendChild(empty(true));
    SRC.forEach(function (s) {
      var n = d.src[s[0]];
      var row = el("div", "r" + (n === 0 ? " zero" : "") + (n > 0 && n === max ? " top" : ""));
      row.appendChild(el("div", "lab", s[1]));
      var track = el("div", "track"), bar = el("div", "bar");
      bar.style.width = (max ? (n / max) * 100 : 0) + "%";
      track.appendChild(bar); row.appendChild(track);
      row.appendChild(el("div", "cnt", n));
      box.appendChild(row);
    });
    $view.appendChild(box);
    /* a wider fallback font must not push a label under its bar */
    var labs = box.querySelectorAll(".lab"), u = U(), size = 3.1 * u, guard = 0, i;
    function fits() {
      for (var j = 0; j < labs.length; j++) if (labs[j].scrollWidth > labs[j].clientWidth + 1) return false;
      return true;
    }
    while (!fits() && size > 1.8 * u && guard++ < 40) {
      size *= 0.95;
      for (i = 0; i < labs.length; i++) labs[i].style.fontSize = size + "px";
    }
  }

  function drawConf(d) {
    var box = el("div", "conf");
    var max = 1, i;
    for (i = 1; i <= 7; i++) max = Math.max(max, d.c0[i], d.c1[i]);
    function row(cls, label, counts) {
      var n = 0, sum = 0, j;
      for (j = 1; j <= 7; j++) { n += counts[j]; sum += counts[j] * j; }
      var r = el("div", "r cnt " + cls);
      var who = el("div", "who");
      who.appendChild(el("b", "", label));
      who.appendChild(el("i", "", n ? (n + (n === 1 ? " answer" : " answers") + " \u00B7 average " + (sum / n).toFixed(1)) : "nothing yet"));
      r.appendChild(who);
      for (j = 1; j <= 7; j++) {
        var c = el("div", "c" + (counts[j] ? "" : " zero"));
        c.appendChild(el("b", "", counts[j]));
        var s = el("s"); s.style.width = (counts[j] / max) * 78 + "%";
        c.appendChild(s);
        r.appendChild(c);
      }
      return r;
    }
    box.appendChild(row("start", "At the start", d.c0));
    var sc = el("div", "r scale");
    sc.appendChild(el("div", ""));
    for (i = 1; i <= 7; i++) {
      var c = el("div", "c", i);
      c.appendChild(el("em", "voice", i === 1 ? "not at all" : (i === 7 ? "very" : "")));
      sc.appendChild(c);
    }
    box.appendChild(sc);
    box.appendChild(row("end", "At the end", d.c1));
    $view.appendChild(box);
  }

  var net = { sse: false, lastOk: 0 };
  /* live = something reached us from the relay in the last minute, and it is not the case
     that both the stream and the last poll have failed. */
  function isLive() {
    if (!net.sse && pollFails > 0) return false;
    return Date.now() - net.lastOk < 60000;
  }

  function paintStat(d) {
    d = d || derive();
    var live = isLive();
    document.getElementById("stat").className = "stat" + (live ? " live" : "");
    document.getElementById("net").textContent = live ? "live" : "offline";
    document.getElementById("phones").textContent =
      d.phones === 0 ? "no phones yet" : (d.phones === 1 ? "1 phone has answered" : d.phones + " phones have answered");
    var extra = [];
    if (demo) extra.push("demo data");
    if (st.unlocked) extra.push("take-home open");
    document.getElementById("extra").textContent = extra.join(" \u00B7 ");
  }

  function render() {
    var d = derive();
    $vt.textContent = TITLES[st.view];
    var u0 = U(); /* keep the title clear of the QR corner whatever font this computer has */
    I.fitFont($vt, 5.4 * u0, 3 * u0, function () { return $vt.offsetWidth <= 75 * u0; });
    while ($view.firstChild) $view.removeChild($view.firstChild);
    if (st.view === 1) drawHeard(d);
    else if (st.view === 2) drawPG(d);
    else if (st.view === 3) drawFrom(d);
    else drawConf(d);
    var ticks = document.querySelectorAll(".rail span");
    for (var i = 0; i < ticks.length; i++) ticks[i].className = "t" + (i + 1) + (i + 1 === st.view ? " on" : "");
    var tabs = document.querySelectorAll(".tabs button");
    for (i = 0; i < tabs.length; i++) tabs[i].setAttribute("aria-current", tabs[i].getAttribute("data-view") === String(st.view) ? "true" : "false");
    paintStat(d);
  }

  var sayTimer = null;
  function say(text, ms) {
    if (sayTimer) clearTimeout(sayTimer);
    $say.textContent = text; $say.hidden = !text;
    if (text && ms !== 0) sayTimer = setTimeout(function () { $say.hidden = true; }, ms || 4500);
  }

  /* ---------- the relay ---------- */

  var sender = I.Sender("board", function (key, res, sentBody) {
    if (key === "session") {
      var o; try { o = JSON.parse(sentBody); } catch (e) { o = {}; }
      var t = I.int(res && res.time, 1, 4102444800);
      var id = (res && typeof res.id === "string" && /^[A-Za-z0-9_-]{1,40}$/.test(res.id)) ? res.id : null;
      if (t && id && o.since === st.pend) { setCut(t, id); seen[id] = 1; keep(); render(); }
    } else if (key === "unlock") {
      st.unlocked = I.int(res && res.time, 1, 4102444800) || Math.floor(Date.now() / 1000);
      keep(); paintStat();
      say("The take-home section is open on the phones.");
    }
  });

  var first = true, pollFails = 0, pollTimer = null;
  function pollOnce() {
    var since;
    if (first) since = st.cut ? String(st.cut.time) : "all";
    else since = st.lastId || (st.cut ? (st.cut.id || String(st.cut.time)) : "all");
    I.poll(since).then(function (res) {
      first = false; pollFails = 0; net.lastOk = Date.now();
      if (res.lastId) st.lastId = res.lastId;
      var changed = takeAll(res.msgs);
      keep();
      if (changed) render(); else paintStat();
      next();
    }, function () {
      pollFails++;
      paintStat();
      next();
    });
  }
  function next() {
    if (pollTimer) clearTimeout(pollTimer);
    var wait = pollFails ? Math.min(60000, 15000 * Math.pow(2, Math.min(pollFails - 1, 2))) : 15000;
    pollTimer = setTimeout(pollOnce, wait);
  }

  var sse = null, sseFails = 0;
  function openStream() {
    if (!window.EventSource) return;
    try { sse = new EventSource(I.url("/sse")); } catch (e) { sse = null; return; }
    sse.onopen = function () { net.sse = true; sseFails = 0; net.lastOk = Date.now(); paintStat(); };
    sse.onmessage = function (e) {
      net.lastOk = Date.now();
      if (typeof e.data !== "string" || e.data.length > 6000) return;
      var ev; try { ev = JSON.parse(e.data); } catch (x) { return; }
      var m = I.parse(ev);
      if (m && accept(m)) { keep(); render(); }
    };
    sse.addEventListener("keepalive", function () { net.lastOk = Date.now(); });
    sse.onerror = function () {
      net.sse = false;
      try { sse.close(); } catch (e) {}
      sse = null; sseFails++;
      paintStat();
      setTimeout(openStream, Math.min(120000, 15000 * Math.pow(2, Math.min(sseFails - 1, 3))));
    };
  }

  /* ---------- keys ---------- */

  var armed = { key: null, timer: null };
  function arm(key, text) {
    if (armed.key === key) { disarm(); return true; }
    disarm();
    armed.key = key;
    armed.timer = setTimeout(function () { armed.key = null; say(""); }, 5000);
    say(text, 5000);
    return false;
  }
  function disarm() { if (armed.timer) clearTimeout(armed.timer); armed.key = null; armed.timer = null; }

  function newSession() {
    var now = Math.floor(Date.now() / 1000);
    st.own = true; st.pend = now;
    st.cut = { time: now, id: null };
    st.log = []; st.machine = false; st.ai = null; st.unlocked = 0;
    keep(); render();
    sender.put("session", { v: 1, d: me, k: "session", since: now });
    say("New session. The board is clear.");
  }

  var entry = null; /* typing Team AI's numbers */
  function entryKey(e) {
    var k = e.key;
    if (k === "Escape") { entry = null; say(""); return; }
    if ((k === "Backspace" || k === "Delete") && entry.p === null) { st.ai = null; entry = null; keep(); render(); say("Team AI's row is gone."); return; }
    if (k === "Enter" && entry.p !== null) { st.ai = { p: entry.p, g: null }; entry = null; st.view = 2; keep(); render(); say(""); return; }
    if (/^[0-6]$/.test(k)) {
      if (entry.p === null) { entry.p = Number(k); say("Team AI predicted " + k + ". Got? Press 0 to 6. Enter leaves it open.", 0); }
      else { st.ai = { p: entry.p, g: Number(k) }; entry = null; st.view = 2; keep(); render(); say(""); }
    }
  }

  function setView(v) { st.view = v; keep(); render(); }
  function toggleKeys(show) { $keys.hidden = (show === undefined) ? !$keys.hidden : !show; }

  document.addEventListener("keydown", function (e) {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    var k = e.key;
    if (entry) { e.preventDefault(); entryKey(e); return; }
    if (k === "Escape") { toggleKeys(false); disarm(); say(""); return; }
    if (k === "?" || k === "/") { toggleKeys(); return; }
    if (!$keys.hidden) { toggleKeys(false); }
    if (k >= "1" && k <= "4") { setView(Number(k)); return; }
    var c = (k || "").toLowerCase();
    if (c === "m") { st.machine = !st.machine; st.view = 1; keep(); render(); }
    else if (c === "a") { entry = { p: null }; st.view = 2; keep(); render(); say("Team AI. Predicted? Press 0 to 6. Backspace removes the row. Esc leaves.", 0); }
    else if (c === "n") { if (arm("n", "Press N again to start a new session. Everything on the board is cleared.")) newSession(); }
    else if (c === "u") { if (arm("u", "Press U again to open the take-home section on every phone.")) { sender.put("unlock", { v: 1, d: me, k: "unlock" }); say("Opening the take-home section."); } }
    else if (c === "d") { demo = !demo; render(); }
    else if (c === "f") {
      try {
        if (document.fullscreenElement) document.exitFullscreen();
        else document.documentElement.requestFullscreen();
      } catch (x) {}
    }
  });

  document.querySelector(".tabs").addEventListener("click", function (e) {
    var b = e.target.closest ? e.target.closest("button") : null;
    if (!b) return;
    var v = b.getAttribute("data-view");
    if (v === "keys") toggleKeys(); else { toggleKeys(false); setView(Number(v)); }
    b.blur();
  });
  $keys.addEventListener("click", function () { toggleKeys(false); });

  var resizeTimer = null;
  window.addEventListener("resize", function () { if (resizeTimer) clearTimeout(resizeTimer); resizeTimer = setTimeout(render, 120); });

  /* ---------- start ---------- */

  var qv = Number(I.qs.get("view"));
  if (qv >= 1 && qv <= 4) st.view = qv;
  render();
  pollOnce();
  openStream();
  setInterval(function () { paintStat(); }, 5000);

  /* for the tests in RESULT.md; harmless otherwise */
  window.IdeasBoard = { state: st, accept: accept, render: render, sender: sender, net: net };
})();
