// Classic scripts (app.js, setup.js) cannot import: this module hands them the same icon() as the shell pages (kit icons first, then icons-pr.js). Loaded before them.
import { icon } from "/app/ui.js";
window.PRI = icon;
