import { describe, it, expect } from 'vitest';
import {
    hasNotes,
    sortItems,
    filterItems,
    formatDate,
    computeSelectAllState,
    toggleAllVisible,
    buildBatchUpdates,
    toCsv,
    categoryDeletionEffects,
    describeSelection,
    deselectId,
    readStoredTheme,
    storedTheme,
    localIsoDate,
    isTodayShortcut,
    holdOrder,
    heldIdsAfterSave,
} from '../../frontend/utils.js';

// ---------------------------------------------------------------------------
// hasNotes
// ---------------------------------------------------------------------------

describe('hasNotes', () => {
    it('returns false for empty array', () => {
        expect(hasNotes([])).toBe(false);
    });

    it('returns false when all notes are null', () => {
        expect(hasNotes([{ notes: null }, { notes: null }])).toBe(false);
    });

    it('returns false when all notes are undefined', () => {
        expect(hasNotes([{ notes: undefined }])).toBe(false);
    });

    it('returns false when all notes are empty string', () => {
        expect(hasNotes([{ notes: '' }])).toBe(false);
    });

    it('returns true when at least one item has a non-empty note', () => {
        expect(hasNotes([{ notes: null }, { notes: 'Great show' }])).toBe(true);
    });

    it('returns true when all items have notes', () => {
        expect(hasNotes([{ notes: 'a' }, { notes: 'b' }])).toBe(true);
    });
});

// ---------------------------------------------------------------------------
// sortItems
// ---------------------------------------------------------------------------

const ITEMS = [
    { id: '1', description: 'Charlie', date: '2026-03-01', notes: null },
    { id: '2', description: 'Alice', date: '2026-01-15', notes: 'Nice' },
    { id: '3', description: 'Bob', date: '2026-05-10', notes: null },
];

describe('sortItems', () => {
    it('does not mutate the original array', () => {
        const original = [...ITEMS];
        sortItems(ITEMS, 'description', 'asc');
        expect(ITEMS).toEqual(original);
    });

    it('sorts by description ascending', () => {
        const sorted = sortItems(ITEMS, 'description', 'asc');
        expect(sorted.map((i) => i.description)).toEqual(['Alice', 'Bob', 'Charlie']);
    });

    it('sorts by description descending', () => {
        const sorted = sortItems(ITEMS, 'description', 'desc');
        expect(sorted.map((i) => i.description)).toEqual(['Charlie', 'Bob', 'Alice']);
    });

    it('sorts by date ascending', () => {
        const sorted = sortItems(ITEMS, 'date', 'asc');
        expect(sorted.map((i) => i.date)).toEqual(['2026-01-15', '2026-03-01', '2026-05-10']);
    });

    it('sorts by date descending', () => {
        const sorted = sortItems(ITEMS, 'date', 'desc');
        expect(sorted.map((i) => i.date)).toEqual(['2026-05-10', '2026-03-01', '2026-01-15']);
    });

    it('sorts by notes, treating null as empty string (asc)', () => {
        const sorted = sortItems(ITEMS, 'notes', 'asc');
        // nulls sort before 'Nice' ascending
        const descriptions = sorted.map((i) => i.description);
        const niceIndex = descriptions.indexOf('Alice');
        expect(niceIndex).toBe(descriptions.length - 1);
    });
});

// ---------------------------------------------------------------------------
// filterItems
// ---------------------------------------------------------------------------

