/* The one place for settings. Every page loads this file first.
   After changing SITE_URL, run:  ..\venv\Scripts\python build.py   (it redraws the QR codes). */
window.IDEAS_CONFIG = {
  /* The class topic on the relay. Made once, at random. Anyone who knows it can post to it. */
  TOPIC: "ideas-aamqi8kx9ngi9dczr1kr8f",

  /* The message relay. If this changes, change connect-src in the three .html files too. */
  RELAY: "https://ntfy.sh",

  /* Where the phone page lives. The QR codes and the printed address are built from this. */
  SITE_URL: "https://ken10677.github.io/ideas/",

  /* true shows the optional "what does a machine predict" box under step 3. */
  ASK_ENABLED: false,

  /* true shows "Try it on a machine" in the take-home section; false leaves it out of the page entirely. */
  AI_HOME: true,

  /* The take-home section opens by itself at this moment (10:57 AM Eastern, Dec 8 2026). */
  UNLOCK_AT: "2026-12-08T10:57:00-05:00"
};
