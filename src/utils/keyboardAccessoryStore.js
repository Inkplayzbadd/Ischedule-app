// Shared state for the iOS keyboard accessory bar (see
// KeyboardDoneAccessory): whichever tagged TextInput is focused
// registers its setter + current text here, and the accessory bar
// mirrors that text in its own input. Typing in either place
// updates the other (and the real field) in real time.
//
// A field may also register a colour context ({ color, onColorChange })
// when its form owns a colour worth picking while typing — category
// name fields do, so the bar shows colour dots for them. The bar
// reports picks back through onColorChange and keeps its own copy of
// the selected colour so the highlighted dot stays in sync when the
// owner changes it from anywhere (panel dots, HSV picker, ...).

import { Keyboard } from 'react-native';

let target = null; // { setText, maxLength, colorContext }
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
    color: target?.colorContext?.color,
    hasColor: Boolean(target?.colorContext),
  };
  listeners.forEach((listener) => listener(snapshot));
}

export function subscribeAccessory(listener) {
  listeners.add(listener);
  listener({
    text: currentText,
    maxLength: target ? target.maxLength : undefined,
    color: target?.colorContext?.color,
    hasColor: Boolean(target?.colorContext),
  });
  return () => {
    listeners.delete(listener);
  };
}

export function focusAccessoryTarget(setText, initialText, maxLength, colorContext) {
  if (clearTimer) {
    clearTimeout(clearTimer);
    clearTimer = null;
  }
  target = {
    setText,
    maxLength,
    colorContext:
      colorContext && typeof colorContext.onColorChange === 'function'
        ? colorContext
        : null,
  };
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

// Colour dot picked in the accessory bar: update the bar's own
// highlight first, then hand the pick to the focused field's owner
// (which records it as a recent colour and updates its form state).
export function setAccessoryColor(color) {
  if (!target?.colorContext?.onColorChange || color == null) return;
  target.colorContext = { ...target.colorContext, color };
  emit();
  target.colorContext.onColorChange(color);
}

// Owner -> bar mirror for colours changed outside the bar (the dots
// or HSV picker in the panel behind the keyboard). No-ops when the
// focused field has no colour context, so owners can call it freely
// from their colour handlers.
export function syncAccessoryColor(color) {
  if (!target?.colorContext || color == null) return;
  if (target.colorContext.color === color) return;
  target.colorContext = { ...target.colorContext, color };
  emit();
}

// Tap-outside dismissal, shared by every sheet/panel that hosts a
// TextInput: a tap outside the keyboard closes the keyboard first
// (and leaves the sheet/panel open); only a second tap, with the
// keyboard already gone, reaches the backdrop's close action.
export function isKeyboardOpen() {
  try {
    return typeof Keyboard.isVisible === 'function'
      ? Keyboard.isVisible()
      : false;
  } catch (e) {
    return false;
  }
}

export function dismissKeyboard() {
  try {
    Keyboard.dismiss();
  } catch (e) {
    // No keyboard to dismiss (web / already gone) — nothing to do.
  }
}

export function dismissKeyboardIfOpen() {
  if (!isKeyboardOpen()) return false;
  dismissKeyboard();
  return true;
}
