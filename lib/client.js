/**
 * `dsh-session-lineage` browser half.
 *
 * Renders the inferred lineage into the sidebar: session rows are ordered with
 * CSS `order` (never moved), indented by depth, collapsible (default expanded,
 * state persisted) and reorderable inside one sibling group from the Session
 * 「…」menu. One session can also be detached from its parent in the display
 * tree (rendered as a sibling of the parent) without touching the inference.
 * Native drag reordering is intentionally not adopted (v1): the sidebar keeps
 * its durable order while this plugin owns the displayed order.
 *
 * Integration surface is the official row-key DOM contract only:
 *   [role="tree"]                    the session list root
 *   [data-row-key="workspace:<id>"]  a workspace header (inside its HoverCard wrapper)
 *   [data-row-key="session:<id>"]    a session row (inside a HoverCard wrapper)
 *   [data-row-key="overflow:<key>"]  the "show more" row
 * Hashed CSS-module class names are never used.
 */

/** Root group key shared by the pure display helpers and the client state. */
const ROOT_KEY = 'root'

/** Register the browser bundle; a no-op when evaluated outside the page (tests). */
const register = typeof window !== 'undefined' && window.__ModuleLoader__ !== undefined
  ? (bundle) => window.__ModuleLoader__.load(bundle)
  : () => {}

