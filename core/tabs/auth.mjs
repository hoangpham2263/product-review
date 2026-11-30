// Product Review's login: the regen-image kit's auth (core/tabs/kit/auth.mjs, an UNMODIFIED copy, replaced as a whole on a re-sync) with ONE
// difference kept out of the copy: the session cookie is named pr_session, because cookies are shared by every port of 127.0.0.1 and the
// kit's own name (regen_session) would log Product Review and Regen Image out of each other.
import { createAuth as kitAuth, COOKIE as KIT_COOKIE, clientIp, lanUrls, parseCookies, viaProxy } from "./kit/auth.mjs";

export const COOKIE = "pr_session";
export { clientIp, lanUrls, parseCookies, viaProxy };
export function createAuth(workspace, env = process.env, argv = process.argv) {
  const a = kitAuth(workspace, env, argv);
  return { ...a, cookieHeader: (value, maxAge) => a.cookieHeader(value, maxAge).replace(KIT_COOKIE + "=", COOKIE + "=") };
}
