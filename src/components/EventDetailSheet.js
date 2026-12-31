import React, { useState } from 'react';
import {
  Animated,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { BlurView } from 'expo-blur';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  DEFAULT_EVENT_COLOR,
  EVENT_COLORS,
  palette,
  radius,
  spacing,
  paletteLight,
  useTheme,
} from '../theme';
import { formatMinutes, formatTimeRange, timeToMinutes } from '../utils/date';
import useInstantPress from '../utils/useInstantPress';
import useSwipeDismiss from '../hooks/useSwipeDismiss';
import useRecentColors from '../hooks/useRecentColors';
import AccordionRow from './AccordionRow';
import { TimeWheelFields } from './TimeWheel';

const DAY_END = 24 * 60 - 1;

/**
 * sw193: quick event edit sheet, opened from the pencil button on
 * an event card (tapping the card itself still opens the full
 * EventEditor). Compact time + colour editing only:
 *
 * - The big time-range header updates live as either wheel moves;
 *   Starts/Ends are the same collapsible drum-wheel accordions as
 *   EventEditor (shared TimeWheelFields — 5-minute steps
 *   00/05/.../55, 1-12 hours, AM/PM, single selection pill), only
 *   one open at a time. Moving Starts to/past Ends bumps Ends
 *   forward 30 minutes (and vice versa), mirroring EventEditor.
 * - Colour uses the same flat preset swatches as the redesigned
 *   ColorPicker: solid 30pt circles with a 2px white outer ring
 *   (padding 3) when selected — no gloss, no inner checkmark.
 *   A custom hex already on the event is preserved untouched if
 *   no preset is tapped.
 * - The top-right ✓ saves start/end/colour (full payload — the
 *   repository sanitizes whole event rows, so title/date/notes
 *   pass through unchanged). Mounted keyed by event id from App,
 *   so the local drafts re-seed on every open.
 */
