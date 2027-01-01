// sw245: locker cell plus its coin-burst/floating-payout
// sub-components, moved verbatim from StorageWars.js (no
// behavior or visual change; the shared styles live in
// ./storageWarsStyles.js).
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Animated,
  Easing,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { softHex } from '../../theme';
import { TIERS, formatMoney } from '../../game/lockerGame';
import { styles } from './storageWarsStyles';

export function CoinParticle({ dx, dy, size, spin, delay }) {
  const anim = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    Animated.timing(anim, {
      toValue: 1,
      duration: 640,
      delay,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    }).start();
  }, [anim, delay]);
  return (
    <Animated.View
      style={[
        styles.coin,
        {
          width: size,
          height: size,
          borderRadius: size / 2,
          opacity: anim.interpolate({
            inputRange: [0, 0.25, 1],
            outputRange: [1, 1, 0],
          }),
          transform: [
            { translateX: anim.interpolate({ inputRange: [0, 1], outputRange: [0, dx] }) },
            {
              translateY: anim.interpolate({
                inputRange: [0, 0.4, 1],
                outputRange: [0, dy * 0.35 - 16, dy],
              }),
            },
            { rotate: `${spin}deg` },
          ],
        },
      ]}
    />
  );
}
export function CoinBurst({ burstKey }) {
  const particles = useMemo(() => {
    if (!burstKey) return [];
    const list = [];
    for (let i = 0; i < 12; i += 1) {
      const angle = (i / 12) * Math.PI * 2 + Math.random() * 0.5;
      const dist = 36 + Math.random() * 42;
      list.push({
        id: i,
        dx: Math.cos(angle) * dist,
        dy: Math.sin(angle) * dist * 0.8 - 8,
        size: 6 + Math.random() * 5,
        spin: Math.round(Math.random() * 260 - 130),
        delay: Math.random() * 60,
      });
    }
    return list;
  }, [burstKey]);

  if (!burstKey) return null;
  return (
    <View style={styles.particleLayer} pointerEvents="none">
      {particles.map((p) => (
        <CoinParticle
          key={`${burstKey}-${p.id}`}
          dx={p.dx}
          dy={p.dy}
          size={p.size}
          spin={p.spin}
          delay={p.delay}
        />
      ))}
    </View>
  );
}
export function FloatingAmount({ amount, crit, color, fontSize = 20 }) {
  const anim = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    Animated.timing(anim, {
      toValue: 1,
      duration: 1050,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    }).start();
  }, [anim]);
  return (
    <Animated.View
      style={[
        styles.floatWrap,
        {
          opacity: anim.interpolate({
            inputRange: [0, 0.55, 1],
            outputRange: [1, 1, 0],
          }),
          transform: [
            {
              translateY: anim.interpolate({
                inputRange: [0, 1],
                outputRange: [0, -52],
              }),
            },
            {
              scale: anim.interpolate({
                inputRange: [0, 0.18, 1],
                outputRange: [0.75, 1.08, 1],
              }),
            },
          ],
        },
      ]}
      pointerEvents="none"
    >
      {/* Glossy bubble: a tinted pill with a white gloss gradient
          over its top half, built from plain views/gradients so
          the shine renders the same on iOS as on web (text
          shadows/gradient text do not). */}
      <View style={[styles.floatBubble, { borderColor: `${color}59` }]}>
        <LinearGradient
          colors={[`${color}36`, `${color}14`]}
          start={{ x: 0, y: 0 }}
          end={{ x: 0, y: 1 }}
          style={StyleSheet.absoluteFill}
        />
        <LinearGradient
          colors={[
            'rgba(255,255,255,0.42)',
            'rgba(255,255,255,0.12)',
            'rgba(255,255,255,0)',
          ]}
          locations={[0, 0.42, 0.58]}
          style={StyleSheet.absoluteFill}
        />
        <Text
          style={[styles.floatText, { color, fontSize }]}
          numberOfLines={1}
        >
          {crit ? 'CRIT ' : ''}
          {amount < 0 ? '' : '+'}
          {formatMoney(amount)}
        </Text>
      </View>
    </Animated.View>
  );
}
/* ---------------- one locker door ----------------
 * A charcoal steel door over a dark cavity. Rarity lives in the
 * identification plate only. Opening swings the door on its left
 * hinges (see the hinge rig below) while the payout plate inside
 * the cavity is revealed. */

