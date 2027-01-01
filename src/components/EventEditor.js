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
import {
  blurAccessoryTarget,
  dismissKeyboardIfOpen,
  focusAccessoryTarget,
  syncAccessoryFromField,
} from '../utils/keyboardAccessoryStore';
import { KEYBOARD_DONE_ACCESSORY_ID } from './KeyboardDoneAccessory';
import { Ionicons } from '@expo/vector-icons';
import { BlurView } from 'expo-blur';
import { palette, radius, spacing, paletteLight, useTheme } from '../theme';
import { DangerGlossFill } from './AccentGlossFill';
import {
  MONTHS_SHORT,
  formatMinutes,
  formatTimeRange,
  fromISODate,
  timeToMinutes,
  todayISO,
} from '../utils/date';
import ColorPicker from './ColorPicker';
import SheetHeader from './SheetHeader';
import MonthCalendar from './MonthCalendar';
import { TimeWheelFields } from './TimeWheel';
import AccordionRow from './AccordionRow';
import IosSwitch from './IosSwitch';
import useSwipeDismiss from '../hooks/useSwipeDismiss';
import { EXPAND_LAYOUT_SPRING, animateExpand } from '../utils/motion';
import { placeCursorAtEnd } from '../utils/textInputCursor';
import useKeyboardHeight, {
  scrollToFocusedInput,
  useSheetMaxHeight,
  MODAL_SCROLL_WEB_STYLE,
} from '../hooks/useKeyboardHeight';

const DAY_END = 24 * 60 - 1;

// sw190: the Schedule alarm wheel steps in 5 minutes, so its
// default time (start - 15) snaps to the nearest 5 as well —
// otherwise the header could show e.g. 8:47 while the wheel is
// centred on 45.
const snapToFiveMinutes = (mins) => Math.round(mins / 5) * 5;

