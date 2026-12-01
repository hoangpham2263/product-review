// Classic scripts (app.js, setup.js, review.js) cannot import: this module hands them the same icon() as the shell pages (kit icons first, then icons-pr.js)
// and the large preview dialog (openPreviewPanel). Loaded before them.
import { icon, openPreviewPanel, numbox, mmss, empty } from "/app/ui.js";
window.PRI = icon;
window.PRPanel = openPreviewPanel;
window.PRKit = { numbox, mmss, empty }; // kit helpers (ui.js): numbox markup (its click handler lives in ui.js), mm:ss, empty state
