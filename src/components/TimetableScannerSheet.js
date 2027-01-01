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
import * as FileSystem from 'expo-file-system/legacy';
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
import { KEYBOARD_DONE_ACCESSORY_ID } from './KeyboardDoneAccessory';
import useKeyboardHeight, {
  MODAL_SCROLL_WEB_STYLE,
} from '../hooks/useKeyboardHeight';
import { dismissKeyboardIfOpen } from '../utils/keyboardAccessoryStore';
import { writeSavedTimetable } from '../data/localStore';
import { WEEKDAY_SHORT } from '../utils/date';

// sw248/sw250: Image-to-Timetable scanner. Pick/camera a timetable
// screenshot, normalize it to a max-1600px JPEG, send it to the
// configured vision API (OpenAI by default) and turn the extracted
// class blocks into the saved weekly timetable shown by
// TimetableViewSheet. Saving writes ONLY to @ischedule/timetable/v1
// (writeSavedTimetable) - no Schedule calendar events are created.
// The API key comes from EXPO_PUBLIC_OPENAI_API_KEY or
// EXPO_PUBLIC_GEMINI_API_KEY (Vercel project settings), whichever
// is configured; without one the sheet offers manual entry only.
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
  process.env.EXPO_PUBLIC_VISION_API_URL || 'https://api.openai.com'
).replace(/\/+$/, '');
const VISION_MODEL = (() => {
  const custom = process.env.EXPO_PUBLIC_VISION_MODEL || '';
  // sw272: Gemini's OpenAI-compatible endpoint needs a Gemini
  // model - an unset env var (which falls back to gpt-4o-mini)
  // or an explicit 'gpt-4o-mini' would be rejected with HTTP 400.
  if (
    VISION_API_URL.includes('googleapis.com') &&
    (!custom || custom === 'gpt-4o-mini')
  ) {
    return 'gemini-2.5-flash';
  }
  return custom || 'gpt-4o-mini';
})();
// sw273: accept either env var name so Vercel config works
// without the 'AI scanning isn't set up yet' warning.
const VISION_API_KEY = (
  process.env.EXPO_PUBLIC_OPENAI_API_KEY ||
  process.env.EXPO_PUBLIC_GEMINI_API_KEY ||
  ''
).trim();
const VISION_TIMEOUT_MS = 30000;

// sw254: endpoint resolution without path mangling. A custom
// EXPO_PUBLIC_VISION_API_URL that already ends in
// /chat/completions (e.g. a full Gemini OpenAI-compat endpoint)
// is used directly; a custom API base like .../v1beta/openai or
// .../v1 gets /chat/completions appended as-is. Only the bare
// default host gets the legacy /v1/chat/completions suffix.
function resolveVisionEndpoint() {
  const url = VISION_API_URL;
  if (url.endsWith('/chat/completions')) return url;
  const hasCustomUrl = Boolean(process.env.EXPO_PUBLIC_VISION_API_URL);
  if (hasCustomUrl && (/\/openai$/.test(url) || /\/v1$/.test(url))) {
    return `${url}/chat/completions`;
  }
  return `${url.replace(/\/v1$/, '')}/v1/chat/completions`;
}

const SETUP_MESSAGE =
  "AI scanning isn't set up yet. Add EXPO_PUBLIC_OPENAI_API_KEY or EXPO_PUBLIC_GEMINI_API_KEY in Vercel (Project Settings > Environment Variables), optionally EXPO_PUBLIC_VISION_API_URL and EXPO_PUBLIC_VISION_MODEL, then redeploy. You can still add classes manually below.";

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

// sw252: read picked/manipulated images as base64 without relying
// on FileSystem alone - on web/WKWebView the picker and
// ImageManipulator hand back blob:/data: URIs where
// readAsStringAsync silently returns empty/garbage (same class of
// bug as SettingsSheet's readUriBytes). Fetch-first for web
// schemes; FileSystem only as the native file:// path, with fetch
// as the last resort.
const BASE64_ALPHABET =
  'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

function bytesToBase64(bytes) {
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const b0 = bytes[i];
    const has1 = i + 1 < bytes.length;
    const has2 = i + 2 < bytes.length;
    const b1 = has1 ? bytes[i + 1] : 0;
    const b2 = has2 ? bytes[i + 2] : 0;
    out += BASE64_ALPHABET[b0 >> 2];
    out += BASE64_ALPHABET[((b0 & 3) << 4) | (b1 >> 4)];
    out += has1 ? BASE64_ALPHABET[((b1 & 15) << 2) | (b2 >> 6)] : '=';
    out += has2 ? BASE64_ALPHABET[b2 & 63] : '=';
  }
  return out;
}

