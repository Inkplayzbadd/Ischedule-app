import React, { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { Animated, Easing, Modal, PanResponder, Pressable, ScrollView, StyleSheet, Text, TextInput, useWindowDimensions, View } from 'react-native';
import { KEYBOARD_DONE_ACCESSORY_ID } from './KeyboardDoneAccessory';
import { Ionicons } from '@expo/vector-icons';
import { BlurView } from 'expo-blur';
import { EVENT_COLORS, colorFor, palette, radius, spacing, paletteLight, useTheme } from '../theme';
import HighlightFlash from './HighlightFlash';
import AccentGlossFill from './AccentGlossFill';
import { animateExpand, PANEL_EXPAND_SPRING } from '../utils/motion';
import HsvColorPicker from './HsvColorPicker';
import RingCheckmark from './RingCheckmark';
import useRecentColors from '../hooks/useRecentColors';
import useInstantPress from '../utils/useInstantPress';
import { guardInstantPress, guardPress } from '../utils/swipeGuard';
import { placeCursorAtEnd } from '../utils/textInputCursor';
import {
  blurAccessoryTarget,
  dismissKeyboardIfOpen,
  focusAccessoryTarget,
  syncAccessoryColor,
  syncAccessoryFromField,
} from '../utils/keyboardAccessoryStore';
import {
  clearTodoDragTarget,
  endTodoDrag,
  getTodoDragSession,
  moveTodoDrag,
  registerTodoCard,
  setTodoDragTarget,
  startTodoDrag,
  subscribeTodoDragSession,
} from '../utils/todoDragSession';

/**
 * One category group card from the reference layout: coloured category dot,
 * circular arrow action, circular task check-offs, and a delete affordance
 * while delete mode is active.
 */
export default function TodoCard({
  group,
  deleteMode = false,
  editMode = false,
  onToggle,
  onRenameTodo,
  onEnterEditMode,
  onEnterDeleteMode,
  onDelete,
  onDeleteCategory,
  onRenameCategory,
  onDropTodoOnDate,
  onAddTodoToCategory,
  onReorderTodos,
  onMoveTodoToCategory,
  highlightedTodoId = null,
  highlighted = false,
  textScale = 1,
  // Square-tile minimum height (card at least as tall as wide).
  // Off in one-column layout, where full-width cards would balloon
  // into huge rectangles instead of fitting their items.
  fillSquare = true,
}) {
  const palette = useTheme();
  const styles = palette === paletteLight ? stylesLight : stylesDark;
  const color = colorFor(group.colorKey);

  // Square tile: the card is at least as tall as it is wide (measured from
  // its own layout). Content taller than that (many items, open settings
  // menu) still grows the box instead of overflowing.
  const [cardWidth, setCardWidth] = useState(0);
  const [expanded, setExpanded] = useState(false);

  // Header settings (gear beside the +): sw228 horizontal frosted
  // icon pill under the gear (red trash = enter Delete Mode for
  // this category, pencil = scoped Edit Mode) replacing the old
  // text AnchoredPopover. The gear rotates 90deg as the pill
  // expands; picking an icon or tapping outside collapses it
  // back into the gear (gearPillMounted keeps it mounted through
  // the exit, like the top-left rail).
  const [actionsOpen, setActionsOpen] = useState(false);
  const [gearPillMounted, setGearPillMounted] = useState(false);
  const [gearAnchor, setGearAnchor] = useState(null);
  const gearRef = useRef(null);
  const gearAnim = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (actionsOpen) {
      setGearPillMounted(true);
      animateExpand(gearAnim, 1).start();
    } else {
      animateExpand(gearAnim, 0).start(({ finished }) => {
        if (finished) setGearPillMounted(false);
      });
    }
  }, [actionsOpen, gearAnim]);

  // Cached gear rect (kept fresh on layout) so the settings pill
  // opens on the press itself instead of waiting for a
  // measureInWindow round-trip; the measure below then refines it.
  const gearAnchorRef = useRef(null);
  const toggleActions = () => {
    if (actionsOpen) {
      setActionsOpen(false);
      return;
    }
    if (gearAnchorRef.current) setGearAnchor(gearAnchorRef.current);
    setActionsOpen(true);
    gearRef.current?.measureInWindow?.((px, py, w, h) => {
      const rect = { x: px, y: py, width: w, height: h };
      gearAnchorRef.current = rect;
      setGearAnchor(rect);
    });
  };

  // Edit-mode category rename: the pencil beside the category name
  // opens a small centred panel that expands out of the pencil
  // button (anchored via measureInWindow - the carousel transform
  // makes plain measure() land in the wrong place).
  const { width: screenWidth, height: screenHeight } = useWindowDimensions();
  const [renameOpen, setRenameOpen] = useState(false);
  const [renameDraft, setRenameDraft] = useState('');
  const [renameError, setRenameError] = useState('');
  // Category colour is edited from this same panel (item pencils
  // stay name-only) and from the keyboard bar's colour dots while
  // its name field is focused. Seeded from the group on open.
  const [renameColorDraft, setRenameColorDraft] = useState(group.colorKey);
  // Colour picking mirrors the new-category creator exactly: preset/
  // recent dots record immediately, HSV drags record once settled.
  const { recents: renameRecents, record: recordRenameColor } =
    useRecentColors();
  const handleRenameDotPress = (key) => {
    recordRenameColor(key, { immediate: true });
    setRenameColorDraft(key);
    // Keep the keyboard bar's colour dots in sync when the pick
    // comes from this panel (bar picks arrive through here too).
    syncAccessoryColor(key);
  };
  const handleRenameHsvChange = (next) => {
    recordRenameColor(next);
    setRenameColorDraft(next);
    syncAccessoryColor(next);
  };
  const [pencilAnchor, setPencilAnchor] = useState(null);
  const pencilRef = useRef(null);
  const renameAnim = useRef(new Animated.Value(0)).current;
  const renameDragY = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (!renameOpen) return;
    renameAnim.setValue(0);
    renameDragY.setValue(0);
    animateExpand(renameAnim, 1, { spring: PANEL_EXPAND_SPRING }).start();
  }, [renameOpen, renameAnim, renameDragY]);

  const openRename = () => {
    setRenameDraft(group.category);
    setRenameColorDraft(group.colorKey);
    setRenameError('');
    const node = pencilRef.current;
    if (node) {
      node.measureInWindow((px, py, w, h) => {
        setPencilAnchor({ x: px, y: py, width: w, height: h });
        setRenameOpen(true);
      });
    } else {
      setRenameOpen(true);
    }
  };

  const closeRename = useCallback(() => setRenameOpen(false), []);

  const trimmedRename = renameDraft.replace(/\s+/g, ' ').trim();
  const renameColorChanged = renameColorDraft !== group.colorKey;
  const canSaveRename =
    trimmedRename.length > 0 &&
    (trimmedRename !== group.category || renameColorChanged);

  const handleSaveRename = async () => {
    if (!trimmedRename) {
      setRenameError('Give the category a name first.');
      return;
    }
    if (trimmedRename === group.category && !renameColorChanged) {
      setRenameOpen(false);
      return;
    }
    if (!onRenameCategory) return;
    const result = await onRenameCategory(
      group,
      trimmedRename,
      renameColorChanged ? renameColorDraft : undefined,
    );
    if (result === true) {
      setRenameOpen(false);
    } else if (typeof result === 'string') {
      setRenameError(result);
    }
  };

  // Edit-mode item rename: the pencil circle on a list item opens
  // the same kind of small centred panel as the category rename
  // (expanding out of the pencil), but with only one thing to
  // change - the item's name. Colour/category stay untouched here;
  // colour is changed from the category pencil panel only.
  const [itemRenameOpen, setItemRenameOpen] = useState(false);
  const [itemRenameTodo, setItemRenameTodo] = useState(null);
  const [itemRenameDraft, setItemRenameDraft] = useState('');
  const [itemRenameError, setItemRenameError] = useState('');
  const [itemAnchor, setItemAnchor] = useState(null);
  const itemRenameAnim = useRef(new Animated.Value(0)).current;
  const itemDragY = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (!itemRenameOpen) return;
    itemRenameAnim.setValue(0);
    itemDragY.setValue(0);
    animateExpand(itemRenameAnim, 1, { spring: PANEL_EXPAND_SPRING }).start();
  }, [itemRenameOpen, itemRenameAnim, itemDragY]);

  const openItemRename = (todo, anchor) => {
    setItemRenameTodo(todo);
    setItemRenameDraft(todo.title || '');
    setItemRenameError('');
    setItemAnchor(anchor);
    setItemRenameOpen(true);
  };

  const closeItemRename = useCallback(() => setItemRenameOpen(false), []);

  const trimmedItemTitle = itemRenameDraft.replace(/\s+/g, ' ').trim();
  const canSaveItemRename =
    trimmedItemTitle.length > 0 &&
    Boolean(itemRenameTodo) &&
    trimmedItemTitle !== itemRenameTodo.title;

  const handleSaveItemRename = async () => {
    if (!trimmedItemTitle) {
      setItemRenameError('Give the item a name first.');
      return;
    }
    if (!itemRenameTodo || trimmedItemTitle === itemRenameTodo.title) {
      setItemRenameOpen(false);
      return;
    }
    if (!onRenameTodo) return;
    const result = await onRenameTodo(itemRenameTodo, trimmedItemTitle);
    if (result === true) {
      setItemRenameOpen(false);
    } else if (typeof result === 'string') {
      setItemRenameError(result);
    }
  };

  // Add-assignment panel: the header + button opens the same kind
  // of simple panel as the item pencil rename (expanding out of
  // the button to screen centre) with a single name field - the
  // new item always lands in this card's category with its colour,
  // so there is nothing else to choose here.
  const [addOpen, setAddOpen] = useState(false);
  const [addDraft, setAddDraft] = useState('');
  const [addError, setAddError] = useState('');
  const [addAnchor, setAddAnchor] = useState(null);
  const addRef = useRef(null);
  const addAnchorRef = useRef(null);
  const addAnim = useRef(new Animated.Value(0)).current;
  const addDragY = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (!addOpen) return;
    addAnim.setValue(0);
    addDragY.setValue(0);
    animateExpand(addAnim, 1, { spring: PANEL_EXPAND_SPRING }).start();
  }, [addOpen, addAnim, addDragY]);

  const openAddItem = () => {
    setAddDraft('');
    setAddError('');
    // Open on the press itself from the layout-cached rect (like the
    // gear popover), then refine it - no measure delay.
    if (addAnchorRef.current) {
      setAddAnchor(addAnchorRef.current);
      setAddOpen(true);
      addRef.current?.measureInWindow?.((px, py, w, h) => {
        if (w > 0 && h > 0) {
          const rect = { x: px, y: py, width: w, height: h };
          addAnchorRef.current = rect;
          setAddAnchor(rect);
        }
      });
      return;
    }
    const node = addRef.current;
    if (node) {
      node.measureInWindow((px, py, w, h) => {
        const rect = { x: px, y: py, width: w, height: h };
        addAnchorRef.current = rect;
        setAddAnchor(rect);
        setAddOpen(true);
      });
    } else {
      setAddOpen(true);
    }
  };

  const closeAddItem = useCallback(() => setAddOpen(false), []);

  const trimmedAddTitle = addDraft.replace(/\s+/g, ' ').trim();
  const canSaveAddItem = trimmedAddTitle.length > 0;

  const handleSaveAddItem = async () => {
    if (!trimmedAddTitle) {
      setAddError('Give the item a name first.');
      return;
    }
    if (!onAddTodoToCategory) return;
    const result = await onAddTodoToCategory(group, trimmedAddTitle);
    if (result === true) {
      setAddOpen(false);
    } else if (typeof result === 'string') {
      setAddError(result);
    }
  };

  // Collapse long lists inside the square: show only as many rows as
  // fit above a white Show more button (edit/delete modes show all).
  const collapsedLimit = Math.max(2, Math.floor((cardWidth - 96) / 40));
  // A search-highlighted task in this box forces it open so the
  // flashed row is on screen even beyond the collapsed limit.
  const hasHighlightedTodo =
    highlightedTodoId != null &&
    group.items.some((item) => String(item.id) === String(highlightedTodoId));
  const showAll = expanded || editMode || deleteMode || hasHighlightedTodo;
  const visibleItems =
    showAll || group.items.length <= collapsedLimit
      ? group.items
      : group.items.slice(0, collapsedLimit);
  const hasMore = !editMode && !deleteMode && group.items.length > collapsedLimit;

  // --- Drag-to-reorder via the hamburger handle at the end of each row ---
  // Grabbing a handle lifts its row so it can slide up/down among the
  // other rows of the same completion segment inside this box; dropping
  // commits the new order. Checked rows stay below unchecked ones, so
  // checking still pushes a row to the bottom of this same container.
  const [drag, setDrag] = useState(null); // { id, dy, fromIndex, toIndex, layouts }
  const rowLayoutsRef = useRef({}); // todo id -> last measured layout (height source)

  const getSegmentRange = (items, index) => {
    const completed = Boolean(items[index] && items[index].completed);
    let start = index;
    while (start > 0 && Boolean(items[start - 1].completed) === completed) start -= 1;
    let end = index;
    while (end < items.length - 1 && Boolean(items[end + 1].completed) === completed) end += 1;
    return { start, end };
  };

  // Rebuild every row's slot fresh from the CURRENT visible order and
  // the measured row heights. Cached onLayout positions can go stale
  // after a swap (a row that moved still reports its old slot), which
  // made the drag math treat the original first row as still being in
  // the first slot after the 2nd row was moved up into it. Deriving
  // slots from order + heights at drag start cannot go stale.
  const ITEM_GAP = 2; // matches styles.items gap
  const snapshotLayouts = (items) => {
    const layouts = {};
    let y = 0;
    for (const item of items) {
      const measured = rowLayoutsRef.current[item.id];
      const height = measured && measured.height > 0 ? measured.height : 38;
      layouts[item.id] = { y, height };
      y += height + ITEM_GAP;
    }
    return layouts;
  };

  // --- Cross-container drag: this card as a drop target ---
  const cardRef = useRef(null);
  const itemsRef = useRef(null);
  // Re-render when the shared drag session changes (drop target
  // appearing/moving) so the highlight follows the pointer.
  const [, bumpDragSession] = useReducer((c) => c + 1, 0);
  useEffect(() => subscribeTodoDragSession(bumpDragSession), []);

  const dropInfoRef = useRef({});
  dropInfoRef.current = {
    key: group.key,
    category: group.category,
    colorKey: group.colorKey,
    ids: group.items.map((t) => t.id),
    visibleItems,
    snapshotLayouts,
  };
  useEffect(() => {
    const unregister = registerTodoCard(group.key, {
      measure: (done) => {
        cardRef.current?.measureInWindow((x, y, w, h) => {
          const cardRect = { x, y, width: w, height: h };
          if (itemsRef.current) {
            itemsRef.current.measureInWindow((ix, iy, iw, ih) => {
              done(cardRect, { x: ix, y: iy, width: iw, height: ih });
            });
          } else {
            done(cardRect, cardRect);
          }
        });
      },
      handleMove: (x, y, entry) => {
        const { cardRect, rowsRect } = entry;
        const info = dropInfoRef.current;
        // Normal-mode drags reorder within their own category only:
        // other cards never accept the row (the source card flags
        // allowCrossCategory on the session when edit mode is on).
        if (!getTodoDragSession().allowCrossCategory) {
          clearTodoDragTarget(info.key);
          return;
        }
        const inside =
          cardRect &&
          x >= cardRect.x && x <= cardRect.x + cardRect.width &&
          y >= cardRect.y && y <= cardRect.y + cardRect.height;
        if (!inside || !rowsRect) {
          clearTodoDragTarget(info.key);
          return;
        }
        const layouts = info.snapshotLayouts(info.visibleItems);
        const localY = y - rowsRect.y;
        let index = 0;
        for (const item of info.visibleItems) {
          const layout = layouts[item.id];
          if (layout && layout.y + layout.height / 2 <= localY) index += 1;
        }
        setTodoDragTarget(info.key, index, {
          category: info.category,
          colorKey: info.colorKey,
          ids: info.ids,
        });
      },
    });
    return unregister;
  }, [group.key]);

  const clampDragDy = (id, range, dy, layouts) => {
    const current = layouts[id];
    const first = visibleItems[range.start];
    const last = visibleItems[range.end];
    if (!current || !first || !last) return dy;
    let minDy = dy;
    let maxDy = dy;
    const firstLayout = layouts[first.id];
    const lastLayout = layouts[last.id];
    if (firstLayout) minDy = firstLayout.y - current.y;
    if (lastLayout) {
      maxDy = lastLayout.y + lastLayout.height - (current.y + current.height);
    }
    return Math.max(minDy, Math.min(maxDy, dy));
  };

  const dragTargetIndex = (id, fromIndex, range, dy, layouts) => {
    const current = layouts[id];
    if (!current) return fromIndex;
    // Compare the dragged row's LEADING edge with the other rows'
    // midpoints: its top edge when moving up, its bottom edge when
    // moving down. (Comparing centres instead breaks whenever rows
    // have different heights: a tall row dragged up to the clamp -
    // tops aligned - still has its centre below a short row's centre,
    // so it could never swap past it and snapped back on release.)
    const movingUp = dy < 0;
    const leadingEdge = movingUp
      ? current.y + dy
      : current.y + dy + current.height;
    let count = 0;
    for (let i = range.start; i <= range.end; i += 1) {
      if (i === fromIndex) continue;
      const layout = layouts[visibleItems[i].id];
      if (!layout) continue;
      const midpoint = layout.y + layout.height / 2;
      if (movingUp ? midpoint < leadingEdge : midpoint <= leadingEdge) count += 1;
    }
    return range.start + count;
  };

  const handleDragStart = (id) => {
    const fromIndex = visibleItems.findIndex((todo) => todo.id === id);
    if (fromIndex < 0) return;
    // Begin the shared cross-container session: locks the page swipe
    // and measures every card as a potential drop target. Title/colour
    // ride along for the floating ghost when the drag crosses onto
    // the Schedule page.
    const draggedTodo = visibleItems.find((todo) => String(todo.id) === String(id));
    startTodoDrag({
      todoId: id,
      fromKey: group.key,
      title: draggedTodo?.title || '',
      colorHex: draggedTodo ? colorFor(draggedTodo.color).hex : null,
      // Only edit-mode drags may land in another category; normal
      // drags stay on the within-category rail (but may still
      // cross to Schedule - see handleDragEnd).
      allowCrossCategory: editMode,
    });
    setDrag({
      id,
      dy: 0,
      dx: 0,
      rawDy: 0,
      fromIndex,
      toIndex: fromIndex,
      layouts: snapshotLayouts(visibleItems),
    });
  };

  const handleDragMove = (id, gestureInfo) => {
    const isObj = gestureInfo && typeof gestureInfo === 'object';
    const dy = isObj ? gestureInfo.dy || 0 : gestureInfo || 0;
    const dx = isObj ? gestureInfo.dx || 0 : 0;
    if (isObj && gestureInfo.moveX != null && gestureInfo.moveY != null) {
      moveTodoDrag(gestureInfo.moveX, gestureInfo.moveY);
    }
    setDrag((prev) => {
      if (!prev || prev.id !== id) return prev;
      const range = getSegmentRange(visibleItems, prev.fromIndex);
      const layouts = prev.layouts || snapshotLayouts(visibleItems);
      const clampedDy = clampDragDy(id, range, dy, layouts);
      const toIndex = dragTargetIndex(id, prev.fromIndex, range, clampedDy, layouts);
      if (
        clampedDy === prev.dy &&
        toIndex === prev.toIndex &&
        dx === prev.dx &&
        dy === prev.rawDy
      ) {
        return prev;
      }
      return { ...prev, dy: clampedDy, dx, rawDy: dy, toIndex };
    });
  };

  const handleDragEnd = (id, gestureInfo) => {
    const isObj = gestureInfo && typeof gestureInfo === 'object';
    const dy = isObj ? gestureInfo.dy || 0 : gestureInfo || 0;
    // Always end the session first: releases the page lock and tells
    // us whether the row was dropped over another container.
    const dragSession = endTodoDrag();
    const current = drag;
    setDrag(null);
    if (!current || current.id !== id) return;
    const draggedTodo = visibleItems.find(
      (todo) => String(todo.id) === String(id),
    );
    // Dropped on the blue + after crossing to Schedule: duplicated
    // as an event on the date currently on screen (handled in App;
    // the task stays in Tasks).
    // Normal-mode only: edit-mode drags are for moving between
    // categories, and App never flips the page mid-drag then.
    if (
      !editMode &&
      dragSession &&
      dragSession.crossedPage === 'schedule' &&
      dragSession.hoverFab &&
      dragSession.fabDateISO &&
      onDropTodoOnDate &&
      draggedTodo
    ) {
      onDropTodoOnDate({ todo: draggedTodo, dateISO: dragSession.fabDateISO });
      return;
    }
    // Dropped on a Schedule date after crossing pages: the assignment
    // is duplicated as an event on that day (handled in App; the
    // task itself stays in Tasks).
    if (
      !editMode &&
      dragSession &&
      dragSession.crossedPage === 'schedule' &&
      dragSession.targetKey === '__schedule__' &&
      dragSession.hoverDateISO &&
      onDropTodoOnDate &&
      draggedTodo
    ) {
      onDropTodoOnDate({ todo: draggedTodo, dateISO: dragSession.hoverDateISO });
      return;
    }
    // Cross-category moves are edit-mode only (normal-mode drags
    // never get a target here - other cards refuse them - and this
    // guard keeps the drop a no-op if one somehow slips through).
    if (
      editMode &&
      dragSession &&
      dragSession.targetKey &&
      dragSession.targetKey !== group.key &&
      onMoveTodoToCategory &&
      draggedTodo
    ) {
      onMoveTodoToCategory({
        todo: draggedTodo,
        fromKey: group.key,
        fromIds: group.items
          .map((todo) => todo.id)
          .filter((todoId) => String(todoId) !== String(id)),
        toKey: dragSession.targetKey,
        toCategory: dragSession.targetCategory,
        toColorKey: dragSession.targetColorKey,
        toIds: dragSession.targetIds || [],
        toIndex: dragSession.targetIndex || 0,
      });
      return;
    }
    if (!onReorderTodos) return;
    const fromIndex = current.fromIndex;
    if (fromIndex < 0 || fromIndex >= visibleItems.length) return;
    const range = getSegmentRange(visibleItems, fromIndex);
    const layouts = current.layouts || snapshotLayouts(visibleItems);
    const clampedDy = clampDragDy(id, range, dy, layouts);
    const toIndex = dragTargetIndex(id, fromIndex, range, clampedDy, layouts);
    if (toIndex === fromIndex) return;
    // Visible rows are a prefix of the full group when collapsed, so
    // visible indices map straight onto full-group indices.
    const nextFullIds = group.items.map((todo) => todo.id);
    const [movedId] = nextFullIds.splice(fromIndex, 1);
    nextFullIds.splice(toIndex, 0, movedId);
    onReorderTodos(group.key, nextFullIds);
  };

  const handleRowLayout = useCallback((id, layout) => {
    rowLayoutsRef.current[id] = layout;
  }, []);

  const rowStyleForIndex = (todo) => {
    if (!drag || todo.id !== drag.id) return undefined;
    // Held row grows noticeably (scale + lifted surface + shadow) so it
    // is obvious at a glance which item is being dragged.
    // Over another container the row follows the finger freely
    // (both axes); inside its own card it stays on the clamped rail.
    const sessionNow = getTodoDragSession();
    const crossOver =
      editMode &&
      sessionNow.active &&
      sessionNow.targetKey &&
      sessionNow.targetKey !== group.key;
    return {
      transform: crossOver
        ? [
            { translateX: drag.dx || 0 },
            { translateY: drag.rawDy != null ? drag.rawDy : drag.dy },
            { scale: 1.07 },
          ]
        : [{ translateY: drag.dy }, { scale: 1.07 }],
      opacity: 0.95,
      backgroundColor: palette.surface2,
      borderRadius: radius.sm,
      shadowColor: '#000000',
      shadowOpacity: 0.28,
      shadowRadius: 4,
      shadowOffset: { width: 0, height: 1 },
      zIndex: 10,
      elevation: 4,
    };
  };

  // How far a non-dragged row should slide to open the gap (TodoRow
  // animates towards this number so rows glide instead of teleporting).
  const shiftForIndex = (todo, index) => {
    if (!drag || todo.id === drag.id) return 0;
    const sessionNow = getTodoDragSession();
    if (
      sessionNow.active &&
      sessionNow.targetKey &&
      sessionNow.targetKey !== group.key
    ) {
      return 0; // row is visiting another container; don't shuffle home slots
    }
    const draggedLayout =
      (drag.layouts && drag.layouts[drag.id]) || rowLayoutsRef.current[drag.id];
    const shift = draggedLayout ? draggedLayout.height + 2 : 40; // + gap between rows
    if (drag.toIndex > drag.fromIndex && index > drag.fromIndex && index <= drag.toIndex) {
      return -shift;
    }
    if (drag.toIndex < drag.fromIndex && index >= drag.toIndex && index < drag.fromIndex) {
      return shift;
    }
    return 0;
  };

  const handleEnterEdit = () => {
    setActionsOpen(false);
    if (onEnterEditMode) onEnterEditMode(group.key);
  };

  // sw221: Delete in the category settings ENTERS delete mode
  // for this category (top Delete Mode bar, header trash and
  // red-X rows) instead of deleting the category outright.
  // The whole-category delete lives on the header trash shown
  // inside the mode.
  const handleEnterDelete = () => {
    setActionsOpen(false);
    if (onEnterDeleteMode) onEnterDeleteMode(group.key);
    else if (onDeleteCategory) onDeleteCategory(group);
  };

  // Icon buttons fire on press-in (no release delay).
  const gearPress = useInstantPress(toggleActions);
  const addPress = useInstantPress(openAddItem);
  const popEditPress = useInstantPress(handleEnterEdit);
  const popDeletePress = useInstantPress(handleEnterDelete);
  const categoryTrashPress = useInstantPress(() => {
    if (onDeleteCategory) onDeleteCategory(group);
  });

  const sessionNow = getTodoDragSession();
  const isDropTarget =
    sessionNow.active &&
    sessionNow.fromKey !== group.key &&
    sessionNow.targetKey === group.key;

  // The rename panel expands out of the pencil button: it starts
  // small, sitting on the pencil, and grows/moves to screen centre.
  const pencilCenterX = pencilAnchor
    ? pencilAnchor.x + pencilAnchor.width / 2
    : screenWidth / 2;
  const pencilCenterY = pencilAnchor
    ? pencilAnchor.y + pencilAnchor.height / 2
    : screenHeight / 2;
  const renameTranslateX = renameAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [pencilCenterX - screenWidth / 2, 0],
  });
  const renameTranslateY = renameAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [pencilCenterY - screenHeight / 2, 0],
  });
  const renameScale = renameAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [0.35, 1],
  });

  // The item rename panel expands out of the item's pencil circle
  // exactly like the category panel expands out of its pencil.
  const itemCenterX = itemAnchor
    ? itemAnchor.x + itemAnchor.width / 2
    : screenWidth / 2;
  const itemCenterY = itemAnchor
    ? itemAnchor.y + itemAnchor.height / 2
    : screenHeight / 2;
  const itemTranslateX = itemRenameAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [itemCenterX - screenWidth / 2, 0],
  });
  const itemTranslateY = itemRenameAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [itemCenterY - screenHeight / 2, 0],
  });
  const itemScale = itemRenameAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [0.35, 1],
  });

  // The add panel expands out of the header + button the same way.
  const addCenterX = addAnchor
    ? addAnchor.x + addAnchor.width / 2
    : screenWidth / 2;
  const addCenterY = addAnchor
    ? addAnchor.y + addAnchor.height / 2
    : screenHeight / 2;
  const addTranslateX = addAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [addCenterX - screenWidth / 2, 0],
  });
  const addTranslateY = addAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [addCenterY - screenHeight / 2, 0],
  });
  const addScale = addAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [0.35, 1],
  });

  // Swipe down from a panel's title closes it, like the bottom
  // sheets' handle drag: the panel follows the finger and springs
  // back unless released past the threshold (or with a flick).
  // sw261: memoized (closes over imports + params only) so the
  // three drag-handler memos below depend on a stable helper.
  const makePanelDragHandlers = useCallback(
    (dragY, close) =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: (_event, gesture) =>
          Math.abs(gesture.dy) > 3,
        onPanResponderMove: (_event, gesture) => {
          dragY.setValue(Math.max(0, gesture.dy));
        },
        onPanResponderRelease: (_event, gesture) => {
          if (gesture.dy > 80 || gesture.vy > 0.5) {
            Animated.timing(dragY, {
              toValue: 280,
              duration: 150,
              easing: Easing.in(Easing.cubic),
              useNativeDriver: true,
            }).start(() => close());
          } else {
            animateExpand(dragY, 0, { spring: PANEL_EXPAND_SPRING }).start();
          }
        },
        onPanResponderTerminate: () => {
          animateExpand(dragY, 0, { spring: PANEL_EXPAND_SPRING }).start();
        },
      }),
    [],
  );
  const renameDragHandlers = useMemo(
    () => makePanelDragHandlers(renameDragY, closeRename),
    [renameDragY, closeRename, makePanelDragHandlers],
  );
  const itemDragHandlers = useMemo(
    () => makePanelDragHandlers(itemDragY, closeItemRename),
    [itemDragY, closeItemRename, makePanelDragHandlers],
  );
  const addDragHandlers = useMemo(
    () => makePanelDragHandlers(addDragY, closeAddItem),
    [addDragY, closeAddItem, makePanelDragHandlers],
  );

  return (
    <>
    <View
      ref={cardRef}
      style={[
        styles.card,
        fillSquare && cardWidth > 0 && { minHeight: Math.round(cardWidth) },
      ]}
      onLayout={(event) => {
        const w = event.nativeEvent.layout.width;
        if (Math.abs(w - cardWidth) > 0.5) setCardWidth(w);
      }}
    >
      {isDropTarget ? (
        <View pointerEvents="none" style={styles.dropHighlight} />
      ) : null}
      <HighlightFlash active={highlighted} borderRadius={10} />
      <View style={styles.header}>
        <View style={styles.headerLeft}>
          <View style={[styles.dot, { backgroundColor: color.hex }]} />
          <Text
            style={[
              styles.category,
              { fontSize: Math.round(16 * textScale) },
            ]}
            numberOfLines={1}
          >
            {group.category}
          </Text>
          {deleteMode ? (
            <Pressable
              {...guardInstantPress(categoryTrashPress)}
              delayPressIn={65}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel={`Delete ${group.category} category`}
              style={({ pressed }) => [
                styles.renameButton,
                pressed && styles.renameButtonPressed,
              ]}
            >
              <Ionicons name="trash-outline" size={15} color="#EF4444" />
            </Pressable>
          ) : editMode ? (
            <Pressable
              ref={pencilRef}
              onPress={guardPress(openRename)}
              delayPressIn={65}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel={`Rename ${group.category} category`}
              style={({ pressed }) => [
                styles.renameButton,
                pressed && styles.renameButtonPressed,
              ]}
            >
              <Ionicons
                name="pencil-outline"
                size={15}
                color={palette.accentText}
              />
            </Pressable>
          ) : null}
        </View>

        {!deleteMode ? (
          <View style={styles.headerActions}>
            <Pressable
              ref={gearRef}
              {...guardInstantPress(gearPress)}
              delayPressIn={65}
              onLayout={() => {
                gearRef.current?.measureInWindow?.((px, py, w, h) => {
                  if (w > 0 && h > 0) {
                    gearAnchorRef.current = { x: px, y: py, width: w, height: h };
                  }
                });
              }}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel={
                actionsOpen
                  ? `Close settings for ${group.category}`
                  : `${group.category} settings`
              }
              accessibilityState={{ selected: actionsOpen }}
              style={({ pressed }) => [
                styles.arrowButton,
                pressed && styles.arrowButtonPressed,
              ]}
            >
              <Animated.View
                style={{
                  transform: [
                    {
                      rotate: gearAnim.interpolate({
                        inputRange: [0, 1],
                        outputRange: ['0deg', '90deg'],
                      }),
                    },
                  ],
                }}
              >
                <Ionicons
                  name="settings-outline"
                  size={24}
                  color={palette.textFaint}
                />
              </Animated.View>
            </Pressable>
            <Pressable
              ref={addRef}
              {...guardInstantPress(addPress)}
              delayPressIn={65}
              onLayout={() => {
                addRef.current?.measureInWindow?.((px, py, w, h) => {
                  if (w > 0 && h > 0) {
                    addAnchorRef.current = { x: px, y: py, width: w, height: h };
                  }
                });
              }}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel="Add new item"
              style={({ pressed }) => [
                styles.arrowButton,
                pressed && styles.arrowButtonPressed,
              ]}
            >
              <Ionicons
                name="add"
                size={21}
                color={palette.textFaint}
              />
            </Pressable>
          </View>
        ) : null}
      </View>

      {gearPillMounted && gearAnchor ? (
        <Modal
          transparent
          visible
          animationType="none"
          onRequestClose={() => setActionsOpen(false)}
        >
          <Pressable
            style={styles.gearPillBackdrop}
            onPressIn={() => setActionsOpen(false)}
            accessibilityRole="button"
            accessibilityLabel={`Close settings for ${group.category}`}
          />
          <Animated.View
            pointerEvents="box-none"
            style={[
              styles.gearPill,
              {
                // sw229/sw247: pill (116 wide) centered under the
                // gear - the -58 offset is half the pill width, so
                // it stays centered directly beneath the gear icon
                // (the anchor rect keeps the empty-board 40px gear
                // centered too); the 116 clamp keeps it on screen.
                left: Math.max(
                  8,
                  Math.min(
                    gearAnchor.x + gearAnchor.width / 2 - 58,
                    screenWidth - 116 - 8,
                  ),
                ),
                top: gearAnchor.y + gearAnchor.height + 6,
                opacity: gearAnim,
                transform: [
                  {
                    translateY: gearAnim.interpolate({
                      inputRange: [0, 1],
                      outputRange: [-6, 0],
                    }),
                  },
                  {
                    scaleX: gearAnim.interpolate({
                      inputRange: [0, 1],
                      outputRange: [0.55, 1],
                    }),
                  },
                ],
                transformOrigin: '50% 0%',
                // sw228 pill frost on web (native via BlurView).
                backdropFilter: 'blur(24px)',
                WebkitBackdropFilter: 'blur(24px)',
              },
            ]}
          >
            <BlurView
              intensity={55}
              tint="dark"
              style={styles.gearPillBlur}
              pointerEvents="none"
            />
            <Pressable
              {...guardInstantPress(popDeletePress)}
              accessibilityRole="button"
              accessibilityLabel={`Enter delete mode for ${group.category}`}
              style={({ pressed }) => [
                styles.gearPillButton,
                pressed && styles.gearPillButtonPressed,
              ]}
            >
              <Ionicons name="trash-outline" size={25} color="#FF453A" />
            </Pressable>
            <Pressable
              {...guardInstantPress(popEditPress)}
              accessibilityRole="button"
              accessibilityLabel={`Edit ${group.category} assignments`}
              style={({ pressed }) => [
                styles.gearPillButton,
                pressed && styles.gearPillButtonPressed,
              ]}
            >
              <Ionicons name="pencil-outline" size={25} color="#FFFFFF" />
            </Pressable>
          </Animated.View>
        </Modal>
      ) : null}

      <View ref={itemsRef} style={styles.items}>
        {visibleItems.map((todo, index) => (
          <TodoRow
            key={todo.id}
            todo={todo}
            colorHex={colorFor(todo.color).hex}
            deleteMode={deleteMode}
            editMode={editMode}
            onToggle={onToggle}
            onEditItem={openItemRename}
            onDelete={onDelete}
            // Dragging works in normal mode (reorder within the
            // category) and in edit mode (also between categories);
            // delete mode keeps rows locked.
            dragEnabled={!deleteMode && Boolean(onReorderTodos)}
            rowStyle={rowStyleForIndex(todo)}
            shiftY={shiftForIndex(todo, index)}
            dragActive={Boolean(drag)}
            onRowLayout={handleRowLayout}
            onDragStart={handleDragStart}
            onDragMove={handleDragMove}
            onDragEnd={handleDragEnd}
            highlighted={String(todo.id) === String(highlightedTodoId)}
            textScale={textScale}
          />
        ))}
      </View>

      {hasMore ? (
        <Pressable
          onPress={guardPress(() => setExpanded((prev) => !prev))}
          delayPressIn={65}
          accessibilityRole="button"
          accessibilityLabel={expanded ? 'Show less' : 'Show more'}
          accessibilityState={{ expanded }}
          style={({ pressed }) => [
            styles.showMoreButton,
            pressed && styles.showMoreButtonPressed,
          ]}
        >
          <Text style={styles.showMoreText}>
            {expanded ? 'Show less' : 'Show more'}
          </Text>
          <Ionicons
            name={expanded ? 'chevron-up' : 'chevron-down'}
            size={16}
            color={palette.text}
          />
        </Pressable>
      ) : null}

      </View>

      <Modal
        visible={renameOpen}
        transparent
        animationType="none"
        onRequestClose={closeRename}
      >
        <Pressable
          style={styles.renameBackdrop}
          onPress={() => {
            if (!dismissKeyboardIfOpen()) closeRename();
          }}
          accessibilityRole="button"
          accessibilityLabel="Cancel renaming category"
        >
          <BlurView
            intensity={55}
            tint="dark"
            style={StyleSheet.absoluteFill}
            pointerEvents="none"
          />
          <View style={styles.renameCenter} pointerEvents="box-none">
            <View
              style={styles.renamePanelWrap}
            >
              <Animated.View
                style={[
                  styles.renamePanel,
                  {
                    opacity: renameAnim,
                    transform: [
                      { translateX: renameTranslateX },
                      { translateY: Animated.add(renameTranslateY, renameDragY) },
                      { scale: renameScale },
                    ],
                  },
                ]}
              >
                <View {...renameDragHandlers} style={styles.panelDragZone}>
                  <Text style={styles.renameTitle} numberOfLines={1}>
                    {`Edit mode - ${group.category}`}
                  </Text>
                </View>
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={styles.renameDotsRow}
                  style={styles.renameDotsScroller}
                >
                  {EVENT_COLORS.map((item) => {
                    const isSelected = renameColorDraft === item.key;
                    return (
                      <Pressable
                        key={item.key}
                        onPress={() => handleRenameDotPress(item.key)}
                        accessibilityRole="button"
                        accessibilityLabel={`${item.label} colour`}
                        accessibilityState={{ selected: isSelected }}
                        style={({ pressed }) => [
                          styles.renameDot,
                          { backgroundColor: item.hex },
                          isSelected && styles.renameDotSelected,
                          pressed && styles.renameDotPressed,
                        ]}
                      />
                    );
                  })}

                  {renameRecents.length > 0 ? (
                    <>
                      <View style={styles.renameRecentDivider} />
                      {renameRecents.map((recent) => {
                        const recentColor = colorFor(recent);
                        const isSelected = renameColorDraft === recent;
                        return (
                          <Pressable
                            key={`recent-${recent}`}
                            onPress={() => handleRenameDotPress(recent)}
                            accessibilityRole="button"
                            accessibilityLabel={`Recent colour ${recentColor.label}`}
                            accessibilityState={{ selected: isSelected }}
                            style={({ pressed }) => [
                              styles.renameDot,
                              styles.renameRecentDot,
                              { backgroundColor: recentColor.hex },
                              isSelected && styles.renameDotSelected,
                              pressed && styles.renameDotPressed,
                            ]}
                          />
                        );
                      })}
                    </>
                  ) : null}
                </ScrollView>

                <View style={styles.renameHsvWrap}>
                  <HsvColorPicker
                    value={renameColorDraft}
                    onChange={handleRenameHsvChange}
                    squareHeight={144}
                  />
                </View>
                <TextInput keyboardAppearance="dark" inputAccessoryViewID={KEYBOARD_DONE_ACCESSORY_ID}
                  style={styles.renameInput}
                  value={renameDraft}
                  onChangeText={(text) => {
                    setRenameDraft(text);
                    if (renameError) setRenameError('');
                    syncAccessoryFromField(text);
                  }}
                  onFocus={(event) => {
                    placeCursorAtEnd(event, renameDraft);
                    focusAccessoryTarget(
                      (text) => {
                        setRenameDraft(text);
                        setRenameError('');
                      },
                      renameDraft,
                      undefined,
                      {
                        color: renameColorDraft,
                        onColorChange: handleRenameDotPress,
                      },
                    );
                  }}
                  onBlur={blurAccessoryTarget}
                  placeholder={group.category}
                  placeholderTextColor={palette.textFaint}
                  autoFocus
                  returnKeyType="done"
                  onSubmitEditing={handleSaveRename}
                  accessibilityLabel="Category name"
                />
                {renameError ? (
                  <Text style={styles.renameError}>{renameError}</Text>
                ) : null}
                <View style={styles.renameActions}>
                  <Pressable
                    onPress={closeRename}
                    accessibilityRole="button"
                    accessibilityLabel="Cancel rename"
                    style={({ pressed }) => [
                      styles.renameCancel,
                      pressed && styles.renameCancelPressed,
                    ]}
                  >
                    <Text style={styles.renameCancelText}>Cancel</Text>
                  </Pressable>
                  <Pressable
                    onPress={handleSaveRename}
                    accessibilityRole="button"
                    accessibilityLabel="Save category name"
                    style={({ pressed }) => [
                      styles.renameSave,
                      !canSaveRename && styles.renameSaveDisabled,
                      pressed && styles.renameSavePressed,
                    ]}
                  >
                    <AccentGlossFill />
                    <Text style={styles.renameSaveText}>Save</Text>
                  </Pressable>
                </View>
              </Animated.View>
            </View>
          </View>
        </Pressable>
      </Modal>

      <Modal
        visible={itemRenameOpen}
        transparent
        animationType="none"
        onRequestClose={closeItemRename}
      >
        <Pressable
          style={styles.renameBackdrop}
          onPress={() => {
            if (!dismissKeyboardIfOpen()) closeItemRename();
          }}
          accessibilityRole="button"
          accessibilityLabel="Cancel renaming assignment"
        >
          <BlurView
            intensity={55}
            tint="dark"
            style={StyleSheet.absoluteFill}
            pointerEvents="none"
          />
          <View style={styles.renameCenter} pointerEvents="box-none">
            <View
              style={styles.renamePanelWrap}
            >
              <Animated.View
                style={[
                  styles.renamePanel,
                  {
                    opacity: itemRenameAnim,
                    transform: [
                      { translateX: itemTranslateX },
                      { translateY: Animated.add(itemTranslateY, itemDragY) },
                      { scale: itemScale },
                    ],
                  },
                ]}
              >
                <View {...itemDragHandlers} style={styles.panelDragZone}>
                  <Text style={styles.renameTitle} numberOfLines={1}>
                    {itemRenameTodo ? `Edit mode - ${itemRenameTodo.title}` : 'Edit mode'}
                  </Text>
                </View>
                <TextInput autoCapitalize="none" keyboardAppearance="dark" inputAccessoryViewID={KEYBOARD_DONE_ACCESSORY_ID}
                  style={styles.renameInput}
                  value={itemRenameDraft}
                  onChangeText={(text) => {
                    setItemRenameDraft(text);
                    if (itemRenameError) setItemRenameError('');
                    syncAccessoryFromField(text);
                  }}
                  onFocus={(event) => {
                    placeCursorAtEnd(event, itemRenameDraft);
                    focusAccessoryTarget(
                      (text) => {
                        setItemRenameDraft(text);
                        setItemRenameError('');
                      },
                      itemRenameDraft,
                    );
                  }}
                  onBlur={blurAccessoryTarget}
                  placeholder={itemRenameTodo?.title || 'Assignment name'}
                  placeholderTextColor={palette.textFaint}
                  autoFocus
                  returnKeyType="done"
                  onSubmitEditing={handleSaveItemRename}
                  accessibilityLabel="Assignment name"
                />
                {itemRenameError ? (
                  <Text style={styles.renameError}>{itemRenameError}</Text>
                ) : null}
                <View style={styles.renameActions}>
                  <Pressable
                    onPress={closeItemRename}
                    accessibilityRole="button"
                    accessibilityLabel="Cancel rename assignment"
                    style={({ pressed }) => [
                      styles.renameCancel,
                      pressed && styles.renameCancelPressed,
                    ]}
                  >
                    <Text style={styles.renameCancelText}>Cancel</Text>
                  </Pressable>
                  <Pressable
                    onPress={handleSaveItemRename}
                    accessibilityRole="button"
                    accessibilityLabel="Save assignment name"
                    style={({ pressed }) => [
                      styles.renameSave,
                      !canSaveItemRename && styles.renameSaveDisabled,
                      pressed && styles.renameSavePressed,
                    ]}
                  >
                    <AccentGlossFill />
                    <Text style={styles.renameSaveText}>Save</Text>
                  </Pressable>
                </View>
              </Animated.View>
            </View>
          </View>
        </Pressable>
      </Modal>

      <Modal
        visible={addOpen}
        transparent
        animationType="none"
        onRequestClose={closeAddItem}
      >
        <Pressable
          style={styles.renameBackdrop}
          onPress={() => {
            if (!dismissKeyboardIfOpen()) closeAddItem();
          }}
          accessibilityRole="button"
          accessibilityLabel="Cancel adding item"
        >
          <BlurView
            intensity={55}
            tint="dark"
            style={StyleSheet.absoluteFill}
            pointerEvents="none"
          />
          <View style={styles.renameCenter} pointerEvents="box-none">
            <View
              style={styles.renamePanelWrap}
            >
              <Animated.View
                style={[
                  styles.renamePanel,
                  {
                    opacity: addAnim,
                    transform: [
                      { translateX: addTranslateX },
                      { translateY: Animated.add(addTranslateY, addDragY) },
                      { scale: addScale },
                    ],
                  },
                ]}
              >
                <View {...addDragHandlers} style={styles.panelDragZone}>
                  <Text style={styles.renameTitle} numberOfLines={1}>
                    Add new item
                  </Text>
                </View>
                <TextInput autoCapitalize="none" keyboardAppearance="dark" inputAccessoryViewID={KEYBOARD_DONE_ACCESSORY_ID}
                  style={styles.renameInput}
                  value={addDraft}
                  onChangeText={(text) => {
                    setAddDraft(text);
                    if (addError) setAddError('');
                    syncAccessoryFromField(text);
                  }}
                  onFocus={(event) => {
                    placeCursorAtEnd(event, addDraft);
                    focusAccessoryTarget(
                      (text) => {
                        setAddDraft(text);
                        setAddError('');
                      },
                      addDraft,
                    );
                  }}
                  onBlur={blurAccessoryTarget}
                  placeholder="Add new item"
                  placeholderTextColor={palette.textFaint}
                  autoFocus
                  returnKeyType="done"
                  onSubmitEditing={handleSaveAddItem}
                  accessibilityLabel="Add new item"
                />
                {addError ? (
                  <Text style={styles.renameError}>{addError}</Text>
                ) : null}
                <View style={styles.renameActions}>
                  <Pressable
                    onPress={closeAddItem}
                    accessibilityRole="button"
                    accessibilityLabel="Cancel adding item"
                    style={({ pressed }) => [
                      styles.renameCancel,
                      pressed && styles.renameCancelPressed,
                    ]}
                  >
                    <Text style={styles.renameCancelText}>Cancel</Text>
                  </Pressable>
                  <Pressable
                    onPress={handleSaveAddItem}
                    accessibilityRole="button"
                    accessibilityLabel="Add new item"
                    style={({ pressed }) => [
                      styles.renameSave,
                      !canSaveAddItem && styles.renameSaveDisabled,
                      pressed && styles.renameSavePressed,
                    ]}
                  >
                    <AccentGlossFill />
                    <Text style={styles.renameSaveText}>Add</Text>
                  </Pressable>
                </View>
              </Animated.View>
            </View>
          </View>
        </Pressable>
      </Modal>
    </>
  );
}

