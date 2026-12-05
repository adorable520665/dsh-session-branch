## 1.3.10

### Fixed

- **Creating a third branch hid the third row and made every fork stutter.** The reveal clicked the group's "show more" row blind. That row is a toggle: once the group was fully expanded a click *collapsed* it, so the sidebar kept folding and unfolding on every fork and a branch created during the folded state stayed out of the mounted window. The reveal now only clicks a collapsed window (`aria-expanded="false"`) and simply waits when the group is already fully expanded, so nothing is ever collapsed and later forks cost no clicks at all.
- **A second fork was refused for as long as the first reveal ran.** The "creating a branch" guard was held until the reveal finished (up to a couple of seconds). It is now released the moment the child exists, so clicking branch three times in a row creates 18.1, 18.2 and 18.3 instead of ignoring the later clicks.

## 1.3.9

### Fixed

- **Creating a branch looked like nothing happened once the parent already had several children.** DSH's sidebar mounts only the first few Sessions of a group and hides the rest behind that group's own "show more" row, so a freshly forked child — which is appended last — owned no row element and the click left no visible trace even though the fork itself succeeded every time. The flow now widens only the parent's group (no other group is touched), scrolls the new row into view and flashes it; if even that cannot mount the row the toast still says the branch exists and where to look.

## 1.3.8

### Fixed

- The branch button on an answer now forks at **that** answer, even while a later turn is still streaming. Previously a running source fell back to "latest completed turn", so clicking answer #30 while #60 was streaming produced a branch that already contained #31–#60. The child now carries exactly the parent's history up to the clicked answer and never the half-written turn below it.

## 1.3.6 — 2026-12-05

### Fixed

- **The browser half never mounted after the package rename.** The client bundle still registered itself as `dsh-session-lineage`, so the client module table — keyed by package name `dsh-session-branch` — could not find it. The Host half loaded fine, which is why the plugin looked installed while the sidebar numbers, the collapse arrows and the 「分支对话」 button were all missing.
- **Creating a branch expanded the whole sidebar and stuttered.** The reveal ladder clicked the group's "show more" row up to six times and switched the current session twice. Creating a branch now refreshes one Workspace tree, applies the plan once, and flashes the new row when it is mounted; nothing in the sidebar gets widened, and the session you are reading stays current.

### Changed

- The fallback hint after a branch no longer tells you to expand every group; it says the new row is right under its parent and that a short list may need one "展开其余会话" click first.

## 1.3.5 — 2026-12-04

### Fixed

- A branch created while the agent was still answering could land on disk and inside the Workspace yet never show a row: DSH's sidebar mounts only the first few Sessions of a group, so a child past that window owns no row element and neither ordering nor flashing could reach it. The branch flow now walks every supported route until the row exists — republish the membership next to the parent, widen the group's "show more" window, then visit the child and come straight back (a Session that was current always keeps its row).
- The `uiWorkspace.forkSession` fallback passed the fork cut as `onCreated`; it now uses the documented `(sessionId, onCreated, options)` shape.

### Changed

- The "branch exists but the sidebar did not show it" warning now names the group window first and a page refresh second, because the window is the common cause rather than a missing Session.

## 1.3.4 — 2026-12-04

### Fixed

- The Chinese plugin page numbered its install steps 1, 2, 2, 3 because the index URL broke the ordered list; the steps are now a plain 1–3 list with the URL inline.

## 1.3.3 — 2026-12-04

### Changed

- A timed-out fork now says the branch may still be created in the background (refresh the page instead of assuming the click was lost).

## 1.3.2 — 2026-12-04

### Changed

- The “branch exists but the sidebar did not show it” warning only fires when the Host never published the child at all; a child hidden by the sidebar's “show more” window no longer produces a false alarm.
- The sidebar context-menu item also answers a second click with “正在创建上一个分支，请稍等” while a fork is in flight.

## 1.3.1 — 2026-12-04

### Fixed

- **Branch chat did nothing while the agent was answering.** The click could await a Host fork that never settled, leaving the one-fork-at-a-time flag set; every later click then returned silently. Every branch call now runs under a 15 s timeout, the flag is released after a timeout or failure, and both entry points always report what happened at the bottom of the window instead of returning quietly.
- The exact cut (`atSeq`) taken from the mounted answer is retried at the Host's latest completed turn when it is rejected, so a branch taken from an answer the Host log has not flushed yet still works.
- A session service that is unavailable now falls back to the workspace fork entry point instead of failing immediately.

### Changed

- A new branch opens its parent before it is revealed, so a child created under a folded parent is visible immediately; if the row still never mounts, a message says so after 4.5 s.
- Clicking the button a second time while a fork is in flight now shows “正在创建上一个分支，请稍等” instead of doing nothing.

### Docs

- `docs/DETAIL.md` / `docs/DETAIL.zh.md` are now real plugin pages: what the tree fixes, features, install steps, relation to the native fork, compatibility, FAQ and changelog.
- New preview image for the per-answer branch button.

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
