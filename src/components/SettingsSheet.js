import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Animated,
  Easing,
  Modal,
  PanResponder,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { MENU_POPOVER, palette, radius, spacing, paletteLight, useTheme } from '../theme';
import AnchoredPopover from './AnchoredPopover';
import { EXPAND_LAYOUT_SPRING, animateExpand } from '../utils/motion';
import useInstantPress from '../utils/useInstantPress';

const OPTIONS = [
  { key: 'schedule', label: 'Schedule', icon: 'calendar-outline' },
  { key: 'todos', label: 'Tasks', icon: 'list-outline' },
];

const COLUMN_OPTIONS = [
  { key: 'one', label: 'One column', icon: 'square-outline' },
  { key: 'two', label: 'Two columns', icon: 'grid-outline' },
  { key: 'three', label: 'Three columns', icon: 'grid-outline' },
];

const TEXT_SIZE_OPTIONS = [
  { key: 'small', label: 'Small', icon: 'text-outline' },
  { key: 'default', label: 'Default', icon: 'text-outline' },
  { key: 'large', label: 'Large', icon: 'text-outline' },
  { key: 'xlarge', label: 'Extra large', icon: 'text-outline' },
];

/** iOS-style green switch (visual only - the row around it owns
 *  the press, so a tap anywhere on the row toggles it). */
function SettingsSwitch({ value }) {
  const palette = useTheme();
  const styles = palette === paletteLight ? stylesLight : stylesDark;
  const anim = useRef(new Animated.Value(value ? 1 : 0)).current;
  // The knob is a plain layout view positioned by marginLeft (fed
  // from the same animation that colours the track). Animated
  // transform children were not painting on iOS, leaving the
  // switches as knob-less green pills in both themes.
  const [knobX, setKnobX] = useState(value ? 20 : 0);
  useEffect(() => {
    const id = anim.addListener(({ value: v }) => setKnobX(v * 20));
    return () => anim.removeListener(id);
  }, [anim]);
  useEffect(() => {
    Animated.timing(anim, {
      toValue: value ? 1 : 0,
      duration: 150,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: false,
    }).start();
  }, [value, anim]);
  return (
    <Animated.View
      style={[
        styles.switchTrack,
        {
          backgroundColor: anim.interpolate({
            inputRange: [0, 1],
            outputRange: ['rgba(120, 120, 128, 0.32)', '#34C759'],
          }),
        },
      ]}
    >
      <View style={[styles.switchKnob, { marginLeft: knobX }]} />
    </Animated.View>
  );
}

/** One switch row in the settings card: icon, label, switch. */
function SettingRow({ icon, label, checked, onPress, children }) {
  const palette = useTheme();
  const styles = palette === paletteLight ? stylesLight : stylesDark;
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="switch"
      accessibilityLabel={label}
      accessibilityState={{ checked: Boolean(checked) }}
      style={({ pressed }) => [
        styles.settingRow,
        pressed && styles.settingRowPressed,
      ]}
    >
      <Ionicons
        name={icon}
        size={23}
        color={palette.text}
        style={styles.settingRowIcon}
      />
      <Text style={styles.settingRowLabel} numberOfLines={1}>
        {label}
      </Text>
      {children}
    </Pressable>
  );
}

/** One value-selector row: icon, label, current value + chevron,
 *  opening the shared anchored popover (same metrics as the
 *  Starting screen selector). Opens on the press from the
 *  layout-cached trigger rect, then refines it. */
