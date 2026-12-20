# Page fixtures

Pages the pipeline sees while applying, kept so the proof check and page reading are tested
against real page structure instead of the mock site's idea of each ATS.
`test/page-fixtures.test.ts` runs the proof check (`pageProof`) on each page's HTML and page reading
(`readPageKind`) on its accessibility snapshot.

**Never commit personal data.** Every page here was reduced by `scripts/scrub-fixture.ts`, or
written by hand, and holds only the fictional user from `examples/user-data` (Alex Muster,
alex@example.com) and made-up companies (Acme ...). Run the check before every commit that
touches this folder:

```bash
AUTOPILOT_DATA=/path/to/your/data node scripts/scrub-fixture.ts check
```

## A case

One folder per case:

- `page.html`: the top page as the pipeline reads it.
- `snapshot.yml` and `frames.json`: the page's accessibility snapshot, as Playwright MCP's `browser_snapshot` gives it, and its frames' addresses. Written by `node scripts/snapshot-fixture.ts [dir] [case ...]` from `page.html` and the frame files, with every other request answered empty; never edit them by hand.
- `frame-N.html`: the HTML of each frame, where the case needs it.
- `expect.json`:
  - `source`: where the page came from: a real page, reduced, or rebuilt by hand from what the agent reported about a real page.
  - `url`: the page's address.
  - `system`: the runbook the job was applied with.
  - `frames`: each frame's `url` and `file`.
  - `expect`: what the page really is: `success`, `form`, `form_in_modal`, `form_in_iframe`, `easy_apply`, `landing`, `login` or `error`.
  - `proof`: for a success, the proof level it should get: `strong` (a known confirmation URL or page marker) or `medium` (confirmation wording, with the form gone).
  - `known_failure`: when today's code gets the page wrong. It names the finding in `docs/research/system-review-2026-12-19.md`, the checks that fail (`proof`, `page`) and why. The test fails once such a check passes, so the fix also removes the marker.

## Adding a case

1. Take a real page from the user's saved proof pages (`runs/proof/.../confirmation.html`). For a page that was not saved, capture the public page with a fresh Playwright browser of its own: never the live browser profile, never signed in, never clicking Submit.
2. Reduce it. Rename every company, and any role title the check names:

   ```bash
   AUTOPILOT_DATA=/path/to/your/data node scripts/scrub-fixture.ts reduce \
     --in runs/proof/core/run-7/job-89/confirmation.html \
     --out test/fixtures/pages/<case>/page.html \
     --rename "Real Company=Acme Example"
   ```

   The reduction keeps visible text, forms, buttons, frames and the attributes runbooks look at,
   and drops scripts, styles and tracking. It replaces the user's details with the fictional
   user's. It refuses to write the page while anything of the user's is left, and says which kind
   of value it found, never the value itself.
3. Read the reduced page through once: the check knows the profile, account addresses and the
   companies and roles in the ledger, but not everything a page can say about you.
4. Write `expect.json` and the snapshot (`node scripts/snapshot-fixture.ts test/fixtures/pages <case>`), run `node --test test/page-fixtures.test.ts`, and mark a case today's code gets wrong as `known_failure`.
