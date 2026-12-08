/* phone.js: the page the room opens. Frugal with the relay:
   one poll when the page opens, then a poll only when something is being waited for,
   and never more often than every 20 seconds. No open stream. */
(function () {
  "use strict";
  var I = window.Ideas;
  if (!I) return;

  var KEY = I.NS + "phone";
  var me = I.deviceId("phone");
  var st = I.load(KEY, null);
  if (!st || typeof st !== "object") st = {};
  st.ans = st.ans || {};
  st.sent = st.sent || {};
  st.sentTime = st.sentTime || {};
  st.session = st.session || 0;
  st.unlockTime = st.unlockTime || 0;
  st.lastId = st.lastId || null;
  st.ai = st.ai || null;
  st.askUntil = st.askUntil || 0;
  function keep() { I.save(KEY, st); }

  function $(sel, root) { return (root || document).querySelector(sel); }
  function $all(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }

  function team() {
    return (st.ans.pred && st.ans.pred.team) || (st.ans.score && st.ans.score.team) || null;
  }

  var STEPS = [
    { kind: "c0", id: "step-c0", build: function (a) { return a.n != null ? { n: a.n } : null; } },
    { kind: "heard", id: "step-heard", build: function (a) { var t = I.cleanText(a.t, I.LIMITS.heard); return t ? { t: t } : null; } },
    { kind: "pred", id: "step-pred", build: function (a) { return (a.team && a.n != null) ? { team: a.team, n: a.n } : null; } },
    { kind: "score", id: "step-score", build: function (a) { return (a.team && a.n != null) ? { team: a.team, n: a.n } : null; } },
    { kind: "end", id: "step-end", build: function (a) {
        if (a.n == null && !a.src) return null;
        var o = {}; if (a.n != null) o.n = a.n; if (a.src) o.src = a.src; return o; } },
    { kind: "ask", id: "step-ask", build: function (a) {
        var t = I.cleanText(a.t, I.LIMITS.ask), tm = team(); return (t && tm) ? { team: tm, t: t } : null; } }
  ];

  function body(step) {
    var o = step.build(st.ans[step.kind] || {});
    if (!o) return null;
    var m = { v: 1, d: me, k: step.kind };
    for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) m[k] = o[k];
    return JSON.stringify(m);
  }

  var sender = I.Sender("phone", function (key, res, sentBody) {
    st.sent[key] = sentBody;
    st.sentTime[key] = I.int(res && res.time, 1, 4102444800) || Math.floor(Date.now() / 1000);
    if (key === "ask") { st.ai = null; st.askUntil = Date.now() + 120000; waitForAnswer(); }
    keep();
  }, function () { paint(); });

  /* ---------- drawing ---------- */

  function paintStep(step) {
    var el = document.getElementById(step.id);
    if (!el) return;
    var a = st.ans[step.kind] || {};
    $all(":scope > [role=radiogroup]", el).forEach(function (g) {
      var f = g.getAttribute("data-field");
      $all(".opt", g).forEach(function (b) {
        b.setAttribute("aria-checked", String(a[f]) === b.getAttribute("data-v") && a[f] != null ? "true" : "false");
      });
    });
    var btn = $(":scope > .act > .send", el), status = $(":scope > .act > .status", el);
    var now = body(step), was = st.sent[step.kind] || null, pending = sender.pending(step.kind);
    var text = "";
    if (pending) text = sender.waiting() ? "Saved. It will send itself when the signal is back." : "Sending.";
    else if (was && now === was) text = "Sent. You can still change it.";
    else if (was && now) text = "Changed. Send it again?";
    else if (step.kind === "ask" && !team() && (a.t || "").trim()) text = "Pick your team letter above first.";
    if (step.kind === "ask" && !pending && was && now === was) {
      if (st.ai) text = "";
      else if (Date.now() < st.askUntil) text = "Asked. Waiting for the machine.";
      else text = "No answer. The machine is asleep.";
    }
    /* Send is live whenever what is on screen differs from what was last sent or is waiting to go. */
    btn.disabled = !now || now === (sender.queued(step.kind) || was);
    if (status.textContent !== text) status.textContent = text;
  }

  function paintAnswer() {
    var box = document.getElementById("ai-answer");
    if (!box) return;
    if (st.ai) {
      document.getElementById("ai-n").textContent = String(st.ai.n);
      document.getElementById("ai-t").textContent = st.ai.t || "";
      box.hidden = false;
    } else box.hidden = true;
  }

  function isOpen() {
    return st.unlockTime > 0 || Date.now() >= I.unlockAt || I.qs.get("after") === "1";
  }
  function paintHome() {
    var open = isOpen();
    document.getElementById("home").hidden = !open;
    document.getElementById("later").hidden = open;
  }

  function paint() {
    STEPS.forEach(paintStep);
    paintAnswer();
    paintHome();
  }

  /* ---------- input ---------- */

  STEPS.forEach(function (step) {
    var el = document.getElementById(step.id);
    if (!el) return;
    function ans() { return (st.ans[step.kind] = st.ans[step.kind] || {}); }

    $all(":scope > [role=radiogroup]", el).forEach(function (g) {
      var f = g.getAttribute("data-field");
      g.addEventListener("click", function (e) {
        var b = e.target.closest ? e.target.closest(".opt") : null;
        if (!b || !g.contains(b)) return;
        var v = b.getAttribute("data-v");
        ans()[f] = (f === "n") ? Number(v) : v;
        if (f === "team") { /* the same team letter carries to the other step */
          var other = step.kind === "pred" ? "score" : "pred";
          st.ans[other] = st.ans[other] || {};
          if (!st.ans[other].team || !st.sent[other]) st.ans[other].team = v;
        }
        keep(); paint();
      });
    });

    var line = $(":scope > input.line", el);
    if (line) {
      if (ans().t) line.value = ans().t;
      line.addEventListener("input", function () { ans().t = line.value; keep(); paint(); });
      line.addEventListener("keydown", function (e) { if (e.key === "Enter") { e.preventDefault(); go(); line.blur(); } });
    }

    function go() {
      var b = body(step);
      if (!b || b === (sender.queued(step.kind) || st.sent[step.kind])) return;
      sender.put(step.kind, JSON.parse(b));
    }
    $(":scope > .act > .send", el).addEventListener("click", go);
  });

  /* ---------- the relay, sparingly ---------- */

  var lastPollAt = 0, polling = false;

  function take(res) {
    var i, m, k;
    for (i = 0; i < res.msgs.length; i++) {
      m = res.msgs[i];
      if (m.k === "session") {
        if (m.time > st.session) {
          st.session = m.time;
          for (k in st.sentTime) {
            if (Object.prototype.hasOwnProperty.call(st.sentTime, k) && st.sentTime[k] < m.time) {
              delete st.sentTime[k]; delete st.sent[k]; delete st.ans[k];
              var inp = document.querySelector("#step-" + k + " > input.line");
              if (inp) inp.value = "";
            }
          }
          if (st.unlockTime && st.unlockTime < m.time) st.unlockTime = 0;
          if (st.ai && st.ai.time < m.time) st.ai = null;
        }
      } else if (m.k === "unlock") {
        if (m.time >= st.session && m.time > st.unlockTime) st.unlockTime = m.time;
      } else if (m.k === "ai") {
        if (st.sent.ask && m.team === team() && m.time >= st.session && m.time >= (st.sentTime.ask || 0)) {
          st.ai = { n: m.n, t: m.t, time: m.time };
        }
      }
    }
    if (res.lastId) st.lastId = res.lastId;
    keep(); paint();
  }

  /* Returns a promise if a poll went out, or null if it is too soon. */
  function refresh() {
    var now = Date.now();
    if (polling || now - lastPollAt < 20000) return null;
    lastPollAt = now; polling = true;
    return I.poll(st.lastId || "all").then(
      function (res) { polling = false; take(res); return true; },
      function () { polling = false; return false; }   /* quiet: paper works too */
    );
  }

  var askTimer = null;
  function waitForAnswer() {
    if (askTimer) clearInterval(askTimer);
    askTimer = setInterval(function () {
      if (st.ai || Date.now() >= st.askUntil) { clearInterval(askTimer); askTimer = null; paint(); return; }
      refresh();
    }, 20500);
  }

  var look = document.getElementById("look");
  var laterText = document.querySelector("#later p");
  var laterWords = laterText.textContent;
  var lookTimer = null;
  function lookOnceMore() { /* one quiet second look, as soon as the 20-second rule allows */
    if (lookTimer) return;
    var wait = Math.max(0, 20000 - (Date.now() - lastPollAt)) + 400;
    lookTimer = setTimeout(function () {
      lookTimer = null;
      if (isOpen()) { paintHome(); return; }
      var p = refresh();
      if (p) p.then(paintHome);
    }, wait);
  }
  look.addEventListener("click", function () {
    function verdict() {
      if (isOpen()) { paintHome(); return; }
      laterText.textContent = "Not yet. It opens when class ends.";
      setTimeout(function () { laterText.textContent = laterWords; }, 6000);
      lookOnceMore();
    }
    var p = refresh();
    if (p) p.then(verdict); else verdict();
  });

  document.addEventListener("visibilitychange", function () {
    if (document.hidden) return;
    paintHome();
    if (!isOpen() && Date.now() - lastPollAt > 120000) refresh(); /* coming back to the page, at most every two minutes */
  });
  setInterval(paintHome, 20000); /* the clock alone opens the last section at the set time */

  /* ---------- take it home ---------- */

  var audio = null, playing = null;
  var note = document.getElementById("play-note");
  function stopAll() {
    $all(".play").forEach(function (b) { b.classList.remove("on"); });
    playing = null;
  }
  $all(".play").forEach(function (b) {
    b.addEventListener("click", function () {
      var src = b.getAttribute("data-src");
      if (!audio) {
        audio = new Audio();
        audio.preload = "none";
        audio.addEventListener("ended", stopAll);
        audio.addEventListener("error", function () { stopAll(); note.textContent = "It isn't loading. Try again when you have a signal."; });
      }
      if (playing === b) { audio.pause(); stopAll(); return; }
      stopAll();
      audio.pause();
      note.textContent = "";
      audio.src = src;
      var p = audio.play();
      playing = b; b.classList.add("on");
      if (p && p.catch) p.catch(function () { if (playing === b) { stopAll(); note.textContent = "It isn't loading. Try again when you have a signal."; } });
    });
  });

  /* ---------- try it on a machine ----------
     Shown only when AI_HOME is true in config.js; otherwise taken out of the page.
     Nothing here is sent anywhere: the button only copies the text to this device's clipboard. */

  (function () {
    try {
      var box = document.getElementById("machine");
      if (!box) return;
      if (I.config.AI_HOME !== true) { box.parentNode.removeChild(box); return; }
      box.hidden = false;
      var btn = document.getElementById("machine-copy"), src = document.getElementById("machine-prompt");
      if (!btn || !src) return;
      var label = btn.textContent, timer = null;
      var say = function (word) {
        btn.textContent = word;
        if (timer) clearTimeout(timer);
        timer = setTimeout(function () { btn.textContent = label; timer = null; }, 2000);
      };
      /* The fallback: select the text, and copy it if the browser allows. If it does not,
         the text stays selected so the phone's own Copy can take it. */
      var oldWay = function () {
        var ok = false;
        try {
          var r = document.createRange(); r.selectNodeContents(src);
          var s = window.getSelection(); s.removeAllRanges(); s.addRange(r);
          ok = document.execCommand("copy") === true;
        } catch (e) { ok = false; }
        say(ok ? "Copied" : "Selected");
      };
      btn.addEventListener("click", function () {
        var text = src.textContent.replace(/\s+/g, " ").trim();
        try {
          if (navigator.clipboard && navigator.clipboard.writeText) {
            navigator.clipboard.writeText(text).then(function () { say("Copied"); }, oldWay);
            return;
          }
        } catch (e) { /* fall through */ }
        oldWay();
      });
    } catch (e) { /* the rest of the page does not depend on this block */ }
  })();

  /* ---------- start ---------- */

  if (I.config.ASK_ENABLED === true || (I.qs.get("ask") === "1")) {
    document.getElementById("step-ask").hidden = false;
  }
  paint();
  if (st.sent.ask && !st.ai && Date.now() < st.askUntil) waitForAnswer();
  refresh(); /* the one poll on load */

  /* for the tests in RESULT.md; harmless otherwise */
  window.IdeasPhone = { state: st, sender: sender, refresh: refresh };
})();
