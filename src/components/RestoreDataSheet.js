import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Animated,
  Easing,
  Keyboard,
  KeyboardAvoidingView,
  Modal,
  PanResponder,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  useWindowDimensions,
} from 'react-native';
import * as DocumentPicker from 'expo-document-picker';
import * as FileSystem from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';
import { KEYBOARD_DONE_ACCESSORY_ID } from './KeyboardDoneAccessory';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { palette, radius, spacing, paletteLight, useTheme } from '../theme';
import AccentGlossFill, { DangerGlossFill } from './AccentGlossFill';
import { parseRestoreText } from '../utils/restoreTextParser';
import { EXPAND_LAYOUT_SPRING, animateExpand } from '../utils/motion';
import useInstantPress from '../utils/useInstantPress';
import { placeCursorAtEnd } from '../utils/textInputCursor';
import { scrollToFocusedInput } from '../hooks/useKeyboardHeight';
import {
  blurAccessoryTarget,
  dismissKeyboardIfOpen,
  focusAccessoryTarget,
  syncAccessoryFromField,
} from '../utils/keyboardAccessoryStore';

/**
 * Restore Data: paste list text, get structured categories back.
 *
 * The sheet opens on a blank text box. Paste text in the shared
 * list format — a line starting with "Category" begins a new
 * category, lines under "List" / "List Items" become its tasks
 * (see restoreTextParser) — then Import shows the extracted
 * categories as an editable list: drag items between categories
 * by their handle, tap a category name to rename it, trash items,
 * before Save hands them to App (haptic on save). Spring slide-up,
 * drag-indicator header, swipe-down to dismiss.
 */

// Muted dot colours assigned per category, in order.
const MUTED_DOTS = ['#8D99AE', '#93A29B', '#A79B8A', '#9B8FA6', '#8FA0B5', '#A69A90'];

const TEXT_BOX_PLACEHOLDER = 'Category - name\nList\n- Item\n- Item\n- Item';

/** Format edited categories back into the share/restore text
 *  format (used by the header Save-to-file action). */
function formatRestoreCategories(categories) {
  return (categories || [])
    .filter((category) => category.items && category.items.length > 0)
    .map((category) => {
      const lines = [`Category - ${category.name}`, 'List'];
      category.items.forEach((item, index) => {
        lines.push(index === 0 ? item.text : `- ${item.text}`);
      });
      return lines.join('\n');
    })
    .join('\n\n');
}

function safeHaptic(fn) {
  try {
    const result = fn();
    if (result && typeof result.catch === 'function') result.catch(() => {});
  } catch (e) {
    // Haptics are best-effort (unsupported on web / some Android).
  }
}

function RestoreItemRow({ item, sectionId, isDragSource, registerNode, onDelete, dragHandlersRef }) {
  const palette = useTheme();
  const styles = palette === paletteLight ? stylesLight : stylesDark;
  const panResponder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: () => true,
        onPanResponderGrant: (event) => {
          dragHandlersRef.current?.start(sectionId, item.id, event.nativeEvent.pageX, event.nativeEvent.pageY);
        },
        onPanResponderMove: (event) => {
          dragHandlersRef.current?.move(event.nativeEvent.pageX, event.nativeEvent.pageY);
        },
        onPanResponderRelease: () => dragHandlersRef.current?.end(),
        onPanResponderTerminate: () => dragHandlersRef.current?.end(),
      }),
    [sectionId, item.id, dragHandlersRef],
  );

  return (
    <View
      ref={(node) => registerNode(sectionId, item.id, node)}
      style={[styles.itemRow, isDragSource && styles.itemRowDragSource]}
    >
      <View
        {...panResponder.panHandlers}
        style={styles.dragHandle}
        accessibilityLabel={`Drag ${item.text} to another category`}
      >
        <Ionicons name="menu" size={22} color={palette.textFaint} />
      </View>
      <Text style={styles.itemText} numberOfLines={2}>
        {item.text}
      </Text>
      <Pressable
        onPress={() => onDelete(sectionId, item.id)}
        hitSlop={10}
        accessibilityRole="button"
        accessibilityLabel={`Delete ${item.text}`}
        style={({ pressed }) => [styles.deleteButton, pressed && styles.rowPressed]}
      >
        <DangerGlossFill />
        <Ionicons name="trash-outline" size={20} color="#FFFFFF" />
      </Pressable>
    </View>
  );
}