describe('filterItems', () => {
    it('returns all items when filters is empty', () => {
        expect(filterItems(ITEMS, {})).toHaveLength(3);
    });

    it('returns all items when filters is null/undefined', () => {
        expect(filterItems(ITEMS, null)).toHaveLength(3);
        expect(filterItems(ITEMS, undefined)).toHaveLength(3);
    });

    it('matches description case-insensitively', () => {
        const out = filterItems(ITEMS, { description: 'ALI' });
        expect(out.map((i) => i.description)).toEqual(['Alice']);
    });

    it('matches notes case-insensitively, treating null as no match', () => {
        const out = filterItems(ITEMS, { notes: 'nic' });
        expect(out.map((i) => i.description)).toEqual(['Alice']);
    });

    it('matches date by locale-formatted string', () => {
        const out = filterItems(ITEMS, { date: 'jan' });
        expect(out.map((i) => i.description)).toEqual(['Alice']);
    });

    it('matches date by ISO substring', () => {
        const out = filterItems(ITEMS, { date: '2026-01' });
        expect(out.map((i) => i.description)).toEqual(['Alice']);
    });

    it('combines multiple filters with AND semantics', () => {
        const out = filterItems(ITEMS, { description: 'a', date: '2026' });
        expect(out.map((i) => i.description)).toEqual(['Charlie', 'Alice']);
    });

    it('returns empty array when nothing matches', () => {
        expect(filterItems(ITEMS, { description: 'zzz' })).toEqual([]);
    });

    it('handles items with missing description/notes', () => {
        const items = [{ id: '1', description: null, date: '2026-01-01', notes: null }];
        expect(filterItems(items, { description: 'x' })).toEqual([]);
        expect(filterItems(items, { notes: 'x' })).toEqual([]);
    });
});

// ---------------------------------------------------------------------------
// formatDate
// ---------------------------------------------------------------------------

describe('formatDate', () => {
    it('returns empty string for falsy input', () => {
        expect(formatDate('')).toBe('');
        expect(formatDate(null)).toBe('');
        expect(formatDate(undefined)).toBe('');
    });

    it('formats a date string correctly', () => {
        expect(formatDate('2026-01-15')).toBe('Jan 15, 2026');
        expect(formatDate('2026-12-31')).toBe('Dec 31, 2026');
    });

    it('handles single-digit month and day', () => {
        expect(formatDate('2026-03-05')).toBe('Mar 5, 2026');
    });
});

// ---------------------------------------------------------------------------
// computeSelectAllState
// ---------------------------------------------------------------------------

describe('computeSelectAllState', () => {
    it('returns "none" when no items are visible', () => {
        expect(computeSelectAllState(new Set(['a', 'b']), [])).toBe('none');
    });

    it('returns "none" when no visible items are selected', () => {
        expect(computeSelectAllState(new Set(), ['a', 'b'])).toBe('none');
    });

    it('returns "all" when every visible item is selected', () => {
        expect(computeSelectAllState(new Set(['a', 'b']), ['a', 'b'])).toBe('all');
    });

    it('returns "some" when only part of the visible set is selected', () => {
        expect(computeSelectAllState(new Set(['a']), ['a', 'b'])).toBe('some');
    });

    it('ignores selected IDs that are not in the visible set', () => {
        // Hidden selections must not push the state to "all".
        expect(computeSelectAllState(new Set(['a', 'hidden']), ['a', 'b'])).toBe('some');
        // Or to "none" by inflating the count past zero erroneously.
        expect(computeSelectAllState(new Set(['hidden']), ['a', 'b'])).toBe('none');
        // Or report "all" when only hidden IDs are selected.
        expect(computeSelectAllState(new Set(['x', 'y']), ['a', 'b'])).toBe('none');
    });
});

// ---------------------------------------------------------------------------
// toggleAllVisible
// ---------------------------------------------------------------------------

describe('toggleAllVisible', () => {
    it('adds every visible ID when none are selected', () => {
        const next = toggleAllVisible(new Set(), ['a', 'b', 'c']);
        expect([...next].sort()).toEqual(['a', 'b', 'c']);
    });

    it('adds missing visible IDs when only some are selected', () => {
        const next = toggleAllVisible(new Set(['a']), ['a', 'b', 'c']);
        expect([...next].sort()).toEqual(['a', 'b', 'c']);
    });

    it('removes all visible IDs when all are selected', () => {
        const next = toggleAllVisible(new Set(['a', 'b']), ['a', 'b']);
        expect([...next]).toEqual([]);
    });

    it('preserves hidden selections when removing all visible', () => {
        const next = toggleAllVisible(new Set(['a', 'b', 'hidden']), ['a', 'b']);
        expect([...next]).toEqual(['hidden']);
    });

    it('preserves hidden selections when adding all visible', () => {
        const next = toggleAllVisible(new Set(['hidden']), ['a', 'b']);
        expect([...next].sort()).toEqual(['a', 'b', 'hidden']);
    });

    it('returns a new Set (does not mutate input)', () => {
        const original = new Set(['a']);
        const next = toggleAllVisible(original, ['a', 'b']);
        expect(next).not.toBe(original);
        expect([...original]).toEqual(['a']);
    });

    it('returns a copy of the input when there are no visible IDs', () => {
        const next = toggleAllVisible(new Set(['a']), []);
        expect([...next]).toEqual(['a']);
    });
});