function SelectorRow({ icon, label, options, value, onSelect }) {
  const palette = useTheme();
  const styles = palette === paletteLight ? stylesLight : stylesDark;
  const [open, setOpen] = useState(false);
  const [anchor, setAnchor] = useState(null);
  const triggerRef = useRef(null);
  const anchorRef = useRef(null);

  const toggle = () => {
    if (open) {
      setOpen(false);
      return;
    }
    if (anchorRef.current) setAnchor(anchorRef.current);
    setOpen(true);
    triggerRef.current?.measureInWindow?.((px, py, w, h) => {
      if (w > 0 && h > 0) {
        const rect = { x: px, y: py, width: w, height: h };
        anchorRef.current = rect;
        setAnchor(rect);
      }
    });
  };
  const rowPress = useInstantPress(toggle);
  const current = options.find((o) => o.key === value) || options[0];

  return (
    <>
      <Pressable
        ref={triggerRef}
        {...rowPress}
        onLayout={() => {
          triggerRef.current?.measureInWindow?.((px, py, w, h) => {
            if (w > 0 && h > 0) {
              anchorRef.current = { x: px, y: py, width: w, height: h };
            }
          });
        }}
        accessibilityRole="button"
        accessibilityLabel={`${label}: ${current.label}`}
        accessibilityState={{ expanded: open }}
        style={({ pressed }) => [
          styles.settingRow,
          pressed && styles.settingRowPressed,
        ]}
      >
        <Ionicons
          name={icon}
          size={23}
          color={palette.text}
          style={styles.settingRowIcon}
        />
        <Text style={styles.settingRowLabel} numberOfLines={1}>
          {label}
        </Text>
        <Text style={styles.selectorValue} numberOfLines={1}>
          {current.label}
        </Text>
        <View style={styles.selectorChevron}>
          <View style={[styles.selectorChevronBar, styles.selectorChevronLeft]} />
          <View style={[styles.selectorChevronBar, styles.selectorChevronRight]} />
        </View>
      </Pressable>
      <AnchoredPopover
        open={open}
        anchorRect={anchor}
        onClose={() => setOpen(false)}
        width={MENU_POPOVER.width}
        borderRadius={MENU_POPOVER.borderRadius}
        contentStyle={styles.popContent}
        solid
      >
        {options.map((option) => {
          const selected = option.key === value;
          return (
            <Pressable
              key={option.key}
              onPress={() => {
                onSelect(option.key);
                setOpen(false);
              }}
              accessibilityRole="button"
              accessibilityLabel={`${label}: ${option.label}`}
              accessibilityState={{ selected }}
              style={({ pressed }) => [
                styles.optionRow,
                styles.popOptionRow,
                pressed && styles.popOptionRowPressed,
              ]}
            >
              <Ionicons
                name={option.icon}
                size={MENU_POPOVER.iconSize}
                color={palette.text}
              />
              <Text
                style={[
                  styles.optionText,
                  styles.optionTextSelected,
                  styles.popOptionText,
                ]}
              >
                {option.label}
              </Text>
              <View style={styles.checkSlot}>
                {selected ? (
                  <Ionicons
                    name="checkmark"
                    size={MENU_POPOVER.iconSize}
                    color={palette.accentText}
                  />
                ) : null}
              </View>
            </Pressable>
          );
        })}
      </AnchoredPopover>
    </>
  );
}



/**
 * Main Settings, presented full-screen with a shared-element morph: the
 * surface grows out of the gear row that was pressed (`origin` rect in
 * window coordinates) until it covers the whole screen, and collapses
 * back into that spot on close. Dragging the header down also dismisses.
 * Lets the user choose which screen opens first: Schedule or Tasks.
 * The choice also picks the page order: Tasks-first puts the Tasks
 * page on the left of the carousel (Schedule on the right). The
 * Starting screen selector is laid out exactly like the Number of
 * columns selector below it and commits immediately on selection
 * (persisted + layout swapped + chosen page shown on close).
 *
 * Above it sits the behaviour card (checked items below, add items
 * to the top, board columns, text size, delete confirmations, Dark
 * Mode): switches and selectors there commit immediately via
 * `onToggleSetting(key, value)` so the board behind the sheet
 * updates live, and App persists every change.
 */
