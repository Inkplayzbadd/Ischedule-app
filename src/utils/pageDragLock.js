// While an assignment row is being held/dragged by its hamburger
// handle, the Schedule/Assignments page swipe must stay locked so
// sliding the row can never flip pages mid-drag.
let locked = false;

export function setPageDragLocked(value) {
  locked = Boolean(value);
}

export function isPageDragLocked() {
  return locked;
}
