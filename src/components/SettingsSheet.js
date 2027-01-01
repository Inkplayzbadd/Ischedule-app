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
  Image,
  Platform,
  useWindowDimensions,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { MENU_POPOVER, palette, radius, spacing, paletteLight, useTheme } from '../theme';
import AnchoredPopover, { MenuRow } from './AnchoredPopover';
import SheetHeader from './SheetHeader';
import AccentGlossFill, { GlossSheenFill } from './AccentGlossFill';
import TimetableScannerSheet from './TimetableScannerSheet';
import { EXPAND_LAYOUT_SPRING, SHEET_SLIDE_SPRING, animateExpand } from '../utils/motion';
import useInstantPress from '../utils/useInstantPress';
import * as ImagePicker from 'expo-image-picker';
import * as DocumentPicker from 'expo-document-picker';
import * as FileSystem from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';
import * as ImageManipulator from 'expo-image-manipulator';
import { buildPdfFromItems, base64ToBytes, bytesToBase64, canEmbedImageBytes, classifyFileAsset, displaySizeForOrientation, readJpegOrientation, readJpegSize, sniffImageFormat } from '../utils/pdfConvert';
import { startAlarmChime } from '../utils/alarmKit';
import { unlockAlarmAudio } from '../utils/alarmSounds';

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
  // The knob is a plain ABSOLUTE view positioned by `left`, kept
  // as a sibling OUTSIDE the animated track fill. Every previous
  // arrangement (transform child, layout-flow child, marginLeft
  // child of the Animated.View track) was not painting on iOS,
  // leaving knob-less green pills in both themes.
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
    <View style={styles.switchTrackWrap}>
      <Animated.View
        style={[
          styles.switchTrackFill,
          {
            backgroundColor: anim.interpolate({
              inputRange: [0, 1],
              outputRange: ['rgba(120, 120, 128, 0.32)', '#34C759'],
            }),
          },
        ]}
      />
      <View style={[styles.switchKnob, { left: 2 + knobX }]} />
    </View>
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
  const valueRef = useRef(null);
  const anchorRef = useRef(null);

  const toggle = () => {
    if (open) {
      setOpen(false);
      return;
    }
    if (anchorRef.current) setAnchor(anchorRef.current);
    setOpen(true);
    // sw170: anchor to the right-side value+chevron segment
    // (not the whole row), so the dropdown drops from the
    // right side of the row instead of the middle of the screen.
    (valueRef.current || triggerRef.current)?.measureInWindow?.((px, py, w, h) => {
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
          (valueRef.current || triggerRef.current)?.measureInWindow?.((px, py, w, h) => {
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
        <View ref={valueRef} style={styles.selectorValueWrap}>
          <Text style={styles.selectorValue} numberOfLines={1}>
            {current.label}
          </Text>
          <Ionicons
            name={open ? 'chevron-up' : 'chevron-down'}
            size={18}
            color={palette.textFaint}
            style={styles.selectorChevronIcon}
          />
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
        {options.map((option, index) => {
          const selected = option.key === value;
          return (
            <MenuRow
              key={option.key}
              label={option.label}
              icon={option.icon}
              selected={selected}
              showCheckSlot
              divider={index !== options.length - 1}
              accessibilityLabel={`${label}: ${option.label}`}
              onPress={() => {
                onSelect(option.key);
                setOpen(false);
              }}
            />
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
/* ---------------- Images/files to PDF helpers ---------------- */

async function readUriBytes(uri) {
  // sw163: on web, picker/manipulator URIs are blob:/data: and
  // FileSystem.readAsStringAsync returns empty/garbage for them
  // WITHOUT throwing - the old FileSystem-first order silently
  // produced empty bytes, so web photos never embedded and only
  // text pages survived. Fetch-first for web schemes; native
  // file/content/ph URIs still go through FileSystem.
  const fetchBytes = async () => new Uint8Array(await (await fetch(uri)).arrayBuffer());
  const scheme = String(uri || '').split(':')[0].toLowerCase();
  if (scheme === 'blob' || scheme === 'http' || scheme === 'https' || scheme === 'data') {
    return fetchBytes();
  }
  try {
    const base64 = await FileSystem.readAsStringAsync(uri, {
      encoding: FileSystem.EncodingType.Base64,
    });
    if (base64) return base64ToBytes(base64);
  } catch (e) {
    // Fall through to fetch.
  }
  return fetchBytes();
}


const IMAGE_MIME_BY_EXT = {
  jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png',
  heic: 'image/heic', heif: 'image/heif', webp: 'image/webp', gif: 'image/gif',
};

function imageMimeForAsset(asset) {
  if (asset?.mimeType) return asset.mimeType;
  const name = String(asset?.fileName || asset?.name || asset?.uri || '');
  const ext = name.split(/[?#]/)[0].split('.').pop()?.toLowerCase();
  return IMAGE_MIME_BY_EXT[ext] || 'image/jpeg';
}

// sw244: explicit EXIF correction ops for every orientation
// 1-8 (rotations AND horizontal flips). The mirrored
// orientations (2, 4, 5, 7) all include a horizontal flip;
// 4 is flip-horizontal + rotate-180 (= flip vertical), 5 is
// flip-horizontal + rotate -90 (transpose), 7 is flip-
// horizontal + rotate 90 (transverse).
function exifCorrectionOps(orientation) {
  const flipHorizontal = { flip: ImageManipulator.FlipType.Horizontal };
  switch (orientation) {
    case 2:
      return [flipHorizontal];
    case 3:
      return [{ rotate: 180 }];
    case 4:
      return [flipHorizontal, { rotate: 180 }];
    case 5:
      return [flipHorizontal, { rotate: -90 }];
    case 6:
      return [{ rotate: 90 }];
    case 7:
      return [flipHorizontal, { rotate: 90 }];
    case 8:
      return [{ rotate: -90 }];
    default:
      return [];
  }
}

// sw244: transcoded output dimensions (from manipulateAsync)
// must match the intended EXIF-displayed aspect ratio. 3%
// tolerance covers rounding on downscaled outputs.
function aspectMatchesIntent(width, height, intendedW, intendedH) {
  if (!width || !height || !intendedW || !intendedH) return true;
  const actual = width / height;
  const intended = intendedW / intendedH;
  return Math.abs(actual - intended) / intended <= 0.03;
}

async function preparePdfPayload(item) {
  if (item.kind === 'text') {
    let text = '';
    try {
      text = await FileSystem.readAsStringAsync(item.uri, {
        encoding: FileSystem.EncodingType.UTF8,
      });
    } catch (e) {
      text = await (await fetch(item.uri)).text();
    }
    return { kind: 'text', text, title: item.name };
  }
  if (item.kind === 'pdf') {
    return { kind: 'pdf', bytes: await readUriBytes(item.uri), name: item.name };
  }
  // Decide by the actual bytes, not the (unreliable) mimeType tag.
  // Sane-size JPEG/PNG embeds directly; HEIC/HEIF/WebP/GIF, mislabelled
  // files and very large images must be transcoded via ImageManipulator.
  // A single strategy failing used to kill the WHOLE conversion (one
  // camera HEIC = "Conversion failed"), so try three in order:
  //   1. manipulate the picked uri straight to JPEG
  //   2. copy the bytes to a cache file with the sniffed extension,
  //      then manipulate that (picked URIs are sometimes
  //      extension-less / awkward for the native loader)
  //   3. manipulate to PNG with a forced downscale (different native
  //      encode path, guaranteed non-empty actions)
  const raw = await readUriBytes(item.uri);
  const sniffed = sniffImageFormat(raw);
  // sw244: read the JPEG EXIF orientation (1-8) before any
  // transcoding, plus the stored pixel size, so the intended
  // DISPLAY size (axes swapped for orientations 5-8) is known
  // for fitting and for verifying transcode outputs.
  const orientation = sniffed === 'jpg' ? readJpegOrientation(raw) : 1;
  const storedSize = sniffed === 'jpg' ? readJpegSize(raw) : null;
  const intendedSize = storedSize
    ? displaySizeForOrientation(storedSize.width, storedSize.height, orientation)
    : null;
  // Direct embed only when pdf-lib can really embed the bytes
  // (some JPEGs sniff fine but embedJpg throws) - otherwise fall
  // through to the transcode attempts below (sw154). EXIF-
  // rotated JPEGs (orientation != 1: portrait phone photos
  // stored as landscape pixels) must also transcode so the
  // rotation is baked in - the PDF page then matches the
  // photo: portrait page for portrait photos, landscape only
  // for genuinely horizontal ones (sw166).
  if ((sniffed === 'jpg' || sniffed === 'png') && raw.length <= 12 * 1024 * 1024 && (await canEmbedImageBytes(raw, sniffed)) && (sniffed === 'png' || orientation === 1)) {
    return {
      kind: 'image',
      bytes: raw,
      format: sniffed,
      name: item.name,
      ...(intendedSize
        ? { intendedWidth: intendedSize.width, intendedHeight: intendedSize.height }
        : {}),
    };
  }
  // Web browsers cannot decode HEIC/HEIF at all (canvas
  // included), so the transcode attempts below always fail for
  // HEIC in preview/desktop browsers. Decode with libheif
  // (heic2any, lazy-loaded web-only) first (sw162).
  if (Platform.OS === 'web' && (sniffed === 'heic' || sniffed === 'other')) {
    try {
      const heic2any = (await import('heic2any')).default;
      const part = await heic2any({
        blob: new Blob([raw], { type: 'image/heic' }),
        toType: 'image/jpeg',
        quality: 0.92,
      });
      const partBlob = Array.isArray(part) ? part[0] : part;
      const bytes = new Uint8Array(await partBlob.arrayBuffer());
      if (bytes.length && sniffImageFormat(bytes) === 'jpg') {
        // sw244: decoded bytes may still carry EXIF orientation -
        // declare the intended display dims; buildPdfFromItems
        // applies the PDF-level correction matrix for any
        // residual orientation != 1 (below, the manipulator
        // cannot decode HEIC on web to fix it instead).
        const decodedOrientation = readJpegOrientation(bytes);
        const decodedSize = readJpegSize(bytes);
        const decodedIntended = decodedSize
          ? displaySizeForOrientation(decodedSize.width, decodedSize.height, decodedOrientation)
          : null;
        return {
          kind: 'image',
          bytes,
          format: 'jpg',
          name: item.name,
          ...(decodedIntended
            ? { intendedWidth: decodedIntended.width, intendedHeight: decodedIntended.height }
            : {}),
        };
      }
    } catch (e) {
      console.warn('[pdf] heic2any decode failed, trying transcode:', item.name, e?.message || e);
    }
  }
  // sw244: fit against the intended DISPLAY size when known
  // (stored size + EXIF), else the picker-reported size. The
  // resize is single-dimension (long edge only) so it scales
  // proportionally whatever the decoder orientation is - never
  // distorting a raw-stored canvas into the display aspect,
  // which would defeat the output-dimension verification below.
  const srcW = intendedSize?.width || item.width || 0;
  const srcH = intendedSize?.height || item.height || 0;
  const longest = Math.max(srcW, srcH);
  const fitOps = (maxEdge) => {
    if (longest > maxEdge) {
      return [
        srcW >= srcH
          ? { resize: { width: maxEdge } }
          : { resize: { height: maxEdge } },
      ];
    }
    return [];
  };
  // sw244: never pass an empty actions array to manipulateAsync
  // for an EXIF-rotated/mirrored source - a non-empty transform
  // forces the canvas/native bake so the re-encoded JPEG has
  // EXIF orientation 1 and upright pixels (an empty pass-through
  // can copy the stored bytes, EXIF and all, into pdf-lib).
  const bakeOps = (ops) => {
    if (ops.length || orientation === 1) return ops;
    if (intendedSize) {
      return [
        intendedSize.width >= intendedSize.height
          ? { resize: { width: intendedSize.width } }
          : { resize: { height: intendedSize.height } },
      ];
    }
    if (srcW > 0) return [{ resize: { width: srcW } }];
    const flipHorizontal = { flip: ImageManipulator.FlipType.Horizontal };
    return [flipHorizontal, { flip: ImageManipulator.FlipType.Horizontal }];
  };
  // Explicit EXIF correction (rotate/flip per orientation),
  // then the same fit/bake sizing. Used as a verified fallback
  // for platforms whose decoder/manipulator does NOT bake EXIF
  // itself - on auto-orienting platforms (web <img> canvas draw,
  // iOS manipulator) the plain bake already produces the display
  // pixels and applying these ops again would double-correct
  // (sideways/mirrored), so they only run when the bake output
  // dimensions fail verification.
  const correctiveOps = () => [
    ...exifCorrectionOps(orientation),
    ...bakeOps(fitOps(3200)),
  ];
  const asJpeg = async (uri, ops) => {
    const m = await ImageManipulator.manipulateAsync(uri, ops, {
      compress: 0.9,
      format: ImageManipulator.SaveFormat.JPEG,
    });
    // sw244: carry the manipulateAsync output dimensions so the
    // caller can verify them against the intended display size.
    return {
      bytes: await readUriBytes(m.uri),
      format: 'jpg',
      width: m.width || 0,
      height: m.height || 0,
    };
  };
  const asJpegFromCache = async (ops) => {
    const ext = sniffed === 'heic' ? 'heic' : sniffed === 'png' ? 'png' : 'jpg';
    const tmpUri = `${FileSystem.cacheDirectory}pdf-src-${Date.now()}.${ext}`;
    try {
      await FileSystem.writeAsStringAsync(tmpUri, bytesToBase64(raw), {
        encoding: FileSystem.EncodingType.Base64,
      });
      return await asJpeg(tmpUri, ops);
    } finally {
      FileSystem.deleteAsync(tmpUri, { idempotent: true }).catch(() => {});
    }
  };
  const asPng = async (ops) => {
    const m = await ImageManipulator.manipulateAsync(item.uri, ops, {
      format: ImageManipulator.SaveFormat.PNG,
    });
    return {
      bytes: await readUriBytes(m.uri),
      format: 'png',
      width: m.width || 0,
      height: m.height || 0,
    };
  };
  const pngOps = () => {
    const fit = fitOps(3200);
    if (fit.length) return fit;
    return [{ resize: srcH > srcW ? { height: 2400 } : { width: 2400 } }];
  };
  // sw244: attempt chain - platform bake first (web canvas / iOS
  // manipulator already apply EXIF on decode, and a non-empty
  // ops array forces the re-encode bake), then the explicit
  // EXIF correction ops for decoders that return raw stored
  // pixels. The dimension verification in the loop below
  // rejects a bake that kept the stored (sideways) axes so the
  // corrective attempt gets its turn. Orientation-1 sources
  // keep the original three attempts unchanged.
  const attempts = [() => asJpeg(item.uri, bakeOps(fitOps(3200)))];
  if (orientation !== 1) {
    attempts.push(() => asJpeg(item.uri, correctiveOps()));
  }
  attempts.push(() => asJpegFromCache(bakeOps(fitOps(3200))));
  if (orientation !== 1) {
    attempts.push(() => asJpegFromCache(correctiveOps()));
  }
  attempts.push(() => asPng(pngOps()));
  if (orientation !== 1) {
    attempts.push(() => asPng([...exifCorrectionOps(orientation), ...pngOps()]));
  }
  let lastErr = null;
  for (const attempt of attempts) {
    try {
      const r = await attempt();
      // sw163: an attempt that "succeeds" with empty/mismatched
      // bytes (web FileSystem quirks) must not short-circuit the
      // fallback chain - validate before accepting.
      if (!r.bytes || !r.bytes.length) throw new Error('empty transcode output');
      const rsniff = sniffImageFormat(r.bytes);
      if (r.format === 'jpg' && rsniff !== 'jpg') throw new Error(`transcode sniff mismatch: ${rsniff}`);
      if (r.format === 'png' && rsniff !== 'png') throw new Error(`transcode sniff mismatch: ${rsniff}`);
      // sw244: verify the transcoded output dimensions returned
      // by manipulateAsync against the intended EXIF-displayed
      // aspect (e.g. height > width for a portrait selfie). A
      // mismatch means this attempt kept the stored pixels
      // sideways - reject it so the explicit correction attempt
      // runs instead of embedding a rotated/mirrored page.
      if (
        orientation !== 1 &&
        intendedSize &&
        r.width &&
        r.height &&
        !aspectMatchesIntent(r.width, r.height, intendedSize.width, intendedSize.height)
      ) {
        throw new Error(
          `transcode dimensions ${r.width}x${r.height} do not match intended ${intendedSize.width}x${intendedSize.height} (EXIF orientation ${orientation})`,
        );
      }
      return {
        kind: 'image',
        bytes: r.bytes,
        format: r.format,
        name: item.name,
        intendedWidth: intendedSize?.width || r.width || undefined,
        intendedHeight: intendedSize?.height || r.height || undefined,
      };
    } catch (e) {
      lastErr = e;
      console.warn('[pdf] image transcode attempt failed:', item.name, e?.message || e);
    }
  }
  // Last resort (sw162/sw163): anything that decodes as
  // strictly-valid UTF-8 readable text still becomes PDF text
  // pages instead of failing. Known binary images (jpg/png/
  // heic sniff) never take this path - binary data previously
  // slipped through a loose printable-ratio check and rendered
  // as garbage text pages instead of photos.
  if (sniffed !== 'jpg' && sniffed !== 'png' && sniffed !== 'heic') {
    try {
      const text = new TextDecoder('utf-8', { fatal: true }).decode(raw);
      const sample = text.slice(0, 4096);
      let bad = 0;
      for (const ch of sample) {
        const c = ch.charCodeAt(0);
        if (c < 32 && c !== 9 && c !== 10 && c !== 13) bad += 1;
      }
      if (text.trim() && sample.length && bad / sample.length < 0.02) {
        return { kind: 'text', text, title: item.name };
      }
    } catch (e) {}
  }
  throw lastErr || new Error('Could not process image');
}

export default function SettingsSheet({ visible, origin, startView, settings = {}, onToggleSetting = () => {}, onSelect, onClose, addEvent = null, showToast = null }) {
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
  // sw169: freeze the morph target size when the sheet opens.
  // Binding it live to useWindowDimensions made the whole sheet
  // (and the Convert button pinned at its bottom) resize/clip
  // for a few frames every time the photo/file picker opened
  // and dismissed (web viewport dimensions jitter meanwhile).
  const frozenSizeRef = useRef({ width: windowWidth, height: windowHeight });
  const prevVisibleRef = useRef(false);
  if (visible && !prevVisibleRef.current) {
    frozenSizeRef.current = { width: windowWidth, height: windowHeight };
  }
  prevVisibleRef.current = visible;
  // Images/files to PDF card (below Starting screen): picked items
  // waiting to be converted, plus convert progress/status.
  const [pdfItems, setPdfItems] = useState([]);
  const [pdfBusy, setPdfBusy] = useState(false);
  // sw248: Image-to-Timetable scanner sheet (opened from the
  // card below Images to PDF; addEvent/showToast come from App).
  const [timetableScannerOpen, setTimetableScannerOpen] = useState(false);
  const [pdfStatus, setPdfStatus] = useState(null);
  // Last converted PDF, kept for the Download button (sw154).
  const [pdfResult, setPdfResult] = useState(null);
  const pdfSeqRef = useRef(0);
  // sw180: main sheet ScrollView ref + the PDF card's Y in the
  // scroll content, so adding items can auto-scroll the card
  // (and its Convert button) fully into view.
  const bodyScrollRef = useRef(null);
  const pdfCardYRef = useRef(0);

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
    // sw224: the shared sheet spring drives the morph (slightly
    // underdamped, so the surface lands with a whisper of
    // overshoot like a native sheet). The morph surface itself is
    // the backdrop here — its colour/opacity travel with progress.
    let settled = false;
    animateExpand(progress, 1, {
      spring: SHEET_SLIDE_SPRING,
      useNativeDriver: false,
    }).start(() => {
      settled = true;
    });
    // Safety: if the spring's completion is ever lost on iOS, the
    // morph would strand invisible at progress 0. Force the
    // resting frame instead of staying dead (never while closing).
    const safety = setTimeout(() => {
      if (!settled && !closingRef.current) progress.setValue(1);
    }, 1400);
    return () => clearTimeout(safety);
  }, [visible, progress]);

  const appendPdfItems = useCallback((next) => {
    if (!next.length) return;
    setPdfItems((prev) => {
      const have = new Set(prev.map((item) => item.uri));
      return [...prev, ...next.filter((item) => !have.has(item.uri))];
    });
    // sw180: once the new rows lay out, nudge the sheet so the
    // whole Images to PDF card (Convert button included, now
    // directly under the upload box) is fully visible.
    setTimeout(() => {
      if (bodyScrollRef.current && pdfCardYRef.current > 0) {
        bodyScrollRef.current.scrollTo({
          y: Math.max(0, pdfCardYRef.current - spacing.sm),
          animated: true,
        });
      }
    }, 60);
  }, []);

  const handleAddPdfPhotos = useCallback(async () => {
    try {
      const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!permission.granted) {
        setPdfStatus({ tone: 'error', text: 'Photo access is off. Turn it on in Settings to add photos.' });
        return;
      }
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        allowsMultipleSelection: true,
        quality: 1,
        exif: false,
      });
      if (result.canceled || !result.assets?.length) return;
      appendPdfItems(result.assets.map((asset) => ({
        id: (pdfSeqRef.current += 1),
        kind: 'image',
        uri: asset.uri,
        name: asset.fileName || asset.name || 'Photo',
        mimeType: imageMimeForAsset(asset),
        width: asset.width || 0,
        height: asset.height || 0,
      })));
      setPdfStatus(null);
    } catch (e) {
      setPdfStatus({ tone: 'error', text: 'Could not open the photo library.' });
    }
  }, [appendPdfItems]);

  const handleAddPdfCamera = useCallback(async () => {
    try {
      const permission = await ImagePicker.requestCameraPermissionsAsync();
      if (!permission.granted) {
        setPdfStatus({ tone: 'error', text: 'Camera access is off. Turn it on in Settings to take a photo.' });
        return;
      }
      const result = await ImagePicker.launchCameraAsync({
        mediaTypes: ['images'],
        quality: 1,
        exif: false,
      });
      if (result.canceled || !result.assets?.[0]) return;
      const asset = result.assets[0];
      appendPdfItems([{
        id: (pdfSeqRef.current += 1),
        kind: 'image',
        uri: asset.uri,
        name: asset.fileName || asset.name || 'Photo',
        mimeType: imageMimeForAsset(asset),
        width: asset.width || 0,
        height: asset.height || 0,
      }]);
      setPdfStatus(null);
    } catch (e) {
      setPdfStatus({ tone: 'error', text: 'Could not open the camera.' });
    }
  }, [appendPdfItems]);

  const handleAddPdfFiles = useCallback(async () => {
    try {
      const result = await DocumentPicker.getDocumentAsync({
        // sw162: any file - conversion sniffs bytes and picks
        // pdf/image/text handling per item (HEIC included).
        type: ['*/*'],
        multiple: true,
        copyToCacheDirectory: true,
      });
      if (result.canceled || !result.assets?.length) return;
      const next = [];
      let skipped = 0;
      for (const asset of result.assets) {
        const kind = classifyFileAsset(asset);
        if (!kind) {
          skipped += 1;
          continue;
        }
        next.push({
          id: (pdfSeqRef.current += 1),
          kind,
          uri: asset.uri,
          name: asset.name || asset.fileName || 'File',
          mimeType: asset.mimeType || '',
          width: asset.width || 0,
          height: asset.height || 0,
        });
      }
      appendPdfItems(next);
      setPdfStatus(skipped
        ? { tone: 'info', text: `${skipped} file${skipped === 1 ? '' : 's'} skipped (unsupported type).` }
        : null);
    } catch (e) {
      setPdfStatus({ tone: 'error', text: 'Could not open the file picker.' });
    }
  }, [appendPdfItems]);

  const handleRemovePdfItem = useCallback((id) => {
    setPdfItems((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const handleConvertPdf = useCallback(async () => {
    if (pdfBusy) return;
    if (!pdfItems.length) {
      setPdfStatus({ tone: 'error', text: 'Add at least one photo or file first.' });
      return;
    }
    setPdfBusy(true);
    setPdfResult(null);
    setPdfStatus({ tone: 'info', text: 'Converting… 0%' });
    try {
      // Per-item isolation: one unconvertible file (e.g. a single
      // HEIC whose transcode fails) must not kill the whole batch.
      // Progress % tracks prepared items (the slow part: transcodes).
      const payloads = [];
      const prepareFailed = [];
      for (let idx = 0; idx < pdfItems.length; idx += 1) {
        const item = pdfItems[idx];
        try {
          payloads.push(await preparePdfPayload(item));
        } catch (e) {
          prepareFailed.push(item.name || 'item');
          console.warn('[pdf] prepare failed:', item.name, e?.message || e);
        }
        setPdfStatus({
          tone: 'info',
          text: `Converting… ${Math.round(((idx + 1) / pdfItems.length) * 100)}%`,
        });
      }
      const { bytes, failed } = await buildPdfFromItems(payloads);
      const allFailed = [...prepareFailed, ...failed];
      // Keep the PDF for the Download button instead of pushing
      // it out immediately (sw154): web downloads the blob,
      // native opens the share/save sheet - both on tap.
      setPdfResult({ bytes, fileName: `schedule-${Date.now()}.pdf` });
      setPdfStatus({
        tone: 'done',
        text: 'Ready',
      });
    } catch (e) {
      setPdfStatus({ tone: 'error', text: 'Conversion failed. Please try again.' });
    } finally {
      setPdfBusy(false);
    }
  }, [pdfBusy, pdfItems]);

  const handleDownloadPdf = useCallback(async () => {
    if (!pdfResult) return;
    const { bytes, fileName } = pdfResult;
    try {
      if (Platform.OS === 'web') {
        const blob = new Blob([bytes], { type: 'application/pdf' });
        const url = URL.createObjectURL(blob);
        // sw159/sw160: <a download> clicks are swallowed by
        // iOS WKWebView and by sandboxed preview iframes (no
        // allow-downloads), so delivery depends on context:
        //   - iOS or embedded (preview iframe): share sheet
        //     with the actual File first, then a viewer tab,
        //     then the blob in this same tab (back returns).
        //   - plain desktop top-level: download anchor.
        // URL stays alive a minute so the target can read it.
        const ua = (typeof navigator !== 'undefined' && navigator.userAgent) || '';
        const isIOS = /iPad|iPhone|iPod/.test(ua) || (typeof navigator !== 'undefined' && navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
        let inIframe = false;
        try { inIframe = window.self !== window.top; } catch (e) { inIframe = true; }
        const clickAnchor = () => {
          const link = document.createElement('a');
          link.href = url;
          link.download = fileName;
          document.body.appendChild(link);
          link.click();
          link.remove();
        };
        let delivered = false;
        if (inIframe && !isIOS) {
          // sw161: popup blockers (Brave Shields etc.) only
          // allow window.open synchronously inside the tap -
          // any await before it gets it blocked. So in an
          // embedded preview, open the viewer tab FIRST, still
          // inside the gesture; same-tab blob is the fallback
          // (navigation is never popup-blocked).
          const opened = window.open(url, '_blank');
          delivered = Boolean(opened);
          if (!delivered && typeof navigator !== 'undefined' && navigator.canShare && navigator.share) {
            try {
              const file = new File([blob], fileName, { type: 'application/pdf' });
              if (navigator.canShare({ files: [file] })) {
                await navigator.share({ files: [file], title: fileName });
                delivered = true;
              }
            } catch (e) {
              delivered = e?.name === 'AbortError';
            }
          }
          if (!delivered) {
            window.location.href = url;
            delivered = true;
          }
        } else if (isIOS) {
          if (typeof navigator !== 'undefined' && navigator.canShare && navigator.share) {
            try {
              const file = new File([blob], fileName, { type: 'application/pdf' });
              if (navigator.canShare({ files: [file] })) {
                await navigator.share({ files: [file], title: fileName });
                delivered = true;
              }
            } catch (e) {
              delivered = e?.name === 'AbortError';
            }
          }
          if (!delivered) {
            const opened = window.open(url, '_blank');
            delivered = Boolean(opened);
          }
          if (!delivered) {
            window.location.href = url;
            delivered = true;
          }
        } else {
          clickAnchor();
          delivered = true;
        }
        setTimeout(() => URL.revokeObjectURL(url), 60000);
      } else {
        const uri = `${FileSystem.cacheDirectory}${fileName}`;
        await FileSystem.writeAsStringAsync(uri, bytesToBase64(bytes), {
          encoding: FileSystem.EncodingType.Base64,
        });
        if (await Sharing.isAvailableAsync()) {
          await Sharing.shareAsync(uri, { mimeType: 'application/pdf', dialogTitle: 'Save PDF' });
        }
      }
    } catch (e) {
      setPdfStatus({ tone: 'error', text: 'Download failed. Please try again.' });
    }
  }, [pdfResult]);

  const handleResetPdf = useCallback(() => {
    setPdfItems([]);
    setPdfResult(null);
    setPdfStatus(null);
  }, []);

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
    // sw224: reverse on the same sheet spring (was a 260ms timing),
    // unmounting only when it settles.
    animateExpand(progress, 0, {
      spring: SHEET_SLIDE_SPRING,
      useNativeDriver: false,
    }).start(({ finished }) => {
      if (finished) finishClose();
    });
    // Safety: never leave an invisible-but-mounted Modal
    // swallowing touches if the completion callback is lost.
    // Cleared on the next open.
    closeSafetyRef.current = setTimeout(finishClose, 1100);
  }, [progress]);

  const dragHandlers = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        // Claim downward drags in capture phase too, so a drag
        // starting on the "Main Settings" bar always engages this
        // responder even if a child view takes the initial touch.
        // (Taps are unaffected: capture only claims once moving.)
        onMoveShouldSetPanResponderCapture: (_event, gesture) =>
          gesture.dy > 4 && Math.abs(gesture.dy) > Math.abs(gesture.dx),
        onMoveShouldSetPanResponder: (_event, gesture) =>
          Math.abs(gesture.dy) > 3,
        onPanResponderMove: (_event, gesture) => {
          dragY.setValue(Math.max(0, gesture.dy));
        },
        onPanResponderRelease: (_event, gesture) => {
          if (gesture.dy > 48 || gesture.vy > 0.35) {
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
      pointerEvents="box-none"
      style={[styles.dragShell, { transform: [{ translateY: dragY }] }]}
    >
      <Animated.View
        style={[
          styles.morph,
        {
          left: morph(source.x, 0),
          top: morph(source.y, 0),
          width: morph(source.width, frozenSizeRef.current.width),
          height: morph(source.height, frozenSizeRef.current.height),
          borderRadius: morph(10, 0),
          backgroundColor: progress.interpolate({
            inputRange: [0, 1],
            outputRange: [palette.surface2, palette.bg],
          }),
          // sw227: fade the shrinking morph box fully transparent
          // before it reaches its tiny origin square on close, so
          // no split-second grey box flashes at the end.
          opacity: progress.interpolate({
            inputRange: [0, 0.22, 1],
            outputRange: [0, 1, 1],
          }),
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
        <View {...dragHandlers}>
          {/* sw230: no Cancel/Close on the left — only the centered
              title and Done (SheetHeader renders no left button
              without onCancel, keeping the title dead-center). */}
          <SheetHeader
            title="Settings"
            doneLabel="Done"
            doneAccessibilityLabel="Done"
            onDone={handleClose}
            style={styles.sheetHeader}
          />
        </View>

        <ScrollView
          ref={bodyScrollRef}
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
          <View style={styles.rowSeparator} />
          <Pressable
            onPress={() => { unlockAlarmAudio(); startAlarmChime('Test Sound', 'Radar'); }}
            accessibilityRole="button"
            accessibilityLabel="Test Sound"
            style={({ pressed }) => [
              styles.settingRow,
              pressed && styles.settingRowPressed,
            ]}
          >
            <Ionicons
              name="volume-high-outline"
              size={23}
              color={palette.text}
              style={styles.settingRowIcon}
            />
            <View style={styles.testSoundTextWrap}>
              <Text style={styles.settingRowLabel} numberOfLines={1}>
                Test Sound
              </Text>
              <Text style={styles.testSoundStatus} numberOfLines={2}>
                Plays the alarm chime — tap Dismiss to stop
              </Text>
            </View>
          </Pressable>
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

        <View
          style={[styles.settingsCard, styles.pdfCard]}
          onLayout={(event) => {
            pdfCardYRef.current = event.nativeEvent.layout.y;
          }}
        >
          <View style={styles.settingRow}>
            <Ionicons
              name="document-text-outline"
              size={23}
              color={palette.text}
              style={styles.settingRowIcon}
            />
            <Text style={styles.pdfHeadingLabel} numberOfLines={1}>
              Images to PDF
            </Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Reset PDF items"
              hitSlop={8}
              onPress={handleResetPdf}
              style={styles.pdfResetBtn}
            >
              <Text style={styles.pdfResetText}>Reset</Text>
            </Pressable>
          </View>
          <View style={styles.pdfUploadBox}>
            <View style={styles.pdfActionsRow}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Add photos"
                onPress={handleAddPdfPhotos}
                style={({ pressed }) => [styles.pdfActionBtn, pressed && styles.settingRowPressed]}
              >
                <Ionicons name="images-outline" size={21} color={palette.text} />
                <Text style={styles.pdfActionText}>Photos</Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Add files"
                onPress={handleAddPdfFiles}
                style={({ pressed }) => [styles.pdfActionBtn, pressed && styles.settingRowPressed]}
              >
                <Ionicons name="folder-open-outline" size={21} color={palette.text} />
                <Text style={styles.pdfActionText}>Files</Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Add photo from camera"
                onPress={handleAddPdfCamera}
                style={({ pressed }) => [styles.pdfActionBtn, pressed && styles.settingRowPressed]}
              >
                <Ionicons name="camera-outline" size={21} color={palette.text} />
                <Text style={styles.pdfActionText}>Camera</Text>
              </Pressable>
            </View>
          </View>
          {/* sw180: Convert sits directly below the upload box,
              above the added rows, so it stays immediately
              visible however many items are added. */}
          <View style={styles.pdfConvertRow}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Convert to PDF"
              disabled={pdfBusy}
              onPress={handleConvertPdf}
              style={({ pressed }) => [
                styles.pdfConvertBtn,
                pressed && styles.settingRowPressed,
                pdfBusy && styles.pdfBtnDisabled,
              ]}
            >
              <AccentGlossFill />
              <Text style={styles.pdfConvertText}>
                {pdfBusy ? 'Converting…' : 'Convert to PDF'}
              </Text>
            </Pressable>
            {pdfResult && !pdfBusy ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Download PDF"
                onPress={handleDownloadPdf}
                style={({ pressed }) => [
                  styles.pdfDownloadBtn,
                  pressed && styles.settingRowPressed,
                ]}
              >
                <GlossSheenFill />
                <Text style={styles.pdfDownloadText}>Download</Text>
              </Pressable>
            ) : null}
          </View>
          {/* sw180: rows scroll inside a 180pt cap (nested in the
              sheet's own scroller) instead of growing the card
              unbounded and pushing Convert off-screen. */}
          {pdfItems.length ? (
            <ScrollView
              nestedScrollEnabled
              style={styles.pdfItemsScroll}
              showsVerticalScrollIndicator={false}
            >
              {pdfItems.map((item) => (
            <View key={item.id} style={styles.pdfItemRow}>
              {item.kind === 'image' ? (
                <Image source={{ uri: item.uri }} style={styles.pdfThumb} resizeMode="cover" />
              ) : (
                <View style={[styles.pdfThumb, styles.pdfFileThumb]}>
                  <Ionicons
                    name={item.kind === 'pdf' ? 'document-outline' : 'text-outline'}
                    size={20}
                    color={palette.textFaint}
                  />
                </View>
              )}
              <Text style={styles.pdfItemName} numberOfLines={1}>
                {item.name}
              </Text>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Remove item"
                hitSlop={8}
                onPress={() => handleRemovePdfItem(item.id)}
              >
                <Ionicons name="close-circle" size={20} color={palette.textFaint} />
              </Pressable>
            </View>
              ))}
            </ScrollView>
          ) : null}

          {pdfStatus ? (
            <Text
              style={[
                styles.pdfStatusText,
                pdfStatus.tone === 'error' && styles.pdfStatusError,
                pdfStatus.tone === 'done' && styles.pdfStatusDone,
              ]}
            >
              {pdfStatus.text}
            </Text>
          ) : null}
        </View>

        {/* sw248: Image to Timetable entry card, directly below
            the Images to PDF card. The glossy button opens the
            scanner sheet (rendered inside this Modal below). */}
        <View style={[styles.settingsCard, styles.timetableCard]}>
          <View style={styles.settingRow}>
            <Ionicons
              name="scan-outline"
              size={23}
              color={palette.text}
              style={styles.settingRowIcon}
            />
            <Text style={styles.pdfHeadingLabel} numberOfLines={1}>
              Image to Timetable
            </Text>
          </View>
          <Text style={styles.timetableSubtitle}>
            Scan a timetable photo into Schedule
          </Text>
          <View style={styles.pdfConvertRow}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Scan Timetable"
              onPress={() => setTimetableScannerOpen(true)}
              style={({ pressed }) => [
                styles.pdfConvertBtn,
                pressed && styles.settingRowPressed,
              ]}
            >
              <AccentGlossFill />
              <Text style={styles.pdfConvertText}>Scan Timetable</Text>
            </Pressable>
          </View>
        </View>
        </ScrollView>

      </Animated.View>
      </Animated.View>
    </Animated.View>
    <TimetableScannerSheet
      visible={timetableScannerOpen}
      onClose={() => setTimetableScannerOpen(false)}
      addEvent={addEvent}
      showToast={showToast}
      onImported={() => {
        setTimetableScannerOpen(false);
        onClose();
      }}
    />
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
  // Native drag wrapper for the morph: dragY (native driver) lives
  // here, the JS-driven progress morph rect lives inside. Sharing one
  // style would mark progress 'native' after any swipe, and the next
  // JS progress animation would throw on device.
  dragShell: {
    ...StyleSheet.absoluteFillObject,
    zIndex: 50,
    elevation: 50,
  },
  content: {
    flex: 1,
    paddingHorizontal: spacing.xl,
  },
  // Content pads horizontally by 24; pull the header back out by 8
  // so its own 16px padding lands flush with the sheet edges.
  sheetHeader: {
    marginHorizontal: -spacing.sm,
  },
  label: {
    fontSize: 12,
    fontWeight: '500',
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
  // sw198: rows are the shared MenuRow (AnchoredPopover).
  popContent: {
    paddingVertical: 6,
    paddingHorizontal: 0,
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
    paddingTop: 12,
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
  // Images/files to PDF card: same card family as Starting screen,
  // sitting below it with the same gap.
  pdfCard: {
    marginTop: spacing.md,
  },
  // sw248: Image-to-Timetable card sits below Images to PDF with
  // the same gap.
  timetableCard: {
    marginTop: spacing.md,
  },
  timetableSubtitle: {
    paddingHorizontal: spacing.md,
    paddingBottom: spacing.sm,
    fontSize: 13,
    color: palette.textFaint,
  },
  pdfUploadBox: {
    marginHorizontal: spacing.md,
    marginBottom: spacing.md,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: palette.borderStrong,
    borderRadius: radius.lg,
    paddingVertical: spacing.lg,
    paddingHorizontal: spacing.md,
    alignItems: 'center',
    gap: 8,
  },
  pdfActionsRow: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 4,
  },
  pdfActionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: palette.surface3,
    borderRadius: radius.lg,
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  pdfActionText: {
    fontSize: 16,
    fontWeight: '500',
    color: palette.text,
  },
  // sw180: added-items list scrolls within 180pt so it can
  // never push the Convert row off the bottom of the screen.
  pdfItemsScroll: {
    maxHeight: 180,
  },
  pdfItemRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: spacing.md,
    paddingBottom: spacing.md,
  },
  pdfThumb: {
    width: 40,
    height: 40,
    borderRadius: 8,
    backgroundColor: palette.surface3,
  },
  pdfFileThumb: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  pdfItemName: {
    flex: 1,
    fontSize: 14,
    color: palette.text,
  },
  // Heading label variant without flex:1, so the red Reset
    // text sits immediately beside "Images to PDF" (sw156)
    // instead of being pushed to the far edge of the row.
    pdfHeadingLabel: {
      fontSize: 16,
      lineHeight: 20,
      fontWeight: '500',
      color: palette.text,
    },
    // sw158: Reset vertically centered on the heading line's
    // midline (same 20pt line-height as the label, button box
    // centered in the row).
    pdfResetBtn: {
      alignSelf: 'center',
      justifyContent: 'center',
    },
    pdfResetText: {
      fontSize: 15,
      lineHeight: 20,
      fontWeight: '600',
      color: palette.danger,
    },
  pdfConvertRow: {
    flexDirection: 'row',
    gap: spacing.sm,
    marginHorizontal: spacing.md,
    marginBottom: spacing.md,
  },
  pdfDownloadBtn: {
    backgroundColor: '#48484A',
    borderRadius: radius.lg,
    paddingVertical: 12,
    paddingHorizontal: spacing.lg,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  pdfDownloadText: {
    fontSize: 16,
    fontWeight: '600',
    color: '#FFFFFF',
  },
  pdfConvertBtn: {
    flex: 1,
    backgroundColor: palette.accent,
    borderRadius: radius.lg,
    paddingVertical: 12,
    alignItems: 'center',
    // Same glow as the Add event button (gloss fill above + accent halo).
    overflow: 'hidden',
    shadowColor: palette.accent,
    shadowOpacity: 0.45,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 2 },
    elevation: 6,
  },
  pdfConvertText: {
    fontSize: 16,
    fontWeight: '600',
    color: '#FFFFFF',
  },
  pdfBtnDisabled: {
    opacity: 0.5,
  },
  pdfStatusText: {
    paddingHorizontal: spacing.md,
    paddingBottom: spacing.md,
    fontSize: 13,
    color: palette.textFaint,
  },
  pdfStatusDone: {
    color: palette.accentText,
  },
  pdfStatusError: {
    color: palette.danger,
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
  testSoundTextWrap: {
    flex: 1,
    minWidth: 0,
  },
  testSoundStatus: {
    fontSize: 12,
    color: palette.textDim,
    marginTop: 2,
  },
  selectorValueWrap: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  selectorValue: {
    fontSize: 15,
    color: palette.textFaint,
  },
  selectorChevronIcon: {
    width: 20,
    textAlign: 'center',
  },
  rowSeparator: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: 'rgba(255, 255, 255, 0.09)',
    marginLeft: 50,
  },
  switchTrackWrap: {
    width: 51,
    height: 31,
    borderRadius: 15.5,
  },
  switchTrackFill: {
    position: 'absolute',
    left: 0,
    top: 0,
    right: 0,
    bottom: 0,
    borderRadius: 15.5,
  },
  switchKnob: {
    position: 'absolute',
    top: 2,
    width: 27,
    height: 27,
    borderRadius: 13.5,
    backgroundColor: '#FFFFFF',
    borderWidth: 0.5,
    borderColor: 'rgba(0, 0, 0, 0.06)',
  },
  });
}

const stylesDark = createStyles(palette);
const stylesLight = createStyles(paletteLight);
