import React, { useEffect, useMemo, useRef, useState } from 'react';
import { PanResponder, Pressable, StyleSheet, Text, View } from 'react-native';
import { palette, radius, spacing, paletteLight, useTheme } from '../theme';
import {
  addDays,
  addMonths,
  buildMonthMatrix,
  fromISODate,
  MONTHS,
  MONTHS_SHORT,
  toISODate,
  todayISO,
  weekdayIndex,
  WEEKDAY_SHORT,
} from '../utils/date';

const CELL_H = 48;

/**
 * Month grid used inside the event editor to pick which day(s) an event
 * belongs to. Tap dates to add/remove them (multi-date events);
 * double-tapping a date (2 taps within 320ms) selects only that date;
 * triple-tapping another date (3 taps within 450ms) fills the whole
 * inclusive range from the pre-existing anchor date to that date. Or
 * press and slide across dates to select the whole span in between -
 * the highlight stretches to cover the dragged range like a squash.
 * A slide that starts on a fresh date adds its span to whatever is
 * already selected, so selections accumulate across drags (select
 * Dec 1-2, let go, slide Dec 3-4 and Dec 1-4 stay selected).
 * Grabbing the end of an existing span and sliding back inward
 * unselects it cell by cell; sliding outward extends the span.
 * "Remove dates" beside the month/year clears the selection.
 *
 * Props: `values` is an array of ISO date strings (sorted);
 * `onChange(nextValues)` receives the new sorted array. Tapping
 * never removes the last selected date, but "Remove dates" can
 * clear the selection entirely (the editor then asks for a date).
 */