register({
  id: 'dsh-session-branch',
  factory() {
    const MARK = 'dsh-session-lineage'
    const TREE_PATH = '/api/session-lineage'
    const STATE_PATH = '/api/session-lineage.state'
    const INDENT_STEP = 14
    // DSH renders its ungrouped bucket with an empty workspace id; the host
    // accepts this key and takes the loose sessions from the request instead.
    const UNGROUPED_ID = 'ungrouped'
    const OVERFLOW_ORDER = 100000
    const APPLY_DEBOUNCE_MS = 150
    const SAVE_DEBOUNCE_MS = 300
    const REFETCH_DELAY_MS = 600
    const FOCUS_REFRESH_MS = 60000
    // A fork made from the sidebar never opens a window of its own, so the new
    // row would stay invisible under a collapsed parent. Branches created this
    // recently are revealed (ancestors expanded, row flashed) once.
    const REVEAL_WINDOW_MS = 5 * 60 * 1000

    /** Localized labels for the controls this plugin adds. */
    const UI_TEXT = {
      zh: {
        moveUp: '同级上移',
        moveDown: '同级下移',
        moveFirst: '移到最前',
        moveLast: '移到最后',
        openParent: '打开父会话',
        detach: '与父级并列显示',
        attach: '恢复为子会话',
        showNumbers: '显示层级编号',
        hideNumbers: '隐藏层级编号',
        expand: '展开分支',
        collapse: '收起分支',
        forkBranch: '分支对话',
      },
      en: {
        moveUp: 'Move up',
        moveDown: 'Move down',
        moveFirst: 'Move to top',
        moveLast: 'Move to bottom',
        openParent: 'Open parent session',
        detach: 'Detach from parent',
        attach: 'Attach to parent',
        showNumbers: 'Show hierarchy numbers',
        hideNumbers: 'Hide hierarchy numbers',
        expand: 'Expand branch',
        collapse: 'Collapse branch',
        forkBranch: 'Branch chat',
      },
    }

    /**
     * Labels for the current interface language.
     *
     * @returns `{ moveUp, moveDown, moveFirst, moveLast, detach, attach, expand, collapse }`.
     */
    function uiText() {
      const language = document.documentElement.lang || navigator.language || 'zh'
      return language.toLowerCase().startsWith('zh') ? UI_TEXT.zh : UI_TEXT.en
    }

    /**
     * Write one inline style only when it actually changes.
     *
     * @param element - target element.
     * @param property - CSS property name.
     * @param value - desired value.
     */
    function setStyle(element, property, value) {
      if (element.style.getPropertyValue(property) !== value) element.style.setProperty(property, value)
    }

    /**
     * Remove one inline style only when it is present.
     *
     * @param element - target element.
     * @param property - CSS property name.
     */
    function removeStyle(element, property) {
      if (element.style.getPropertyValue(property) !== '') element.style.removeProperty(property)
    }

    const CSS = `
[data-dsl-section] { display: flex !important; flex-direction: column; }
[data-row-key^="session:"] {
  padding-inline-start: calc(
    var(--dsh-sidebar-row-padding, 12px) - var(--dsh-sidebar-paint-inset, 3px) +
    var(--dsh-workspace-indent, 0px) + var(--dsl-indent, 0px)
  ) !important;
}
.dsl-toggle {
  flex: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 16px;
  height: 16px;
  margin-inline-end: 2px;
  padding: 0;
  border: 0;
  border-radius: 4px;
  background: transparent;
  color: var(--dsw-alias-label-secondary, #5f6368);
  font: 12px/1 var(--dsw-font-family, system-ui, sans-serif);
  cursor: pointer;
}
.dsl-toggle:hover {
  color: var(--dsw-alias-state-business-primary, #2563eb);
  background: var(--dsw-alias-interactive-bg-hover, rgba(0,0,0,0.06));
}
.dsl-number {
  flex: none;
  margin-inline-end: 4px;
  color: var(--dsw-alias-label-tertiary, #8a8f98);
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}
.dsl-toggle-ghost { visibility: hidden; pointer-events: none; }
/* D: hovering a descendant lights up its whole ancestor chain. */
.dsl-ancestor {
  background-color: color-mix(in srgb, var(--dsw-alias-state-business-primary, #2563eb) 12%, transparent);
}
/* E: a branch that appeared while the sidebar was open pulses once. */
@keyframes dsl-branch-in {
  from { background-color: color-mix(in srgb, var(--dsw-alias-state-business-primary, #2563eb) 30%, transparent); }
  to { background-color: transparent; }
}
.dsl-new-branch {
  animation: dsl-branch-in 1.8s ease-out;
}
/* F: the message-level branch button this plugin adds to a finished answer. */
.dsl-chat-branch {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 24px;
  height: 24px;
  padding: 0;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: var(--dsw-alias-label-tertiary, #8a8f98);
  cursor: pointer;
}
.dsl-chat-branch:hover {
  background: var(--dsw-alias-interactive-bg-hover, rgba(0,0,0,0.06));
  color: var(--dsw-alias-label-secondary, #5f6368);
}
.dsl-chat-branch:disabled { cursor: default; opacity: 0.45; }
.dsl-chat-branch svg { width: 14px; height: 14px; }

.dsl-toast {
  position: fixed;
  inset-inline: 0;
  bottom: 72px;
  margin-inline: auto;
  width: fit-content;
  max-width: min(78vw, 520px);
  padding: 8px 14px;
  border-radius: 10px;
  background: var(--dsw-alias-bg-elevated, rgb(32 33 36 / 96%));
  color: var(--dsw-alias-text-primary, #f8fafc);
  font-size: 13px;
  line-height: 1.45;
  box-shadow: 0 8px 24px rgb(0 0 0 / 28%);
  z-index: 2147483000;
  pointer-events: none;
}
`

    let disposed = false
    let applying = false
    let queued = false
    let observer = null
    let styleEl = null
    let applyTimer = 0
    let saveTimer = 0
    let stateLoaded = false
    /**
     * Whether this launch already folded every parent once.
     *
     * The first apply collapses each session that has children, so the sidebar
     * opens as a plain list and branches are expanded on demand. Later applies
     * keep whatever the user expanded in this visit.
     */
    let launchFolded = false
    let state = { version: 1, order: {}, collapsed: [], detached: [], forks: {}, display: { numbers: true } }
    let hoveredSession = null
    let highlightedRows = []
    let lastFocusRefresh = 0
    let uiWorkspace = null
    let workspaces = null
    const trees = new Map()
    const refetching = new Set()
    /** Sessions the tree has already shown; used to spot a branch born now. */
    const seenSessions = new Set()
    let seeded = false
    /** Sessions service face (`ctx.sessions`); forks a precise prefix from a message. */
    let sessions = null
    /** Live chat observer and debounce for the message-level branch button. */
    let chatObserver = null
    let chatTimer = 0
    let chatSyncPending = false
    /** One fork at a time: double clicks must not create two branches. */
    let chatBranching = false

    /**
     * Log one degradation without throwing at the caller.
     *
     * @param message - diagnostic text.
     * @param error - optional failure.
     */
    function warn(message, error) {
      console.warn(`[${MARK}] ${message}`, error === undefined ? '' : error)
    }

    /**
     * Show one short message near the bottom of the viewport.
     *
     * Fork failures used to be console-only, so a click the Host rejected looked
     * exactly like a click that did nothing. The plugin owns no toast service, so
     * it renders and disposes its own strip.
     *
     * @param message - user-facing sentence.
     */
    function notify(message) {
      try {
        const toast = document.createElement('div')
        toast.className = 'dsl-toast'
        toast.textContent = message
        document.body.append(toast)
        setTimeout(() => {
          toast.remove()
        }, 4200)
      } catch (error) {
        warn('notify failed', error)
      }
    }

    /**
     * Turn one fork failure into a short user-facing sentence.
     *
     * @param error - rejection from the Host.
     * @returns the sentence to show.
     */
    function forkFailureText(error) {
      const code = error?.code ?? error?.data?.code ?? ''
      if (code === 'session/migration-required') return '请先打开原会话完成迁移，再创建分支'
      if (code === 'session/fork-unavailable') return '这个会话还没有完成一轮对话，暂时不能分叉'
      const message = error?.message ?? String(error)
      if (message.includes('超时')) {
        return '分支对话没有及时返回，可能仍在后台创建：刷新页面后看侧栏，或稍后再点一次'
      }
      return '分支对话失败：' + message
    }

    /**
     * Discover workspace sections from their header rows.
     *
     * @returns `{ section, header, workspaceId }` per workspace header.
     */
    function workspaceSections() {
      const sections = []
      for (const header of document.querySelectorAll('[data-row-key^="workspace:"]')) {
        // Workspace headers may sit in a HoverCard span while the ungrouped
        // header does not; the section is always the tree/group child that owns
        // the header and its session rows.
        const section = sectionOfElement(header)
        if (section === null) continue
        const rawId = header.getAttribute('data-row-key')?.slice('workspace:'.length) ?? ''
        sections.push({ section, header, workspaceId: rawId === '' ? UNGROUPED_ID : rawId })
      }
      return sections
    }

    /**
     * The section an element belongs to: the node whose parent is the tree or a
     * nested workspace group.
     *
     * @param element - any sidebar element.
     * @returns section element or null.
     */
    function sectionOfElement(element) {
      let node = element.parentElement
      for (let depth = 0; node && depth < 6; depth += 1) {
        const parent = node.parentElement
        if (!parent) return node
        const role = parent.getAttribute('role')
        if (role === 'tree' || role === 'group') return node
        node = parent
      }
      return null
    }

    /**
     * Session rows that belong to exactly this section (nested workspaces excluded).
     *
     * @param section - workspace section element.
     * @returns session row elements in DOM order.
     */
    function sessionRowsIn(section) {
      return Array.from(section.querySelectorAll('[data-row-key^="session:"]')).filter(
        (row) => sectionOfElement(row) === section,
      )
    }

    /**
     * The flex item carrying `order` for one session row.
     *
     * @param row - session row element.
     * @param section - owning section.
     * @returns wrapper element (the row itself when it is a direct child).
     */
    function wrapperOf(row, section) {
      const parent = row.parentElement
      if (!parent || parent === section) return row
      return parent
    }

    /**
     * Session id encoded in a row's data attribute.
     *
     * @param row - session row element.
     * @returns session id or ''.
     */
    function sessionIdOf(row) {
      const key = row.getAttribute('data-row-key') ?? ''
      return key.startsWith('session:') ? key.slice('session:'.length) : ''
    }

    /**
     * Workspace id of one workspace section element.
     *
     * @param section - element carrying `data-dsl-section`.
     * @returns workspace id or null.
     */
    function workspaceIdOfSection(section) {
      const header = section.querySelector('[data-row-key^="workspace:"]')
      const key = header?.getAttribute('data-row-key') ?? ''
      if (!key.startsWith('workspace:')) return null
      const id = key.slice('workspace:'.length)
      return id === '' ? UNGROUPED_ID : id
    }

    /**
     * Session id carried by one removed DOM node, if any.
     *
     * @param node - removed node.
     * @returns session id or null.
     */
    function sessionIdInNode(node) {
      if (!(node instanceof Element)) return null
      const row = node.matches('[data-row-key^="session:"]')
        ? node
        : node.querySelector('[data-row-key^="session:"]')
      return row === null ? null : sessionIdOf(row) || null
    }

    /**
     * Load one section's lineage once and cache it. The ungrouped bucket has no
     * backing workspace, so it carries the loose session ids the caller renders
     * and refetches when that rendered set changes.
     *
     * @param workspaceId - DSH workspace id or the ungrouped key.
     * @param sessionIds - rendered loose ids for the ungrouped bucket.
     * @returns `{ sessions, byId }`.
     */
    async function ensureTree(workspaceId, sessionIds) {
      const cached = trees.get(workspaceId)
      const idsKey = sessionIds === undefined ? null : [...sessionIds].sort().join(',')
      if (cached !== undefined && (cached.idsKey ?? null) === idsKey) return cached
      const params = new URLSearchParams({ workspaceId })
      if (sessionIds !== undefined) params.set('ids', sessionIds.join(','))
      const response = await fetch(`${TREE_PATH}?${params.toString()}`, {
        credentials: 'same-origin',
      })
      if (!response.ok) throw new Error(`lineage HTTP ${response.status}`)
      const body = await response.json()
      const sessions = Array.isArray(body?.sessions) ? body.sessions : []
      const entry = { sessions, byId: new Map(sessions.map((item) => [item.id, item])), idsKey }
      trees.set(workspaceId, entry)
      return entry
    }

    /**
     * Drop one cached tree and apply again after the debounce delay, so a fresh
     * fork (a row the cached tree does not know yet) ends up under its parent.
     *
     * @param workspaceId - workspace whose cache is stale.
     */
    function refetchWorkspace(workspaceId) {
      if (refetching.has(workspaceId)) return
      refetching.add(workspaceId)
      setTimeout(() => {
        trees.delete(workspaceId)
        refetching.delete(workspaceId)
        scheduleApply()
      }, REFETCH_DELAY_MS)
    }

    /**
     * How long one fork may stay unanswered before the click reports a timeout.
     *
     * A fork is normally a few hundred milliseconds. Waiting forever is what
     * made a click during a running turn look like it did nothing at all: the
     * branch flag stayed set, and every later click returned silently.
     */
    const BRANCH_TIMEOUT_MS = 15000

    /** Pending watchdog that releases a fork flag which never settled. */
    let chatBranchWatchdog = 0

    /**
     * Arm the watchdog that releases the branch button after a wedged fork.
     */
    function armBranchWatchdog() {
      clearTimeout(chatBranchWatchdog)
      chatBranchWatchdog = setTimeout(() => {
        if (!chatBranching) return
        chatBranching = false
        warn('branch: fork did not settle, releasing the button')
        syncChatButtons()
      }, BRANCH_TIMEOUT_MS + 2000)
    }

    /**
     * Wait for one short UI step.
     *
     * @param ms - milliseconds to wait.
     * @returns resolves after the delay.
     */
    function wait(ms) {
      return new Promise((resolve) => {
        setTimeout(resolve, ms)
      })
    }

    /**
     * Reject when one promise stays pending longer than the branch budget.
     *
     * @param promise - pending Host call.
     * @param label - what is being awaited, for the error text.
     * @returns the promise value.
     */
    async function withBranchTimeout(promise, label) {
      let timer = 0
      const timeout = new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error(`${label} 超时（${BRANCH_TIMEOUT_MS / 1000} 秒）`)), BRANCH_TIMEOUT_MS)
      })
      try {
        return await Promise.race([promise, timeout])
      } finally {
        clearTimeout(timer)
      }
    }

    /**
     * Create one child session, tolerating an open or moving source window.
     *
     * An exact `atSeq` computed from the mounted event window can be one event
     * behind the Host log (a turn that just finished), so a rejected exact cut
     * falls back to the Host's latest completed-turn prefix. When the sessions
     * service is missing entirely, the workspace fork entry point is used.
     *
     * @param sessionId - source session id.
     * @param atSeq - inclusive cut, or null for the latest completed turn.
     * @returns the child session id.
     */
    async function forkChild(sessionId, atSeq) {
      if (sessions !== null && typeof sessions.fork === 'function') {
        const base = { sessionId, increaseTitle: true }
        if (Number.isFinite(atSeq)) {
          try {
            return await withBranchTimeout(sessions.fork({ ...base, atSeq }), 'sessions.fork')
          } catch (error) {
            warn('branch: exact cut rejected, retrying at the latest turn', error)
          }
        }
        return await withBranchTimeout(sessions.fork(base), 'sessions.fork')
      }
      const workspace = uiWorkspace
      if (workspace !== null && typeof workspace.forkSession === 'function') {
        return await withBranchTimeout(workspace.forkSession(sessionId, undefined, {}), 'uiWorkspace.forkSession')
      }
      throw new Error('会话服务未就绪')
    }

    /**
     * Make a freshly forked child visible under its parent.
     *
     * A new child used to land inside a folded subtree, so the only branch row
     * this plugin had just created stayed hidden and the click looked dead.
     * The parent is opened first, then membership is republished and the tree
     * cache is dropped; if the row still never mounts the user is told.
     *
     * @param parentId - source session id.
     * @param childId - forked session id.
     */
    async function finishBranch(parentId, childId) {
      recordForkLink(childId, parentId)
      const collapsed = new Set(state.collapsed)
      if (collapsed.delete(parentId)) {
        state = { ...state, collapsed: [...collapsed] }
        scheduleSave()
      }
      try {
        await ensureBranchRowVisible(parentId, childId)
      } catch (error) {
        warn('branch: could not republish sidebar membership', error)
      }
      const entry = sectionOfSession(parentId)
      if (entry !== null) {
        trees.delete(entry.workspaceId)
        refetching.delete(entry.workspaceId)
        refetchWorkspace(entry.workspaceId)
      }
      try {
        await applyAll()
      } catch (error) {
        warn('branch: could not apply the forked row', error)
      }
      let mountedRow = rowOfSession(childId)
      if (mountedRow === null) {
        try {
          await expandOwningSection(childId, parentId)
        } catch (error) {
          warn('branch: could not expand the owning section', error)
        }
        mountedRow = rowOfSession(childId)
      }
      if (mountedRow !== null) {
        scrollBranchIntoView(mountedRow)
        flashBranch(childId)
      } else {
      }
      revealBranchWhenReady(childId, 0)
      setTimeout(() => {
        if (disposed) return
        const lateRow = rowOfSession(childId)
        if (lateRow !== null) {
          scrollBranchIntoView(lateRow)
          flashBranch(childId)
          return
        }
        warn('branch: child row never mounted', childId)
        notify('分支已创建，但列表里暂时没显示：点一下侧栏的「展开其余会话」就能看到')
      }, 3000)
    }

    /**
     * Fork a session from the session menu and make the new child visible.
     *
     * DSH's own fork action creates the child without opening it and without
     * changing the selection, which reads as "the click did nothing" — the only
     * visible trace would be a row somewhere further down the sidebar. This
     * entry point re-inserts the child right before its parent (asking the Host
     * to republish the Workspace row when the fork's own increment did not
     * reach this client), refreshes the lineage tree and flashes the new row.
     *
     * The child is deliberately NOT opened: repeated forks of the same session
     * must yield siblings (5.1, 5.2, …), and switching the current session
     * after every fork turns the next click into a fork of the child.
     *
     * @param sessionId - source session id.
     */
    async function branchFromHere(sessionId) {
      if (chatBranching) {
        notify('正在创建上一个分支，请稍等')
        return
      }
      chatBranching = true
      armBranchWatchdog()
      syncChatButtons()
      try {
        try {
          await withBranchTimeout(ensureState(), 'ensureState')
        } catch (error) {
          warn('branch state load failed', error)
        }
        const childId = await forkChild(sessionId, null)

        // Release the guard as soon as the child exists: revealing its row can
        // take a second and must not block the next fork of the same session.
        chatBranching = false
        syncChatButtons()
        if (typeof childId !== 'string' || childId === '') {
          notify('分支对话失败：会话服务没有返回新会话')
          return
        }
        await finishBranch(sessionId, childId)
      } catch (error) {
        warn('branch failed', error)
        notify(forkFailureText(error))
      } finally {
        chatBranching = false
        clearTimeout(chatBranchWatchdog)
        syncChatButtons()
      }
    }

    /**
     * Section that currently renders one session row.
     *
     * @param sessionId - session id.
     * @returns owning section element or null.
     */
    function sectionOfSession(sessionId) {
      for (const entry of workspaceSections()) {
        if (sessionRowsIn(entry.section).some((row) => sessionIdOf(row) === sessionId)) return entry
      }
      return null
    }

    /**
     * Ask the Host to republish the fork's row right next to its parent.
     *
     * DSH's fork attaches the child to the Workspace but does not republish the
     * membership to every client, and the sidebar only mounts the first few rows
     * of a group, so an appended child can stay invisible. Re-inserting the child
     * right before the parent (or before the first mounted session when the parent
     * row itself is below the sidebar's visible cutoff) makes the Host broadcast
     * the change and keeps the new row inside the mounted window.
     *
     * @param parentId - source session id.
     * @param childId - forked session id.
     */

    async function ensureBranchRowVisible(parentId, childId) {
      if (workspaces === null || typeof workspaces.insertSessionBefore !== 'function') return
      let workspaceId = null
      let beforeId = null
      const entry = sectionOfSession(parentId)
      if (entry !== null) {
        workspaceId = entry.workspaceId
        const rows = sessionRowsIn(entry.section)
        if (rows.some((row) => sessionIdOf(row) === parentId)) beforeId = parentId
        else if (rows.length > 0) beforeId = sessionIdOf(rows[0]) || null
      }
      if (workspaceId === null || workspaceId === UNGROUPED_ID) {
        for (const [id, tree] of trees) {
          if (id === UNGROUPED_ID || !tree.byId.has(parentId)) continue
          workspaceId = id
          break
        }
      }
      if (workspaceId === null || workspaceId === UNGROUPED_ID) return
      // The parent row can be below the sidebar's mounted window: fall back to the
      // first mounted row of the same group so the new child is still on screen.
      if (beforeId === null) {
        const mounted = workspaceSections().find((item) => item.workspaceId === workspaceId)
        if (mounted !== undefined) {
          const rows = sessionRowsIn(mounted.section)
          if (rows.length > 0) beforeId = sessionIdOf(rows[0]) || null
        }
      }
      try {
        await (beforeId === null
          ? workspaces.insertSessionBefore(workspaceId, childId)
          : workspaces.insertSessionBefore(workspaceId, childId, beforeId))
      } catch (error) {
        warn('branch: could not republish sidebar membership', error)
      }
    }

    /** Short pause so React can commit the watermark change. */
    const waitForPaint = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

    /**
     * Mount a forked row that fell outside the sidebar's windowed slice.
     *
     * DSH mounts only the first few Sessions of every group and hides the rest
     * behind a per-group「展开其余会话」row. A fresh fork is appended last, so
     * with a dozen siblings the new row simply never renders and the click looks
     * dead. Clicking that one group's row raises only its watermark, which is
     * the same thing a manual click does — no other group is touched.
     *
     * @param childId - forked session id.
     * @param parentId - source session id whose group must be expanded.
     * @returns whether the child row is now mounted.
     */
    /**
     * Mount a forked row that fell outside the sidebar's windowed slice.
     *
     * DSH mounts only the first few Sessions of a group and hides the rest
     * behind that group's own "show more" row. A fresh fork is appended last, so
     * with a dozen siblings the new row never renders and the click looks dead.
     *
     * Clicking that row raises only its own group's watermark, exactly like a
     * manual click. The button is a toggle: when the group is already fully
     * expanded (`aria-expanded="true"`) a click would COLLAPSE it, so only a
     * collapsed window is ever clicked; otherwise the loop just waits for the
     * Host to publish the new child into the tree.
     *
     * @param childId - forked session id.
     * @param parentId - source session id whose group must be expanded.
     * @returns whether the child row is now mounted.
     */
    /**
     * Widen the group of a forked row when it fell outside the mounted slice.
     *
     * The「展开其余会话」row is a toggle: once a group is fully expanded a click
     * would collapse and re-render it, so the reveal only clicks a collapsed
     * window (aria-expanded=false) and simply waits when nothing is folded.
     *
     * @param childId - forked session id.
     * @param parentId - source session id whose group may need widening.
     * @returns whether the child row is now mounted.
     */
    async function expandOwningSection(childId, parentId) {
      const pauses = [120, 120, 200, 300, 450, 600, 800]
      for (let attempt = 0; attempt < pauses.length; attempt += 1) {
        if (rowOfSession(childId) !== null) return true
        const entry = sectionOfSession(parentId)
        const section = entry === null ? null : entry.section
        const button = section === null ? null : section.querySelector('[data-row-key^="overflow:"]')
        if (button === null) return false
        if (attempt === 3) {
          try {
            trees.delete(entry.workspaceId)
            refetching.delete(entry.workspaceId)
            refetchWorkspace(entry.workspaceId)
          } catch (error) {
            warn('branch: could not refetch the workspace', error)
          }
        }
        if (button.getAttribute('aria-expanded') !== 'true') {
          button.click()
        }
        await waitForPaint(pauses[attempt])
        await applyAll()
      }
      return rowOfSession(childId) !== null
    }

    /**
     * Bring a mounted row into the sidebar viewport.
     *
     * @param row - mounted session row, or null.
     */
    function scrollBranchIntoView(row) {
      if (row === null) return
      try {
        row.scrollIntoView({ block: 'nearest', inline: 'nearest' })
      } catch (error) {
        warn('branch: could not scroll the forked row into view', error)
      }
    }

    /**
     * Flash the new row as soon as the sidebar mounts it, retrying briefly.
     *
     * The row cannot be flashed before DSH renders it, and the Host publishes the
     * republished membership asynchronously.
     *
     * @param childId - forked session id.
     * @param attempt - retry index.
     */
    function revealBranchWhenReady(childId, attempt) {
      const delays = [250, 600, 1200, 2400]
      if (attempt >= delays.length) {
        warn('branch: child row never mounted', childId)
        return
      }
      setTimeout(() => {
        if (disposed) return
        void applyAll().then(() => {
          if (rowOfSession(childId) === null) {
            revealBranchWhenReady(childId, attempt + 1)
            return
          }
          scrollBranchIntoView(rowOfSession(childId))
          flashBranch(childId)
        }, (error) => warn('branch: apply failed', error))
      }, delays[attempt])
    }

    /**
     * Reveal branches that appeared after the sidebar was already rendered.
     *
     * DSH's fork action creates the child session without opening it, and this
     * plugin hides descendants of a collapsed parent, so a fork made from the
     * sidebar used to look like a click that did nothing. Every session the
     * first render already knew is only recorded (`seeding`); a session that
     * shows up later with a parent, created within the reveal window, gets its
     * whole collapsed ancestor chain expanded and is returned so the caller can
     * flash it.
     *
     * @param sections - mounted sections whose tree has been loaded.
     * @param collapsed - live collapsed set, mutated with the revealed ancestors.
     * @returns session ids to flash after the rows were ordered.
     */
    function revealNewBranches(sections, collapsed) {
      const now = Date.now()
      const detached = detachedIds()
      const known = new Map()
      const displayParent = new Map()
      for (const entry of sections) {
        const tree = trees.get(entry.workspaceId)
        if (tree === undefined) continue
        // Expand the chain the rows actually render through, so a detached
        // session is revealed next to its parent's siblings.
        const parents = displayParents(tree.sessions, detached, forkLinkMap())
        for (const session of tree.sessions) {
          known.set(session.id, session)
          displayParent.set(session.id, parents.get(session.id) ?? null)
        }
      }
      if (!seeded) {
        for (const id of known.keys()) seenSessions.add(id)
        if (known.size > 0) seeded = true
        return []
      }
      const sessions = [...known.values()]
      const fresh = revealableBranches(sessions, seenSessions, { now, windowMs: REVEAL_WINDOW_MS })
      if (fresh.length === 0) return fresh
      let changed = false
      for (const id of fresh) {
        if (expandChain(id, displayParent, collapsed)) changed = true
      }
      if (changed) {
        state = { ...state, collapsed: [...collapsed] }
        scheduleSave()
      }
      return fresh
    }

    /**
     * Point at one branch row: pulse it and bring it into view.
     *
     * @param sessionId - the session that was just revealed.
     */
    function flashBranch(sessionId) {
      const row = rowOfSession(sessionId)
      if (row === null) return
      row.classList.remove('dsl-new-branch')
      // Restart the animation even when the class was still attached.
      void row.offsetWidth
      row.classList.add('dsl-new-branch')
      try {
        row.scrollIntoView({ block: 'nearest' })
      } catch {
        /* scrolling is a courtesy, never a failure */
      }
    }

    /**
     * Interval (ms) for noticing a branch DSH's own fork action created.
     */
    const BRANCH_POLL_MS = 3000

    let branchTimer = null
    let branchPolling = false
    const branchSignatures = new Map()

    /**
     * Keep the sidebar honest after a fork that the plugin did not initiate.
     *
     * DSH's own fork action (session menu, composer button, shortcut) creates
     * the child and leaves the selection alone, so the only visible answer to
     * the click used to be nothing. Polling the lineage tree notices the new
     * member and flashes it in place, without switching the current session.
     *
     * The same poll repairs a row that was rendered as a root because its
     * parent's fingerprint was still behind when the tree was fetched: once the
     * parentage changes, the plan is applied again and the row drops into its
     * parent instead of waiting for a page reload. The first poll only records
     * what already exists.
     */
    async function pollBranches() {
      if (disposed || branchPolling) return
      if (document.visibilityState === 'hidden') return
      const sections = workspaceSections()
      if (sections.length === 0) return
      branchPolling = true
      try {
        await ensureState()
        let parentageChanged = false
        for (const entry of sections) {
          const ids = entry.workspaceId === UNGROUPED_ID
            ? sessionRowsIn(entry).map(sessionIdOf).filter((id) => id !== '')
            : undefined
          const previous = trees.get(entry.workspaceId)
          trees.delete(entry.workspaceId)
          try {
            await ensureTree(entry.workspaceId, ids)
          } catch (error) {
            // Keep the last good tree: dropping it would render every row as a
            // root until the next successful fetch.
            if (previous !== undefined) trees.set(entry.workspaceId, previous)
            warn('branch watch: could not load the lineage tree', error)
            continue
          }
          const tree = trees.get(entry.workspaceId)
          if (tree === undefined) continue
          const signature = tree.sessions.map((session) => `${session.id}>${session.parentId ?? ''}`).join(',')
          if (branchSignatures.get(entry.workspaceId) !== signature) {
            if (branchSignatures.has(entry.workspaceId)) parentageChanged = true
            branchSignatures.set(entry.workspaceId, signature)
          }
        }
        const collapsed = new Set(state.collapsed)
        const revealed = revealNewBranches(sections, collapsed)
        if (revealed.length === 0 && !parentageChanged) return
        await applyAll()
        for (const id of revealed) flashBranch(id)
      } finally {
        branchPolling = false
      }
    }

    /** Attribute marking the branch button this plugin adds to a chat answer. */
    const CHAT_ATTR = 'data-session-lineage-branch'
    /** Fallback rescan (ms): a reused chat row can appear without a mutation. */
    const CHAT_SYNC_MS = 2000

    /**
     * The split glyph shown in the chat action row. It is intentionally not
     * DSH's branch icon: this control branches the conversation at that answer
     * but never switches the open conversation.
     *
     * @returns an `<svg>` element.
     */
    function chatBranchIcon() {
      const ns = 'http://www.w3.org/2000/svg'
      const svg = document.createElementNS(ns, 'svg')
      svg.setAttribute('viewBox', '0 0 16 16')
      svg.setAttribute('fill', 'none')
      svg.setAttribute('stroke', 'currentColor')
      svg.setAttribute('stroke-width', '1.4')
      svg.setAttribute('stroke-linecap', 'round')
      svg.setAttribute('aria-hidden', 'true')
      const stem = document.createElementNS(ns, 'path')
      stem.setAttribute('d', 'M4 12.5V11a2 2 0 0 1 2-2h1.5')
      const up = document.createElementNS(ns, 'path')
      up.setAttribute('d', 'M7.5 9 11 5.5')
      const down = document.createElementNS(ns, 'path')
      down.setAttribute('d', 'M7.5 9 11 12.5')
      const dot = document.createElementNS(ns, 'circle')
      dot.setAttribute('cx', '4')
      dot.setAttribute('cy', '13')
      dot.setAttribute('r', '1.3')
      dot.setAttribute('fill', 'currentColor')
      dot.setAttribute('stroke', 'none')
      svg.append(stem, up, down, dot)
      return svg
    }

    /**
     * Conversation session shown by one chat action row.
     *
     * @param tail - a `[data-chat-flow-kind="turn-tail"]` node.
     * @returns session id or null.
     */
    function chatSessionOf(tail) {
      const host = tail.closest('[data-conversation-session]')
      const id = host?.getAttribute('data-conversation-session') ?? ''
      return id === '' ? null : id
    }

    /**
     * The action row of one finished answer (icons under the message).
     *
     * DSH marks this row with `data-clock` (its class names are hashed CSS
     * modules), and the turn-tail wrapper carries `data-turn-tail`.
     *
     * @param tail - a turn-tail node.
     * @returns action row element or null.
     */
    function chatActionRow(tail) {
      return tail.querySelector('[data-clock="end"]')
        ?? tail.querySelector('[data-turn-tail] [data-clock]')
        ?? tail.querySelector('[data-clock]')
    }

    /**
     * Whether the session is producing an answer right now.
     *
     * @param sessionId - session id.
     * @returns true while running.
     */
    function chatSessionRunning(sessionId) {
      try {
        const binding = sessions?.binding?.(sessionId)
        return binding?.session?.getSnapshot?.()?.running === true
      } catch {
        return false
      }
    }

    /**
     * Resolve the inclusive fork boundary seq of one conversation turn.
     *
     * DSH's fork accepts an exact event seq; the sidebar row carries the turn
     * number only, so the boundary is the last `assistant/message` seq of that
     * turn in the retained event window.
     *
     * @param sessionId - session id.
     * @param turn - 1-based conversation turn.
     * @returns the seq, or null when the turn is not loaded.
     */
    function chatTurnSeq(sessionId, turn) {
      try {
        const window = sessions?.binding?.(sessionId)?.eventSource?.getSnapshot?.()
        return turnSeqFromEvents(window?.entries ?? [], turn)
      } catch {
        return null
      }
    }

    /**
     * Fork the conversation at one answer, then make the branch visible.
     *
     * Behaviour matches the sidebar `分支对话` item: the child is created under
     * the current session, linked explicitly and revealed in place; the open
     * conversation never switches, so the next click yields a sibling.
     *
     * @param sessionId - source session id.
     * @param turn - 1-based turn the button belongs to (null forks the latest
     *   completed turn).
     */
    async function branchFromMessage(sessionId, turn) {
      if (chatBranching) {
        notify('正在创建上一个分支，请稍等')
        return
      }
      chatBranching = true
      armBranchWatchdog()
      syncChatButtons()
      try {
        try {
          await withBranchTimeout(ensureState(), 'ensureState')
        } catch (error) {
          warn('message branch state load failed', error)
        }
        // Cut exactly at the answered turn this button belongs to, even while a
        // later turn is still streaming: the Host copies every completed turn up
        // to that boundary, so the child inherits the same history the parent had
        // at that answer and never the half-written turn below it.
        const seq = turn === null ? null : chatTurnSeq(sessionId, turn)
        const childId = await forkChild(sessionId, seq)

        // Release the guard as soon as the child exists: revealing its row can
        // take a second and must not block the next fork of the same session.
        chatBranching = false
        syncChatButtons()
        if (typeof childId !== 'string' || childId === '') {
          notify('分支对话失败：会话服务没有返回新会话')
          return
        }
        await finishBranch(sessionId, childId)
      } catch (error) {
        warn('message branch failed', error)
        notify(forkFailureText(error))
      } finally {
        chatBranching = false
        clearTimeout(chatBranchWatchdog)
        syncChatButtons()
      }
    }

    /**
     * Mount the branch button on every finished answer of the open conversation.
     */
    function syncChatButtons() {
      if (disposed) return
      chatSyncPending = false
      const labels = uiText()
      for (const tail of document.querySelectorAll('[data-chat-flow-kind="turn-tail"]')) {
        const sessionId = chatSessionOf(tail)
        if (sessionId === null) continue
        const row = chatActionRow(tail)
        if (row === null) continue
        let button = row.querySelector(`:scope > [${CHAT_ATTR}]`)
        if (button === null) {
          button = document.createElement('button')
          button.type = 'button'
          button.setAttribute(CHAT_ATTR, '')
          button.className = 'dsl-chat-branch'
          button.append(chatBranchIcon())
          button.addEventListener('click', (event) => {
            event.preventDefault()
            event.stopPropagation()
            const raw = tail.getAttribute('data-chat-turn') ?? ''
            const turn = Number.parseInt(raw, 10)
            void branchFromMessage(sessionId, Number.isFinite(turn) ? turn : null)
          })
          row.append(button)
        }
        // Only one fork in flight at a time; a running answer is fine because
        // branchFromMessage falls back to the latest completed turn.
        button.disabled = chatBranching
        button.title = labels.forkBranch
        button.setAttribute('aria-label', labels.forkBranch)
      }
    }

    /**
     * Coalesce chat DOM changes into one button sync.
     */
    function scheduleChatSync() {
      if (disposed || chatSyncPending) return
      chatSyncPending = true
      setTimeout(() => {
        chatSyncPending = false
        syncChatButtons()
      }, 120)
    }

    /**
     * Notice chat rows React mounts, replaces, or reuses.
     */
    function observeChat() {
      if (chatObserver !== null) return
      chatObserver = new MutationObserver((records) => {
        if (disposed) return
        for (const record of records) {
          if (record.type !== 'childList') continue
          const nodes = [...record.addedNodes]
          if (nodes.length === 0) continue
          for (const node of nodes) {
            if (!(node instanceof Element)) continue
            if (node.matches('[data-chat-flow-kind="turn-tail"]')
              || node.querySelector('[data-chat-flow-kind="turn-tail"]') !== null) {
              scheduleChatSync()
              return
            }
          }
        }
      })
      chatObserver.observe(document.body, { childList: true, subtree: true })
    }

    /**
     * Load the persisted display state once.
     */
    async function ensureState() {
      if (stateLoaded) return
      stateLoaded = true
      try {
        const response = await fetch(STATE_PATH, { credentials: 'same-origin' })
        if (!response.ok) throw new Error(`state HTTP ${response.status}`)
        const body = await response.json()
        if (body && typeof body === 'object') {
          state = {
            version: 1,
            order: body.order && typeof body.order === 'object' ? body.order : {},
            collapsed: Array.isArray(body.collapsed) ? body.collapsed : [],
            detached: Array.isArray(body.detached) ? body.detached : [],
            forks: body.forks && typeof body.forks === 'object' && !Array.isArray(body.forks) ? body.forks : {},
            display: { numbers: body.display?.numbers !== false },
          }
        }
      } catch (error) {
        warn('could not load display state', error)
      }
    }

    /**
     * Persist the display state.
     */
    async function saveState() {
      try {
        const response = await fetch(STATE_PATH, {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ state }),
        })
        if (!response.ok) throw new Error(`state HTTP ${response.status}`)
      } catch (error) {
        warn('could not save display state', error)
      }
    }

    /**
     * Schedule one debounced state save.
     */
    function scheduleSave() {
      if (disposed) return
      clearTimeout(saveTimer)
      saveTimer = setTimeout(() => void saveState(), SAVE_DEBOUNCE_MS)
    }

    /**
     * Sessions whose edge to their inferred parent is ignored in the display
     * tree (they render one level higher, next to that parent).
     *
     * @returns detached session ids.
     */
    function detachedIds() {
      return new Set(Array.isArray(state.detached) ? state.detached : [])
    }

    /**
     * Explicit child-to-parent links recorded when this plugin forked a session.
     *
     * DSH's fork core copies the source prefix into the child log and records no
     * parent id, so the inferred lineage can only recognize the parent while the
     * parent's fingerprint still ends at (or before) the child's cut. A parent
     * that keeps chatting grows past that cut and the child falls back to a root
     * row. The plugin forks through its own menu action, so it already knows the
     * exact parent and keeps that edge here.
     *
     * @returns child id to parent id map.
     */
    function forkLinkMap() {
      const links = new Map()
      const source = state.forks !== null && typeof state.forks === 'object' && !Array.isArray(state.forks)
        ? state.forks
        : {}
      for (const [childId, parentId] of Object.entries(source)) {
        if (typeof parentId !== 'string' || parentId === '' || parentId === childId) continue
        links.set(childId, parentId)
      }
      return links
    }

    /**
     * Remember one exact fork edge and persist it.
     *
     * @param childId - forked session id.
     * @param parentId - source session id.
     */
    function recordForkLink(childId, parentId) {
      if (typeof childId !== 'string' || childId === '' || typeof parentId !== 'string' || parentId === '') return
      if (childId === parentId) return
      const forks = state.forks !== null && typeof state.forks === 'object' && !Array.isArray(state.forks) ? state.forks : {}
      state = { ...state, forks: { ...forks, [childId]: parentId } }
      scheduleSave()
    }

    /**
     * Ensure the collapse control slot of one row. Every row gets one slot so
     * sibling text starts in the same column; rows without children get an
     * invisible, non-interactive placeholder instead of a toggle.
     *
     * @param row - session row element.
     * @param sessionId - session id.
     * @param hasChildren - whether the lineage gives this session children.
     * @param isCollapsed - whether this session's subtree is collapsed.
     */
    function ensureToggle(row, sessionId, hasChildren, isCollapsed) {
      const labels = uiText()
      const glyph = isCollapsed ? '▸' : '▾'
      let element = row.querySelector(':scope > .dsl-toggle')
      const isButton = element !== null && element !== undefined && element.tagName === 'BUTTON'
      if (element !== null && element !== undefined && hasChildren === isButton) {
        if (hasChildren) {
          element.textContent = glyph
          element.setAttribute('aria-expanded', isCollapsed ? 'false' : 'true')
          element.setAttribute('aria-label', isCollapsed ? labels.expand : labels.collapse)
        }
        return
      }
      element?.remove()
      element = document.createElement(hasChildren ? 'button' : 'span')
      element.className = hasChildren ? 'dsl-toggle' : 'dsl-toggle dsl-toggle-ghost'
      if (hasChildren) {
        element.type = 'button'
        element.textContent = glyph
        element.setAttribute('aria-expanded', isCollapsed ? 'false' : 'true')
        element.setAttribute('aria-label', isCollapsed ? labels.expand : labels.collapse)
        const stop = (event) => {
          event.preventDefault()
          event.stopPropagation()
        }
        element.addEventListener('mousedown', stop)
        element.addEventListener('dblclick', stop)
        element.addEventListener('click', (event) => {
          stop(event)
          toggleCollapsed(sessionId)
        })
      } else {
        element.setAttribute('aria-hidden', 'true')
      }
      const first = row.firstElementChild
      if (first === null) row.append(element)
      else first.after(element)
    }

    /**
     * Whether hierarchy numbers are currently displayed.
     *
     * @returns true when numbers are on (the default).
     */
    function numbersEnabled() {
      return state.display?.numbers !== false
    }

    /**
     * Ensure the hierarchy number prefix of one row (`1.` / `3.1` / `3.1.1`).
     *
     * @param row - session row element.
     * @param number - number to display, or null to remove the prefix.
     */
    function ensureNumber(row, number) {
      let element = row.querySelector(':scope > .dsl-number')
      if (number === null) {
        element?.remove()
        return
      }
      if (element !== null && element !== undefined) {
        if (element.textContent !== number) element.textContent = number
        return
      }
      element = document.createElement('span')
      element.className = 'dsl-number'
      element.textContent = number
      const toggle = row.querySelector(':scope > .dsl-toggle')
      if (toggle !== null && toggle !== undefined) {
        toggle.after(element)
        return
      }
      const first = row.firstElementChild
      if (first === null) row.append(element)
      else first.after(element)
    }

    /**
     * Toggle one session's subtree visibility.
     *
     * @param sessionId - session id.
     */
    function toggleCollapsed(sessionId) {
      const collapsed = new Set(state.collapsed)
      if (collapsed.has(sessionId)) collapsed.delete(sessionId)
      else collapsed.add(sessionId)
      state = { ...state, collapsed: [...collapsed] }
      scheduleSave()
      void applyAll()
    }

    /**
     * Toggle the hierarchy-number prefix for every row.
     */
    function toggleNumbers() {
      state = { ...state, display: { numbers: !numbersEnabled() } }
      scheduleSave()
      void applyAll()
    }

    /**
     * Toggle one session's display-level detachment: detached rows render as a
     * sibling of their parent, and their subtree follows them.
     *
     * @param sessionId - session id.
     */
    function toggleDetached(sessionId) {
      const detached = detachedIds()
      const wasDetached = detached.has(sessionId)
      if (wasDetached) detached.delete(sessionId)
      else detached.add(sessionId)
      let order = state.order
      if (!wasDetached) {
        const placement = detachPlacement(sessionId, detached)
        if (placement !== null) order = { ...state.order, [placement.parentKey]: placement.ids }
      }
      state = { ...state, order, detached: [...detached] }
      scheduleSave()
      void applyAll()
    }

    /**
     * Order every direct child of one section, indent rows, apply collapse and
     * ensure toggles. Hierarchy numbers are assigned from the rows the sidebar
     * actually renders, so an archived (hidden) session leaves no gap.
     *
     * @param sectionEntry - `{ section, header, workspaceId }`.
     * @param plan - display plan for the workspace.
     * @param collapsed - set of collapsed session ids.
     * @returns session ids found in the DOM but missing from the plan.
     */
    function applySection(sectionEntry, plan, collapsed) {
      const { section, header } = sectionEntry
      // A HoverCard wraps real Workspace headers; the ungrouped header is a
      // direct child of the section and orders itself.
      const parent = header.parentElement
      const headerWrapper = parent === null || parent === section ? header : parent
      let fallbackOrder = plan.size + 10
      const unknown = []
      const rendered = []
      for (const child of Array.from(section.children)) {
        if (child === headerWrapper) {
          setStyle(child, 'order', '0')
          continue
        }
        if (child.getAttribute('role') === 'group') {
          setStyle(child, 'order', '1')
          continue
        }
        const row = child.getAttribute('data-row-key')?.startsWith('session:')
          ? child
          : child.querySelector('[data-row-key^="session:"]')
        if (row) {
          const id = sessionIdOf(row)
          const planned = plan.get(id)
          const wrapper = wrapperOf(row, section)
          if (planned === undefined) {
            setStyle(wrapper, 'order', String(fallbackOrder))
            fallbackOrder += 1
            removeStyle(wrapper, 'display')
            removeStyle(row, '--dsl-indent')
            ensureToggle(row, id, false, false)
            ensureNumber(row, null)
            unknown.push(id)
            continue
          }
          rendered.push({ id, planned, row, wrapper })
          continue
        }
        if (child.querySelector('[data-row-key^="overflow:"]')) {
          setStyle(child, 'order', String(OVERFLOW_ORDER))
          continue
        }
        setStyle(child, 'order', '5')
      }
      const mounted = new Set(rendered.map((item) => item.id))
      const numbers = visibleNumbers(plan, mounted)
      const collapsible = parentsWithMountedChildren(plan, mounted)
      for (const { id, planned, row, wrapper } of rendered) {
        setStyle(wrapper, 'order', String(10 + planned.orderIndex))
        setStyle(row, '--dsl-indent', `${planned.depth * INDENT_STEP}px`)
        if (planned.hidden) setStyle(wrapper, 'display', 'none')
        else removeStyle(wrapper, 'display')
        ensureToggle(row, id, collapsible.has(id), collapsed.has(id))
        ensureNumber(row, numbersEnabled() ? numbers.get(id) ?? null : null)
      }
      section.setAttribute('data-dsl-section', '')
      return unknown
    }

    /**
     * Find one session's display sibling group across cached trees. The group
     * is keyed by the display parent, so a detached session sits with its
     * parent's siblings.
     *
     * @param sessionId - session id.
     * @param detached - set of detached session ids.
     * @returns `{ entry, node, parentKey, inferredParent, siblings, index }` or null.
     */
    function locateSiblings(sessionId, detached = detachedIds()) {
      for (const entry of trees.values()) {
        const node = entry.byId.get(sessionId)
        if (node === undefined) continue
        const parents = displayParents(entry.sessions, detached, forkLinkMap())
        const parentKey = parents.get(sessionId) ?? ROOT_KEY
        const siblings = entry.sessions.filter((item) => (parents.get(item.id) ?? ROOT_KEY) === parentKey)
        siblings.sort(siblingComparator(parentKey, new Map(), state.order))
        const index = siblings.findIndex((item) => item.id === sessionId)
        const inferredParent = typeof node.parentId === 'string' && entry.byId.has(node.parentId)
          ? node.parentId
          : null
        return { entry, node, parentKey, inferredParent, siblings, index }
      }
      return null
    }

    /**
     * Sibling order to persist when a session is detached, so it renders
     * directly after the parent it just left even when that group already has
     * a manual order.
     *
     * @param sessionId - session being detached.
     * @param detached - detached set that already contains the session.
     * @returns `{ parentKey, ids }`, or null when the parent is not in the group.
     */
    function detachPlacement(sessionId, detached) {
      const located = locateSiblings(sessionId, detached)
      if (located === null || located.inferredParent === null) return null
      const ids = located.siblings.map((item) => item.id).filter((id) => id !== sessionId)
      const parentIndex = ids.indexOf(located.inferredParent)
      if (parentIndex < 0) return null
      ids.splice(parentIndex + 1, 0, sessionId)
      return { parentKey: located.parentKey, ids }
    }

    /**
     * Move one session one place inside its sibling group.
     *
     * @param sessionId - session id to move.
     * @param delta - -1 for up, +1 for down.
     */
    function moveSibling(sessionId, delta) {
      const located = locateSiblings(sessionId)
      if (located === null) return
      const { parentKey, siblings, index } = located
      const target = index + delta
      if (index < 0 || target < 0 || target >= siblings.length) return
      const ids = siblings.map((item) => item.id)
      const moved = ids[index]
      ids[index] = ids[target]
      ids[target] = moved
      state = { ...state, order: { ...state.order, [parentKey]: ids } }
      scheduleSave()
      void applyAll()
    }

    /**
     * Move one session to a fixed index inside its sibling group.
     *
     * @param sessionId - session id to move.
     * @param targetIndex - destination index in the sibling group.
     */
    function moveSiblingTo(sessionId, targetIndex) {
      const located = locateSiblings(sessionId)
      if (located === null) return
      const { parentKey, siblings, index } = located
      if (index < 0 || targetIndex < 0 || targetIndex >= siblings.length || targetIndex === index) return
      const ids = siblings.map((item) => item.id)
      const [moved] = ids.splice(index, 1)
      ids.splice(targetIndex, 0, moved)
      state = { ...state, order: { ...state.order, [parentKey]: ids } }
      scheduleSave()
      void applyAll()
    }

    /**
     * Actions for the Session 「…」/right-click menu.
     *
     * @param sessionId - clicked session id.
     * @returns menu actions (empty when the session is not in a cached tree).
     */
    function siblingActions(sessionId) {
      const located = locateSiblings(sessionId)
      if (located === null) return []
      const labels = uiText()
      const actions = []
      const parentId = located.inferredParent
      const workspace = uiWorkspace
      if (parentId !== null && workspace !== null && typeof workspace.openSession === 'function') {
        actions.push({
          id: 'lineage.open-parent',
          label: labels.openParent,
          run: () => {
            try {
              workspace.openSession(parentId)
            } catch (error) {
              warn('could not open parent session', error)
            }
          },
        })
      }
      if (located.inferredParent !== null) {
        const isDetached = detachedIds().has(sessionId)
        actions.push({
          id: isDetached ? 'lineage.attach' : 'lineage.detach',
          label: isDetached ? labels.attach : labels.detach,
          run: () => toggleDetached(sessionId),
        })
      }
      const last = located.siblings.length - 1
      if (last >= 1) {
        actions.push(
          {
            id: 'lineage.move-first',
            label: labels.moveFirst,
            disabled: located.index <= 0,
            run: () => moveSiblingTo(sessionId, 0),
          },
          {
            id: 'lineage.move-up',
            label: labels.moveUp,
            disabled: located.index <= 0,
            run: () => moveSibling(sessionId, -1),
          },
          {
            id: 'lineage.move-down',
            label: labels.moveDown,
            disabled: located.index >= last,
            run: () => moveSibling(sessionId, 1),
          },
          {
            id: 'lineage.move-last',
            label: labels.moveLast,
            disabled: located.index >= last,
            run: () => moveSiblingTo(sessionId, last),
          },
        )
      }
      actions.push({
        id: 'lineage.toggle-numbers',
        label: numbersEnabled() ? labels.hideNumbers : labels.showNumbers,
        run: toggleNumbers,
      })
      return actions
    }

    /**
     * Escape one session id for a CSS attribute selector.
     *
     * @param value - raw id.
     * @returns escaped id.
     */
    function cssEscape(value) {
      if (typeof CSS !== 'undefined' && typeof CSS.escape === 'function') return CSS.escape(value)
      return String(value).replace(/["\\]/g, '\\$&')
    }

    /**
     * Row element of one session id.
     *
     * @param sessionId - session id.
     * @returns row element or null.
     */
    function rowOfSession(sessionId) {
      return document.querySelector(`[data-row-key="session:${cssEscape(sessionId)}"]`)
    }

    /**
     * Ancestor session ids of one session on the display tree.
     *
     * @param sessionId - session id.
     * @returns ancestor ids from parent upward.
     */
    function ancestorIdsOf(sessionId) {
      const detached = detachedIds()
      for (const entry of trees.values()) {
        if (!entry.byId.has(sessionId)) continue
        const parents = displayParents(entry.sessions, detached, forkLinkMap())
        const chain = []
        const seen = new Set([sessionId])
        let parentId = parents.get(sessionId) ?? null
        while (typeof parentId === 'string' && !seen.has(parentId)) {
          seen.add(parentId)
          chain.push(parentId)
          parentId = parents.get(parentId) ?? null
        }
        return chain
      }
      return []
    }

    /**
     * Remove the ancestor-chain highlight.
     */
    function clearAncestorHighlight() {
      for (const row of highlightedRows) row.classList.remove('dsl-ancestor')
      highlightedRows = []
      hoveredSession = null
    }

    /**
     * Highlight the ancestor chain of one hovered session row.
     *
     * @param sessionId - hovered session id.
     */
    function updateAncestorHighlight(sessionId) {
      if (sessionId === hoveredSession) return
      for (const row of highlightedRows) row.classList.remove('dsl-ancestor')
      highlightedRows = []
      hoveredSession = sessionId
      for (const id of ancestorIdsOf(sessionId)) {
        const row = rowOfSession(id)
        if (row === null) continue
        row.classList.add('dsl-ancestor')
        highlightedRows.push(row)
      }
    }

    /**
     * Delegated pointerover handler for the ancestor-chain highlight.
     *
     * @param event - pointer event.
     */
    function onPointerOver(event) {
      const row = event.target?.closest?.('[data-row-key^="session:"]')
      if (!row) return
      updateAncestorHighlight(sessionIdOf(row))
    }

    /**
     * Delegated pointerout handler for the ancestor-chain highlight.
     *
     * @param event - pointer event.
     */
    function onPointerOut(event) {
      const row = event.target?.closest?.('[data-row-key^="session:"]')
      if (!row) return
      const next = event.relatedTarget
      if (next && row.contains(next)) return
      clearAncestorHighlight()
    }

    /**
     * Drop manual order/collapse/detach entries for sessions no longer returned
     * by any loaded workspace. Only runs once every mounted workspace tree is
     * loaded, so a slow workspace never loses its saved order.
     */
    function pruneState() {
      const known = new Set()
      for (const entry of trees.values()) {
        for (const item of entry.sessions) known.add(item.id)
      }
      if (known.size === 0) return
      let changed = false
      const nextOrder = {}
      for (const [key, ids] of Object.entries(state.order)) {
        if (key !== ROOT_KEY && !known.has(key)) {
          changed = true
          continue
        }
        const filtered = Array.isArray(ids) ? ids.filter((id) => known.has(id)) : []
        if (!Array.isArray(ids) || filtered.length !== ids.length) changed = true
        nextOrder[key] = filtered
      }
      const nextCollapsed = state.collapsed.filter((id) => known.has(id))
      if (nextCollapsed.length !== state.collapsed.length) changed = true
      const nextDetached = state.detached.filter((id) => known.has(id))
      if (nextDetached.length !== state.detached.length) changed = true
      if (!changed) return
      state = { ...state, order: nextOrder, collapsed: nextCollapsed, detached: nextDetached }
      scheduleSave()
    }

    /**
     * Apply the current lineage to every mounted workspace section.
     */
    async function applyAll() {
      if (disposed || applying) {
        if (applying) queued = true
        return
      }
      applying = true
      try {
        await ensureState()
        const collapsed = new Set(state.collapsed)
        const detached = detachedIds()
        const sections = workspaceSections().map((entry) => ({
          ...entry,
          rows: sessionRowsIn(entry.section),
        }))
        await Promise.all(sections.map(async (entry) => {
          try {
            await ensureTree(
              entry.workspaceId,
              entry.workspaceId === UNGROUPED_ID
                ? entry.rows.map(sessionIdOf).filter((id) => id !== '')
                : undefined,
            )
          } catch (error) {
            warn(`workspace ${entry.workspaceId}: lineage unavailable`, error)
          }
        }))
        let allLoaded = sections.length > 0
        // A launch opens as a plain list: every session with children starts
        // folded, so the sidebar is not a wall of branches until one is opened.
        if (!launchFolded && stateLoaded) {
          let folded = 0
          let sawTree = false
          for (const entry of sections) {
            const tree = trees.get(entry.workspaceId)
            if (tree === undefined) continue
            sawTree = true
            const parents = parentIdsWithChildren(computePlan(tree.sessions, {
              nativeRank: new Map(),
              collapsed: new Set(),
              detached,
              order: state.order,
              links: forkLinkMap(),
            }))
            for (const id of parents) {
              if (collapsed.has(id)) continue
              collapsed.add(id)
              folded += 1
            }
          }
          // Only a workspace we could read counts as the launch fold; if the
          // lineage API was down the next successful apply still folds.
          if (sawTree) launchFolded = true
          if (folded > 0) {
            state = { ...state, collapsed: [...collapsed] }
            scheduleSave()
          }
        }
        // A sidebar fork is created but never opened, so the row it produces is
        // the only feedback. Expand a collapsed ancestor chain and pulse it.
        const revealed = revealNewBranches(sections, collapsed)
        for (const entry of sections) {
          const tree = trees.get(entry.workspaceId)
          if (tree === undefined) allLoaded = false
          const rows = entry.rows
          const nativeRank = new Map(rows.map((row, index) => [sessionIdOf(row), index]))
          const plan = tree === undefined
            ? new Map()
            : computePlan(tree.sessions, { nativeRank, collapsed, detached, order: state.order, links: forkLinkMap() })
          try {
            const unknown = applySection(entry, plan, collapsed)
            if (tree !== undefined && unknown.length > 0) refetchWorkspace(entry.workspaceId)
          } catch (error) {
            warn(`workspace ${entry.workspaceId}: apply failed`, error)
          }
        }
        if (allLoaded) pruneState()
        for (const id of revealed) flashBranch(id)
      } catch (error) {
        warn('apply failed', error)
      } finally {
        applying = false
      }
      if (queued) {
        queued = false
        scheduleApply()
      }
    }

    /**
     * Coalesce DOM mutations into one apply.
     */
    function scheduleApply() {
      if (disposed) return
      clearTimeout(applyTimer)
      applyTimer = setTimeout(() => void applyAll(), APPLY_DEBOUNCE_MS)
    }

    /**
     * Observe the session list for rows React adds or replaces.
     *
     * The observer has to survive the sidebar being collapsed and expanded:
     * DSH unmounts the whole sidebar subtree there, so an observer bound to the
     * `[role="tree"]` element of the previous mount would go silent forever.
     * `document.body` is stable; every batch is filtered down to mutations that
     * touch the current tree (inside it, or on an ancestor that contains it), so
     * unrelated churn such as chat streaming does not trigger a re-apply.
     */
    function observe() {
      if (observer !== null) return
      observer = new MutationObserver((records) => {
        if (disposed) return
        const tree = document.querySelector('[role="tree"]')
        if (tree === null) return
        let relevant = false
        let removed = null
        for (const record of records) {
          if (record.type !== 'childList') continue
          const target = record.target
          const touchesTree = tree.contains(target)
            || (target instanceof Element && target.contains(tree))
          if (!touchesTree) continue
          if (record.addedNodes.length === 0 && record.removedNodes.length === 0) continue
          relevant = true
          if (removed !== null) continue
          for (const node of record.removedNodes) {
            const sessionId = sessionIdInNode(node)
            if (sessionId === null) continue
            const section = target instanceof Element ? target.closest('[data-dsl-section]') : null
            const workspaceId = section === null ? null : workspaceIdOfSection(section)
            if (workspaceId !== null) removed = { workspaceId, sessionId }
            break
          }
        }
        if (removed !== null) {
          const cached = trees.get(removed.workspaceId)
          if (cached !== undefined && cached.byId.has(removed.sessionId)) {
            // A row the cached tree knows disappeared natively (archive, move,
            // delete): the saved lineage may no longer be valid.
            refetchWorkspace(removed.workspaceId)
          }
        }
        if (relevant) scheduleApply()
      })
      observer.observe(document.body, { childList: true, subtree: true })
    }

    /**
     * Refresh cached trees when the page becomes visible again, so changes made
     * while the window was hidden (archive, move, delete) are picked up.
     */
    function onVisibilityRefresh() {
      if (disposed || document.visibilityState !== 'visible') return
      const now = Date.now()
      if (now - lastFocusRefresh < FOCUS_REFRESH_MS) return
      lastFocusRefresh = now
      for (const entry of workspaceSections()) refetchWorkspace(entry.workspaceId)
    }

    /**
     * Inject this plugin's stylesheet once.
     */
    function injectStyle() {
      if (styleEl !== null) return
      styleEl = document.createElement('style')
      styleEl.id = `${MARK}-style`
      styleEl.dataset.plugin = MARK
      styleEl.textContent = CSS
      document.head.append(styleEl)
    }

    /**
     * Remove every trace this plugin left in the page.
     */
    function cleanup() {
      disposed = true
      clearTimeout(applyTimer)
      clearTimeout(saveTimer)
      clearInterval(branchTimer)
      branchTimer = null
      clearInterval(chatTimer)
      chatTimer = 0
      if (chatObserver !== null) {
        chatObserver.disconnect()
        chatObserver = null
      }
      for (const button of document.querySelectorAll(`[${CHAT_ATTR}]`)) button.remove()
      if (observer !== null) {
        observer.disconnect()
        observer = null
      }
      if (styleEl !== null) {
        styleEl.remove()
        styleEl = null
      }
      for (const toggle of document.querySelectorAll('.dsl-toggle')) toggle.remove()
      for (const number of document.querySelectorAll('.dsl-number')) number.remove()
      for (const section of document.querySelectorAll('[data-dsl-section]')) {
        for (const child of Array.from(section.children)) {
          child.style.removeProperty('order')
          child.style.removeProperty('display')
        }
        section.removeAttribute('data-dsl-section')
      }
      for (const row of document.querySelectorAll('[data-row-key^="session:"]')) {
        row.style.removeProperty('--dsl-indent')
        row.classList.remove('dsl-ancestor')
        row.classList.remove('dsl-new-branch')
      }
      clearAncestorHighlight()
      uiWorkspace = null
      document.body.removeEventListener('pointerover', onPointerOver)
      document.body.removeEventListener('pointerout', onPointerOut)
      document.removeEventListener('visibilitychange', onVisibilityRefresh)
      if (window.__DSH_SESSION_LINEAGE_INSTANCE__ !== undefined) delete window.__DSH_SESSION_LINEAGE_INSTANCE__
    }

    /**
     * Mount the browser half.
     *
     * @param ctx - browser Cordis context.
     */
    function apply(ctx) {
      if (window.__DSH_SESSION_LINEAGE_INSTANCE__ !== undefined) {
        try {
          window.__DSH_SESSION_LINEAGE_INSTANCE__.dispose()
        } catch {
          /* a stale instance is simply replaced */
        }
      }
      if (!document.body) return
      injectStyle()
      observe()
      document.body.addEventListener('pointerover', onPointerOver)
      document.body.addEventListener('pointerout', onPointerOut)
      document.addEventListener('visibilitychange', onVisibilityRefresh)
      window.__DSH_SESSION_LINEAGE_INSTANCE__ = { dispose: cleanup, applyAll: () => void applyAll() }
      ctx.effect(() => () => cleanup(), `${MARK}: sidebar`)
      try {
        ctx.inject(['uiWorkspace'], (scope) => {
          uiWorkspace = scope.uiWorkspace ?? scope.get?.('uiWorkspace') ?? null
        })
        ctx.inject(['workspaces'], (scope) => {
          workspaces = scope.workspaces ?? scope.get?.('workspaces') ?? null
        })
        ctx.inject(['sessions'], (scope) => {
          sessions = scope.sessions ?? scope.get?.('sessions') ?? null
          scheduleChatSync()
        })
      } catch (error) {
        warn('workspace navigation service unavailable', error)
      }
      try {
        ctx.inject(['contextMenus'], (scope) => {
          try {
            const menus = scope.contextMenus ?? scope.get?.('contextMenus')
            if (!menus || typeof menus.register !== 'function') return
            scope.effect(() => menus.register({
              id: 'lineage.sibling-order',
              target: 'session',
              order: 400,
              resolve: (target) => siblingActions(target?.sessionId),
            }), `${MARK}: session menu`)
          } catch (error) {
            warn('session menu registration failed', error)
          }
        })
      } catch (error) {
        warn('context menu service unavailable', error)
      }
      try {
        ctx.inject(['contextMenus'], (scope) => {
          try {
            const menus = scope.contextMenus ?? scope.get?.('contextMenus')
            if (!menus || typeof menus.register !== 'function') return
            scope.effect(() => menus.register({
              id: 'lineage.branch-chat',
              target: 'session',
              order: 290,
              resolve: (target) => {
                const sessionId = target?.sessionId
                if (typeof sessionId !== 'string' || sessionId === '') return []
                return [{
                  id: 'lineage.branch-chat',
                  label: uiText().forkBranch,
                  run: () => { void branchFromHere(sessionId) },
                }]
              },
            }), `${MARK}: branch menu`)
          } catch (error) {
            warn('branch menu registration failed', error)
          }
        })
      } catch (error) {
        warn('branch menu service unavailable', error)
      }
      scheduleApply()
      branchTimer = setInterval(() => { void pollBranches() }, BRANCH_POLL_MS)
      observeChat()
      syncChatButtons()
      chatTimer = setInterval(syncChatButtons, CHAT_SYNC_MS)
    }

    return { inject: [], apply }
  },
})

