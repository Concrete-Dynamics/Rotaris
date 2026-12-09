import { logicalCaretLines, type CaretLines } from './composer.js';

/**
 * PD-CHAT-018: which visual line of a text area the caret stands on. A text area publishes no line geometry, so the
 * reading lays the field's text out again in an off-screen mirror that copies every property wrapping depends on,
 * and compares the top of the line the caret's text starts on with the tops of the first and the last lines.
 *
 * The span carries the text FROM the caret, so a caret at the start of a wrapped line reads as that line (the
 * downstream side the field draws it on), and a caret at the very end carries a zero-width space, which takes no
 * width and so cannot push the last line over. The logical reading (`logicalCaretLines`) bounds the result: a
 * mirror that could not be laid out (no layout, as under a test DOM) leaves the logical answer, never a wider one.
 */
const MIRRORED = [
  'direction', 'boxSizing', 'borderTopWidth', 'borderRightWidth', 'borderBottomWidth', 'borderLeftWidth', 'borderStyle',
  'paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft',
  'fontStyle', 'fontVariant', 'fontWeight', 'fontStretch', 'fontSize', 'fontSizeAdjust', 'lineHeight', 'fontFamily',
  'fontFeatureSettings', 'fontKerning', 'textAlign', 'textTransform', 'textIndent', 'letterSpacing', 'wordSpacing',
  'tabSize', 'whiteSpace', 'wordBreak', 'overflowWrap',
] as const;

export function caretLines(el: HTMLTextAreaElement): CaretLines {
  const text = el.value;
  const logical = logicalCaretLines(text, el.selectionStart, el.selectionEnd);
  if (!logical.collapsed || (!logical.first && !logical.last)) return logical;
  const doc = el.ownerDocument;
  const style = doc.defaultView?.getComputedStyle(el);
  if (!style) return logical;
  const mirror = doc.createElement('div');
  for (const property of MIRRORED) mirror.style[property] = style[property];
  // `clientWidth` is the width the text wraps in (padding, no border, no scrollbar); the mirror shows no scrollbar.
  const borders = parseFloat(style.borderLeftWidth) + parseFloat(style.borderRightWidth);
  Object.assign(mirror.style, {
    position: 'absolute', visibility: 'hidden', top: '0', left: '-9999px', overflow: 'hidden', height: 'auto',
    boxSizing: 'border-box', width: `${el.clientWidth + (Number.isFinite(borders) ? borders : 0)}px`,
  });
  // A text area wraps unless told not to; the mirror wraps the same way.
  if (style.whiteSpace === 'normal' || style.whiteSpace === '') mirror.style.whiteSpace = 'pre-wrap';
  doc.body.appendChild(mirror);
  try {
    const lineTop = (at: number): number => {
      mirror.textContent = text.slice(0, at);
      const span = doc.createElement('span');
      span.textContent = text.slice(at) || '​';
      mirror.appendChild(span);
      return span.offsetTop;
    };
    const caretTop = lineTop(el.selectionStart);
    return {
      collapsed: true,
      first: logical.first && caretTop <= lineTop(0),
      last: logical.last && caretTop >= lineTop(text.length),
    };
  } finally {
    mirror.remove();
  }
}
