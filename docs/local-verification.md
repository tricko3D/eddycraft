# Local verification while GitHub Actions is backed up

The Phase 5 branch preserves the previous CI workflow at
`.github/workflows/verify.yml.bak`. There is no active `.yml` workflow in
that branch, so commits and pull-request updates do not consume Actions
minutes. The `dev` branch is unchanged until the Phase 5 changes are merged.

Run from the repository root after checking out the Phase 5 branch and
installing dependencies with `npm ci`:

```sh
npm run verify:local
```

This executes the tooling self-tests, TypeScript verification, Vitest unit
tests, frontend production build and Rust unit tests. It prints the progress
and saves two files under `.verification/`:

- `report.md`: concise PASS/FAIL results with the git revision and platform
- `last-run.log`: full output for diagnosing a failed step

Send the text from `.verification/report.md` and the log when checks fail.
Neither file is committed, because `.verification/` is gitignored.

To verify only the frontend when Rust is not installed:

```sh
npm run verify:local:frontend
```

For installer generation as well as the full test suite (requires the local
platform's Tauri prerequisites):

```sh
npm run verify:local -- --bundle
```

To restore CI after the account's quota is available again, rename
`.github/workflows/verify.yml.bak` back to
`.github/workflows/verify.yml` in a separate commit. Restoring a filename is
sufficient; no workflow content was discarded.
