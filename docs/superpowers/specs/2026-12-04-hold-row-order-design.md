# Hold row order while editing a row

## Why

Editing an entry usually means changing the date, then the notes. Saving the date updates `items`,
which re-runs `sortItems` (date descending by default), so the row jumps elsewhere. If the new date
puts it past the first 25 rendered rows, it disappears. The user then has to find the row again to
edit its notes.

## Goals

- After an inline save, the edited row stays where it is.
- Rows never move while the user is clicking around in the table, so there is no shift under the
  pointer when they start editing another row.
- While the order is held, a "Re-sort" button tells the user the table is out of order and lets
  them re-sort when they choose.

## Non-goals

- Filters still apply as usual. If an edit makes a row stop matching an active filter, the row
  disappears as it does now.
- Batch edit is unchanged. Its Apply re-sorts right away.
- Tab moving from the date cell to the notes cell is not part of this change.

## Approaches

- **Hold the row order after an inline save (chosen).** Keeps the row under the cursor with no
  change to how editing works. The hold ends only on a view change or the Re-sort button. Ending it
  automatically when another row is edited was rejected: that re-sort happens under the pointer,
  shifting the row being clicked.
- Re-sort, then scroll to and highlight the row. Rejected: the table still jumps on every date edit.
- One edit form for the whole row (date and notes with one save). Rejected: a bigger UI change, and
  single-cell edits get slower.

## Design

- `App` gets a `heldIds` state: an array of ids, or `null`.
- When an inline save succeeds and no order is held, `App` saves the current displayed ids. Later
  saves, in this row or any other, keep the existing held order.
- A new pure helper, `holdOrder(sorted, ids)` in `frontend/utils.js`, decides the displayed order.
  With no held order it returns `sorted` unchanged. With one, rows in `ids` keep their saved order.
  Rows not in `ids` go after them, in sorted order (my call: in practice nothing adds rows during a
  hold, since adding a row resets it). Rows that have been deleted or filtered out are dropped.
  `visible`, select-all and CSV export all use this held order, so what you see is what gets
  exported.
- While `heldIds` is set, a "Re-sort" button appears in the table toolbar, left of "+ Add". The
  toolbar is right-aligned, so the existing buttons don't move. Clicking it resets the hold.
- The hold also resets (`heldIds = null`) when:
    - the sort column or direction, the filters, or the category changes. This happens in one
      `useEffect`, following the same pattern as the batch-state reset.
    - batch mode is turned on, or a new item is added.
- Tests: unit tests for `holdOrder` in `test/frontend/`. The wiring in `App` is not covered by tests,
  per AGENTS.md.

## Left to the builder

- Naming, and whether the reset triggers share one effect or use separate setters. Either is fine
  as long as each trigger above resets the hold.
