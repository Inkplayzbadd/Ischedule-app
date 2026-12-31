import React, { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { colorFor, palette, radius, spacing, paletteLight, useTheme } from '../theme';
import { formatMinutes, timeToMinutes } from '../utils/date';
import { guardPress } from '../utils/swipeGuard';
import HighlightFlash from './HighlightFlash';
import { DangerGlossFill } from './AccentGlossFill';

/**
 * A single event row. Tapping opens the editor; the pencil opens the
 * quick time/colour sheet (sw193); the trash button arms itself
 * first so a stray tap never deletes anything.
 */
export default function EventCard({ event, onEdit, onDelete, onQuickEdit, highlighted = false }) {
  const palette = useTheme();
  const styles = palette === paletteLight ? stylesLight : stylesDark;
  const [confirming, setConfirming] = useState(false);
  const timer = useRef(null);
  const color = colorFor(event.color);

  useEffect(() => () => clearTimeout(timer.current), []);

  const startMin = timeToMinutes(event.start);
  const endMin = timeToMinutes(event.end);

  const handleDelete = () => {
    if (!confirming) {
      setConfirming(true);
      timer.current = setTimeout(() => setConfirming(false), 2800);
      return;
    }
    clearTimeout(timer.current);
    setConfirming(false);
    onDelete(event);
  };

  return (
    <Pressable
      onPress={guardPress(() => onEdit(event))}
      delayPressIn={65}
      accessibilityRole="button"
      accessibilityLabel={`${event.title}, ${formatMinutes(startMin)} to ${formatMinutes(endMin)}`}
      style={({ pressed }) => [
        styles.card,
        event._pending && styles.cardPending,
        pressed && styles.cardPressed,
      ]}
    >
      <View style={[styles.bar, { backgroundColor: color.hex }]} />

      <View style={styles.body}>
        <View style={styles.headerRow}>
          <Text style={styles.title} numberOfLines={2}>
            {event.title}
          </Text>

          <View style={styles.timeRow}>
            <Ionicons name="time-outline" size={16} color={palette.textDim} />
            <Text style={styles.time}>
              {formatMinutes(startMin)} – {formatMinutes(endMin)}
            </Text>
          </View>
        </View>

        {event.notes ? (
          <Text style={styles.notes} numberOfLines={2}>
            {event.notes}
          </Text>
        ) : null}
      </View>

      {onQuickEdit ? (
        <Pressable
          onPress={guardPress(() => onQuickEdit(event))}
          delayPressIn={65}
          hitSlop={8}
          accessibilityRole="button"
          accessibilityLabel={`Quick edit ${event.title}`}
          style={({ pressed }) => [
            styles.quickEdit,
            pressed && styles.quickEditPressed,
          ]}
        >
          <Ionicons name="pencil-outline" size={18} color={palette.textDim} />
        </Pressable>
      ) : null}

      <Pressable
        onPress={guardPress(handleDelete)}
        delayPressIn={65}
        hitSlop={8}
        accessibilityRole="button"
        accessibilityLabel={`Delete ${event.title}`}
        style={({ pressed }) => [
          styles.delete,
          confirming && styles.deleteActive,
          pressed && styles.deletePressed,
        ]}
      >
        <DangerGlossFill />
        {confirming ? (
          <Text style={styles.confirmText}>Sure?</Text>
        ) : (
          <Ionicons name="trash-outline" size={22} color="#FFFFFF" />
        )}
      </Pressable>

      <HighlightFlash active={highlighted} borderRadius={10} />
    </Pressable>
  );
}

function createStyles(palette) {
  return StyleSheet.create({
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 10,
    backgroundColor: palette.surface,
    paddingRight: spacing.md,
    overflow: 'hidden',
  },
  cardPending: {
    opacity: 0.6,
  },
  cardPressed: {
    backgroundColor: palette.surface2,
  },
  bar: {
    // Thick colour line running the card's full height, flush
    // with both ends (the card's overflow clips the corners).
    width: 9,
    alignSelf: 'stretch',
    marginRight: spacing.md,
  },
  body: {
    flex: 1,
    minWidth: 0,
    paddingVertical: spacing.md,
    // With no description the single name/time line sits in the
    // vertical middle of the container; with one, the line stays
    // put and the description goes below it.
    justifyContent: 'center',
  },
  // Name and timer/time share the first line.
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  title: {
    fontSize: 18,
    fontWeight: '600',
    color: palette.text,
    flexShrink: 1,
  },
  timeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginLeft: 10,
    flexShrink: 0,
  },
  time: {
    fontSize: 15,
    fontWeight: '600',
    color: palette.textDim,
  },
  notes: {
    fontSize: 12,
    color: palette.textFaint,
    marginTop: 4,
  },
  // sw193: pencil opens the quick time/colour sheet; quiet ghost
  // circle so the row stays minimal and the trash stays primary.
  quickEdit: {
    width: 36,
    height: 36,
    marginLeft: spacing.sm,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  quickEditPressed: {
    opacity: 0.7,
  },
  delete: {
    minWidth: 44,
    height: 44,
    paddingHorizontal: 12,
    borderRadius: 999,
    alignItems: 'center',
    justifyContent: 'center',
    marginLeft: spacing.sm,
    overflow: 'hidden',
  },
  deleteActive: {
    minWidth: 52,
  },
  deletePressed: {
    opacity: 0.7,
  },
  confirmText: {
    fontSize: 13,
    fontWeight: '600',
    color: '#FFFFFF',
  },
  });
}

const stylesDark = createStyles(palette);
const stylesLight = createStyles(paletteLight);
