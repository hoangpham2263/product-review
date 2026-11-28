// Browser engine of every browser step (Google Flow image run, Quét web, Cập nhật số review): "playwright" (Playwright MCP, DEFAULT, unchanged)
// or "devtools" (Chrome DevTools MCP, `chrome-devtools-mcp`). Chosen per window in Cấu hình (run-settings.json browserEngine + devtoolsConnect).
// ONE set of prompts: they are written with the Playwright tool names; a devtools run gets the CHROME DEVTOOLS TOOL MAP below in front of the prompt
// (same idea as the Antigravity tool map), and flow-brief writes DevTools versions of the one-item Flow snippets (core/flow-snippets.mjs).
// Tool names and flags checked on chrome-devtools-mcp 1.14.0 (`--help` and the MCP tools/list); nothing here is guessed.
import { join, resolve, relative, isAbsolute } from "node:path";
import { readSeededJson } from "./session.mjs";

export const BROWSER_ENGINES = ["playwright", "devtools"];
export const DEFAULT_BROWSER_ENGINE = "playwright";
// devtoolsConnect: "own" (DEFAULT) = chrome-devtools-mcp launches Chrome on the tool's own profile workspace/chrome-profile, visible window;
// "auto" = --autoConnect to the person's running Chrome (Chrome 144+, remote debugging switched on at chrome://inspect/#remote-debugging);
// "http://127.0.0.1:<port>" = --browserUrl of a Chrome started with --remote-debugging-port (loopback only).
export const DEVTOOLS_CONNECT_RE = /^(own|auto|http:\/\/(127\.0\.0\.1|localhost):\d{2,5})$/;
export const isDevtoolsConnect = (v) => typeof v === "string" && DEVTOOLS_CONNECT_RE.test(v);
export const ENGINE_NAME = { playwright: "Playwright", devtools: "Chrome DevTools" };

// The MCP server key in the per-run config: Claude names the tools mcp__<key>__<tool>.
export const ENGINE_SERVER = { playwright: "playwright", devtools: "chrome-devtools" };
export const PLAYWRIGHT_TOOL_NAMES = ["browser_tabs", "browser_navigate", "browser_snapshot", "browser_click", "browser_type", "browser_press_key", "browser_wait_for", "browser_run_code_unsafe", "browser_take_screenshot", "browser_evaluate", "browser_file_upload"];
// The DevTools tools a run may call (the rest of the server's tools, performance / network / emulation / memory, are not allowed).
export const DEVTOOLS_TOOL_NAMES = ["list_pages", "select_page", "new_page", "close_page", "navigate_page", "take_snapshot", "click", "hover", "fill", "type_text", "press_key", "wait_for", "evaluate_script", "take_screenshot", "upload_file", "handle_dialog"];
export const engineTools = (engine) => (engine === "devtools" ? DEVTOOLS_TOOL_NAMES : PLAYWRIGHT_TOOL_NAMES).map((n) => "mcp__" + ENGINE_SERVER[engine === "devtools" ? "devtools" : "playwright"] + "__" + n);
// Which Playwright tool a DevTools tool stands for: the progress lines (friendlyTool) keep one wording for both engines.
export const DEVTOOLS_AS_PLAYWRIGHT = {
  list_pages: "browser_tabs", select_page: "browser_tabs", new_page: "browser_tabs", close_page: "browser_tabs", navigate_page: "browser_navigate",
  take_snapshot: "browser_snapshot", click: "browser_click", hover: "browser_click", fill: "browser_type", type_text: "browser_type", press_key: "browser_press_key",
  wait_for: "browser_wait_for", evaluate_script: "browser_run_code_unsafe", take_screenshot: "browser_take_screenshot", upload_file: "browser_file_upload", handle_dialog: "browser_click",
};
export const asPlaywrightTool = (name) => {
  const n = String(name || "").replace(/^mcp__(playwright|chrome-devtools)__/, "");
  return DEVTOOLS_AS_PLAYWRIGHT[n] || n;
};

