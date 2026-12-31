import React from 'react';
import { StyleSheet, View } from 'react-native';
import { useTheme } from '../theme';

/**
 * Flat full-surface fills for primary/destructive surfaces
 * (selected-day bubbles, Schedule toggle pill, blue + buttons,
 * delete buttons) — sw207 unslop color pass.
 *
 * These were glossy hue-gradient + gel-sheen layers (light blue
 * shading into deep blue under a white sheen): the classic
 * vibecoded tell, spreading a gradient over the chrome. They are
 * now one flat accent/danger fill covering the whole surface;
 * the parent clips it to its shape (borderRadius +
 * overflow: 'hidden') and content sits on top:
 *   <Pressable style={...}>
 *     <AccentGlossFill />
 *     ...icon/text...
 *   </Pressable>
 * The names are kept so every call site stays put.
 */
export default function AccentGlossFill() {
  const palette = useTheme();
  return (
    <View
      style={[StyleSheet.absoluteFill, { backgroundColor: palette.accent }]}
      pointerEvents="none"
    />
  );
}

/** Flat danger twin of AccentGlossFill for delete/destructive
 * buttons. Parent needs borderRadius + overflow: 'hidden';
 * content on top of it should be white. */
export function DangerGlossFill() {
  const palette = useTheme();
  return (
    <View
      style={[StyleSheet.absoluteFill, { backgroundColor: palette.danger }]}
      pointerEvents="none"
    />
  );
}

/** Former gel sheen for dark surfaces (Settings PDF download
 * button) — removed in sw207; the dark surface stays flat and
 * quiet on its own fill. Kept as a no-op so the call site stays. */
export function GlossSheenFill() {
  return null;
}