/**
 * Build the sibling comparator for one parent group: the saved manual order
 * first, then creation time, then the native DOM index as the last tie-break.
 *
 * @param parentKey - parent id or {@link ROOT_KEY}.
 * @param nativeRank - session id to native DOM index.
 * @param order - saved manual sibling order (`state.order`).
 * @returns comparator over lineage nodes.
 */
function siblingComparator(parentKey, nativeRank, order) {
  const manual = Array.isArray(order[parentKey]) ? order[parentKey] : []
  const manualRank = new Map(manual.map((id, index) => [id, index]))
  return (left, right) => {
    const leftManual = manualRank.get(left.id)
    const rightManual = manualRank.get(right.id)
    if (leftManual !== undefined || rightManual !== undefined) {
      const a = leftManual === undefined ? Number.POSITIVE_INFINITY : leftManual
      const b = rightManual === undefined ? Number.POSITIVE_INFINITY : rightManual
      if (a !== b) return a - b
    }
    const leftCreated = Number(left.createdAt)
    const rightCreated = Number(right.createdAt)
    if (leftCreated !== rightCreated) return leftCreated - rightCreated
    const a = nativeRank.get(left.id) ?? Number.POSITIVE_INFINITY
    const b = nativeRank.get(right.id) ?? Number.POSITIVE_INFINITY
    return a - b
  }
}

