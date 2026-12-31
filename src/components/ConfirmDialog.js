import React, { useEffect, useRef, useState } from 'react';
import {
  Animated,
  Easing,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { palette, paletteLight, spacing } from '../theme';
import { DangerGlossFill } from './AccentGlossFill';

/**
 * Centered destructive-action confirmation (the Main Settings
 * "Show confirmation message when deleting" gate). Dim backdrop,
 * card that scales/fades in; tapping the backdrop or Cancel aborts.
 * `light` swaps in the light palette when Dark Mode is off.
 */
export default function ConfirmDialog({
  visible,
  title,
  message,
  confirmLabel = 'Delete',
  cancelLabel = 'Cancel',
  light = false,
  onConfirm,
  onCancel,
}) {
  const theme = light ? paletteLight : palette;
  const [rendered, setRendered] = useState(false);
  const renderedRef = useRef(false);
  const anim = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (visible) {
      renderedRef.current = true;
      setRendered(true);
      anim.setValue(0);
      Animated.timing(anim, {
        toValue: 1,
        duration: 160,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }).start();
    } else if (renderedRef.current) {
      Animated.timing(anim, {
        toValue: 0,
        duration: 140,
        easing: Easing.in(Easing.cubic),
        useNativeDriver: true,
      }).start(({ finished }) => {
        if (finished) {
          renderedRef.current = false;
          setRendered(false);
        }
      });
    }
  }, [visible, anim]);

  if (!rendered) return null;

  return (
    <Modal
      transparent
      animationType="none"
      visible={rendered}
      onRequestClose={onCancel}
    >
      <View style={styles.root}>
        <Pressable
          style={styles.backdrop}
          accessibilityLabel="Cancel"
          onPress={onCancel}
        >
          <Animated.View
            style={[
              styles.backdropFill,
              { opacity: anim.interpolate({ inputRange: [0, 1], outputRange: [0, 1] }) },
            ]}
          />
        </Pressable>
        <Animated.View
          style={[
            styles.card,
            {
              backgroundColor: theme.surface2,
              opacity: anim,
              transform: [
                {
                  scale: anim.interpolate({
                    inputRange: [0, 1],
                    outputRange: [0.94, 1],
                  }),
                },
              ],
            },
          ]}
        >
          <Text style={[styles.title, { color: theme.text }]}>{title}</Text>
          {message ? (
            <Text style={[styles.message, { color: theme.textDim }]}>{message}</Text>
          ) : null}
          <View style={styles.buttonRow}>
            <Pressable
              onPress={onCancel}
              accessibilityRole="button"
              accessibilityLabel={cancelLabel}
              style={({ pressed }) => [
                styles.button,
                { backgroundColor: theme.surface3 },
                pressed && styles.buttonPressed,
              ]}
            >
              <Text style={[styles.cancelText, { color: theme.text }]}>{cancelLabel}</Text>
            </Pressable>
            <Pressable
              onPress={onConfirm}
              accessibilityRole="button"
              accessibilityLabel={confirmLabel}
              style={({ pressed }) => [
                styles.button,
                pressed && styles.buttonPressed,
              ]}
            >
              <DangerGlossFill />
              <Text style={styles.confirmText}>{confirmLabel}</Text>
            </Pressable>
          </View>
        </Animated.View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing.xl,
  },
  backdrop: {
    ...StyleSheet.absoluteFillObject,
  },
  backdropFill: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.45)',
  },
  card: {
    width: 300,
    maxWidth: '100%',
    borderRadius: 18,
    padding: spacing.lg,
    alignItems: 'stretch',
  },
  title: {
    fontSize: 17,
    fontWeight: '700',
    textAlign: 'center',
  },
  message: {
    fontSize: 14,
    lineHeight: 19,
    textAlign: 'center',
    marginTop: spacing.xs + 2,
  },
  buttonRow: {
    flexDirection: 'row',
    gap: 10,
    marginTop: spacing.lg,
  },
  button: {
    flex: 1,
    minHeight: 44,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  buttonPressed: {
    opacity: 0.8,
  },
  cancelText: {
    fontSize: 16,
    fontWeight: '600',
  },
  confirmText: {
    fontSize: 16,
    fontWeight: '700',
    color: '#FFFFFF',
  },
});
