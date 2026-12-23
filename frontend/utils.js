export const PAGE_SIZE = 25;

export function hasNotes(items) {
    return items.some(
        (item) => item.notes !== null && item.notes !== undefined && item.notes !== '',
    );
}

export function sortItems(items, column, direction) {
    return [...items].sort((a, b) => {
        const av = (a[column] ?? '').toLowerCase();
        const bv = (b[column] ?? '').toLowerCase();
        const cmp = av < bv ? -1 : av > bv ? 1 : 0;
        return direction === 'asc' ? cmp : -cmp;
    });
}

export function formatDate(isoDate) {
    if (!isoDate) return '';
    const [year, month, day] = isoDate.split('-').map(Number);
    return new Date(year, month - 1, day).toLocaleDateString('en-US', {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
    });
}

export function filterItems(items, filters) {
    const { description = '', date = '', notes = '' } = filters || {};
    const descQ = description.toLowerCase();
    const dateQ = date.toLowerCase();
    const notesQ = notes.toLowerCase();
    return items.filter((item) => {
        if (descQ && !(item.description ?? '').toLowerCase().includes(descQ)) return false;
        if (dateQ) {
            const iso = (item.date ?? '').toLowerCase();
            const pretty = formatDate(item.date).toLowerCase();
            if (!iso.includes(dateQ) && !pretty.includes(dateQ)) return false;
        }
        if (notesQ && !(item.notes ?? '').toLowerCase().includes(notesQ)) return false;
        return true;
    });
}

// "Visible" = the post-filter, post-sort set of IDs. Select-all operates on the
// filtered set (not the rendered page), so users can act on rows below the
// infinite-scroll fold. Selections of IDs outside `visibleItemIds` are ignored
// for the purposes of computing this state.
export function computeSelectAllState(selectedIds, visibleItemIds) {
    if (visibleItemIds.length === 0) return 'none';
    let selectedCount = 0;
    for (const id of visibleItemIds) {
        if (selectedIds.has(id)) selectedCount++;
    }
    if (selectedCount === 0) return 'none';
    if (selectedCount === visibleItemIds.length) return 'all';
    return 'some';
}

// Toggle "select all" against the visible set. Selections of hidden (filtered-out)
// items are preserved across the toggle so filtering doesn't silently destroy
// prior selections.
export function toggleAllVisible(selectedIds, visibleItemIds) {
    const next = new Set(selectedIds);
    const allSelected = visibleItemIds.length > 0 && visibleItemIds.every((id) => next.has(id));
    if (allSelected) {
        for (const id of visibleItemIds) next.delete(id);
    } else {
        for (const id of visibleItemIds) next.add(id);
    }
    return next;
}

