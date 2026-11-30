// Plumbing for a session page served through the shell proxy (/s/<session>/...), loaded FIRST. The app's own code (app.js, setup.js) keeps its
// root-absolute URLs ("/api/rpc", "/file?...", "/setup/..."): this layer prefixes them with the session's path so they reach the right session.
//  - fetch: a string URL that starts with "/" gets the prefix, except the shell's own API (/shell/...) and the shared static files (/css, /js, /app ...).
//  - PR.url(path): the same for places that are not fetch (img src, location.href).
//  - a 401 from the shell (login expired) sends the whole tab to the login page.
// A page opened without the proxy (prefix "") works as before.
(function () {
  var m = /^\/s\/[^/]+/.exec(location.pathname);
  var base = m ? m[0] : "";
  var shared = /^\/(shell\/|css\/|js\/|fonts\/|vendor\/|app\/|icon\.svg|star\.svg|login\.html)/;
  function url(p) { return typeof p === "string" && p.charAt(0) === "/" && p.charAt(1) !== "/" && base && !shared.test(p) ? base + p : p; }
  window.PR = { base: base, url: url, inTabs: (function () { try { return window.self !== window.top; } catch (e) { return true; } })() };
  var realFetch = window.fetch.bind(window);
  window.fetch = function (input, init) {
    return realFetch(typeof input === "string" ? url(input) : input, init).then(function (r) {
      if (r.status === 401 && base) { try { (window.top || window).location.href = "/login.html"; } catch (e) { location.href = "/login.html"; } }
      return r;
    });
  };
})();