// ---------------------------------------------------------------------------
// buildBatchUpdates
// ---------------------------------------------------------------------------

describe('buildBatchUpdates', () => {
    it('returns an empty object when nothing is set', () => {
        expect(buildBatchUpdates({ date: '', notes: '', clearNotes: false })).toEqual({});
    });

    it('includes date when set', () => {
        expect(buildBatchUpdates({ date: '2026-05-24', notes: '', clearNotes: false })).toEqual({
            date: '2026-05-24',
        });
    });

    it('includes notes when set', () => {
        expect(buildBatchUpdates({ date: '', notes: 'hi', clearNotes: false })).toEqual({
            notes: 'hi',
        });
    });

    it('includes both date and notes when set', () => {
        expect(buildBatchUpdates({ date: '2026-05-24', notes: 'hi', clearNotes: false })).toEqual({
            date: '2026-05-24',
            notes: 'hi',
        });
    });

    it('sends notes: null when clearNotes is true', () => {
        expect(buildBatchUpdates({ date: '', notes: '', clearNotes: true })).toEqual({
            notes: null,
        });
    });

    it('clearNotes overrides a notes value', () => {
        // If the user typed something then toggled clear, the clear wins.
        expect(buildBatchUpdates({ date: '', notes: 'ignored', clearNotes: true })).toEqual({
            notes: null,
        });
    });

    it('combines clearNotes with a date update', () => {
        expect(buildBatchUpdates({ date: '2026-05-24', notes: '', clearNotes: true })).toEqual({
            date: '2026-05-24',
            notes: null,
        });
    });

    it('omits whitespace-only notes', () => {
        expect(buildBatchUpdates({ date: '', notes: '   ', clearNotes: false })).toEqual({});
    });

    it('trims surrounding whitespace from notes', () => {
        expect(buildBatchUpdates({ date: '', notes: '  hello  ', clearNotes: false })).toEqual({
            notes: 'hello',
        });
    });
});

// ---------------------------------------------------------------------------
// toCsv
// ---------------------------------------------------------------------------

describe('toCsv', () => {
    it('emits a header row for an empty list', () => {
        expect(toCsv([])).toBe('Description,Date,Notes');
    });

    it('serializes description, raw ISO date, and notes', () => {
        const csv = toCsv([{ description: 'Show A', date: '2026-01-15', notes: 'great' }]);
        expect(csv).toBe('Description,Date,Notes\r\nShow A,2026-01-15,great');
    });

    it('renders missing notes as an empty field', () => {
        const csv = toCsv([{ description: 'Show A', date: '2026-01-15', notes: null }]);
        expect(csv).toBe('Description,Date,Notes\r\nShow A,2026-01-15,');
    });

    it('separates rows with CRLF', () => {
        const csv = toCsv([
            { description: 'A', date: '2026-01-01', notes: null },
            { description: 'B', date: '2026-01-02', notes: null },
        ]);
        expect(csv.split('\r\n')).toHaveLength(3);
    });

    it('quotes fields containing commas', () => {
        const csv = toCsv([{ description: 'Doe, John', date: '2026-01-15', notes: null }]);
        expect(csv).toBe('Description,Date,Notes\r\n"Doe, John",2026-01-15,');
    });

    it('escapes embedded double quotes by doubling them', () => {
        const csv = toCsv([{ description: 'The "Big" Show', date: '2026-01-15', notes: null }]);
        expect(csv).toBe('Description,Date,Notes\r\n"The ""Big"" Show",2026-01-15,');
    });

    it('quotes fields containing newlines', () => {
        const csv = toCsv([{ description: 'A', date: '2026-01-15', notes: 'line1\nline2' }]);
        expect(csv).toBe('Description,Date,Notes\r\nA,2026-01-15,"line1\nline2"');
    });
});

