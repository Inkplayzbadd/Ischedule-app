import React, { useEffect, useRef, useState } from 'react';
import {
  Animated,
  Easing,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  useWindowDimensions,
  View,
} from 'react-native';
import { BlurView } from 'expo-blur';
import { MENU_POPOVER, palette, radius, shadow, spacing, paletteLight, useTheme } from '../theme';
import { animateExpand } from '../utils/motion';

/**
 * Small popover anchored to a tapped element: a rounded panel with an
 * arrow on its top edge pointing at the trigger, scaling + fading in
 * from the anchor point (transformOrigin at the arrow tip). A
 * transparent backdrop fills the screen behind the panel — tapping
 * anywhere outside dismisses it via `onClose`.
 *
 * `anchorRect` is the trigger's window rect ({ x, y, width, height }
 * from measure()); the panel is centered under the trigger, clamped
 * to the screen edges. `open` drives visibility — the exit animation
 * runs before the modal unmounts.
 *
 * `solid` swaps the frosted BlurView fill for an opaque surface.
 * `arrowOffset` (px from the panel's left edge to the arrow centre)
 * shifts the panel so the arrow sits near its left edge while still
 * pointing at the trigger — used by the hamburger menu.
 *
 * `keepMounted` (hamburger menu only): the tree stays mounted after
 * the first measure instead of unmounting on close. Only the Modal
 * presentation toggles (`visible={mounted}`), so opening is just a
 * native presentation + the opacity/scale animation — no React
 * mount/layout cost on the tap frame.
 */
