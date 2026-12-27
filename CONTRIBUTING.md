# Contributing to Pane

Thanks for your interest in Pane. Issues and pull requests are welcome.

## Before you start

- Read `AGENTS.md` in the repository root. It records the module
  responsibilities and the hard rules learned from real bugs (styling via
  CSS variables only, `safefs.js` as the only file-writing entry point,
  no hardcoded absolute paths in build config, and so on).
- For anything beyond a small fix, open an issue first so the direction
  can be agreed before code is written.

## Development setup

Requirements: Windows 10/11 x64 for running the app, Node.js 22+.

```bash
npm install
npm run dev     # development mode with DevTools
npm run check   # syntax check
npm test        # unit tests
npm run dist    # build installer + portable zip into release/
```

## Pull requests

- Keep changes scoped to one concern; do not mix refactors with fixes.
- Run `npm run check` and `npm test` before submitting; both must pass.
- Add or update unit tests in `test/` for new core logic, especially
  pure functions (paths, data conversion, ordering rules).
- Do not add runtime dependencies, and never add a native dependency,
  without discussing it in an issue first. Native modules must be added
  to `build.asarUnpack` or they will not load at runtime.
- Do not commit personal paths, credentials, `data/`, `release/`, or
  `node_modules/` — `.gitignore` already covers these; keep it that way.
- Describe what you tested manually on Windows. Window show/hide and
  tray behaviour cannot be verified by unit tests alone.

## Reporting bugs

Use the bug report template. Include your Windows version, the Pane
version, the program Pane was managing when the problem happened, and
the exact steps to reproduce. A short screen recording helps a lot for
window-behaviour issues.

## License

By contributing, you agree that your contributions are licensed under
the MIT License, the same license as the project.
