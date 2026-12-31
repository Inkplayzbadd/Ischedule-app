/**
 * sw178: place the cursor at the very end of a field's text when
 * it receives focus, instead of leaving WKWebView's default
 * (start of text / select-all reset) in place.
 *
 * The placement runs inside requestAnimationFrame AND a
 * setTimeout(0): iOS WKWebView applies its own focus selection
 * after the focus event, and re-asserting the end position on
 * the next frame/tick stops it from overriding the cursor back
 * to the left. Works for <input> and <textarea> (multiline
 * fields); on native the DOM target is absent and this is a
 * harmless no-op.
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
        if (typeof node.setSelectionRange === 'function') {
          const len =
            typeof node.value === 'string' ? node.value.length : fallbackLength;
          node.setSelectionRange(len, len);
        }
      } catch (e) {
        // Some input types reject setSelectionRange; end-of-text
        // is best-effort and never blocks the focus itself.
      }
    });
  };
  if (typeof requestAnimationFrame === 'function') {
    requestAnimationFrame(place);
  }
  setTimeout(place, 0);
}
