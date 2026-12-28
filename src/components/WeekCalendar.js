import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { palette } from '../theme';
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
 * shows just the selected day's week row, so the strip always
 * matches the date on display in the expanded month. The arrow below the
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
        <View style={styles.cell}>
          {isSelected ? (
            <View style={styles.cellBubbleWrap}>
              <LinearGradient
                colors={['#5E93FF', palette.accent, palette.accentDeep]}
                start={{ x: 0, y: 0 }}
                end={{ x: 0, y: 1 }}
                style={styles.cellBubble}
              >
                <View style={styles.cellGloss} pointerEvents="none" />
                <View style={styles.cellGlossLow} pointerEvents="none" />
              </LinearGradient>
            </View>
          ) : null}
          <Text
            style={[
              styles.number,
              outside && styles.numberOutside,
              isToday && !isSelected && styles.numberToday,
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
  // centres it horizontally), with a white gloss highlight at the
  // top and a faint bounce light at the bottom.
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
  cellGloss: {
    position: 'absolute',
    top: 3,
    left: 7,
    width: 26,
    height: 12,
    borderRadius: 6,
    backgroundColor: 'rgba(255, 255, 255, 0.38)',
  },
  cellGlossLow: {
    position: 'absolute',
    bottom: 3,
    left: 10,
    width: 20,
    height: 8,
    borderRadius: 4,
    backgroundColor: 'rgba(255, 255, 255, 0.14)',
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
