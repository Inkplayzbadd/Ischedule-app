import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  ActivityIndicator,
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
import { BlurView } from 'expo-blur';
import * as ImagePicker from 'expo-image-picker';
import * as ImageManipulator from 'expo-image-manipulator';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  EVENT_COLORS,
  palette as paletteDark,
  paletteLight,
  radius,
  spacing,
  useTheme,
} from '../theme';
import SheetHeader from './SheetHeader';
import AccentGlossFill from './AccentGlossFill';
import IosSwitch from './IosSwitch';
import { KEYBOARD_DONE_ACCESSORY_ID } from './KeyboardDoneAccessory';
import useKeyboardHeight, {
  useSheetMaxHeight,
  MODAL_SCROLL_WEB_STYLE,
} from '../hooks/useKeyboardHeight';
import { dismissKeyboardIfOpen } from '../utils/keyboardAccessoryStore';
import { writeSavedTimetable } from '../data/localStore';
import {
  MONTHS_SHORT,
  WEEKDAY_SHORT,
  addDays,
  fromISODate,
  startOfWeek,
  toISODate,
} from '../utils/date';

// sw248: Image-to-Timetable scanner. Pick/camera a timetable
// screenshot, normalize it to a max-1600px JPEG, send it to the
// configured vision API (OpenAI by default) and turn the extracted
// class blocks into Schedule events - optionally repeated weekly
// for a whole semester. The API key comes from the
// EXPO_PUBLIC_OPENAI_API_KEY env var (Vercel project settings);
// without it the sheet still offers full manual entry.
const PRESET_COLORS = EVENT_COLORS.map((c) => c.key);
const WEEKDAYS = [
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
  'Sunday',
];
const VISION_API_URL = (
  process.env.EXPO_PUBLIC_VISION_API_URL || 'https://openai.com'
).replace(/\/+$/, '');
const VISION_MODEL = process.env.EXPO_PUBLIC_VISION_MODEL || 'gpt-4o-mini';
const OPENAI_API_KEY = process.env.EXPO_PUBLIC_OPENAI_API_KEY || '';

const SETUP_MESSAGE =
  "AI scanning isn't set up yet. Add EXPO_PUBLIC_OPENAI_API_KEY in Vercel (Project Settings > Environment Variables), optionally EXPO_PUBLIC_VISION_API_URL and EXPO_PUBLIC_VISION_MODEL, then redeploy. You can still add classes manually below.";

const SYSTEM_PROMPT = `You extract class blocks from a school timetable screenshot into strict JSON.

The screenshot is a weekly timetable grid (Ngee Ann Polytechnic - NPal2 / Brightspace style weekly view): days of the week form the columns (or rows) and lesson times run down the side. Read every class block in the grid.

Return ONLY a JSON object (no markdown fences, no commentary) shaped exactly like:
{"classes":[{"title":"MAD LEC","dayOfWeek":1,"startMin":540,"endMin":660,"location":"Blk 22 #04-03","color":"blue"}]}

Field rules:
- "title": the module code/name exactly as shown, including its lesson type suffix when present (e.g. "MAD LEC", "CAG TUT", "DSA PRAC").
- "dayOfWeek": Monday = 1, Tuesday = 2, Wednesday = 3, Thursday = 4, Friday = 5, Saturday = 6, Sunday = 7.
- "startMin" / "endMin": lesson start/end in minutes from midnight (9:00 AM = 540, 1:00 PM = 780). Use the grid's time labels for the block's top and bottom edges.
- "location": the block/room text shown in the block (e.g. "Blk 22 #04-03", "LT1", "Online"). Use "" when no room is shown.
- "color": one of "blue", "red", "amber", "green", "teal", "rose". Give every distinct module its own distinct color; sessions of the same module (same title) share the same color. Cycle through the presets when there are more than six modules.
- One entry per class block. Do not invent classes that are not visible. If a block's time or room is unreadable, give your best reading rather than dropping the class.`;

function pad2(n) {
  return String(n).padStart(2, '0');
}

function formatHHMM(minutes) {
  const m = Math.max(0, Math.min(24 * 60 - 1, Math.round(minutes || 0)));
  return `${pad2(Math.floor(m / 60))}:${pad2(m % 60)}`;
}

