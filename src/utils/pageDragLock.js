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

// While a creator/editor sheet is open (new category, quick-add,
// event/todo editors), the page behind it must not move at all:
// no AppShell page-swipe (setPageDragLocked) and no document
// rubber-band scrolling on web/Capacitor (body/html overflow
// hidden). Inner scrollers (sheet dot row, HSV picker, inputs)
// keep their own overflow and are unaffected. Previous overflow
// values are restored on unlock. No-op off-web.
let scrollLockPrev = null;

export function setBackgroundScrollLocked(value) {
  if (typeof document === 'undefined' || !document.documentElement || !document.body) return;
  const root = document.documentElement;
  if (value) {
    if (scrollLockPrev) return;
    scrollLockPrev = {
      rootOverflow: root.style.overflow,
      bodyOverflow: document.body.style.overflow,
      rootOverscroll: root.style.overscrollBehavior,
      bodyOverscroll: document.body.style.overscrollBehavior,
    };
    root.style.overflow = 'hidden';
    document.body.style.overflow = 'hidden';
    root.style.overscrollBehavior = 'none';
    document.body.style.overscrollBehavior = 'none';
  } else if (scrollLockPrev) {
    root.style.overflow = scrollLockPrev.rootOverflow;
    document.body.style.overflow = scrollLockPrev.bodyOverflow;
    root.style.overscrollBehavior = scrollLockPrev.rootOverscroll;
    document.body.style.overscrollBehavior = scrollLockPrev.bodyOverscroll;
    scrollLockPrev = null;
  }
}