// sw209: card-1 split summary date, reference-bar style
// ("May 28, 2026") for a single selected date.
const formatSummaryDate = (iso) => {
  const d = fromISODate(iso);
  return `${MONTHS_SHORT[d.getMonth()]} ${d.getDate()}, ${d.getFullYear()}`;
};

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
  // sw181/sw188: Schedule alarm (third calendar-card accordion). Off by
  // default; tapping its header toggles it on/off, and when turned on
  // it defaults to 15 minutes before the event start unless the user
  // has already spun the wheels.
  const [scheduleAlarmOn, setScheduleAlarmOn] = useState(false);
  const [scheduleAlarmMin, setScheduleAlarmMin] = useState(8 * 60 + 45);
  const scheduleAlarmTouchedRef = useRef(false);
  // Accordion: only one of Starts/Ends is expanded at a time, and
  // neither opens automatically — both stay closed until tapped.
  const [openTimeSection, setOpenTimeSection] = useState(null);
  // sw185: while a time wheel is being dragged, the sheet's
  // ScrollView stands still (like TimerPage's alarm editor).
  const [wheelActive, setWheelActive] = useState(false);
  // sw195: no colour preselected on a fresh Add Event (editing
  // seeds the event's own colour on open below); saving with none
  // tapped still defaults to blue in the repository sanitizer.
  const [color, setColor] = useState('');
  const [notes, setNotes] = useState('');
  const [error, setError] = useState('');
  const scrollRef = useRef(null);
  // sw246: scroll snap-back guards for the Description field.
  // scrollOffsetRef tracks the live contentOffset.y (via
  // onScroll) so a keystroke-time reset toward y = 0 can be
  // detected and undone; notesFocusedRef marks Description
  // focus so the guard only applies while typing there.
  const scrollOffsetRef = useRef(0);
  const notesFocusedRef = useRef(false);
  const notesFocusTimersRef = useRef([]);
  // sw182: live keyboard height — added to the ScrollView's
  // bottom padding below so Description (and any field) can
  // scroll clear of the keyboard, esp. on web where
  // KeyboardAvoidingView does not lift (behavior is iOS-only).
  const keyboardHeight = useKeyboardHeight();
  // sw206: live sheet max height - visualViewport.height - 24
  // on web (shrinks as the keyboard opens), window minus the
  // native keyboard height minus the same 24.
  const sheetMaxHeight = useSheetMaxHeight();

  // sw246: keep the Description field visible while typing in
  // it. On focus, scroll to the bottom once the keyboard has
  // settled (180ms) and again at 380ms, when the iOS keyboard's
  // accessory bar (the "^ v \u2713" form accessory) has fully
  // arrived and the sheet has finished resizing. If a keystroke
  // re-render (or WKWebView auto-centering) snaps the ScrollView
  // back toward y = 0, restore the bottom instantly.
  const clearNotesFocusTimers = () => {
    notesFocusTimersRef.current.forEach((t) => clearTimeout(t));
    notesFocusTimersRef.current = [];
  };
  const scrollNotesToBottomSoon = () => {
    clearNotesFocusTimers();
    notesFocusTimersRef.current = [
      setTimeout(() => {
        scrollRef.current?.scrollToEnd({ animated: true });
      }, 180),
      setTimeout(() => {
        scrollRef.current?.scrollToEnd({ animated: true });
      }, 380),
    ];
  };
  const handleScroll = (event) => {
    const y = event?.nativeEvent?.contentOffset?.y;
    if (typeof y !== 'number') return;
    const prevY = scrollOffsetRef.current;
    scrollOffsetRef.current = y;
    if (notesFocusedRef.current && prevY > 40 && y < 16) {
      scrollRef.current?.scrollToEnd({ animated: false });
    }
  };
  useEffect(() => {
    if (!visible) {
      notesFocusedRef.current = false;
      clearNotesFocusTimers();
      scrollOffsetRef.current = 0;
    }
  }, [visible]);
  useEffect(() => () => clearNotesFocusTimers(), []);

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
      snapToFiveMinutes(
        Math.max(
          0,
          (initial?.start ? timeToMinutes(initial.start) : 9 * 60) - 15,
        ),
      ),
    );
    setOpenTimeSection(null);
    setColor(initial?.color || '');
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

  const toggleTimeSection = (section) => {
    setOpenTimeSection((prev) => (prev === section ? null : section));
  };

  // sw181/sw188/sw209: Schedule alarm wheel + on/off. The row's
  // iOS switch (and a tap on the row while off) turns the alarm
  // on - untouched defaults to 15 minutes before the start, once
  // the wheels are spun the choice is kept - and expands the
  // wheels; a row tap while on just expands/collapses them.
  const changeScheduleAlarmMin = (value) => {
    scheduleAlarmTouchedRef.current = true;
    setScheduleAlarmMin(value);
  };

  const turnScheduleAlarmOn = () => {
    if (!scheduleAlarmTouchedRef.current) {
      setScheduleAlarmMin(
        snapToFiveMinutes(Math.max(0, startMin - 15)),
      );
    }
    setScheduleAlarmOn(true);
    setOpenTimeSection('alarm');
  };

  const handleToggleAlarmSection = () => {
    if (scheduleAlarmOn) {
      setOpenTimeSection((prev) => (prev === 'alarm' ? null : prev));
      return;
    }
    turnScheduleAlarmOn();
  };

  const handleToggleScheduleAlarmSwitch = () => {
    if (scheduleAlarmOn) {
      setScheduleAlarmOn(false);
      setOpenTimeSection((prev) => (prev === 'alarm' ? null : prev));
      return;
    }
    turnScheduleAlarmOn();
  };


  const sortedDates = [...dates].sort();

  // sw209: card-1 summary pill left side - the selected date
  // ("Dec 31, 2026"), a count for multi-date, or the empty state.
  const summaryDateLabel =
    sortedDates.length === 0
      ? 'No date'
      : sortedDates.length === 1
        ? formatSummaryDate(sortedDates[0])
        : `${sortedDates.length} dates`;

  const handleSave = async () => {
    if (!title.trim()) {
      setError('Give your event a title first');
      scrollRef.current?.scrollToEnd({ animated: true });
      return;
    }
    if (endMin <= startMin) {
      setError('The end time needs to be after the start time');
      return;
    }
    if (sortedDates.length === 0) {
      setError('Pick at least one date first');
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
        startMin,
        endMin,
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
          style={[
            styles.sheetWrap,
            // sw206 web: KAV 'padding' is iOS-only, so on web lift
            // the whole sheet above the keyboard by the live
            // keyboard gap - with the sheetMaxHeight cap it ends
            // right above the keyboard, never behind it.
            Platform.OS === 'web' ? { paddingBottom: keyboardHeight } : null,
          ]}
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
              // sw206: live-bound sheet height (visualViewport
              // web / window-minus-keyboard native, minus 24).
              { maxHeight: sheetMaxHeight },
            ]}
          >
          <View
            style={[styles.sheet, { maxHeight: sheetMaxHeight }]}
          >
            <BlurView intensity={55} tint="dark" style={styles.sheetBlur} pointerEvents="none" />
            <View {...panHandlers} style={styles.handleWrap}>
              <View style={styles.handle} />
            </View>

            <SheetHeader
              title={isEditing ? 'Edit Event' : 'New Event'}
              onCancel={onClose}
              cancelAccessibilityLabel="Cancel editing event"
              primaryLabel={isEditing ? 'Save' : 'Add'}
              primaryAccessibilityLabel={
                isEditing
                  ? 'Save changes'
                  : dates.length > 1
                    ? `Add to ${dates.length} dates`
                    : 'Add event'
              }
              onPrimary={handleSave}
            />

            <ScrollView
              ref={scrollRef}
              dataSet={{ modalScroll: true }}
              style={[styles.scroll, MODAL_SCROLL_WEB_STYLE]}
              onScroll={handleScroll}
              scrollEventThrottle={16}
              contentContainerStyle={[
                styles.scrollContent,
                // sw246: with the keyboard up, clear the keyboard
                // AND the iOS accessory bar (+56) with room to
                // scroll the Description box freely.
                {
                  paddingBottom:
                    keyboardHeight > 0
                      ? spacing.xxxl + keyboardHeight + 56
                      : spacing.lg + keyboardHeight,
                },
              ]}
              keyboardShouldPersistTaps="handled"
              scrollEnabled={!wheelActive}
              decelerationRate="normal"
              showsVerticalScrollIndicator={false}
            >
              {/* sw209: three inset grouped cards (reference layout),
                  dark theme kept. Card 1: title + split summary. */}
              <View
                style={[
                  styles.card,
                  styles.titleCard,
                  error ? styles.cardError : null,
                ]}
              >
                <TextInput keyboardAppearance="dark" inputAccessoryViewID={KEYBOARD_DONE_ACCESSORY_ID}
                  placeholder="Event title"
                  placeholderTextColor={palette.textFaint}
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
                  style={[styles.fieldInput, styles.titleInput]}
                  accessibilityLabel="Title"
                  returnKeyType="next"
                  maxLength={80}
                />
                <View style={styles.summaryPill}>
                  <Text style={styles.summaryText} numberOfLines={1}>
                    {summaryDateLabel}
                  </Text>
                  <View style={styles.summaryDivider} />
                  <Text
                    style={[styles.summaryText, styles.summaryTime]}
                    numberOfLines={1}
                  >
                    {formatTimeRange(startMin, endMin)}
                  </Text>
                </View>
              </View>

              {/* Card 2: calendar grid on its own. */}
              <View style={styles.card}>
                <MonthCalendar bare values={dates} onChange={setDates} />
              </View>

              {/* Card 3: grouped settings rows in one card. */}
              <View style={styles.card}>
                <AccordionRow
                  flat
                  title="Starts"
                  valueLabel={formatMinutes(startMin)}
                  open={openTimeSection === 'start'}
                  onToggle={() => toggleTimeSection('start')}
                >
                  <TimeWheelFields
                    value={startMin}
                    onChange={changeStart}
                    onInteractionChange={setWheelActive}
                    surfaceColor={palette === paletteLight ? palette.bgElevated : '#16171B'}
                  />
                </AccordionRow>
                <View style={styles.cardDivider} />
                <AccordionRow
                  flat
                  title="Ends"
                  valueLabel={formatMinutes(endMin)}
                  open={openTimeSection === 'end'}
                  onToggle={() => toggleTimeSection('end')}
                >
                  <TimeWheelFields
                    value={endMin}
                    onChange={changeEnd}
                    onInteractionChange={setWheelActive}
                    surfaceColor={palette === paletteLight ? palette.bgElevated : '#16171B'}
                  />
                </AccordionRow>
                <View style={styles.cardDivider} />
                <AccordionRow
                  flat
                  title="Schedule alarm"
                  valueLabel={
                    scheduleAlarmOn ? formatMinutes(scheduleAlarmMin) : 'Off'
                  }
                  headerAccessory={
                    <IosSwitch
                      on={scheduleAlarmOn}
                      onPress={handleToggleScheduleAlarmSwitch}
                      accessibilityLabel="Schedule alarm"
                    />
                  }
                  open={openTimeSection === 'alarm'}
                  onToggle={handleToggleAlarmSection}
                >
                  <TimeWheelFields
                    value={scheduleAlarmMin}
                    onChange={changeScheduleAlarmMin}
                    onInteractionChange={setWheelActive}
                    surfaceColor={palette === paletteLight ? palette.bgElevated : '#16171B'}
                  />
                </AccordionRow>
                <View style={styles.cardDivider} />
                <View style={styles.colorRow}>
                  <Text style={styles.label}>Color</Text>
                  <ColorPicker key={`${visible ? 'open' : 'closed'}-${initial?.id || 'new'}`} value={color} onChange={setColor} showRecents={false} />
                </View>
                <View style={styles.cardDivider} />
                <TextInput keyboardAppearance="dark" inputAccessoryViewID={KEYBOARD_DONE_ACCESSORY_ID}
                  placeholder="Description (optional)"
                  placeholderTextColor={palette.textFaint}
                  value={notes}
                  onChangeText={(text) => {
                    setNotes(text);
                    syncAccessoryFromField(text);
                    // sw246: a keystroke must never snap the sheet
                    // back to the top while Description is focused
                    // (React re-render / WKWebView auto-centering):
                    // if the offset has dropped toward 0, restore
                    // the bottom immediately (no animation jump).
                    if (notesFocusedRef.current && scrollOffsetRef.current < 16) {
                      scrollRef.current?.scrollToEnd({ animated: false });
                    }
                  }}
                  onFocus={(event) => {
                    placeCursorAtEnd(event, notes);
                    notesFocusedRef.current = true;
                    scrollNotesToBottomSoon();
                    focusAccessoryTarget(setNotes, notes, 200);
                  }}
                  onBlur={(event) => {
                    notesFocusedRef.current = false;
                    clearNotesFocusTimers();
                    blurAccessoryTarget(event);
                  }}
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

          </View>
          </Animated.View>
        </KeyboardAvoidingView>
      </View>
    </Modal>
  );
}

