import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { palette, radius, softHex, spacing } from '../theme';
import { formatMinutes } from '../utils/date';

const HOURS = Array.from({ length: 24 }, (_, i) => i);
const MINUTES = Array.from({ length: 12 }, (_, i) => i * 5);

/**
 * A cross-platform time picker. Native date-time pickers are iOS/Android only,
 * so this renders a compact hour/minute grid that behaves the same everywhere.
 */
export default function TimeField({ label, value, onChange }) {
  const [open, setOpen] = useState(false);

  const hour = Math.floor(value / 60);
  const minute = value % 60;

  return (
    <View style={styles.wrap}>
      <Pressable
        onPress={() => setOpen((prev) => !prev)}
        accessibilityRole="button"
        accessibilityLabel={`${label} time, currently ${formatMinutes(value)}`}
        style={({ pressed }) => [
          styles.trigger,
          open && styles.triggerOpen,
          pressed && styles.triggerPressed,
        ]}
      >
        <Text style={styles.label}>{label}</Text>
        <View style={styles.valueRow}>
          <Text style={styles.value}>{formatMinutes(value)}</Text>
          <Ionicons
            name={open ? 'chevron-up' : 'chevron-down'}
            size={14}
            color={palette.text}
          />
        </View>
      </Pressable>

      {open ? (
        <View style={styles.panel}>
          <View style={styles.panelHeader}>
            <Text style={styles.panelTitle}>Hour</Text>
            <Text style={styles.panelValue}>{hour}</Text>
          </View>
          <View style={styles.grid}>
            {HOURS.map((h) => (
              <Pressable
                key={h}
                onPress={() => onChange(h * 60 + minute)}
                style={[styles.cell, h === hour && styles.cellActive]}
              >
                <Text
                  style={[styles.cellText, h === hour && styles.cellTextActive]}
                >
                  {h}
                </Text>
              </Pressable>
            ))}
          </View>

          <View style={styles.panelHeader}>
            <Text style={styles.panelTitle}>Minute</Text>
            <Text style={styles.panelValue}>
              {String(minute).padStart(2, '0')}
            </Text>
          </View>
          <View style={styles.gridGridMinutes}>
            {MINUTES.map((m) => (
              <Pressable
                key={m}
                onPress={() => onChange(hour * 60 + m)}
                style={[styles.cell, m === minute && styles.cellActive]}
              >
                <Text
                  style={[styles.cellText, m === minute && styles.cellTextActive]}
                >
                  {String(m).padStart(2, '0')}
                </Text>
              </Pressable>
            ))}
          </View>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    flex: 1,
    minWidth: 0,
  },
  trigger: {
    borderRadius: radius.md,
    backgroundColor: palette.surface2,
    paddingHorizontal: spacing.md,
    paddingVertical: 10,
  },
  triggerOpen: {
  },
  triggerPressed: {
    backgroundColor: palette.surface3,
  },
  label: {
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 0.5,
    textTransform: 'uppercase',
    color: palette.text,
  },
  valueRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 4,
  },
  value: {
    fontSize: 16,
    fontWeight: '700',
    color: palette.text,
  },
  panel: {
    marginTop: spacing.sm,
    borderRadius: radius.md,
    backgroundColor: palette.bgElevated,
    padding: spacing.md,
  },
  panelHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: spacing.sm,
    marginTop: spacing.xs,
  },
  panelTitle: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.5,
    textTransform: 'uppercase',
    color: palette.text,
  },
  panelValue: {
    fontSize: 12,
    fontWeight: '700',
    color: palette.text,
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  gridGridMinutes: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  cell: {
    width: 40,
    height: 32,
    borderRadius: radius.sm,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: palette.surface2,
  },
  cellActive: {
    backgroundColor: softHex(palette.accent, 0.18),
  },
  cellText: {
    fontSize: 13,
    fontWeight: '600',
    color: palette.text,
  },
  cellTextActive: {
    color: palette.text,
  },
});
