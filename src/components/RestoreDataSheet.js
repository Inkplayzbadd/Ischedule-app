import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Animated,
  Easing,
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
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { palette, radius, spacing } from '../theme';
import AccentGlossFill from './AccentGlossFill';
import { pickFromCamera, pickFromFiles, pickFromLibrary } from '../utils/pickImage';
import { extractStructuredList } from '../services/visionExtraction';

/**
 * Restore Data: turn a photo of a list into structured categories.
 *
 * Bottom sheet (spring slide-up, drag-indicator header, swipe-down to
 * dismiss) with three source rows. Picking an image sends it to the
 * vision model; while that runs, pulsing skeleton bars stand in for the
 * results. The extracted categories are then editable — drag items
 * between categories by their handle, tap a category name to rename it,
 * trash items — before Save hands them to App (haptic on save).
 */

const SOURCE_ROWS = [
  { key: 'camera', label: 'Take Photo', icon: 'camera' },
  { key: 'library', label: 'Choose from Library', icon: 'images' },
  { key: 'files', label: 'Choose from Files', icon: 'folder-open' },
];

// Muted dot colours assigned per extracted category, in order.
const MUTED_DOTS = ['#8D99AE', '#93A29B', '#A79B8A', '#9B8FA6', '#8FA0B5', '#A69A90'];

const SKELETON_WIDTHS = ['72%', '46%', '64%', '38%', '58%', '44%'];

function safeHaptic(fn) {
  try {
    const result = fn();
    if (result && typeof result.catch === 'function') result.catch(() => {});
  } catch (e) {
    // Haptics are best-effort (unsupported on web / some Android).
  }
}

function RestoreItemRow({ item, sectionId, isDragSource, registerNode, onDelete, dragHandlersRef }) {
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
        <Ionicons name="trash-outline" size={20} color={palette.textFaint} />
      </Pressable>
    </View>
  );
}

