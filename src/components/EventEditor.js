import React, { useEffect, useRef, useState } from 'react';
import {
  Animated,
  Dimensions,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import useInstantPress from '../utils/useInstantPress';
import {
  blurAccessoryTarget,
  dismissKeyboardIfOpen,
  focusAccessoryTarget,
  syncAccessoryFromField,
} from '../utils/keyboardAccessoryStore';
import { KEYBOARD_DONE_ACCESSORY_ID } from './KeyboardDoneAccessory';
import { Ionicons } from '@expo/vector-icons';
import { BlurView } from 'expo-blur';
import { DEFAULT_EVENT_COLOR, palette, radius, spacing, paletteLight, useTheme } from '../theme';
import AccentGlossFill, { DangerGlossFill, GlossSheenFill } from './AccentGlossFill';
import {
  formatMinutes,
  formatTimeRange,
  timeToMinutes,
  todayISO,
} from '../utils/date';
import { readTimePresets, writeTimePresets } from '../data/localStore';
import ColorPicker from './ColorPicker';
import RingCheckmark from './RingCheckmark';
import QuickTimeToggle from './QuickTimeToggle';
import MonthCalendar from './MonthCalendar';
import { TimeWheelFields } from './TimeWheel';
import AccordionRow from './AccordionRow';
import useSwipeDismiss from '../hooks/useSwipeDismiss';
import { EXPAND_LAYOUT_SPRING, animateExpand } from '../utils/motion';
import { placeCursorAtEnd } from '../utils/textInputCursor';
import useKeyboardHeight, { scrollToFocusedInput } from '../hooks/useKeyboardHeight';

const DEFAULT_QUICK_TIMES = [
  { label: 'Morning', start: 9 * 60, end: 10 * 60 },
  { label: 'Lunch', start: 12 * 60, end: 13 * 60 },
  { label: 'Evening', start: 17 * 60, end: 19 * 60 },
];

const DAY_END = 24 * 60 - 1;

/**
 * Bottom sheet used for both creating and editing an event.
 */
export default function EventEditor({
  visible,
  initial,
  defaultDate,
  onClose,
  onSave,
  onDelete,
}) {
  const palette = useTheme();
  const styles = palette === paletteLight ? stylesLight : stylesDark;
  const isEditing = Boolean(initial && initial.id);
  const { panY, panHandlers } = useSwipeDismiss(onClose, visible);

  // Entrance: the sheet expands upward from below the bottom edge -
  // it starts a full window-height below its resting spot (completely
  // off-screen) and rises into place while gently scaling up from the
  // bottom edge, so it visibly grows out of the bottom of the screen.
  // Driven by the shared expand spring (layout flavour, since the
  // rise spans a full window height) - the same motion family as
  // the Schedule + FAB press that opens this sheet.
  const rise = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (!visible) return undefined;
    rise.setValue(0);
    const animation = animateExpand(rise, 1, {
      spring: EXPAND_LAYOUT_SPRING,
    });
    animation.start();
    return () => animation.stop();
  }, [visible, rise]);

  const [title, setTitle] = useState('');
  // Selected dates: normally one, but tapping/sliding on the calendar
  // can pick several - saving then creates the event on every picked
  // date at the same time.
  const [dates, setDates] = useState([todayISO()]);
  const [startMin, setStartMin] = useState(9 * 60);
  const [endMin, setEndMin] = useState(10 * 60);
  // sw181: Schedule alarm (third calendar-card accordion). Off by
  // default; when turned on it defaults to 15 minutes before the
  // event start unless the user has already spun the wheels.
  const [scheduleAlarmOn, setScheduleAlarmOn] = useState(false);
  const [scheduleAlarmMin, setScheduleAlarmMin] = useState(8 * 60 + 45);
  const scheduleAlarmTouchedRef = useRef(false);
  const [presets, setPresets] = useState(DEFAULT_QUICK_TIMES);
  // Preset currently being edited via the sliders (null = sliders edit
  // the event's own times). Entered via the pencil beside the big time.
  const [editingPresetIndex, setEditingPresetIndex] = useState(null);
  // Accordion: only one of Starts/Ends is expanded at a time, and
  // neither opens automatically — both stay closed until tapped.
  const [openTimeSection, setOpenTimeSection] = useState(null);
  // sw185: while a time wheel is being dragged, the sheet's
  // ScrollView stands still (like TimerPage's alarm editor).
  const [wheelActive, setWheelActive] = useState(false);
  const [color, setColor] = useState(DEFAULT_EVENT_COLOR);
  const [notes, setNotes] = useState('');
  const [error, setError] = useState('');
  const scrollRef = useRef(null);
  // sw182: live keyboard height — added to the ScrollView's
  // bottom padding below so Description (and any field) can
  // scroll clear of the keyboard, esp. on web where
  // KeyboardAvoidingView does not lift (behavior is iOS-only).
  const keyboardHeight = useKeyboardHeight();

  // Load the user's customised preset times once.
  useEffect(() => {
    let cancelled = false;
    readTimePresets(DEFAULT_QUICK_TIMES).then((loaded) => {
      if (!cancelled && Array.isArray(loaded) && loaded.length > 0) {
        setPresets(loaded);
      }
    });
    return () => {
      cancelled = true;
    };
  }, []);

  // Re-seed the form every time the sheet opens — synchronously
  // during render (React's adjust-state-during-render pattern), NOT
  // in an effect: an effect runs after the first paint, so the sheet
  // visibly flashed the previous session's values for a frame.
  const [wasVisible, setWasVisible] = useState(false);
  if (visible && !wasVisible) {
    setWasVisible(true);
    setTitle(initial?.title || '');
    setDates([initial?.date || defaultDate || todayISO()]);
    setStartMin(initial?.start ? timeToMinutes(initial.start) : 9 * 60);
    setEndMin(initial?.end ? timeToMinutes(initial.end) : 10 * 60);
    setScheduleAlarmOn(false);
    scheduleAlarmTouchedRef.current = false;
    setScheduleAlarmMin(
      Math.max(
        0,
        (initial?.start ? timeToMinutes(initial.start) : 9 * 60) - 15,
      ),
    );
    setEditingPresetIndex(null);
    setOpenTimeSection(null);
    setColor(initial?.color || DEFAULT_EVENT_COLOR);
    setNotes(initial?.notes || '');
    setError('');
  } else if (!visible && wasVisible) {
    setWasVisible(false);
  }

  const changeStart = (value) => {
    setStartMin(value);
    if (endMin <= value) setEndMin(Math.min(value + 30, DAY_END));
  };

  const changeEnd = (value) => {
    setEndMin(value);
    if (value <= startMin) setStartMin(Math.max(0, value - 30));
  };

  // Slider values: while a preset is being edited they show that
  // preset's times, otherwise the event's own times.
  const editingPreset =
    editingPresetIndex !== null ? presets[editingPresetIndex] : null;
  const sliderStart = editingPreset ? editingPreset.start : startMin;
  const sliderEnd = editingPreset ? editingPreset.end : endMin;

  // The quick-time pill always parks somewhere: on the preset that
  // matches the current times, or (after the wheels are moved to
  // custom times) on the nearest preset — it never disappears.
  const matchedPresetIndex = presets.findIndex(
    (preset) => sliderStart === preset.start && sliderEnd === preset.end,
  );
  const nearestPresetIndex =
    matchedPresetIndex >= 0
      ? matchedPresetIndex
      : presets.reduce((best, preset, index) => {
          const dist = (preset) =>
            Math.abs(preset.start - sliderStart) +
            Math.abs(preset.end - sliderEnd);
          return index === 0 || dist(preset) < dist(presets[best]) ? index : best;
        }, 0);
  const quickActiveIndex =
    editingPresetIndex !== null ? editingPresetIndex : nearestPresetIndex;

  const applyPresetTimes = (index, nextStart, nextEnd) => {
    let s = nextStart;
    let e = nextEnd;
    if (e <= s) e = Math.min(s + 30, DAY_END);
    if (e <= s) s = Math.max(0, e - 30);
    const next = presets.map((preset, i) =>
      i === index ? { ...preset, start: s, end: e } : preset,
    );
    setPresets(next);
    writeTimePresets(next);
  };

  const handleSliderStart = (value) => {
    if (editingPresetIndex !== null && presets[editingPresetIndex]) {
      applyPresetTimes(editingPresetIndex, value, presets[editingPresetIndex].end);
    } else {
      changeStart(value);
    }
  };

  const handleSliderEnd = (value) => {
    if (editingPresetIndex !== null && presets[editingPresetIndex]) {
      applyPresetTimes(editingPresetIndex, presets[editingPresetIndex].start, value);
    } else {
      changeEnd(value);
    }
  };

  // Pencil beside the big time: enter preset-edit mode (starting from
  // whichever preset matches the current times, else the first), or
  // leave it and apply the edited preset to this event.
  // Close/pencil icon buttons fire on press-in (no release delay).
  const closePress = useInstantPress(onClose);

  const togglePresetEditing = () => {
    if (editingPresetIndex !== null) {
      const preset = presets[editingPresetIndex];
      if (preset) {
        setStartMin(preset.start);
        setEndMin(preset.end);
      }
      setEditingPresetIndex(null);
      return;
    }
    const match = presets.findIndex(
      (preset) => startMin === preset.start && endMin === preset.end,
    );
    setEditingPresetIndex(match >= 0 ? match : 0);
  };
  const pencilPress = useInstantPress(togglePresetEditing);

  const toggleTimeSection = (section) => {
    setOpenTimeSection((prev) => (prev === section ? null : section));
  };

  // sw181: Schedule alarm wheel + on/off. Turning the alarm on (or
  // opening its section untouched) defaults the time to 15 minutes
  // before the current start; once the user spins the wheels the
  // chosen time is kept.
  const changeScheduleAlarmMin = (value) => {
    scheduleAlarmTouchedRef.current = true;
    setScheduleAlarmMin(value);
  };

  const toggleScheduleAlarm = () => {
    if (!scheduleAlarmOn && !scheduleAlarmTouchedRef.current) {
      setScheduleAlarmMin(Math.max(0, sliderStart - 15));
    }
    setScheduleAlarmOn((prev) => !prev);
  };

  const handleToggleAlarmSection = () => {
    const opening = openTimeSection !== 'alarm';
    if (opening && !scheduleAlarmOn && !scheduleAlarmTouchedRef.current) {
      setScheduleAlarmMin(Math.max(0, sliderStart - 15));
    }
    toggleTimeSection('alarm');
  };

  const handleSelectPreset = (preset) => {
    const index = presets.findIndex((p) => p.label === preset.label);
    if (editingPresetIndex !== null) {
      // In edit mode the chips choose which preset the sliders edit.
      if (index >= 0) setEditingPresetIndex(index);
      return;
    }
    setStartMin(preset.start);
    setEndMin(preset.end);
  };


  const sortedDates = [...dates].sort();

  const handleSave = async () => {
    if (!title.trim()) {
      setError('Give your event a title first.');
      scrollRef.current?.scrollToEnd({ animated: true });
      return;
    }
    const effectiveStart = editingPreset ? editingPreset.start : startMin;
    const effectiveEnd = editingPreset ? editingPreset.end : endMin;
    if (effectiveEnd <= effectiveStart) {
      setError('The end time needs to be after the start time.');
      return;
    }
    if (sortedDates.length === 0) {
      setError('Pick at least one date first.');
      return;
    }
    // One event per selected date, all at the same time. When editing,
    // the event's own date keeps its id (an update); any extra dates
    // become fresh copies. All copies of a multi-date save share one
    // groupId so deleting any copy deletes the whole group.
    const groupId =
      initial?.groupId ||
      (sortedDates.length > 1
        ? `g-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
        : undefined);
    for (const d of sortedDates) {
      await onSave({
        id: isEditing && initial && d === initial.date ? initial.id : undefined,
        title: title.trim(),
        date: d,
        startMin: effectiveStart,
        endMin: effectiveEnd,
        color,
        notes: notes.trim(),
        groupId,
        scheduleAlarmOn,
        scheduleAlarmMin,
      });
    }
  };

  const handleDelete = () => {
    if (!isEditing) return;
    onDelete(initial);
  };

  return (
    <Modal
      visible={visible}
      animationType="none"
      transparent
      statusBarTranslucent
      onRequestClose={onClose}
    >
      <View style={styles.backdropWrap}>
        <Pressable
          style={styles.backdrop}
          onPress={() => {
            if (!dismissKeyboardIfOpen()) onClose();
          }}
        />
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          style={styles.sheetWrap}
          pointerEvents="box-none"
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
                      rise.interpolate({
                        inputRange: [0, 1],
                        outputRange: [
                          Dimensions.get('window').height,
                          0,
                        ],
                      }),
                    ),
                  },
                  {
                    scale: rise.interpolate({
                      inputRange: [0, 1],
                      outputRange: [0.94, 1],
                    }),
                  },
                ],
                opacity: rise.interpolate({
                  inputRange: [0, 0.35, 1],
                  outputRange: [0, 1, 1],
                }),
                transformOrigin: '50% 100%',
              },
            ]}
          >
          <View
            style={styles.sheet}
          >
            <BlurView intensity={55} tint="dark" style={styles.sheetBlur} pointerEvents="none" />
            <View {...panHandlers} style={styles.handleWrap}>
              <View style={styles.handle} />
            </View>

            <View style={styles.header}>
              <View style={{ flex: 1 }} />
              <Pressable
                {...closePress}
                hitSlop={10}
                accessibilityRole="button"
                accessibilityLabel="Close editor"
                style={({ pressed }) => [
                  styles.iconButton,
                  pressed && styles.iconButtonPressed,
                ]}
              >
                <GlossSheenFill />
                <Ionicons name="close" size={25} color={palette.text} />
              </Pressable>
            </View>

            <ScrollView
              ref={scrollRef}
              style={styles.scroll}
              contentContainerStyle={[
                styles.scrollContent,
                { paddingBottom: spacing.lg + keyboardHeight },
              ]}
              keyboardShouldPersistTaps="handled"
              scrollEnabled={!wheelActive}
              decelerationRate="normal"
              showsVerticalScrollIndicator
              indicatorStyle="white"
            >
              <View
                style={[
                  styles.fieldContainer,
                  error ? styles.fieldContainerError : null,
                ]}
              >
                <Text style={styles.fieldLabel}>Title</Text>
                <TextInput keyboardAppearance="dark" inputAccessoryViewID={KEYBOARD_DONE_ACCESSORY_ID}
                  value={title}
                  onChangeText={(text) => {
                    setTitle(text);
                    if (error) setError('');
                    syncAccessoryFromField(text);
                  }}
                  onFocus={(event) => {
                    placeCursorAtEnd(event, title);
                    scrollToFocusedInput(scrollRef, event, 'start');
                    focusAccessoryTarget(
                      (text) => {
                        setTitle(text);
                        setError('');
                      },
                      title,
                      80,
                    );
                  }}
                  onBlur={blurAccessoryTarget}
                  style={styles.fieldInput}
                  accessibilityLabel="Title"
                  returnKeyType="next"
                  maxLength={80}
                />
              </View>

              <View style={styles.calendarCard}>
                <MonthCalendar bare values={dates} onChange={setDates} />
                <AccordionRow
                  flat
                  title="Starts"
                  valueLabel={formatMinutes(sliderStart)}
                  open={openTimeSection === 'start'}
                  onToggle={() => toggleTimeSection('start')}
                >
                  <TimeWheelFields
                    value={sliderStart}
                    onChange={handleSliderStart}
                    onInteractionChange={setWheelActive}
                  />
                </AccordionRow>
                <AccordionRow
                  flat
                  title="Ends"
                  valueLabel={formatMinutes(sliderEnd)}
                  open={openTimeSection === 'end'}
                  onToggle={() => toggleTimeSection('end')}
                >
                  <TimeWheelFields
                    value={sliderEnd}
                    onChange={handleSliderEnd}
                    onInteractionChange={setWheelActive}
                  />
                </AccordionRow>
                <AccordionRow
                  flat
                  title="Schedule alarm"
                  valueLabel={
                    scheduleAlarmOn || openTimeSection === 'alarm'
                      ? formatMinutes(scheduleAlarmMin)
                      : 'Off'
                  }
                  open={openTimeSection === 'alarm'}
                  onToggle={handleToggleAlarmSection}
                >
                  <View style={styles.scheduleAlarmControls}>
                    <Text style={styles.scheduleAlarmToggleLabel}>
                      Schedule alarm
                    </Text>
                    <Pressable
                      onPress={toggleScheduleAlarm}
                      accessibilityRole="switch"
                      accessibilityState={{ checked: scheduleAlarmOn }}
                      accessibilityLabel="Schedule alarm"
                      style={({ pressed }) => [
                        styles.scheduleAlarmToggleBtn,
                        scheduleAlarmOn && styles.scheduleAlarmToggleBtnOn,
                        pressed && styles.scheduleAlarmToggleBtnPressed,
                      ]}
                    >
                      <Text
                        style={[
                          styles.scheduleAlarmToggleText,
                          scheduleAlarmOn && styles.scheduleAlarmToggleTextOn,
                        ]}
                      >
                        {scheduleAlarmOn ? 'On' : 'Off'}
                      </Text>
                    </Pressable>
                  </View>
                  <TimeWheelFields
                    value={scheduleAlarmMin}
                    onChange={changeScheduleAlarmMin}
                    onInteractionChange={setWheelActive}
                  />
                </AccordionRow>
              </View>

              <QuickTimeToggle
                options={presets}
                activeIndex={quickActiveIndex}
                onSelect={handleSelectPreset}
              />

              <View style={styles.summaryRow}>
                <Text style={styles.summaryText}>
                  {formatTimeRange(sliderStart, sliderEnd)}
                </Text>
                <Pressable
                  {...pencilPress}
                  hitSlop={10}
                  accessibilityRole="button"
                  accessibilityLabel={
                    editingPresetIndex !== null
                      ? 'Done editing preset time'
                      : 'Change preset time'
                  }
                  style={({ pressed }) => [
                    styles.pencilButton,
                    pressed && styles.pencilButtonPressed,
                  ]}
                >
                  <Ionicons
                    name={editingPresetIndex !== null ? 'checkmark' : 'pencil-outline'}
                    size={18}
                    color={palette.text}
                  />
                </Pressable>
              </View>
              <Text style={styles.label}>Color</Text>
              <ColorPicker value={color} onChange={setColor} />

              <View style={[styles.fieldContainer, styles.fieldContainerSpaced]}>
                <Text style={styles.fieldLabel}>Description (optional)</Text>
                <TextInput keyboardAppearance="dark" inputAccessoryViewID={KEYBOARD_DONE_ACCESSORY_ID}
                  value={notes}
                  onChangeText={(text) => {
                    setNotes(text);
                    syncAccessoryFromField(text);
                  }}
                  onFocus={(event) => {
                    placeCursorAtEnd(event, notes);
                    scrollToFocusedInput(scrollRef, event, 'end');
                    focusAccessoryTarget(setNotes, notes, 200);
                  }}
                  onBlur={blurAccessoryTarget}
                  style={[styles.fieldInput, styles.notesInput]}
                  accessibilityLabel="Description (optional)"
                  multiline
                  maxLength={200}
                />
              </View>

              {error ? (
                <View style={styles.errorRow}>
                  <Ionicons
                    name="alert-circle-outline"
                    size={14}
                    color={palette.danger}
                  />
                  <Text style={styles.errorText}>{error}</Text>
                </View>
              ) : null}

              {isEditing ? (
                <Pressable
                  onPress={handleDelete}
                  accessibilityRole="button"
                  accessibilityLabel="Delete event"
                  style={({ pressed }) => [
                    styles.deleteButton,
                    pressed && styles.deleteButtonPressed,
                  ]}
                >
                  <DangerGlossFill />
                  <Ionicons
                    name="trash-outline"
                    size={16}
                    color="#FFFFFF"
                  />
                  <Text style={styles.deleteButtonText}>Delete event</Text>
                </Pressable>
              ) : null}
            </ScrollView>

            <View style={styles.footer}>
              <Pressable
                onPress={onClose}
                accessibilityRole="button"
                accessibilityLabel="Cancel"
                style={({ pressed }) => [
                  styles.secondaryButton,
                  pressed && styles.secondaryButtonPressed,
                ]}
              >
                <Text style={styles.secondaryButtonText}>Cancel</Text>
              </Pressable>
              <Pressable
                onPress={handleSave}
                accessibilityRole="button"
                accessibilityLabel="Save event"
                style={({ pressed }) => [
                  styles.primaryButton,
                  pressed && styles.primaryButtonPressed,
                ]}
              >
                <AccentGlossFill />
                <RingCheckmark
                  mode="play"
                  play={visible}
                  duration={220}
                  size={24}
                  checkSize={16}
                  ringColor={palette.onAccent}
                  checkColor={palette.onAccent}
                />
                <Text style={styles.primaryButtonText}>
                  {isEditing
                    ? 'Save changes'
                    : dates.length > 1
                      ? `Add to ${dates.length} dates`
                      : 'Add event'}
                </Text>
              </Pressable>
            </View>
          </View>
          </Animated.View>
        </KeyboardAvoidingView>
      </View>
    </Modal>
  );
}

function createStyles(palette) {
  return StyleSheet.create({
  backdropWrap: {
    flex: 1,
  },
  // Backdrop layer behind the sheet (not wrapped around it): a
  // Pressable ancestor of the sheet content could claim a press
  // when an inner drag (e.g. sliding across calendar dates)
  // ended, closing the editor mid-gesture. As a sibling layer it
  // only receives touches that land outside the sheet.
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
    // Solid base under the BlurView so the sheet's first frame is
    // never transparent/sharp before the blur snapshot lands.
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
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: spacing.xl,
    marginBottom: spacing.md,
  },
  iconButton: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: palette.glass,
    overflow: 'hidden',
  },
  iconButtonPressed: {
    backgroundColor: palette.glassStrong,
  },
  scroll: {
    flexGrow: 0,
    flexShrink: 1,
    minHeight: 0,
  },
  scrollContent: {
    paddingHorizontal: spacing.xl,
    paddingBottom: spacing.lg,
  },
  label: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.6,
    textTransform: 'uppercase',
    color: palette.text,
    marginTop: spacing.lg,
    marginBottom: spacing.sm,
  },
  // Title/Description: the label lives inside the field container,
  // above the input text (not floating outside it).
  fieldContainer: {
    borderRadius: radius.md,
    backgroundColor: palette.surface2,
    paddingHorizontal: spacing.md,
    paddingTop: spacing.sm,
    paddingBottom: spacing.xs,
    marginTop: spacing.lg,
  },
  fieldContainerSpaced: {
    marginTop: spacing.md,
  },
  fieldContainerError: {
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: palette.danger,
  },
  fieldLabel: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.6,
    textTransform: 'uppercase',
    color: palette.textFaint,
  },
  fieldInput: {
    paddingVertical: 4,
    fontSize: 15,
    color: palette.text,
    userSelect: 'auto',
  },
  notesInput: {
    minHeight: 56,
    textAlignVertical: 'top',
  },
  // Calendar + Starts + Ends joined into ONE card box with no
  // dividing lines (the calendar and accordion rows render flat
  // inside it, stacked directly).
  calendarCard: {
    borderRadius: radius.lg,
    backgroundColor: palette.bgElevated,
    overflow: 'hidden',
    marginTop: spacing.lg,
  },
  // sw181: Schedule alarm on/off pill above its wheels.
  scheduleAlarmControls: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.md,
    paddingHorizontal: spacing.sm,
    marginBottom: spacing.sm,
  },
  scheduleAlarmToggleLabel: {
    fontSize: 15,
    fontWeight: '600',
    color: palette.text,
  },
  scheduleAlarmToggleBtn: {
    borderRadius: 20,
    paddingHorizontal: 18,
    paddingVertical: 8,
    backgroundColor: palette.surface3,
    overflow: 'hidden',
  },
  scheduleAlarmToggleBtnOn: {
    backgroundColor: palette.accent,
  },
  scheduleAlarmToggleBtnPressed: {
    opacity: 0.8,
  },
  scheduleAlarmToggleText: {
    fontSize: 14,
    fontWeight: '700',
    color: palette.text,
  },
  scheduleAlarmToggleTextOn: {
    color: palette.onAccent,
  },
  summaryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    marginTop: spacing.lg,
  },
  summaryText: {
    flex: 1,
    fontSize: 26,
    fontWeight: '800',
    letterSpacing: 0.2,
    color: palette.text,
  },
  pencilButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: palette.surface3,
  },
  pencilButtonPressed: {
    backgroundColor: palette.accent,
  },
  errorRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: spacing.lg,
    padding: spacing.md,
    borderRadius: radius.md,
    backgroundColor: palette.dangerSoft,
  },
  errorText: {
    flex: 1,
    fontSize: 13,
    fontWeight: '600',
    color: palette.danger,
  },
  deleteButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    marginTop: spacing.xl,
    paddingVertical: 16,
    borderRadius: radius.md,
    overflow: 'hidden',
  },
  deleteButtonPressed: {
    opacity: 0.75,
  },
  deleteButtonText: {
    fontSize: 16,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  footer: {
    flexDirection: 'row',
    gap: spacing.md,
    paddingHorizontal: spacing.xl,
    paddingTop: spacing.md,
    paddingBottom: spacing.xl,
    backgroundColor: palette.sheetGlassSoft,
  },
  secondaryButton: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 16,
    borderRadius: radius.md,
    backgroundColor: palette.glass,
    overflow: 'hidden',
  },
  secondaryButtonPressed: {
    backgroundColor: palette.glassStrong,
  },
  secondaryButtonText: {
    fontSize: 15,
    fontWeight: '700',
    color: palette.text,
  },
  primaryButton: {
    flex: 1.6,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 16,
    borderRadius: radius.md,
    // Blue gloss fill is the AccentGlossFill child (like the + FAB).
    overflow: 'hidden',
  },
  primaryButtonPressed: {
    opacity: 0.88,
  },
  primaryButtonText: {
    fontSize: 15,
    fontWeight: '700',
    color: palette.onAccent,
  },
  });
}

const stylesDark = createStyles(palette);
const stylesLight = createStyles(paletteLight);
