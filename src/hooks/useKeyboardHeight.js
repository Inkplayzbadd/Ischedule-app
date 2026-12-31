import { useEffect, useState } from 'react';
import { Keyboard, Platform } from 'react-native';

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
 * Scroll a modal sheet so the just-focused field sits clear of
 * the keyboard (sw182). Waits 120ms so the keyboard-height
 * padding/layout has settled, then:
 * - web/WKWebView: scrollIntoView({ block: 'center' }) on the
 *   actual input node (precise for any field position);
 * - native: scrollToEnd for bottom fields (anchor 'end'),
 *   scroll to top for top fields (anchor 'start'); anchor
 *   'center' is web-only (native keeps the current position
 *   and relies on the keyboard padding + manual scroll).
 * Pair with useKeyboardHeight paddingBottom on the same
 * ScrollView's contentContainerStyle so the target position
 * is reachable.
 */
export function scrollToFocusedInput(scrollRef, event, anchor = 'end') {
  const node = event?.target || event?.currentTarget;
  setTimeout(() => {
    try {
      if (
        Platform.OS === 'web' &&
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
    } else if (anchor === 'end' && typeof scroller.scrollToEnd === 'function') {
      scroller.scrollToEnd({ animated: true });
    }
  }, 120);
}
