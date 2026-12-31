import { useEffect, useState } from 'react';
import { Dimensions, Keyboard, Platform } from 'react-native';

/**
 * Live keyboard height in dp/pt (sw182), for modal sheets whose
 * ScrollView content needs extra bottom padding so any focused
 * TextInput can scroll clear of the keyboard.
 *
 * Web / WKWebView: the visual-viewport gap
 * (window.innerHeight - visualViewport.height - offsetTop) —
 * the same measure TodoQuickAdd/TodoCategoryCreator use for
 * their animated spacers. Native: Keyboard will/did show/hide
 * events (height from endCoordinates).
 */
export default function useKeyboardHeight() {
  const [keyboardHeight, setKeyboardHeight] = useState(0);
  useEffect(() => {
    if (Platform.OS === 'web') {
      const viewport =
        typeof window !== 'undefined' ? window.visualViewport : null;
      if (!viewport) return undefined;
      const update = () => {
        setKeyboardHeight(
          Math.max(
            0,
            Math.round(window.innerHeight - viewport.height - viewport.offsetTop),
          ),
        );
      };
      viewport.addEventListener('resize', update);
      viewport.addEventListener('scroll', update);
      update();
      return () => {
        viewport.removeEventListener('resize', update);
        viewport.removeEventListener('scroll', update);
      };
    }
    const show = (e) =>
      setKeyboardHeight(
        Math.max(0, Math.round(e?.endCoordinates?.height || 0)),
      );
    const hide = () => setKeyboardHeight(0);
    const subs = [
      Keyboard.addListener('keyboardWillShow', show),
      Keyboard.addListener('keyboardDidShow', show),
      Keyboard.addListener('keyboardWillHide', hide),
      Keyboard.addListener('keyboardDidHide', hide),
    ];
    return () => subs.forEach((sub) => sub?.remove?.());
  }, []);
  return keyboardHeight;
}

/**
 * Live sheet max height (sw206): the height available to a
 * bottom-sheet modal above the keyboard, minus 24.
 * - web/WKWebView: window.visualViewport.height, tracked live
 *   on visualViewport resize/scroll + window resize - iOS
 *   shrinks the visual viewport when the keyboard opens, so a
 *   sheet capped at this height ends above the keyboard (with
 *   the web lift in the editors) instead of running behind it,
 *   header still visible at the top.
 * - native: window height minus the live Keyboard height,
 *   minus the same 24.
 * Bind it as a sheet/sheetAnimated maxHeight so the sheet
 * shrinks dynamically the moment the keyboard opens.
 */
export function useSheetMaxHeight() {
  const [available, setAvailable] = useState(() => {
    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      return (
        window.visualViewport?.height ??
        window.innerHeight ??
        Dimensions.get('window').height
      );
    }
    return Dimensions.get('window').height;
  });
  useEffect(() => {
    if (Platform.OS === 'web') {
      const viewport =
        typeof window !== 'undefined' ? window.visualViewport : null;
      if (!viewport) return undefined;
      const update = () => setAvailable(viewport.height);
      viewport.addEventListener('resize', update);
      viewport.addEventListener('scroll', update);
      window.addEventListener('resize', update);
      update();
      return () => {
        viewport.removeEventListener('resize', update);
        viewport.removeEventListener('scroll', update);
        window.removeEventListener('resize', update);
      };
    }
    let winH = Dimensions.get('window').height;
    let kb = 0;
    const apply = () => setAvailable(Math.max(0, winH - kb));
    const onDim = ({ window: next }) => {
      winH = next.height;
      apply();
    };
    const show = (e) => {
      kb = Math.max(0, Math.round(e?.endCoordinates?.height || 0));
      apply();
    };
    const hide = () => {
      kb = 0;
      apply();
    };
    const dimSub = Dimensions.addEventListener('change', onDim);
    const subs = [
      Keyboard.addListener('keyboardWillShow', show),
      Keyboard.addListener('keyboardDidShow', show),
      Keyboard.addListener('keyboardWillHide', hide),
      Keyboard.addListener('keyboardDidHide', hide),
    ];
    apply();
    return () => {
      dimSub?.remove?.();
      subs.forEach((sub) => sub?.remove?.());
    };
  }, []);
  return Math.max(0, Math.round(available) - 24);
}

/**
 * Web-only touch scrolling for modal sheet ScrollViews (sw206):
 * native momentum scrolling with pan-y gestures, so dragging
 * up/down inside the sheet scrolls smoothly even while the iOS
 * keyboard is open. Null on native (the native ScrollView pans
 * natively; RNW's scroll-disabled style still overrides this
 * while a wheel drag disables scrolling). Pair with
 * dataSet={{ modalScroll: true }} on the ScrollView - the
 * matching [data-modal-scroll="true"] rule in public/index.html
 * carries the same declarations as a guarantee, and no parent
 * PanResponder/touchmove handler claims vertical drags inside
 * these scrollers (sheet-dismiss responders live on the grab
 * handle/grab zones outside them; the global swipe tracker is
 * passive observation only).
 */
export const MODAL_SCROLL_WEB_STYLE =
  Platform.OS === 'web'
    ? {
        overflowY: 'auto',
        WebkitOverflowScrolling: 'touch',
        touchAction: 'pan-y',
      }
    : null;

/**
 * Scroll a modal sheet so the just-focused field sits clear of
 * the keyboard (sw182/sw206). Waits 180ms for the keyboard
 * animation/layout to settle, then:
 * - anchor 'end' (Description and other lower fields):
 *   scrollToEnd({ animated: true }) on every platform;
 * - web 'start'/'center': scrollIntoView({ block: 'center' })
 *   on the actual input node (precise for any field position);
 * - native 'start': scroll to top; native 'center' falls back
 *   to scrollToEnd (lower fields like the alarm Label).
 * Pair with useKeyboardHeight paddingBottom on the same
 * ScrollView's contentContainerStyle so the target position
 * is reachable, and useSheetMaxHeight on the sheet itself.
 */
export function scrollToFocusedInput(scrollRef, event, anchor = 'end') {
  const node = event?.target || event?.currentTarget;
  setTimeout(() => {
    try {
      if (
        Platform.OS === 'web' &&
        anchor !== 'end' &&
        node &&
        typeof node.scrollIntoView === 'function'
      ) {
        node.scrollIntoView({ behavior: 'smooth', block: 'center' });
        return;
      }
    } catch (e) {
      // Fall through to the ScrollView scroll below.
    }
    const scroller = scrollRef?.current;
    if (!scroller) return;
    if (anchor === 'start' && typeof scroller.scrollTo === 'function') {
      scroller.scrollTo({ y: 0, animated: true });
    } else if (typeof scroller.scrollToEnd === 'function') {
      scroller.scrollToEnd({ animated: true });
    }
  }, 180);
}