export default function RestoreDataSheet({ visible, onClose, onSave, currentText = '' }) {
  const palette = useTheme();
  const styles = palette === paletteLight ? stylesLight : stylesDark;
  const insets = useSafeAreaInsets();
  const { height: windowHeight } = useWindowDimensions();
  const windowHeightRef = useRef(windowHeight);
  windowHeightRef.current = windowHeight;

  const [stage, setStage] = useState('input');
  const [text, setText] = useState('');
  const [inputError, setInputError] = useState('');
  const [categories, setCategories] = useState([]);
  const [editingCategoryId, setEditingCategoryId] = useState(null);
  const [renameDraft, setRenameDraft] = useState('');
  const [saving, setSaving] = useState(false);
  const [drag, setDrag] = useState(null);
  const [kbHeight, setKbHeight] = useState(0);
  const inputScrollRef = useRef(null);

  const sheetY = useRef(new Animated.Value(windowHeight)).current;
  const backdropAnim = useRef(new Animated.Value(0)).current;
  const heightAnim = useRef(new Animated.Value(280)).current;
  const contentAnim = useRef(new Animated.Value(1)).current;

  const closingRef = useRef(false);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const idCounterRef = useRef(0);
  const currentHeightRef = useRef(280);
  const sectionNodesRef = useRef({});
  const itemNodesRef = useRef({});
  const sectionRectsRef = useRef({});
  const itemRectsRef = useRef({});
  const dragRef = useRef(null);
  dragRef.current = drag;
  const editingCategoryRef = useRef(null);
  editingCategoryRef.current = editingCategoryId;
  const renameDraftRef = useRef('');
  renameDraftRef.current = renameDraft;
  const prevStageForAnimRef = useRef('input');

  const nextId = (prefix) => {
    idCounterRef.current += 1;
    return `${prefix}-${Date.now()}-${idCounterRef.current}`;
  };

  const targetHeightFor = (value) => {
    switch (value) {
      case 'editing':
        return Math.round(windowHeight * 0.88);
      default:
        return Math.round(windowHeight * 0.74);
    }
  };

  // Reset + spring in whenever the sheet opens: a blank text box.
  useEffect(() => {
    if (!visible) return;
    closingRef.current = false;
    // Never open already in typing mode (a previous field's
    // keyboard must not carry into the sheet).
    try { Keyboard.dismiss(); } catch (e) {}
    setKbHeight(0);
    setStage('input');
    setText('');
    setInputError('');
    setCategories([]);
    setEditingCategoryId(null);
    setRenameDraft('');
    setSaving(false);
    setDrag(null);
    sectionNodesRef.current = {};
    itemNodesRef.current = {};
    const startHeight = targetHeightFor('input');
    currentHeightRef.current = startHeight;
    sheetY.setValue(windowHeightRef.current);
    heightAnim.setValue(startHeight);
    backdropAnim.setValue(0);
    animateExpand(sheetY, 0, { spring: EXPAND_LAYOUT_SPRING }).start();
    Animated.timing(backdropAnim, {
      toValue: 1,
      duration: 220,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    }).start();
    // insets only matter for the first layout pass.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, sheetY, heightAnim, backdropAnim]);

  // Track the keyboard so the sheet can shrink + lift above it
  // instead of being pushed under the status bar. Web/WKWebView
  // gets the visual-viewport gap (sw182) — the native Keyboard
  // events never fire there, so kbHeight stayed 0 and the sheet
  // slid under the keyboard.
  useEffect(() => {
    if (!visible) return undefined;
    if (Platform.OS === 'web') {
      const viewport =
        typeof window !== 'undefined' ? window.visualViewport : null;
      if (!viewport) return undefined;
      const update = () =>
        setKbHeight(
          Math.max(
            0,
            Math.round(window.innerHeight - viewport.height - viewport.offsetTop),
          ),
        );
      viewport.addEventListener('resize', update);
      viewport.addEventListener('scroll', update);
      update();
      return () => {
        viewport.removeEventListener('resize', update);
        viewport.removeEventListener('scroll', update);
      };
    }
    const show = (e) => setKbHeight(Math.round(e?.endCoordinates?.height || 0));
    const hide = () => setKbHeight(0);
    const subs = [
      Keyboard.addListener('keyboardWillShow', show),
      Keyboard.addListener('keyboardDidShow', show),
      Keyboard.addListener('keyboardWillHide', hide),
      Keyboard.addListener('keyboardDidHide', hide),
    ];
    return () => subs.forEach((sub) => { try { sub.remove(); } catch (e) {} });
  }, [visible]);

  // Stage changes animate the sheet height and cross-fade the content.
  // The height is clamped to the space left between the status bar
  // and the keyboard, so the sheet top never slides off-screen.
  useEffect(() => {
    const stageChanged = prevStageForAnimRef.current !== stage;
    prevStageForAnimRef.current = stage;
    const stageTarget = targetHeightFor(stage);
    const maxHeight = Math.max(240, windowHeight - kbHeight - insets.top - spacing.md);
    const target = Math.min(stageTarget, maxHeight);
    currentHeightRef.current = target;
    animateExpand(heightAnim, target, {
      spring: EXPAND_LAYOUT_SPRING,
      useNativeDriver: false,
    }).start();
    if (stageChanged) {
      contentAnim.setValue(0);
      animateExpand(contentAnim, 1).start();
    }
    // targetHeightFor reads live insets/windowHeight.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stage, kbHeight, windowHeight, insets.top, heightAnim, contentAnim]);

  const animateClose = useCallback(() => {
    if (closingRef.current) return;
    closingRef.current = true;
    setDrag(null);
    animateExpand(sheetY, windowHeightRef.current, {
      spring: EXPAND_LAYOUT_SPRING,
    }).start(({ finished }) => {
      if (finished) onCloseRef.current();
    });
    Animated.timing(backdropAnim, {
      toValue: 0,
      duration: 180,
      easing: Easing.in(Easing.cubic),
      useNativeDriver: true,
    }).start();
  }, [sheetY, backdropAnim]);
  const closePress = useInstantPress(animateClose);

  // Swipe-down on the header (above the drag indicator) dismisses.
  const headerPanHandlers = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: (_event, gesture) => Math.abs(gesture.dy) > 3,
        onPanResponderMove: (_event, gesture) => {
          sheetY.setValue(Math.max(0, gesture.dy));
        },
        onPanResponderRelease: (_event, gesture) => {
          if (gesture.dy > 90 || gesture.vy > 0.5) {
            animateClose();
          } else {
            animateExpand(sheetY, 0, { spring: EXPAND_LAYOUT_SPRING }).start();
          }
        },
        onPanResponderTerminate: () => {
          animateExpand(sheetY, 0, { spring: EXPAND_LAYOUT_SPRING }).start();
        },
      }),
    [sheetY, animateClose],
  );

  // ---- text box: parse the pasted format into categories ----

  const applyParsedText = useCallback((sourceText) => {
    const parsed = parseRestoreText(sourceText);
    const total = parsed.reduce((sum, c) => sum + c.items.length, 0);
    if (total === 0) {
      setInputError(
        'No items found yet. Add a "Category - name" line, then a "List" line with its name under it.',
      );
      return false;
    }
    setInputError('');
    setCategories(
      parsed.map((category) => ({
        id: nextId('cat'),
        name: category.name,
        items: category.items.map((itemText) => ({ id: nextId('item'), text: itemText })),
      })),
    );
    setEditingCategoryId(null);
    setStage('editing');
    return true;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleImportText = useCallback(() => {
    applyParsedText(text);
  }, [applyParsedText, text]);

  // ---- header file actions (same pattern as Storage Wars):
  // Import picks a text file and loads it like pasted text;
  // Save writes the current content to a .txt file via the
  // share sheet so it can land in Files. ----

  const handleImportFile = useCallback(async () => {
    try {
      const result = await DocumentPicker.getDocumentAsync({
        type: ['text/plain', 'application/json'],
        copyToCacheDirectory: true,
      });
      const asset =
        result && !result.canceled ? result.assets && result.assets[0] : null;
      if (!asset || !asset.uri) return;
      const raw = await FileSystem.readAsStringAsync(asset.uri);
      const fileText = String(raw || '');
      if (!fileText.trim()) {
        setStage('input');
        setInputError('That file is empty — nothing to restore.');
        return;
      }
      setText(fileText);
      if (!applyParsedText(fileText)) {
        setStage('input');
      }
    } catch (e) {
      // Not a readable text file - keep the sheet as it was,
      // but say so when the text box is showing.
      setStage('input');
      setInputError('Could not read that file.');
    }
  }, [applyParsedText]);

  const handleSaveFile = useCallback(async () => {
    try {
      let content =
        stage === 'editing' && categories.length > 0
          ? formatRestoreCategories(categories)
          : text;
      if (!content || !String(content).trim()) {
        // Nothing pasted or edited: save the categories and lists
        // already on the board, in the same share format the Tasks
        // share button writes, instead of erroring out. The text
        // is also dropped into the box so it can be imported back.
        content = currentText || '';
        if (content.trim()) setText(content);
      }
      if (!content || !String(content).trim()) {
        if (stage === 'input') {
          setInputError('Nothing to save yet — add or paste list text first.');
        }
        return;
      }
      const uri = `${FileSystem.cacheDirectory}restore-data.txt`;
      await FileSystem.writeAsStringAsync(uri, String(content));
      if (await Sharing.isAvailableAsync()) {
        await Sharing.shareAsync(uri, {
          mimeType: 'text/plain',
          dialogTitle: 'Save restore data',
        });
      }
    } catch (e) {
      // Best-effort: no file system / share sheet (e.g. web).
    }
  }, [stage, categories, text, currentText]);

  // ---- editor: measuring, dragging, renaming, deleting ----

  const measureDragTargets = () => {
    sectionRectsRef.current = {};
    itemRectsRef.current = {};
    Object.entries(sectionNodesRef.current).forEach(([sectionId, node]) => {
      try {
        node?.measureInWindow?.((x, y, width, height) => {
          if (width > 0 && height > 0) {
            sectionRectsRef.current[sectionId] = { x, y, width, height };
          }
        });
      } catch (e) {
        // Best-effort; the next layout pass retries.
      }
    });
    Object.entries(itemNodesRef.current).forEach(([key, node]) => {
      try {
        node?.measureInWindow?.((x, y, width, height) => {
          if (width > 0 && height > 0) {
            const separator = key.indexOf('::');
            const sectionId = key.slice(0, separator);
            const itemId = key.slice(separator + 2);
            if (!itemRectsRef.current[sectionId]) itemRectsRef.current[sectionId] = [];
            itemRectsRef.current[sectionId].push({ itemId, y, height });
          }
        });
      } catch (e) {
        // Best-effort; the next layout pass retries.
      }
    });
  };

  useEffect(() => {
    if (stage !== 'editing') return undefined;
    const timer = setTimeout(measureDragTargets, 80);
    return () => clearTimeout(timer);
    // Re-measure after any edit settles (not mid-drag).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stage, categories]);

  const computeDragTarget = (pointerX, pointerY, excludeItemId) => {
    let overSectionId = null;
    Object.entries(sectionRectsRef.current).forEach(([sectionId, rect]) => {
      if (
        pointerX >= rect.x &&
        pointerX <= rect.x + rect.width &&
        pointerY >= rect.y &&
        pointerY <= rect.y + rect.height
      ) {
        overSectionId = sectionId;
      }
    });
    if (!overSectionId) return { overSectionId: null, insertIndex: 0 };
    const rows = (itemRectsRef.current[overSectionId] || [])
      .filter((row) => row.itemId !== excludeItemId)
      .sort((a, b) => a.y - b.y);
    const insertIndex = rows.filter((row) => pointerY > row.y + row.height / 2).length;
    return { overSectionId, insertIndex };
  };

  const handleDragStart = (sectionId, itemId, pageX, pageY) => {
    if (saving) return;
    setEditingCategoryId(null);
    measureDragTargets();
    const target = computeDragTarget(pageX, pageY, itemId);
    setDrag({
      itemId,
      fromSectionId: sectionId,
      pointerX: pageX,
      pointerY: pageY,
      overSectionId: target.overSectionId,
      insertIndex: target.insertIndex,
    });
    safeHaptic(() => Haptics.selectionAsync());
  };

  const handleDragMove = (pageX, pageY) => {
    const current = dragRef.current;
    if (!current) return;
    const target = computeDragTarget(pageX, pageY, current.itemId);
    setDrag({
      ...current,
      pointerX: pageX,
      pointerY: pageY,
      overSectionId: target.overSectionId,
      insertIndex: target.insertIndex,
    });
  };

  const handleDragEnd = () => {
    const current = dragRef.current;
    setDrag(null);
    if (!current?.overSectionId) return;
    setCategories((prev) => {
      const fromIndex = prev.findIndex((c) => c.id === current.fromSectionId);
      if (fromIndex < 0) return prev;
      const itemIndex = prev[fromIndex].items.findIndex((i) => i.id === current.itemId);
      if (itemIndex < 0) return prev;
      const moved = prev[fromIndex].items[itemIndex];
      let insertIndex = current.insertIndex;
      if (current.overSectionId === current.fromSectionId && itemIndex < insertIndex) {
        insertIndex -= 1;
      }
      const without = prev.map((c) =>
        c.id === current.fromSectionId
          ? { ...c, items: c.items.filter((i) => i.id !== current.itemId) }
          : c,
      );
      return without.map((c) => {
        if (c.id !== current.overSectionId) return c;
        const items = [...c.items];
        items.splice(Math.max(0, Math.min(insertIndex, items.length)), 0, moved);
        return { ...c, items };
      });
    });
    safeHaptic(() => Haptics.selectionAsync());
  };

  const dragHandlersRef = useRef(null);
  dragHandlersRef.current = {
    start: handleDragStart,
    move: handleDragMove,
    end: handleDragEnd,
  };

  const handleDeleteItem = (sectionId, itemId) => {
    setCategories((prev) =>
      prev.map((c) =>
        c.id === sectionId ? { ...c, items: c.items.filter((i) => i.id !== itemId) } : c,
      ),
    );
    safeHaptic(() => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light));
  };

  const beginRename = (category) => {
    setEditingCategoryId(category.id);
    setRenameDraft(category.name);
  };

  const commitRename = (categoryId) => {
    if (editingCategoryRef.current !== categoryId) return;
    const name = renameDraftRef.current.replace(/\s+/g, ' ').trim();
    setEditingCategoryId(null);
    if (!name) return;
    setCategories((prev) => prev.map((c) => (c.id === categoryId ? { ...c, name } : c)));
  };

  const totalItems = categories.reduce((sum, c) => sum + c.items.length, 0);

  const handleSave = async () => {
    if (saving || totalItems === 0) return;
    setSaving(true);
    const payload = categories
      .filter((c) => c.items.length > 0)
      .map((c) => ({ name: c.name, items: c.items.map((i) => i.text) }));
    const ok = await onSave?.(payload);
    setSaving(false);
    if (ok !== false) animateClose();
  };

  const registerSectionNode = (sectionId, node) => {
    if (node) sectionNodesRef.current[sectionId] = node;
    else delete sectionNodesRef.current[sectionId];
  };

  const registerItemNode = (sectionId, itemId, node) => {
    const key = `${sectionId}::${itemId}`;
    if (node) itemNodesRef.current[key] = node;
    else delete itemNodesRef.current[key];
  };

  const draggedItem = drag
    ? categories
        .find((c) => c.id === drag.fromSectionId)
        ?.items.find((i) => i.id === drag.itemId) || null
    : null;
  const sheetTopY = windowHeight - currentHeightRef.current;

  return (
    <Modal
      visible={visible}
      transparent
      animationType="none"
      statusBarTranslucent
      onRequestClose={animateClose}
    >
      <KeyboardAvoidingView style={styles.flex}>
        <View style={[styles.root, { paddingBottom: kbHeight }]}>
          <Animated.View style={[styles.backdrop, { opacity: backdropAnim }]}>
            <Pressable
              style={styles.flex}
              onPress={() => {
                if (!dismissKeyboardIfOpen()) animateClose();
              }}
              accessibilityLabel="Dismiss"
            />
          </Animated.View>

          {/* Native slide (sheetY) and JS height (heightAnim) MUST
              stay on separate views: sharing one style makes RN mark
              heightAnim 'native' when sheetY animates natively, and
              the next JS spring on heightAnim throws on device. */}
          <Animated.View
            style={[{ transform: [{ translateY: sheetY }] }]}
          >
            <Animated.View style={[styles.sheet, { height: heightAnim }]}>
            <View {...headerPanHandlers} style={styles.header}>
              <View style={styles.handleWrap}>
                <View style={styles.handle} />
              </View>
              <View style={styles.titleRow}>
                <Text style={styles.title}>Restore Data</Text>
                <View style={styles.headerFileActions}>
                  <Pressable
                    onPress={handleImportFile}
                    hitSlop={8}
                    accessibilityRole="button"
                    accessibilityLabel="Import restore file"
                    style={({ pressed }) => [
                      styles.headerActionButton,
                      pressed && styles.rowPressed,
                    ]}
                  >
                    <Ionicons name="download-outline" size={14} color={palette.textDim} />
                    <Text style={styles.headerActionText}>Import</Text>
                  </Pressable>
                  <Pressable
                    onPress={handleSaveFile}
                    hitSlop={8}
                    accessibilityRole="button"
                    accessibilityLabel="Save restore file"
                    style={({ pressed }) => [
                      styles.headerActionButton,
                      pressed && styles.rowPressed,
                    ]}
                  >
                    <Ionicons name="save-outline" size={14} color={palette.textDim} />
                    <Text style={styles.headerActionText}>Save</Text>
                  </Pressable>
                </View>
                <Pressable
                  {...closePress}
                  hitSlop={10}
                  accessibilityRole="button"
                  accessibilityLabel="Close restore data"
                  style={({ pressed }) => [styles.closeButton, pressed && styles.rowPressed]}
                >
                  <Ionicons name="close" size={22} color={palette.textDim} />
                </Pressable>
              </View>
            </View>

            <Animated.View
              style={[
                styles.content,
                {
                  opacity: contentAnim,
                  transform: [
                    {
                      translateY: contentAnim.interpolate({
                        inputRange: [0, 1],
                        outputRange: [8, 0],
                      }),
                    },
                  ],
                },
              ]}
            >
              {stage === 'input' ? (
                <ScrollView
                  ref={inputScrollRef}
                  style={styles.flex}
                  contentContainerStyle={styles.inputScrollContent}
                  keyboardShouldPersistTaps="handled"
                  showsVerticalScrollIndicator
                >
                  <View style={styles.textBoxWrap}>
                    <TextInput
                      style={styles.textBox}
                      value={text}
                      onChangeText={(value) => {
                        setText(value);
                        if (inputError) setInputError('');
                      }}
                      onFocus={(event) => {
                        placeCursorAtEnd(event, text);
                        scrollToFocusedInput(inputScrollRef, event, 'end');
                      }}
                      placeholder={TEXT_BOX_PLACEHOLDER}
                      placeholderTextColor={palette.textFaint}
                      multiline
                      textAlignVertical="top"
                      autoCapitalize="none"
                      autoCorrect={false}
                      spellCheck={false}
                      accessibilityLabel="Paste list text to restore"
                    />
                  </View>
                  {inputError ? <Text style={styles.inputError}>{inputError}</Text> : null}
                  <View style={styles.saveBar}>
                    <Pressable
                      onPress={handleImportText}
                      disabled={!text.trim()}
                      accessibilityRole="button"
                      accessibilityLabel="Import pasted list text"
                      style={({ pressed }) => [
                        styles.saveButton,
                        !text.trim() && styles.saveButtonDisabled,
                        pressed && styles.rowPressed,
                      ]}
                    >
                      <AccentGlossFill />
                      <Text style={styles.saveButtonText}>Import</Text>
                    </Pressable>
                  </View>
                </ScrollView>
              ) : null}

              {stage === 'editing' ? (
                <>
                  <View style={styles.editTopRow}>
                    <Text style={styles.hintFlex}>
                      Drag items between categories, tap a name to rename, trash what you don't
                      need.
                    </Text>
                    <Pressable
                      onPress={() => setStage('input')}
                      hitSlop={8}
                      accessibilityRole="button"
                      accessibilityLabel="Back to text box"
                      style={({ pressed }) => [pressed && styles.rowPressed]}
                    >
                      <Text style={styles.backText}>Edit text</Text>
                    </Pressable>
                  </View>
                  <ScrollView
                    style={styles.flex}
                    contentContainerStyle={styles.editorContent}
                    showsVerticalScrollIndicator
                    indicatorStyle="white"
                    scrollEnabled={!drag}
                    onLayout={() => setTimeout(measureDragTargets, 80)}
                  >
                    {categories.map((category, sectionIndex) => {
                      const isOver = drag?.overSectionId === category.id;
                      const isEditing = editingCategoryId === category.id;
                      return (
                        <View
                          key={category.id}
                          ref={(node) => registerSectionNode(category.id, node)}
                          style={[styles.section, isOver && styles.sectionOver]}
                        >
                          <View style={styles.sectionHeader}>
                            <View
                              style={[
                                styles.sectionDot,
                                { backgroundColor: MUTED_DOTS[sectionIndex % MUTED_DOTS.length] },
                              ]}
                            />
                            {isEditing ? (
                              <TextInput keyboardAppearance="dark" inputAccessoryViewID={KEYBOARD_DONE_ACCESSORY_ID}
                                style={styles.renameInput}
                                value={renameDraft}
                                onChangeText={(textValue) => {
                                  setRenameDraft(textValue);
                                  syncAccessoryFromField(textValue);
                                }}
                                onFocus={(event) => {
                                  placeCursorAtEnd(event, renameDraft);
                                  // sw182: center the rename field
                                  // above the keyboard on web (the
                                  // sheet already shrinks/lifts by
                                  // kbHeight); native keeps place.
                                  scrollToFocusedInput(null, event, 'center');
                                  focusAccessoryTarget(
                                    setRenameDraft,
                                    renameDraft,
                                    60,
                                  );
                                }}
                                autoFocus
                                returnKeyType="done"
                                maxLength={60}
                                accessibilityLabel="Category name"
                                onSubmitEditing={() => commitRename(category.id)}
                                onBlur={() => {
                                  blurAccessoryTarget();
                                  commitRename(category.id);
                                }}
                              />
                            ) : (
                              <Pressable
                                onPress={() => beginRename(category)}
                                accessibilityRole="button"
                                accessibilityLabel={`Rename ${category.name}`}
                                style={styles.renameTrigger}
                              >
                                <Text style={styles.sectionName} numberOfLines={1}>
                                  {category.name}
                                </Text>
                                <Ionicons name="pencil" size={14} color={palette.textFaint} />
                              </Pressable>
                            )}
                            <Text style={styles.sectionCount}>{category.items.length}</Text>
                          </View>
                          {category.items.map((item) => (
                            <RestoreItemRow
                              key={item.id}
                              item={item}
                              sectionId={category.id}
                              isDragSource={drag?.itemId === item.id}
                              registerNode={registerItemNode}
                              onDelete={handleDeleteItem}
                              dragHandlersRef={dragHandlersRef}
                            />
                          ))}
                          {category.items.length === 0 ? (
                            <Text style={styles.emptySection}>No items</Text>
                          ) : null}
                        </View>
                      );
                    })}
                  </ScrollView>
                  <View style={styles.saveBar}>
                    <Pressable
                      onPress={handleSave}
                      disabled={saving || totalItems === 0}
                      accessibilityRole="button"
                      accessibilityLabel="Save restored data"
                      style={({ pressed }) => [
                        styles.saveButton,
                        (saving || totalItems === 0) && styles.saveButtonDisabled,
                        pressed && styles.rowPressed,
                      ]}
                    >
                      <AccentGlossFill />
                      <Text style={styles.saveButtonText}>Save</Text>
                    </Pressable>
                  </View>
                </>
              ) : null}
            </Animated.View>

            {drag && draggedItem ? (
              <View
                pointerEvents="none"
                style={[
                  styles.dragGhost,
                  {
                    transform: [
                      { translateY: drag.pointerY - sheetTopY - 26 },
                      { scale: 1.02 },
                    ],
                  },
                ]}
              >
                <View style={styles.dragHandle}>
                  <Ionicons name="menu" size={22} color={palette.textFaint} />
                </View>
                <Text style={styles.itemText} numberOfLines={2}>
                  {draggedItem.text}
                </Text>
                <View style={styles.deleteButton}>
                  <Ionicons name="trash-outline" size={20} color={palette.textFaint} />
                </View>
              </View>
            ) : null}
            </Animated.View>
          </Animated.View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

function createStyles(palette) {
  return StyleSheet.create({
  flex: { flex: 1 },
  root: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  backdrop: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(0, 0, 0, 0.55)',
  },
  sheet: {
    backgroundColor: palette.bgElevated,
    borderTopLeftRadius: radius.xl,
    borderTopRightRadius: radius.xl,
    overflow: 'hidden',
  },
  header: {
    paddingHorizontal: spacing.lg,
    paddingBottom: spacing.sm,
  },
  handleWrap: {
    alignItems: 'center',
    paddingTop: spacing.sm,
    paddingBottom: spacing.sm,
  },
  handle: {
    width: 36,
    height: 5,
    borderRadius: 3,
    backgroundColor: palette.borderStrong,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    minHeight: 40,
  },
  headerFileActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  headerActionButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 2,
    paddingVertical: 2,
  },
  headerActionText: {
    fontSize: 13,
    fontWeight: '600',
    color: palette.textDim,
  },
  title: {
    fontSize: 20,
    fontWeight: '700',
    letterSpacing: -0.3,
    color: palette.text,
  },
  closeButton: {
    width: 36,
    height: 36,
    marginLeft: 'auto',
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: palette.surface2,
  },
  content: {
    flex: 1,
    paddingHorizontal: spacing.lg,
  },
  inputScrollContent: {
    flexGrow: 1,
  },
  rowPressed: {
    opacity: 0.7,
  },
  // Text box stage
  hintFlex: {
    flex: 1,
    fontSize: 13,
    lineHeight: 18,
    color: palette.textFaint,
    marginRight: spacing.sm,
  },
  textBoxWrap: {
    flex: 1,
    minHeight: 170,
    borderWidth: 1,
    borderColor: palette.separator,
    borderRadius: radius.lg,
    backgroundColor: palette.surface2,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    marginBottom: spacing.sm,
  },
  textBox: {
    flex: 1,
    fontSize: 16,
    lineHeight: 22,
    color: palette.text,
    textAlignVertical: 'top',
  },
  inputError: {
    fontSize: 14,
    lineHeight: 19,
    color: '#E5484D',
    marginBottom: spacing.sm,
  },
  editTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: spacing.sm,
  },
  backText: {
    fontSize: 15,
    fontWeight: '600',
    color: palette.accent,
  },
  // Editor
  editorContent: {
    paddingBottom: spacing.lg,
    gap: spacing.md,
  },
  section: {
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: 'transparent',
    backgroundColor: palette.surface2,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.sm,
  },
  sectionOver: {
    borderColor: palette.accent,
    backgroundColor: 'rgba(37, 99, 235, 0.10)',
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 36,
    paddingHorizontal: spacing.xs,
    marginBottom: spacing.xs,
  },
  sectionDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
    marginRight: spacing.sm,
  },
  renameTrigger: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  sectionName: {
    fontSize: 17,
    fontWeight: '700',
    color: palette.text,
  },
  renameInput: {
    flex: 1,
    fontSize: 17,
    fontWeight: '700',
    color: palette.text,
    paddingVertical: 0,
    marginRight: spacing.sm,
  },
  sectionCount: {
    fontSize: 13,
    fontWeight: '600',
    color: palette.textFaint,
  },
  emptySection: {
    fontSize: 14,
    color: palette.textFaint,
    paddingHorizontal: spacing.xs,
    paddingVertical: spacing.sm,
  },
  itemRow: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 48,
    borderRadius: radius.md,
    paddingHorizontal: spacing.xs,
  },
  itemRowDragSource: {
    opacity: 0.25,
  },
  dragHandle: {
    width: 40,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: spacing.xs,
  },
  itemText: {
    flex: 1,
    fontSize: 16,
    fontWeight: '500',
    color: palette.text,
  },
  deleteButton: {
    width: 40,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 10,
    overflow: 'hidden',
  },
  dragGhost: {
    position: 'absolute',
    top: 0,
    left: spacing.lg,
    right: spacing.lg,
    height: 52,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: palette.surface2,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: palette.borderStrong,
    paddingHorizontal: spacing.xs,
    shadowColor: '#000',
    shadowOpacity: 0.4,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 6 },
    elevation: 8,
  },
  saveBar: {
    paddingTop: spacing.sm,
    paddingBottom: spacing.sm,
  },
  saveButton: {
    height: 52,
    borderRadius: radius.lg,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
  saveButtonDisabled: {
    opacity: 0.45,
  },
  saveButtonText: {
    fontSize: 17,
    fontWeight: '600',
    color: palette.onAccent,
  },
  });
}

const stylesDark = createStyles(palette);
const stylesLight = createStyles(paletteLight);