async function readUriBase64(uri) {
  const fetchBase64 = async () =>
    bytesToBase64(new Uint8Array(await (await fetch(uri)).arrayBuffer()));
  const scheme = String(uri || '').split(':')[0].toLowerCase();
  if (
    scheme === 'blob' ||
    scheme === 'http' ||
    scheme === 'https' ||
    scheme === 'data'
  ) {
    return fetchBase64();
  }
  try {
    const base64 = await FileSystem.readAsStringAsync(uri, {
      encoding: FileSystem.EncodingType.Base64,
    });
    if (base64) return base64;
  } catch (e) {
    // Fall through to fetch.
  }
  return fetchBase64();
}

export default function TimetableScannerSheet({
  visible,
  onClose,
  showToast = null,
  onSaved = null,
}) {
  const palette = useTheme();
  const styles = palette === paletteLight ? stylesLight : stylesDark;
  const insets = useSafeAreaInsets();
  const keyboardHeight = useKeyboardHeight();
  const hasApiKey = Boolean(VISION_API_KEY);

  const [classes, setClasses] = useState([]);
  const [busy, setBusy] = useState(false);
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState(null);
  const seqRef = useRef(0);
  const nextId = useCallback(() => {
    seqRef.current += 1;
    return `tt-row-${seqRef.current}`;
  }, []);

  // Fresh sheet every open: rows cleared.
  useEffect(() => {
    if (!visible) return;
    setClasses([]);
    setBusy(false);
    setSaving(false);
    setStatus(null);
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
    async (base64, mimeType = 'image/jpeg') => {
      const endpoint = resolveVisionEndpoint();
      // sw252: Gemini's OpenAI-compatible endpoint can 400 on
      // strict response_format alongside image data - omit it for
      // googleapis.com and lean on the raw-JSON prompt instead
      // (parseLooseJsonObject already strips ```json fences).
      const isGemini = VISION_API_URL.includes('googleapis.com');
      const safeMime =
        mimeType && mimeType.startsWith('image/') ? mimeType : 'image/jpeg';
      const abortController = new AbortController();
      const timeoutId = setTimeout(
        () => abortController.abort(),
        VISION_TIMEOUT_MS,
      );
      let response;
      try {
        response = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${VISION_API_KEY}`,
        },
        body: JSON.stringify({
          model: VISION_MODEL,
          ...(isGemini ? {} : { response_format: { type: 'json_object' } }),
          messages: [
            { role: 'system', content: SYSTEM_PROMPT },
            {
              role: 'user',
              content: [
                {
                  type: 'text',
                  text: isGemini
                    ? 'Extract every class block from this timetable screenshot into the JSON format described. Return raw valid JSON only — no markdown fences, no commentary.'
                    : 'Extract every class block from this timetable screenshot into the JSON format described.',
                },
                {
                  type: 'image_url',
                  // sw272: Gemini's OpenAI-compatible endpoint
                  // rejects the OpenAI-only `detail` field (400).
                  image_url: {
                    url: `data:${safeMime};base64,${base64}`,
                    ...(isGemini ? {} : { detail: 'high' }),
                  },
                },
              ],
            },
          ],
        }),
          signal: abortController.signal,
        });
      } catch (e) {
        if (e?.name === 'AbortError' || /abort/i.test(e?.message || '')) {
          throw new Error(
            `Vision API request timed out after ${VISION_TIMEOUT_MS / 1000}s. Check your connection and try again.`,
          );
        }
        throw new Error(
          `Network error calling Vision API: ${e?.message || 'request failed'}`,
        );
      } finally {
        clearTimeout(timeoutId);
      }
      if (!response.ok) {
        // sw252: surface the API's exact error message + status
        // in the sheet's banner instead of a generic failure.
        let detail = '';
        try {
          const errBody = await response.json();
          detail =
            errBody?.error?.message ||
            errBody?.[0]?.error?.message ||
            '';
        } catch (e) {
          // Non-JSON error body; the status line below suffices.
        }
        throw new Error(
          detail
            ? `Vision API error (${response.status}): ${detail}`
            : `Vision API error (${response.status})`,
        );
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
      if (busy || saving) return;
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
        // size. sw252: if resizing fails for a file format, fall
        // back cleanly to the original picked asset, and read the
        // bytes via fetch (readUriBase64) instead of trusting
        // manipulator base64 - blob:/data: URIs on web/WKWebView
        // are where FileSystem and base64 fields come back empty.
        let imageUri = asset.uri;
        let mimeType = asset.mimeType || 'image/jpeg';
        try {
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
              base64: false,
            },
          );
          if (manipulated?.uri) {
            imageUri = manipulated.uri;
            mimeType = 'image/jpeg';
          }
        } catch (e) {
          console.warn(
            '[timetable] resize failed, scanning original photo:',
            e?.message || e,
          );
        }
        const base64 = await readUriBase64(imageUri);
        if (!base64) throw new Error('Could not read the picked photo.');
        const found = await extractClasses(base64, mimeType);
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
          text: `Found ${found.length} class${found.length === 1 ? '' : 'es'} — check the details below, then tap Save Timetable.`,
        });
      } catch (e) {
        console.warn('[timetable] scan failed:', e?.message || e);
        setStatus({
          tone: 'error',
          // sw252: show the exact failure (API message + HTTP
          // status, or the underlying load error), not a generic
          // "Scan failed" line.
          text: e?.message || 'Scan failed: something went wrong',
        });
      } finally {
        setBusy(false);
      }
    },
    [busy, saving, hasApiKey, extractClasses],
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

  // sw250: saving persists ONLY the weekly class list to
  // @ischedule/timetable/v1 via writeSavedTimetable. No Schedule
  // calendar events are created (the old event-creation loop and
  // semester controls are gone).
  const handleSave = useCallback(async () => {
    if (busy || saving) return;
    const valid = classes
      .map((row) => {
        const startMin = parseHHMM(row.startText) ?? row.startMin;
        let endMin = parseHHMM(row.endText) ?? row.endMin;
        if (endMin <= startMin) {
          endMin = Math.min(24 * 60 - 1, startMin + 30);
        }
        return {
          ...row,
          title: row.title.trim(),
          startMin,
          endMin,
        };
      })
      .filter((row) => row.title);
    if (!valid.length) {
      setStatus({ tone: 'error', text: 'Add at least one class first.' });
      return;
    }
    setSaving(true);
    try {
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
    } catch (e) {
      console.warn('[timetable] save failed:', e?.message || e);
      setSaving(false);
      setStatus({ tone: 'error', text: 'Could not save the timetable. Try again.' });
      return;
    }
    setSaving(false);
    if (showToast) showToast('Timetable saved');
    if (onSaved) onSaved();
    else onClose();
  }, [busy, saving, classes, showToast, onSaved, onClose]);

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
      presentationStyle="overFullScreen"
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
          <View style={styles.sheet}>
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
                { paddingBottom: Math.max(insets.bottom, 12) + spacing.lg },
              ]}
              keyboardShouldPersistTaps="handled"
              showsVerticalScrollIndicator={false}
            >
              <Text style={styles.intro}>
                Snap or pick a screenshot of your weekly timetable (NPal2 /
                Brightspace) and we’ll turn every class block into your
                weekly timetable.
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
                  disabled={busy || saving}
                  onPress={() => pickAndScan(false)}
                  style={({ pressed }) => [
                    styles.scanBtn,
                    pressed && styles.pressed,
                    (busy || saving) && styles.disabled,
                  ]}
                >
                  <Ionicons name="image-outline" size={20} color={palette.text} />
                  <Text style={styles.scanBtnText}>Photo library</Text>
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Take a timetable photo"
                  disabled={busy || saving}
                  onPress={() => pickAndScan(true)}
                  style={({ pressed }) => [
                    styles.scanBtn,
                    pressed && styles.pressed,
                    (busy || saving) && styles.disabled,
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
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Save Timetable"
                  disabled={busy || saving}
                  onPress={handleSave}
                  style={({ pressed }) => [
                    styles.saveBtn,
                    pressed && styles.pressed,
                    (busy || saving) && styles.disabled,
                  ]}
                >
                  <AccentGlossFill />
                  <Text style={styles.saveBtnText}>
                    {saving ? 'Saving…' : 'Save Timetable'}
                  </Text>
                </Pressable>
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
      // sw254: presented directly ON TOP of SettingsSheet
      // (its modal layer sits at zIndex 50) and every other sheet.
      zIndex: 9999,
      elevation: 9999,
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
      height: '100%',
      maxWidth: 640,
      alignSelf: 'center',
      flex: 1,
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
    saveBtn: {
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
    saveBtnText: {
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
