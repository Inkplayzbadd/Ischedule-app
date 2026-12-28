// Shared state for the iOS keyboard accessory bar (see
// KeyboardDoneAccessory): whichever tagged TextInput is focused
// registers its setter + current text here, and the accessory bar
// mirrors that text in its own input. Typing in either place
// updates the other (and the real field) in real time.

let target = null; // { setText, maxLength }
let currentText = '';
// True while the accessory bar's own input is the one being edited,
// so a field blur caused by tapping the bar doesn't unregister the
// target mid-edit.
let editingInAccessory = false;
let clearTimer = null;
const listeners = new Set();

function emit() {
  const snapshot = {
    text: currentText,
    maxLength: target ? target.maxLength : undefined,
  };
  listeners.forEach((listener) => listener(snapshot));
}

export function subscribeAccessory(listener) {
  listeners.add(listener);
  listener({
    text: currentText,
    maxLength: target ? target.maxLength : undefined,
  });
  return () => {
    listeners.delete(listener);
  };
}

export function focusAccessoryTarget(setText, initialText, maxLength) {
  if (clearTimer) {
    clearTimeout(clearTimer);
    clearTimer = null;
  }
  target = { setText, maxLength };
  currentText = initialText || '';
  emit();
}

export function blurAccessoryTarget() {
  // Defer briefly: if the blur was caused by tapping into the
  // accessory bar's input, its focus lands within a frame and
  // cancels the clear; if the keyboard is simply dismissing, the
  // target unregisters right after.
  if (clearTimer) clearTimeout(clearTimer);
  clearTimer = setTimeout(() => {
    clearTimer = null;
    if (editingInAccessory) return;
    target = null;
    currentText = '';
    emit();
  }, 120);
}

export function setAccessoryEditing(editing) {
  editingInAccessory = editing;
  if (editing && clearTimer) {
    clearTimeout(clearTimer);
    clearTimer = null;
  }
}

// Field -> bar mirror (called from the field's onChangeText).
export function syncAccessoryFromField(text) {
  if (editingInAccessory) return;
  currentText = text;
  emit();
}

// Bar -> field (accessory typing, paste, cut): updates the real
// input's state immediately.
export function applyAccessoryText(text) {
  let next = text;
  if (target && target.maxLength != null) {
    next = next.slice(0, target.maxLength);
  }
  currentText = next;
  emit();
  target?.setText(next);
}

export function getAccessoryText() {
  return currentText;
}
