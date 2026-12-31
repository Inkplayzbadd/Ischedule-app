import React, { useEffect, useRef, useState } from 'react';
import {
  Animated,
  Easing,
  Keyboard,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { KEYBOARD_DONE_ACCESSORY_ID } from './KeyboardDoneAccessory';
import useInstantPress from '../utils/useInstantPress';
import { placeCursorAtEnd } from '../utils/textInputCursor';
import {
  blurAccessoryTarget,
  dismissKeyboardIfOpen,
  focusAccessoryTarget,
  syncAccessoryColor,
  syncAccessoryFromField,
} from '../utils/keyboardAccessoryStore';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import useSwipeDismiss from '../hooks/useSwipeDismiss';
import HsvColorPicker from './HsvColorPicker';
import { LinearGradient } from 'expo-linear-gradient';
import { BlurView } from 'expo-blur';
import { DEFAULT_TODO_COLOR, EVENT_COLORS, colorFor, isHexColor, palette, radius, spacing, paletteLight, useTheme } from '../theme';
import useRecentColors from '../hooks/useRecentColors';

// sw192: spectrum trigger gradient (mirrors ColorPicker).
const SPECTRUM = ['#FF3B30', '#FF9500', '#FFCC00', '#34C759', '#007AFF', '#AF52DE'];

/**
 * Bottom panel for creating a new category box, styled like the assignment
 * quick-add: close X, a row of colour dots, then a name input with a
 * Create button. Creating adds an empty square box beside the existing
 * ones; its first assignment can be added from the box's own + or the
 * quick-add chips. Stays open (cleared) after each create.
 */
export default function TodoCategoryCreator({ visible, onClose, onCreate }) {
  const palette = useTheme();
  const styles = palette === paletteLight ? stylesLight : stylesDark;
  const closePress = useInstantPress(onClose);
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
  const { recents, record } = useRecentColors();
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
  // sw192: spectrum ring shows for a custom hex that is not one
  // of the recent swatches.
  const spectrumSelected = isHexColor(color) && !recents.includes(color);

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
        <Pressable
          style={[StyleSheet.absoluteFillObject, styles.backdrop]}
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
            <BlurView intensity={55} tint="dark" style={styles.sheetBlur} pointerEvents="none" />
            <View {...panHandlers} style={styles.handleWrap}>
              <View style={styles.handle} />
            </View>
            <View style={styles.closeRow}>
              <Pressable
                {...closePress}
                hitSlop={10}
                accessibilityRole="button"
                accessibilityLabel="Close new category"
                style={({ pressed }) => [
                  styles.closeButton,
                  pressed && styles.closeButtonPressed,
                ]}
              >
                <Ionicons name="close" size={25} color={palette.text} />
              </Pressable>
            </View>

            <ScrollView
              horizontal
              bounces={false}
              alwaysBounceHorizontal={false}
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.dotsRow}
              style={styles.dotsScroller}
            >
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

              {recents.length > 0 ? (
                <>
                  <View style={styles.recentDivider} />
                  {recents.map((recent) => {
                    const recentColor = colorFor(recent);
                    const isSelected = color === recent;
                    return (
                      <Pressable
                        key={`recent-${recent}`}
                        onPress={() => handleDotPress(recent)}
                        accessibilityRole="button"
                        accessibilityLabel={`Recent colour ${recentColor.label}`}
                        accessibilityState={{ selected: isSelected }}
                        style={({ pressed }) => [
                          styles.dot,
                          isSelected && styles.dotSelected,
                          pressed && styles.dotPressed,
                        ]}
                      >
                        <View style={[styles.dotInner, { backgroundColor: recentColor.hex }]} />
                      </Pressable>
                    );
                  })}
                </>
              ) : null}

              {/* sw192: spectrum trigger toggles the custom picker */}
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
            </ScrollView>

            {customOpen ? (
              <View style={styles.hsvWrap}>
                <HsvColorPicker value={color} onChange={handleHsvChange} squareHeight={120} />
              </View>
            ) : null}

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
              <Pressable
                onPress={handleCreate}
                accessibilityRole="button"
                accessibilityLabel="Create category"
                accessibilityState={{ disabled: !canCreate }}
                style={({ pressed }) => [
                  styles.addButton,
                  !canCreate && styles.addButtonDisabled,
                  pressed && styles.addButtonPressed,
                ]}
              >
                <Text style={styles.addButtonText}>Create</Text>
              </Pressable>
            </View>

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
  // sw179: backdrop is a sibling fill layer BEHIND the sheet
  // (not an ancestor Pressable wrapping it — ancestor presses
  // could fire when a tap landed in the TextInput and blur the
  // keyboard immediately). Fill placement comes from
  // StyleSheet.absoluteFillObject in the JSX.
  backdrop: {
    // sw157: near-opaque + top zIndex so the + FABs behind the
    // sheet never bleed through the Create button area.
    backgroundColor: 'rgba(0, 0, 0, 0.75)',
    zIndex: 999,
  },
  sheetWrap: {
    flex: 1,
    width: '100%',
    alignItems: 'center',
    justifyContent: 'flex-end',
  },
  sheetBlur: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    borderTopLeftRadius: radius.xl,
    borderTopRightRadius: radius.xl,
    overflow: 'hidden',
    backgroundColor: palette.material,
  },
  sheet: {
    width: '100%',
    maxWidth: 640,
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
  closeRow: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    marginBottom: spacing.xs,
  },
  closeButton: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
  },
  closeButtonPressed: {
    backgroundColor: palette.glass,
  },
  dotsScroller: {
    flexGrow: 0,
    marginBottom: spacing.md,
  },
  dotsRow: {
    gap: spacing.sm,
    alignItems: 'center',
    paddingRight: spacing.lg,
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
  // Last-3-used colours sit at the right of the preset dots, set off
  // by this thin line.
  recentDivider: {
    width: StyleSheet.hairlineWidth,
    height: 40,
    backgroundColor: palette.separator,
    marginHorizontal: spacing.xs,
  },
  hsvWrap: {
    marginBottom: spacing.md,
  },
  inputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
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
  addButton: {
    height: 48,
    paddingHorizontal: spacing.lg,
    borderRadius: radius.lg,
    backgroundColor: palette.accent,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  addButtonDisabled: {
    opacity: 0.45,
  },
  addButtonPressed: {
    backgroundColor: palette.accentDeep,
  },
  addButtonText: {
    fontSize: 16,
    fontWeight: '700',
    color: palette.onAccent,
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
