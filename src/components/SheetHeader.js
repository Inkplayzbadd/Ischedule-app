import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { palette, paletteLight, useTheme } from '../theme';
import useInstantPress from '../utils/useInstantPress';

/**
 * Unified native iOS bottom-sheet header (sw200): a compact 44px
 * row directly below the grabber pill with Cancel/Close on the
 * left, the sheet title centred, and the primary action as a
 * compact blue pill on the right. Read-only sheets (Settings) omit
 * the pill and use a text Done action on the right instead.
 * sw230: the left button only renders when onCancel is passed
 * (Settings passes none, so no Close button — the empty leftSlot
 * keeps the title dead-center), and every header button carries
 * outlineStyle:'none' so WKWebView never draws a blue focus ring.
 */
export default function SheetHeader({
  title,
  onCancel,
  cancelLabel = 'Cancel',
  cancelAccessibilityLabel,
  primaryLabel,
  primaryAccessibilityLabel,
  primaryDisabled = false,
  onPrimary,
  doneLabel,
  doneAccessibilityLabel,
  onDone,
  forceDark = false,
  style,
}) {
  const themePalette = useTheme();
  const styles = forceDark || themePalette !== paletteLight ? stylesDark : stylesLight;
  const cancelPress = useInstantPress(onCancel);

  return (
    <View style={[styles.row, style]}>
      <View style={styles.leftSlot}>
        {onCancel ? (
          <Pressable
            {...cancelPress}
            hitSlop={6}
            accessibilityRole="button"
            accessibilityLabel={cancelAccessibilityLabel || cancelLabel}
            style={styles.cancelButton}
          >
            <Text style={styles.cancelText}>{cancelLabel}</Text>
          </Pressable>
        ) : null}
      </View>

      <Text style={styles.title} numberOfLines={1}>
        {title}
      </Text>

      <View style={styles.rightSlot}>
        {primaryLabel ? (
          <Pressable
            onPress={onPrimary}
            disabled={primaryDisabled}
            accessibilityRole="button"
            accessibilityLabel={primaryAccessibilityLabel || primaryLabel}
            accessibilityState={{ disabled: primaryDisabled }}
            style={({ pressed }) => [
              styles.primaryButton,
              primaryDisabled && styles.primaryButtonDisabled,
              pressed && styles.primaryButtonPressed,
            ]}
          >
            <Text style={styles.primaryText}>{primaryLabel}</Text>
          </Pressable>
        ) : doneLabel ? (
          <Pressable
            onPress={onDone}
            hitSlop={6}
            accessibilityRole="button"
            accessibilityLabel={doneAccessibilityLabel || doneLabel}
            style={styles.doneButton}
          >
            <Text style={styles.doneText}>{doneLabel}</Text>
          </Pressable>
        ) : (
          <View style={styles.rightSpacer} />
        )}
      </View>
    </View>
  );
}

function createStyles(palette, isDark) {
  return StyleSheet.create({
    row: {
      height: 44,
      paddingHorizontal: 16,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
    },
    leftSlot: {
      flex: 1,
      alignItems: 'flex-start',
      justifyContent: 'center',
    },
    rightSlot: {
      flex: 1,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'flex-end',
    },
    rightSpacer: {
      width: 1,
    },
    cancelButton: {
      minHeight: 44,
      justifyContent: 'center',
      paddingRight: 8,
      outlineStyle: 'none',
    },
    cancelText: {
      color: isDark ? '#9CA3AF' : '#6B7280',
      fontSize: 16,
    },
    title: {
      // sw231: 2fr (vs 1fr slots) so longer titles like
      // "Minigames" fit without ellipsizing; symmetric slots
      // keep the box dead-center in the row.
      flex: 2,
      textAlign: 'center',
      color: isDark ? '#FFFFFF' : palette.text,
      fontSize: 17,
      fontWeight: '600',
    },
    primaryButton: {
      height: 32,
      paddingHorizontal: 16,
      borderRadius: 16,
      backgroundColor: '#2563EB',
      alignItems: 'center',
      justifyContent: 'center',
      outlineStyle: 'none',
    },
    primaryButtonDisabled: {
      opacity: 0.45,
    },
    primaryButtonPressed: {
      opacity: 0.8,
    },
    primaryText: {
      color: '#FFFFFF',
      fontSize: 15,
      fontWeight: '600',
    },
    doneButton: {
      minHeight: 44,
      justifyContent: 'center',
      paddingLeft: 8,
      outlineStyle: 'none',
    },
    doneText: {
      color: '#2563EB',
      fontSize: 16,
      fontWeight: '600',
    },
  });
}

const stylesDark = createStyles(palette, true);
const stylesLight = createStyles(paletteLight, false);