/**
 * Display parent of every session: normally the inferred parent, but a
 * detached session skips its parent and hangs under that parent's own display
 * parent instead (one level up, next to the parent). Detaching several sessions
 * composes; ids without a usable inferred parent stay roots.
 *
 * @param sessions - lineage nodes of one workspace or section.
 * @param detached - set of detached session ids.
 * @param links - explicit child to parent edges recorded at fork time.
 * @returns session id to display parent id (null for a root).
 */
function displayParents(sessions, detached, links = null) {
  const known = new Set(sessions.map((item) => item.id))
  const inferred = new Map()
  const exact = links instanceof Map ? links : null
  for (const node of sessions) {
    const recorded = exact === null ? undefined : exact.get(node.id)
    const parentId = typeof recorded === 'string' && recorded !== node.id && known.has(recorded)
      ? recorded
      : typeof node.parentId === 'string' && known.has(node.parentId) ? node.parentId : null
    inferred.set(node.id, parentId)
  }
  const memo = new Map()
  const resolve = (id) => {
    if (memo.has(id)) return memo.get(id)
    const parentId = inferred.get(id) ?? null
    const result = parentId === null ? null : detached.has(id) ? resolve(parentId) : parentId
    memo.set(id, result)
    return result
  }
  const parents = new Map()
  for (const node of sessions) parents.set(node.id, resolve(node.id))
  return parents
}

