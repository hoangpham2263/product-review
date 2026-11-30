// Runs before first paint (blocking script in <head>): theme class from the hp-theme cookie (light | dark | system), sidebar state.
// KIT NOTE: the sidebar-state localStorage key is per tool. Set it with <html data-nav-key="mytool.nav"> or <meta name="nav-key" content="mytool.nav">;
// default "regen.nav". It must match the key the shell writes when the sidebar is collapsed (ui/js/app.js reads window.__navKey, set here).
//
// THEME (KIT): one switch, the `dark` class on <html>; every themed colour is a token on :root / html.dark (no prefers-color-scheme copies in CSS).
//   window.applyTheme(mode)  mode = "light" | "dark" | "system": writes the hp-theme cookie (+ localStorage hp-theme), toggles html.dark, sets color-scheme,
//                            fires `hp-theme-change` on document (detail.mode, detail.dark) and tells the other documents (BroadcastChannel "hp-theme",
//                            localStorage "hp-theme-sync" fallback). Receivers call it with {remote:true}, so nothing is re-posted.
//   window.themeMode()       the chosen mode. In "system" a matchMedia('(prefers-color-scheme: dark)') listener follows the OS live.
(function () {
  var root = document.documentElement, MODES = ["light", "dark", "system"], mq = null, ch = null;
  try { mq = window.matchMedia("(prefers-color-scheme: dark)"); } catch (e) { /* no matchMedia */ }
  function cookieMode() { var m = document.cookie.match(/(?:^|; )hp-theme=([^;]*)/); return m && MODES.indexOf(m[1]) >= 0 ? m[1] : "system"; }
  function announce(mode, dark) { try { document.dispatchEvent(new CustomEvent("hp-theme-change", { detail: { mode: mode, dark: dark } })); } catch (e) { /* old browser */ } }
  function paint(mode) {
    var dark = mode === "dark" || (mode === "system" && !!mq && mq.matches);
    root.classList.toggle("dark", dark);
    root.style.colorScheme = dark ? "dark" : "light";
    return dark;
  }
  window.themeMode = cookieMode;
  window.applyTheme = function (mode, opts) {
    if (MODES.indexOf(mode) < 0) mode = "system";
    try { document.cookie = "hp-theme=" + mode + "; Path=/; Max-Age=31536000; SameSite=Lax"; } catch (e) { /* cookies off */ }
    try { localStorage.setItem("hp-theme", mode); } catch (e) { /* private mode */ }
    announce(mode, paint(mode));
    if (!(opts && opts.remote)) {
      try { if (ch) ch.postMessage(mode); } catch (e) { /* channel closed */ }
      try { localStorage.setItem("hp-theme-sync", JSON.stringify({ mode: mode, t: Date.now() })); } catch (e) { /* private mode */ }
    }
  };
  try {
    paint(cookieMode());
    if (mq) {
      var onOs = function () { if (cookieMode() === "system") announce("system", paint("system")); };
      if (mq.addEventListener) mq.addEventListener("change", onOs); else if (mq.addListener) mq.addListener(onOs);
    }
    if (window.BroadcastChannel) {
      ch = new BroadcastChannel("hp-theme");
      ch.onmessage = function (e) { if (MODES.indexOf(e.data) >= 0) window.applyTheme(e.data, { remote: true }); };
    }
    window.addEventListener("storage", function (e) {
      if (e.key !== "hp-theme-sync" || !e.newValue) return;
      try { var o = JSON.parse(e.newValue); if (o && MODES.indexOf(o.mode) >= 0) window.applyTheme(o.mode, { remote: true }); } catch (x) { /* bad value */ }
    });
    var meta = document.querySelector('meta[name="nav-key"]');
    var key = root.getAttribute("data-nav-key") || (meta && meta.content) || "regen.nav";
    window.__navKey = key;
    if (localStorage.getItem(key) === "collapsed") root.dataset.nav = "collapsed";
  } catch (e) { /* defaults */ }
})();
