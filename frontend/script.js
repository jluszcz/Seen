import { h, render } from 'preact';
import { useState, useEffect, useLayoutEffect, useMemo, useRef, useCallback } from 'preact/hooks';
import htm from 'htm';
import { api } from './api.js';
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
    categoryFromSearch,
    searchForCategory,
    describeSelection,
    deselectId,
    readStoredTheme,
    storedTheme,
    writeStoredTheme,
    localIsoDate,
    isTodayShortcut,
    holdOrder,
    heldIdsAfterSave,
    heldIdsAfterAdd,
    draftSaveError,
    describeBatchFailure,
    shouldStopBatch,
    settleWithLimit,
    errorFrom,
    editorLabel,
    cellKey,
    recordFailedSave,
    discardFailedSave,
    settleFailedSaves,
    describeFailedSaves,
    batchBlockedBy,
    needsSave,
    mayRefocus,
    PAGE_SIZE,
} from './utils.js';

const html = htm.bind(h);

// Matches the connections browsers open per host over HTTP/1.1.
const BATCH_CONCURRENCY = 6;

// Records the shown category in the page URL. A query string, unlike a path,
// needs no route in the Worker and, unlike a hash, survives signing in.
function writeCategoryUrl(category, { replace = false } = {}) {
    const { pathname, search } = window.location;
    const url = pathname + searchForCategory(search, category);
    if (replace) window.history.replaceState(null, '', url);
    else window.history.pushState(null, '', url);
}

// The category the page URL asks for. A URL naming one that doesn't exist is
// corrected; one naming none stays as it is.
function readCategoryUrl(categories) {
    const { search } = window.location;
    const category = categoryFromSearch(search, categories);
    if (new URLSearchParams(search).has('category')) {
        writeCategoryUrl(category, { replace: true });
    }
    return category;
}

function useTheme() {
    const [theme, setTheme] = useState(() =>
        readStoredTheme(
            globalThis.localStorage,
            window.matchMedia('(prefers-color-scheme: dark)').matches,
        ),
    );

    useEffect(() => {
        document.documentElement.dataset.theme = theme;
    }, [theme]);

    useEffect(() => {
        const mq = window.matchMedia('(prefers-color-scheme: dark)');
        const handler = (e) => {
            // Manual override in localStorage takes priority; only follow OS if none set.
            if (storedTheme(globalThis.localStorage) !== null) return;
            setTheme(e.matches ? 'dark' : 'light');
        };
        mq.addEventListener('change', handler);
        return () => mq.removeEventListener('change', handler);
    }, []);

    // Persist only on explicit toggle: a stored theme means "user chose this",
    // which is what disables OS-preference following above.
    const toggle = useCallback(() => {
        const next = theme === 'dark' ? 'light' : 'dark';
        writeStoredTheme(globalThis.localStorage, next);
        setTheme(next);
    }, [theme]);

    return { theme, toggle };
}

// Lucide icons (MIT) — currentColor inherits button color from CSS
const SunIcon = () => html`
    <svg
        xmlns="http://www.w3.org/2000/svg"
        width="16"
        height="16"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        stroke-width="2"
        stroke-linecap="round"
        stroke-linejoin="round"
        aria-hidden="true"
    >
        <circle cx="12" cy="12" r="4" />
        <path
            d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"
        />
    </svg>
`;

const MoonIcon = () => html`
    <svg
        xmlns="http://www.w3.org/2000/svg"
        width="16"
        height="16"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        stroke-width="2"
        stroke-linecap="round"
        stroke-linejoin="round"
        aria-hidden="true"
    >
        <path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z" />
    </svg>
`;

const DownloadIcon = () => html`
    <svg
        xmlns="http://www.w3.org/2000/svg"
        width="16"
        height="16"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        stroke-width="2"
        stroke-linecap="round"
        stroke-linejoin="round"
        aria-hidden="true"
    >
        <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
        <polyline points="7 10 12 15 17 10" />
        <line x1="12" x2="12" y1="15" y2="3" />
    </svg>
`;

function Tabs({
    categories,
    current,
    onSwitch,
    onAdd,
    onDelete,
    onDownload,
    downloadDisabled,
    theme,
    onToggleTheme,
}) {
    const title = theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode';
    const listRef = useRef(null);
    // The current tab can start outside the part of the list that fits.
    useEffect(() => {
        listRef.current
            ?.querySelector('.active')
            ?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    }, [current]);
    return html`
        <nav class="tabs">
            <div class="tab-list" ref=${listRef}>
                ${categories.map(
                    (cat) => html`
                        <div
                            key=${cat.id}
                            class=${'tab-wrap' + (cat.name === current ? ' active' : '')}
                        >
                            <button
                                class="tab"
                                aria-current=${cat.name === current ? 'true' : undefined}
                                onClick=${() => onSwitch(cat.name)}
                            >
                                ${cat.label}
                            </button>
                            <button
                                class="tab-delete"
                                title="Delete category"
                                aria-label=${`Delete category ${cat.label}`}
                                onClick=${() => onDelete(cat)}
                            >
                                ×
                            </button>
                        </div>
                    `,
                )}
            </div>
            <button
                class="tab-add-btn"
                title="Add category"
                aria-label="Add category"
                onClick=${onAdd}
            >
                +
            </button>
            <button
                class="download-btn"
                title="Download this category as CSV"
                aria-label="Download this category as CSV"
                disabled=${downloadDisabled}
                onClick=${onDownload}
            >
                <${DownloadIcon} />
            </button>
            <button class="theme-btn" title=${title} aria-label=${title} onClick=${onToggleTheme}>
                ${theme === 'dark' ? html`<${SunIcon} />` : html`<${MoonIcon} />`}
            </button>
        </nav>
    `;
}