export default function AnchoredPopover({
  open,
  anchorRect,
  onClose,
  onClosed,
  width = MENU_POPOVER.width,
  borderRadius = MENU_POPOVER.borderRadius,
  contentStyle,
  solid = false,
  arrowOffset,
  keepMounted = false,
  children,
}) {
  const palette = useTheme();
  const styles = palette === paletteLight ? stylesLight : stylesDark;
  const { width: windowWidth, height: windowHeight } = useWindowDimensions();
  // sw175: measured panel height so the panel can flip/clamp to
  // stay on screen vertically (it only clamped horizontally
  // before, so a low anchor pushed it behind the bottom edge).
  const [panelHeight, setPanelHeight] = useState(0);
  const anim = useRef(new Animated.Value(0)).current;
  const [mounted, setMounted] = useState(false);
  const mountedRef = useRef(false);
  const onClosedRef = useRef(onClosed);
  onClosedRef.current = onClosed;
  // Mount in the same commit that `open` flips (adjusting state
  // during render) instead of waiting for the effect below, so the
  // popover — and its Modal — is up on the tap frame itself with no
  // extra render/effect round-trip adding perceived input delay
  // on iOS. The effect still runs the entrance spring right after.
  const [prevOpen, setPrevOpen] = useState(open);
  if (open !== prevOpen) {
    setPrevOpen(open);
    if (open) {
      mountedRef.current = true;
      setMounted(true);
      anim.setValue(0);
    }
  }

  useEffect(() => {
    if (open) {
      mountedRef.current = true;
      setMounted(true);
      anim.setValue(0);
      // JS driver on purpose: a native-driver spring that fails to
      // connect on iOS leaves this at opacity 0 — an invisible modal
      // whose backdrop swallows every tap (the hamburger looked
      // dead). JS animations cannot be stranded like that, and the
      // catch guarantees the panel still lands visible.
      try {
        // Snappier spring than the shared expand: the panel should
        // be visibly there within a frame or two of the tap, not
        // ease in over ~half a second.
        animateExpand(anim, 1, {
          useNativeDriver: false,
          spring: { stiffness: 520, damping: 30, mass: 0.7 },
        }).start();
      } catch (e) {
        anim.setValue(1);
      }
    } else if (mountedRef.current) {
      let cancelled = false;
      // Single exit path for both the animation and the safety
      // below: unmount, then tell the owner we are fully closed
      // (its Modal is gone) so it can safely present the next one
      // — presenting during our dismissal is silently dropped
      // on iOS.
      const finishClose = () => {
        if (cancelled || !mountedRef.current) return;
        mountedRef.current = false;
        setMounted(false);
        onClosedRef.current?.();
      };
      Animated.timing(anim, {
        toValue: 0,
        duration: 150,
        easing: Easing.in(Easing.cubic),
        useNativeDriver: false,
      }).start(({ finished }) => {
        if (finished) finishClose();
      });
      // Safety: never leave the modal mounted (invisible but still
      // intercepting touches) if the exit animation is interrupted.
      const safety = setTimeout(finishClose, 350);
      return () => {
        cancelled = true;
        clearTimeout(safety);
      };
    }
    return undefined;
  }, [open, anim]);

  if (!anchorRect || (!keepMounted && !mounted)) return null;

  const popWidth = Math.min(width, 300, windowWidth - 16);
  const centerX = anchorRect.x + anchorRect.width / 2;
  const desiredLeft =
    arrowOffset != null ? centerX - arrowOffset : centerX - popWidth / 2;
  const left = Math.max(
    8,
    Math.min(desiredLeft, windowWidth - popWidth - 8),
  );
  const arrowX = centerX - left;
  const arrowPct = (arrowX / popWidth) * 100;
  // sw175: keep the whole panel on screen vertically. Prefer
  // below the anchor; if that overflows, flip above it (arrow
  // moves to the bottom edge); if neither fits, clamp to the
  // screen and cap the height (content scrolls).
  const belowTop = anchorRect.y + anchorRect.height + 8;
  const aboveTop = anchorRect.y - panelHeight - 8;
  const fitsBelow =
    panelHeight <= 0 || belowTop + panelHeight <= windowHeight - 8;
  const flipped = !fitsBelow && panelHeight > 0 && aboveTop >= 8;
  let top = flipped ? aboveTop : belowTop;
  if (!flipped && panelHeight > 0) {
    top = Math.min(top, Math.max(8, windowHeight - panelHeight - 8));
  }
  const needsCap =
    panelHeight > 0 && !flipped && belowTop + panelHeight > windowHeight - 8;
  const maxPanelHeight = needsCap
    ? Math.max(0, windowHeight - top - 8)
    : undefined;
  const scale = anim.interpolate({
    inputRange: [0, 1],
    outputRange: [0.92, 1],
  });

  return (
    <Modal transparent visible={mounted} animationType="none" onRequestClose={onClose}>
      <View style={styles.root}>
        <Pressable
          style={styles.backdrop}
          onPressIn={onClose}
          onPress={onClose}
          accessibilityRole="button"
          accessibilityLabel="Close popover"
        />
        <Animated.View
          onLayout={(event) => {
            const h = event.nativeEvent.layout.height;
            if (Math.abs(h - panelHeight) > 0.5) setPanelHeight(h);
          }}
          style={[
            styles.popover,
            {
              left,
              top,
              width: popWidth,
              maxHeight: maxPanelHeight,
              borderRadius,
              opacity: anim,
              transform: [{ scale }],
              transformOrigin: flipped ? `${arrowPct}% 100%` : `${arrowPct}% 0%`,
            },
          ]}
          pointerEvents="box-none"
        >
          {solid ? (
            <View
              style={[styles.solidFill, { borderRadius }]}
              pointerEvents="none"
            />
          ) : (
            <BlurView
              intensity={55}
              tint="dark"
              style={[styles.blur, { borderRadius }]}
              pointerEvents="none"
            />
          )}
          <View
            style={[
              styles.arrow,
              {
                left: arrowX - 4,
                backgroundColor: solid ? palette.surface2 : palette.materialStrong,
              },
              flipped ? { bottom: -4 } : { top: -4 },
            ]}
            pointerEvents="none"
          />
          <ScrollView
            style={maxPanelHeight ? { maxHeight: maxPanelHeight } : undefined}
            contentContainerStyle={[styles.content, contentStyle]}
            showsVerticalScrollIndicator={false}
          >
            {children}
          </ScrollView>
        </Animated.View>
      </View>
    </Modal>
  );
}

function createStyles(palette) {
  return StyleSheet.create({
  root: {
    flex: 1,
  },
  backdrop: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
  },
  popover: {
    position: 'absolute',
    borderRadius: radius.md,
    maxWidth: 300,
    ...shadow.card,
  },
  blur: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: palette.separator,
    overflow: 'hidden',
    backgroundColor: palette.materialStrong,
  },
  solidFill: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: palette.separator,
    overflow: 'hidden',
    backgroundColor: palette.surface2,
  },
  content: {
    paddingVertical: spacing.md,
    paddingHorizontal: spacing.lg,
  },
  arrow: {
    position: 'absolute',
    width: 8,
    height: 8,
    backgroundColor: palette.materialStrong,
    borderRadius: 2,
    transform: [{ rotate: '45deg' }],
  },
  });
}

const stylesDark = createStyles(palette);
const stylesLight = createStyles(paletteLight);
