// sw245: artifact inventory cell, moved verbatim from
// StorageWars.js (no behavior or visual change; the shared
// styles live in ./storageWarsStyles.js).
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Image, PanResponder, View } from 'react-native';
import { styles } from './storageWarsStyles';

/* Inventory cell with press-and-hold drag: holding an item for
 * 200ms (or pulling it past a small threshold) picks it up so it
 * can be dragged onto an equipment slot; a plain tap just selects
 * it (existing tap behaviour). The parent owns the ghost + drop. */
export default function ArtifactInventoryCell({
  entry,
  def,
  artwork,
  size,
  isEquipped,
  isSelected,
  onTap,
  onDragBegin,
  onDragMove,
  onDragEnd,
  onDragCancel,
}) {
  const handlersRef = useRef({});
  handlersRef.current = {
    entry,
    onTap,
    onDragBegin,
    onDragMove,
    onDragEnd,
    onDragCancel,
  };
  const pressRef = useRef({
    startX: 0,
    startY: 0,
    active: false,
    timer: null,
  });
  const nodeRef = useRef(null);
  const [pressed, setPressed] = useState(false);
  const panResponder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: () => true,
        onPanResponderTerminationRequest: () => false,
        onPanResponderGrant: (event) => {
          const { pageX, pageY } = event.nativeEvent;
          pressRef.current = {
            startX: pageX,
            startY: pageY,
            active: false,
            timer: null,
          };
          setPressed(true);
          pressRef.current.timer = setTimeout(() => {
            const press = pressRef.current;
            if (press && !press.active) {
              press.active = true;
              handlersRef.current.onDragBegin(
                handlersRef.current.entry,
                press.startX,
                press.startY,
              );
            }
          }, 200);
        },
        onPanResponderMove: (event) => {
          const press = pressRef.current;
          if (!press) return;
          const { pageX, pageY } = event.nativeEvent;
          if (!press.active) {
            const dx = pageX - press.startX;
            const dy = pageY - press.startY;
            if (dx * dx + dy * dy > 24 * 24) {
              press.active = true;
              if (press.timer) clearTimeout(press.timer);
              handlersRef.current.onDragBegin(
                handlersRef.current.entry,
                pageX,
                pageY,
              );
            } else {
              return;
            }
          }
          handlersRef.current.onDragMove(pageX, pageY);
        },
        onPanResponderRelease: (event) => {
          const press = pressRef.current;
          if (press && press.timer) clearTimeout(press.timer);
          const wasActive = !!(press && press.active);
          const currentEntry = handlersRef.current.entry;
          pressRef.current = {
            startX: 0,
            startY: 0,
            active: false,
            timer: null,
          };
          setPressed(false);
          if (wasActive) {
            handlersRef.current.onDragEnd(
              currentEntry,
              event.nativeEvent.pageX,
              event.nativeEvent.pageY,
            );
          } else {
            // sw239: report the cell rect so the detail dropdown
            // can anchor directly beneath the tapped artifact.
            const node = nodeRef.current;
            if (node && node.measureInWindow) {
              node.measureInWindow((x, y, width, height) => {
                handlersRef.current.onTap(currentEntry, {
                  x,
                  y,
                  width,
                  height,
                });
              });
            } else {
              handlersRef.current.onTap(currentEntry, null);
            }
          }
        },
        onPanResponderTerminate: () => {
          const press = pressRef.current;
          if (press && press.timer) clearTimeout(press.timer);
          const wasActive = !!(press && press.active);
          pressRef.current = {
            startX: 0,
            startY: 0,
            active: false,
            timer: null,
          };
          setPressed(false);
          if (wasActive) handlersRef.current.onDragCancel();
        },
      }),
    [],
  );
  useEffect(
    () => () => {
      if (pressRef.current && pressRef.current.timer) {
        clearTimeout(pressRef.current.timer);
      }
    },
    [],
  );
  if (!entry || !def || !artwork) return null;
  return (
    <View
      ref={nodeRef}
      {...panResponder.panHandlers}
      accessibilityRole="button"
      accessibilityLabel={`${def.name}, ${isEquipped ? 'equipped' : 'unequipped'}. Tap for details`}
      style={[
        styles.artifactInventorySlot,
        isEquipped && styles.artifactInventorySlotEquipped,
        isSelected && styles.artifactInventorySlotSelected,
        pressed && styles.artifactInventorySlotPressed,
        { width: size, height: size },
      ]}
    >
      <Image source={artwork} style={styles.artifactSlotImage} resizeMode="cover" />
    </View>
  );
}