export default function RestoreDataSheet({ visible, onClose, onSave }) {
  const insets = useSafeAreaInsets();
  const { height: windowHeight } = useWindowDimensions();
  const windowHeightRef = useRef(windowHeight);
  windowHeightRef.current = windowHeight;

  const [stage, setStage] = useState('source');
  const [busyKind, setBusyKind] = useState(null);
  const [errorMessage, setErrorMessage] = useState('');
  const [categories, setCategories] = useState([]);
  const [editingCategoryId, setEditingCategoryId] = useState(null);
  const [renameDraft, setRenameDraft] = useState('');
  const [saving, setSaving] = useState(false);
  const [drag, setDrag] = useState(null);

  const sheetY = useRef(new Animated.Value(windowHeight)).current;
  const backdropAnim = useRef(new Animated.Value(0)).current;
  const heightAnim = useRef(new Animated.Value(280)).current;
  const contentAnim = useRef(new Animated.Value(1)).current;
  const skeletonAnim = useRef(new Animated.Value(0)).current;

  const closingRef = useRef(false);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const abortRef = useRef(null);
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

  const nextId = (prefix) => {
    idCounterRef.current += 1;
    return `${prefix}-${Date.now()}-${idCounterRef.current}`;
  };

  const targetHeightFor = (value) => {
    switch (value) {
      case 'loading':
        return 300 + insets.bottom;
      case 'error':
        return 320 + insets.bottom;
      case 'editing':
        return Math.round(windowHeight * 0.88);
      default:
        return 264 + insets.bottom;
    }
  };

  // Reset + spring in whenever the sheet opens.
  useEffect(() => {
    if (!visible) return;
    closingRef.current = false;
    setStage('source');
    setBusyKind(null);
    setErrorMessage('');
    setCategories([]);
    setEditingCategoryId(null);
    setRenameDraft('');
    setSaving(false);
    setDrag(null);
    sectionNodesRef.current = {};
    itemNodesRef.current = {};
    abortRef.current?.abort?.();
    abortRef.current = null;
    const startHeight = targetHeightFor('source');
    currentHeightRef.current = startHeight;
    sheetY.setValue(windowHeightRef.current);
    heightAnim.setValue(startHeight);
    backdropAnim.setValue(0);
    Animated.spring(sheetY, {
      toValue: 0,
      stiffness: 260,
      damping: 30,
      mass: 0.9,
      useNativeDriver: true,
    }).start();
    Animated.timing(backdropAnim, {
      toValue: 1,
      duration: 220,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    }).start();
    // insets only matter for the first layout pass.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, sheetY, heightAnim, backdropAnim]);

  // Stage changes animate the sheet height and cross-fade the content.
  useEffect(() => {
    const target = targetHeightFor(stage);
    currentHeightRef.current = target;
    Animated.spring(heightAnim, {
      toValue: target,
      stiffness: 240,
      damping: 32,
      mass: 0.9,
      useNativeDriver: false,
    }).start();
    contentAnim.setValue(0);
    Animated.timing(contentAnim, {
      toValue: 1,
      duration: 200,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    }).start();
    // targetHeightFor reads live insets/windowHeight.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stage, heightAnim, contentAnim]);

  // Pulsing skeleton while the vision model works.
  useEffect(() => {
    if (stage !== 'loading') return undefined;
    skeletonAnim.setValue(0);
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(skeletonAnim, { toValue: 1, duration: 650, useNativeDriver: true }),
        Animated.timing(skeletonAnim, { toValue: 0, duration: 650, useNativeDriver: true }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [stage, skeletonAnim]);

  const animateClose = useCallback(() => {
    if (closingRef.current) return;
    closingRef.current = true;
    abortRef.current?.abort?.();
    setDrag(null);
    Animated.spring(sheetY, {
      toValue: windowHeightRef.current,
      stiffness: 300,
      damping: 32,
      mass: 0.9,
      useNativeDriver: true,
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
            Animated.spring(sheetY, {
              toValue: 0,
              speed: 24,
              bounciness: 4,
              useNativeDriver: true,
            }).start();
          }
        },
        onPanResponderTerminate: () => {
          Animated.spring(sheetY, {
            toValue: 0,
            speed: 24,
            bounciness: 4,
            useNativeDriver: true,
          }).start();
        },
      }),
    [sheetY, animateClose],
  );

  const handlePick = async (kind) => {
    if (busyKind || saving) return;
    setBusyKind(kind);
    try {
      const picker =
        kind === 'camera' ? pickFromCamera : kind === 'library' ? pickFromLibrary : pickFromFiles;
      const asset = await picker();
      if (!asset) {
        setBusyKind(null);
        return;
      }
      const controller = new AbortController();
      abortRef.current = controller;
      setErrorMessage('');
      setStage('loading');
      const extracted = await extractStructuredList(asset, { signal: controller.signal });
      setCategories(
        extracted.map((category) => ({
          id: nextId('cat'),
          name: category.name,
          items: category.items.map((text) => ({ id: nextId('item'), text })),
        })),
      );
      setStage('editing');
    } catch (error) {
      if (error?.name !== 'AbortError') {
        setErrorMessage(error?.message || 'Something went wrong reading that photo. Try again.');
        setStage('error');
      }
    } finally {
      setBusyKind(null);
    }
  };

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

  const skeletonOpacity = skeletonAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [0.35, 0.85],
  });

  return (
    <Modal
      visible={visible}
      transparent
      animationType="none"
      statusBarTranslucent
      onRequestClose={animateClose}
    >
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={styles.flex}
      >
        <View style={styles.root}>
          <Animated.View style={[styles.backdrop, { opacity: backdropAnim }]}>
            <Pressable style={styles.flex} onPress={animateClose} accessibilityLabel="Dismiss" />
          </Animated.View>

          <Animated.View
            style={[
              styles.sheet,
              { height: heightAnim, transform: [{ translateY: sheetY }] },
            ]}
          >
            <View {...headerPanHandlers} style={styles.header}>
              <View style={styles.handleWrap}>
                <View style={styles.handle} />
              </View>
              <View style={styles.titleRow}>
                <Text style={styles.title}>Restore Data</Text>
                <Pressable
                  onPress={animateClose}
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
              {stage === 'source' ? (
                <View>
                  {SOURCE_ROWS.map((row, index) => (
                    <React.Fragment key={row.key}>
                      {index > 0 ? <View style={styles.divider} /> : null}
                      <Pressable
                        onPress={() => handlePick(row.key)}
                        disabled={Boolean(busyKind)}
                        accessibilityRole="button"
                        accessibilityLabel={row.label}
                        style={({ pressed }) => [
                          styles.sourceRow,
                          pressed && styles.sourceRowPressed,
                          busyKind && styles.busyRow,
                        ]}
                      >
                        <View style={styles.sourceIcon}>
                          <Ionicons name={row.icon} size={24} color={palette.text} />
                        </View>
                        <Text style={styles.sourceLabel}>{row.label}</Text>
                        {busyKind === row.key ? (
                          <Ionicons name="hourglass-outline" size={18} color={palette.textFaint} />
                        ) : (
                          <Ionicons name="chevron-forward" size={18} color={palette.textFaint} />
                        )}
                      </Pressable>
                    </React.Fragment>
                  ))}
                </View>
              ) : null}

              {stage === 'loading' ? (
                <View style={styles.skeletonWrap} accessibilityLabel="Reading photo">
                  <Text style={styles.skeletonCaption}>Reading your photo…</Text>
                  {SKELETON_WIDTHS.map((width, index) => (
                    <Animated.View
                      key={index}
                      style={[styles.skeletonBar, { width, opacity: skeletonOpacity }]}
                    />
                  ))}
                </View>
              ) : null}

              {stage === 'error' ? (
                <View style={styles.errorWrap}>
                  <Ionicons name="alert-circle-outline" size={40} color={palette.textFaint} />
                  <Text style={styles.errorText}>{errorMessage}</Text>
                  <Pressable
                    onPress={() => {
                      setErrorMessage('');
                      setStage('source');
                    }}
                    accessibilityRole="button"
                    accessibilityLabel="Try again"
                    style={({ pressed }) => [styles.tryButton, pressed && styles.rowPressed]}
                  >
                    <Text style={styles.tryButtonText}>Try Again</Text>
                  </Pressable>
                </View>
              ) : null}

              {stage === 'editing' ? (
                <>
                  <Text style={styles.hint}>
                    Drag items between categories, tap a name to rename, trash what you don't need.
                  </Text>
                  <ScrollView
                    style={styles.flex}
                    contentContainerStyle={styles.editorContent}
                    showsVerticalScrollIndicator={false}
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
                              <TextInput
                                style={styles.renameInput}
                                value={renameDraft}
                                onChangeText={setRenameDraft}
                                autoFocus
                                selectTextOnFocus
                                returnKeyType="done"
                                maxLength={60}
                                accessibilityLabel="Category name"
                                onSubmitEditing={() => commitRename(category.id)}
                                onBlur={() => commitRename(category.id)}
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
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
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
    justifyContent: 'space-between',
    minHeight: 40,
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
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: palette.surface2,
  },
  content: {
    flex: 1,
    paddingHorizontal: spacing.lg,
  },
  rowPressed: {
    opacity: 0.7,
  },
  // Source rows
  sourceRow: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 56,
    borderRadius: radius.md,
    paddingHorizontal: spacing.xs,
  },
  sourceRowPressed: {
    backgroundColor: palette.surface2,
  },
  busyRow: {
    opacity: 0.5,
  },
  sourceIcon: {
    width: 28,
    alignItems: 'center',
    marginRight: spacing.md,
  },
  sourceLabel: {
    flex: 1,
    fontSize: 17,
    fontWeight: '500',
    color: palette.text,
  },
  divider: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: palette.separator,
    marginLeft: spacing.lg + 28 + spacing.md,
  },
  // Skeleton
  skeletonWrap: {
    paddingTop: spacing.md,
  },
  skeletonCaption: {
    fontSize: 13,
    color: palette.textFaint,
    marginBottom: spacing.md,
  },
  skeletonBar: {
    height: 16,
    borderRadius: 4,
    backgroundColor: palette.surface3,
    marginBottom: spacing.md,
  },
  // Error
  errorWrap: {
    alignItems: 'center',
    paddingTop: spacing.lg,
    paddingHorizontal: spacing.lg,
  },
  errorText: {
    fontSize: 15,
    lineHeight: 21,
    color: palette.textDim,
    textAlign: 'center',
    marginTop: spacing.md,
    marginBottom: spacing.lg,
  },
  tryButton: {
    minHeight: 44,
    paddingHorizontal: spacing.xl,
    borderRadius: radius.lg,
    backgroundColor: palette.surface2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tryButtonText: {
    fontSize: 17,
    fontWeight: '600',
    color: palette.text,
  },
  // Editor
  hint: {
    fontSize: 13,
    lineHeight: 18,
    color: palette.textFaint,
    marginBottom: spacing.sm,
  },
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