export function readBrowserEngine(workspaceDir, seedDir = "") {
  try {
    const f = (d) => join(d, "config", "run-settings.json");
    const s = readSeededJson(f(workspaceDir), seedDir ? f(seedDir) : "", {});
    const engine = BROWSER_ENGINES.includes(s.browserEngine) ? s.browserEngine : DEFAULT_BROWSER_ENGINE;
    return { engine, connect: engine === "devtools" && isDevtoolsConnect(s.devtoolsConnect) ? s.devtoolsConnect : "own" };
  } catch { return { engine: DEFAULT_BROWSER_ENGINE, connect: "own" }; }
}
// The Chrome a Flow run really drives, as a flow-browser.json record: DevTools on its own profile = the tool's own Chrome ({mode:"own"}) whatever the
// profile picker says; DevTools attached (auto / url) and Playwright = the picker's record as saved (attached Chrome = the chosen everyday profile).
// Used for the Flow account list / alignment, the account in the prompt and the pace key, so they all follow the engine.
export const effectiveFlowBrowser = (browser, eng) => (eng && eng.engine === "devtools" && eng.connect === "own" ? { ...(browser || {}), mode: "own" } : browser);

// chrome-devtools-mcp arguments. own: --userDataDir <profile>, visible window (no --headless unless PR_FLOW_HEADLESS=1), --viewport and the same
// --window-size / --window-position as the app's own Chrome (WINDOW_ARGS). roots = the folders upload_file / evaluate_script sourcePath /
// take_screenshot filePath may touch (--workspace, repeatable): without them the server limits file tools to the OS temp folder.
// --no-page-id-routing: one selected page as context (select_page), like Playwright's current tab. Usage statistics and CrUX lookups are off (no
// run data leaves the machine). Never --isolated (that would throw the Google sign-in away), never --backgroundNewPages (Flow needs a visible tab).
export function devtoolsArgs({ profile = "", headless = false, connect = "own", viewport = null, windowArgs = [], roots = [] } = {}) {
  const a = ["chrome-devtools-mcp@latest", "--no-usage-statistics", "--no-performance-crux", "--no-page-id-routing"];
  for (const r of [...new Set(roots.filter(Boolean))]) a.push("--workspace", r);
  if (connect === "auto") a.push("--autoConnect");
  else if (/^http:\/\//.test(connect)) a.push("--browserUrl", connect);
  else {
    if (!profile) throw new Error("devtools engine needs the own Chrome profile folder.");
    a.push("--userDataDir", profile);
    if (headless) a.push("--headless");
    if (viewport) a.push("--viewport", `${viewport.width}x${viewport.height}`);
    for (const w of windowArgs) a.push("--chromeArg=" + w);
  }
  return a;
}
// The file roots of a run: the tool folder, plus the session workspace when it lies outside it (PR_WORKSPACE).
export function devtoolsRoots(toolRoot, workspace) {
  const out = [toolRoot];
  if (workspace) { const rel = relative(resolve(toolRoot), resolve(workspace)); if (rel.startsWith("..") || isAbsolute(rel)) out.push(workspace); }
  return out.filter(Boolean);
}

// Put in front of the prompt of a devtools run (Claude and Antigravity alike). The prompt below it keeps the Playwright names; this maps them.
export const devtoolsNote = ({ mode = "flow", connect = "own" } = {}) => {
  const where = connect === "auto"
    ? "It is CONNECTED (--autoConnect) to the person's own running Chrome: work only in the tab(s) you open yourself with new_page; never close, reload or touch the person's other tabs. If the tools fail at the start, Chrome's remote debugging is off or Chrome is closed: stop and report CAUSE:BROWSER (the person switches it on at chrome://inspect/#remote-debugging)."
    : /^http:\/\//.test(connect)
      ? "It is CONNECTED to an already running Chrome (" + connect + "): work only in the tab(s) you open yourself with new_page; never touch other tabs. Tools failing at the start = that Chrome is not running with remote debugging: stop and report CAUSE:BROWSER."
      : "It launches the tool's OWN Chrome profile (workspace/chrome-profile, the same profile and sign-in as the Playwright path) in a normal visible window; there is no extension, no Connect click and no tab group.";
  const flow = mode === "flow" ? `
FLOW SNIPPETS on this engine: flow-brief prints \`js\` = DevTools snippet files (js_run_with says so): ready, prep, submit, check, collect. Each one runs INSIDE the Flow page with evaluate_script {sourcePath: <path>} (never paste them as Playwright code). Per item:
  a) select_page {pageId: <the Flow tab>, bringToFront: true} first (the Flow tab must be VISIBLE and in front: Google flags hidden-tab actions as "unusual activity").
  b) prep. Answers: {ok:true, chips:2, order_ok:true} = ready to submit. {stop:'need-upload', files:[...]} = the + panel is open: take_snapshot, find the button "Tải nội dung nghe nhìn lên", upload_file {uid: that button, filePaths: the listed files, in that order} (one call; if it takes only one file, upload them one by one in the listed order), then run prep again. {stop:'type'} = take_snapshot and fill {uid: the BOTTOM prompt box "Bạn muốn tạo những gì?", value: condensed_prompt}. An evaluate_script error such as "Execution context was destroyed" = the page navigated (e.g. back from the single-image edit view): run the same snippet once more. Any other stop = do that part by hand with docs/flow-ui-notes.md.
  c) node core/flow-pace.mjs gate --tag <item id> (unchanged: before EVERY prompt, one prompt per gate).
  d) submit (records what is on the grid before this prompt and focuses the prompt box) -> press_key {key: "Enter"} -> check (warning scan: warning != '' = SAFETY; submitted:false = take_snapshot first; only when this same prompt is clearly still unsent, run submit and press_key Enter ONE more time; never a second prompt, never a loop).
  e) Collect exactly as written: ready -> download-lock acquire -> collect -> the download-collect command collect prints -> Read the picture -> register-image.` : "";
  return `CHROME DEVTOOLS TOOL MAP (this run's browser is the Chrome DevTools MCP, not the Playwright MCP; the task below uses Playwright tool names: use these instead):
- ${where}
- browser_tabs = list_pages (list) / select_page {pageId, bringToFront: true} (switch; ALWAYS bringToFront true) / new_page {url} (never background: true) / close_page {pageId}.
- browser_navigate {url} = navigate_page {type: "url", url} (it waits for the load itself).
- browser_snapshot = take_snapshot (elements carry a uid); browser_click {ref} = click {uid}; browser_type = fill {uid, value} (or click, then type_text {text}); browser_press_key = press_key {key}.
- browser_wait_for {text} = wait_for {text: ["..."], timeout}; there is no plain time wait (do other work instead, as the task says).
- browser_evaluate and browser_run_code_unsafe = evaluate_script {function: "async () => { ... }"} or {sourcePath: <file>}. It runs INSIDE the page (DOM only): there is NO \`page\` object, so no page.bringToFront (use select_page bringToFront: true before), no page.keyboard (use press_key between scripts), no getByRole / locator (use document.querySelector with aria-label / text), no waitForLoadState, no filechooser, no download events. "Start every browser_run_code_unsafe with await page.bringToFront()" therefore means: select_page {bringToFront: true} on the tab before your scripts.
- browser_file_upload = upload_file {uid of the upload button or file input (from take_snapshot), filePaths: [absolute paths]}; paths must be inside the tool folder (copy files there first, as the Flow notes already say).
- browser_take_screenshot {element, filename} = take_screenshot {uid, filePath} (filePath inside the tool folder).
- No right-click tool: open menus with their "Tuỳ chọn khác" button (the snippets do) or dispatch a contextmenu event in evaluate_script. No coordinate clicks.
- Downloads: there is no download.saveAs on this engine. A download click lands in Chrome's Downloads folder; collect it ONLY with the machine-wide lock: download-lock acquire --tag <item id>, click, then node core/flow-pace.mjs download-collect --tag <item id> (with the exact arguments collect prints; it moves the file, checks it and releases the lock). Never take a file you did not just download.
- Unchanged on this engine: human pacing gate before EVERY Flow prompt, ONE visible Flow tab in front (no background tab), the download lock, model Nano Banana 2.1 only (never Pro; missing = STOP and report), never switch account, sign out or sign in, the right-item check and WRONG_ITEM_IMAGE handling, one browser = one agent.${flow}

`;
};