/**
 * Preorder display plan: `sessionId -> { orderIndex, depth, hasChildren, hidden, parent }`.
 *
 * @param sessions - lineage nodes of one workspace or section.
 * @param options - `nativeRank`, `collapsed`, `detached`, the manual `order` and recorded `links`.
 * @returns display plan map.
 */
function computePlan(sessions, { nativeRank, collapsed, detached, order, links = null }) {
  const plan = new Map()
  const parents = displayParents(sessions, detached, links)
  const childrenByParent = new Map()
  for (const node of sessions) {
    const key = parents.get(node.id) ?? ROOT_KEY
    const siblings = childrenByParent.get(key)
    if (siblings === undefined) childrenByParent.set(key, [node])
    else siblings.push(node)
  }
  let orderIndex = 0
  const visit = (node, depth, hidden) => {
    const children = childrenByParent.get(node.id) ?? []
    plan.set(node.id, {
      orderIndex,
      depth,
      hasChildren: children.length > 0,
      hidden,
      parent: parents.get(node.id) ?? null,
    })
    orderIndex += 1
    children.sort(siblingComparator(node.id, nativeRank, order))
    const childHidden = hidden || collapsed.has(node.id)
    for (const child of children) visit(child, depth + 1, childHidden)
  }
  const roots = childrenByParent.get(ROOT_KEY) ?? []
  roots.sort(siblingComparator(ROOT_KEY, nativeRank, order))
  for (const root of roots) visit(root, 0, false)
  return plan
}

