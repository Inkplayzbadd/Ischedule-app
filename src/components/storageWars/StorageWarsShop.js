// sw245: shop upgrade row, moved verbatim from StorageWars.js
// (no behavior or visual change; the shared styles live in
// ./storageWarsStyles.js).
import React, { useEffect, useRef } from 'react';
import {
  Animated,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import {
  formatMoney,
  isUpgradeMaxed,
  upgradeCost,
  upgradeEffectText,
} from '../../game/lockerGame';
import { styles } from './storageWarsStyles';

export default function UpgradeRow({ meta, level, money, onBuy, style }) {
  const maxed = isUpgradeMaxed(meta.key, level);
  const cost = upgradeCost(meta.key, level);
  const affordable = !maxed && money >= cost;
  const effect = upgradeEffectText(meta.key, level);

  // Purchase confirmation: when the level goes up, the panel pops
  // and the buy button briefly swaps its arrow for a check.
  const popAnim = useRef(new Animated.Value(1)).current;
  const prevLevelRef = useRef(level);
  useEffect(() => {
    const prev = prevLevelRef.current;
    prevLevelRef.current = level;
    if (level <= prev) return undefined;
    popAnim.setValue(0.95);
    Animated.spring(popAnim, {
      toValue: 1,
      stiffness: 320,
      damping: 17,
      mass: 0.7,
      useNativeDriver: true,
    }).start();
  }, [level, popAnim]);

  const buttonIconColor = affordable && !maxed ? '#1A1206' : '#9BA1A9';

  return (
    <Animated.View
      style={[styles.upgradePanel, style, { transform: [{ scale: popAnim }] }]}
    >
      <Ionicons name={meta.icon} size={30} color={meta.tint} />
      <View style={styles.upgradeTexts}>
        <View style={styles.upgradeTitleRow}>
          <Text style={styles.upgradeName} numberOfLines={1}>
            {meta.label}
          </Text>
          <Text style={styles.upgradeCount} numberOfLines={1}>
            {meta.maxLevel !== null && meta.maxLevel !== undefined
              ? `${Math.min(level, meta.maxLevel)}/${meta.maxLevel}`
              : `${level}`}
          </Text>
        </View>
        <View style={styles.statLine}>
          <Text style={styles.statCurrent} numberOfLines={1}>
            {effect.current}
          </Text>
          {!maxed ? (
            <>
              <Ionicons name="arrow-forward" size={12} color="#7A8089" />
              <Text
                style={[styles.statNext, { color: meta.tint }]}
                numberOfLines={1}
              >
                {effect.next}
              </Text>
            </>
          ) : null}
        </View>
      </View>
      <Pressable
        disabled={maxed || !affordable}
        onPress={() => onBuy(meta.key)}
        accessibilityRole="button"
        accessibilityLabel={
          maxed ? `${meta.label} maxed` : `Buy ${meta.label} for ${formatMoney(cost)}`
        }
        accessibilityState={{ disabled: maxed || !affordable }}
        style={({ pressed }) => [
          styles.buyButton,
          pressed && affordable && !maxed && styles.buyButtonPressed,
        ]}
      >
        {affordable && !maxed ? (
          <LinearGradient
            colors={['#F5B83D', '#E09A1F']}
            style={StyleSheet.absoluteFill}
          />
        ) : null}
        {maxed ? (
          <Ionicons name="checkmark" size={15} color="#767C86" />
        ) : (
          <Ionicons name="arrow-up-outline" size={14} color={buttonIconColor} />
        )}
        <Text
          style={[
            styles.buyButtonText,
            affordable && !maxed && styles.buyButtonTextAffordable,
          ]}
        >
          {maxed ? 'MAX' : formatMoney(cost)}
        </Text>
      </Pressable>
    </Animated.View>
  );
}
