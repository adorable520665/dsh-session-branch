# Branch Chat · Session Tree (dsh-session-branch)

A DeepSeek Harness plugin that forks one session into as many **parallel** child conversations as you want and draws the result as a collapsible session tree in the left sidebar.

> An enhanced fork of [`dsh-session-lineage`](https://github.com/yangt16/dsh-session-lineage) (MIT, by yangt16). Uninstall the original `dsh-session-lineage` before installing this one — both occupy the same plugin seat.

## Features

1. **Many sibling branches** — fork `5` twice and get `5.1` and `5.2` side by side under `5`; fork `5.1` and get `5.1.1` nested one level deeper.
2. **Sidebar → Branch chat** — the first item in a session's context menu. The new child appears under its parent and flashes once, without switching the conversation you are looking at, so you can click it repeatedly.
3. **Fork from any answer** — every assistant answer carries a branch icon in its action row. The child starts at that answer and inherits the full context before it.
4. **Inherit up to the last turn** — a plain fork cuts at the parent's latest completed turn, so the child opens on the parent's last answer with the same memory.
5. **Session tree** — indentation, collapse/expand, manual sibling ordering, hierarchical numbering, and "show as sibling of the parent" without touching the inference.
6. **Folded on launch** — sessions with children start collapsed, so the sidebar first reads as a flat list.
7. **No dead arrows** — the collapse arrow only appears when child rows are actually rendered.

## Install

Market index:

```
https://raw.githubusercontent.com/adorable520665/dsh-session-branch/main/index.json
```

Or `dsh plugin add dsh-session-branch`, or install the folder as a local plugin and restart DeepSeek Harness.

## Usage

- Right-click a session → **Branch chat** (or the native "Fork session").
- Hover any answer → branch icon in its action row.
- Click the triangle to fold a subtree; right-click for sibling ordering.

## Privacy

Reads local `.dsh` session logs and workspace membership only; state lives in `~/.dsh/storages/session-lineage/state.json`. No network requests.

## Limitations

- The source session needs one completed turn before it can be forked (a DeepSeek Harness rule).
- A sidebar group renders its first five sessions by default; pin the parent to keep its children in view.
- Cannot coexist with the original `dsh-session-lineage`.
- Web/Desktop only.

## License

MIT. Based on `dsh-session-lineage`, Copyright (c) 2026 yangt16; see `LICENSE`.
