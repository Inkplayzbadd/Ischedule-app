import { setPageDragLocked } from './pageDragLock';

/**
 * Shared state for dragging an assignment row between category
 * containers. The dragging card runs the PanResponder; every card
 * registers itself here so that, on each pointer move, it can tell
 * whether the pointer is inside it and where the row would land.
 * Starting a drag also locks the Schedule/Assignments page swipe
 * (see pageDragLock) until the drag ends.
 */
const cards = new Map(); // categoryKey -> { measure, handleMove, cardRect, rowsRect }
const listeners = new Set();

let session = {
  active: false,
  todoId: null,
  fromKey: null,
  targetKey: null,
  targetIndex: null,
  targetCategory: null,
  targetColorKey: null,
  targetIds: null,
};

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

export function startTodoDrag({ todoId, fromKey }) {
  session = {
    active: true,
    todoId: String(todoId),
    fromKey,
    targetKey: null,
    targetIndex: null,
    targetCategory: null,
    targetColorKey: null,
    targetIds: null,
  };
  setPageDragLocked(true);
  measureAllCards();
  notify();
}

export function moveTodoDrag(x, y) {
  if (!session.active) return;
  cards.forEach((entry, key) => {
    if (key === session.fromKey) return;
    try {
      entry.handleMove?.(x, y, entry);
    } catch (e) {
      // Keep other cards responsive even if one handler fails.
    }
  });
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
    fromKey: null,
    targetKey: null,
    targetIndex: null,
    targetCategory: null,
    targetColorKey: null,
    targetIds: null,
  };
  setPageDragLocked(false);
  notify();
  return result;
}
