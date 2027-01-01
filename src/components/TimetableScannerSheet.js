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

// sw275: Image-to-Timetable scanner - FREE, keyless, on-device
// OCR. Pick/camera a timetable screenshot, normalize it to a
// max-1600px JPEG, then run tesseract.js locally in the browser
// (no Vision API, no API keys, nothing is uploaded) and turn
// the recognized words/boxes into the saved weekly timetable
// shown by TimetableViewSheet. Saving writes ONLY to
// @ischedule/timetable/v1 (writeSavedTimetable) - no Schedule
// calendar events are created. "+ Add class manually" is
// always available below the scan buttons.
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
    // sw295 Step C: one preset color per module prefix (first
    // code token), so sessions of the same module share a color.
    const prefix = row.title.toUpperCase().match(/[A-Z0-9]+/)?.[0] || '';
    const key = prefix.length >= 2 ? prefix : row.title.toUpperCase();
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

// === sw275 OCR PARSER START ===
// Keyless on-device OCR: tesseract.js words (with bounding
// boxes) -> editable class rows. sw295 NPal2 grid geometry:
// Step A day columns from weekday header spans (xMin/xMax), or
// 5 equal columns right of the Time axis when headers are
// cropped - every block's day comes from its xCenter, never a
// blanket Monday default. Step B left hour axis (strictly left
// of the first column) maps block top/bottom y to start/end
// minutes on the hourly bands; explicit printed HH:MM-HH:MM
// ranges still win. sw296: colored class boxes detected via
// <canvas> getImageData supply exact block bounds; only words
// inside each box form its class. sw297: when pixel detection
// finds < 2 blocks, a spatial 2D word-cluster parser (Time-axis
// X-boundary, header-row Y-boundary, 5 equal weekday columns,
// lines grouped by <=28px gaps) recovers the classes so pale
// cells never yield "No classes found". Step C module-code line = title, room
// line = location, lecturer-name lines ignored.
// Self-contained segment (also exercised by the sw275 harness).
const OCR_DAY_INDEX = {
  mon: 1,
  monday: 1,
  tue: 2,
  tues: 2,
  tuesday: 2,
  wed: 3,
  wednesday: 3,
  thu: 4,
  thur: 4,
  thurs: 4,
  thursday: 4,
  fri: 5,
  friday: 5,
  sat: 6,
  saturday: 6,
  sun: 7,
  sunday: 7,
};

function ocrCleanWord(text) {
  return String(text || '').replace(/[^A-Za-z]/g, '').toLowerCase();
}

function ocrDayFromWord(text) {
  return OCR_DAY_INDEX[ocrCleanWord(text)] || null;
}

// Accepts HH:MM, HH.MM, HHMM, HMM, 9AM, 1:30PM -> minutes|null.
function ocrTimeToMinutes(token) {
  const t = String(token || '')
    .trim()
    .replace(/[,;]+$/, '')
    .toUpperCase();
  const m = t.match(/^(\d{1,2})(?:[:.](\d{2})|(\d{2}))?(AM|PM)?$/);
  if (!m) return null;
  const hasMinutes = m[2] != null || m[3] != null;
  if (!hasMinutes && !m[4]) return null;
  let hour = Number(m[1]);
  const minute = Number(m[2] != null ? m[2] : m[3] != null ? m[3] : '0');
  if (minute > 59) return null;
  if (m[4]) {
    if (hour < 1 || hour > 12) return null;
    if (m[4] === 'PM' && hour !== 12) hour += 12;
    if (m[4] === 'AM' && hour === 12) hour = 0;
  } else if (hour > 23) {
    return null;
  }
  return hour * 60 + minute;
}

function ocrExtractTimeRange(text) {
  const re =
    /(\d{1,2}[:.]\d{2}\s*(?:AM|PM)?|\d{3,4}\s*(?:AM|PM)?|\d{1,2}\s*(?:AM|PM))\s*[-–—]\s*(\d{1,2}[:.]\d{2}\s*(?:AM|PM)?|\d{3,4}\s*(?:AM|PM)?|\d{1,2}\s*(?:AM|PM))/i;
  const m = String(text || '').match(re);
  if (!m) return null;
  const startMin = ocrTimeToMinutes(m[1]);
  const endMin = ocrTimeToMinutes(m[2]);
  if (startMin == null || endMin == null) return null;
  return { startMin, endMin, matched: m[0], index: m.index };
}