/**
 * Hierarchy numbers for the rows actually rendered in one section. A row the
 * sidebar filtered out (an archived row while the archive filter hides it, a
 * row not mounted yet) keeps its display order but does not consume a number;
 * a rendered row whose parent is filtered out numbers as a root.
 *
 * @param plan - display plan for the workspace.
 * @param mounted - ids of the session rows present in the DOM.
 * @returns session id to its `1.` / `2.1` number.
 */
function visibleNumbers(plan, mounted) {
  const ordered = [...plan.entries()].sort((left, right) => left[1].orderIndex - right[1].orderIndex)
  const numbers = new Map()
  const nextOrdinal = new Map()
  for (const [id, node] of ordered) {
    if (!mounted.has(id)) continue
    const parentNumber = node.parent === null ? undefined : numbers.get(node.parent)
    if (parentNumber === undefined) {
      const ordinal = (nextOrdinal.get(null) ?? 0) + 1
      nextOrdinal.set(null, ordinal)
      numbers.set(id, `${ordinal}.`)
      continue
    }
    const ordinal = (nextOrdinal.get(node.parent) ?? 0) + 1
    nextOrdinal.set(node.parent, ordinal)
    const base = parentNumber.endsWith('.') ? parentNumber.slice(0, -1) : parentNumber
    numbers.set(id, `${base}.${ordinal}`)
  }
  return numbers
}