// Quote a CSV field only when it contains a delimiter, quote, or newline,
// doubling any embedded quotes per RFC 4180.
function csvField(value) {
    const s = value == null ? '' : String(value);
    return /["\n\r,]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

// Serialize items to RFC 4180 CSV text (CRLF line endings). Columns mirror the
// table: Description, Date (raw ISO), Notes. A header row is always emitted.
export function toCsv(items) {
    const header = ['Description', 'Date', 'Notes'];
    const rows = items.map((item) => [item.description, item.date, item.notes]);
    return [header, ...rows].map((row) => row.map(csvField).join(',')).join('\r\n');
}

export function buildBatchUpdates({ date, notes, clearNotes }) {
    const updates = {};
    if (date) updates.date = date;
    if (clearNotes) {
        updates.notes = null;
    } else {
        const trimmed = (notes ?? '').trim();
        if (trimmed) updates.notes = trimmed;
    }
    return updates;
}

// What deleting a category should do to the item view.
//
// Only the category currently being displayed invalidates the view. Clearing
// items unconditionally blanks the table for a category whose rows are still
// there, because the fetch effect keys off `category` and never re-runs when
// `category` did not change.
export function categoryDeletionEffects(deletedName, currentCategory, remainingCategories) {
    const wasCurrent = deletedName === currentCategory;
    return {
        resetItemView: wasCurrent,
        nextCategory: wasCurrent ? (remainingCategories[0]?.name ?? null) : currentCategory,
    };
}

// The category a page URL's query string asks for. One that doesn't exist, or
// no longer does, falls back to the first.
export function categoryFromSearch(search, categories) {
    const asked = new URLSearchParams(search).get('category');
    const found = categories.find((c) => c.name === asked) ?? categories[0];
    return found?.name ?? null;
}

// The query string that brings `category` back on reload; other parameters stay.
export function searchForCategory(search, category) {
    const params = new URLSearchParams(search);
    if (category) params.set('category', category);
    else params.delete('category');
    const query = params.toString();
    return query ? `?${query}` : '';
}

// Label for the batch-mode selection count.
//
// Apply acts on the whole selection, including rows the active filter has
// hidden (see `toggleAllVisible` — preserving them is deliberate). A bare count
// therefore understates what the button is about to change.
export function describeSelection(selectedIds, visibleItemIds) {
    const visible = new Set(visibleItemIds);
    let hidden = 0;
    for (const id of selectedIds) {
        if (!visible.has(id)) hidden++;
    }
    const base = `${selectedIds.size} selected`;
    return hidden > 0 ? `${base} (${hidden} hidden by filter)` : base;
}

// Remove one id from a selection, returning a new Set. A deleted row left in
// the selection makes the next Apply report a spurious failure from its 404.
export function deselectId(selectedIds, id) {
    const next = new Set(selectedIds);
    next.delete(id);
    return next;
}

// The explicitly persisted theme, or null if the user has not chosen one.
//
// Storage access throws outright in some contexts (Safari private mode raises
// SecurityError). Unguarded, that takes down the `useState` initializer below
// and the app never renders at all.
export function storedTheme(storage) {
    let stored = null;
    try {
        stored = storage?.getItem('theme');
    } catch {
        // Storage unavailable: treat it as "no explicit choice".
    }
    return stored === 'light' || stored === 'dark' ? stored : null;
}

// Resolve the theme to use: the persisted choice, else the OS preference.
export function readStoredTheme(storage, prefersDark) {
    return storedTheme(storage) ?? (prefersDark ? 'dark' : 'light');
}

// Persist the theme, tolerating storage that rejects writes. A failed write
// only means the choice won't survive a reload.
export function writeStoredTheme(storage, theme) {
    try {
        storage?.setItem('theme', theme);
        return true;
    } catch {
        return false;
    }
}

// Today's date as YYYY-MM-DD in local time. `toISOString` would give the UTC
// date, which is already tomorrow during a US evening.
export function localIsoDate(date = new Date()) {
    const y = date.getFullYear();
    const m = String(date.getMonth() + 1).padStart(2, '0');
    const d = String(date.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
}

// Whether a keydown on a date input should fill in today. Modified presses are
// left alone so browser shortcuts like Cmd+T still work.
export function isTodayShortcut(event) {
    return (
        (event.key === 't' || event.key === 'T') &&
        !event.metaKey &&
        !event.ctrlKey &&
        !event.altKey
    );
}

// Displays `sorted` in a previously captured id order, so rows edited inline
// stay put until the hold is released. Ids that have since been deleted or
// filtered out are dropped; rows the order never saw go last.
export function holdOrder(sorted, heldIds) {
    if (!heldIds) return sorted;
    const byId = new Map(sorted.map((item) => [item.id, item]));
    const held = heldIds.map((id) => byId.get(id)).filter(Boolean);
    const heldSet = new Set(heldIds);
    return [...held, ...sorted.filter((item) => !heldSet.has(item.id))];
}

// The hold to keep once an inline save resolves. `capturedIds` is the order
// shown before the save; the epochs count hold releases before and after the
// await, because a click that blurs an open cell starts its save before the
// click's own release runs, and that save must not bring the hold back.
export function heldIdsAfterSave(currentIds, capturedIds, epochAtSave, epochNow) {
    if (epochAtSave !== epochNow) return currentIds;
    return currentIds ?? capturedIds;
}

// The hold to keep once a new entry is saved, so it stays at the top where it
// was typed. None is needed if it sorts there anyway. The epochs work as in
// `heldIdsAfterSave`.
export function heldIdsAfterAdd(currentIds, capturedIds, id, sortsFirst, epochAtSave, epochNow) {
    if (epochAtSave !== epochNow || (!currentIds && sortsFirst)) return currentIds;
    return [id, ...(currentIds ?? capturedIds)];
}

// Whether a response is a sign-in refusal rather than an answer from the app.
//
// Access redirects an expired session to its login page, which `redirect:
// 'manual'` leaves as an opaque redirect with status 0. The Worker answers 403
// only for a missing or invalid Access token, so here a 403 means the same.
export function isSignedOut(response) {
    return response.type === 'opaqueredirect' || [0, 401, 403].includes(response.status);
}

export function signedOutMessage({ isWrite }) {
    return isWrite
        ? 'Signed out, so that change was not saved. Retry it after signing in.'
        : 'Signed out.';
}

// A write that got no answer may still have reached the server, so its message
// must not say either way. A PUT sets absolute values on a known id, so it can
// be repeated; a create can't in general, because each attempt generates a new id
// and a second one could add a second entry. See `draftSaveError` for the exception.
export function noAnswerMessage({ timedOut, method }) {
    const cause = timedOut
        ? "Timed out: the server didn't answer."
        : "Couldn't get an answer from the server.";
    if (method === 'GET') return `${cause} Check your connection, then reload the page.`;
    const next =
        method === 'PUT'
            ? 'It is safe to save it again.'
            : 'Reload the page to check before trying again.';
    return `${cause} That change may or may not have been saved. ${next}`;
}

// The error to show in an unsaved new entry that is still open. Its id was
// chosen when it was opened, so unlike other creates it can be sent again.
export function draftSaveError(err) {
    if (!err.unconfirmed) return err;
    const message = noAnswerMessage({ timedOut: err.timeout, method: 'PUT' });
    return { message, signedOut: err.signedOut, unconfirmed: true };
}

// The error to show when some of a batch's updates did not succeed.
export function describeBatchFailure(errors, total) {
    const unconfirmed = errors.filter((e) => e.unconfirmed).length;
    const notSent = errors.filter((e) => e.notSent).length;
    const failed = errors.length - unconfirmed - notSent;
    const signedOut = errors.some((e) => e.signedOut);

    const counts = [`Updated ${total - errors.length} of ${total}`];
    if (failed > 0) counts.push(`${failed} failed`);
    if (unconfirmed > 0) counts.push(`${unconfirmed} got no answer and may have been saved`);
    if (notSent > 0) counts.push(`${notSent} not sent`);

    let message = `${counts.join('; ')}.`;
    if (signedOut) message += ' Signed out; apply again after signing in.';
    else if (unconfirmed > 0) message += ' Applying again is safe.';
    return { message, signedOut };
}

// Whether a batch should stop sending: once one request is refused for sign-in
// or goes unanswered, the rest would most likely end the same way, each group
// taking a full timeout to do it.
export function shouldStopBatch(err) {
    return !!(err.signedOut || err.unconfirmed);
}

// Promise.allSettled over `items`, with at most `limit` calls of `fn` running.
// The browser queues requests beyond its own limit while their timeouts already
// run, so unlimited ones could time out unsent. After a rejection for which
// `stopWhen` is true, unstarted items reject with `notSent` set.
export async function settleWithLimit(items, limit, fn, stopWhen = () => false) {
    const results = new Array(items.length);
    let next = 0;
    let stopped = false;
    const worker = async () => {
        while (next < items.length) {
            const i = next++;
            if (stopped) {
                const reason = Object.assign(new Error('Not sent'), { notSent: true });
                results[i] = { status: 'rejected', reason };
                continue;
            }
            try {
                results[i] = { status: 'fulfilled', value: await fn(items[i]) };
            } catch (reason) {
                results[i] = { status: 'rejected', reason };
                if (stopWhen(reason)) stopped = true;
            }
        }
    };
    await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
    return results;
}

// An error that surfaces after the user has left the category it is about.
export function errorFrom(label, { message, signedOut }) {
    return { message: `${label}: ${message}`, signedOut };
}

// The accessible name of an open inline editor. A new entry has no description
// to be named by until it is saved.
export function editorLabel(field, description) {
    return `Edit ${field} of ${description || 'new entry'}`;
}

// The accessible name of the button that opens an inline editor. It replaces
// the button's content, so it has to repeat the value shown there. For a
// description, the entry's name already is that value.
export function editButtonLabel(field, description, value) {
    const label = editorLabel(field, description);
    return field === 'description' ? label : `${label}: ${value || 'empty'}`;
}

// Failed inline saves are a Map from cellKey to
//   { id, field, name, value, message, signedOut, unconfirmed, open }
// where `value` is the text that failed to save, `name` the row's description,
// and `open` says that text is still waiting to be saved or cancelled.
// `unconfirmed` means the server may hold a value other than the one shown.
export function cellKey(id, field) {
    return `${id}:${field}`;
}

export function recordFailedSave(failedSaves, cell, err) {
    const key = cellKey(cell.id, cell.field);
    const next = new Map(failedSaves);
    // Re-inserted last, which is what makes it the latest.
    next.delete(key);
    next.set(key, {
        ...cell,
        message: err.message,
        signedOut: !!err.signedOut,
        // A refused retry says nothing about whether an earlier, unanswered
        // save landed. Only a successful one settles that.
        unconfirmed: !!(err.unconfirmed || failedSaves.get(key)?.unconfirmed),
        open: true,
    });
    return next;
}

// The user gave up on a cell's text.
export function discardFailedSave(failedSaves, id, field) {
    const key = cellKey(id, field);
    const failure = failedSaves.get(key);
    if (!failure?.open) return failedSaves;
    const next = new Map(failedSaves);
    if (failure.unconfirmed) {
        next.set(key, {
            ...failure,
            message:
                'An earlier save got no answer, so the stored value may differ from the one shown. Reload the page to check.',
            signedOut: false,
            open: false,
        });
    } else {
        next.delete(key);
    }
    return next;
}

// Drop the failures a confirmed write to `fields` of `ids` settles. `keepOpen`
// spares cells whose text is still waiting to be saved.
export function settleFailedSaves(failedSaves, ids, fields, { keepOpen = false } = {}) {
    const next = new Map(failedSaves);
    for (const id of ids) {
        for (const field of fields) {
            const key = cellKey(id, field);
            if (!(keepOpen && next.get(key)?.open)) next.delete(key);
        }
    }
    return next.size === failedSaves.size ? failedSaves : next;
}

// The error to show for the most recent failed save, or null.
export function describeFailedSaves(failedSaves) {
    const latest = [...failedSaves.values()].at(-1);
    return latest ? errorFrom(`"${latest.name}"`, latest) : null;
}

// Why batch editing can't go ahead, or null. A batch could overwrite, or be
// overwritten by, text still waiting to be saved. The error names its cell so
// it can be hidden once that cell is settled.
export function batchBlockedBy(failedSaves, batchMode) {
    const waiting = [...failedSaves.values()].find((f) => f.open);
    if (!waiting) return null;
    const first = batchMode ? 'Leave batch mode, then save' : 'Save';
    return {
        message: `${first} or cancel (Escape) the unsaved ${waiting.field} of "${waiting.name}" before batch editing.`,
        cell: cellKey(waiting.id, waiting.field),
    };
}

// Whether closing a cell has to send a save. After an unconfirmed one, even the
// value shown must be sent, since the server may hold the other.
export function needsSave(newValue, shownValue, failure) {
    return newValue !== (shownValue ?? null) || !!failure?.unconfirmed;
}

// Whether a cell may take the focus back once its save resolves. The user can
// be typing in another cell by then, and taking focus from it would save
// half-typed text.
export function mayRefocus(activeElement, body, cell) {
    return !activeElement || activeElement === body || !!cell?.contains(activeElement);
}
