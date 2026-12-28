import React, { useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { Animated, PanResponder, Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { palette } from '../theme';
import AccentGlossFill from './AccentGlossFill';
import { setPageDragLocked } from '../utils/pageDragLock';
import { animateExpand } from '../utils/motion';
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

const ROW_H = 48;
// Horizontal travel (pt) while holding a day number that jumps one week.
const WEEK_SWIPE_STEP = 36;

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
 * in the event editor, with a blue rectangular line under the
 * number on any day that has events. Tapping a day selects it;
 * press-and-holding a day and sliding sideways jumps by weeks
 * from the held day (left = next 7 days, right = back 7 days).
 */
export default function WeekCalendar({
  events,
  selectedISO,
  todayISO,
  onSelect,
  expanded,
  onToggleExpanded,
  monthGestureRef = null,
}) {
  const progress = useRef(new Animated.Value(expanded ? 1 : 0)).current;

  useEffect(() => {
    animateExpand(progress, expanded ? 1 : 0, {
      useNativeDriver: false,
    }).start();
  }, [expanded, progress]);

  const selectedDate = fromISODate(selectedISO);
  const cells = useMemo(
    () =>
      buildMonthMatrix(
        selectedDate.getFullYear(),
        selectedDate.getMonth(),
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [selectedISO],
  );
  const totalRows = cells.length / 7;
  const selectedIndex = cells.findIndex(
    (day) => day && toISODate(day) === selectedISO,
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
    todayDate.getFullYear() === selectedDate.getFullYear() &&
    todayDate.getMonth() === selectedDate.getMonth()
      ? weekdayIndex(todayDate)
      : -1;


  const datesWithEvents = useMemo(
    () => new Set((events || []).map((event) => event.date)),
    [events],
  );

  const gridHeight = progress.interpolate({
    inputRange: [0, 1],
    outputRange: [ROW_H, totalRows * ROW_H],
  });
  const collapsedRow = selectedRow;
  const gridTranslateY = progress.interpolate({
    inputRange: [0, 1],
    outputRange: [-collapsedRow * ROW_H, 0],
  });

  // Hold-and-swipe week jump: press-and-hold any day number, then
  // slide sideways - every WEEK_SWIPE_STEP of travel jumps another
  // 7 days from the held day. While holding, the page carousel is
  // locked (the same lock held assignment rows use) so its
  // capture-phase page swipe cannot steal the gesture. A plain
  // tap still just selects the day; a hold released without
  // travelling selects the held day; a hold that travelled has
  // its release tap swallowed so the stepped date sticks.
  const onSelectRef = useRef(onSelect);
  onSelectRef.current = onSelect;
  const holdRef = useRef({ active: false, iso: null, anchorX: 0, stepped: false });
  const panClaimedRef = useRef(false);
  const suppressTapRef = useRef(false);
  const suppressTimerRef = useRef(null);
  const pressOutTimerRef = useRef(null);
  const [holdingISO, setHoldingISO] = useState(null);

  const tickHaptic = () => {
    try {
      const tick = Haptics.selectionAsync();
      if (tick && typeof tick.catch === 'function') tick.catch(() => {});
    } catch (e) {
      // No haptics on this device/browser - the tick is a nicety.
    }
  };

  const cleanupHold = () => {
    if (pressOutTimerRef.current) {
      clearTimeout(pressOutTimerRef.current);
      pressOutTimerRef.current = null;
    }
    const hold = holdRef.current;
    if (!hold.active) return;
    hold.active = false;
    panClaimedRef.current = false;
    setPageDragLocked(false);
    setHoldingISO(null);
    if (hold.stepped) {
      suppressTapRef.current = true;
      if (suppressTimerRef.current) clearTimeout(suppressTimerRef.current);
      suppressTimerRef.current = setTimeout(() => {
        suppressTapRef.current = false;
      }, 400);
    }
  };

  useEffect(
    () => () => {
      if (suppressTimerRef.current) clearTimeout(suppressTimerRef.current);
      if (pressOutTimerRef.current) clearTimeout(pressOutTimerRef.current);
      if (holdRef.current.active) setPageDragLocked(false);
    },
    [],
  );

  const weekHoldPanResponder = useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponder: (_event, gestureState) =>
          holdRef.current.active &&
          Math.abs(gestureState.dx) > 8 &&
          Math.abs(gestureState.dx) > Math.abs(gestureState.dy) * 1.5,
        onPanResponderGrant: (_event, gestureState) => {
          panClaimedRef.current = true;
          if (!holdRef.current.anchorX) {
            holdRef.current.anchorX = gestureState.moveX;
          }
        },
        onPanResponderMove: (_event, gestureState) => {
          const hold = holdRef.current;
          if (!hold.active) return;
          const travel = gestureState.moveX - hold.anchorX;
          if (Math.abs(travel) < WEEK_SWIPE_STEP) return;
          const direction = travel < 0 ? 1 : -1;
          hold.iso = toISODate(addDays(fromISODate(hold.iso), direction * 7));
          hold.stepped = true;
          hold.anchorX = gestureState.moveX;
          onSelectRef.current(hold.iso);
          tickHaptic();
        },
        onPanResponderRelease: cleanupHold,
        onPanResponderTerminate: cleanupHold,
      }),
    // Reads/writes only refs and stable setters, so create it once.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  const handleCellLongPress = (iso, event) => {
    // A swipe that started in a month zone (see App) pages months
    // smoothly — never grab it into hold-to-scrub week stepping.
    if (monthGestureRef?.current) return;
    const pageX = event?.nativeEvent?.pageX ?? 0;
    holdRef.current = { active: true, iso, anchorX: pageX, stepped: false };
    setPageDragLocked(true);
    setHoldingISO(iso);
    tickHaptic();
  };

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
    const isSelected = iso === selectedISO;
    const isDragHover = getTodoDragSession().hoverDateISO === iso;
    const isHeld = iso === holdingISO;
    const hasEvents = datesWithEvents.has(iso);

    return (
      <Pressable
        key={iso}
        ref={(node) => {
          if (node) dragCellNodesRef.current[iso] = node;
          else delete dragCellNodesRef.current[iso];
        }}
        onPress={() => {
          cleanupHold();
          if (suppressTapRef.current) {
            suppressTapRef.current = false;
            if (suppressTimerRef.current) clearTimeout(suppressTimerRef.current);
            return;
          }
          onSelect(iso);
        }}
        onLongPress={(event) => handleCellLongPress(iso, event)}
        delayLongPress={350}
        pressRetentionOffset={{ top: 20, bottom: 20, left: 60, right: 60 }}
        onPressOut={() => {
          // PressOut fires when the finger leaves the cell AND when
          // the responder is reassigned to our pan (which happens
          // right after, in the same move) - cleaning up here would
          // unlock the page mid-gesture and let the carousel steal
          // the swipe. Defer briefly: if the pan claims the gesture
          // in the meantime, its release/terminate cleans up; if it
          // never claims (e.g. drifting vertically), this still
          // unlocks. A plain release runs onPress first, which
          // cleans up synchronously and makes this a no-op.
          if (panClaimedRef.current || !holdRef.current.active) return;
          if (pressOutTimerRef.current) clearTimeout(pressOutTimerRef.current);
          pressOutTimerRef.current = setTimeout(() => {
            pressOutTimerRef.current = null;
            if (panClaimedRef.current) return;
            // No pan claimed and no onPress arrived (web Pressable
            // does not fire onPress after a long-press): this
            // pressOut was the release, so select the held day -
            // the same outcome as a tap. If it stepped, the stepped
            // date already won via onSelect in the pan move.
            const hold = holdRef.current;
            const shouldSelect = hold.active && !hold.stepped ? hold.iso : null;
            cleanupHold();
            if (shouldSelect) onSelectRef.current(shouldSelect);
          }, 180);
        }}
        accessibilityRole="button"
        accessibilityLabel={`${WEEKDAY_SHORT[weekdayIndex(day)]} ${day.getDate()}`}
        accessibilityHint="Hold and swipe sideways to jump by a week"
        accessibilityState={{ selected: isSelected }}
        style={({ pressed }) => [
          styles.column,
          pressed && styles.columnPressed,
        ]}
      >
        <View style={[styles.cell, isHeld && styles.cellHeld]}>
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
              outside && styles.numberOutside,
              isToday && !isSelected && styles.numberToday,
              isHeld && !isSelected && styles.numberHeld,
              isSelected && styles.numberSelected,
            ]}
          >
            {day.getDate()}
          </Text>
          {hasEvents ? (
            <View
              style={[styles.eventLine, isSelected && styles.eventLineSelected]}
            />
          ) : isToday && !isSelected ? (
            <View style={styles.todayDot} />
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
    <View>
      <View style={styles.row}>
        {WEEKDAY_SHORT.map((dayName, col) => (
          <Text
            key={dayName}
            style={[
              styles.weekday,
              col === todayInMonth && styles.weekdayToday,
            ]}
          >
            {dayName.charAt(0)}
          </Text>
        ))}
      </View>

      <Animated.View
        ref={dragWindowRef}
        {...weekHoldPanResponder.panHandlers}
        style={[styles.gridWindow, { height: gridHeight }]}
      >
        <Animated.View
          style={{ transform: [{ translateY: gridTranslateY }] }}
        >
          {rows}
        </Animated.View>
      </Animated.View>

      <Pressable
        onPress={onToggleExpanded}
        hitSlop={8}
        accessibilityRole="button"
        accessibilityLabel={expanded ? 'Collapse calendar' : 'Expand calendar'}
        accessibilityState={{ expanded }}
        style={({ pressed }) => [
          styles.arrow,
          pressed && styles.arrowPressed,
        ]}
      >
        <Ionicons
          name={expanded ? 'chevron-up' : 'chevron-down'}
          size={24}
          color={palette.text}
        />
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
  },
  gridWindow: {
    overflow: 'hidden',
  },
  arrow: {
    marginTop: 4,
    height: 48,
    alignItems: 'center',
    justifyContent: 'center',
  },
  arrowPressed: {
    opacity: 0.8,
  },
  column: {
    flex: 1,
    minWidth: 0,
    alignItems: 'center',
  },
  columnPressed: {
    opacity: 0.8,
  },
  weekday: {
    flex: 1,
    textAlign: 'center',
    fontSize: 14,
    fontWeight: '700',
    letterSpacing: 0.5,
    color: palette.text,
  },
  weekdayToday: {
    color: palette.accentText,
  },
  cell: {
    width: '100%',
    height: ROW_H,
    alignItems: 'center',
    justifyContent: 'center',
  },
  // Glossy circle around the selected day: a 40x40 gradient bubble
  // centred in the 48pt row (top 4 = (48 - 40) / 2, marginLeft -20
  // centres it horizontally), with a rim outline around the outside
  // and a gloss sheen covering the whole bubble - no white spot.
  cellBubbleWrap: {
    position: 'absolute',
    top: 4,
    left: '50%',
    marginLeft: -20,
    width: 40,
    height: 40,
    borderRadius: 20,
    shadowColor: palette.accent,
    shadowOpacity: 0.55,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 2 },
    elevation: 3,
  },
  cellBubble: {
    width: 40,
    height: 40,
    borderRadius: 20,
    overflow: 'hidden',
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
  // The held/swiped day pops slightly while the finger is down.
  cellHeld: {
    transform: [{ scale: 1.12 }],
  },
  number: {
    fontSize: 17,
    fontWeight: '700',
    color: palette.text,
  },
  numberSelected: {
    color: '#FFFFFF',
    fontWeight: '800',
  },
  numberHeld: {
    color: palette.accentText,
  },
  numberToday: {
    color: palette.accentText,
  },
  // Neighbouring-month days completing the first/last week rows.
  numberOutside: {
    color: palette.textFaint,
  },
  // Blue rectangular line under the number on days with events.
  eventLine: {
    position: 'absolute',
    bottom: 8,
    alignSelf: 'center',
    width: 20,
    height: 4,
    borderRadius: 2,
    backgroundColor: palette.accent,
  },
  // On the selected bubble the line sits on dark blue, so flip it white.
  eventLineSelected: {
    backgroundColor: 'rgba(255, 255, 255, 0.92)',
  },
  todayDot: {
    position: 'absolute',
    bottom: 8,
    alignSelf: 'center',
    width: 5,
    height: 5,
    borderRadius: 3,
    backgroundColor: palette.accent,
  },
});