/**
 * Parents that own at least one mounted child row. The collapse arrow belongs to
 * these rows only: a parent whose children are all filtered out (hidden behind
 * the sidebar's session watermark, archived, or in another section) has nothing
 * visible to collapse, so an arrow there is a dead end.
 *
 * @param plan - display plan for the workspace.
 * @param mounted - ids of the session rows present in the DOM.
 * @returns parent ids that have at least one mounted child.
 */
function parentsWithMountedChildren(plan, mounted) {
  const parents = new Set()
  for (const [id, node] of plan) {
    if (node.parent === null || !mounted.has(id)) continue
    parents.add(node.parent)
  }
  return parents
}

/**
 * Every session that owns at least one child in the display plan.
 *
 * A launch folds these so the sidebar opens as a flat list of conversations.
 *
 * @param plan - display plan for the workspace.
 * @returns ids of all parent sessions.
 */
function parentIdsWithChildren(plan) {
  const parents = new Set()
  for (const [id, node] of plan) {
    if (node.hasChildren) parents.add(id)
  }
  return parents
}

/**
 * Inclusive fork boundary of one conversation turn in a retained event window.
 *
 * The chat row only knows the turn number; DSH's fork takes an exact event seq.
 * The last `assistant/message` event of that turn is the boundary the native
 * per-message branch button uses, so the child starts with exactly that answer.
 *
 * @param entries - retained session event window entries.
 * @param turn - 1-based conversation turn.
 * @returns the boundary seq, or null when that turn is not loaded.
 */
