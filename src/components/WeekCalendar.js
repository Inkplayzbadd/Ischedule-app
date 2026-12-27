import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { palette, softHex } from '../theme';
import {
  addDays,
  buildMonthMatrix,
  fromISODate,
  toISODate,
  weekdayIndex,
  WEEKDAY_SHORT,
} from '../utils/date';

const ROW_H = 48;

/**
 * The schedule calendar: a single month grid for the selected day's
 * month. Week rows are completed with a few dimmed days from the
 * neighbouring months (e.g. Jan 1-3 in December's last week);
 * tapping one selects it and flips to that month. Collapsed it
 * shows just one week row: normally
 * the selected day's row, but collapsing while still on this month
 * (not stepped to next month) rests it on the month's first week
 * (the 1st's row) instead of the last week. The arrow below the
 * calendar springs it open to the whole month (rows above and
 * below reveal in place) and flips up to collapse it back. Cells
 * are styled like the month calendar
 * in the event editor, with a blue rectangular line under the
 * number on any day that has events. Tapping a day selects it.
 */
export default function WeekCalendar({
  events,
  selectedISO,
  todayISO,
  onSelect,
  expanded,
  onToggleExpanded,
}) {
  const progress = useRef(new Animated.Value(expanded ? 1 : 0)).current;

  useEffect(() => {
    Animated.spring(progress, {
      toValue: expanded ? 1 : 0,
      speed: 20,
      bounciness: 7,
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

  const selectedIsTodayMonth =
    selectedDate.getFullYear() === todayDate.getFullYear() &&
    selectedDate.getMonth() === todayDate.getMonth();

  // Where the collapsed strip rests. Normally the selected day's week
  // row; collapsing while still on this month (not stepped to next
  // month) rests on the month's first week row instead of the last
  // week. Any selection change while collapsed (week arrows, tapping
  // a day in the strip) hands the rest position back to the selected
  // day's row.
  const [restRow, setRestRow] = useState(null);
  const prevExpandedRef = useRef(expanded);
  useEffect(() => {
    const wasExpanded = prevExpandedRef.current;
    prevExpandedRef.current = expanded;
    if (wasExpanded && !expanded) {
      setRestRow(selectedIsTodayMonth ? 0 : null);
    }
  }, [expanded, selectedIsTodayMonth]);
  const prevSelectedRef = useRef(selectedISO);
  useEffect(() => {
    if (prevSelectedRef.current !== selectedISO) {
      prevSelectedRef.current = selectedISO;
      if (!expanded) {
        setRestRow(null);
      }
    }
  }, [selectedISO, expanded]);

  const datesWithEvents = useMemo(
    () => new Set((events || []).map((event) => event.date)),
    [events],
  );

  const gridHeight = progress.interpolate({
    inputRange: [0, 1],
    outputRange: [ROW_H, totalRows * ROW_H],
  });
  const collapsedRow = restRow ?? selectedRow;
  const gridTranslateY = progress.interpolate({
    inputRange: [0, 1],
    outputRange: [-collapsedRow * ROW_H, 0],
  });

  const renderCell = (day, outside = false) => {
    const iso = toISODate(day);
    const isToday = iso === todayISO;
    const isSelected = iso === selectedISO;
    const hasEvents = datesWithEvents.has(iso);

    return (
      <Pressable
        key={iso}
        onPress={() => onSelect(iso)}
        accessibilityRole="button"
        accessibilityLabel={`${WEEKDAY_SHORT[weekdayIndex(day)]} ${day.getDate()}`}
        accessibilityState={{ selected: isSelected }}
        style={({ pressed }) => [
          styles.column,
          pressed && styles.columnPressed,
        ]}
      >
        <View style={[styles.cell, isSelected && styles.cellSelected]}>
          <Text
            style={[
              styles.number,
              outside && styles.numberOutside,
              isToday && !isSelected && styles.numberToday,
            ]}
          >
            {day.getDate()}
          </Text>
          {hasEvents ? (
            <View style={styles.eventLine} />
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

      <Animated.View style={[styles.gridWindow, { height: gridHeight }]}>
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
          size={20}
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
    height: 40,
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
    fontSize: 11,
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
    borderRadius: 24,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cellSelected: {
    backgroundColor: softHex(palette.accent, 0.22),
  },
  number: {
    fontSize: 17,
    fontWeight: '700',
    color: palette.text,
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
