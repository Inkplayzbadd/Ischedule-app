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
      <Animated.View
        style={[
          styles.switchKnob,
          {
            transform: [
              {
                translateX: anim.interpolate({
                  inputRange: [0, 1],
                  outputRange: [2, 22],
                }),
              },
            ],
          },
        ]}
      />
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
  const chevronAnim = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    animateExpand(chevronAnim, open ? 1 : 0).start();
  }, [open, chevronAnim]);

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
        <Animated.View
          style={{
            transform: [
              {
                rotate: chevronAnim.interpolate({
                  inputRange: [0, 1],
                  outputRange: ['0deg', '180deg'],
                }),
              },
            ],
          }}
        >
          <Ionicons name="chevron-down" size={17} color={palette.textFaint} />
        </Animated.View>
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
 * page on the left of the carousel (Schedule on the right). Picking
 * a different option only stages it - a dark-blue "Apply changes"
 * label appears beside the selector, and pressing it commits the
 * choice (persisted + layout swapped immediately) and closes.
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
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const [rendered, setRendered] = useState(false);
  const [startingOpen, setStartingOpen] = useState(false);
  const [startingAnchor, setStartingAnchor] = useState(null);
  // Staged starting-screen choice: picking an option in the popover
  // only moves this; it commits (and persists) on "Apply changes".
  const [pendingView, setPendingView] = useState(startView);
  const startingTriggerRef = useRef(null);
  // Cached trigger rect (kept fresh on layout once the morph lands)
  // so the Starting screen popover opens on the press itself
  // instead of waiting for a measureInWindow round-trip, which
  // reads as input delay on iOS.
  const startingAnchorRef = useRef(null);
  const morphDoneRef = useRef(false);
  const chevronAnim = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    animateExpand(chevronAnim, startingOpen ? 1 : 0).start();
  }, [startingOpen, chevronAnim]);

  useEffect(() => {
    if (!visible) return;
    closingRef.current = false;
    morphDoneRef.current = false;
    // Fresh staging each time the sheet opens: any unapplied pick
    // from last time is discarded.
    setPendingView(startView);
    setRendered(true);
    progress.setValue(0);
    dragY.setValue(0);
    // Shared expand spring (layout flavour: the morph rect spans
    // the whole window, so it glides in without overshooting).
    animateExpand(progress, 1, {
      spring: EXPAND_LAYOUT_SPRING,
      useNativeDriver: false,
    }).start(({ finished }) => {
      if (!finished) return;
      morphDoneRef.current = true;
      // The trigger has landed in its resting spot — cache its
      // window rect now so the next tap opens instantly.
      startingTriggerRef.current?.measureInWindow?.((px, py, w, h) => {
        if (w > 0 && h > 0) {
          startingAnchorRef.current = { x: px, y: py, width: w, height: h };
        }
      });
    });
  }, [visible, progress]);

  const handleClose = useCallback(() => {
    if (closingRef.current) return;
    closingRef.current = true;
    dragY.setValue(0);
    Animated.timing(progress, {
      toValue: 0,
      duration: 260,
      easing: Easing.inOut(Easing.cubic),
      useNativeDriver: false,
    }).start(({ finished }) => {
      if (finished) {
        setRendered(false);
        onCloseRef.current();
      }
    });
  }, [progress]);
  const closePress = useInstantPress(handleClose);

  const hasPendingChange = pendingView !== startView;
  const handleApplyChanges = () => {
    if (pendingView === startView) return;
    // Commit now: App persists the choice, swaps the carousel
    // layout immediately (Tasks left / Schedule right, or back)
    // and lands on the chosen page as this sheet closes.
    onSelect(pendingView);
    handleClose();
  };
  const applyPress = useInstantPress(handleApplyChanges);

  const toggleStarting = () => {
    if (startingOpen) {
      setStartingOpen(false);
      return;
    }
    // Open on the press itself from the layout-cached rect, then
    // refine it when measureInWindow answers — waiting only on the
    // measurement left this container feeling delayed on iOS.
    if (startingAnchorRef.current) {
      setStartingAnchor(startingAnchorRef.current);
    }
    setStartingOpen(true);
    startingTriggerRef.current?.measureInWindow?.((px, py, w, h) => {
      if (w > 0 && h > 0) {
        const rect = { x: px, y: py, width: w, height: h };
        startingAnchorRef.current = rect;
        setStartingAnchor(rect);
      }
    });
  };
  // The Starting screen container is a dedicated selector button:
  // fire on press-in like the other icon buttons, no release wait.
  const startingPress = useInstantPress(toggleStarting);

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
  const currentOption = OPTIONS.find((o) => o.key === pendingView) || OPTIONS[0];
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
            <Ionicons name="close" size={25} color={palette.textDim} />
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

        <Text style={styles.label}>Starting screen</Text>
        <View style={styles.startingRow}>
        <View style={styles.optionsCard}>
          <Pressable
            ref={startingTriggerRef}
            {...startingPress}
            onLayout={() => {
              if (!morphDoneRef.current) return;
              startingTriggerRef.current?.measureInWindow?.(
                (px, py, w, h) => {
                  if (w > 0 && h > 0) {
                    startingAnchorRef.current = {
                      x: px,
                      y: py,
                      width: w,
                      height: h,
                    };
                  }
                },
              );
            }}
            accessibilityRole="button"
            accessibilityLabel={`Starting screen: ${currentOption.label}`}
            accessibilityState={{ expanded: startingOpen }}
            style={({ pressed }) => [
              styles.optionRow,
              pressed && styles.optionRowPressed,
            ]}
          >
            <Ionicons
              name={currentOption.icon}
              size={26}
              color={palette.text}
            />
            <Text style={[styles.optionText, styles.optionTextSelected]}>
              {currentOption.label}
            </Text>
            <Animated.View
              style={{
                transform: [
                  {
                    rotate: chevronAnim.interpolate({
                      inputRange: [0, 1],
                      outputRange: ['0deg', '180deg'],
                    }),
                  },
                ],
              }}
            >
              <Ionicons name="chevron-down" size={24} color={palette.textFaint} />
            </Animated.View>
          </Pressable>
        </View>
        {hasPendingChange ? (
          <Pressable
            {...applyPress}
            hitSlop={10}
            accessibilityRole="button"
            accessibilityLabel="Apply changes"
          >
            <Text style={styles.applyChangesText}>Apply changes</Text>
          </Pressable>
        ) : null}
        </View>
        </ScrollView>
        <AnchoredPopover
          open={startingOpen}
          anchorRect={startingAnchor}
          onClose={() => setStartingOpen(false)}
          width={MENU_POPOVER.width}
          borderRadius={MENU_POPOVER.borderRadius}
          contentStyle={styles.popContent}
          solid
          arrowOffset={16}
        >
          {OPTIONS.map((option) => {
            const selected = pendingView === option.key;
            return (
              <Pressable
                key={option.key}
                onPress={() => {
                  // Stage only - "Apply changes" beside the selector
                  // commits it (and swaps the layout) for real.
                  setPendingView(option.key);
                  setStartingOpen(false);
                }}
                accessibilityRole="button"
                accessibilityLabel={`Open on ${option.label}`}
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
    backgroundColor: palette.glass,
    overflow: 'hidden',
  },
  closeButtonPressed: {
    backgroundColor: palette.glassStrong,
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
  optionsCard: {
    alignSelf: 'flex-start',
    borderRadius: radius.lg,
    backgroundColor: palette.surface2,
    overflow: 'hidden',
  },
  // Selector container with the (pending only) "Apply changes"
  // label beside it.
  startingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  applyChangesText: {
    color: palette.accent,
    fontSize: 15,
    fontWeight: '700',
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
  rowSeparator: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: 'rgba(255, 255, 255, 0.09)',
    marginLeft: 50,
  },
  switchTrack: {
    width: 51,
    height: 31,
    borderRadius: 15.5,
  },
  switchKnob: {
    position: 'absolute',
    left: 0,
    top: 2,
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
