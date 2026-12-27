import React, { useMemo } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { colorFor, palette, radius, softHex } from '../theme';
import {
  addDays,
  toISODate,
  timeToMinutes,
  weekdayIndex,
  WEEKDAY_SHORT,
} from '../utils/date';

const MAX_CHIPS = 3;

/**
 * The weekly overview: seven columns, one per day, each showing a colour bar
 * per event. Tapping a day selects it and drives the list underneath.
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

  const byDate = useMemo(() => {
    const map = {};
    for (const event of events) {
      (map[event.date] = map[event.date] || []).push(event);
    }
    for (const key of Object.keys(map)) {
      map[key].sort((a, b) => timeToMinutes(a.start) - timeToMinutes(b.start));
    }
    return map;
  }, [events]);

  return (
    <View style={styles.grid}>
      {days.map((day) => {
        const iso = toISODate(day);
        const dayEvents = byDate[iso] || [];
        const isToday = iso === todayISO;
        const isSelected = iso === selectedISO;
        const hidden = dayEvents.length - MAX_CHIPS;

        return (
          <Pressable
            key={iso}
            onPress={() => onSelect(iso)}
            accessibilityRole="button"
            accessibilityLabel={`${WEEKDAY_SHORT[weekdayIndex(day)]} ${day.getDate()}`}
            style={({ pressed }) => [
              styles.column,
              isToday && styles.columnToday,
              isSelected && styles.columnSelected,
              pressed && styles.columnPressed,
            ]}
          >
            <Text style={[styles.dayName, isToday && styles.dayNameToday]}>
              {WEEKDAY_SHORT[weekdayIndex(day)]}
            </Text>

            <View
              style={[
                styles.dayNumber,
                isToday && styles.dayNumberToday,
                isSelected && styles.dayNumberSelected,
              ]}
            >
              <Text
                style={[
                  styles.dayNumberText,
                  (isToday || isSelected) && styles.dayNumberTextActive,
                ]}
              >
                {day.getDate()}
              </Text>
            </View>

            <View style={styles.chips}>
              {dayEvents.slice(0, MAX_CHIPS).map((event) => (
                <View
                  key={event.id}
                  style={[
                    styles.chip,
                    { backgroundColor: colorFor(event.color).hex },
                    event._pending && styles.chipPending,
                  ]}
                />
              ))}
              {dayEvents.length === 0 && <View style={styles.chipPlaceholder} />}
              {hidden > 0 && <Text style={styles.more}>+{hidden}</Text>}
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
    gap: 6,
  },
  column: {
    flex: 1,
    minWidth: 0,
    borderRadius: 10,
    paddingVertical: 10,
    paddingHorizontal: 4,
    alignItems: 'center',
    backgroundColor: palette.surface2,
  },
  columnToday: {
    backgroundColor: palette.surface3,
  },
  columnSelected: {
    backgroundColor: softHex(palette.accent, 0.22),
  },
  columnPressed: {
    opacity: 0.8,
  },
  dayName: {
    fontSize: 10,
    fontWeight: '600',
    letterSpacing: 0.4,
    textTransform: 'uppercase',
    color: palette.textFaint,
  },
  dayNameToday: {
    color: palette.textDim,
  },
  dayNumber: {
    marginTop: 6,
    width: 26,
    height: 26,
    borderRadius: 13,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dayNumberToday: {
    backgroundColor: palette.surface3,
  },
  dayNumberSelected: {
    backgroundColor: palette.accent,
  },
  dayNumberText: {
    fontSize: 13,
    fontWeight: '600',
    color: palette.textDim,
  },
  dayNumberTextActive: {
    color: palette.text,
  },
  chips: {
    marginTop: 10,
    width: '100%',
    minHeight: 34,
    alignItems: 'stretch',
    gap: 3,
  },
  chip: {
    height: 6,
    borderRadius: 3,
  },
  chipPending: {
    opacity: 0.4,
  },
  chipPlaceholder: {
    height: 6,
    borderRadius: 3,
    backgroundColor: palette.surface3,
  },
  more: {
    fontSize: 9,
    fontWeight: '700',
    color: palette.textFaint,
    textAlign: 'center',
    marginTop: 1,
  },
});