function ocrExtractLocation(text) {
  const s = String(text || '');
  const patterns = [
    /\b(?:Blk\.?|Block)\s*[\w-]+(?:\s*#\s?\d{1,2}-\d{1,2})?/i,
    /\bLecture\s+Theatre\b/i,
    /\bLT\s?\d+\b/i,
    /\b(?:Room|Venue)\s*[\w#:-]+/i,
    /\bOnline\b/i,
    /\bZoom\b/i,
    /#\s?\d{1,2}-\d{1,2}/,
  ];
  let best = null;
  for (const re of patterns) {
    const m = s.match(re);
    if (m && (best == null || m.index < best.index)) {
      best = {
        index: m.index,
        end: m.index + m[0].length,
        text: m[0].replace(/\s+/g, ' ').trim(),
      };
    }
  }
  if (!best) return { location: '', rest: s };
  // "#04-03" gains its block number ("22 #04-03") when present.
  if (best.text.startsWith('#') && best.index > 0) {
    const before = s.slice(0, best.index).match(/(\d+)\s*$/);
    if (before) {
      best = {
        index: best.index - before[0].length,
        end: best.end,
        text: `${before[1]} ${best.text}`,
      };
    }
  }
  const rest = `${s.slice(0, best.index)} ${s.slice(best.end)}`.trim();
  return { location: best.text, rest };
}

function ocrTitleFromRest(rest) {
  return rest
    .split(/\s+/)
    .filter(
      (tok) =>
        tok &&
        ocrDayFromWord(tok) == null &&
        ocrTimeToMinutes(tok) == null &&
        !/^[-–—]$/.test(tok),
    )
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim();
}

// sw296: build classes from colored-box bounds + the OCR words
// whose centers fall inside each box. Box top/bottom y maps to
// start/end minutes via the time-axis fit (explicit printed
// ranges inside the box win); day comes from the box x-center.
function classesFromColorBoxes(items, boxes, dayForX, minutesForY) {
  const snap30 = (v) => (v == null ? null : Math.round(v / 30) * 30);
  const out = [];
  for (const box of boxes || []) {
    if (!box || !(box.x1 > box.x0) || !(box.y1 > box.y0)) continue;
    const inside = items
      .filter(
        (it) =>
          it.cx >= box.x0 && it.cx <= box.x1 && it.cy >= box.y0 && it.cy <= box.y1,
      )
      .sort((a, b) => a.cy - b.cy || a.cx - b.cx);
    if (!inside.length) continue;
    const lines = [];
    for (const it of inside) {
      let line = null;
      for (const cand of lines) {
        if (Math.abs(it.cy - cand.cy) <= Math.max(8, cand.h * 0.6)) {
          line = cand;
          break;
        }
      }
      if (!line) {
        line = { words: [], cy: it.cy, h: it.h };
        lines.push(line);
      }
      line.words.push(it);
      line.h = Math.max(line.h, it.h);
    }
    lines.sort((a, b) => a.cy - b.cy);
    let title = '';
    let location = '';
    let explicitRange = null;
    for (const line of lines) {
      line.words.sort((a, b) => a.cx - b.cx);
      const lineText = line.words.map((w) => w.text).join(' ');
      const range = ocrExtractTimeRange(lineText);
      if (range && !explicitRange) explicitRange = range;
      let rest = lineText;
      if (range) {
        rest = `${lineText.slice(0, range.index)} ${lineText.slice(
          range.index + range.matched.length,
        )}`;
      }
      const loc = ocrExtractLocation(rest);
      if (loc.location && !location) location = loc.location;
      const cand = ocrTitleFromRest(loc.rest);
      if (!cand) continue;
      if (!title) {
        title = cand;
        continue;
      }
      const toks = cand.split(/\s+/).filter(Boolean);
      const lecturerLike =
        !loc.location &&
        toks.length >= 2 &&
        toks.length <= 4 &&
        toks.every((tok) => /^[A-Za-z][A-Za-z'.-]*$/.test(tok));
      if (lecturerLike && !location) continue;
      if (/\d/.test(cand)) title = `${title} ${cand}`.trim();
    }
    if (!title && !location) continue;
    const day = dayForX ? dayForX((box.x0 + box.x1) / 2) : null;
    if (!day) continue;
    let startMin;
    let endMin;
    if (explicitRange) {
      startMin = explicitRange.startMin;
      endMin = explicitRange.endMin;
    } else {
      if (!minutesForY) continue;
      const ys = minutesForY(box.y0);
      const ye = minutesForY(box.y1);
      if (ys == null || ye == null) continue;
      startMin = snap30(ys);
      endMin = snap30(ye);
    }
    if (endMin <= startMin) endMin = startMin + 60;
    out.push({
      title: title || location,
      location,
      dayOfWeek: day,
      startMin,
      endMin,
    });
  }
  const seen = new Set();
  const deduped = [];
  for (const c of out) {
    const key = `${c.title.toUpperCase()}|${c.dayOfWeek}|${c.startMin}`;
    if (seen.has(key)) continue;
    seen.add(key);
    deduped.push(c);
    if (deduped.length >= 80) break;
  }
  return deduped;
}
// sw297: spatial 2D OCR word-cluster fallback. Runs whenever
// pixel color-box detection finds < 2 blocks (e.g. pale NPal2
// cells the canvas pass missed): the Time-axis X-boundary and
// header-row Y-boundary are recovered from OCR words, the grid
// right of Time is divided into 5 weekday columns, header/axis
// words are filtered, remaining words are bucketed by column
// (horizontal center) and grouped within each column into
// blocks of vertically adjacent lines (gap <= 28px). Block
// top/bottom y map to start/end on the 8:00AM-5:00PM axis rows
// snapped to enclosing 60-minute slots (floor start, ceil end,
// minimum 60); module-code line = title, BLK line = location.
function classesFromSpatialClusters(items) {
  if (!Array.isArray(items) || !items.length) return [];
  const imgWidth = Math.max(...items.map((it) => it.x1));
  const minX = Math.min(...items.map((it) => it.x0));
  if (!(imgWidth > minX)) return [];

  // Merge split "1:00" + "PM" axis tokens.
  const byPos = items.slice().sort((a, b) => a.cy - b.cy || a.cx - b.cx);
  const merged = [];
  for (let i = 0; i < byPos.length; i += 1) {
    const it = byPos[i];
    const next = byPos[i + 1];
    if (
      next &&
      Math.abs(next.cy - it.cy) <= Math.max(8, it.h) &&
      /^\d{1,2}[:.]\d{2}$/.test(it.text.trim()) &&
      /^(AM|PM)$/i.test(next.text.trim())
    ) {
      merged.push({
        ...it,
        text: `${it.text.trim()}${next.text.trim().toUpperCase()}`,
        x1: next.x1,
        cx: (it.x0 + next.x1) / 2,
      });
      i += 1;
      continue;
    }
    merged.push(it);
  }

  // Time-axis X-boundary: the 8:00AM..6:00PM labels form the
  // leftmost time-token cluster (shared left edge); gridLeft is
  // that cluster's right edge, plus the "Time" caption when it
  // sits in the same gutter.
  const timeTokens = merged.filter(
    (it) => ocrTimeToMinutes(it.text) != null,
  );
  if (!timeTokens.length) return [];
  const minTimeX0 = Math.min(...timeTokens.map((it) => it.x0));
  const axisLabels = timeTokens.filter((it) => it.x0 <= minTimeX0 + 60);
  let gridLeft = minX;
  for (const it of axisLabels) gridLeft = Math.max(gridLeft, it.x1);
  for (const it of merged) {
    if (ocrCleanWord(it.text) === 'time' && it.x0 <= minX + 60) {
      gridLeft = Math.max(gridLeft, it.x1);
    }
  }
  if (!(imgWidth > gridLeft)) return [];

  // Header-row Y-boundary from the earliest weekday labels.
  const headerByDay = new Map();
  for (const it of items) {
    const d = ocrDayFromWord(it.text);
    if (d && (!headerByDay.has(d) || it.cy < headerByDay.get(d).cy)) {
      headerByDay.set(d, it);
    }
  }
  let headerBottom = null;
  if (headerByDay.size) {
    headerBottom = Math.max(...[...headerByDay.values()].map((it) => it.y1));
  }

  // Grid right edge: full image width, unless a Saturday header
  // column follows Friday - then Friday's right edge is its
  // header center plus half the Thu->Fri spacing, so the five
  // equal weekday columns span Mon..Fri only.
  let gridRight = imgWidth;
  const friH = headerByDay.get(5);
  const thuH = headerByDay.get(4);
  const satH = headerByDay.get(6);
  if (friH && thuH && satH && satH.cx > friH.cx && friH.cx > thuH.cx) {
    const friRight = friH.cx + (friH.cx - thuH.cx) / 2;
    if (friRight > gridLeft && friRight < gridRight) gridRight = friRight;
  }
  const colW = (gridRight - gridLeft) / 5;
  if (!(colW > 0)) return [];
  const dayForCx = (cx) =>
    Math.max(1, Math.min(5, Math.floor((cx - gridLeft) / colW) + 1));

  // 8:00AM-5:00PM axis row Y-positions -> linear minutes fit.
  const labelByMin = new Map();
  for (const it of axisLabels
    .slice()
    .sort((a, b) => a.cy - b.cy || a.cx - b.cx)) {
    const mins = ocrTimeToMinutes(it.text);
    if (mins != null && mins >= 480 && mins <= 1080 && !labelByMin.has(mins)) {
      labelByMin.set(mins, it.cy);
    }
  }
  const labelPoints = [];
  for (const pt of [...labelByMin.entries()]
    .map(([mins, y]) => ({ mins, y }))
    .sort((a, b) => a.y - b.y)) {
    if (
      !labelPoints.length ||
      pt.mins > labelPoints[labelPoints.length - 1].mins
    ) {
      labelPoints.push(pt);
    }
  }
  const minutesForY = (y) => {
    if (labelPoints.length < 2) return null;
    const first = labelPoints[0];
    const last = labelPoints[labelPoints.length - 1];
    const dy = last.y - first.y;
    if (!dy) return null;
    const slope = (last.mins - first.mins) / dy;
    if (!(slope > 0)) return null;
    return Math.max(
      0,
      Math.min(1439, Math.round(first.mins + (y - first.y) * slope)),
    );
  };
  const floor60 = (v) => (v == null ? null : Math.floor(v / 60) * 60);
  const ceil60 = (v) => (v == null ? null : Math.ceil(v / 60) * 60);

  // Filter header/time-axis words; bucket the rest by column.
  const byDayWords = new Map();
  for (const it of items) {
    if (it.cx < gridLeft) continue;
    if (ocrCleanWord(it.text) === 'time') continue;
    if (ocrDayFromWord(it.text) != null) continue;
    if (ocrTimeToMinutes(it.text) != null) continue;
    if (/^(AM|PM)$/i.test(it.text.trim())) continue;
    if (headerBottom != null && it.cy <= headerBottom) continue;
    const day = dayForCx(it.cx);
    if (!byDayWords.has(day)) byDayWords.set(day, []);
    byDayWords.get(day).push(it);
  }
  if (!byDayWords.size) return [];

  const out = [];
  for (let day = 1; day <= 5; day += 1) {
    const words = (byDayWords.get(day) || [])
      .slice()
      .sort((a, b) => a.cy - b.cy || a.cx - b.cx);
    if (!words.length) continue;
    // Visual lines first (same-line words share a baseline band).
    const lines = [];
    for (const it of words) {
      let line = null;
      for (const cand of lines) {
        if (Math.abs(it.cy - cand.cy) <= Math.max(8, cand.h * 0.6)) {
          line = cand;
          break;
        }
      }
      if (!line) {
        line = { words: [], cy: it.cy, h: it.h, y0: it.y0, y1: it.y1 };
        lines.push(line);
      }
      line.words.push(it);
      line.y0 = Math.min(line.y0, it.y0);
      line.y1 = Math.max(line.y1, it.y1);
      line.h = Math.max(line.h, it.h);
    }
    lines.sort((a, b) => a.y0 - b.y0);
    // Blocks: consecutive lines whose vertical gap is <= 28px.
    const blocks = [];
    for (const line of lines) {
      const prevBlock = blocks[blocks.length - 1];
      if (prevBlock && line.y0 - prevBlock.y1 <= 28) {
        prevBlock.lines.push(line);
        prevBlock.y1 = Math.max(prevBlock.y1, line.y1);
      } else {
        blocks.push({ lines: [line], y0: line.y0, y1: line.y1 });
      }
    }
    for (const block of blocks) {
      let title = '';
      let location = '';
      let explicitRange = null;
      for (const line of block.lines) {
        line.words.sort((a, b) => a.cx - b.cx);
        const lineText = line.words.map((w) => w.text).join(' ');
        const range = ocrExtractTimeRange(lineText);
        if (range && !explicitRange) explicitRange = range;
        let rest = lineText;
        if (range) {
          rest = `${lineText.slice(0, range.index)} ${lineText.slice(
            range.index + range.matched.length,
          )}`;
        }
        const loc = ocrExtractLocation(rest);
        if (loc.location && !location) location = loc.location;
        const cand = ocrTitleFromRest(loc.rest);
        if (!cand) continue;
        if (!title) {
          title = cand;
          continue;
        }
        const toks = cand.split(/\s+/).filter(Boolean);
        const lecturerLike =
          !loc.location &&
          toks.length >= 2 &&
          toks.length <= 4 &&
          toks.every((tok) => /^[A-Za-z][A-Za-z'.-]*$/.test(tok));
        if (lecturerLike && !location) continue;
        if (/\d/.test(cand)) title = `${title} ${cand}`.trim();
      }
      if (!title || title.replace(/[^A-Za-z]/g, '').length < 2) continue;
      let startMin;
      let endMin;
      if (explicitRange && explicitRange.endMin > explicitRange.startMin) {
        startMin = explicitRange.startMin;
        endMin = explicitRange.endMin;
      } else {
        startMin = floor60(minutesForY(block.y0));
        endMin = ceil60(minutesForY(block.y1));
        if (startMin == null || endMin == null) continue;
      }
      if (endMin <= startMin) endMin = startMin + 60;
      out.push({ title, location, dayOfWeek: day, startMin, endMin });
    }
  }
  out.sort(
    (a2, b2) => a2.dayOfWeek - b2.dayOfWeek || a2.startMin - b2.startMin,
  );
  const seen = new Set();
  const deduped = [];
  for (const c of out) {
    const key = `${c.title.toUpperCase()}|${c.dayOfWeek}|${c.startMin}`;
    if (seen.has(key)) continue;
    seen.add(key);
    deduped.push(c);
    if (deduped.length >= 80) break;
  }
  return deduped;
}
function classesFromOcr(data, boxes) {
  const rawWords =
    Array.isArray(data?.words) && data.words.length
      ? data.words
      : Array.isArray(data?.lines)
        ? data.lines.flatMap((l) =>
            Array.isArray(l?.words) ? l.words : [],
          )
        : [];
  const items = [];
  for (const w of rawWords) {
    const b = w?.bbox || {};
    const x0 = Number(b.x0);
    const y0 = Number(b.y0);
    const x1 = Number(b.x1);
    const y1 = Number(b.y1);
    const text = String(w?.text || '').trim();
    if (!text || ![x0, y0, x1, y1].every(Number.isFinite)) continue;
    items.push({
      text,
      x0,
      y0,
      x1,
      y1,
      cx: (x0 + x1) / 2,
      cy: (y0 + y1) / 2,
      h: Math.max(1, y1 - y0),
    });
  }
  if (!items.length) return []; // sw296: no fake line-based events

  // sw295 Step A: day columns from weekday header spans when
  // at least 3 headers were recognized; otherwise (cropped or
  // mis-OCR'd headers) five equal columns over the grid area
  // right of the Time axis, Mon=1..Fri=5. A block's day always
  // comes from its horizontal center - never a blanket day 1.
  const headerByDay = new Map();
  for (const it of items) {
    const d = ocrDayFromWord(it.text);
    if (d && (!headerByDay.has(d) || it.cy < headerByDay.get(d).cy)) {
      headerByDay.set(d, it);
    }
  }
  const headers = [...headerByDay.entries()]
    .map(([day, it]) => ({ day, cx: it.cx }))
    .sort((a, b) => a.cx - b.cx);
  let dayForX = null;
  let firstColLeft = null;
  if (headers.length >= 3) {
    const spans = headers.map((h, idx) => {
      const prev = headers[idx - 1];
      const next = headers[idx + 1];
      const left = prev
        ? (prev.cx + h.cx) / 2
        : h.cx - (next ? (next.cx - h.cx) / 2 : 50);
      const right = next
        ? (h.cx + next.cx) / 2
        : h.cx + (prev ? (h.cx - prev.cx) / 2 : 50);
      return { day: h.day, left, right };
    });
    firstColLeft = spans[0].left;
    dayForX = (x) => {
      for (const span of spans) {
        if (x > span.left && x <= span.right) return span.day;
      }
      return x <= spans[0].left ? spans[0].day : spans[spans.length - 1].day;
    };
  } else {
    const gridRight = Math.max(...items.map((it) => it.x1));
    const gridMinX = Math.min(...items.map((it) => it.x0));
    const leftBandMax = gridMinX + (gridRight - gridMinX) * 0.3;
    let gridLeft = gridMinX;
    for (const it of items) {
      if (ocrTimeToMinutes(it.text) != null && it.x1 <= leftBandMax) {
        gridLeft = Math.max(gridLeft, it.x1);
      }
    }
    const colW = (gridRight - gridLeft) / 5;
    if (colW > 0) {
      firstColLeft = gridLeft;
      dayForX = (x) => {
        const idx = Math.floor((x - gridLeft) / colW);
        return Math.max(1, Math.min(5, idx + 1));
      };
    }
  }

  // sw295 Step B: left time axis only - labels sit left of the
  // first day column (class-internal times inside the Monday
  // column must not corrupt the fit). Merge split "1:00"+"PM"
  // token pairs, then keep the monotonic increasing-downwards
  // label run for the linear y -> minutes fit.
  const labelByMin = new Map();
  {
    const byPos = items.slice().sort((a, b) => a.cy - b.cy || a.cx - b.cx);
    const mergedTokens = [];
    for (let i = 0; i < byPos.length; i += 1) {
      const it = byPos[i];
      const next = byPos[i + 1];
      if (
        next &&
        Math.abs(next.cy - it.cy) <= Math.max(8, it.h) &&
        /^\d{1,2}[:.]\d{2}$/.test(it.text.trim()) &&
        /^(AM|PM)$/i.test(next.text.trim())
      ) {
        mergedTokens.push({
          ...it,
          text: `${it.text.trim()}${next.text.trim().toUpperCase()}`,
          x1: next.x1,
          cx: (it.x0 + next.x1) / 2,
        });
        i += 1;
        continue;
      }
      mergedTokens.push(it);
    }
    for (const it of mergedTokens) {
      if (firstColLeft != null && it.x1 > firstColLeft + 4) continue;
      const mins = ocrTimeToMinutes(it.text);
      if (mins != null && !labelByMin.has(mins)) labelByMin.set(mins, it.cy);
    }
  }
  const labelPoints = [];
  for (const pt of [...labelByMin.entries()]
    .map(([mins, y]) => ({ mins, y }))
    .sort((a, b) => a.y - b.y)) {
    if (!labelPoints.length || pt.mins > labelPoints[labelPoints.length - 1].mins) {
      labelPoints.push(pt);
    }
  }
  const minutesForY = (y) => {
    if (labelPoints.length < 2) return null;
    const first = labelPoints[0];
    const last = labelPoints[labelPoints.length - 1];
    const dy = last.y - first.y;
    if (!dy) return null;
    const slope = (last.mins - first.mins) / dy;
    if (!(slope > 0)) return null;
    return Math.max(
      0,
      Math.min(1439, Math.round(first.mins + (y - first.y) * slope)),
    );
  };

  // sw296: colored-box path first - exact block bounds; only
  // words inside each box form its class. sw297: when pixel
  // detection returns < 2 blocks (pale cells missed), the
  // spatial 2D word-cluster fallback runs next so a scan with
  // OCR words never comes back as "No classes found"; the
  // word-geometry path below remains the last resort.
  if (Array.isArray(boxes) && boxes.length >= 2) {
    const boxed = classesFromColorBoxes(items, boxes, dayForX, minutesForY);
    if (boxed.length) return boxed;
  }
  const clustered = classesFromSpatialClusters(items);
  if (clustered.length) return clustered;

  // Group words into visual lines, then split at day boundaries.
  const sortedWords = items.slice().sort((a, b) => a.cy - b.cy || a.cx - b.cx);
  const lines = [];
  for (const it of sortedWords) {
    let line = null;
    for (const cand of lines) {
      if (Math.abs(it.cy - cand.cy) <= Math.max(8, cand.h * 0.6)) {
        line = cand;
        break;
      }
    }
    if (!line) {
      line = { words: [], cy: it.cy, h: it.h, y0: it.y0, y1: it.y1 };
      lines.push(line);
    }
    line.words.push(it);
    line.y0 = Math.min(line.y0, it.y0);
    line.y1 = Math.max(line.y1, it.y1);
    line.h = Math.max(line.h, it.h);
  }

  const segments = [];
  for (const line of lines) {
    line.words.sort((a, b) => a.cx - b.cx);
    let cur = [];
    const flush = () => {
      if (!cur.length) return;
      const words = cur.slice();
      segments.push({
        words,
        text: words.map((w) => w.text).join(' '),
        cx: words.reduce((sum, w) => sum + w.cx, 0) / words.length,
        cy: words.reduce((sum, w) => sum + w.cy, 0) / words.length,
        y0: Math.min(...words.map((w) => w.y0)),
        y1: Math.max(...words.map((w) => w.y1)),
        h: Math.max(...words.map((w) => w.h)),
      });
      cur = [];
    };
    for (const w of line.words) {
      if (cur.length && dayForX) {
        const prevWord = cur[cur.length - 1];
        if (dayForX(w.cx) !== dayForX(prevWord.cx)) flush();
      }
      cur.push(w);
    }
    flush();
  }
  segments.sort((a, b) => a.cy - b.cy || a.cx - b.cx);

  const classes = [];
  const lastIndexByDay = new Map();
  for (const seg of segments) {
    if (
      headers.length >= 3 &&
      seg.words.every((w) => ocrDayFromWord(w.text) != null)
    ) {
      continue;
    }
    // sw295: pure axis-label segments (incl. split "1:00"+"PM"
    // token pairs) are never classes.
    const allTime = seg.words.every(
      (w) =>
        ocrTimeToMinutes(w.text) != null ||
        /^(AM|PM)$/i.test(w.text) ||
        /^[-–—]$/.test(w.text),
    );
    if (allTime) continue;

    const range = ocrExtractTimeRange(seg.text);
    let rest = seg.text;
    if (range) {
      rest = `${seg.text.slice(0, range.index)} ${seg.text.slice(
        range.index + range.matched.length,
      )}`;
    }
    const loc = ocrExtractLocation(rest);
    const title = ocrTitleFromRest(loc.rest);
    const day =
      dayForX(seg.cx) ||
      ocrDayFromWord(seg.text) ||
      (classes.length ? classes[classes.length - 1].dayOfWeek : 1);
    const prev = lastIndexByDay.has(day)
      ? classes[lastIndexByDay.get(day)]
      : null;
    const gap = prev ? seg.y0 - prev._y1 : Infinity;
    const yStart = minutesForY(seg.y0);
    const yEnd = minutesForY(seg.y1);
    const snap30 = (v) => (v == null ? null : Math.round(v / 30) * 30);

    // A time-range-only line just under a title sets its times.
    if (range && !title && !loc.location && prev && gap <= Math.max(24, seg.h * 2)) {
      prev.startMin = range.startMin;
      prev.endMin = range.endMin;
      prev._y1 = Math.max(prev._y1, seg.y1);
      continue;
    }
    if (title.replace(/[^A-Za-z]/g, '').length < 2 && !loc.location) continue;

    const looksLikeModule =
      /\b[A-Z]{2,5}\s?\d{3,4}\b/.test(title) ||
      /\b(LEC|TUT|PRAC|LAB|SEM|LECTURE|TUTORIAL)\b/i.test(title);
    const isContinuation =
      Boolean(prev) &&
      !range &&
      !looksLikeModule &&
      gap <= Math.max(20, seg.h * 1.8);
    if (isContinuation) {
      // sw295 Step C: a bare person-name line between the module
      // line and the room line is the lecturer - keep it out of
      // the title (the room still lands in location).
      const titleTokens = title.split(/\s+/).filter(Boolean);
      const looksLikeLecturer =
        !loc.location &&
        !prev.location &&
        titleTokens.length >= 2 &&
        titleTokens.length <= 4 &&
        titleTokens.every((tok) => /^[A-Za-z][A-Za-z'.-]*$/.test(tok));
      if (loc.location && !prev.location) {
        prev.location = loc.location;
      } else if (looksLikeLecturer) {
        // lecturer name: ignore for title/location
      } else if (title && title !== loc.location) {
        prev.title = `${prev.title} ${title}`.trim();
      }
      if (yEnd != null) prev.endMin = Math.max(prev.endMin, snap30(yEnd));
      prev._y1 = Math.max(prev._y1, seg.y1);
      continue;
    }

    // sw295 Step B: geometry-derived times snap to the 30-minute
    // grid rows; explicit printed ranges win untouched above.
    let startMin = range ? range.startMin : snap30(yStart);
    let endMin = range ? range.endMin : snap30(yEnd);
    if (startMin == null) {
      startMin = prev ? prev.endMin : 540;
      endMin = startMin + 60;
    }
    if (endMin == null || endMin <= startMin) endMin = startMin + 60;
    classes.push({
      title: title || loc.location || 'Class',
      location: loc.location,
      dayOfWeek: day,
      startMin,
      endMin,
      _y1: seg.y1,
    });
    lastIndexByDay.set(day, classes.length - 1);
  }

  const seen = new Set();
  const out = [];
  for (const c of classes) {
    const key = `${c.title.toUpperCase()}|${c.dayOfWeek}|${c.startMin}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({
      title: c.title,
      location: c.location,
      dayOfWeek: c.dayOfWeek,
      startMin: c.startMin,
      endMin: c.endMin,
    });
    if (out.length >= 80) break;
  }
  return out;
}

// sw296/sw297: detect contiguous saturated/colored class-cell
// rectangles (pastel cyan + pastel yellow NPal2 blocks) on a
// <canvas> via getImageData, ignoring white/light-grey grid
// background. Sampled on a 4px grid with union-find components;
// returns exact [x0,y0,x1,y1] boxes in image pixels.
async function detectColoredClassBoxes(imageDataUrl) {
  if (typeof document === 'undefined' || typeof Image === 'undefined') {
    return [];
  }
  let img;
  try {
    img = await new Promise((resolve, reject) => {
      const im = new Image();
      im.onload = () => resolve(im);
      im.onerror = () => reject(new Error('image load failed'));
      im.src = imageDataUrl;
    });
  } catch (e) {
    return [];
  }
  const w = img.naturalWidth || img.width || 0;
  const h = img.naturalHeight || img.height || 0;
  if (!w || !h) return [];
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return [];
  ctx.drawImage(img, 0, 0, w, h);
  let imageData;
  try {
    imageData = ctx.getImageData(0, 0, w, h);
  } catch (e) {
    return [];
  }
  const px = imageData.data;
  const STEP = 4;
  const gw = Math.ceil(w / STEP);
  const gh = Math.ceil(h / STEP);
  const colored = new Uint8Array(gw * gh);
  for (let gy = 0; gy < gh; gy += 1) {
    for (let gx = 0; gx < gw; gx += 1) {
      const x = Math.min(w - 1, gx * STEP + 1);
      const y = Math.min(h - 1, gy * STEP + 1);
      const idx = (y * w + x) * 4;
      const r = px[idx];
      const g = px[idx + 1];
      const b = px[idx + 2];
      const a = px[idx + 3];
      if (a < 128) continue;
      const mx = Math.max(r, g, b);
      const mn = Math.min(r, g, b);
      // sw297 pastel NPal2 cells: cyan R<180,G>210,B>210 and
      // yellow R>210,G>210,B<180 (white/light-grey grid fails
      // both); strongly saturated cells still pass as before.
      const isPastelCyan = r < 180 && g > 210 && b > 210;
      const isPastelYellow = r > 210 && g > 210 && b < 180;
      const isSaturated = mx - mn >= 40 && mx >= 80;
      if (isPastelCyan || isPastelYellow || isSaturated) {
        colored[gy * gw + gx] = 1;
      }
    }
  }
  const parent = new Int32Array(gw * gh);
  for (let i2 = 0; i2 < parent.length; i2 += 1) parent[i2] = i2;
  const findRoot = (v) => {
    let root = v;
    while (parent[root] !== root) root = parent[root];
    while (parent[v] !== root) {
      const nxt = parent[v];
      parent[v] = root;
      v = nxt;
    }
    return root;
  };
  const unionSets = (p, q) => {
    const rp = findRoot(p);
    const rq = findRoot(q);
    if (rp !== rq) parent[rq] = rp;
  };
  for (let gy = 0; gy < gh; gy += 1) {
    for (let gx = 0; gx < gw; gx += 1) {
      const idx = gy * gw + gx;
      if (!colored[idx]) continue;
      if (gx > 0 && colored[idx - 1]) unionSets(idx, idx - 1);
      if (gy > 0 && colored[idx - gw]) unionSets(idx, idx - gw);
    }
  }
  const comps = new Map();
  for (let gy = 0; gy < gh; gy += 1) {
    for (let gx = 0; gx < gw; gx += 1) {
      const idx = gy * gw + gx;
      if (!colored[idx]) continue;
      const root = findRoot(idx);
      let c = comps.get(root);
      if (!c) {
        c = { minGx: gx, maxGx: gx, minGy: gy, maxGy: gy, count: 0 };
        comps.set(root, c);
      }
      c.minGx = Math.min(c.minGx, gx);
      c.maxGx = Math.max(c.maxGx, gx);
      c.minGy = Math.min(c.minGy, gy);
      c.maxGy = Math.max(c.maxGy, gy);
      c.count += 1;
    }
  }
  const boxes = [];
  for (const c of comps.values()) {
    const x0 = c.minGx * STEP;
    const y0 = c.minGy * STEP;
    const x1 = Math.min(w, (c.maxGx + 1) * STEP);
    const y1 = Math.min(h, (c.maxGy + 1) * STEP);
    if (x1 - x0 < 48 || y1 - y0 < 28) continue;
    const fill = c.count / ((c.maxGx - c.minGx + 1) * (c.maxGy - c.minGy + 1));
    if (fill < 0.5) continue;
    boxes.push({ x0, y0, x1, y1 });
  }
  boxes.sort((a2, b2) => a2.y0 - b2.y0 || a2.x0 - b2.x0);
  return boxes;
}

// Run tesseract.js entirely on-device (web worker). The
// dynamic import keeps the engine out of the initial bundle
// until a scan is actually tapped.
async function scanTimetableImage(imageDataUrl, onProgress) {
  // sw296/sw297: colored-box detection runs alongside OCR; boxes
  // map words/times geometrically, and < 2 boxes falls back to
  // the spatial 2D word-cluster parser inside classesFromOcr.
  const boxesPromise = detectColoredClassBoxes(imageDataUrl).catch(() => []);
  const mod = await import('tesseract.js');
  const Tesseract = mod.default || mod;
  const { data } = await Tesseract.recognize(imageDataUrl, 'eng', {
    logger: (message) => {
      if (message && message.status === 'recognizing text' && onProgress) {
        onProgress(
          Math.max(0, Math.min(100, Math.round((message.progress || 0) * 100))),
        );
      }
    },
  });
  const boxes = await boxesPromise;
  return classesFromOcr(data, boxes);
}
// === sw275 OCR PARSER END ===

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

  const [classes, setClasses] = useState([]);
  const [busy, setBusy] = useState(false);
  const [scanProgress, setScanProgress] = useState(null);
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
    setScanProgress(null);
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
        if (Platform.OS !== 'web') {
          setStatus({
            tone: 'error',
            text: 'On-device OCR scanning runs in the web app. Tap "+ Add class manually" to type classes in here.',
          });
          return;
        }
        setBusy(true);
        setScanProgress(0);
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
        const safeMime =
          mimeType && mimeType.startsWith('image/') ? mimeType : 'image/jpeg';
        const ocrClasses = await scanTimetableImage(
          `data:${safeMime};base64,${base64}`,
          (pct) => setScanProgress(pct),
        );
        const found = normalizeExtractedClasses(ocrClasses, nextId);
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
        setScanProgress(null);
      }
    },
    [busy, saving, nextId],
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
          <View
            style={[
              styles.sheet,
              {
                // sw296: clear of Dynamic Island/status bar.
                paddingTop: Math.max(insets.top, Platform.OS === 'web' ? 54 : 16),
                paddingBottom: Math.max(insets.bottom, 16),
              },
            ]}
          >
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
                weekly timetable. Scanning runs entirely on your
                device (OCR) — no API key needed.
              </Text>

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
                    {busy && scanProgress != null
                      ? `Scanning timetable... ${scanProgress}%`
                      : status.text}
                  </Text>
                </View>
              ) : null}

              {busy && scanProgress != null ? (
                <View style={styles.progressTrack}>
                  <View
                    style={[
                      styles.progressFill,
                      { width: `${scanProgress}%` },
                    ]}
                  />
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
    progressTrack: {
      height: 6,
      borderRadius: 3,
      backgroundColor: palette.surface2,
      overflow: 'hidden',
    },
    progressFill: {
      height: '100%',
      borderRadius: 3,
      backgroundColor: palette.accentText,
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
