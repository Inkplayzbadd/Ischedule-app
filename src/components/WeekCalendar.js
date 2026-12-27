import React, { useMemo } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { palette, softHex } from '../theme';
import {
  addDays,
  toISODate,
  weekdayIndex,
  WEEKDAY_SHORT,
} from '../utils/date';

/**
 * The weekly overview: seven day cells styled like the month calendar
 * in the event editor — big spread-out numbers, the selected day
 * filled, today marked — plus a blue rectangular line under the
 * number on any day that has events. Tapping a day selects it and
 * drives the list underneath.
 */
export default function WeekCalendar({
  weekStart,
  events,
  selectedISO,
  todayISO,
  onSelect,
}) {
  const days = useMemo(
    () => Array.from({ length: 7 }, (_, i) => addDays(weekStart, i)),
    [weekStart],
  );

  const datesWithEvents = useMemo(
    () => new Set((events || []).map((event) => event.date)),
    [events],
  );

  return (
    <View style={styles.grid}>
      {days.map((day) => {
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
            <Text
              style={[styles.weekday, isToday && styles.weekdayToday]}
            >
              {WEEKDAY_SHORT[weekdayIndex(day)].charAt(0)}
            </Text>
            <View
              style={[styles.cell, isSelected && styles.cellSelected]}
            >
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
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  grid: {
    flexDirection: 'row',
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
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.5,
    color: palette.text,
  },
  weekdayToday: {
    color: palette.accentText,
  },
  cell: {
    marginTop: 4,
    width: '100%',
    height: 48,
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