function TodoRow({
  todo,
  colorHex,
  deleteMode,
  editMode = false,
  onToggle,
  onEditItem,
  onDelete,
  dragEnabled = false,
  rowStyle,
  shiftY = 0,
  dragActive = false,
  onRowLayout,
  onDragStart,
  onDragMove,
  onDragEnd,
  highlighted = false,
  textScale = 1,
}) {
  const palette = useTheme();
  const styles = palette === paletteLight ? stylesLight : stylesDark;
  const completed = Boolean(todo.completed);

  // A press that started on the drag handle must never toggle/edit/delete
  // the row: grabbing the handle sets this flag, and the row's own press
  // handler below ignores (and clears) it. Cleared on a short timer after
  // release in case the row press never fires at all (native responder
  // claim), so the next genuine tap still works.
  const grabbedRef = useRef(false);
  const releaseTimerRef = useRef(null);
  // The pencil circle pressable: measured on an edit tap so the
  // rename panel can expand out of it (title taps share the anchor).
  const editPencilRef = useRef(null);
  // Press-and-hold gate: the row drag only engages after the handle
  // has been held for 500ms. Before that, moves are ignored and a
  // release ends the touch with no drag at all.
  const dragReadyRef = useRef(false);
  const holdTimerRef = useRef(null);
  useEffect(
    () => () => {
      if (releaseTimerRef.current) clearTimeout(releaseTimerRef.current);
      if (holdTimerRef.current) clearTimeout(holdTimerRef.current);
    },
    [],
  );

  const handlePress = () => {
    if (grabbedRef.current) {
      grabbedRef.current = false;
      if (releaseTimerRef.current) {
        clearTimeout(releaseTimerRef.current);
        releaseTimerRef.current = null;
      }
      return;
    }
    if (deleteMode) {
      onDelete(todo);
    } else if (editMode) {
      // Open the simple name-only rename panel, anchored on the
      // pencil circle so it expands out of the pencil (same
      // animation as the category rename panel).
      if (onEditItem) {
        const node = editPencilRef.current;
        if (node?.measureInWindow) {
          node.measureInWindow((x, y, w, h) => {
            if (w > 0 && h > 0) {
              onEditItem(todo, { x, y, width: w, height: h });
            } else {
              onEditItem(todo, null);
            }
          });
        } else {
          onEditItem(todo, null);
        }
      }
    } else {
      onToggle(todo);
    }
  };

  // Grab feedback on the hamburger handle: it expands slightly and goes
  // slightly translucent while held. The callbacks live in a ref that is
  // refreshed every render so the once-created PanResponder always calls
  // the latest drag handlers.
  const handleAnim = useRef(new Animated.Value(0)).current;
  const dragCallbacksRef = useRef({});
  useEffect(() => {
    dragCallbacksRef.current = { onDragStart, onDragMove, onDragEnd };
  });
  const animateHandle = (toValue) => {
    Animated.timing(handleAnim, {
      toValue,
      duration: 150,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    }).start();
  };
  const handleScale = handleAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [1, 1.3],
  });
  const handleOpacity = handleAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [1, 0.7],
  });

  // Slide smoothly towards the shift target while a drag is live
  // (rows gliding out of the way instead of jumping); snap back to
  // zero when the drag ends, since the committed order has already
  // placed every row in its final slot by then.
  const shiftAnim = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (!dragActive) {
      shiftAnim.setValue(0);
      return undefined;
    }
    const animation = Animated.timing(shiftAnim, {
      toValue: shiftY,
      duration: 180,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    });
    animation.start();
    return () => animation.stop();
  }, [shiftY, dragActive, shiftAnim]);

  const endGrab = (gesture) => {
    if (holdTimerRef.current) {
      clearTimeout(holdTimerRef.current);
      holdTimerRef.current = null;
    }
    const wasReady = dragReadyRef.current;
    dragReadyRef.current = false;
    animateHandle(0);
    // Released before the 500ms hold completed: no drag ever
    // started, so there is no drag to end.
    if (wasReady) {
      dragCallbacksRef.current.onDragEnd?.(todo.id, gesture);
    }
    if (releaseTimerRef.current) clearTimeout(releaseTimerRef.current);
    releaseTimerRef.current = setTimeout(() => {
      grabbedRef.current = false;
      releaseTimerRef.current = null;
    }, 120);
  };

  const panResponder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => dragEnabled,
        onStartShouldSetPanResponderCapture: () => dragEnabled,
        onMoveShouldSetPanResponder: () => dragEnabled,
        onMoveShouldSetPanResponderCapture: () => dragEnabled,
        onPanResponderTerminationRequest: () => false,
        onPanResponderGrant: (_event, gesture) => {
          grabbedRef.current = true;
          if (releaseTimerRef.current) {
            clearTimeout(releaseTimerRef.current);
            releaseTimerRef.current = null;
          }
          // Hold-to-drag: engage only after 500ms of holding. The
          // handle's grab feedback and the drag start both wait for
          // the hold to complete; releasing earlier does nothing.
          dragReadyRef.current = false;
          if (holdTimerRef.current) clearTimeout(holdTimerRef.current);
          holdTimerRef.current = setTimeout(() => {
            holdTimerRef.current = null;
            dragReadyRef.current = true;
            animateHandle(1);
            dragCallbacksRef.current.onDragStart?.(todo.id);
          }, 500);
        },
        onPanResponderMove: (_event, gesture) => {
          if (!dragReadyRef.current) return;
          dragCallbacksRef.current.onDragMove?.(todo.id, gesture);
        },
        onPanResponderRelease: (event, gesture) => {
          endGrab(gesture);
        },
        onPanResponderTerminate: (event, gesture) => {
          endGrab(gesture);
        },
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [dragEnabled, todo.id],
  );

  const pressLabel = deleteMode
    ? `Delete ${todo.title}`
    : editMode
      ? `Edit ${todo.title}`
      : completed
        ? `Mark ${todo.title} as not done`
        : `Mark ${todo.title} as done`;

  const titleText = (
    <Text
      style={[
        styles.title,
        completed && styles.titleCompleted,
        todo._pending && styles.titlePending,
        {
          fontSize: Math.round(19 * textScale),
          lineHeight: Math.round(25 * textScale),
        },
      ]}
    >
      {todo.title}
    </Text>
  );

  // Only the leading circle is pressable in normal mode: pressing
  // anywhere else inside the box (title, row body) does not check the
  // task off - you have to tap the empty circle itself. Edit/delete
  // modes keep their tap-anywhere behaviour via the title pressable.
  return (
    <Animated.View
      onLayout={(event) => {
        if (onRowLayout) onRowLayout(todo.id, event.nativeEvent.layout);
      }}
      style={[
        styles.row,
        rowStyle,
        !rowStyle && { transform: [{ translateY: shiftAnim }] },
      ]}
    >
      <Pressable
        ref={editPencilRef}
        onPress={guardPress(handlePress)}
        delayPressIn={65}
        hitSlop={8}
        accessibilityRole="button"
        accessibilityLabel={pressLabel}
        accessibilityState={{ checked: completed, disabled: Boolean(todo._pending) }}
        style={({ pressed }) => [pressed && styles.rowPressed]}
      >
        {deleteMode ? (
          <View style={styles.deleteCircle}>
            <Ionicons name="close" size={13} color="#FFFFFF" />
          </View>
        ) : editMode ? (
          <View style={styles.editCircle}>
            <Ionicons name="pencil-outline" size={12} color={palette.text} />
          </View>
        ) : (
          <RingCheckmark
            mode="filled"
            filled={completed}
            duration={100}
            size={20}
            checkSize={13}
            ringColor={colorHex}
            fillColor={colorHex}
            checkColor="#FFFFFF"
            style={todo._pending ? styles.checkboxPending : null}
          />
        )}
      </Pressable>

      {deleteMode || editMode ? (
        <Pressable
          onPress={guardPress(handlePress)}
          delayPressIn={65}
          accessibilityRole="button"
          accessibilityLabel={pressLabel}
          accessibilityState={{ checked: completed, disabled: Boolean(todo._pending) }}
          style={({ pressed }) => [
            styles.titleButton,
            pressed && styles.rowPressed,
          ]}
        >
          {titleText}
        </Pressable>
      ) : (
        titleText
      )}

      <View
        {...panResponder.panHandlers}
        style={styles.dragHandle}
        accessibilityRole="button"
        accessibilityLabel={`Hold and drag to reorder ${todo.title}`}
      >
        <Animated.View
          style={{
            opacity: handleOpacity,
            transform: [{ scale: handleScale }],
          }}
        >
          <Ionicons name="menu" size={24} color={palette.textFaint} />
        </Animated.View>
      </View>

      <HighlightFlash active={highlighted} borderRadius={8} />
    </Animated.View>
  );
}