// Signing in needs a top-level navigation. While the table is up that opens a
// new tab, since leaving the page would discard unsaved edits; the session
// cookie is shared, so the edit can then be retried here.
function ErrorBanner({ errors, keepPage }) {
    return html`
        <div class="error" role="alert">
            ${errors.map((e, i) => html`<div key=${i}>${e.message}</div>`)}
            ${
                errors.some((e) => e.signedOut) &&
                html`<a
                    class="error-link"
                    href=${window.location.pathname + window.location.search}
                    target=${keepPage ? '_blank' : undefined}
                    rel="noopener"
                    >Sign in again</a
                >`
            }
        </div>
    `;
}

function SortTh({ label, sortKey, sortColumn, sortDir, onToggle }) {
    const active = sortColumn === sortKey;
    const cls = 'sortable' + (active ? (sortDir === 'asc' ? ' sort-asc' : ' sort-desc') : '');
    const indicator = active ? (sortDir === 'asc' ? '↑' : '↓') : '↕';
    const ariaSort = active ? (sortDir === 'asc' ? 'ascending' : 'descending') : undefined;
    return html`
        <th class=${cls} aria-sort=${ariaSort}>
            <button class="th-sort-btn" onClick=${() => onToggle(sortKey)}>
                ${label}<span class="sort-indicator">${indicator}</span>
            </button>
        </th>
    `;
}

function FilterTh({ filterKey, filters, onChange }) {
    if (!filterKey) return html`<th></th>`;
    return html`
        <th>
            <input
                type="text"
                class="filter-input"
                placeholder="Filter…"
                aria-label=${`Filter by ${filterKey}`}
                value=${filters[filterKey] || ''}
                onInput=${(e) => onChange(filterKey, e.target.value)}
            />
        </th>
    `;
}

function SelectAllCheckbox({ state, onChange }) {
    const ref = useRef(null);
    useEffect(() => {
        if (!ref.current) return;
        ref.current.checked = state === 'all';
        ref.current.indeterminate = state === 'some';
    }, [state]);
    return html`<input
        type="checkbox"
        aria-label="Select all entries"
        ref=${ref}
        onChange=${onChange}
    />`;
}

function BatchPanel({
    selectedCount,
    selectionLabel,
    batchDate,
    batchNotes,
    batchClearNotes,
    applying,
    onDateChange,
    onNotesChange,
    onClearNotesChange,
    onApply,
    onCancel,
}) {
    const canApply = !applying && selectedCount > 0 && (batchDate || batchNotes || batchClearNotes);
    // Use explicit htmlFor/id pairs (not wrapping <label>) so the label-input
    // association survives iOS Safari swallowing label clicks on date inputs.
    return html`
        <div class="batch-panel">
            <span class="batch-count">${selectionLabel}</span>
            <div class="batch-field">
                <label for="batch-date" class="batch-label">Date</label>
                <input
                    id="batch-date"
                    type="date"
                    class="batch-input"
                    value=${batchDate}
                    onInput=${(e) => onDateChange(e.target.value)}
                    onKeyDown=${(e) => {
                        if (isTodayShortcut(e)) {
                            e.preventDefault();
                            onDateChange(localIsoDate());
                        }
                    }}
                />
            </div>
            <div class="batch-field">
                <label for="batch-notes" class="batch-label">Notes</label>
                <input
                    id="batch-notes"
                    type="text"
                    class="batch-input batch-notes-input"
                    placeholder=${batchClearNotes ? '(will be cleared)' : 'Notes…'}
                    value=${batchClearNotes ? '' : batchNotes}
                    disabled=${batchClearNotes}
                    onInput=${(e) => onNotesChange(e.target.value)}
                />
            </div>
            <label class="batch-clear" for="batch-clear-notes">
                <input
                    id="batch-clear-notes"
                    type="checkbox"
                    checked=${batchClearNotes}
                    onChange=${(e) => onClearNotesChange(e.target.checked)}
                />
                <span>Clear notes</span>
            </label>
            <div class="batch-actions">
                <button class="batch-apply-btn" disabled=${!canApply} onClick=${onApply}>
                    ${applying ? 'Applying…' : 'Apply'}
                </button>
                <button class="batch-cancel-btn" disabled=${applying} onClick=${onCancel}>
                    Cancel
                </button>
            </div>
        </div>
    `;
}