export default function SettingsSheet({ visible, origin, startView, settings = {}, onToggleSetting = () => {}, onSelect, onClose }) {
  const palette = useTheme();
  const styles = palette === paletteLight ? stylesLight : stylesDark;
  const insets = useSafeAreaInsets();
  const { width: windowWidth, height: windowHeight } = useWindowDimensions();
  const progress = useRef(new Animated.Value(0)).current;
  const dragY = useRef(new Animated.Value(0)).current;
  const closingRef = useRef(false);
  const closeSafetyRef = useRef(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const [rendered, setRendered] = useState(false);

  useEffect(() => {
    if (!visible) return;
    closingRef.current = false;
    if (closeSafetyRef.current) {
      clearTimeout(closeSafetyRef.current);
      closeSafetyRef.current = null;
    }
    setRendered(true);
    progress.setValue(0);
    dragY.setValue(0);
    // Shared expand spring (layout flavour: the morph rect spans
    // the whole window, so it glides in without overshooting).
    let settled = false;
    animateExpand(progress, 1, {
      spring: EXPAND_LAYOUT_SPRING,
      useNativeDriver: false,
    }).start(() => {
      settled = true;
    });
    // Safety: if the spring's completion is ever lost on iOS, the
    // morph would strand invisible at progress 0. Force the
    // resting frame instead of staying dead.
    const safety = setTimeout(() => {
      if (!settled) progress.setValue(1);
    }, 900);
    return () => clearTimeout(safety);
  }, [visible, progress]);

  const handleClose = useCallback(() => {
    if (closingRef.current) return;
    closingRef.current = true;
    dragY.setValue(0);
    let settled = false;
    const finishClose = () => {
      if (settled) return;
      settled = true;
      setRendered(false);
      onCloseRef.current();
    };
    Animated.timing(progress, {
      toValue: 0,
      duration: 260,
      easing: Easing.inOut(Easing.cubic),
      useNativeDriver: false,
    }).start(({ finished }) => {
      if (finished) finishClose();
    });
    // Safety: never leave an invisible-but-mounted Modal
    // swallowing touches if the completion callback is lost.
    // Cleared on the next open.
    closeSafetyRef.current = setTimeout(finishClose, 450);
  }, [progress]);
  const closePress = useInstantPress(handleClose);

  const dragHandlers = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: (_event, gesture) =>
          Math.abs(gesture.dy) > 3,
        onPanResponderMove: (_event, gesture) => {
          dragY.setValue(Math.max(0, gesture.dy));
        },
        onPanResponderRelease: (_event, gesture) => {
          if (gesture.dy > 90 || gesture.vy > 0.5) {
            Animated.timing(dragY, {
              toValue: windowHeight,
              duration: 160,
              easing: (t) => t * t,
              useNativeDriver: true,
            }).start(() => handleClose());
          } else {
            animateExpand(dragY, 0, { spring: EXPAND_LAYOUT_SPRING }).start();
          }
        },
        onPanResponderTerminate: () => {
          animateExpand(dragY, 0, { spring: EXPAND_LAYOUT_SPRING }).start();
        },
      }),
    [dragY, handleClose, windowHeight],
  );

  if (!rendered) return null;

  const source = origin || {
    x: windowWidth / 2,
    y: windowHeight / 2,
    width: 0,
    height: 0,
  };
  const showCheckedBelow = settings.showCheckedBelow !== false;
  const addItemsToTop = settings.addItemsToTop !== false;
  const confirmDelete = settings.confirmDelete !== false;
  const darkMode = settings.darkMode !== false;
  const morph = (from, to) =>
    progress.interpolate({ inputRange: [0, 1], outputRange: [from, to] });

  return (
    <Modal
      transparent
      animationType="none"
      presentationStyle="overFullScreen"
      visible={rendered}
      onRequestClose={handleClose}
    >
    <Animated.View
      style={[
        styles.morph,
        {
          left: morph(source.x, 0),
          top: morph(source.y, 0),
          width: morph(source.width, windowWidth),
          height: morph(source.height, windowHeight),
          borderRadius: morph(10, 0),
          backgroundColor: progress.interpolate({
            inputRange: [0, 1],
            outputRange: [palette.surface2, palette.bg],
          }),
          transform: [{ translateY: dragY }],
        },
      ]}
    >
      <Animated.View
        style={[
          styles.content,
          {
            paddingTop: insets.top + spacing.lg,
            paddingBottom: insets.bottom + spacing.xl,
            opacity: progress.interpolate({
              inputRange: [0.4, 1],
              outputRange: [0, 1],
            }),
            transform: [
              {
                translateY: progress.interpolate({
                  inputRange: [0.45, 1],
                  outputRange: [12, 0],
                }),
              },
            ],
          },
        ]}
      >
        <View {...dragHandlers} style={styles.header}>
          <Text style={styles.heading}>Main Settings</Text>
          <Pressable
            {...closePress}
            hitSlop={10}
            accessibilityRole="button"
            accessibilityLabel="Close settings"
            style={({ pressed }) => [
              styles.closeButton,
              pressed && styles.closeButtonPressed,
            ]}
          >
            <View style={styles.closeIcon}>
              <View style={[styles.closeBar, styles.closeBarDown]} />
              <View style={[styles.closeBar, styles.closeBarUp]} />
            </View>
          </Pressable>
        </View>

        <ScrollView
          style={styles.body}
          contentContainerStyle={styles.bodyContent}
          showsVerticalScrollIndicator
        >
        <View style={styles.settingsCard}>
          <SettingRow
            icon="checkmark-circle-outline"
            label="Show checked items below"
            checked={showCheckedBelow}
            onPress={() => onToggleSetting('showCheckedBelow', !showCheckedBelow)}
          >
            <SettingsSwitch value={showCheckedBelow} />
          </SettingRow>
          <View style={styles.rowSeparator} />
          <SettingRow
            icon="add-circle-outline"
            label="Add items to the top"
            checked={addItemsToTop}
            onPress={() => onToggleSetting('addItemsToTop', !addItemsToTop)}
          >
            <SettingsSwitch value={addItemsToTop} />
          </SettingRow>
          <View style={styles.rowSeparator} />
          <SelectorRow
            icon="grid-outline"
            label="Number of columns"
            options={COLUMN_OPTIONS}
            value={settings.columns || 'two'}
            onSelect={(key) => onToggleSetting('columns', key)}
          />
          <View style={styles.rowSeparator} />
          <SelectorRow
            icon="text-outline"
            label="Text size"
            options={TEXT_SIZE_OPTIONS}
            value={settings.textSize || 'default'}
            onSelect={(key) => onToggleSetting('textSize', key)}
          />
          <View style={styles.rowSeparator} />
          <SettingRow
            icon="trash-outline"
            label="Show confirmation message when deleting"
            checked={confirmDelete}
            onPress={() => onToggleSetting('confirmDelete', !confirmDelete)}
          >
            <SettingsSwitch value={confirmDelete} />
          </SettingRow>
          <View style={styles.rowSeparator} />
          <SettingRow
            icon="moon-outline"
            label="Dark Mode"
            checked={darkMode}
            onPress={() => onToggleSetting('darkMode', !darkMode)}
          >
            <SettingsSwitch value={darkMode} />
          </SettingRow>
        </View>

        <View style={[styles.settingsCard, styles.startScreenCard]}>
          <SelectorRow
            icon="home-outline"
            label="Starting screen"
            options={OPTIONS}
            value={startView}
            onSelect={onSelect}
          />
        </View>
        </ScrollView>

      </Animated.View>
    </Animated.View>
    </Modal>
  );
}