function parseHHMM(text) {
  const match = String(text || '')
    .trim()
    .match(/^(\d{1,2})[:.](\d{2})\s*([AaPp][Mm])?$/);
  if (!match) return null;
  let hour = Number(match[1]);
  const minute = Number(match[2]);
  if (minute > 59) return null;
  const period = match[3]?.toUpperCase();
  if (period) {
    if (hour < 1 || hour > 12) return null;
    if (period === 'PM' && hour !== 12) hour += 12;
    if (period === 'AM' && hour === 12) hour = 0;
  } else if (hour > 23) {
    return null;
  }
  return hour * 60 + minute;
}

function clampMinutes(value, fallback) {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(0, Math.min(24 * 60 - 1, Math.round(n)));
}

// Loose JSON extraction: tolerate markdown fences or stray prose
// around the object (the API is asked for json_object, but a
// truncated fence shouldn't lose the whole scan).
function parseLooseJsonObject(text) {
  const raw = String(text || '').trim();
  const unfenced = raw.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
  try {
    return JSON.parse(unfenced);
  } catch (e) {
    const start = unfenced.indexOf('{');
    const end = unfenced.lastIndexOf('}');
    if (start >= 0 && end > start) {
      try {
        return JSON.parse(unfenced.slice(start, end + 1));
      } catch (e2) {
        return null;
      }
    }
    return null;
  }
}

// Sanitize the model's output into editable rows. Distinct
// modules (distinct titles) get distinct preset colors: the
// model's valid color is kept unless another module already
// took it, otherwise the next free preset is assigned in cycle.
function normalizeExtractedClasses(list, nextId) {
  const rows = (Array.isArray(list) ? list : []).map((item) => {
    const day = Math.round(Number(item?.dayOfWeek));
    const startMin = clampMinutes(item?.startMin, 9 * 60);
    let endMin = clampMinutes(item?.endMin, startMin + 60);
    if (endMin <= startMin) endMin = Math.min(24 * 60 - 1, startMin + 60);
    return {
      id: nextId(),
      title: String(item?.title || '').trim() || 'Class',
      location: String(item?.location || '').trim(),
      dayOfWeek: day >= 1 && day <= 7 ? day : 1,
      startMin,
      endMin,
      startText: formatHHMM(startMin),
      endText: formatHHMM(endMin),
      color: PRESET_COLORS.includes(item?.color) ? item.color : '',
    };
  });
  const colorByTitle = new Map();
  const titleByColor = new Map();
  for (const row of rows) {
    const key = row.title.toUpperCase();
    if (colorByTitle.has(key)) {
      row.color = colorByTitle.get(key);
      continue;
    }
    let color = row.color;
    if (!color || titleByColor.has(color)) {
      color =
        PRESET_COLORS.find((c) => !titleByColor.has(c)) ||
        PRESET_COLORS[colorByTitle.size % PRESET_COLORS.length];
    }
    row.color = color;
    colorByTitle.set(key, color);
    titleByColor.set(color, key);
  }
  return rows;
}

