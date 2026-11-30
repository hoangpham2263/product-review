// Show / hide button on every password field (login page, Settings, token fields), also for fields added later.
// A field keeps its id, name, autocomplete and value; the button only flips the input type and never submits the form.
(function () {
  var EYE = '<svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2.062 12.348a1 1 0 0 1 0-.696 10.75 10.75 0 0 1 19.876 0 1 1 0 0 1 0 .696 10.75 10.75 0 0 1-19.876 0"/><circle cx="12" cy="12" r="3"/></svg>';
  var EYE_OFF = '<svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10.733 5.076a10.744 10.744 0 0 1 11.205 6.575 1 1 0 0 1 0 .696 10.747 10.747 0 0 1-1.444 2.49"/><path d="M14.084 14.158a3 3 0 0 1-4.242-4.242"/><path d="M17.479 17.499a10.75 10.75 0 0 1-15.417-5.151 1 1 0 0 1 0-.696 10.75 10.75 0 0 1 4.446-5.143"/><path d="m2 2 20 20"/></svg>';

  function wrap(input) {
    if (input.dataset.pwToggle) return;
    input.dataset.pwToggle = "1";
    var box = document.createElement("span");
    box.className = "pw-wrap";
    input.parentNode.insertBefore(box, input);
    box.appendChild(input);
    var btn = document.createElement("button");
    btn.type = "button";
    btn.className = "pw-eye";
    btn.innerHTML = EYE;
    btn.setAttribute("aria-label", "Show password");
    btn.setAttribute("aria-pressed", "false");
    btn.title = "Show password";
    btn.addEventListener("click", function () {
      var show = input.type === "password";
      input.type = show ? "text" : "password";
      btn.innerHTML = show ? EYE_OFF : EYE;
      btn.setAttribute("aria-pressed", String(show));
      var label = show ? "Hide password" : "Show password";
      btn.setAttribute("aria-label", label);
      btn.title = label;
      input.focus();
    });
    box.appendChild(btn);
  }

  function scan(root) {
    var list = (root.querySelectorAll ? root.querySelectorAll('input[type="password"]') : []);
    for (var i = 0; i < list.length; i++) wrap(list[i]);
    if (root.matches && root.matches('input[type="password"]')) wrap(root);
  }

  scan(document);
  new MutationObserver(function (muts) {
    for (var i = 0; i < muts.length; i++) for (var j = 0; j < muts[i].addedNodes.length; j++) { var n = muts[i].addedNodes[j]; if (n.nodeType === 1) scan(n); }
  }).observe(document.documentElement, { childList: true, subtree: true });
})();