// One consistent steel shading for every door: subtle top-to-bottom
// falloff, no per-locker variation gimmicks.
const DOOR_GRADIENT = ['#35393F', '#2A2D33', '#22242A', '#1E2025'];
export default function LockerCell({ locker, serial, width, height, onOpen }) {
  const doorAnim = useRef(new Animated.Value(locker.opened ? 1 : 0)).current;
  const shakeAnim = useRef(new Animated.Value(0)).current;
  const flashAnim = useRef(new Animated.Value(0)).current;
  const [burstKey, setBurstKey] = useState(0);
  const wasOpenedRef = useRef(locker.opened);

  useEffect(() => {
    const justOpened = locker.opened && !wasOpenedRef.current;
    wasOpenedRef.current = locker.opened;
    if (!justOpened) return undefined;
    const delay = locker.openDelay || 0;

    const swingTimer = setTimeout(() => {
      // Unlatch rattle first, then the door swings on its hinges
      // with a slight overshoot (the metallic clang settle).
      shakeAnim.setValue(0);
      Animated.timing(shakeAnim, {
        toValue: 1,
        duration: 170,
        useNativeDriver: true,
      }).start();
      Animated.spring(doorAnim, {
        toValue: 1,
        stiffness: 200,
        damping: 19,
        mass: 0.85,
        useNativeDriver: true,
      }).start();
    }, delay);
    const burstTimer = setTimeout(() => setBurstKey((k) => k + 1), delay + 150);
    // sw232: Epic+ reveals celebrate with a gold/violet frame flash.
    let flashTimer = null;
    if (
      locker.tier === 'epic' ||
      locker.tier === 'legendary' ||
      locker.tier === 'mythical'
    ) {
      flashTimer = setTimeout(() => {
        flashAnim.setValue(0);
        Animated.sequence([
          Animated.timing(flashAnim, {
            toValue: 1,
            duration: 140,
            useNativeDriver: true,
          }),
          Animated.timing(flashAnim, {
            toValue: 0,
            duration: 550,
            useNativeDriver: true,
          }),
        ]).start();
      }, delay + 120);
    }
    return () => {
      clearTimeout(swingTimer);
      clearTimeout(burstTimer);
      if (flashTimer) clearTimeout(flashTimer);
    };
  }, [locker.opened, locker.openDelay, doorAnim, shakeAnim, flashAnim]);

  const tier = TIERS[locker.tier] || TIERS.common;
  const opened = locker.opened;
  // sw232: Rare+ doors carry a subtle tier-colored inner edge glow
  // and serial-plate accent; Epic+ doors flash on reveal.
  const glowTier =
    locker.tier === 'rare' ||
    locker.tier === 'epic' ||
    locker.tier === 'legendary' ||
    locker.tier === 'mythical'
      ? tier
      : null;
  const isEpicPlus =
    locker.tier === 'epic' ||
    locker.tier === 'legendary' ||
    locker.tier === 'mythical';
  // sw234: unlock snap, driven by the 170ms unlatch rattle
  // (shakeAnim 0 -> 1) right before the door swings: the shackle
  // pops up 4px while the brass body drops 7px and fades out.
  const shacklePop = shakeAnim.interpolate({
    inputRange: [0, 0.55, 1],
    outputRange: [0, -4, -4],
  });
  const shackleFade = shakeAnim.interpolate({
    inputRange: [0, 0.7, 1],
    outputRange: [1, 1, 0],
  });
  const padlockDrop = shakeAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [0, 7],
  });
  const padlockFade = shakeAnim.interpolate({
    inputRange: [0, 0.6, 1],
    outputRange: [1, 0, 0],
  });
  // Profit framing: how the payout compares with the tier's typical
  // drop. Good profits float up big and green; poor ones small and
  // red. Crits always count as the biggest green.
  const expectedAmount = Math.max(1, locker.expected || locker.amount || 1);
  const profitRatio = locker.crit ? 2 : locker.amount / expectedAmount;
  const isProfit = locker.crit || locker.amount >= expectedAmount;
  const profitColor = isProfit ? '#35D465' : '#FF5147';
  const floatFontSize = locker.crit
    ? 33
    : isProfit
      ? Math.min(35, 24 + (profitRatio - 1) * 13)
      : Math.max(18, 23 - (1 - profitRatio) * 10);


  return (
    <Pressable
      disabled={opened}
      onPress={() => onOpen(locker)}
      accessibilityRole="button"
      accessibilityLabel={
        opened
          ? `${tier.label} locker ${serial}, opened for ${isProfit ? '+' : '-'}${formatMoney(locker.amount)}`
          : `Locker ${serial}. Tap to open`
      }
      style={({ pressed }) => [
        styles.lockerPress,
        pressed && !opened && styles.lockerPressed,
      ]}
    >
      <View style={[styles.lockerCell, { width, height }]}>
        {/* dark empty cavity behind the door */}
        <View style={styles.cavity} pointerEvents="none">
          <LinearGradient
            colors={['#050607', '#0E1013', '#070809']}
            style={StyleSheet.absoluteFill}
          />
          <View style={styles.cavityTopShade} />
          <View style={styles.cavitySideLeft} />
          <View style={styles.cavitySideRight} />
          <View style={styles.cavityFloor} />
          {opened ? (
            <View
              style={[
                styles.payoutPlate,
                {
                  borderColor: locker.crit ? '#FFC93C' : tier.color,
                  // sw265: start clear of the folded door edge
                  // (scaleX 0.14 at the left hinge) so the amount
                  // is never overlapped/hidden after opening.
                  left: Math.round(width * 0.16),
                  right: 8,
                  top: 0,
                  bottom: 0,
                  justifyContent: 'center',
                },
              ]}
            >
              <Text
                style={[styles.payoutTier, { color: locker.crit ? '#FFC93C' : tier.color }]}
                numberOfLines={1}
              >
                {tier.label}
              </Text>
              <Text
                style={[styles.payoutText, { color: profitColor }]}
                numberOfLines={1}
              >
                {locker.crit ? 'CRIT ' : ''}
                {isProfit ? '+' : '-'}
                {formatMoney(locker.amount)}
              </Text>
            </View>
          ) : null}
        </View>

        {/*
          Hinge rig: the animated pivot is a door-sized box shifted
          half its width left of the cell, so the pivot's CENTRE
          sits exactly on the hinge line at the door's left edge;
          the door face is offset back inside it by the same half
          width. The swing is a flat scaleX squash of the pivot
          (1 -> 0.14): a plain 2D transform around that geometric
          centre, pulling the free edge toward the hinge exactly
          like a door turning edge-on. No rotateY, no perspective,
          no transformOrigin - so the hinge edge cannot drift,
          detach or overshoot into neighbouring cells on any
          platform, iOS included. A shade overlay deepens as the
          door turns away to sell the depth.
        */}
        <Animated.View
          style={[
            styles.doorPivot,
            {
              width,
              height,
              left: -width / 2,
              transform: [
                {
                  scaleX: doorAnim.interpolate({
                    inputRange: [0, 1],
                    outputRange: [1, 0.14],
                  }),
                },
                {
                  translateX: shakeAnim.interpolate({
                    inputRange: [0, 0.3, 0.6, 1],
                    outputRange: [0, -1.5, 1, 0],
                  }),
                },
              ],
            },
          ]}
          pointerEvents="none"
        >
          <View
            style={[
              styles.doorFace,
              {
                width,
                height,
                left: width / 2,
                ...(glowTier
                  ? {
                      borderColor: softHex(tier.color, 0.55),
                      shadowColor: tier.color,
                      shadowOpacity: 0.45,
                      shadowRadius: 12,
                    }
                  : {}),
              },
            ]}
          >
            <LinearGradient
              colors={DOOR_GRADIENT}
              start={{ x: 0, y: 0 }}
              end={{ x: 0, y: 1 }}
              style={StyleSheet.absoluteFill}
            />
            {/* sw232: corrugated steel shutter ribs — 6 ridges,
                pale top highlight over a dark bottom shadow. */}
            <View style={styles.doorRibs} pointerEvents="none">
              {[0, 1, 2, 3, 4, 5].map((rib) => (
                <View key={rib} style={styles.doorRib}>
                  <View style={styles.doorRibHighlight} />
                  <View style={styles.doorRibShadow} />
                </View>
              ))}
            </View>
            {glowTier ? (
              <View
                style={[
                  styles.doorInnerGlow,
                  { borderColor: softHex(tier.color, 0.38) },
                ]}
                pointerEvents="none"
              />
            ) : null}
            <Animated.View
              style={[
                styles.doorTurnShade,
                {
                  opacity: doorAnim.interpolate({
                    inputRange: [0, 1],
                    outputRange: [0, 0.38],
                  }),
                },
              ]}
            />
            <View style={styles.doorShadeLeft} />
            <View style={styles.doorShadeRight} />
            <View style={styles.topHighlight} />
            <View style={styles.idPlateWrap}>
              <View
                style={[
                  styles.idPlate,
                  glowTier
                    ? { borderColor: softHex(tier.color, 0.75) }
                    : null,
                ]}
              >
                <View style={styles.idPlateTexts}>
                <Text style={styles.idPlateSerial} numberOfLines={1}>
                  {serial}
                </Text>
                </View>
                {glowTier ? (
                  <View
                    style={[
                      styles.idPlateAccent,
                      { backgroundColor: tier.color },
                    ]}
                  />
                ) : null}
              </View>
            </View>
            <View style={styles.handleCup}>
              <LinearGradient
                colors={['#14161A', '#1F2126', '#101216']}
                start={{ x: 0, y: 0 }}
                end={{ x: 0, y: 1 }}
                style={StyleSheet.absoluteFill}
              />
              {/* sw234: latch hasp — recessed vertical grip crossed
                  by the steel slide bar, staple loop on the right
                  with the brass padlock hanging from it. */}
              <LinearGradient
                colors={['#3A4049', '#22252C']}
                start={{ x: 0, y: 0 }}
                end={{ x: 1, y: 0 }}
                style={styles.handleGrip}
              />
              <LinearGradient
                colors={['#8B93A0', '#505660']}
                start={{ x: 0, y: 0 }}
                end={{ x: 1, y: 0 }}
                style={styles.handleLatch}
              />
              <View style={styles.handleStaple} />
              <View style={styles.padlock}>
                <Animated.View
                  style={[
                    styles.padlockShackle,
                    {
                      opacity: shackleFade,
                      transform: [{ translateY: shacklePop }],
                    },
                  ]}
                />
                <Animated.View
                  style={[
                    styles.padlockBody,
                    {
                      opacity: padlockFade,
                      transform: [{ translateY: padlockDrop }],
                    },
                  ]}
                >
                  <LinearGradient
                    colors={['#F5C84C', '#C89216']}
                    start={{ x: 0, y: 0 }}
                    end={{ x: 1, y: 1 }}
                    style={StyleSheet.absoluteFill}
                  />
                  <View style={styles.padlockKeyhole} />
                </Animated.View>
              </View>
            </View>
          </View>
        </Animated.View>

        {/* fixed frame + hinges above the door seam */}
        <View
          style={styles.frame}
          pointerEvents="none"
        >
          <View style={[styles.hinge, styles.hingeTop]} />
          <View style={[styles.hinge, styles.hingeBottom]} />
        </View>

        {/* sw232: celebratory gold/violet pulse on Epic+ open. */}
        {isEpicPlus ? (
          <Animated.View
            pointerEvents="none"
            style={[
              styles.frameFlash,
              { borderColor: tier.color, opacity: flashAnim },
            ]}
          />
        ) : null}

        <CoinBurst burstKey={burstKey} />
        {opened && burstKey > 0 ? (
          <FloatingAmount
            key={`float-${burstKey}`}
            amount={isProfit ? locker.amount : -locker.amount}
            crit={locker.crit}
            color={profitColor}
            fontSize={floatFontSize}
          />
        ) : null}
      </View>
    </Pressable>
  );
}
