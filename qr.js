/* qr.js: keeps the huge address inside its column whatever font the computer has. No network. */
(function () {
  "use strict";
  var I = window.Ideas;
  var addr = document.getElementById("addr"), words = document.getElementById("words");
  if (!I || !addr || !words) return;
  function fit() {
    addr.style.fontSize = "";
    var max = parseFloat(getComputedStyle(addr).fontSize) || 60;
    I.fitFont(addr, max, max * 0.4, function () { return addr.scrollWidth <= words.clientWidth + 1; });
  }
  fit();
  window.addEventListener("resize", fit);
  document.addEventListener("keydown", function (e) {
    if ((e.key || "").toLowerCase() === "f") {
      try { if (document.fullscreenElement) document.exitFullscreen(); else document.documentElement.requestFullscreen(); } catch (x) {}
    }
  });
})();
