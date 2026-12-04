# Queue prompt (Claude Code puts a project's products into the run queue, with their scene photos chosen from the library)

The only source of this prompt: the app (Run with Settings > Run "Scene picking" = AI picks) and `buildPrompt({ mode: "queue" })` in `core/setup/agent-run.mjs` read the `text` block below. Placeholders: `{{TOOL}}` = this tool's folder, `{{RUN}}` = the run id, `{{PROJECT}}` = the project id (folder under `workspace/projects/`), `{{OPTIONS}}` = this run's options (category, how many). Same fixed template as `docs/prep-prompt.md`: TASK, OPTIONS, TOOL, STEPS, STOP IF, NEVER.

It only PREPARES the queue: no browser, no image creation, no review text. The code (`scene-batches`) chooses the products, their library group and a UNIFORM random sample of the unused photos per product (fresh seed per call, disjoint slices), and builds numbered contact sheets from a thumbnail cache; the AI only looks at the sheets of a batch of products and picks the scenes that fit (no matching code); `queue-add-many` records all picks of a batch with one call (sha256, not-a-copy and not-used-by-another-product checks, used-scene ledger). The same photo is never offered or picked twice, in any run or window.

```text
TASK: Product Review — choose scene photos that FIT for the products of a project and queue them (S and N from OPTIONS; prepare only, do not create images) — agent: Claude Code
RUN: {{RUN}}
PROJECT: {{PROJECT}}
OPTIONS: {{OPTIONS}}
TOOL: {{TOOL}}
SHARD (only when OPTIONS contains "shard file:" / "shard:"; otherwise ignore this line): other runs work on the same project at the same time, each on its OWN slice. Add `-OnlyFile <that shard file>` to EVERY scene-batches call.
You only LOOK and DECIDE: the code already chose the products (fewest reviews first), their library group, a uniform random sample of unused photos per product (disjoint between products) and built the numbered contact sheets from a thumbnail cache. Do not read AGENTS.md or any other file; work fast, 2 Reads per batch.
STEPS (every command prints one JSON line {ok,...}; CLI = powershell -NoProfile -ExecutionPolicy Bypass -File src/scan.ps1 <command> -Project {{PROJECT}} ...):
1. cd {{TOOL}}; CLI scene-batches -Limit N -SceneCount S -BatchSize 4 [-Collection "<category>"] [-OnlyFile <shard file>] (N, S, category from OPTIONS). The answer lists batches[]: product_sheet (the products of the batch, numbered like products[].n), photo_sheets[] (the candidate photos, numbered like candidates[].n) and skipped / reasons (products the code could not give photos: report them, do not pick for them). Run it ONCE.
2. For every batch: Read its product_sheet and every photo_sheet (one Read each). For each product pick S DIFFERENT photos from ITS OWN candidates (products[].candidates[].n) that fit it: the garment type / pose / room must make sense for the product, and the camera must show what identifies it (a product known by its base, legs, sides or cutouts needs a photo where those are visible; a shirt on a person for a shirt; a neon sign needs a wall where it would hang). A photo may be used only once. Nothing among its candidates fits: put the product on the retry list.
3. Record every batch in ONE call: write a JSON file [{"url":"<url>","group":"<group>","scenes":["<name>","<name>"]}, ...] and run CLI queue-add-many -File <json> -SceneCount S. The answer lists ok_items[] and errors[]: SCENE_REUSED / SCENE_DUPLICATE = put the product on the retry list; ALREADY_QUEUED = ignore.
4. Retry ONCE: write the retry list's urls as a JSON array file and run CLI scene-batches -OnlyFile <that file> -SceneCount S (a fresh random sample, new sheets), Read the new sheets, pick and record as in steps 2-3. A product that still has no fitting photo is skipped: name it "No fitting scene photo for <product>". Never fill a gap with a photo that does not fit.
5. Finish: STOP. Tell me in Vietnamese: how many products were queued, the products skipped (and why), the errors, how many sheets you read.
STOP IF: scene-batches returns no batches (say so); the library cannot be reached after 1 retry: stop and report. Do NOT retry endlessly; still run step 5.
NEVER: start image creation or press Bắt đầu; write review text, author or rating; open a browser or any web page; edit references.json, urls.txt, products.csv, prepared.csv or any project file by hand (only the CLI writes them); pick a photo that is not among the product's own candidates or that you did not see on a sheet; reuse one photo for two products (or pass -AllowReuse); write a script that matches photos to products for you; use background tasks, schedulers or wait tools.
```

