/**
 * sw178: place the cursor at the very end of a field's text when
 * it receives focus, instead of leaving WKWebView's default
 * (start of text / select-all reset) in place.
 *
 * sw179: placement is DELAYED 80ms and only applied while the
 * field is still the document's active element. The sw178
 * immediate rAF/0ms placement interrupted WKWebView while the
 * keyboard was still opening (keyboard failed to appear
 * properly); waiting until focus has settled moves the cursor
 * without disturbing the keyboard animation. Works for
 * <input> and <textarea> (multiline fields); on native the DOM
 * target is absent and this is a harmless no-op.
 */
export function placeCursorAtEnd(event, value) {
  const fallbackLength = String(value ?? '').length;
  const place = () => {
    const nodes = new Set();
    [event?.target, event?.currentTarget, event?.nativeEvent?.target].forEach(
      (node) => {
        if (node) nodes.add(node);
      },
    );
    nodes.forEach((node) => {
      try {
        if (typeof node.setSelectionRange !== 'function') return;
        // sw179: only if this field is still focused — a stale
        // placement must never steal/move another field's cursor.
        if (
          typeof document !== 'undefined' &&
          document.activeElement &&
          document.activeElement !== node
        ) {
          return;
        }
        const len =
          typeof node.value === 'string' ? node.value.length : fallbackLength;
        node.setSelectionRange(len, len);
      } catch (e) {
        // Some input types reject setSelectionRange; end-of-text
        // is best-effort and never blocks the focus itself.
      }
    });
  };
  setTimeout(place, 80);
}