function EditableCell({
    item,
    field,
    value,
    inputType,
    autoEdit,
    onSave,
    onDiscard,
    failure,
    batchMode,
}) {
    const [opened, setOpened] = useState(!!autoEdit);
    // Unsaved text reopens its cell when the row is rendered again, e.g. after
    // being filtered out. Batch mode shows it closed: see onCellClick.
    const editing = !batchMode && (opened || !!failure?.open);
    const [saving, setSaving] = useState(false);
    const inputRef = useRef(null);
    const tdRef = useRef(null);
    const cancelledRef = useRef(false);
    const exitViaKeyboardRef = useRef(false);
    const valueRef = useRef(value);
    valueRef.current = value;
    const failureRef = useRef(failure);
    failureRef.current = failure;

    // Keyed on `opened`, not `editing`: a cell reopened for its unsaved text
    // must not take the focus.
    useEffect(() => {
        if (opened && inputRef.current) {
            // Browsers differ on whether removing a focused input fires the
            // blur that consumes this flag.
            cancelledRef.current = false;
            inputRef.current.focus();
            if (typeof inputRef.current.select === 'function') inputRef.current.select();
        }
    }, [opened]);

    // When an edit ends via Enter/Escape, return focus to the cell so keyboard
    // users keep their place; mouse blurs leave focus where the user clicked.
    useEffect(() => {
        if (!editing && exitViaKeyboardRef.current) {
            exitViaKeyboardRef.current = false;
            if (mayRefocus(document.activeElement, document.body, tdRef.current)) {
                tdRef.current?.focus();
            }
        }
    }, [editing]);

    // A failed save leaves the cell open, but disabling the input took its focus.
    useEffect(() => {
        if (editing && !saving && exitViaKeyboardRef.current) {
            exitViaKeyboardRef.current = false;
            if (mayRefocus(document.activeElement, document.body, tdRef.current)) {
                inputRef.current?.focus();
            }
        }
    }, [editing, saving]);

    const close = useCallback(() => {
        onDiscard(item.id, field);
        setOpened(false);
    }, [field, item.id, onDiscard]);

    const commit = useCallback(async () => {
        if (cancelledRef.current) {
            cancelledRef.current = false;
            close();
            return;
        }
        const raw = (inputRef.current?.value ?? '').trim();
        const newValue = raw || null;
        if (field !== 'notes' && !newValue) {
            close();
            return;
        }
        if (needsSave(newValue, valueRef.current, failureRef.current)) {
            // Disable rather than close: a slow save otherwise leaves an
            // editable-looking input that re-enters commit on every blur.
            setSaving(true);
            let saved;
            try {
                saved = await onSave(item.id, field, newValue);
            } finally {
                setSaving(false);
            }
            // Stay open so the typed text survives and can be saved again.
            if (!saved) return;
        }
        close();
    }, [field, item.id, onSave, close]);

    if (editing) {
        const onKey = (e) => {
            if (inputType === 'date' && isTodayShortcut(e)) {
                e.preventDefault();
                e.target.value = localIsoDate();
                return;
            }
            if (e.key === 'Enter' && inputType !== 'textarea') {
                e.preventDefault();
                exitViaKeyboardRef.current = true;
                e.target.blur();
            }
            if (e.key === 'Escape') {
                cancelledRef.current = true;
                exitViaKeyboardRef.current = true;
                close();
            }
        };
        const common = {
            ref: inputRef,
            class: 'cell-input',
            defaultValue: (failure?.open ? failure.value : value) || '',
            'aria-label': editorLabel(field, item.description),
            'aria-invalid': failure ? 'true' : undefined,
            onBlur: commit,
            onKeyDown: onKey,
            disabled: saving,
        };
        return html`
            <td ref=${tdRef} class=${'editable' + (failure ? ' unsaved' : '')} data-field=${field}>
                ${
                    inputType === 'textarea'
                        ? html`<textarea ...${common} rows="2"></textarea>`
                        : html`<input
                              ...${common}
                              type=${inputType === 'date' ? 'date' : 'text'}
                          />`
                }
            </td>
        `;
    }

    const display =
        field === 'date'
            ? value
                ? formatDate(value)
                : ''
            : value || (field === 'notes' ? '—' : '');
    const cls = !value ? 'cell-placeholder' : '';
    // In batch mode the row's click target is the selection checkbox; clicking
    // a cell must not enter inline edit, which would race with batch apply.
    const onCellClick = batchMode ? undefined : () => setOpened(true);
    const onCellKeyDown = batchMode
        ? undefined
        : (e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  setOpened(true);
              }
          };
    // role/aria-label make the cell discoverable as activatable by screen
    // readers; the label repeats the value because aria-label replaces content.
    return html`
        <td
            ref=${tdRef}
            class=${'editable' + (batchMode ? ' batch-locked' : '') + (failure ? ' unsaved' : '')}
            title=${failure?.message}
            data-field=${field}
            tabindex=${batchMode ? undefined : 0}
            role=${batchMode ? undefined : 'button'}
            aria-label=${batchMode ? undefined : `Edit ${field}${display ? `: ${display}` : ''}`}
            onClick=${onCellClick}
            onKeyDown=${onCellKeyDown}
        >
            <span class=${cls}>${display}</span>
        </td>
    `;
}

// Pressing Discard must not blur the open cell first, which would save it.
const keepFocus = (e) => e.preventDefault();