export default function TimetableScannerSheet({
  visible,
  onClose,
  addEvent = null,
  showToast = null,
  onImported = null,
}) {
  const palette = useTheme();
  const styles = palette === paletteLight ? stylesLight : stylesDark;
  const insets = useSafeAreaInsets();
  const keyboardHeight = useKeyboardHeight();
  const sheetMaxHeight = useSheetMaxHeight();
  const hasApiKey = Boolean(OPENAI_API_KEY);

  const [classes, setClasses] = useState([]);
  const [busy, setBusy] = useState(false);
  const [importing, setImporting] = useState(false);
  const [status, setStatus] = useState(null);
  const [repeatWeekly, setRepeatWeekly] = useState(true);
  const [weeks, setWeeks] = useState(15);
  const [startingMondayISO, setStartingMondayISO] = useState(() =>
    toISODate(startOfWeek(new Date())),
  );
  const seqRef = useRef(0);
  const nextId = useCallback(() => {
    seqRef.current += 1;
    return `tt-row-${seqRef.current}`;
  }, []);

  // Fresh sheet every open: rows cleared, semester defaults back
  // on (weekly repeat, 15 weeks, this week's Monday).
  useEffect(() => {
    if (!visible) return;
    setClasses([]);
    setBusy(false);
    setImporting(false);
    setStatus(null);
    setRepeatWeekly(true);
    setWeeks(15);
    setStartingMondayISO(toISODate(startOfWeek(new Date())));
  }, [visible]);

  const updateRow = useCallback((id, patch) => {
    setClasses((prev) =>
      prev.map((row) => (row.id === id ? { ...row, ...patch } : row)),
    );
  }, []);

  const deleteRow = useCallback((id) => {
    setClasses((prev) => prev.filter((row) => row.id !== id));
  }, []);

  const addManualClass = useCallback(() => {
    setStatus(null);
    setClasses((prev) => {
      const color =
        PRESET_COLORS[prev.length % PRESET_COLORS.length];
      return [
        ...prev,
        {
          id: nextId(),
          title: 'New class',
          location: '',
          dayOfWeek: 1,
          startMin: 9 * 60,
          endMin: 10 * 60,
          startText: formatHHMM(9 * 60),
          endText: formatHHMM(10 * 60),
          color,
        },
      ];
    });
  }, [nextId]);

  const commitTime = useCallback(
    (row, which) => {
      const textKey = which === 'start' ? 'startText' : 'endText';
      const minKey = which === 'start' ? 'startMin' : 'endMin';
      const parsed = parseHHMM(row[textKey]);
      if (parsed == null) {
        updateRow(row.id, { [textKey]: formatHHMM(row[minKey]) });
        return;
      }
      updateRow(row.id, { [minKey]: parsed, [textKey]: formatHHMM(parsed) });
    },
    [updateRow],
  );

  const extractClasses = useCallback(
    async (base64) => {
      const endpoint = VISION_API_URL.endsWith('/chat/completions')
        ? VISION_API_URL
        : `${VISION_API_URL.replace(/\/v1$/, '')}/v1/chat/completions`;
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${OPENAI_API_KEY}`,
        },
        body: JSON.stringify({
          model: VISION_MODEL,
          response_format: { type: 'json_object' },
          messages: [
            { role: 'system', content: SYSTEM_PROMPT },
            {
              role: 'user',
              content: [
                {
                  type: 'text',
                  text: 'Extract every class block from this timetable screenshot into the JSON format described.',
                },
                {
                  type: 'image_url',
                  image_url: {
                    url: `data:image/jpeg;base64,${base64}`,
                    detail: 'high',
                  },
                },
              ],
            },
          ],
        }),
      });
      if (!response.ok) {
        let detail = '';
        try {
          const body = await response.json();
          detail = body?.error?.message || '';
        } catch (e) {
          // Non-JSON error body; the status line below suffices.
        }
        throw new Error(detail || `Vision API error (${response.status})`);
      }
      const data = await response.json();
      const content = data?.choices?.[0]?.message?.content || '';
      const parsed = parseLooseJsonObject(content);
      const list = Array.isArray(parsed)
        ? parsed
        : Array.isArray(parsed?.classes)
          ? parsed.classes
          : [];
      return normalizeExtractedClasses(list, nextId);
    },
    [nextId],
  );

  const pickAndScan = useCallback(
    async (fromCamera) => {
      if (busy || importing) return;
      try {
        const permission = fromCamera
          ? await ImagePicker.requestCameraPermissionsAsync()
          : await ImagePicker.requestMediaLibraryPermissionsAsync();
        if (!permission.granted) {
          setStatus({
            tone: 'error',
            text: fromCamera
              ? 'Camera access is off. Turn it on in Settings to take a photo.'
              : 'Photo access is off. Turn it on in Settings to add a timetable photo.',
          });
          return;
        }
        const pickerOptions = { mediaTypes: ['images'], quality: 1, exif: false };
        const result = fromCamera
          ? await ImagePicker.launchCameraAsync(pickerOptions)
          : await ImagePicker.launchImageLibraryAsync(pickerOptions);
        if (result.canceled || !result.assets?.[0]) return;
        const asset = result.assets[0];
        if (!hasApiKey) {
          setStatus({ tone: 'error', text: SETUP_MESSAGE });
          return;
        }
        setBusy(true);
        setStatus({ tone: 'info', text: 'Scanning timetable…' });
        // Normalize to a max-1600px-wide JPEG (the manipulator
        // bakes EXIF orientation on decode) so the upload stays
        // fast and upright; smaller photos pass through at their
        // size but still re-encode to JPEG with base64.
        const ops =
          asset.width && asset.width > 1600
            ? [{ resize: { width: 1600 } }]
            : [];
        const manipulated = await ImageManipulator.manipulateAsync(
          asset.uri,
          ops,
          {
            format: ImageManipulator.SaveFormat.JPEG,
            compress: 0.85,
            base64: true,
          },
        );
        if (!manipulated.base64) throw new Error('Could not read the resized photo.');
        const found = await extractClasses(manipulated.base64);
        if (!found.length) {
          setStatus({
            tone: 'error',
            text: 'No classes found in that photo. Try a clearer screenshot, or add classes manually.',
          });
          return;
        }
        setClasses(found);
        setStatus({
          tone: 'done',
          text: `Found ${found.length} class${found.length === 1 ? '' : 'es'} — check the details below, then import.`,
        });
      } catch (e) {
        console.warn('[timetable] scan failed:', e?.message || e);
        setStatus({
          tone: 'error',
          text: `Scan failed: ${e?.message || 'something went wrong'}`,
        });
      } finally {
        setBusy(false);
      }
    },
    [busy, importing, hasApiKey, extractClasses],
  );

  const grouped = useMemo(() => {
    const byDay = new Map();
    for (const row of classes) {
      const list = byDay.get(row.dayOfWeek) || [];
      list.push(row);
      byDay.set(row.dayOfWeek, list);
    }
    return WEEKDAYS.map((name, index) => ({
      day: index + 1,
      name,
      rows: (byDay.get(index + 1) || []).slice().sort((a, b) => a.startMin - b.startMin),
    })).filter((group) => group.rows.length > 0);
  }, [classes]);

  const startingMonday = fromISODate(startingMondayISO);
  const startingMondayLabel = `${WEEKDAY_SHORT[0]} ${startingMonday.getDate()} ${MONTHS_SHORT[startingMonday.getMonth()]} ${startingMonday.getFullYear()}`;

  const handleImport = useCallback(async () => {
    if (busy || importing) return;
    if (!addEvent) {
      setStatus({ tone: 'error', text: 'Import is unavailable right now.' });
      return;
    }
    const valid = classes
      .map((row) => ({
        ...row,
        title: row.title.trim(),
        startMin: parseHHMM(row.startText) ?? row.startMin,
        endMin: parseHHMM(row.endText) ?? row.endMin,
      }))
      .filter((row) => row.title);
    if (!valid.length) {
      setStatus({ tone: 'error', text: 'Add at least one class first.' });
      return;
    }
    setImporting(true);
    setStatus({ tone: 'info', text: 'Importing classes…' });
    const weekCount = repeatWeekly ? weeks : 1;
    const monday = fromISODate(startingMondayISO);
    let created = 0;
    let failed = 0;
    try {
      for (let rowIndex = 0; rowIndex < valid.length; rowIndex += 1) {
        const row = valid[rowIndex];
        // One groupId per recurring class, shared by every weekly
        // occurrence, so deleting any one occurrence later deletes
        // the whole series (removeEventGroup).
        const groupId = `tt-${Date.now()}-${rowIndex}`;
        for (let week = 0; week < weekCount; week += 1) {
          const date = toISODate(addDays(monday, row.dayOfWeek - 1 + week * 7));
          try {
            await addEvent({
              title: row.title,
              date,
              startMin: row.startMin,
              endMin: row.endMin,
              notes: row.location.trim(),
              color: row.color,
              groupId,
            });
            created += 1;
          } catch (e) {
            failed += 1;
            console.warn('[timetable] import failed:', row.title, date, e?.message || e);
          }
          if ((created + failed) % 10 === 0) {
            setStatus({ tone: 'info', text: `Importing… ${created + failed} events` });
          }
        }
      }
    } finally {
      setImporting(false);
    }
    // sw249: also persist the weekly template itself (the rows as
    // edited, one entry per recurring class) so TimetableViewSheet
    // can show the full week without re-deriving it from events.
    await writeSavedTimetable(
      valid.map((row) => ({
        id: row.id,
        title: row.title,
        dayOfWeek: row.dayOfWeek,
        startMin: row.startMin,
        endMin: row.endMin,
        location: row.location.trim(),
        color: row.color,
      })),
    );
    const message = failed
      ? `Imported ${created} timetable event${created === 1 ? '' : 's'} (${failed} failed)`
      : `Imported ${created} timetable event${created === 1 ? '' : 's'}`;
    if (showToast) showToast(message);
    if (onImported) onImported();
    else onClose();
  }, [
    busy,
    importing,
    addEvent,
    classes,
    repeatWeekly,
    weeks,
    startingMondayISO,
    showToast,
    onImported,
    onClose,
  ]);

  const renderClassRow = (row) => (
    <View key={row.id} style={styles.classRow}>
      <View style={styles.classRowTop}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Day ${WEEKDAYS[row.dayOfWeek - 1]}. Tap to change day`}
          hitSlop={6}
          onPress={() =>
            updateRow(row.id, {
              dayOfWeek: row.dayOfWeek >= 7 ? 1 : row.dayOfWeek + 1,
            })
          }
          style={styles.dayChip}
        >
          <Text style={styles.dayChipText}>
            {WEEKDAY_SHORT[row.dayOfWeek - 1]}
          </Text>
          <Ionicons name="chevron-down" size={12} color={palette.accentText} />
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Delete class"
          hitSlop={8}
          onPress={() => deleteRow(row.id)}
          style={styles.deleteBtn}
        >
          <Ionicons name="trash-outline" size={18} color={palette.danger} />
        </Pressable>
      </View>
      <TextInput
        keyboardAppearance="dark"
        inputAccessoryViewID={KEYBOARD_DONE_ACCESSORY_ID}
        placeholder="Module code / name (e.g. MAD LEC)"
        placeholderTextColor={palette.textFaint}
        value={row.title}
        onChangeText={(text) => updateRow(row.id, { title: text })}
        style={styles.fieldInput}
        accessibilityLabel="Class title"
        returnKeyType="next"
      />
      <TextInput
        keyboardAppearance="dark"
        inputAccessoryViewID={KEYBOARD_DONE_ACCESSORY_ID}
        placeholder="Room / location (e.g. Blk 22 #04-03)"
        placeholderTextColor={palette.textFaint}
        value={row.location}
        onChangeText={(text) => updateRow(row.id, { location: text })}
        style={styles.fieldInput}
        accessibilityLabel="Class location"
        returnKeyType="next"
      />
      <View style={styles.timeRow}>
        <View style={styles.timeField}>
          <Text style={styles.timeLabel}>Start</Text>
          <TextInput
            keyboardAppearance="dark"
            inputAccessoryViewID={KEYBOARD_DONE_ACCESSORY_ID}
            placeholder="09:00"
            placeholderTextColor={palette.textFaint}
            value={row.startText}
            onChangeText={(text) => updateRow(row.id, { startText: text })}
            onBlur={() => commitTime(row, 'start')}
            onEndEditing={() => commitTime(row, 'start')}
            style={styles.timeInput}
            accessibilityLabel="Start time"
            keyboardType="numbers-and-punctuation"
            returnKeyType="done"
          />
        </View>
        <Text style={styles.timeDash}>–</Text>
        <View style={styles.timeField}>
          <Text style={styles.timeLabel}>End</Text>
          <TextInput
            keyboardAppearance="dark"
            inputAccessoryViewID={KEYBOARD_DONE_ACCESSORY_ID}
            placeholder="11:00"
            placeholderTextColor={palette.textFaint}
            value={row.endText}
            onChangeText={(text) => updateRow(row.id, { endText: text })}
            onBlur={() => commitTime(row, 'end')}
            onEndEditing={() => commitTime(row, 'end')}
            style={styles.timeInput}
            accessibilityLabel="End time"
            keyboardType="numbers-and-punctuation"
            returnKeyType="done"
          />
        </View>
      </View>
      <View style={styles.swatches}>
        {EVENT_COLORS.map((preset) => {
          const selected = row.color === preset.key;
          return (
            <Pressable
              key={preset.key}
              accessibilityRole="button"
              accessibilityLabel={`${preset.label} color`}
              accessibilityState={{ selected }}
              hitSlop={4}
              onPress={() => updateRow(row.id, { color: preset.key })}
              style={[
                styles.swatch,
                {
                  backgroundColor: preset.hex,
                  borderColor: selected ? palette.text : 'transparent',
                },
              ]}
            />
          );
        })}
      </View>
    </View>
  );

  return (
    <Modal
      visible={visible}
      transparent
      animationType="none"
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
            Platform.OS === 'web' ? { paddingBottom: keyboardHeight } : null,
          ]}
          pointerEvents="box-none"
        >
          <View style={[styles.sheet, { maxHeight: sheetMaxHeight }]}>
            <BlurView
              intensity={55}
              tint={palette === paletteLight ? 'light' : 'dark'}
              style={styles.sheetBlur}
              pointerEvents="none"
            />
            <View style={styles.handleWrap}>
              <View style={styles.handle} />
            </View>
            <SheetHeader
              title="Image to Timetable"
              onCancel={onClose}
              cancelAccessibilityLabel="Close timetable scanner"
            />
            <ScrollView
              dataSet={{ modalScroll: true }}
              style={[styles.scroll, MODAL_SCROLL_WEB_STYLE]}
              contentContainerStyle={[
                styles.scrollContent,
                { paddingBottom: spacing.lg + insets.bottom },
              ]}
              keyboardShouldPersistTaps="handled"
              showsVerticalScrollIndicator={false}
            >
              <Text style={styles.intro}>
                Snap or pick a screenshot of your weekly timetable (NPal2 /
                Brightspace) and we’ll turn every class block into Schedule
                events.
              </Text>

              {!hasApiKey ? (
                <View style={styles.setupCard}>
                  <Ionicons
                    name="key-outline"
                    size={18}
                    color={palette.warning}
                    style={styles.setupIcon}
                  />
                  <Text style={styles.setupText}>{SETUP_MESSAGE}</Text>
                </View>
              ) : null}

              {status ? (
                <View style={styles.statusRow}>
                  {busy ? (
                    <ActivityIndicator size="small" color={palette.accentText} />
                  ) : null}
                  <Text
                    style={[
                      styles.statusText,
                      status.tone === 'error' && styles.statusError,
                      status.tone === 'done' && styles.statusDone,
                    ]}
                  >
                    {status.text}
                  </Text>
                </View>
              ) : null}

              <View style={styles.scanRow}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Scan photo library timetable"
                  disabled={busy || importing}
                  onPress={() => pickAndScan(false)}
                  style={({ pressed }) => [
                    styles.scanBtn,
                    pressed && styles.pressed,
                    (busy || importing) && styles.disabled,
                  ]}
                >
                  <Ionicons name="image-outline" size={20} color={palette.text} />
                  <Text style={styles.scanBtnText}>Photo library</Text>
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Take a timetable photo"
                  disabled={busy || importing}
                  onPress={() => pickAndScan(true)}
                  style={({ pressed }) => [
                    styles.scanBtn,
                    pressed && styles.pressed,
                    (busy || importing) && styles.disabled,
                  ]}
                >
                  <Ionicons name="camera-outline" size={20} color={palette.text} />
                  <Text style={styles.scanBtnText}>Camera</Text>
                </Pressable>
              </View>

              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Add class manually"
                onPress={addManualClass}
                style={styles.manualBtn}
              >
                <Text style={styles.manualBtnText}>+ Add class manually</Text>
              </Pressable>

              {classes.length ? (
                <>
                  <View style={styles.controlsCard}>
                    <View style={styles.controlRow}>
                      <Text style={styles.controlLabel}>Repeat weekly</Text>
                      <IosSwitch
                        on={repeatWeekly}
                        onPress={() => setRepeatWeekly((v) => !v)}
                        accessibilityLabel="Repeat weekly"
                      />
                    </View>
                    {repeatWeekly ? (
                      <View style={styles.controlRow}>
                        <Text style={styles.controlLabel}>Weeks</Text>
                        <View style={styles.stepper}>
                          <Pressable
                            accessibilityRole="button"
                            accessibilityLabel="Fewer weeks"
                            hitSlop={8}
                            disabled={weeks <= 1}
                            onPress={() => setWeeks((w) => Math.max(1, w - 1))}
                            style={[
                              styles.stepperBtn,
                              weeks <= 1 && styles.stepperBtnDisabled,
                            ]}
                          >
                            <Ionicons name="remove" size={16} color={palette.text} />
                          </Pressable>
                          <Text style={styles.stepperValue}>{weeks}</Text>
                          <Pressable
                            accessibilityRole="button"
                            accessibilityLabel="More weeks"
                            hitSlop={8}
                            disabled={weeks >= 18}
                            onPress={() => setWeeks((w) => Math.min(18, w + 1))}
                            style={[
                              styles.stepperBtn,
                              weeks >= 18 && styles.stepperBtnDisabled,
                            ]}
                          >
                            <Ionicons name="add" size={16} color={palette.text} />
                          </Pressable>
                        </View>
                      </View>
                    ) : null}
                    <View style={styles.controlRow}>
                      <Text style={styles.controlLabel}>Starting Monday</Text>
                      <View style={styles.stepper}>
                        <Pressable
                          accessibilityRole="button"
                          accessibilityLabel="Previous week"
                          hitSlop={8}
                          onPress={() =>
                            setStartingMondayISO((iso) =>
                              toISODate(addDays(fromISODate(iso), -7)),
                            )
                          }
                          style={styles.stepperBtn}
                        >
                          <Ionicons name="chevron-back" size={16} color={palette.text} />
                        </Pressable>
                        <Text style={[styles.stepperValue, styles.wide]}>{startingMondayLabel}</Text>
                        <Pressable
                          accessibilityRole="button"
                          accessibilityLabel="Next week"
                          hitSlop={8}
                          onPress={() =>
                            setStartingMondayISO((iso) =>
                              toISODate(addDays(fromISODate(iso), 7)),
                            )
                          }
                          style={styles.stepperBtn}
                        >
                          <Ionicons name="chevron-forward" size={16} color={palette.text} />
                        </Pressable>
                      </View>
                    </View>
                  </View>

                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Import Timetable"
                    disabled={busy || importing || !addEvent}
                    onPress={handleImport}
                    style={({ pressed }) => [
                      styles.importBtn,
                      pressed && styles.pressed,
                      (busy || importing || !addEvent) && styles.disabled,
                    ]}
                  >
                    <AccentGlossFill />
                    <Text style={styles.importBtnText}>
                      {importing ? 'Importing…' : 'Import Timetable'}
                    </Text>
                  </Pressable>
                </>
              ) : null}

              {grouped.map((group) => (
                <View key={group.day} style={styles.dayGroup}>
                  <Text style={styles.dayHeading}>
                    {group.name}
                    <Text style={styles.dayCount}>
                      {' '}
                      · {group.rows.length}
                    </Text>
                  </Text>
                  {group.rows.map(renderClassRow)}
                </View>
              ))}

              {!classes.length ? (
                <Text style={styles.emptyText}>
                  No classes yet. Scan a timetable photo above, or tap “+ Add
                  class manually” to type them in.
                </Text>
              ) : null}
            </ScrollView>
          </View>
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
    backdrop: {
      ...StyleSheet.absoluteFillObject,
      backgroundColor: 'rgba(0, 0, 0, 0.45)',
    },
    sheetWrap: {
      flex: 1,
      justifyContent: 'flex-end',
    },
    sheet: {
      width: '100%',
      maxWidth: 640,
      alignSelf: 'center',
      flexShrink: 1,
      backgroundColor: palette.materialStrong,
      borderTopLeftRadius: radius.xl,
      borderTopRightRadius: radius.xl,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: palette.separator,
      overflow: 'hidden',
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
      flexShrink: 1,
    },
    scrollContent: {
      paddingHorizontal: spacing.lg,
      paddingBottom: spacing.lg,
      gap: spacing.md,
    },
    intro: {
      fontSize: 14,
      lineHeight: 19,
      color: palette.textDim,
    },
    setupCard: {
      flexDirection: 'row',
      gap: spacing.sm,
      backgroundColor: palette.surface2,
      borderWidth: 1,
      borderColor: palette.border,
      borderRadius: radius.lg,
      padding: spacing.md,
    },
    setupIcon: {
      marginTop: 1,
    },
    setupText: {
      flex: 1,
      fontSize: 13,
      lineHeight: 18,
      color: palette.textDim,
    },
    statusRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
    },
    statusText: {
      flex: 1,
      fontSize: 13,
      lineHeight: 18,
      color: palette.textDim,
    },
    statusError: {
      color: palette.danger,
    },
    statusDone: {
      color: palette.success,
    },
    scanRow: {
      flexDirection: 'row',
      gap: spacing.md,
    },
    scanBtn: {
      flex: 1,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: spacing.sm,
      backgroundColor: palette.surface2,
      borderWidth: 1,
      borderColor: palette.border,
      borderRadius: radius.lg,
      paddingVertical: 12,
    },
    scanBtnText: {
      fontSize: 15,
      fontWeight: '600',
      color: palette.text,
    },
    manualBtn: {
      alignItems: 'center',
      paddingVertical: spacing.xs,
    },
    manualBtnText: {
      fontSize: 15,
      fontWeight: '600',
      color: palette.accentText,
    },
    pressed: {
      opacity: 0.75,
    },
    disabled: {
      opacity: 0.5,
    },
    controlsCard: {
      backgroundColor: palette.surface2,
      borderWidth: 1,
      borderColor: palette.border,
      borderRadius: radius.lg,
      paddingHorizontal: spacing.md,
    },
    controlRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      minHeight: 48,
      gap: spacing.md,
    },
    controlLabel: {
      fontSize: 15,
      fontWeight: '500',
      color: palette.text,
      flexShrink: 1,
    },
    stepper: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
    },
    stepperBtn: {
      width: 32,
      height: 32,
      borderRadius: 16,
      backgroundColor: palette.surface3,
      alignItems: 'center',
      justifyContent: 'center',
    },
    stepperBtnDisabled: {
      opacity: 0.4,
    },
    stepperValue: {
      fontSize: 15,
      fontWeight: '600',
      color: palette.text,
      minWidth: 24,
      textAlign: 'center',
    },
    wide: {
      minWidth: 118,
    },
    importBtn: {
      backgroundColor: palette.accent,
      borderRadius: radius.lg,
      paddingVertical: 14,
      alignItems: 'center',
      overflow: 'hidden',
      shadowColor: palette.accent,
      shadowOpacity: 0.45,
      shadowRadius: 12,
      shadowOffset: { width: 0, height: 2 },
      elevation: 6,
    },
    importBtnText: {
      fontSize: 16,
      fontWeight: '600',
      color: '#FFFFFF',
    },
    dayGroup: {
      gap: spacing.sm,
    },
    dayHeading: {
      fontSize: 15,
      fontWeight: '600',
      color: palette.text,
      marginTop: spacing.sm,
    },
    dayCount: {
      color: palette.textFaint,
      fontWeight: '500',
    },
    classRow: {
      backgroundColor: palette.surface2,
      borderWidth: 1,
      borderColor: palette.border,
      borderRadius: radius.lg,
      padding: spacing.md,
      gap: spacing.sm,
    },
    classRowTop: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
    },
    dayChip: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 2,
      backgroundColor: palette.surface3,
      borderRadius: radius.pill,
      paddingHorizontal: spacing.sm,
      paddingVertical: 4,
    },
    dayChipText: {
      fontSize: 13,
      fontWeight: '600',
      color: palette.accentText,
    },
    deleteBtn: {
      width: 32,
      height: 32,
      alignItems: 'center',
      justifyContent: 'center',
    },
    fieldInput: {
      backgroundColor: palette.bgElevated,
      borderWidth: 1,
      borderColor: palette.border,
      borderRadius: radius.md,
      paddingHorizontal: spacing.md,
      paddingVertical: 10,
      fontSize: 15,
      color: palette.text,
    },
    timeRow: {
      flexDirection: 'row',
      alignItems: 'flex-end',
      gap: spacing.sm,
    },
    timeField: {
      flex: 1,
      gap: spacing.xs,
    },
    timeLabel: {
      fontSize: 12,
      fontWeight: '500',
      color: palette.textFaint,
    },
    timeInput: {
      backgroundColor: palette.bgElevated,
      borderWidth: 1,
      borderColor: palette.border,
      borderRadius: radius.md,
      paddingHorizontal: spacing.md,
      paddingVertical: 10,
      fontSize: 15,
      color: palette.text,
      textAlign: 'center',
    },
    timeDash: {
      fontSize: 15,
      color: palette.textFaint,
      paddingBottom: 12,
    },
    swatches: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      paddingTop: spacing.xs,
    },
    swatch: {
      width: 24,
      height: 24,
      borderRadius: 12,
      borderWidth: 2,
    },
    emptyText: {
      fontSize: 14,
      lineHeight: 19,
      color: palette.textFaint,
      textAlign: 'center',
      paddingVertical: spacing.md,
    },
  });
}

const stylesDark = createStyles(paletteDark);
const stylesLight = createStyles(paletteLight);
