// Shared by the main window (preflight before Bắt đầu / Chạy tiếp) and Cấu hình (live note under Tài khoản Flow): one source for the
// Flow profile / account check. window.FlowCheck.flowAccountCheck(profile, account) -> { block, warn, short }.
(() => {
  // Google's anti-bot flag hits a whole Chrome PROFILE: a Flow profile should hold one Google account and Flow should use it.
  // block = the chosen account is not signed in to the chosen profile (Flow would open another account); warn = the profile holds several
  // accounts (or none). Accounts come from Chrome's Local State / Preferences account_info (localChromeProfiles on the server).
  function flowAccountCheck(p, account) {
    if (!p) return { block: "", warn: "", short: "" };
    const accounts = (p.accounts || []).map((a) => String(a).toLowerCase()), acct = String(account || "").toLowerCase();
    const name = p.folder + (p.email ? " (" + p.email + ")" : "");
    let block = "", warn = "", short = "";
    if (acct && !accounts.includes(acct)) {
      block = `Flow account ${acct} is not logged in to profile ${name}${accounts.length ? " (available: " + accounts.join(", ") + ")" : ""}: Flow would open the wrong account. Fix: choose this profile's account in Settings (Flow account row), or choose a Chrome profile that has ${acct}, or log ${acct} in to this profile.`;
      short = "● Sai profile";
    }
    if (accounts.length > 1) { warn = `This profile has ${accounts.length} accounts (${accounts.join(", ")}): Google may lock the whole profile; use a profile with only 1 account for Flow.`; short = short || "● " + accounts.length + " accounts"; }
    else if (!accounts.length) { warn = "Profile " + name + " has no Google account logged in: log in exactly 1 account for Flow in this profile (Open Chrome to log in button)."; short = short || "● Not logged in"; }
    return { block, warn, short };
  }
  window.FlowCheck = { flowAccountCheck };
})();