// ---------------------------------------------------------------------------
// categoryDeletionEffects
// ---------------------------------------------------------------------------

describe('categoryDeletionEffects', () => {
    const remaining = [{ name: 'books' }, { name: 'films' }];

    it('moves to the first remaining category when the current one is deleted', () => {
        expect(categoryDeletionEffects('music', 'music', remaining)).toEqual({
            resetItemView: true,
            nextCategory: 'books',
        });
    });

    it('reports no category left when the last one is deleted', () => {
        expect(categoryDeletionEffects('music', 'music', [])).toEqual({
            resetItemView: true,
            nextCategory: null,
        });
    });

    it('leaves the item view alone when another category is deleted', () => {
        // The fetch effect keys off `category`, so blanking the items without
        // changing the category leaves the table empty until the user switches
        // tabs — the current category's rows are still there on the server.
        expect(categoryDeletionEffects('music', 'films', remaining)).toEqual({
            resetItemView: false,
            nextCategory: 'films',
        });
    });
});

// ---------------------------------------------------------------------------
// describeSelection
// ---------------------------------------------------------------------------

describe('describeSelection', () => {
    it('reports a plain count when every selection is visible', () => {
        expect(describeSelection(new Set(['a', 'b']), ['a', 'b', 'c'])).toBe('2 selected');
    });

    it('calls out selections the filter is hiding', () => {
        // Apply acts on the whole selection, so a bare count understates what
        // the button is about to change.
        expect(describeSelection(new Set(['a', 'b', 'z']), ['a', 'b'])).toBe(
            '3 selected (1 hidden by filter)',
        );
    });

    it('pluralizes the hidden count', () => {
        expect(describeSelection(new Set(['a', 'y', 'z']), ['a'])).toBe(
            '3 selected (2 hidden by filter)',
        );
    });

    it('handles an empty selection', () => {
        expect(describeSelection(new Set(), ['a'])).toBe('0 selected');
    });
});

// ---------------------------------------------------------------------------
// deselectId
// ---------------------------------------------------------------------------

describe('deselectId', () => {
    it('drops the id and leaves the rest', () => {
        expect([...deselectId(new Set(['a', 'b']), 'a')]).toEqual(['b']);
    });

    it('does not mutate the original set', () => {
        const original = new Set(['a', 'b']);
        deselectId(original, 'a');
        expect(original.has('a')).toBe(true);
    });

    it('is a no-op for an id that was never selected', () => {
        expect([...deselectId(new Set(['a']), 'zz')]).toEqual(['a']);
    });
});

// ---------------------------------------------------------------------------
// readStoredTheme
// ---------------------------------------------------------------------------

describe('readStoredTheme', () => {
    const store = (value) => ({ getItem: () => value });

    it('uses a stored theme', () => {
        expect(readStoredTheme(store('dark'), false)).toBe('dark');
    });

    it('ignores a stored value that is not a theme', () => {
        expect(readStoredTheme(store('chartreuse'), true)).toBe('dark');
    });

    it('falls back to the OS preference when nothing is stored', () => {
        expect(readStoredTheme(store(null), true)).toBe('dark');
        expect(readStoredTheme(store(null), false)).toBe('light');
    });

    it('survives storage that throws', () => {
        // Safari in private mode throws SecurityError on access; an unguarded
        // read in the useState initializer means the app never renders at all.
        const throwing = {
            getItem: () => {
                throw new Error('SecurityError');
            },
        };
        expect(readStoredTheme(throwing, true)).toBe('dark');
    });

    it('survives a missing storage object', () => {
        expect(readStoredTheme(undefined, false)).toBe('light');
    });
});

// ---------------------------------------------------------------------------
// storedTheme
// ---------------------------------------------------------------------------