function turnSeqFromEvents(entries, turn) {
  if (!Array.isArray(entries) || !Number.isSafeInteger(turn)) return null
  let answer = null
  for (const entry of entries) {
    if (entry === null || typeof entry !== 'object' || entry.type !== 'event') continue
    const event = entry.event
    if (event === null || typeof event !== 'object' || event.type !== 'assistant/message') continue
    if (event.data?.turn !== turn) continue
    if (typeof event.seq !== 'number') continue
    if (answer === null || event.seq > answer) answer = event.seq
  }
  if (answer === null) return null
  // The branch must carry exactly what the parent had when this answer closed:
  // the answer, then this turn's turn/end plus any trailing bookkeeping writes,
  // and nothing from a turn that starts after it (that one may still be running).
  let boundary = answer
  let closed = false
  for (const entry of entries) {
    if (entry === null || typeof entry !== 'object' || entry.type !== 'event') continue
    const event = entry.event
    if (event === null || typeof event !== 'object') continue
    if (typeof event.seq !== 'number' || event.seq <= boundary) continue
    if (event.type === 'turn/start' || event.type === 'user/message') break
    if (event.type === 'agent/inbox/spliced') break
    if (!closed) {
      if (event.type === 'turn/end') closed = true
      boundary = event.seq
      continue
    }
    if (event.type === 'assistant/message') break
    boundary = event.seq
  }
  return boundary
}

/**
 * Sessions to reveal because they appeared after the sidebar was rendered.
 *
 * DSH's fork action creates the child session without opening it, so the only
 * feedback is the new sidebar row. Rows present on the first render are only
 * recorded in `seen` (`seeding`, never revealed); a session that shows up
 * later, carries a parent and was created inside the reveal window is a branch
 * born while the page was open.
 *
 * @param sessions - lineage nodes of the loaded trees.
 * @param seen - ids already rendered; mutated with every id in `sessions`.
 * @param options - `seeding`, `now` and `windowMs`.
 * @returns ids of the branches to reveal.
 */
function revealableBranches(sessions, seen, { seeding = false, now = Date.now(), windowMs = 300000 } = {}) {
  const revealed = []
  for (const session of sessions) {
    if (session === null || typeof session !== 'object') continue
    const id = session.id
    if (typeof id !== 'string' || id === '') continue
    const isNew = !seen.has(id)
    seen.add(id)
    if (!isNew || seeding) continue
    if (typeof session.parentId !== 'string' || session.parentId === '') continue
    const created = typeof session.createdAt === 'number' ? session.createdAt : Date.parse(session.createdAt)
    if (!Number.isFinite(created) || now - created > windowMs) continue
    revealed.push(id)
  }
  return revealed
}

/**
 * Expand every collapsed ancestor a session renders under, so its row becomes
 * visible. Follows the display chain, not the inferred one, so a session shown
 * next to its parent (`detached`) expands what is actually above it.
 *
 * @param sessionId - the session to reveal.
 * @param displayParent - session id to display parent id (null for a root).
 * @param collapsed - collapsed set, mutated in place.
 * @returns true when at least one ancestor was expanded.
 */
function expandChain(sessionId, displayParent, collapsed) {
  let changed = false
  let current = displayParent.get(sessionId) ?? null
  const guard = new Set([sessionId])
  while (typeof current === 'string' && !guard.has(current)) {
    guard.add(current)
    if (collapsed.has(current)) {
      collapsed.delete(current)
      changed = true
    }
    current = displayParent.get(current) ?? null
  }
  return changed
}

// Node tests import this file directly; the browser never sees this hook.
if (typeof window === 'undefined') {
  globalThis.__DSH_SESSION_LINEAGE_TEST__ = {
    computePlan,
    displayParents,
    siblingComparator,
    visibleNumbers,
    parentsWithMountedChildren,
    parentIdsWithChildren,
    revealableBranches,
    expandChain,
    turnSeqFromEvents,
  }
}
