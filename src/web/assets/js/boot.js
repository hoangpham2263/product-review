// Runs before first paint (blocking script in <head>): theme class from the hp-theme cookie (light | dark | system), sidebar state.
(function () {
  try {
    var m = document.cookie.match(/(?:^|; )hp-theme=([^;]*)/), v = m ? m[1] : "system";
    var dark = v === "dark" || (v !== "light" && window.matchMedia("(prefers-color-scheme: dark)").matches);
    document.documentElement.classList.toggle("dark", dark);
    if (localStorage.getItem("regen.nav") === "collapsed") document.documentElement.dataset.nav = "collapsed";
  } catch (e) { /* defaults */ }
})();
