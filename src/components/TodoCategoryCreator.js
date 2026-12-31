import React, { useEffect, useRef, useState } from 'react';
import {
  Animated,
  Easing,
  Keyboard,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { KEYBOARD_DONE_ACCESSORY_ID } from './KeyboardDoneAccessory';
import { placeCursorAtEnd } from '../utils/textInputCursor';
import {
  blurAccessoryTarget,
  dismissKeyboardIfOpen,
  focusAccessoryTarget,
  syncAccessoryColor,
  syncAccessoryFromField,
} from '../utils/keyboardAccessoryStore';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import useSwipeDismiss from '../hooks/useSwipeDismiss';
import HsvColorPicker from './HsvColorPicker';
import SheetHeader from './SheetHeader';
import { LinearGradient } from 'expo-linear-gradient';
import { DEFAULT_TODO_COLOR, EVENT_COLORS, isHexColor, palette, radius, spacing, paletteLight, useTheme } from '../theme';
import useRecentColors from '../hooks/useRecentColors';

// sw192: spectrum trigger gradient (mirrors ColorPicker).
const SPECTRUM = ['#FF3B30', '#FF9500', '#FFCC00', '#34C759', '#007AFF', '#AF52DE'];

/**
 * Bottom panel for creating a new category box, styled like the assignment
 * quick-add: a unified SheetHeader (Cancel / New Category / Create),
 * the name input first (typing opens cleanly, no overlap), then a
 * clean 7-dot colour row. Creating adds an empty
 * square box beside the existing
 * ones; its first assignment can be added from the box's own + or the
 * quick-add chips. Stays open (cleared) after each create.
 */
export default function TodoCategoryCreator({ visible, onClose, onCreate }) {
  const palette = useTheme();
  const styles = palette === paletteLight ? stylesLight : stylesDark;
  const insets = useSafeAreaInsets();
  const [name, setName] = useState('');
  // sw196: no colour preselected when the sheet opens (same rule
  // as Add Event); saving untapped defaults to blue at create.
  const [color, setColor] = useState('');
  // sw192: custom HSV section stays collapsed until the spectrum
  // circle is tapped (the default colour is a preset).
  const [customOpen, setCustomOpen] = useState(false);
  const [error, setError] = useState('');
  const { panY, panHandlers, enter } = useSwipeDismiss(onClose, visible);
  const { record } = useRecentColors();
  // sw153: animated keyboard-height spacer (same kbAnim pattern
  // as TodoQuickAdd) instead of KeyboardAvoidingView, so the
  // sheet rises above the keyboard without shoving the outer
  // page off-screen.
  const kbAnim = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (Platform.OS === 'web') {
      const viewport = typeof window !== 'undefined' ? window.visualViewport : null;
      if (!viewport) return undefined;
      const update = () => {
        // sw176: glide to the visual-viewport gap (keyboard
        // height) instead of snapping, so the sheet rises
        // smoothly above the keyboard in WKWebView/web.
        kbAnim.stopAnimation();
        Animated.timing(kbAnim, {
          toValue: Math.max(0, window.innerHeight - viewport.height - viewport.offsetTop),
          duration: 180,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: false,
        }).start();
      };
      viewport.addEventListener('resize', update);
      viewport.addEventListener('scroll', update);
      update();
      return () => {
        viewport.removeEventListener('resize', update);
        viewport.removeEventListener('scroll', update);
      };
    }
    const show = (e) => {
      Animated.timing(kbAnim, {
        toValue: e?.endCoordinates?.height || 0,
        duration: e?.duration ?? 250,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: false,
      }).start();
    };
    const hide = (e) => {
      Animated.timing(kbAnim, {
        toValue: 0,
        duration: e?.duration ?? 250,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: false,
      }).start();
    };
    const subs = [
      Keyboard.addListener('keyboardWillShow', show),
      Keyboard.addListener('keyboardDidShow', show),
      Keyboard.addListener('keyboardWillHide', hide),
      Keyboard.addListener('keyboardDidHide', hide),
    ];
    return () => subs.forEach((sub) => sub?.remove?.());
  }, [kbAnim]);

  const handleDotPress = (key) => {
    record(key, { immediate: true });
    setColor(key);
    setCustomOpen(false);
    // Keep the keyboard bar's colour dots in sync (bar picks arrive
    // through here too).
    syncAccessoryColor(key);
  };

  const handleHsvChange = (next) => {
    // HSV drags fire continuously — remember only the settled colour.
    record(next);
    setColor(next);
    setCustomOpen(true);
    syncAccessoryColor(next);
  };

  useEffect(() => {
    if (!visible) return;
    setName('');
    setColor('');
    setCustomOpen(false);
    setError('');
  }, [visible]);

  const canCreate = Boolean(name.trim());
  // sw205: no recents in this row any more — the spectrum ring
  // shows whenever the picked colour is a custom hex.
  const spectrumSelected = isHexColor(color);

  const handleCreate = () => {
    const trimmed = name.trim();
    if (!trimmed) return;
    const result = onCreate(trimmed, color || DEFAULT_TODO_COLOR);
    if (result === true) {
      setName('');
      setError('');
    } else if (typeof result === 'string') {
      setError(result);
    }
  };

  return (
    <Modal
      visible={visible}
      animationType="slide"
      transparent
      statusBarTranslucent
      onRequestClose={onClose}
    >
      <View style={styles.backdropWrap}>
        {/* sw205: backdrop FIRST as the bottom layer (zIndex 1,
            0.72 black wash over the page/FABs); the sheetWrap and
            sheet below sit at zIndex 2 on a solid opaque fill, so
            the dim never covers the sheet's own text, colours or
            buttons and the + FABs never bleed through it. */}
        <Pressable
          style={[StyleSheet.absoluteFillObject, { backgroundColor: 'rgba(0, 0, 0, 0.72)', zIndex: 1 }]}
          onPress={() => {
            if (!dismissKeyboardIfOpen()) onClose();
          }}
        />
        <Animated.View
          pointerEvents="box-none"
          style={[
            styles.sheetWrap,
            { paddingBottom: Animated.add(kbAnim, insets.bottom) },
          ]}
        >
          <Animated.View
            pointerEvents="box-none"
            style={[
              styles.sheetAnimated,
              {
                transform: [
                  {
                    translateY: Animated.add(
                      panY,
                      enter.interpolate({
                        inputRange: [0, 1],
                        outputRange: [24, 0],
                      }),
                    ),
                  },
                  {
                    scale: enter.interpolate({
                      inputRange: [0, 1],
                      outputRange: [0.94, 1],
                    }),
                  },
                ],
                opacity: enter.interpolate({
                  inputRange: [0, 1],
                  outputRange: [0.5, 1],
                }),
                transformOrigin: '100% 100%',
              },
            ]}
          >
          <View
            style={[styles.sheet, { paddingBottom: spacing.lg }]}
          >
            <View {...panHandlers} style={styles.handleWrap}>
              <View style={styles.handle} />
            </View>
            <SheetHeader
              title="New Category"
              onCancel={onClose}
              cancelAccessibilityLabel="Cancel new category"
              primaryLabel="Create"
              primaryAccessibilityLabel="Create category"
              primaryDisabled={!canCreate}
              onPrimary={handleCreate}
              style={styles.sheetHeader}
            />

            <View style={styles.inputRow}>
              <TextInput keyboardAppearance="dark" inputAccessoryViewID={KEYBOARD_DONE_ACCESSORY_ID}
                value={name}
                onChangeText={(text) => {
                  setName(text);
                  if (error) setError('');
                  syncAccessoryFromField(text);
                }}
                onFocus={(event) => {
                  placeCursorAtEnd(event, name);
                  focusAccessoryTarget(
                    (text) => {
                      setName(text);
                      setError('');
                    },
                    name,
                    40,
                    { color, onColorChange: handleDotPress },
                  );
                }}
                onBlur={blurAccessoryTarget}
                placeholder="New category"
                placeholderTextColor={palette.textFaint}
                autoFocus={false}
                style={styles.input}
                returnKeyType="done"
                onSubmitEditing={handleCreate}
                maxLength={40}
              />
            </View>

            <View style={styles.dotsRow}>
              {EVENT_COLORS.map((item) => {
                const isSelected = color === item.key;
                return (
                  <Pressable
                    key={item.key}
                    onPress={() => handleDotPress(item.key)}
                    accessibilityRole="button"
                    accessibilityLabel={`${item.label} colour`}
                    accessibilityState={{ selected: isSelected }}
                    style={({ pressed }) => [
                      styles.dot,
                      isSelected && styles.dotSelected,
                      pressed && styles.dotPressed,
                    ]}
                  >
                    <View style={[styles.dotInner, { backgroundColor: item.hex }]} />
                  </Pressable>
                );
              })}

              {/* sw205: rainbow spectrum circle - the 7th dot of the
                  clean row; toggles the custom HSV picker */}
              <Pressable
                onPress={() => setCustomOpen((prev) => !prev)}
                accessibilityRole="button"
                accessibilityLabel="Custom colour"
                accessibilityState={{ selected: spectrumSelected, expanded: customOpen }}
                style={({ pressed }) => [
                  styles.dot,
                  spectrumSelected && styles.dotSelected,
                  pressed && styles.dotPressed,
                ]}
              >
                <LinearGradient
                  colors={SPECTRUM}
                  start={{ x: 0, y: 0 }}
                  end={{ x: 1, y: 0 }}
                  style={styles.dotInner}
                />
              </Pressable>
            </View>

            {customOpen ? (
              <View style={styles.hsvWrap}>
                <HsvColorPicker value={color} onChange={handleHsvChange} squareHeight={120} />
              </View>
            ) : null}

            {error ? <Text style={styles.errorText}>{error}</Text> : null}
          </View>
          </Animated.View>
        </Animated.View>
      </View>
    </Modal>
  );
}