export default function MonthCalendar({ values = [], onChange, bare = false }) {
  const palette = useTheme();
  const styles = palette === paletteLight ? stylesLight : stylesDark;
  const selectedSet = useMemo(() => new Set(values), [values]);
  const firstSelected = values[0] || todayISO();
  const [cursor, setCursor] = useState(() => {
    const d = fromISODate(firstSelected);
    return new Date(d.getFullYear(), d.getMonth(), 1);
  });

  // Follow the selected dates when they change from the outside (e.g.
  // the editor opening on a different month). An empty selection
  // ("Remove dates") leaves the displayed month where it is.
  const firstKey = values[0];
  const dragActiveRef = useRef(false);
  useEffect(() => {
    // While sliding a range, the displayed month is governed by the
    // month lock in applyDragTo; this effect must not flip it back
    // just because the range's first date crossed a month boundary.
    if (dragActiveRef.current || !firstKey) return;
    const d = fromISODate(firstKey);
    setCursor(new Date(d.getFullYear(), d.getMonth(), 1));
  }, [firstKey]);

  const cells = buildMonthMatrix(cursor.getFullYear(), cursor.getMonth());
  const today = todayISO();
  // sw209: trailing blanks render the next month's first days in
  // muted grey (reference look) - visual only; selection and
  // drag logic still treat those slots as blanks.
  const trailingStartIndex =
    weekdayIndex(new Date(cursor.getFullYear(), cursor.getMonth(), 1)) +
    new Date(cursor.getFullYear(), cursor.getMonth() + 1, 0).getDate();

  const shift = (amount) => setCursor((c) => addMonths(c, amount));

  // --- drag-to-select-range plumbing ---
  const gridRef = useRef(null);
  const pageRef = useRef(null); // { x, y, width } of the grid in window coords
  const anchorRef = useRef(null); // ISO date where the current drag began
  const dragSelRef = useRef(null); // { fixed, others, pendingFixed, base, runStart, runEnd }
  const pendingRef = useRef(null); // { x0, y0, lastX, lastY } awaiting measurement
  const suppressTapRef = useRef(false);
  // sw218 tap sequence: { iso, count, firstTime, anchorISO } for
  // double-tap reset / triple-tap range fill on one cell.
  const tapSeqRef = useRef(null);
  const suppressTimerRef = useRef(null);
  const [dragActive, setDragActive] = useState(false);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  const valuesRef = useRef(values);
  valuesRef.current = values;
  const cellsRef = useRef(cells);
  cellsRef.current = cells;
  const cursorRef = useRef(cursor);
  cursorRef.current = cursor;
  // Virtual week-strip origin captured at drag start, so sliding
  // past the last day (or before the first) keeps mapping to real
  // dates in the neighbouring month instead of clamping to the
  // edge of the displayed grid.
  const dragOriginRef = useRef(null); // { first: Date, blanks: number }

  // Map a window point to a date on the continuous week strip that
  // starts at the drag month's first day: cells past the month end
  // (including its trailing blanks and rows below the grid) resolve
  // to real dates in the next month, and vice versa.
  const virtualCellAt = (x, y) => {
    const page = pageRef.current;
    const origin = dragOriginRef.current;
    if (!page || page.width <= 0 || !origin) return null;
    const cellW = page.width / 7;
    const col = Math.max(0, Math.min(6, Math.floor((x - page.x) / cellW)));
    const row = Math.floor((y - page.y) / CELL_H);
    const offsetDays = row * 7 + col - origin.blanks;
    const clamped = Math.max(-62, Math.min(124, offsetDays));
    return { iso: toISODate(addDays(origin.first, clamped)), col, row };
  };

  const virtualIsoAt = (x, y) => virtualCellAt(x, y)?.iso ?? null;

  const rangeBetween = (aIso, bIso) => {
    if (!aIso || !bIso) return null;
    const [startIso, endIso] = aIso <= bIso ? [aIso, bIso] : [bIso, aIso];
    const out = [];
    let d = fromISODate(startIso);
    const end = fromISODate(endIso);
    let guard = 0;
    while (d <= end && guard < 366) {
      out.push(toISODate(d));
      d = addDays(d, 1);
      guard += 1;
    }
    return out;
  };

  // The contiguous selected span containing `iso` in a sorted value
  // list, as { start, end } ISO bounds, or null when `iso` is not
  // selected.
  const findRun = (sortedValues, iso) => {
    const set = new Set(sortedValues);
    if (!set.has(iso)) return null;
    let start = iso;
    let guard = 0;
    while (set.has(toISODate(addDays(fromISODate(start), -1))) && guard < 366) {
      start = toISODate(addDays(fromISODate(start), -1));
      guard += 1;
    }
    let end = iso;
    guard = 0;
    while (set.has(toISODate(addDays(fromISODate(end), 1))) && guard < 366) {
      end = toISODate(addDays(fromISODate(end), 1));
      guard += 1;
    }
    return { start, end };
  };

  const applyDragTo = (x, y) => {
    if (!anchorRef.current) return;
    const cell = virtualCellAt(x, y);
    if (!cell) return;
    const { iso, col, row } = cell;
    const sel = dragSelRef.current;
    let next = null;
    if (sel?.pendingFixed) {
      // Grabbed the middle of a span: the far end is fixed by the
      // first slide direction (slide left shrinks from the left).
      if (iso === anchorRef.current) {
        next = sel.base;
      } else {
        sel.fixed = iso < anchorRef.current ? sel.runEnd : sel.runStart;
        sel.pendingFixed = false;
      }
    }
    if (!next) {
      const fixed = sel?.fixed || anchorRef.current;
      const range = rangeBetween(fixed, iso);
      if (!range) return;
      const merged = new Set(sel?.others || []);
      range.forEach((d) => merged.add(d));
      next = [...merged].sort();
    }
    onChangeRef.current(next);

    // Month display follows the finger, with a lock: flipping
    // forward into the next month happens as soon as the finger
    // crosses into it (e.g. past Dec 31 into January), but flipping
    // back only happens once the finger reaches the cells
    // immediately left of the 1st — the 1st's own week row, the top
    // row left of the 1st, or above the grid. Sliding up into
    // earlier December dates while in January therefore keeps the
    // January page instead of bouncing back to December.
    const shown = cursorRef.current;
    const firstShown = new Date(shown.getFullYear(), shown.getMonth(), 1);
    const fingerDate = fromISODate(iso);
    if (
      fingerDate.getFullYear() === shown.getFullYear() &&
      fingerDate.getMonth() === shown.getMonth()
    ) {
      return;
    }
    if (fingerDate >= addMonths(firstShown, 1)) {
      setCursor(new Date(fingerDate.getFullYear(), fingerDate.getMonth(), 1));
      return;
    }
    const blanks = weekdayIndex(firstShown);
    const weekOfFirstStart = addDays(firstShown, -blanks);
    const leftOfFirst =
      fingerDate >= weekOfFirstStart || row < 0 || (row === 0 && col < blanks);
    if (leftOfFirst) {
      setCursor(new Date(fingerDate.getFullYear(), fingerDate.getMonth(), 1));
    }
  };

  const panResponder = useMemo(
    () =>
      PanResponder.create({
        // Claim the gesture once it is clearly a sideways slide across
        // dates; a mostly-vertical drag still scrolls the editor page.
        onMoveShouldSetPanResponder: (_event, gesture) =>
          Math.abs(gesture.dx) > 7 &&
          Math.abs(gesture.dx) >= Math.abs(gesture.dy) * 0.7,
        onPanResponderTerminationRequest: () => false,
        onPanResponderGrant: (_event, gesture) => {
          tapSeqRef.current = null;
          if (suppressTimerRef.current) {
            clearTimeout(suppressTimerRef.current);
            suppressTimerRef.current = null;
          }
          pendingRef.current = {
            x0: gesture.x0,
            y0: gesture.y0,
            lastX: gesture.moveX,
            lastY: gesture.moveY,
          };
          setDragActive(true);
          dragActiveRef.current = true;
          gridRef.current?.measure((_fx, _fy, w, _h, px, py) => {
            pageRef.current = { x: px, y: py, width: w };
            const pending = pendingRef.current;
            if (!pending) return;
            const shownMonth = cursorRef.current;
            const firstOfMonth = new Date(
              shownMonth.getFullYear(),
              shownMonth.getMonth(),
              1,
            );
            dragOriginRef.current = {
              first: firstOfMonth,
              blanks: weekdayIndex(firstOfMonth),
            };
            anchorRef.current = virtualIsoAt(pending.x0, pending.y0);
            // Drag-to-unselect setup: grabbing the end of an existing
            // span anchors the drag on the span's far end, so sliding
            // back inward unselects cell by cell (and sliding outward
            // extends the span instead of replacing it). Grabbing the
            // middle of a span decides its fixed end from the first
            // slide direction. Any other grab (a fresh date, or a
            // lone selected date) starts a new span that is added to
            // the existing selection, so selections built up by
            // earlier drags/taps stay selected when you let go and
            // slide again.
            const base = [...valuesRef.current].sort();
            const anchorIso = anchorRef.current;
            const run = anchorIso ? findRun(base, anchorIso) : null;
            if (run && run.start !== run.end) {
              const others = base.filter((d) => d < run.start || d > run.end);
              dragSelRef.current =
                anchorIso === run.end
                  ? { fixed: run.start, others, pendingFixed: false, base }
                  : anchorIso === run.start
                    ? { fixed: run.end, others, pendingFixed: false, base }
                    : {
                        fixed: null,
                        others,
                        pendingFixed: true,
                        base,
                        runStart: run.start,
                        runEnd: run.end,
                      };
            } else {
              dragSelRef.current = {
                fixed: anchorIso,
                // Keep everything already selected: this drag's span
                // unions onto it instead of replacing it.
                others: base,
                pendingFixed: false,
                base,
              };
            }
            applyDragTo(pending.lastX, pending.lastY);
          });
        },
        onPanResponderMove: (_event, gesture) => {
          if (pendingRef.current) {
            pendingRef.current.lastX = gesture.moveX;
            pendingRef.current.lastY = gesture.moveY;
          }
          applyDragTo(gesture.moveX, gesture.moveY);
        },
        onPanResponderRelease: () => {
          anchorRef.current = null;
          dragSelRef.current = null;
          pendingRef.current = null;
          setDragActive(false);
          dragActiveRef.current = false;
          // The press that started this drag may still fire a tap on
          // release; swallow exactly that one tap.
          suppressTapRef.current = true;
          if (suppressTimerRef.current) clearTimeout(suppressTimerRef.current);
          suppressTimerRef.current = setTimeout(() => {
            suppressTapRef.current = false;
            suppressTimerRef.current = null;
          }, 300);
        },
        onPanResponderTerminate: () => {
          anchorRef.current = null;
          dragSelRef.current = null;
          pendingRef.current = null;
          setDragActive(false);
          dragActiveRef.current = false;
          // Like a release: swallow the tap this press may still
          // fire, so a stolen/terminated drag can't toggle a date.
          suppressTapRef.current = true;
          if (suppressTimerRef.current) clearTimeout(suppressTimerRef.current);
          suppressTimerRef.current = setTimeout(() => {
            suppressTapRef.current = false;
            suppressTimerRef.current = null;
          }, 300);
        },
      }),
    // Handlers read everything through refs, so the responder is
    // created once and never swapped out mid-drag.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  // Anchor for a triple-tap range fill: the existing selected date
  // the range should start from. A single selected date is its own
  // anchor; outside a span, the far endpoint (so the filled range
  // covers the existing selection); inside a span, the nearest
  // selected date. The target itself when it is already selected.
  const pickTapRangeAnchor = (sortedValues, targetISO) => {
    if (!sortedValues.length) return null;
    if (sortedValues.includes(targetISO)) return targetISO;
    if (targetISO < sortedValues[0]) return sortedValues[sortedValues.length - 1];
    if (targetISO > sortedValues[sortedValues.length - 1]) return sortedValues[0];
    let nearest = sortedValues[0];
    let nearestGap = Infinity;
    sortedValues.forEach((d) => {
      const gap = Math.abs(fromISODate(d) - fromISODate(targetISO)) / 86400000;
      if (gap < nearestGap) {
        nearestGap = gap;
        nearest = d;
      }
    });
    return nearest;
  };

  const toggleDate = (iso) => {
    if (suppressTapRef.current) {
      tapSeqRef.current = null;
      return;
    }
    const now = Date.now();
    const valuesBefore = [...valuesRef.current].sort();
    const prevSeq = tapSeqRef.current;
    const inSeq =
      prevSeq && prevSeq.iso === iso && now - prevSeq.firstTime <= 450;
    const count = inSeq ? prevSeq.count + 1 : 1;
    const firstTime = inSeq ? prevSeq.firstTime : now;
    // The anchor is captured from the selection BEFORE this tap
    // sequence began, so tap 2's reset-to-single (below) cannot
    // lose the date a following tap 3 must fill the range from.
    const anchorISO = inSeq
      ? prevSeq.anchorISO
      : pickTapRangeAnchor(valuesBefore, iso);
    tapSeqRef.current = { iso, count, firstTime, anchorISO };

    if (count >= 3 && now - firstTime <= 450) {
      // sw218 triple-tap: fill the entire inclusive range from
      // the anchor date through this date, either direction.
      const range = rangeBetween(anchorISO, iso);
      onChangeRef.current(range && range.length ? range : [iso]);
      return;
    }
    if (count === 2 && now - firstTime <= 320) {
      // sw218 double-tap: deselect everything else and select
      // only this date. (A third tap inside the 450ms window
      // still converts this into the range fill above, using
      // the anchor captured at the sequence start.)
      onChangeRef.current([iso]);
      return;
    }
    // Ordinary single tap: toggle this date in/out of the
    // selection (never removing the last selected date).
    const next = new Set(valuesRef.current);
    if (next.has(iso)) {
      if (next.size > 1) next.delete(iso);
    } else {
      next.add(iso);
    }
    onChangeRef.current([...next].sort());
  };

  const clearDates = () => {
    dragSelRef.current = null;
    anchorRef.current = null;
    tapSeqRef.current = null;
    onChangeRef.current([]);
  };

  return (
    <View style={bare ? styles.wrapBare : styles.wrap}>
      <View style={styles.header}>
        <Pressable
          onPress={() => shift(-1)}
          hitSlop={10}
          accessibilityRole="button"
          accessibilityLabel="Previous month"
          style={styles.arrow}
        >
          <Text style={styles.arrowText}>‹</Text>
        </Pressable>
        <View style={styles.headerCenter}>
          <Text style={styles.title}>
            {MONTHS_SHORT[cursor.getMonth()]} {cursor.getFullYear()}
          </Text>
          <Pressable
            onPress={clearDates}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel="Remove dates"
            style={styles.removeDates}
          >
            <Text style={styles.removeDatesText}>Remove dates</Text>
          </Pressable>
        </View>
        <Pressable
          onPress={() => shift(1)}
          hitSlop={10}
          accessibilityRole="button"
          accessibilityLabel="Next month"
          style={styles.arrow}
        >
          <Text style={styles.arrowText}>›</Text>
        </Pressable>
      </View>

      <View style={styles.weekRow}>
        {WEEKDAY_SHORT.map((day, index) => (
          <Text key={`${day}-${index}`} style={styles.weekday}>
            {day.charAt(0)}
          </Text>
        ))}
      </View>

      <View ref={gridRef} {...panResponder.panHandlers} style={styles.grid}>
        {cells.map((day, index) => {
          // Cells are keyed by grid index and are always Pressables
          // (blanks included) so the node under the finger survives
          // the re-render when the displayed month flips mid-drag;
          // unmounting it would terminate the PanResponder and stop
          // the slide from registering any further movement.
          if (!day) {
            const adjacentNum =
              index >= trailingStartIndex
                ? index - trailingStartIndex + 1
                : null;
            return (
              <Pressable key={index} style={styles.cellBlank}>
                {adjacentNum ? (
                  <Text pointerEvents="none" style={styles.cellTextOutside}>
                    {adjacentNum}
                  </Text>
                ) : null}
              </Pressable>
            );
          }

          const iso = toISODate(day);
          const isSelected = selectedSet.has(iso);
          const isToday = iso === today;
          const col = index % 7;
          const prevIso =
            col > 0 && cells[index - 1] ? toISODate(cells[index - 1]) : null;
          const nextIso =
            col < 6 && cells[index + 1] ? toISODate(cells[index + 1]) : null;
          const joinLeft = isSelected && prevIso !== null && selectedSet.has(prevIso);
          const joinRight = isSelected && nextIso !== null && selectedSet.has(nextIso);
          const isRunEnd = isSelected && (!joinLeft || !joinRight);

          return (
            <Pressable
              key={index}
              onPress={() => toggleDate(iso)}
              accessibilityRole="button"
              accessibilityLabel={`${day.getDate()} ${MONTHS[cursor.getMonth()]}`}
              accessibilityState={{ selected: isSelected }}
              style={({ pressed }) => [
                styles.cell,
                dragActive && isRunEnd && styles.cellDragEnd,
                pressed && !dragActive && styles.cellPressed,
              ]}
            >
              {isSelected ? (
                joinLeft || joinRight ? (
                  <View
                    pointerEvents="none"
                    style={[
                      styles.selectedRunFill,
                      !joinLeft && styles.selectedRunStart,
                      !joinRight && styles.selectedRunEnd,
                      joinLeft && joinRight && styles.selectedRunMiddle,
                    ]}
                  />
                ) : (
                  <View pointerEvents="none" style={styles.selectedBubbleWrap}>
                    <View style={styles.selectedBubble} />
                  </View>
                )
              ) : null}
              <Text
                style={[
                  styles.cellText,
                  isToday && !isSelected && styles.cellTextToday,
                  isSelected && styles.cellTextSelected,
                ]}
              >
                {day.getDate()}
              </Text>
              {isToday && !isSelected ? <View style={styles.todayDot} /> : null}
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

function createStyles(palette) {
  return StyleSheet.create({
  wrap: {
    borderRadius: radius.lg,
    backgroundColor: palette.bgElevated,
    padding: spacing.md,
    paddingBottom: spacing.sm,
  },
  // Embedded in a parent card (the editor's calendar+times card):
  // keep the inner padding, drop the own background/radius.
  wrapBare: {
    padding: spacing.md,
    paddingBottom: spacing.sm,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: spacing.md,
  },
  title: {
    fontSize: 15,
    fontWeight: '600',
    color: palette.text,
  },
  headerCenter: {
    flexDirection: 'row',
    // Baseline-aligned so "Remove dates" sits on the same text
    // line as the month/year itself.
    alignItems: 'baseline',
  },
  // Plain white text button beside the month/year - no fill,
  // border or container of its own.
  removeDates: {
    marginLeft: 12,
  },
  removeDatesText: {
    fontSize: 14,
    fontWeight: '600',
    color: palette.danger,
  },
  arrow: {
    width: 34,
    height: 34,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: palette.surface2,
  },
  arrowText: {
    fontSize: 22,
    lineHeight: 24,
    color: palette.text,
    marginTop: -2,
  },
  weekRow: {
    flexDirection: 'row',
    marginBottom: 12,
  },
  weekday: {
    flex: 1,
    textAlign: 'center',
    fontSize: 14,
    fontWeight: '600',
    color: palette.textFaint,
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
  },
  cell: {
    width: '14.2857%',
    height: CELL_H,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 24,
  },
  cellBlank: {
    width: '14.2857%',
    height: CELL_H,
    alignItems: 'center',
    justifyContent: 'center',
  },
  // sw197/sw209: selected fill is a clean flat accent (palette.accent,
  // #2563EB) - no glossy gradient. A lone selected day is a flat
  // rounded square (radius 10, reference look); a contiguous span
  // stretches the same fill into one bar - joined edges go
  // square, only the two ends stay rounded.
  selectedBubbleWrap: {
    position: 'absolute',
    top: 4,
    left: '50%',
    marginLeft: -20,
    width: 40,
    height: 40,
    borderRadius: 10,
  },
  selectedBubble: {
    flex: 1,
    borderRadius: 10,
    overflow: 'hidden',
    backgroundColor: palette.accent,
  },
  selectedRunFill: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: palette.accent,
    overflow: 'hidden',
  },
  selectedRunStart: {
    borderTopLeftRadius: 24,
    borderBottomLeftRadius: 24,
    borderTopRightRadius: 0,
    borderBottomRightRadius: 0,
  },
  selectedRunEnd: {
    borderTopRightRadius: 24,
    borderBottomRightRadius: 24,
    borderTopLeftRadius: 0,
    borderBottomLeftRadius: 0,
  },
  selectedRunMiddle: {
    borderRadius: 0,
  },
  cellDragEnd: {
    transform: [{ scale: 1.12 }],
  },
  cellPressed: {
    backgroundColor: palette.surface3,
  },
  cellText: {
    fontSize: 17,
    fontWeight: '600',
    color: palette.text,
  },
  cellTextToday: {
    color: palette.accentText,
  },
  cellTextSelected: {
    color: '#FFFFFF',
    fontWeight: '600',
  },
  // sw209: adjacent-month days in the trailing slots, muted
  // grey like the reference grid (same metrics as cellText).
  cellTextOutside: {
    fontSize: 17,
    fontWeight: '600',
    color: palette.textFaint,
  },
  todayDot: {
    position: 'absolute',
    bottom: 6,
    width: 5,
    height: 5,
    borderRadius: 2.5,
    backgroundColor: palette.accent,
  },
  });
}

const stylesDark = createStyles(palette);
const stylesLight = createStyles(paletteLight);
