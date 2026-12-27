import React, { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { palette, radius, softHex, spacing } from '../theme';
import {
  addMonths,
  buildMonthMatrix,
  fromISODate,
  isSameDay,
  MONTHS,
  MONTHS_SHORT,
  toISODate,
  todayISO,
  WEEKDAY_SHORT,
} from '../utils/date';

/**
 * Compact month grid used inside the event editor to pick which day an event
 * belongs to. Renders locally so it needs no native picker.
 */
export default function MonthCalendar({ value, onChange }) {
  const selected = fromISODate(value);
  const [cursor, setCursor] = useState(
    new Date(selected.getFullYear(), selected.getMonth(), 1),
  );

  // Follow the selected date when it changes from the outside.
  useEffect(() => {
    setCursor(new Date(selected.getFullYear(), selected.getMonth(), 1));
  }, [value]);

  const cells = buildMonthMatrix(cursor.getFullYear(), cursor.getMonth());
  const today = todayISO();

  const shift = (amount) => setCursor((c) => addMonths(c, amount));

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

      <View style={styles.grid}>
        {cells.map((day, index) => {
          if (!day) return <View key={`blank-${index}`} style={styles.cellBlank} />;

          const iso = toISODate(day);
          const isSelected = iso === value;
          const isToday = iso === today;

          return (
            <Pressable
              key={iso}
              onPress={() => onChange(iso)}
              accessibilityRole="button"
              accessibilityLabel={`${day.getDate()} ${MONTHS[cursor.getMonth()]}`}
              accessibilityState={{ selected: isSelected }}
              style={({ pressed }) => [
                styles.cell,
                isSelected && styles.cellSelected,
                pressed && styles.cellPressed,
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
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: spacing.md,
  },
  title: {
    fontSize: 14,
    fontWeight: '700',
    color: palette.text,
  },
  arrow: {
    width: 30,
    height: 30,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: palette.surface2,
  },
  arrowText: {
    fontSize: 20,
    lineHeight: 22,
    color: palette.text,
    marginTop: -2,
  },
  weekRow: {
    flexDirection: 'row',
    marginBottom: 6,
  },
  weekday: {
    flex: 1,
    textAlign: 'center',
    fontSize: 10,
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
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radius.sm,
  },
  cellBlank: {
    width: '14.2857%',
    height: 36,
  },
  cellSelected: {
    backgroundColor: softHex(palette.accent, 0.2),
  },
  cellPressed: {
    backgroundColor: palette.surface3,
  },
  cellText: {
    fontSize: 13,
    fontWeight: '600',
    color: palette.text,
  },
  cellTextToday: {
    color: palette.text,
  },
  cellTextSelected: {
    color: palette.text,
    fontWeight: '700',
  },
  todayDot: {
    position: 'absolute',
    bottom: 4,
    width: 4,
    height: 4,
    borderRadius: 2,
    backgroundColor: palette.accent,
  },
});
