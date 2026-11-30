// Runs before first paint (blocking script in <head>): theme class from the hp-theme cookie (light | dark | system), sidebar state.
// KIT NOTE: the sidebar-state localStorage key is per tool. Set it with <html data-nav-key="mytool.nav"> or <meta name="nav-key" content="mytool.nav">;
// default "regen.nav". It must match the key the shell writes when the sidebar is collapsed (ui/js/app.js reads window.__navKey, set here).
(function () {
  try {
    var m = document.cookie.match(/(?:^|; )hp-theme=([^;]*)/), v = m ? m[1] : "system";
    var dark = v === "dark" || (v !== "light" && window.matchMedia("(prefers-color-scheme: dark)").matches);
    document.documentElement.classList.toggle("dark", dark);
    var meta = document.querySelector('meta[name="nav-key"]');
    var key = document.documentElement.getAttribute("data-nav-key") || (meta && meta.content) || "regen.nav";
    window.__navKey = key;
    if (localStorage.getItem(key) === "collapsed") document.documentElement.dataset.nav = "collapsed";
  } catch (e) { /* defaults */ }
})();
