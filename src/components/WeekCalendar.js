import React, { useEffect, useMemo, useRef } from 'react';
import { Animated, Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { palette, softHex } from '../theme';
import {
  addDays,
  toISODate,
  weekdayIndex,
  WEEKDAY_SHORT,
} from '../utils/date';

const ROW_H = 48;
const EXPANDED_ROWS = 5; // extra week rows revealed below the current week

/**
 * The schedule calendar: one continuous 42-day grid anchored at
 * `weekStart`. Collapsed it shows just the current week row; the
 * arrow below the calendar springs it open downwards to reveal the
 * following weeks (same cells continuing down), and flips up to
 * collapse it back. Cells are styled like the month calendar in the
 * event editor, with a blue rectangular line under the number on
 * any day that has events. Tapping a day selects it.
 */
export default function WeekCalendar({
  weekStart,
  events,
  selectedISO,
  todayISO,
  onSelect,
  expanded,
  onToggleExpanded,
}) {
  const heightAnim = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    Animated.spring(heightAnim, {
      toValue: expanded ? ROW_H * EXPANDED_ROWS : 0,
      speed: 20,
      bounciness: 7,
      useNativeDriver: false,
    }).start();
  }, [expanded, heightAnim]);

  const days = useMemo(
    () => Array.from({ length: 7 * (EXPANDED_ROWS + 1) }, (_, i) => addDays(weekStart, i)),
    [weekStart],
  );

  const datesWithEvents = useMemo(
    () => new Set((events || []).map((event) => event.date)),
    [events],
  );

  const renderCell = (day) => {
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

  const renderRow = (rowIndex) => (
    <View key={rowIndex} style={styles.row}>
      {days.slice(rowIndex * 7, rowIndex * 7 + 7).map(renderCell)}
    </View>
  );

  return (
    <View>
      <View style={styles.row}>
        {days.slice(0, 7).map((day) => {
          const isToday = toISODate(day) === todayISO;
          return (
            <Text
              key={toISODate(day)}
              style={[styles.weekday, isToday && styles.weekdayToday]}
            >
              {WEEKDAY_SHORT[weekdayIndex(day)].charAt(0)}
            </Text>
          );
        })}
      </View>

      {renderRow(0)}

      <Animated.View style={[styles.expanded, { height: heightAnim }]}>
        {Array.from({ length: EXPANDED_ROWS }, (_, i) => renderRow(i + 1))}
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
  expanded: {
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
