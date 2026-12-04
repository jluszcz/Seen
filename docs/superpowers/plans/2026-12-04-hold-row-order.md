# Hold Row Order While Editing Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** After an inline save, rows stay where they are until the user re-sorts or changes the view.

**Architecture:** A pure helper `holdOrder` in `frontend/utils.js` applies a saved order of ids to
the sorted list. `App` keeps `heldIds` state and sets it when the first inline save succeeds. A
Re-sort toolbar button, shown only during a hold, resets it. So do changes to the sort, filters or
category, turning on batch mode, and adding a row.

**Tech Stack:** Preact + htm, Vitest (unit tests on pure helpers only, no DOM).

**Spec:** `docs/superpowers/specs/2026-12-04-hold-row-order-design.md`

## Global Constraints

- Edit `frontend/`, never `public/script.js` or `public/styles.css`.
- Before each commit, run `npm run format:check`, `npm run lint`, `npm run build` and `npm test`;
  all must pass.
- Commit using the `jluszcz:commit` skill, on a feature branch (not `main`).
- Comments explain the non-obvious _why_ only.

## Review Focus

1. **Editing rows one after another:** neither the row being worked on nor any other row may move
   until Re-sort is clicked or the view changes. Check this by hand in `npm run dev`.
2. **Saving a value that hasn't changed** (`commit` skips `onSave`): this must not start a hold.
   This works without extra code because the hold is set only inside `saveField`.
3. **A save that fails** (API error): this must not start a hold. Set the hold only after the
   `await api(...)` succeeds.
4. **Deleting a held row:** `holdOrder` drops ids that are no longer in `sorted`. This is covered
   by the `holdOrder` tests in Task 1.
5. **The Re-sort button appearing:** it must not move "+ Add" or "Batch Edit". The toolbar is
   right-aligned, so the button goes first, on the left.

---

### Task 1: `holdOrder` helper

**Files:**

- Modify: `frontend/utils.js` (append the new export)
- Test: `test/frontend/utils.test.js` (add to the import list and add a `describe('holdOrder')` block)

**Interfaces:**

- Produces: `holdOrder(sorted: Item[], heldIds: string[] | null | undefined) => Item[]`

- [ ] **Step 1: Write the failing tests** in `test/frontend/utils.test.js`, using items such as
      `const a = { id: 'a' }`, `b`, `c`:
    - `returns sorted unchanged when heldIds is null`: `holdOrder([a, b], null)` returns the same
      array reference (`toBe`).
    - `orders rows by heldIds`: `holdOrder([c, a, b], ['a', 'b', 'c'])` equals `[a, b, c]`.
    - `uses the current item objects, not stale ones`: with `sorted = [{ id: 'a', date: 'new' }]`
      and `heldIds = ['a']`, the result's `[0].date` is `'new'`.
    - `drops held ids no longer present`: `holdOrder([b], ['a', 'b'])` equals `[b]`.
    - `appends rows not in heldIds in sorted order`: `holdOrder([c, a, b], ['b'])` equals
      `[b, c, a]`.

- [ ] **Step 2: Run and confirm they fail.** Run `npx vitest run test/frontend/utils.test.js`.
      Expected: FAIL because `holdOrder` is not exported.

- [ ] **Step 3: Implement `holdOrder` in `frontend/utils.js`.** Build a `Map` from id to item out
      of `sorted`. Map `heldIds` to items through it and drop the ones that are missing. Then
      append the items in `sorted` whose id is not in `heldIds`. If `heldIds` is null or undefined,
      return `sorted` itself.

- [ ] **Step 4: Run and confirm they pass.** Run `npx vitest run test/frontend/utils.test.js`.
      Expected: PASS.

- [ ] **Step 5: Commit** with the `jluszcz:commit` skill (it creates the feature branch). Suggested
      message: `feat(frontend): add holdOrder helper`.

### Task 2: Wire the hold into `App`

**Files:**

- Modify: `frontend/script.js`: `App` (around line 621 onward)
- Modify: `frontend/styles.css`: give `.resort-btn` the same rules as `.batch-toggle-btn` (around
  line 504)
- Modify: `AGENTS.md`: add `holdOrder` to the `utils.js` helper list, and add a Frontend bullet for
  the hold

**Interfaces:**

- Consumes: `holdOrder(sorted, heldIds)` from Task 1

- [ ] **Step 1: `App` state and derived order.**
    - Add `const [heldIds, setHeldIds] = useState(null)`.
    - After `sorted`, add `const displayed = useMemo(() => holdOrder(sorted, heldIds), [sorted, heldIds])`.
    - Switch every consumer of `sorted` to `displayed`: `visible`, `sortedIds` (rename it to
      `displayedIds`), the `IntersectionObserver` effect, the CSV export (`toCsv` and its
      dependency list), and `downloadDisabled`.

- [ ] **Step 2: Set the hold in `saveField`.** After the `await api(...)` succeeds, call
      `setHeldIds((h) => h ?? displayedIds)`. Here `displayedIds` is the render-time value captured
      by the closure, so it is the order before this save.

- [ ] **Step 3: Reset the hold.**
    - Add `useEffect(() => setHeldIds(null), [category, sortColumn, sortDir, filters])`.
    - Call `setHeldIds(null)` in `enterBatchMode` and in `addRow`, after the item is added.

- [ ] **Step 4: Add the Re-sort button.** When `heldIds` is set, render
      `<button class="resort-btn" title="Rows stay in place after edits; click to re-sort" onClick=${() => setHeldIds(null)}>Re-sort</button>`
      as the first child of `.table-toolbar`. In `styles.css`, add `.resort-btn` to the
      `.batch-toggle-btn` and `.batch-toggle-btn:hover` selectors.

- [ ] **Step 5: Update `AGENTS.md`.** Add `holdOrder` to the `frontend/utils.js` helper list.
      Under Frontend, add one bullet:
    - After an inline save, the row order is held (`holdOrder`), so edited rows don't jump away
      mid-edit.
    - The hold ends with the Re-sort button, a change of sort, filter or category, turning on
      batch mode, or adding a row.
    - It deliberately does not end when another row is edited, because that re-sort would shift
      rows under the pointer.

- [ ] **Step 6: Verify.** Run `npm run format:check && npm run lint && npm run build && npm test`.
      Expected: all pass. Then run `npm run dev` with seed data and check:
    - Edit a row's date to an old date: the row stays in place and Re-sort appears. Edit its notes:
      it still stays in place.
    - Edit another row: nothing moves.
    - Click Re-sort: the table re-sorts and the button disappears.
    - Edit again, then change the sort: the table re-sorts.

- [ ] **Step 7: Commit** with the `jluszcz:commit` skill. Suggested message:
      `feat(frontend): hold row order after inline edits`.
