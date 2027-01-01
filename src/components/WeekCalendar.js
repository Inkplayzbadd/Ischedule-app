import React, { useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { Animated, Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { palette, paletteLight, useTheme } from '../theme';
import AccentGlossFill from './AccentGlossFill';
import { animateExpand } from '../utils/motion';
import { guardPress } from '../utils/swipeGuard';
import {
  getTodoDragSession,
  setTodoDragHoverDate,
  subscribeTodoDragPointer,
  subscribeTodoDragSession,
} from '../utils/todoDragSession';
import {
  addDays,
  buildMonthMatrix,
  fromISODate,
  toISODate,
  weekdayIndex,
  WEEKDAY_SHORT,
} from '../utils/date';

const ROW_H = 60;

/**
 * The schedule calendar: a single month grid for the selected day's
 * month. Week rows are completed with a few dimmed days from the
 * neighbouring months (e.g. Jan 1-3 in December's last week);
 * tapping one selects it and flips to that month. Collapsed it
 * shows just the selected day's week row, so the strip always
 * matches the date on display in the expanded month. The arrow below the
 * calendar springs it open to the whole month (rows above and
 * below reveal in place) and flips up to collapse it back. Cells
 * are styled like the month calendar
 * in the event editor, with blue lines under the number stacking
 * one per event on days that have events. Tapping a day selects it.
 * The calendar never "grabs" a press: there is no hold-to-scrub,
 * and sideways swipes starting here page the month (handled by
 * the containers in App, which tag the touch at capture time) -
 * nothing highlights or enlarges as if the day were being held.
 */
export default function WeekCalendar({
  events,
  selectedISO,
  todayISO,
  showSelection = false,
  onSelect,
  expanded,
  onToggleExpanded,
  onTouchStartCapture,
}) {
  const palette = useTheme();
  const styles = palette === paletteLight ? stylesLight : stylesDark;
  const progress = useRef(new Animated.Value(expanded ? 1 : 0)).current;
  // Show more/less is tap-only: remember where the press started
  // and ignore the release if the finger travelled (a swipe
  // starting here pages the month / scrolls instead).
  const arrowTouchRef = useRef(null);

  // Week shown in the collapsed strip (sw130): the anchor
  // FOLLOWS the selection whenever collapsed (month scrolls,
  // chevrons, day-steps all move it), freezes while expanded,
  // and Show less returns to those exact 7 days even if the
  // selection moved in between. (sw129 froze it permanently
  // after the first expand - the strip stopped following.)
  const [anchorISO, setAnchorISO] = useState(selectedISO);
  const wasExpandedRef = useRef(expanded);
  useEffect(() => {
    if (!expanded) {
      // sw177: follow the selection across MONTH changes even
      // when they happened while expanded (following month ->
      // a later week, ascending; previous month -> an earlier
      // week, descending), so the collapsed strip always starts
      // on the Monday of the selected day's week (Dec 31 / Jan 1
      // -> Dec 28-Jan 3). Same-month day taps while expanded
      // still keep the frozen strip (sw130).
      const crossedMonth = anchorISO.slice(0, 7) !== selectedISO.slice(0, 7);
      if (!wasExpandedRef.current || crossedMonth) {
        setAnchorISO(selectedISO);
      }
    }
    wasExpandedRef.current = expanded;
  }, [expanded, selectedISO, anchorISO]);

  useEffect(() => {
    animateExpand(progress, expanded ? 1 : 0, {
      useNativeDriver: false,
    }).start();
  }, [expanded, progress]);

  const displayISO = expanded ? selectedISO : anchorISO || selectedISO;
  const displayDate = fromISODate(displayISO);
  const cells = useMemo(
    () =>
      buildMonthMatrix(
        displayDate.getFullYear(),
        displayDate.getMonth(),
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [displayISO],
  );
  const totalRows = cells.length / 7;
  const selectedIndex = cells.findIndex(
    (day) => day && toISODate(day) === displayISO,
  );
  // Actual date for any grid position, including the neighbouring-
  // month cells that complete the first/last week rows.
  const firstCellIndex = cells.findIndex(Boolean);
  const firstCellDate = cells[firstCellIndex];
  const dateForIndex = (index) =>
    addDays(firstCellDate, index - firstCellIndex);
  const selectedRow = selectedIndex >= 0 ? Math.floor(selectedIndex / 7) : 0;

  const todayDate = fromISODate(todayISO);
  const todayInMonth =
    todayDate.getFullYear() === displayDate.getFullYear() &&
    todayDate.getMonth() === displayDate.getMonth()
      ? weekdayIndex(todayDate)
      : -1;


  // Event count per day: the blue line under a day number stacks
  // one line per event (up to 3, like a hamburger glyph).
  const eventCountByDate = useMemo(() => {
    const counts = new Map();
    (events || []).forEach((event) => {
      counts.set(event.date, (counts.get(event.date) || 0) + 1);
    });
    return counts;
  }, [events]);

  const gridHeight = progress.interpolate({
    inputRange: [0, 1],
    outputRange: [ROW_H, totalRows * ROW_H],
  });
  const collapsedRow = selectedRow;
  const gridTranslateY = progress.interpolate({
    inputRange: [0, 1],
    outputRange: [-collapsedRow * ROW_H, 0],
  });

  // Cross-page assignment drag: while an assignment row is held over
  // the Schedule page, hit-test the pointer against the day cells and
  // report the hovered date to the drag session (the drop creates an
  // event there). Rects are (re)measured when the session crosses to
  // Schedule and again after the carousel slide settles, via
  // measureInWindow so carousel transforms are accounted for.
  const dragCellNodesRef = useRef({});
  const dragRectsRef = useRef([]);
  const dragWindowRef = useRef(null);
  const dragWindowRectRef = useRef(null);
  const measureTimerRef = useRef(null);
  const [, bumpDragSession] = useReducer((c) => c + 1, 0);

  const measureDragCells = () => {
    // Visible-window rect: collapsed rows outside it are clipped by
    // overflow hidden but still have geometry, so hits must be
    // intersected with the window or invisible rows false-trigger.
    dragWindowRef.current?.measureInWindow?.((x, y, w, h) => {
      if (w > 0 && h > 0) dragWindowRectRef.current = { x, y, width: w, height: h };
    });
    const rects = [];
    Object.entries(dragCellNodesRef.current).forEach(([iso, node]) => {
      try {
        node?.measureInWindow?.((x, y, w, h) => {
          if (w > 0 && h > 0) rects.push({ iso, x, y, width: w, height: h });
        });
      } catch (e) {
        // Measurement is best-effort; the next session change retries.
      }
    });
    dragRectsRef.current = rects;
  };

  useEffect(
    () =>
      subscribeTodoDragSession(() => {
        bumpDragSession();
        const s = getTodoDragSession();
        if (s.active && s.crossedPage === 'schedule') {
          measureDragCells();
          if (measureTimerRef.current) clearTimeout(measureTimerRef.current);
          measureTimerRef.current = setTimeout(measureDragCells, 380);
        } else {
          dragRectsRef.current = [];
        }
      }),
    [],
  );

  useEffect(
    () =>
      subscribeTodoDragPointer(() => {
        const s = getTodoDragSession();
        if (!s.active || s.crossedPage !== 'schedule') return;
        const { pointerX, pointerY } = s;
        if (pointerX == null || pointerY == null) return;
        const win = dragWindowRectRef.current;
        const inWindow =
          !win ||
          (pointerX >= win.x &&
            pointerX <= win.x + win.width &&
            pointerY >= win.y &&
            pointerY <= win.y + win.height);
        const hit = inWindow
          ? dragRectsRef.current.find(
              (r) =>
                pointerX >= r.x &&
                pointerX <= r.x + r.width &&
                pointerY >= r.y &&
                pointerY <= r.y + r.height,
            )
          : null;
        setTodoDragHoverDate(hit ? hit.iso : null);
      }),
    [],
  );

  useEffect(
    () => () => {
      if (measureTimerRef.current) clearTimeout(measureTimerRef.current);
    },
    [],
  );

  const renderCell = (day, outside = false) => {
    const iso = toISODate(day);
    const isToday = iso === todayISO;
    const isSelected = showSelection && iso === selectedISO;
    const isDragHover = getTodoDragSession().hoverDateISO === iso;
    const eventCount = eventCountByDate.get(iso) || 0;
    // sw217: muted gray is ONLY for spill days belonging to
    // the previous month while the displayed month is the
    // current real-world month. In every other month (past or
    // future) leading/trailing adjacent-month days keep the
    // normal in-month number style, and next-month spill days
    // stay normal even in the current month.
    const dayMonthOffset =
      (day.getFullYear() - displayDate.getFullYear()) * 12 +
      (day.getMonth() - displayDate.getMonth());
    const mutedOutside =
      outside && todayInMonth !== -1 && dayMonthOffset < 0;

    return (
      <Pressable
        key={iso}
        ref={(node) => {
          if (node) dragCellNodesRef.current[iso] = node;
          else delete dragCellNodesRef.current[iso];
        }}
        onPress={guardPress(() => onSelect(iso))}
        accessibilityRole="button"
        accessibilityLabel={`${WEEKDAY_SHORT[weekdayIndex(day)]} ${day.getDate()}`}
        accessibilityState={{ selected: isSelected }}
        style={styles.column}
      >
        <View style={styles.cell}>
          {isDragHover && !isSelected ? (
            <View pointerEvents="none" style={styles.dragHoverBubble} />
          ) : null}
          {isSelected ? (
            <View style={styles.cellBubbleWrap}>
              <View style={styles.cellBubble}>
                <AccentGlossFill />
              </View>
            </View>
          ) : null}
          <Text
            style={[
              styles.number,
              // sw217: see mutedOutside above - same rule in
              // the collapsed strip and expanded grid (both
              // render through here). Still fully tappable.
              mutedOutside && styles.numberOutside,
              isToday && !isSelected && styles.numberToday,
              isSelected && styles.numberSelected,
            ]}
          >
            {day.getDate()}
          </Text>
          {eventCount > 0 ? (
            <View style={styles.eventLines}>
              {Array.from({ length: Math.min(eventCount, 3) }).map(
                (_unused, index) => (
                  <View
                    key={index}
                    style={[
                      styles.eventLine,
                      isSelected && styles.eventLineSelected,
                    ]}
                  />
                ),
              )}
            </View>
          ) : null}
        </View>
      </Pressable>
    );
  };

  const rows = [];
  for (let r = 0; r < totalRows; r += 1) {
    rows.push(
      <View key={r} style={styles.row}>
        {cells.slice(r * 7, r * 7 + 7).map((day, col) =>
          renderCell(day || dateForIndex(r * 7 + col), !day),
        )}
      </View>,
    );
  }

  return (
    // Touch-start capture tags month swipes here as well as on
    // the card above: a plain View's capture fires reliably for
    // every touch starting in the calendar (weekday letters row
    // included), so sideways swipes turn the month instead of
    // being claimed by the page swipe.
    <View onTouchStartCapture={onTouchStartCapture}>
      <View style={styles.row}>
        {WEEKDAY_SHORT.map((dayName, col) => (
          <View key={dayName} style={styles.weekdayCell}>
            {col === todayInMonth ? (
              <View style={styles.todayHeaderTriangle} />
            ) : (
              <View style={styles.todayHeaderSpacer} />
            )}
            <Text
              style={[
                styles.weekday,
                col === todayInMonth && styles.weekdayToday,
              ]}
            >
              {dayName.charAt(0)}
            </Text>
          </View>
        ))}
      </View>

      <Animated.View
        ref={dragWindowRef}
        style={[styles.gridWindow, { height: gridHeight }]}
      >
        <Animated.View
          style={{ transform: [{ translateY: gridTranslateY }] }}
        >
          {rows}
        </Animated.View>
      </Animated.View>

      <Pressable
        onPressIn={(event) => {
          arrowTouchRef.current = {
            x: event.nativeEvent.pageX,
            y: event.nativeEvent.pageY,
          };
        }}
        onPress={(event) => {
          const start = arrowTouchRef.current;
          arrowTouchRef.current = null;
          if (!start) {
            onToggleExpanded();
            return;
          }
          const dx = Math.abs((event.nativeEvent.pageX ?? start.x) - start.x);
          const dy = Math.abs((event.nativeEvent.pageY ?? start.y) - start.y);
          if (dx < 10 && dy < 10) onToggleExpanded();
        }}
        hitSlop={8}
        accessibilityRole="button"
        accessibilityLabel={expanded ? 'Collapse calendar' : 'Expand calendar'}
        accessibilityState={{ expanded }}
        style={({ pressed }) => [
          styles.arrow,
          pressed && styles.arrowPressed,
        ]}
      >
        <Text style={styles.showLabel}>{expanded ? 'Show less' : 'Show more'}</Text>
        <Ionicons
          name={expanded ? 'chevron-up' : 'chevron-down'}
          size={24}
          color={palette.text}
        />
      </Pressable>
    </View>
  );
}

function createStyles(palette) {
  return StyleSheet.create({
  row: {
    flexDirection: 'row',
  },
  gridWindow: {
    overflow: 'hidden',
  },
  arrow: {
    marginTop: 4,
    height: 48,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  showLabel: {
    color: palette.text,
    fontSize: 16,
    fontWeight: '600',
  },
  arrowPressed: {
    opacity: 0.8,
  },
  column: {
    flex: 1,
    minWidth: 0,
    alignItems: 'center',
  },
  weekdayCell: {
    flex: 1,
    minWidth: 0,
    alignItems: 'center',
  },
  // Big upside-down triangle on top of today's weekday letter
  // (above the T), pointing down at it: a 14x10 filled triangle
  // (CSS borders). Other columns keep an empty spacer of the
  // same height so the letters stay aligned.
  todayHeaderTriangle: {
    width: 0,
    height: 0,
    borderLeftWidth: 7,
    borderRightWidth: 7,
    borderTopWidth: 10,
    borderLeftColor: 'transparent',
    borderRightColor: 'transparent',
    borderTopColor: palette.accentText,
    marginBottom: 3,
  },
  todayHeaderSpacer: {
    height: 10,
    marginBottom: 3,
  },
  weekday: {
    textAlign: 'center',
    fontSize: 14,
    fontWeight: '600',
    color: palette.textFaint,
  },
  weekdayToday: {
    color: palette.accentText,
  },
  cell: {
    width: '100%',
    height: ROW_H,
    alignItems: 'center',
  },
  // Glossy circle around the selected day: a 40x40 gradient bubble
  // sitting over the number at the top of the 60pt row (marginLeft
  // -20 centres it horizontally), with a rim outline around the
  // outside and a gloss sheen covering the whole bubble - no white
  // spot. The taller row leaves room below the bubble for the
  // event lines, clear of it.
  cellBubbleWrap: {
    position: 'absolute',
    top: 4,
    left: '50%',
    marginLeft: -20,
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: palette.accent,
    shadowColor: palette.accent,
    shadowOpacity: 0.55,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 2 },
    elevation: 3,
  },
  // Solid accent fill under the gloss gradient layers: on iOS
  // the gradient alone can leave parts of the circle unpainted,
  // so the circle's own background guarantees a full fill and
  // the gradient just adds shading on top.
  cellBubble: {
    width: 40,
    height: 40,
    borderRadius: 20,
    overflow: 'hidden',
    backgroundColor: palette.accent,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.28)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  // Drop-target ring while an assignment is dragged over this day.
  dragHoverBubble: {
    position: 'absolute',
    top: 4,
    left: '50%',
    marginLeft: -20,
    width: 40,
    height: 40,
    borderRadius: 20,
    borderWidth: 2,
    borderColor: palette.accent,
    backgroundColor: 'rgba(37, 99, 235, 0.35)',
  },
  number: {
    // Pinned over the bubble's centre (bubble spans top 4..44,
    // so the number's centre lands at 24) instead of flowing in
    // the cell, leaving the space below the bubble free for the
    // event lines.
    position: 'absolute',
    top: 14,
    left: 0,
    right: 0,
    textAlign: 'center',
    zIndex: 2,
    fontSize: 17,
    fontWeight: '600',
    color: palette.text,
  },
  numberSelected: {
    // White on the blue bubble while the day is selected.
    color: '#FFFFFF',
    fontWeight: '600',
  },
  numberToday: {
    color: palette.accentText,
  },
  // Previous-month spill days completing the first week row,
  // current month only (sw217): muted gray at 45% opacity.
  numberOutside: {
    color: palette.textFaint,
    opacity: 0.45,
  },
  // Blue lines under the number on days with events: one per
  // event, stacked (capped at 3, hamburger-style) and anchored to
  // the bottom of the cell so the stack grows up toward the number.
  eventLines: {
    position: 'absolute',
    bottom: 2,
    alignSelf: 'center',
    alignItems: 'center',
    gap: 2,
    // Above the bubble's layer (elevation 3) so the lines are
    // never hidden underneath it.
    zIndex: 2,
    elevation: 4,
  },
  eventLine: {
    width: 20,
    height: 3,
    borderRadius: 2,
    backgroundColor: palette.accent,
  },
  // On the selected bubble the line sits on dark blue, so flip it white.
  eventLineSelected: {
    backgroundColor: 'rgba(255, 255, 255, 0.92)',
  },
  });
}

const stylesDark = createStyles(palette);
const stylesLight = createStyles(paletteLight);
