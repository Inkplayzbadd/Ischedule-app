import { setPageDragLocked } from './pageDragLock';

/**
 * Shared state for dragging an assignment row between category
 * containers. The dragging card runs the PanResponder; every card
 * registers itself here so that, on each pointer move, it can tell
 * whether the pointer is inside it and where the row would land.
 * Starting a drag also locks the Schedule/Assignments page swipe
 * (see pageDragLock) until the drag ends.
 *
 * Cross-page drag: dragging into the top Schedule zone flips
 * crossedPage to 'schedule' (App switches the page while the finger
 * is still down); the Schedule calendar then hit-tests the pointer
 * and reports the hovered date via hoverDateISO, and dropping there
 * converts the assignment into an event on that date. Pointer moves
 * go to dedicated pointer listeners so session subscribers (cards)
 * are not re-rendered on every move.
 */
const cards = new Map(); // categoryKey -> { measure, handleMove, cardRect, rowsRect }
const listeners = new Set();
const pointerListeners = new Set();

let session = {
  active: false,
  todoId: null,
  title: null,
  colorHex: null,
  fromKey: null,
  // Set by the source card at drag start: cross-category drops are
  // only accepted in edit mode; normal-mode drags reorder within
  // their own category only.
  allowCrossCategory: false,
  targetKey: null,
  targetIndex: null,
  targetCategory: null,
  targetColorKey: null,
  targetIds: null,
  pointerX: null,
  pointerY: null,
  crossedPage: null,
  hoverDateISO: null,
  hoverFab: false,
  fabDateISO: null,
};

function notifyPointer() {
  pointerListeners.forEach((listener) => {
    try {
      listener();
    } catch (e) {
      // A broken listener must never break the drag.
    }
  });
}

function notify() {
  listeners.forEach((listener) => {
    try {
      listener();
    } catch (e) {
      // A broken listener must never break the drag.
    }
  });
}

export function getTodoDragSession() {
  return session;
}

export function subscribeTodoDragSession(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function subscribeTodoDragPointer(listener) {
  pointerListeners.add(listener);
  return () => pointerListeners.delete(listener);
}

export function registerTodoCard(key, entry) {
  cards.set(key, entry);
  return () => {
    if (cards.get(key) === entry) cards.delete(key);
  };
}

function measureAllCards() {
  cards.forEach((entry) => {
    try {
      entry.measure?.((cardRect, rowsRect) => {
        entry.cardRect = cardRect;
        entry.rowsRect = rowsRect;
      });
    } catch (e) {
      // Measurement is best-effort; a later move can still land
      // using freshly measured rects from the next drag start.
    }
  });
}

export function startTodoDrag({
  todoId,
  fromKey,
  title,
  colorHex,
  allowCrossCategory = false,
}) {
  session = {
    active: true,
    todoId: String(todoId),
    title: title || null,
    colorHex: colorHex || null,
    fromKey,
    allowCrossCategory: Boolean(allowCrossCategory),
    targetKey: null,
    targetIndex: null,
    targetCategory: null,
    targetColorKey: null,
    targetIds: null,
    pointerX: null,
    pointerY: null,
    crossedPage: null,
    hoverDateISO: null,
    hoverFab: false,
    fabDateISO: null,
  };
  setPageDragLocked(true);
  measureAllCards();
  notify();
}

export function moveTodoDrag(x, y) {
  if (!session.active) return;
  session = { ...session, pointerX: x, pointerY: y };
  // While crossed onto Schedule, category hit-testing is suspended:
  // the Schedule calendar owns the pointer (hoverDateISO) until the
  // drag crosses back to Assignments.
  if (session.crossedPage !== 'schedule') {
    cards.forEach((entry, key) => {
      if (key === session.fromKey) return;
      try {
        entry.handleMove?.(x, y, entry);
      } catch (e) {
        // Keep other cards responsive even if one handler fails.
      }
    });
  }
  notifyPointer();
}

export function setTodoDragCrossPage(page) {
  if (!session.active || session.crossedPage === page) return;
  session = {
    ...session,
    crossedPage: page,
    hoverDateISO: null,
    hoverFab: page === 'schedule' ? session.hoverFab : false,
    fabDateISO: page === 'schedule' ? session.fabDateISO : null,
    targetKey:
      page === 'schedule' ? null : session.targetKey === '__schedule__' ? null : session.targetKey,
    targetIndex: page === 'schedule' ? null : session.targetIndex,
    targetCategory: page === 'schedule' ? null : session.targetCategory,
    targetColorKey: page === 'schedule' ? null : session.targetColorKey,
    targetIds: page === 'schedule' ? null : session.targetIds,
  };
  if (page === null) {
    // Back on Assignments: refresh card rects now and again once the
    // carousel slide settles (measurements during the slide are stale).
    measureAllCards();
    setTimeout(() => {
      if (session.active && session.crossedPage === null) measureAllCards();
    }, 380);
  }
  notify();
}

export function setTodoDragHoverDate(iso) {
  if (!session.active || session.crossedPage !== 'schedule') return;
  const key = iso ? '__schedule__' : null;
  if (session.hoverDateISO === iso && session.targetKey === key) return;
  session = { ...session, hoverDateISO: iso, targetKey: key };
  notify();
}

// Pointer over the blue + (add-event FAB) while on Schedule: dropping
// there converts the assignment into an event on the date currently
// on screen (fabDateISO, supplied by App from its selected date).
export function setTodoDragHoverFab(hover, iso) {
  if (!session.active || session.crossedPage !== 'schedule') return;
  const fabDateISO = hover ? iso || null : null;
  if (session.hoverFab === hover && session.fabDateISO === fabDateISO) return;
  session = { ...session, hoverFab: hover, fabDateISO };
  notify();
}

export function setTodoDragTarget(key, index, meta = {}) {
  if (
    session.targetKey === key &&
    session.targetIndex === index &&
    session.targetCategory === (meta.category || null)
  ) {
    return;
  }
  session = {
    ...session,
    targetKey: key,
    targetIndex: index,
    targetCategory: meta.category || null,
    targetColorKey: meta.colorKey || null,
    targetIds: meta.ids || null,
  };
  notify();
}

export function clearTodoDragTarget(key) {
  if (session.targetKey !== key) return;
  session = {
    ...session,
    targetKey: null,
    targetIndex: null,
    targetCategory: null,
    targetColorKey: null,
    targetIds: null,
  };
  notify();
}

export function endTodoDrag() {
  const result = session.active ? { ...session } : null;
  session = {
    active: false,
    todoId: null,
    title: null,
    colorHex: null,
    fromKey: null,
    allowCrossCategory: false,
    targetKey: null,
    targetIndex: null,
    targetCategory: null,
    targetColorKey: null,
    targetIds: null,
    pointerX: null,
    pointerY: null,
    crossedPage: null,
    hoverDateISO: null,
    hoverFab: false,
    fabDateISO: null,
  };
  setPageDragLocked(false);
  notify();
  return result;
}
