import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { palette, paletteLight, useTheme } from '../theme';
import AnchoredPopover from './AnchoredPopover';

/**
 * The Restore Data source picker: a wide frosted card anchored to
 * whatever was tapped — the Restore Data row in the hamburger
 * popover. Three large rows (outline icon + label): Photo Library,
 * Take Photo, Choose Files. Choosing one calls `onSelect(kind)`
 * ('library' | 'camera' | 'files') and closes.
 */

const SOURCES = [
  { kind: 'library', label: 'Photo Library', icon: 'images-outline' },
  { kind: 'camera', label: 'Take Photo', icon: 'camera-outline' },
  { kind: 'files', label: 'Choose Files', icon: 'folder-outline' },
];

export default function RestoreSourcePopover({ open, anchorRect, onClose, onSelect }) {
  const palette = useTheme();
  const styles = palette === paletteLight ? stylesLight : stylesDark;
  return (
    <AnchoredPopover
      open={open}
      anchorRect={anchorRect}
      onClose={onClose}
      width={288}
      borderRadius={22}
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
            <Ionicons name={source.icon} size={27} color={palette.text} />
            <Text style={styles.label} numberOfLines={1}>
              {source.label}
            </Text>
          </Pressable>
        ))}
      </View>
    </AnchoredPopover>
  );
}

function createStyles(palette) {
  return StyleSheet.create({
  content: {
    paddingVertical: 6,
    paddingHorizontal: 4,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 16,
    minHeight: 58,
    paddingVertical: 14,
    paddingHorizontal: 18,
    borderRadius: 14,
  },
  rowPressed: {
    opacity: 0.7,
  },
  label: {
    fontSize: 20,
    fontWeight: '600',
    color: palette.text,
  },
  });
}

const stylesDark = createStyles(palette);
const stylesLight = createStyles(paletteLight);