function createStyles(palette) {
  return StyleSheet.create({
  card: {
    borderRadius: 10,
    backgroundColor: palette.surface,
    paddingHorizontal: 14,
    paddingTop: spacing.md,
    paddingBottom: spacing.md,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: 24,
    marginBottom: spacing.sm,
  },
  headerLeft: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingRight: spacing.sm,
  },
  dot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    flexShrink: 0,
  },
  category: {
    flexShrink: 1,
    fontSize: 16,
    fontWeight: '500',
    color: palette.text,
  },
  arrowButton: {
    width: 28,
    height: 28,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  arrowButtonPressed: {
    backgroundColor: palette.glass,
    transform: [{ scale: 0.92 }],
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
  },
  // sw228: horizontal frosted gear pill (see gearPillMounted).
  gearPillBackdrop: {
    ...StyleSheet.absoluteFillObject,
  },
  gearPill: {
    position: 'absolute',
    flexDirection: 'row',
    alignItems: 'center',
    width: 116,
    height: 56,
    borderRadius: 28,
    backgroundColor: 'rgba(34, 34, 38, 0.92)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.12)',
    paddingHorizontal: 8,
    gap: 8,
    overflow: 'hidden',
    shadowColor: '#000000',
    shadowOpacity: 0.45,
    shadowRadius: 20,
    shadowOffset: { width: 0, height: 6 },
    elevation: 12,
  },
  gearPillBlur: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    borderRadius: 28,
    overflow: 'hidden',
  },
  gearPillButton: {
    width: 46,
    height: 46,
    borderRadius: 23,
    alignItems: 'center',
    justifyContent: 'center',
  },
  gearPillButtonPressed: {
    backgroundColor: 'rgba(255, 255, 255, 0.12)',
  },
  renameButton: {
    width: 26,
    height: 26,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  renameButtonPressed: {
    backgroundColor: palette.glass,
  },
  renameBackdrop: {
    flex: 1,
  },
  renameCenter: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing.xl,
  },
  renamePanelWrap: {
    width: '100%',
    maxWidth: 320,
  },
  renamePanel: {
    backgroundColor: palette.materialStrong,
    borderWidth: 1,
    borderColor: palette.separator,
    borderRadius: 16,
    padding: spacing.lg,
    shadowColor: '#000000',
    shadowOpacity: 0.35,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 4 },
    elevation: 6,
  },
  panelDragZone: {
    paddingVertical: spacing.xs,
  },
  renameTitle: {
    fontSize: 17,
    fontWeight: '600',
    color: palette.text,
    marginBottom: spacing.md,
  },
  renameInput: {
    backgroundColor: palette.surface3,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    paddingVertical: 12,
    fontSize: 16,
    color: palette.text,
  },
  renameError: {
    fontSize: 13,
    color: palette.danger,
    marginTop: spacing.sm,
  },
  renameActions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    alignItems: 'center',
    gap: spacing.sm,
    marginTop: spacing.md,
  },
  renameCancel: {
    minHeight: 40,
    justifyContent: 'center',
    paddingHorizontal: spacing.md,
    borderRadius: radius.md,
  },
  renameCancelPressed: {
    backgroundColor: palette.surface3,
  },
  renameCancelText: {
    fontSize: 15,
    fontWeight: '600',
    color: palette.textDim,
  },
  renameSave: {
    minHeight: 40,
    minWidth: 84,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing.lg,
    borderRadius: radius.md,
    overflow: 'hidden',
  },
  renameSaveDisabled: {
    opacity: 0.45,
  },
  renameSavePressed: {
    opacity: 0.85,
  },
  renameSaveText: {
    fontSize: 15,
    fontWeight: '600',
    color: palette.onAccent,
  },
  // Colour dots + HSV square mirror the new-category creator's
  // layout and metrics exactly (see TodoCategoryCreator styles).
  renameDotsScroller: {
    flexGrow: 0,
    marginBottom: spacing.md,
  },
  renameDotsRow: {
    gap: spacing.sm,
    alignItems: 'center',
    paddingRight: spacing.lg,
  },
  renameDot: {
    width: 38,
    height: 38,
    borderRadius: 19,
    overflow: 'hidden',
  },
  renameDotSelected: {
    borderWidth: 2.5,
    borderColor: '#FFFFFF',
  },
  renameDotPressed: {
    opacity: 0.8,
    transform: [{ scale: 0.92 }],
  },
  renameRecentDivider: {
    width: StyleSheet.hairlineWidth,
    height: 38,
    backgroundColor: palette.separator,
    marginHorizontal: spacing.xs,
  },
  renameRecentDot: {
    width: 32,
    height: 32,
    borderRadius: 16,
  },
  renameHsvWrap: {
    marginBottom: spacing.md,
  },
  items: {
    gap: 2,
  },
  dropHighlight: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    borderRadius: 10,
    borderWidth: 2,
    borderColor: palette.accent,
    backgroundColor: 'rgba(37, 99, 235, 0.10)',
  },
  showMoreButton: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 4,
    marginTop: spacing.sm,
    paddingVertical: 8,
    paddingRight: spacing.sm,
  },
  showMoreButtonPressed: {
    opacity: 0.85,
  },
  showMoreText: {
    fontSize: 13,
    fontWeight: '600',
    color: palette.text,
  },
  titleButton: {
    flex: 1,
    minWidth: 0,
    justifyContent: 'center',
  },
  dragHandle: {
    width: 36,
    alignSelf: 'stretch',
    alignItems: 'center',
    justifyContent: 'center',
    // The only grab cursor in the app: shown when hovering a Tasks
    // row's hamburger handle (web; native ignores it).
    cursor: 'grab',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: 42,
    paddingVertical: 8,
    paddingRight: 2,
    borderRadius: radius.sm,
  },
  rowPressed: {
    opacity: 0.72,
  },
  checkboxPending: {
    opacity: 0.45,
  },
  deleteCircle: {
    width: 20,
    height: 20,
    borderRadius: 10,
    backgroundColor: '#EF4444',
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 1,
    flexShrink: 0,
    overflow: 'hidden',
  },
  editCircle: {
    width: 20,
    height: 20,
    borderRadius: 10,
    backgroundColor: palette.surface3,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 1,
    flexShrink: 0,
  },
  title: {
    flex: 1,
    minWidth: 0,
    fontSize: 19,
    lineHeight: 25,
    // Items read lighter/thinner than the category name (which
    // keeps its own bolder style).
    fontWeight: '400',
    letterSpacing: 0.1,
    color: palette.text,
  },
  titleCompleted: {
    color: palette.textDim,
    textDecorationLine: 'line-through',
  },
  titlePending: {
    opacity: 0.55,
  },
  });
}

const stylesDark = createStyles(palette);
const stylesLight = createStyles(paletteLight);
