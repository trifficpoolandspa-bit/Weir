# Weir regression tests

These check the things that have broken before, against the real `app.html` and
`customer-intake.html`, in a headless browser with made-up data. Nothing touches the real
server, real email or real customers.

## Run

    pip install playwright pillow
    playwright install chromium
    python3 tests/run_tests.py             # tests the files in the folder above tests/
    python3 tests/run_tests.py -k refill   # only tests with "refill" in the name

Exit code 0 = all passed. Takes about 3 minutes.

## When to run
Before each delivery, and after anything that touches dates, refills, job reports, photos,
emails or sync. A FAIL line says which check broke and what it saw.

## What is covered
App: date box, suggestions above the line, task buttons (+ left-handed), no New product button,
estimate buttons (never sent without them), Repairs delete confirmation, multi-customer task rows,
"Send report to customer" (admin sees it, technician does not, defaults, override), task and
clean & refill photos saved and recovered, refill spellings, email addresses (cleaning + one email
per address).
Problems log (app and website): failures are recorded, shown on the Sync card, clearable, and ordinary work logs nothing.
Website: Clean & refill badge for every spelling, task report photos, refill dates not moving by
themselves, estimate preview buttons, Today's Route arrow keys, email addresses, loads with no errors.

## Adding a test when something breaks again
Write a function named `t_something` in `run_tests.py` that reproduces the bug and `check(...)`s
the right result. Run it against the broken file (it must FAIL), then the fixed one (it must PASS).


## How the code files fit together (v660)

Both pages are now a small HTML file plus script files. They load in this order, and the order matters:

1. `weir-shared.js` - rules both the app and the website use (refill rule, email address rules, problems log, water balance,
   rest weeks, photo helpers...). Fix a shared rule HERE, once.
2. `app-01-functions-...` to `app-07-functions-...` (website: `web-01` to `web-08`) - FUNCTIONS ONLY, grouped by section.
3. `app-08-startup.js` (website: `web-09-startup.js`) - everything else that runs when the page opens: constants,
   `let`/`const`/`var`, event listeners, immediately-run code. ONE file, loaded last.

Rules (the test `t_layout_rules` enforces them):
- New function -> the matching functions file (or weir-shared.js if both pages need it). Never write the same function in two places.
- Anything that is not a function declaration -> the start-up file. Do not split the start-up file: a Promise or
  `queueMicrotask` started in one file runs before the next file loads (this broke photo sync once).
- A new file must be added to the page's script list AND to `PRECACHE_URLS` in `sw.js`, and `CACHE_NAME` bumped.
- Commit every file together. A page missing one of its files shows a plain "missing one of its files" banner.

`tools/check_layout.js` (needs node + acorn) is what checks this; `tools/split_page2.js` is what produced the split.
