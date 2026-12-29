/**
 * Restore Data text parser.
 *
 * Turns pasted list text (the same simple format the share button
 * writes) into [{ name, items: [title] }] categories:
 *
 *   Category - School
 *   List - Homework
 *   - Essay
 *   - Reading
 *
 * Rules:
 * - A line starting with the word "Category" (optionally followed
 *   by "-", "–", "—" or ":") starts a new category named by the
 *   rest of the line.
 * - A line starting with "List" or "List Items" (same optional
 *   separator) marks the items below it; any text after the
 *   marker on that line is the first item.
 * - Every other non-empty line is an item, with leading bullets,
 *   checkboxes ("[ ]" / "[x]"), box glyphs and "1." numbering
 *   stripped.
 * - Items before the first Category line land in a "Restored"
 *   category so nothing is ever dropped.
 */

const CATEGORY_RE = /^category\b\s*(?:[-–—:]\s*)?(.*)$/i;
const LIST_RE = /^(?:list\s*items?|list)\b\s*(?:[-–—:]\s*)?(.*)$/i;
const ITEM_PREFIX_RE = /^(?:[-–—•*]\s+|\[\s*[xX]?\s*\]\s*|□\s*|\d+\s*[.)]\s*)+/;
const TITLE_LINE_RE = /^(assignments|ink'?s list)$/i;

const FALLBACK_CATEGORY = 'Restored';

function cleanItem(raw) {
  return String(raw || '')
    .replace(ITEM_PREFIX_RE, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function parseRestoreText(text) {
  const categories = [];
  let current = null;
  let seenContent = false;

  const ensureCurrent = () => {
    if (!current) {
      current = { name: FALLBACK_CATEGORY, items: [] };
      categories.push(current);
    }
    return current;
  };

  const pushItem = (raw) => {
    const item = cleanItem(raw);
    if (item) ensureCurrent().items.push(item);
  };

  for (const rawLine of String(text || '').split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;

    if (!seenContent) {
      seenContent = true;
      // A pasted share header ("Assignments" / "Ink's list") is not
      // an item.
      if (TITLE_LINE_RE.test(line)) continue;
    }

    const categoryMatch = line.match(CATEGORY_RE);
    if (categoryMatch) {
      const name =
        String(categoryMatch[1] || '')
          .replace(/\s+/g, ' ')
          .trim() || FALLBACK_CATEGORY;
      current = { name, items: [] };
      categories.push(current);
      continue;
    }

    const listMatch = line.match(LIST_RE);
    if (listMatch) {
      if (listMatch[1] && listMatch[1].trim()) pushItem(listMatch[1]);
      continue;
    }

    pushItem(line);
  }

  return categories;
}

export default parseRestoreText;