describe('storedTheme', () => {
    it('returns the persisted choice', () => {
        expect(storedTheme({ getItem: () => 'light' })).toBe('light');
    });

    it('returns null when nothing valid is stored, so the OS preference wins', () => {
        expect(storedTheme({ getItem: () => null })).toBe(null);
        expect(storedTheme({ getItem: () => 'chartreuse' })).toBe(null);
    });

    it('returns null when storage throws', () => {
        expect(
            storedTheme({
                getItem: () => {
                    throw new Error('SecurityError');
                },
            }),
        ).toBe(null);
    });
});

// ---------------------------------------------------------------------------
// localIsoDate
// ---------------------------------------------------------------------------

describe('localIsoDate', () => {
    it('formats the local calendar date as YYYY-MM-DD', () => {
        expect(localIsoDate(new Date(2026, 0, 5))).toBe('2026-01-05');
    });

    // The test runtime (workerd) is pinned to UTC, so a real Date cannot tell
    // local from UTC getters apart; a stub whose UTC accessors disagree can.
    it('uses local time, not UTC, late in the evening', () => {
        const lateEvening = {
            getFullYear: () => 2026,
            getMonth: () => 10,
            getDate: () => 7,
            getUTCFullYear: () => 2026,
            getUTCMonth: () => 10,
            getUTCDate: () => 8,
            toISOString: () => '2026-11-08T04:59:00.000Z',
        };
        expect(localIsoDate(lateEvening)).toBe('2026-11-07');
    });
});

// ---------------------------------------------------------------------------
// isTodayShortcut
// ---------------------------------------------------------------------------

describe('isTodayShortcut', () => {
    it('matches a bare t or T', () => {
        expect(isTodayShortcut({ key: 't' })).toBe(true);
        expect(isTodayShortcut({ key: 'T', shiftKey: true })).toBe(true);
    });

    it('ignores t combined with a command modifier', () => {
        expect(isTodayShortcut({ key: 't', metaKey: true })).toBe(false);
        expect(isTodayShortcut({ key: 't', ctrlKey: true })).toBe(false);
        expect(isTodayShortcut({ key: 't', altKey: true })).toBe(false);
    });

    it('ignores other keys', () => {
        expect(isTodayShortcut({ key: 'Enter' })).toBe(false);
        expect(isTodayShortcut({ key: '1' })).toBe(false);
    });
});

// ---------------------------------------------------------------------------
// holdOrder
// ---------------------------------------------------------------------------

describe('holdOrder', () => {
    const a = { id: 'a' };
    const b = { id: 'b' };
    const c = { id: 'c' };

    it('returns sorted unchanged when heldIds is null', () => {
        const sorted = [a, b];
        expect(holdOrder(sorted, null)).toBe(sorted);
    });

    it('orders rows by heldIds', () => {
        expect(holdOrder([c, a, b], ['a', 'b', 'c'])).toEqual([a, b, c]);
    });

    it('uses the current item objects, not stale ones', () => {
        expect(holdOrder([{ id: 'a', date: 'new' }], ['a'])[0].date).toBe('new');
    });

    it('drops held ids no longer present', () => {
        expect(holdOrder([b], ['a', 'b'])).toEqual([b]);
    });

    it('appends rows not in heldIds in sorted order', () => {
        expect(holdOrder([c, a, b], ['b'])).toEqual([b, c, a]);
    });
});

// ---------------------------------------------------------------------------
// heldIdsAfterSave
// ---------------------------------------------------------------------------

describe('heldIdsAfterSave', () => {
    it('starts a hold from the captured order when none is held', () => {
        expect(heldIdsAfterSave(null, ['a', 'b'], 0, 0)).toEqual(['a', 'b']);
    });

    it('keeps an existing hold', () => {
        expect(heldIdsAfterSave(['b', 'a'], ['a', 'b'], 0, 0)).toEqual(['b', 'a']);
    });

    it('does not restart a hold released while the save was in flight', () => {
        expect(heldIdsAfterSave(null, ['a', 'b'], 0, 1)).toBe(null);
    });
});