function createStyles(palette) {
  return StyleSheet.create({
  morph: {
    position: 'absolute',
    overflow: 'hidden',
    zIndex: 50,
    elevation: 50,
  },
  content: {
    flex: 1,
    paddingHorizontal: spacing.xl,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: spacing.sm,
  },
  heading: {
    fontSize: 28,
    fontWeight: '700',
    letterSpacing: -0.5,
    color: palette.text,
  },
  closeButton: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: palette.surface3,
    overflow: 'hidden',
  },
  closeButtonPressed: {
    backgroundColor: palette.surface2,
  },
  closeIcon: {
    width: 22,
    height: 24,
    alignItems: 'center',
    justifyContent: 'center',
  },
  closeBar: {
    width: 20,
    height: 2.4,
    borderRadius: 1.2,
    backgroundColor: palette.textDim,
  },
  closeBarDown: {
    transform: [{ rotate: '45deg' }],
  },
  closeBarUp: {
    marginTop: -2.4,
    transform: [{ rotate: '-45deg' }],
  },
  label: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.6,
    textTransform: 'uppercase',
    color: palette.textFaint,
    marginTop: spacing.md,
    marginBottom: spacing.xs,
  },
  optionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    minHeight: 48,
    paddingHorizontal: spacing.md,
  },
  optionRowPressed: {
    opacity: 0.75,
  },
  // Same treatment as the main hamburger dropdown (App.js menu popover):
  // tight content padding, 36px rows with 8px radius, 15px medium text.
  popContent: {
    paddingVertical: spacing.xs,
    paddingHorizontal: 0,
  },
  popOptionRow: {
    minHeight: MENU_POPOVER.rowMinHeight,
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.md,
    borderRadius: MENU_POPOVER.rowBorderRadius,
  },
  popOptionRowPressed: {
    backgroundColor: palette.glassStrong,
  },
  popOptionText: {
    fontSize: MENU_POPOVER.textSize,
    fontWeight: MENU_POPOVER.textWeight,
  },
  checkSlot: {
    width: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  optionText: {
    flex: 1,
    fontSize: 18,
    fontWeight: '600',
    color: palette.textDim,
  },
  optionTextSelected: {
    color: palette.text,
  },
  body: {
    flex: 1,
  },
  bodyContent: {
    paddingBottom: spacing.xl,
  },
  settingsCard: {
    borderRadius: radius.lg,
    backgroundColor: palette.surface2,
    overflow: 'hidden',
  },
  // Starting screen sits apart from the main settings card above
  // it, with a slight gap so the two don't read as one block.
  startScreenCard: {
    marginTop: spacing.md,
  },
  settingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: 54,
    paddingHorizontal: spacing.md,
  },
  settingRowPressed: {
    opacity: 0.65,
  },
  settingRowIcon: {
    width: 24,
    textAlign: 'center',
  },
  settingRowLabel: {
    flex: 1,
    fontSize: 16,
    fontWeight: '500',
    color: palette.text,
  },
  selectorValue: {
    fontSize: 15,
    color: palette.textFaint,
  },
  selectorChevron: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    width: 20,
    height: 18,
  },
  selectorChevronBar: {
    width: 10,
    height: 2.2,
    borderRadius: 1.1,
    backgroundColor: palette.textFaint,
  },
  selectorChevronLeft: {
    transform: [{ rotate: '45deg' }],
    marginRight: -5,
  },
  selectorChevronRight: {
    transform: [{ rotate: '-45deg' }],
  },
  rowSeparator: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: 'rgba(255, 255, 255, 0.09)',
    marginLeft: 50,
  },
  switchTrack: {
    width: 51,
    height: 31,
    borderRadius: 15.5,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 2,
  },
  switchKnob: {
    width: 27,
    height: 27,
    borderRadius: 13.5,
    backgroundColor: '#FFFFFF',
    shadowColor: '#000000',
    shadowOpacity: 0.18,
    shadowRadius: 2,
    shadowOffset: { width: 0, height: 1 },
    elevation: 2,
  },
  });
}

const stylesDark = createStyles(palette);
const stylesLight = createStyles(paletteLight);