export default function EventDetailSheet({ visible, event, onClose, onSave }) {
  const palette = useTheme();
  const styles = palette === paletteLight ? stylesLight : stylesDark;
  const insets = useSafeAreaInsets();
  const { panY, panHandlers, enter } = useSwipeDismiss(onClose, visible);
  const { record } = useRecentColors();

  const [startMin, setStartMin] = useState(() => timeToMinutes(event?.start));
  const [endMin, setEndMin] = useState(() => timeToMinutes(event?.end));
  const [color, setColor] = useState(() => event?.color || DEFAULT_EVENT_COLOR);
  const [openSection, setOpenSection] = useState(null);
  // Sheet scroll stands still while a drum wheel is being dragged
  // (same pause as EventEditor's wheelActive).
  const [wheelActive, setWheelActive] = useState(false);

  const toggleSection = (section) => {
    setOpenSection((prev) => (prev === section ? null : section));
  };

  const handleStartChange = (value) => {
    setStartMin(value);
    if (endMin <= value) setEndMin(Math.min(value + 30, DAY_END));
  };

  const handleEndChange = (value) => {
    setEndMin(value);
    if (value <= startMin) setStartMin(Math.max(0, value - 30));
  };

  const handlePreset = (preset) => {
    record(preset.key, { immediate: true });
    setColor(preset.key);
  };

  const handleSave = async () => {
    if (!event) return;
    const saved = await onSave({
      id: event.id,
      title: event.title || '',
      date: event.date,
      startMin,
      endMin,
      color,
      notes: event.notes || '',
      groupId: event.groupId,
    });
    if (saved !== false) onClose();
  };
  const savePress = useInstantPress(handleSave);

  return (
    <Modal
      visible={visible}
      animationType="slide"
      transparent
      statusBarTranslucent
      onRequestClose={onClose}
    >
      <View style={styles.backdropWrap}>
        <Pressable style={styles.backdrop} onPress={onClose} />
        <View
          style={[styles.sheetWrap, { paddingBottom: insets.bottom }]}
          pointerEvents="box-none"
        >
          <Animated.View
            pointerEvents="box-none"
            style={[
              styles.sheetAnimated,
              {
                transform: [
                  { translateY: panY },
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
                transformOrigin: '50% 100%',
              },
            ]}
          >
            <View style={styles.sheet}>
              <BlurView intensity={55} tint="dark" style={styles.sheetBlur} pointerEvents="none" />
              <View {...panHandlers} style={styles.handleWrap}>
                <View style={styles.handle} />
              </View>

              <ScrollView
                bounces={false}
                showsVerticalScrollIndicator={false}
                scrollEnabled={!wheelActive}
                contentContainerStyle={styles.scrollContent}
              >
                <View style={styles.headerRow}>
                  <View style={styles.headerText}>
                    {event?.title ? (
                      <Text style={styles.title} numberOfLines={1}>
                        {event.title}
                      </Text>
                    ) : null}
                    <Text style={styles.timeRange}>
                      {formatTimeRange(startMin, endMin)}
                    </Text>
                  </View>
                  <Pressable
                    {...savePress}
                    hitSlop={8}
                    accessibilityRole="button"
                    accessibilityLabel="Save time and color"
                    style={({ pressed }) => [
                      styles.saveButton,
                      pressed && styles.saveButtonPressed,
                    ]}
                  >
                    <Ionicons name="checkmark" size={22} color={palette.onAccent} />
                  </Pressable>
                </View>

                <View style={styles.timeCard}>
                  <AccordionRow
                    flat
                    title="Starts"
                    valueLabel={formatMinutes(startMin)}
                    open={openSection === 'start'}
                    onToggle={() => toggleSection('start')}
                  >
                    <TimeWheelFields
                      value={startMin}
                      onChange={handleStartChange}
                      onInteractionChange={setWheelActive}
                    />
                  </AccordionRow>
                  <AccordionRow
                    flat
                    title="Ends"
                    valueLabel={formatMinutes(endMin)}
                    open={openSection === 'end'}
                    onToggle={() => toggleSection('end')}
                  >
                    <TimeWheelFields
                      value={endMin}
                      onChange={handleEndChange}
                      onInteractionChange={setWheelActive}
                    />
                  </AccordionRow>
                </View>

                <Text style={styles.colorLabel}>Color</Text>
                <View style={styles.swatchRow}>
                  {EVENT_COLORS.map((preset) => {
                    const selected = preset.key === color;
                    return (
                      <Pressable
                        key={preset.key}
                        onPress={() => handlePreset(preset)}
                        accessibilityRole="button"
                        accessibilityLabel={`${preset.label} color`}
                        accessibilityState={{ selected }}
                        hitSlop={6}
                        style={({ pressed }) => [
                          styles.swatch,
                          selected && styles.swatchSelected,
                          pressed && styles.swatchPressed,
                        ]}
                      >
                        <View style={[styles.swatchInner, { backgroundColor: preset.hex }]} />
                      </Pressable>
                    );
                  })}
                </View>
              </ScrollView>
            </View>
          </Animated.View>
        </View>
      </View>
    </Modal>
  );
}

function createStyles(palette) {
  return StyleSheet.create({
  backdropWrap: {
    flex: 1,
  },
  // Sibling backdrop layer (EventEditor pattern): only touches
  // that land outside the sheet dismiss it.
  backdrop: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: 'rgba(0, 0, 0, 0.55)',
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
    maxHeight: '100%',
    flexShrink: 1,
    borderTopLeftRadius: radius.xl,
    borderTopRightRadius: radius.xl,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: palette.separator,
    backgroundColor: palette.material,
    paddingTop: spacing.sm,
  },
  sheetAnimated: {
    width: '100%',
    maxWidth: 640,
    maxHeight: '92%',
    flexShrink: 1,
  },
  handleWrap: {
    alignItems: 'center',
    paddingVertical: spacing.sm,
  },
  handle: {
    alignSelf: 'center',
    width: 42,
    height: 4,
    borderRadius: 2,
    backgroundColor: palette.separator,
    marginBottom: spacing.md,
  },
  scrollContent: {
    paddingHorizontal: spacing.lg,
    paddingBottom: spacing.lg,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  headerText: {
    flex: 1,
    minWidth: 0,
  },
  title: {
    fontSize: 15,
    fontWeight: '600',
    color: palette.textDim,
  },
  // Same treatment as EventEditor's summary time (sw189-weight).
  timeRange: {
    fontSize: 26,
    fontWeight: '600',
    letterSpacing: 0.2,
    color: palette.text,
    marginTop: 2,
  },
  saveButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: palette.accent,
  },
  saveButtonPressed: {
    opacity: 0.85,
  },
  // Like EventEditor's calendarCard: flat accordion rows stacked
  // directly inside one elevated card.
  timeCard: {
    borderRadius: radius.lg,
    backgroundColor: palette.bgElevated,
    overflow: 'hidden',
    marginTop: spacing.lg,
  },
  colorLabel: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.6,
    textTransform: 'uppercase',
    color: palette.text,
    marginTop: spacing.lg,
    marginBottom: spacing.sm,
  },
  swatchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
  // sw192 flat swatches: solid 30pt circle inside a padded wrapper
  // whose 2px white border (transparent when unselected) rings the
  // selection without shifting the row.
  swatch: {
    padding: 3,
    borderWidth: 2,
    borderColor: 'transparent',
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  swatchSelected: {
    borderColor: '#FFFFFF',
  },
  swatchInner: {
    width: 30,
    height: 30,
    borderRadius: 15,
    overflow: 'hidden',
  },
  swatchPressed: {
    transform: [{ scale: 0.92 }],
  },
  });
}

const stylesDark = createStyles(palette);
const stylesLight = createStyles(paletteLight);