function Row({
    item,
    isDraft,
    showNotes,
    onSave,
    onDiscard,
    failedSaves,
    onDelete,
    batchMode,
    selected,
    onToggleSelect,
}) {
    return html`
        <tr class=${isDraft ? 'new-row' : undefined}>
            ${batchMode && isDraft ? html`<td class="batch-check"></td>` : null}
            ${
                batchMode && !isDraft
                    ? html`
                          <td class="batch-check">
                              <input
                                  type="checkbox"
                                  aria-label=${`Select ${item.description}`}
                                  checked=${selected}
                                  onChange=${() => onToggleSelect(item.id)}
                              />
                          </td>
                      `
                    : null
            }
            <${EditableCell}
                item=${item}
                field="description"
                value=${item.description}
                inputType="input"
                autoEdit=${isDraft}
                onSave=${onSave}
                onDiscard=${onDiscard}
                failure=${failedSaves.get(cellKey(item.id, 'description'))}
                batchMode=${batchMode && !isDraft}
            />
            <${EditableCell}
                item=${item}
                field="date"
                value=${item.date}
                inputType="date"
                onSave=${onSave}
                onDiscard=${onDiscard}
                failure=${failedSaves.get(cellKey(item.id, 'date'))}
                batchMode=${batchMode}
            />
            ${
                showNotes
                    ? html`<${EditableCell}
                          item=${item}
                          field="notes"
                          value=${item.notes}
                          inputType="textarea"
                          onSave=${onSave}
                          onDiscard=${onDiscard}
                          failure=${failedSaves.get(cellKey(item.id, 'notes'))}
                          batchMode=${batchMode}
                      />`
                    : html`<td></td>`
            }
            <td>
                ${
                    isDraft
                        ? html`<button
                              class="delete-btn"
                              title="Discard"
                              aria-label="Discard new entry"
                              disabled=${item.saving}
                              onMouseDown=${keepFocus}
                              onClick=${() => onDiscard(item.id, 'description')}
                          >
                              ×
                          </button>`
                        : html`<button
                              class="delete-btn"
                              title="Delete"
                              aria-label=${`Delete ${item.description}`}
                              onClick=${() => onDelete(item.id)}
                          >
                              ×
                          </button>`
                }
            </td>
        </tr>
    `;
}

// Description, Date, Notes, delete-button — fixed across all rows.
const STATIC_COL_COUNT = 4;

function ItemsTable({
    items,
    draft,
    sortColumn,
    sortDir,
    filters,
    showNotes,
    hasActiveFilter,
    onToggleSort,
    onFilterChange,
    onShowNotes,
    onSave,
    onDiscard,
    failedSaves,
    onDelete,
    batchMode,
    selectedIds,
    onToggleSelect,
    onToggleSelectAll,
    selectAllState,
}) {
    const colCount = STATIC_COL_COUNT + (batchMode ? 1 : 0);
    // One keyed list, so a saved draft's row keeps its focus and open cells.
    const rows = draft ? [draft, ...items] : items;
    return html`
        <table id="items-table">
            <thead>
                <tr>
                    ${
                        batchMode
                            ? html`
                                  <th class="batch-check">
                                      <${SelectAllCheckbox}
                                          state=${selectAllState}
                                          onChange=${onToggleSelectAll}
                                      />
                                  </th>
                              `
                            : null
                    }
                    <${SortTh}
                        label="Description"
                        sortKey="description"
                        sortColumn=${sortColumn}
                        sortDir=${sortDir}
                        onToggle=${onToggleSort}
                    />
                    <${SortTh}
                        label="Date"
                        sortKey="date"
                        sortColumn=${sortColumn}
                        sortDir=${sortDir}
                        onToggle=${onToggleSort}
                    />
                    ${
                        showNotes
                            ? html`<${SortTh}
                                  label="Notes"
                                  sortKey="notes"
                                  sortColumn=${sortColumn}
                                  sortDir=${sortDir}
                                  onToggle=${onToggleSort}
                              />`
                            : html`<th>
                                  <button class="show-notes-btn" onClick=${onShowNotes}>
                                      + Notes
                                  </button>
                              </th>`
                    }
                    <th><span class="visually-hidden">Actions</span></th>
                </tr>
                <tr class="filter-row">
                    ${batchMode ? html`<th class="batch-check"></th>` : null}
                    <${FilterTh}
                        filterKey="description"
                        filters=${filters}
                        onChange=${onFilterChange}
                    />
                    <${FilterTh} filterKey="date" filters=${filters} onChange=${onFilterChange} />
                    <${FilterTh}
                        filterKey=${showNotes ? 'notes' : null}
                        filters=${filters}
                        onChange=${onFilterChange}
                    />
                    <th></th>
                </tr>
            </thead>
            <tbody>
                ${
                    rows.length === 0
                        ? html` <tr>
                              <td colspan=${colCount} class="empty-state">
                                  ${
                                      hasActiveFilter
                                          ? 'No matches for current filter.'
                                          : 'No entries yet — click + Add to get started.'
                                  }
                              </td>
                          </tr>`
                        : rows.map(
                              (item) =>
                                  html`<${Row}
                                      key=${item.id}
                                      item=${item}
                                      isDraft=${item === draft}
                                      showNotes=${showNotes}
                                      onSave=${onSave}
                                      onDiscard=${onDiscard}
                                      failedSaves=${failedSaves}
                                      onDelete=${onDelete}
                                      batchMode=${batchMode}
                                      selected=${selectedIds.has(item.id)}
                                      onToggleSelect=${onToggleSelect}
                                  />`,
                          )
                }
            </tbody>
        </table>
    `;
}

