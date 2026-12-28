import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { palette, spacing } from '../theme';
import AnchoredPopover from './AnchoredPopover';

/**
 * The Restore Data source picker: a compact frosted popover anchored
 * to whatever was tapped — the Restore Data row in Main Settings, or
 * the Restore Data row in the hamburger popover. Three tight rows
 * (icon + 15px label, 8px/12px padding). Choosing one calls
 * `onSelect(kind)` ('camera' | 'library' | 'files') and closes.
 */

const SOURCES = [
  { kind: 'camera', label: 'Take Photo', icon: 'camera' },
  { kind: 'library', label: 'Choose from Library', icon: 'images' },
  { kind: 'files', label: 'Choose from Files', icon: 'folder-open' },
];

export default function RestoreSourcePopover({ open, anchorRect, onClose, onSelect }) {
  return (
    <AnchoredPopover
      open={open}
      anchorRect={anchorRect}
      onClose={onClose}
      width={208}
      borderRadius={10}
      contentStyle={styles.content}
    >
      <View>
        {SOURCES.map((source) => (
          <Pressable
            key={source.kind}
            onPress={() => {
              onClose?.();
              onSelect?.(source.kind);
            }}
            accessibilityRole="button"
            accessibilityLabel={source.label}
            style={({ pressed }) => [styles.row, pressed && styles.rowPressed]}
          >
            <Ionicons name={source.icon} size={20} color={palette.text} />
            <Text style={styles.label} numberOfLines={1}>
              {source.label}
            </Text>
          </Pressable>
        ))}
      </View>
    </AnchoredPopover>
  );
}

const styles = StyleSheet.create({
  content: {
    paddingVertical: spacing.xs,
    paddingHorizontal: 0,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    minHeight: 36,
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.md,
    borderRadius: 8,
  },
  rowPressed: {
    opacity: 0.7,
  },
  label: {
    fontSize: 15,
    fontWeight: '500',
    color: palette.text,
  },
});
