# Changelog

## 1.3.0 — 2026-12-04

First public release of the branch-chat fork, based on `dsh-session-lineage` 1.2.3.

### Added

- **Branch chat** sidebar context-menu item (`分支对话` / `Branch chat`), listed before the native fork item. It forks, records the exact parent link, guarantees the new row is mounted in the sidebar, expands its ancestors and flashes it once — without switching the current conversation, so the same session can be branched repeatedly into siblings.
- **Per-answer branch button** in the assistant action row: forks at that exact answer (`atSeq`), so the child conversation opens on that answer with the full preceding memory.
- **Exact parent links**: the fork edge is recorded client-side (`state.forks`) and the state store preserves it, so a branch stays under its parent even when the parent keeps growing after the fork.
- **Branch watcher**: every 3 s the sidebar re-reads the lineage and re-plans rows whose parent becomes known, so a branch shows up under its parent without a refresh.
- **Fold on launch**: sessions with children start collapsed on every launch; the toggle only appears for sessions whose child rows are actually rendered.

### Changed

- Prefix fingerprint capacity raised from 8192 to 262144 events, so forks made deep in a long session still find their parent.
- Sidebar indentation no longer draws vertical guide rails.
- Fork errors are surfaced in the console instead of being swallowed.

### Fixed

- Branching a just-forked session no longer leaves the new row as a top-level session while its parent is unknown.
- Collapse arrows no longer appear on sessions with no rendered children.