function createStyles(palette) {
  const isLight = palette === paletteLight;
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
  scroll: {
    flexGrow: 0,
    flexShrink: 1,
    minHeight: 0,
  },
  scrollContent: {
    paddingHorizontal: spacing.xl,
    paddingTop: 12,
    paddingBottom: spacing.lg,
    // sw209: 12px between the three inset cards (and the
    // error/delete blocks that follow them).
    gap: 12,
  },
  label: {
    fontSize: 12,
    fontWeight: '500',
    color: palette.textFaint,
    marginBottom: spacing.sm,
  },
  // sw209: inset grouped cards (reference layout) — soft
  // rounded #16171B surfaces in dark mode (the equally solid
  // elevated surface in light mode), 12px gaps via scrollContent,
  // no heavy borders.
  card: {
    borderRadius: 14,
    backgroundColor: isLight ? palette.bgElevated : '#16171B',
    overflow: 'hidden',
  },
  // Card 1: title input on the card + split summary pill below.
  titleCard: {
    paddingHorizontal: 12,
    paddingTop: 6,
    paddingBottom: 12,
  },
  cardError: {
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: palette.danger,
  },
  // Reference split bar: selected date left, start–end right,
  // thin vertical hairline between.
  summaryPill: {
    flexDirection: 'row',
    alignItems: 'center',
    height: 40,
    borderRadius: 10,
    backgroundColor: isLight ? palette.surface2 : '#1F2127',
    paddingHorizontal: 16,
    marginTop: 8,
  },
  summaryText: {
    fontSize: 14,
    fontWeight: '500',
    color: palette.text,
  },
  // Time range flexes in the space after the divider (like the
  // reference bar) so "9:00 AM – 10:00 AM" never truncates.
  summaryTime: {
    flex: 1,
  },
  summaryDivider: {
    width: StyleSheet.hairlineWidth,
    height: 20,
    backgroundColor: isLight
      ? palette.separator
      : 'rgba(255,255,255,0.14)',
    marginHorizontal: 16,
  },
  // Title/Description are clean fields with placeholder text
  // inside (no separate field labels).
  fieldInput: {
    paddingVertical: 4,
    fontSize: 15,
    color: palette.text,
    userSelect: 'auto',
  },
  titleInput: {
    height: 46,
    paddingHorizontal: 8,
    paddingVertical: 0,
  },
  notesInput: {
    minHeight: 80,
    paddingHorizontal: 12,
    paddingTop: 12,
    paddingBottom: 12,
    textAlignVertical: 'top',
  },
  // sw209: 0.5px hairline dividers between the grouped rows
  // inside card 3.
  cardDivider: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: isLight
      ? palette.separator
      : 'rgba(255,255,255,0.08)',
    marginHorizontal: spacing.md,
  },
  // sw209: Color row inside card 3 (label + 7 flat swatches).
  colorRow: {
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.md,
  },
  errorRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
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
    paddingVertical: 16,
    borderRadius: radius.md,
    overflow: 'hidden',
  },
  deleteButtonPressed: {
    opacity: 0.75,
  },
  deleteButtonText: {
    fontSize: 16,
    fontWeight: '600',
    color: '#FFFFFF',
  },
  });
}

const stylesDark = createStyles(palette);
const stylesLight = createStyles(paletteLight);
