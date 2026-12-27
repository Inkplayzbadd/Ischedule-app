import React, { useEffect, useMemo, useRef, useState } from 'react';
import { PanResponder, Pressable, StyleSheet, Text, View } from 'react-native';
import { palette, radius, softHex, spacing } from '../theme';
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
 * belongs to. Tap dates to add/remove them (multi-date events), or
 * press and slide across dates to select the whole span in between -
 * the highlight stretches to cover the dragged range like a squash.
 *
 * Props: `values` is an array of ISO date strings (sorted);
 * `onChange(nextValues)` receives the new sorted array. At least one
 * date is always kept selected.
 */
export default function MonthCalendar({ values = [], onChange }) {
  const selectedSet = useMemo(() => new Set(values), [values]);
  const firstSelected = values[0] || todayISO();
  const [cursor, setCursor] = useState(() => {
    const d = fromISODate(firstSelected);
    return new Date(d.getFullYear(), d.getMonth(), 1);
  });

  // Follow the selected dates when they change from the outside (e.g.
  // the editor opening on a different month).
  const firstKey = firstSelected;
  useEffect(() => {
    const d = fromISODate(firstKey);
    setCursor(new Date(d.getFullYear(), d.getMonth(), 1));
  }, [firstKey]);

  const cells = buildMonthMatrix(cursor.getFullYear(), cursor.getMonth());
  const today = todayISO();

  const shift = (amount) => setCursor((c) => addMonths(c, amount));

  // --- drag-to-select-range plumbing ---
  const gridRef = useRef(null);
  const pageRef = useRef(null); // { x, y, width } of the grid in window coords
  const anchorRef = useRef(null); // ISO date where the current drag began
  const pendingRef = useRef(null); // { x0, y0, lastX, lastY } awaiting measurement
  const suppressTapRef = useRef(false);
  const suppressTimerRef = useRef(null);
  const [dragActive, setDragActive] = useState(false);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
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
  const virtualIsoAt = (x, y) => {
    const page = pageRef.current;
    const origin = dragOriginRef.current;
    if (!page || page.width <= 0 || !origin) return null;
    const cellW = page.width / 7;
    const col = Math.max(0, Math.min(6, Math.floor((x - page.x) / cellW)));
    const row = Math.floor((y - page.y) / CELL_H);
    const offsetDays = row * 7 + col - origin.blanks;
    const clamped = Math.max(-62, Math.min(124, offsetDays));
    return toISODate(addDays(origin.first, clamped));
  };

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

  const applyDragTo = (x, y) => {
    if (!anchorRef.current) return;
    const iso = virtualIsoAt(x, y);
    if (!iso) return;
    const range = rangeBetween(anchorRef.current, iso);
    if (range) onChangeRef.current(range);
    // Follow the finger across month boundaries: flip the displayed
    // month to wherever the current cell lives (e.g. past Dec 31
    // into January) while the drag keeps its virtual coordinates.
    const date = fromISODate(iso);
    const shown = cursorRef.current;
    if (
      date.getFullYear() !== shown.getFullYear() ||
      date.getMonth() !== shown.getMonth()
    ) {
      setCursor(new Date(date.getFullYear(), date.getMonth(), 1));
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
          pendingRef.current = null;
          setDragActive(false);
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
          pendingRef.current = null;
          setDragActive(false);
        },
      }),
    // Handlers read everything through refs, so the responder is
    // created once and never swapped out mid-drag.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  const toggleDate = (iso) => {
    if (suppressTapRef.current) return;
    const next = new Set(selectedSet);
    if (next.has(iso)) {
      if (next.size > 1) next.delete(iso);
    } else {
      next.add(iso);
    }
    onChange([...next].sort());
  };

  return (
    <View style={styles.wrap}>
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
        <Text style={styles.title}>
          {MONTHS_SHORT[cursor.getMonth()]} {cursor.getFullYear()}
        </Text>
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
          if (!day) return <View key={`blank-${index}`} style={styles.cellBlank} />;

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
              key={iso}
              onPress={() => toggleDate(iso)}
              accessibilityRole="button"
              accessibilityLabel={`${day.getDate()} ${MONTHS[cursor.getMonth()]}`}
              accessibilityState={{ selected: isSelected }}
              style={({ pressed }) => [
                styles.cell,
                isSelected && styles.cellSelected,
                isSelected &&
                  (joinLeft || joinRight) && [
                    styles.cellRun,
                    !joinLeft && styles.cellRunStart,
                    !joinRight && styles.cellRunEnd,
                    joinLeft && joinRight && styles.cellRunMiddle,
                  ],
                dragActive && isRunEnd && styles.cellDragEnd,
                pressed && !dragActive && styles.cellPressed,
              ]}
            >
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

const styles = StyleSheet.create({
  wrap: {
    borderRadius: radius.lg,
    backgroundColor: palette.bgElevated,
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
    fontWeight: '700',
    color: palette.text,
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
    marginBottom: 10,
  },
  weekday: {
    flex: 1,
    textAlign: 'center',
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.5,
    color: palette.text,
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
  },
  cellSelected: {
    backgroundColor: softHex(palette.accent, 0.22),
  },
  // Contiguous selected span: joined edges go square so the highlight
  // stretches into one bar across the whole range; only the two ends
  // stay rounded.
  cellRun: {
    backgroundColor: softHex(palette.accent, 0.3),
  },
  cellRunStart: {
    borderTopLeftRadius: 24,
    borderBottomLeftRadius: 24,
    borderTopRightRadius: 0,
    borderBottomRightRadius: 0,
  },
  cellRunEnd: {
    borderTopRightRadius: 24,
    borderBottomRightRadius: 24,
    borderTopLeftRadius: 0,
    borderBottomLeftRadius: 0,
  },
  cellRunMiddle: {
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
    fontWeight: '700',
    color: palette.text,
  },
  cellTextToday: {
    color: palette.accentText,
  },
  cellTextSelected: {
    color: '#FFFFFF',
    fontWeight: '800',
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
