# Changelog

All notable changes to Pane are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/), and versions follow
[Semantic Versioning](https://semver.org/).

## [Unreleased]

Changes on `main` since v1.1.0, not yet released as a stable build:

- Fixed: the entry capsule flashed green while a program was closing
- Fixed: a failed quit no longer bounces the capsule back to green immediately
- Fixed: tray windows with non-standard class names (e.g. Doubao) are now found,
  and restoring from tray no longer flashes back to hidden
- Improved: restoring a window now uses tray-icon message delivery instead of
  borrowing the user's mouse cursor
- Added: restore windows through the program's own tray icon
- Fixed: windows hidden by the program itself no longer restore smaller or
  without a title bar
- Fixed: maximized windows keep their maximized state after hide/restore
- Fixed: closing a program no longer bounces the capsule back to green;
  force-kill no longer depends on Python
- Renamed: the product is uniformly called **Pane** in the window title and tray
- Added: edge auto-hide, update-channel fallback, and the file staging shelf

## [1.1.0] - 2026-11-15

- Removed the Python dependency: window operations call Win32 directly via koffi
- Atomic config writes with rolling backups; corrupt files are preserved
- Auto-update with idle-time silent install
- Reduced polling frequency; logging to disk
- Codebase split into responsibility-based modules with unit tests

## [1.0.0] - 2026-11-13

- First public release: edge-docked strip, one-click start/quit,
  click-to-front, drag reorder, tray minimize, automatic icon extraction

## Preview builds

Pane Next previews (glass Dock, shortcut library, reworked file shelf) are
published from the `pane-next` branch as pre-releases, e.g.
`next-p2.80-preview.1`. They are not part of the stable changelog above.