function App() {
    const [categories, setCategories] = useState([]);
    const [category, setCategory] = useState(null);
    const [items, setItems] = useState([]);
    const [sortColumn, setSortColumn] = useState('date');
    const [sortDir, setSortDir] = useState('desc');
    const [renderedCount, setRenderedCount] = useState(PAGE_SIZE);
    const [notesForced, setNotesForced] = useState(false);
    const [filters, setFilters] = useState({});
    // A new entry not saved yet: { id, description, date, notes, saving }. Kept out
    // of `items` so filters, sorting, selection and CSV export don't see it. The
    // ref is the same value for handlers that outlive the render they came from.
    const [draft, setDraftState] = useState(null);
    const draftRef = useRef(null);
    const setDraft = useCallback((next) => {
        draftRef.current = next;
        setDraftState(next);
    }, []);
    // Resolves to whether the entry was created; null when no create is running.
    const creatingRef = useRef(null);
    const discardedIdRef = useRef(null);
    const addBtnRef = useRef(null);
    const refocusAddRef = useRef(false);
    useEffect(() => {
        if (draft || !refocusAddRef.current) return;
        refocusAddRef.current = false;
        addBtnRef.current?.focus();
    }, [draft]);
    const [loadingCategories, setLoadingCategories] = useState(true);
    const [loadingItems, setLoadingItems] = useState(true);
    // A failed load hides the table, which would otherwise claim the category has
    // no entries. A failed action leaves it up, along with whatever is being
    // typed in it.
    const [categoriesError, setCategoriesError] = useState(null);
    const [itemsError, setItemsError] = useState(null);
    const [actionError, setError] = useState(null);
    const [failedSaves, setFailedSaves] = useState(new Map());
    const actionErrorSettled = actionError?.cell && !failedSaves.get(actionError.cell)?.open;
    const errors = [
        categoriesError,
        itemsError,
        actionErrorSettled ? null : actionError,
        describeFailedSaves(failedSaves),
    ].filter(Boolean);
    const [batchMode, setBatchMode] = useState(false);
    const [selectedIds, setSelectedIds] = useState(new Set());
    const [batchDate, setBatchDate] = useState('');
    const [batchNotes, setBatchNotes] = useState('');
    const [batchClearNotes, setBatchClearNotes] = useState(false);
    const [applyingBatch, setApplyingBatch] = useState(false);
    // Row order captured at the first inline save; null when the table sorts live.
    const [heldIds, setHeldIds] = useState(null);
    const holdEpochRef = useRef(0);
    const releaseHold = useCallback(() => {
        holdEpochRef.current += 1;
        setHeldIds(null);
    }, []);
    const { theme, toggle: toggleTheme } = useTheme();

    // Counts category changes, so a request can tell on return that the view it
    // was sent from is gone. Errors are cleared here rather than when the new
    // items load, which would hide a failure arriving in between. Rows are
    // cleared too, because the CSV button stays up while a load is pending or
    // failed, and would export them under the new category's name.
    const viewEpochRef = useRef(0);
    useLayoutEffect(() => {
        viewEpochRef.current += 1;
        setItems([]);
        setError(null);
        setItemsError(null);
        setFailedSaves(new Map());
        discardedIdRef.current = draftRef.current?.id ?? null;
        setDraft(null);
    }, [category, setDraft]);
    const categoryLabel = categories.find((c) => c.name === category)?.label;

    const loading = loadingCategories || loadingItems;
    const sentinelRef = useRef(null);

    useEffect(() => {
        (async () => {
            try {
                const { categories } = await api('/api/categories');
                setCategories(categories);
                setCategory(readCategoryUrl(categories));
                if (!categories[0]) setLoadingItems(false);
            } catch (err) {
                setCategoriesError(err);
                setLoadingItems(false);
            } finally {
                setLoadingCategories(false);
            }
        })();
    }, []);

    useEffect(() => {
        if (!category) return;
        // Ignore responses that land after the user has switched away, so a
        // slow fetch can't overwrite the current category's items.
        let stale = false;
        setLoadingItems(true);
        (async () => {
            try {
                const { items } = await api(`/api/items?category=${encodeURIComponent(category)}`);
                if (stale) return;
                setItems(items);
            } catch (err) {
                if (!stale) setItemsError(err);
            } finally {
                if (!stale) setLoadingItems(false);
            }
        })();
        return () => {
            stale = true;
        };
    }, [category]);

    // Derived: the column shows whenever any item has notes, or the user
    // forced it open via "+ Notes" (reset on category switch).
    const showNotes = notesForced || hasNotes(items);

    const filtered = useMemo(() => filterItems(items, filters), [items, filters]);
    const sorted = useMemo(
        () => sortItems(filtered, sortColumn, sortDir),
        [filtered, sortColumn, sortDir],
    );
    const displayed = useMemo(() => holdOrder(sorted, heldIds), [sorted, heldIds]);
    const visible = useMemo(() => displayed.slice(0, renderedCount), [displayed, renderedCount]);
    const hasActiveFilter = Object.values(filters).some((v) => v && v.length > 0);

    // Select-all reflects the post-filter set, not the currently-rendered page.
    // Selections of items outside `displayed` (e.g., filtered out after being
    // selected) are preserved internally but ignored by this state.
    const displayedIds = useMemo(() => displayed.map((i) => i.id), [displayed]);
    const selectAllState = useMemo(
        () => computeSelectAllState(selectedIds, displayedIds),
        [selectedIds, displayedIds],
    );
    // Apply acts on every selected id, including ones the filter is hiding.
    const selectionLabel = useMemo(
        () => describeSelection(selectedIds, displayedIds),
        [selectedIds, displayedIds],
    );

    // renderedCount is a dependency so the observer is recreated after each
    // page renders; observe() then re-fires the callback if the sentinel is
    // still visible (tall viewports), instead of waiting for a scroll event.
    useEffect(() => {
        const sentinel = sentinelRef.current;
        if (!sentinel) return;
        const observer = new IntersectionObserver(
            (entries) => {
                if (!entries[0].isIntersecting) return;
                setRenderedCount((c) => (c < displayed.length ? c + PAGE_SIZE : c));
            },
            { rootMargin: '200px' },
        );
        observer.observe(sentinel);
        return () => observer.disconnect();
    }, [displayed.length, renderedCount]);

    const enterBatchMode = useCallback(() => {
        const blocked = batchBlockedBy(failedSaves, false);
        if (blocked) {
            setError(blocked);
            return;
        }
        setBatchMode(true);
        releaseHold();
    }, [failedSaves, releaseHold]);
    const exitBatchMode = useCallback(() => {
        setBatchMode(false);
        // The refusal to apply tells the user to leave batch mode.
        setError((e) => (e?.cell ? null : e));
        setSelectedIds(new Set());
        setBatchDate('');
        setBatchNotes('');
        setBatchClearNotes(false);
    }, []);

    // Every path that changes the category leaves batch mode: switching tabs,
    // adding a category, and deleting one. Resetting per handler is how
    // selections from the previous category survived into another one, where
    // Apply would silently PUT updates to rows the user could no longer see.
    useEffect(() => {
        exitBatchMode();
    }, [category, exitBatchMode]);

    // Any change to what the table shows ends the hold, so a held order never
    // outlives the view it was captured from.
    useEffect(() => {
        releaseHold();
    }, [category, sortColumn, sortDir, filters, releaseHold]);

    const showCategory = (name) => {
        setCategory(name);
        setSortColumn('date');
        setSortDir('desc');
        setRenderedCount(PAGE_SIZE);
        setNotesForced(false);
        setFilters({});
    };

    const switchCategory = (name) => {
        if (name === category) return;
        writeCategoryUrl(name);
        showCategory(name);
    };

    // Back and forward. A layout effect, so that a second press right after the
    // first compares with the category the first one chose.
    useLayoutEffect(() => {
        const onPopState = () => {
            if (categories.length === 0) return;
            const name = readCategoryUrl(categories);
            if (name === category) return;
            // Saves an open cell, as clicking a tab would.
            document.activeElement?.blur();
            showCategory(name);
        };
        window.addEventListener('popstate', onPopState);
        return () => window.removeEventListener('popstate', onPopState);
    }, [categories, category]);

    const addCategory = async () => {
        setError(null);
        const label = prompt('New category name:');
        if (!label || !label.trim()) return;
        try {
            const { category: created } = await api('/api/categories', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ id: crypto.randomUUID(), label: label.trim() }),
            });
            setCategories((cs) => [...cs, created]);
            writeCategoryUrl(created.name);
            setCategory(created.name);
            setRenderedCount(PAGE_SIZE);
            setNotesForced(false);
            setFilters({});
        } catch (err) {
            setError(err);
        }
    };

    const deleteCategory = async (cat) => {
        if (!confirm(`Delete category "${cat.label}"?\n\nThis will fail if any items exist in it.`))
            return;
        setError(null);
        try {
            await api(`/api/categories/${cat.id}`, { method: 'DELETE' });
            const remaining = categories.filter((c) => c.id !== cat.id);
            setCategories(remaining);

            const { resetItemView, nextCategory } = categoryDeletionEffects(
                cat.name,
                category,
                remaining,
            );
            if (!resetItemView) return;

            writeCategoryUrl(nextCategory, { replace: true });
            setCategory(nextCategory);
            // No load follows to end the one that deleting made stale.
            if (!nextCategory) setLoadingItems(false);
            setRenderedCount(PAGE_SIZE);
            setNotesForced(false);
            setFilters({});
        } catch (err) {
            setError(err);
        }
    };

    const addRow = async () => {
        const view = viewEpochRef.current;
        // Clicking + Add with an entry open saves that one first.
        if (creatingRef.current) await creatingRef.current;
        if (viewEpochRef.current !== view) return;
        if (draftRef.current) {
            document.querySelector('.new-row .cell-input')?.focus();
            return;
        }
        setError(null);
        releaseHold();
        setRenderedCount(PAGE_SIZE);
        setDraft({
            id: crypto.randomUUID(),
            description: '',
            date: localIsoDate(),
            notes: null,
            saving: false,
        });
    };

    // Resolves to whether the entry was created.
    const createItem = async (description) => {
        const { id, date, notes } = draftRef.current;
        const epoch = holdEpochRef.current;
        const view = viewEpochRef.current;
        const send = (path, method, body) =>
            api(path, {
                method,
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(body),
            });
        const values = { description, date, notes };
        setDraft({ ...draftRef.current, saving: true });
        try {
            const { item } = await send('/api/items', 'POST', { id, category, ...values }).catch(
                (err) => {
                    // An earlier attempt that got no answer did create it.
                    const unsure = failedSaves.get(cellKey(id, 'description'))?.unconfirmed;
                    if (err.status !== 409 || !unsure) throw err;
                    return send(`/api/items/${id}`, 'PUT', values);
                },
            );
            // The list now shown may be another category's.
            if (viewEpochRef.current !== view) return true;
            setDraft(null);
            setFailedSaves((f) => settleFailedSaves(f, [id], ['description']));
            setItems((cur) => [item, ...cur]);
            const sortsFirst = sortItems([item, ...displayed], sortColumn, sortDir)[0] === item;
            setHeldIds((h) =>
                heldIdsAfterAdd(h, displayedIds, id, sortsFirst, epoch, holdEpochRef.current),
            );
            return true;
        } catch (err) {
            if (viewEpochRef.current === view) {
                setDraft({ ...draftRef.current, saving: false });
                const cell = { id, field: 'description', name: description, value: description };
                setFailedSaves((f) => recordFailedSave(f, cell, draftSaveError(err)));
            } else {
                setError(errorFrom(`${categoryLabel}, "${description}"`, err));
            }
            return false;
        }
    };

    const discardDraft = () => {
        const { id } = draftRef.current;
        const failure = failedSaves.get(cellKey(id, 'description'));
        discardedIdRef.current = id;
        // Escape and Discard remove the focused control. A blur doesn't, since
        // the user has moved on.
        refocusAddRef.current = !!document.activeElement?.closest('.new-row');
        setDraft(null);
        setFailedSaves((f) => settleFailedSaves(f, [id], ['description']));
        if (failure?.unconfirmed) {
            setError({
                message: `"${failure.value}" may have been added anyway. Reload the page to check.`,
            });
        }
    };

    // Resolves to whether the save succeeded. A retry leaves the cell's failure
    // in place until it succeeds: clicking the banner's sign-in link blurs an
    // open cell, and removing the link mid-click would swallow the click.
    const saveField = async (id, field, value) => {
        // Removing a discarded entry's input can blur it.
        if (id === discardedIdRef.current) return true;
        const epoch = holdEpochRef.current;
        const view = viewEpochRef.current;
        let name = items.find((i) => i.id === id)?.description;
        let shownIds = displayedIds;
        if (id === draftRef.current?.id) {
            if (field === 'description') {
                creatingRef.current = createItem(value);
                const created = await creatingRef.current;
                creatingRef.current = null;
                return created;
            }
            name = 'New entry';
            shownIds = [id, ...displayedIds];
            // The entry can't be updated until it exists. If it never does, the
            // value waits in the draft for the next attempt.
            if (!(await creatingRef.current)) {
                if (id === draftRef.current?.id) setDraft({ ...draftRef.current, [field]: value });
                return true;
            }
        }
        try {
            const { item } = await api(`/api/items/${id}`, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ [field]: value }),
            });
            setFailedSaves((f) => settleFailedSaves(f, [id], [field]));
            setItems((cur) => cur.map((i) => (i.id === id ? item : i)));
            // Keep rows where they were before this save, so the edited row
            // doesn't jump away while its other cells are still being edited.
            setHeldIds((h) => heldIdsAfterSave(h, shownIds, epoch, holdEpochRef.current));
            return true;
        } catch (err) {
            if (viewEpochRef.current === view) {
                setFailedSaves((f) => recordFailedSave(f, { id, field, name, value }, err));
            } else {
                setError(errorFrom(categoryLabel, err));
            }
            return false;
        }
    };

    const discardEdit = (id, field) => {
        if (id === draftRef.current?.id && field === 'description') discardDraft();
        else setFailedSaves((f) => discardFailedSave(f, id, field));
    };

    const deleteRow = async (id) => {
        if (!confirm('Delete this entry?')) return;
        setError(null);
        try {
            await api(`/api/items/${id}`, { method: 'DELETE' });
            setItems((cur) => cur.filter((i) => i.id !== id));
            // A deleted row left selected makes the next Apply report a
            // spurious failure from its 404.
            setSelectedIds((prev) => deselectId(prev, id));
            setFailedSaves((f) => settleFailedSaves(f, [id], ['description', 'date', 'notes']));
        } catch (err) {
            setError(err);
        }
    };

    const toggleSort = (column) => {
        if (sortColumn === column) {
            setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
        } else {
            setSortColumn(column);
            setSortDir('asc');
        }
        setRenderedCount(PAGE_SIZE);
    };

    const onFilterChange = (field, value) => {
        setFilters((f) => ({ ...f, [field]: value }));
        setRenderedCount(PAGE_SIZE);
    };

    const toggleSelectItem = useCallback((id) => {
        setSelectedIds((prev) => {
            const next = new Set(prev);
            if (next.has(id)) next.delete(id);
            else next.add(id);
            return next;
        });
    }, []);

    const toggleSelectAll = useCallback(() => {
        setSelectedIds((prev) => toggleAllVisible(prev, displayedIds));
    }, [displayedIds]);

    const applyBatch = useCallback(async () => {
        if (applyingBatch) return;
        if (batchDate && !/^\d{4}-\d{2}-\d{2}$/.test(batchDate)) {
            setError({ message: 'Date must be YYYY-MM-DD' });
            return;
        }
        const updates = buildBatchUpdates({
            date: batchDate,
            notes: batchNotes,
            clearNotes: batchClearNotes,
        });
        if (!Object.keys(updates).length || selectedIds.size === 0) return;

        // A save already in flight when batch mode was entered can fail in it.
        const blocked = batchBlockedBy(failedSaves, true);
        if (blocked) {
            setError(blocked);
            return;
        }

        const ids = [...selectedIds];
        const view = viewEpochRef.current;
        setApplyingBatch(true);
        let settled;
        try {
            settled = await settleWithLimit(
                ids,
                BATCH_CONCURRENCY,
                (id) =>
                    api(`/api/items/${id}`, {
                        method: 'PUT',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify(updates),
                    }).then((r) => r.item),
                shouldStopBatch,
            );
        } finally {
            setApplyingBatch(false);
        }

        const succeeded = [];
        const failedIds = [];
        const failures = [];
        settled.forEach((r, i) => {
            if (r.status === 'fulfilled') succeeded.push(r.value);
            else {
                failedIds.push(ids[i]);
                failures.push(r.reason);
            }
        });

        // The selection, form and rows now belong to another category.
        if (viewEpochRef.current !== view) {
            if (failures.length > 0) {
                setError(errorFrom(categoryLabel, describeBatchFailure(failures, ids.length)));
            }
            return;
        }

        if (succeeded.length > 0) {
            const map = Object.fromEntries(succeeded.map((i) => [i.id, i]));
            setItems((cur) => cur.map((i) => map[i.id] ?? i));
            setFailedSaves((f) =>
                settleFailedSaves(f, Object.keys(map), Object.keys(updates), { keepOpen: true }),
            );
        }

        if (failedIds.length === 0) {
            setError(null);
            exitBatchMode();
        } else {
            // Keep only the failed IDs selected so the user can retry or inspect.
            setSelectedIds(new Set(failedIds));
            setError(describeBatchFailure(failures, ids.length));
        }
    }, [
        applyingBatch,
        batchDate,
        batchNotes,
        batchClearNotes,
        selectedIds,
        failedSaves,
        categoryLabel,
        exitBatchMode,
    ]);

    // Export the current category's rows as currently filtered and in the order
    // shown (not limited by the infinite-scroll page). Named after the category slug.
    const downloadCsv = useCallback(() => {
        const csv = toCsv(displayed);
        // Prepend a UTF-8 BOM so Excel reads accented characters correctly.
        const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `${category}.csv`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        URL.revokeObjectURL(url);
    }, [displayed, category]);

    return html`
        <div class="container">
            <${Tabs}
                categories=${categories}
                current=${category}
                onSwitch=${switchCategory}
                onAdd=${addCategory}
                onDelete=${deleteCategory}
                onDownload=${downloadCsv}
                downloadDisabled=${displayed.length === 0}
                theme=${theme}
                onToggleTheme=${toggleTheme}
            />
            <main class="app">
                <h1 class="visually-hidden">Seen</h1>
                ${
                    errors.length > 0 &&
                    html`<${ErrorBanner} errors=${errors} keepPage=${category && !itemsError} />`
                }
                ${loading && html`<div class="loading">Loading...</div>`}
                ${
                    !loading &&
                    !itemsError &&
                    category &&
                    html`
                        <div id="table-area">
                            <div class="table-toolbar">
                                ${
                                    heldIds &&
                                    html`<button
                                        class="resort-btn"
                                        title="Rows stay in place after edits; click to re-sort"
                                        onClick=${releaseHold}
                                    >
                                        Re-sort
                                    </button>`
                                }
                                <button class="add-btn" ref=${addBtnRef} onClick=${addRow}>
                                    + Add
                                </button>
                                <button
                                    class=${'batch-toggle-btn' + (batchMode ? ' active' : '')}
                                    disabled=${batchMode && applyingBatch}
                                    onClick=${batchMode ? exitBatchMode : enterBatchMode}
                                >
                                    Batch Edit
                                </button>
                            </div>
                            ${
                                batchMode
                                    ? html`
                                          <${BatchPanel}
                                              selectedCount=${selectedIds.size}
                                              selectionLabel=${selectionLabel}
                                              batchDate=${batchDate}
                                              batchNotes=${batchNotes}
                                              batchClearNotes=${batchClearNotes}
                                              applying=${applyingBatch}
                                              onDateChange=${setBatchDate}
                                              onNotesChange=${setBatchNotes}
                                              onClearNotesChange=${setBatchClearNotes}
                                              onApply=${applyBatch}
                                              onCancel=${exitBatchMode}
                                          />
                                      `
                                    : null
                            }
                            <div class="table-wrapper">
                                <${ItemsTable}
                                    items=${visible}
                                    draft=${draft}
                                    sortColumn=${sortColumn}
                                    sortDir=${sortDir}
                                    filters=${filters}
                                    showNotes=${showNotes}
                                    hasActiveFilter=${hasActiveFilter}
                                    onToggleSort=${toggleSort}
                                    onFilterChange=${onFilterChange}
                                    onShowNotes=${() => setNotesForced(true)}
                                    onSave=${saveField}
                                    onDiscard=${discardEdit}
                                    failedSaves=${failedSaves}
                                    onDelete=${deleteRow}
                                    batchMode=${batchMode}
                                    selectedIds=${selectedIds}
                                    onToggleSelect=${toggleSelectItem}
                                    onToggleSelectAll=${toggleSelectAll}
                                    selectAllState=${selectAllState}
                                />
                            </div>
                            <div ref=${sentinelRef} class="scroll-sentinel"></div>
                        </div>
                    `
                }
            </main>
        </div>
    `;
}

render(html`<${App} />`, document.getElementById('root'));