function createStyles(palette) {
  return StyleSheet.create({
  backdropWrap: {
    flex: 1,
  },
  sheetWrap: {
    flex: 1,
    width: '100%',
    alignItems: 'center',
    justifyContent: 'flex-end',
    // sw205: direct sibling of the backdrop — zIndex 2 here (not
    // just on the inner sheet) is what actually stacks the sheet
    // subtree above the zIndex-1 backdrop on web, where the
    // animated wrappers' transforms trap inner z-indexes.
    position: 'relative',
    zIndex: 2,
  },
  sheet: {
    width: '100%',
    maxWidth: 640,
    // sw205: 100% solid opaque fill (no translucent blur any
    // more) so what's behind the modal — backdrop wash, page,
    // + FABs — never bleeds through or dims this sheet's own
    // text, colours and buttons. Light mode gets the equally
    // solid light sheet fill instead of unreadable dark-on-dark.
    backgroundColor: palette === paletteLight ? '#F2F2F7' : '#141518',
    position: 'relative',
    zIndex: 2,
    overflow: 'hidden',
    borderTopLeftRadius: radius.xl,
    borderTopRightRadius: radius.xl,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: palette.separator,
    paddingTop: spacing.xs,
    paddingHorizontal: spacing.lg,
  },
  sheetAnimated: {
    width: '100%',
    maxWidth: 640,
    position: 'relative',
    zIndex: 2,
  },
  handleWrap: {
    alignItems: 'center',
    paddingVertical: 12,
  },
  handle: {
    width: 42,
    height: 4,
    borderRadius: 2,
    backgroundColor: palette.separator,
  },
  // The sheet pads horizontally by 16; pull the header back out so
  // its own 16px padding lands flush with the sheet edges.
  sheetHeader: {
    marginHorizontal: -spacing.lg,
  },
  // sw205: clean 7-dot row (6 solid flat presets + 1 rainbow
  // spectrum circle) spread edge-to-edge — replaces the
  // horizontal scroller that squeezed 10 swatches (6 presets +
  // recents + spectrum) onto one line.
  dotsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'nowrap',
    marginTop: spacing.md,
    marginBottom: spacing.md,
  },
  // sw192: flat 30pt swatch inside a padded wrapper; selection is
  // the crisp 2px white outer ring (padding 3 + border 2).
  dot: {
    padding: 3,
    borderWidth: 2,
    borderColor: 'transparent',
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dotInner: {
    width: 30,
    height: 30,
    borderRadius: 15,
    overflow: 'hidden',
  },
  dotSelected: {
    borderColor: '#FFFFFF',
  },
  dotPressed: {
    opacity: 0.8,
    transform: [{ scale: 0.92 }],
  },
  hsvWrap: {
    marginBottom: spacing.md,
  },
  inputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    // sw205: the input now sits directly under the header (the
    // colour row moved below it), 12px under the header row.
    marginTop: spacing.md,
  },
  input: {
    flex: 1,
    minWidth: 0,
    height: 48,
    borderRadius: radius.lg,
    backgroundColor: '#000000',
    paddingHorizontal: spacing.md,
    // sw176: 16px = iOS WKWebView never auto-zooms this field on
    // focus (the global CSS rule in index.html enforces it too).
    fontSize: 16,
    color: palette.text,
    userSelect: 'auto',
  },
  errorText: {
    marginTop: spacing.sm,
    fontSize: 13,
    fontWeight: '600',
    color: palette.danger,
  },
  });
}

const stylesDark = createStyles(palette);
const stylesLight = createStyles(paletteLight);
