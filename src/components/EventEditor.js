import React, { useEffect, useRef, useState } from 'react';
import {
  Animated,
  Dimensions,
  Easing,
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
import { Ionicons } from '@expo/vector-icons';
import { DEFAULT_EVENT_COLOR, palette, radius, spacing } from '../theme';
import {
  formatDayHeading,
  formatMinutes,
  timeToMinutes,
  todayISO,
} from '../utils/date';
import ColorPicker from './ColorPicker';
import QuickTimeToggle from './QuickTimeToggle';
import MonthCalendar from './MonthCalendar';
import TimeField from './TimeField';
import useSwipeDismiss from '../hooks/useSwipeDismiss';

const QUICK_TIMES = [
  { label: 'Morning', start: 9 * 60, end: 10 * 60 },
  { label: 'Lunch', start: 12 * 60, end: 13 * 60 },
  { label: 'Evening', start: 18 * 60, end: 19 * 60 },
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
  const isEditing = Boolean(initial && initial.id);
  const { panY, panHandlers } = useSwipeDismiss(onClose, visible);

  // Entrance: the sheet expands upward from below the bottom edge -
  // it starts a full window-height below its resting spot (completely
  // off-screen) and rises into place while gently scaling up from the
  // bottom edge, so it visibly grows out of the bottom of the screen.
  const rise = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (!visible) return undefined;
    rise.setValue(0);
    const animation = Animated.timing(rise, {
      toValue: 1,
      duration: 380,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: false,
    });
    animation.start();
    return () => animation.stop();
  }, [visible, rise]);

  const [title, setTitle] = useState('');
  const [date, setDate] = useState(todayISO());
  const [startMin, setStartMin] = useState(9 * 60);
  const [endMin, setEndMin] = useState(10 * 60);
  const [color, setColor] = useState(DEFAULT_EVENT_COLOR);
  const [notes, setNotes] = useState('');
  const [error, setError] = useState('');
  const scrollRef = useRef(null);

  // Re-seed the form every time the sheet opens.
  useEffect(() => {
    if (!visible) return;
    setTitle(initial?.title || '');
    setDate(initial?.date || defaultDate || todayISO());
    setStartMin(initial?.start ? timeToMinutes(initial.start) : 9 * 60);
    setEndMin(initial?.end ? timeToMinutes(initial.end) : 10 * 60);
    setColor(initial?.color || DEFAULT_EVENT_COLOR);
    setNotes(initial?.notes || '');
    setError('');
  }, [visible, initial, defaultDate]);

  const changeStart = (value) => {
    setStartMin(value);
    if (endMin <= value) setEndMin(Math.min(value + 30, DAY_END));
  };

  const changeEnd = (value) => {
    setEndMin(value);
    if (value <= startMin) setStartMin(Math.max(0, value - 30));
  };

  const handleSave = () => {
    if (!title.trim()) {
      setError('Give your event a title first.');
      scrollRef.current?.scrollToEnd({ animated: true });
      return;
    }
    if (endMin <= startMin) {
      setError('The end time needs to be after the start time.');
      return;
    }
    onSave({
      id: initial?.id,
      title: title.trim(),
      date,
      startMin,
      endMin,
      color,
      notes: notes.trim(),
    });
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
      <Pressable style={styles.backdrop} onPress={onClose}>
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          style={styles.sheetWrap}
        >
          <Animated.View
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
          <Pressable style={styles.sheet} onPress={() => {}}>
            <View {...panHandlers} style={styles.handleWrap}>
              <View style={styles.handle} />
            </View>

            <View style={styles.header}>
              <View style={{ flex: 1 }}>
                <Text style={styles.heading}>
                  {isEditing ? 'Edit event' : 'New event'}
                </Text>
                <Text style={styles.subheading}>
                  {formatDayHeading(date)}
                </Text>
              </View>
              <Pressable
                onPress={onClose}
                hitSlop={10}
                accessibilityRole="button"
                accessibilityLabel="Close editor"
                style={({ pressed }) => [
                  styles.iconButton,
                  pressed && styles.iconButtonPressed,
                ]}
              >
                <Ionicons name="close" size={20} color={palette.text} />
              </Pressable>
            </View>

            <ScrollView
              ref={scrollRef}
              style={styles.scroll}
              contentContainerStyle={styles.scrollContent}
              keyboardShouldPersistTaps="handled"
              showsVerticalScrollIndicator={false}
            >
              <Text style={styles.label}>Date</Text>
              <MonthCalendar value={date} onChange={setDate} />

              <Text style={styles.label}>Time</Text>
              <View style={styles.timeRow}>
                <TimeField
                  label="Starts"
                  value={startMin}
                  onChange={changeStart}
                />
                <View style={styles.timeGap} />
                <TimeField label="Ends" value={endMin} onChange={changeEnd} />
              </View>

              <QuickTimeToggle
                options={QUICK_TIMES}
                activeIndex={QUICK_TIMES.findIndex(
                  (preset) => startMin === preset.start && endMin === preset.end,
                )}
                onSelect={(preset) => {
                  setStartMin(preset.start);
                  setEndMin(preset.end);
                }}
              />

              <View style={styles.summaryRow}>
                <Ionicons
                  name="time-outline"
                  size={13}
                  color={palette.text}
                />
                <Text style={styles.summaryText}>
                  {formatMinutes(startMin)} – {formatMinutes(endMin)}
                </Text>
              </View>

              <Text style={styles.label}>Color</Text>
              <ColorPicker value={color} onChange={setColor} />

              <Text style={styles.label}>Title</Text>
              <TextInput
                value={title}
                onChangeText={(text) => {
                  setTitle(text);
                  if (error) setError('');
                }}
                style={[styles.input, error ? styles.inputError : null]}
                returnKeyType="next"
                maxLength={80}
              />

              <Text style={styles.label}>Description <Text style={styles.optional}>(optional)</Text></Text>
              <TextInput
                value={notes}
                onChangeText={setNotes}
                style={[styles.input, styles.notesInput]}
                multiline
                maxLength={200}
              />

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
                  <Ionicons
                    name="trash-outline"
                    size={16}
                    color={palette.danger}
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
                <Ionicons
                  name="checkmark"
                  size={16}
                  color={palette.onAccent}
                />
                <Text style={styles.primaryButtonText}>
                  {isEditing ? 'Save changes' : 'Add event'}
                </Text>
              </Pressable>
            </View>
          </Pressable>
          </Animated.View>
        </KeyboardAvoidingView>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.55)',
    justifyContent: 'flex-end',
  },
  sheetWrap: {
    flex: 1,
    width: '100%',
    alignItems: 'center',
    justifyContent: 'flex-end',
  },
  sheet: {
    width: '100%',
    maxWidth: 640,
    maxHeight: '100%',
    flexShrink: 1,
    borderTopLeftRadius: radius.xl,
    borderTopRightRadius: radius.xl,
    backgroundColor: palette.sheetGlass,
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
    paddingVertical: spacing.xs,
  },
  handle: {
    alignSelf: 'center',
    width: 42,
    height: 4,
    borderRadius: 2,
    backgroundColor: palette.borderStrong,
    marginBottom: spacing.md,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: spacing.xl,
    marginBottom: spacing.md,
  },
  heading: {
    fontSize: 20,
    fontWeight: '700',
    color: palette.text,
    letterSpacing: -0.3,
  },
  subheading: {
    fontSize: 13,
    color: palette.text,
    marginTop: 2,
  },
  iconButton: {
    width: 36,
    height: 36,
    borderRadius: 18,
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
  optional: {
    fontWeight: '500',
    textTransform: 'none',
    letterSpacing: 0,
    color: palette.text,
  },
  input: {
    borderRadius: radius.md,
    backgroundColor: palette.surface2,
    paddingHorizontal: spacing.md,
    paddingVertical: 12,
    fontSize: 15,
    color: palette.text,
    userSelect: 'auto',
  },
  inputError: {
  },
  notesInput: {
    minHeight: 72,
    textAlignVertical: 'top',
  },
  timeRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
  },
  timeGap: {
    width: spacing.md,
  },
  summaryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: spacing.md,
  },
  summaryText: {
    fontSize: 12,
    fontWeight: '600',
    color: palette.text,
  },
  errorRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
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
    paddingVertical: 13,
    borderRadius: radius.md,
    backgroundColor: palette.dangerSoft,
  },
  deleteButtonPressed: {
    opacity: 0.75,
  },
  deleteButtonText: {
    fontSize: 14,
    fontWeight: '700',
    color: palette.danger,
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
    paddingVertical: 14,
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
    paddingVertical: 14,
    borderRadius: radius.md,
    backgroundColor: palette.accent,
    overflow: 'hidden',
  },
  primaryButtonPressed: {
    backgroundColor: palette.accentDeep,
  },
  primaryButtonText: {
    fontSize: 15,
    fontWeight: '700',
    color: palette.onAccent,
  },
});
