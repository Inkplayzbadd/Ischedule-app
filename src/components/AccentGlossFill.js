import React from 'react';
import { StyleSheet } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { accentGlossOverlay, accentGradient, dangerGradient } from '../theme';

/**
 * Full-surface glossy blue fill for primary blue surfaces (selected-day
 * bubbles, Schedule toggle pill, blue + buttons, editor primary button).
 *
 * Two layers, both covering the entire surface (the parent clips them
 * to its shape with borderRadius + overflow: 'hidden'):
 *   1. The blue gradient (light top shading into accent/deep accent).
 *   2. A gloss sheen over the whole surface - white fade at the top,
 *      transparent through the middle, soft shade at the bottom -
 *      like gel/glass, with no isolated white spot.
 *
 * Render as the first child(ren) of the surface, behind its content:
 *   <Pressable style={...}>
 *     <AccentGlossFill />
 *     ...icon/text...
 *   </Pressable>
 */
/** Sheen only (no blue base) - for dark glossy surfaces like the
 * category FAB, which keeps its own dark fill underneath. */
export function GlossSheenFill() {
  return (
    <LinearGradient
      colors={accentGlossOverlay}
      locations={[0, 0.45, 1]}
      start={{ x: 0, y: 0 }}
      end={{ x: 0, y: 1 }}
      style={StyleSheet.absoluteFill}
      pointerEvents="none"
    />
  );
}

export default function AccentGlossFill() {
  return (
    <>
      <LinearGradient
        colors={accentGradient}
        start={{ x: 0, y: 0 }}
        end={{ x: 0, y: 1 }}
        style={StyleSheet.absoluteFill}
        pointerEvents="none"
      />
      <LinearGradient
        colors={accentGlossOverlay}
        locations={[0, 0.45, 1]}
        start={{ x: 0, y: 0 }}
        end={{ x: 0, y: 1 }}
        style={StyleSheet.absoluteFill}
        pointerEvents="none"
      />
    </>
  );
}

/** Full-surface glossy RED fill for delete/destructive buttons - the
 * red twin of AccentGlossFill (danger gradient + the same sheen).
 * Parent needs borderRadius + overflow: 'hidden'; content on top of
 * it should be white. */
export function DangerGlossFill() {
  return (
    <>
      <LinearGradient
        colors={dangerGradient}
        start={{ x: 0, y: 0 }}
        end={{ x: 0, y: 1 }}
        style={StyleSheet.absoluteFill}
        pointerEvents="none"
      />
      <LinearGradient
        colors={accentGlossOverlay}
        locations={[0, 0.45, 1]}
        start={{ x: 0, y: 0 }}
        end={{ x: 0, y: 1 }}
        style={StyleSheet.absoluteFill}
        pointerEvents="none"
      />
    </>
  );
}
