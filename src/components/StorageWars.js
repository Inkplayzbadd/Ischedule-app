import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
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
  useWindowDimensions,
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { palette, softHex, spacing } from '../theme';
import { EXPAND_LAYOUT_SPRING, animateExpand } from '../utils/motion';
import useInstantPress from '../utils/useInstantPress';
import {
  LOCKERS_PER_WAVE,
  PITY_LIMIT,
  TIERS,
  UPGRADE_ORDER,
  UPGRADES,
  baseMultiplier,
  critChance,
  formatMoney,
  generateLockers,
  isRarePlus,
  isUpgradeMaxed,
  multiOpenCount,
  rollValue,
  upgradeCost,
  upgradeEffectText,
  waveMultiplier,
} from '../game/lockerGame';

const STORAGE_KEY = '@ischedule/storagewars/v1';
const COLUMNS = 2;

function hapticTick() {
  try {
    const result = Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    if (result && typeof result.catch === 'function') result.catch(() => {});
  } catch (e) {
    // Haptics are best-effort.
  }
}

function hapticSuccess() {
  try {
    const result = Haptics.notificationAsync(
      Haptics.NotificationFeedbackType.Success,
    );
    if (result && typeof result.catch === 'function') result.catch(() => {});
  } catch (e) {
    // Haptics are best-effort.
  }
}

function freshGame() {
  return {
    money: 0,
    wave: 1,
    upgrades: { base: 0, rarity: 0, multi: 0, crit: 0 },
    lockers: generateLockers(LOCKERS_PER_WAVE, 0),
    opensSinceRare: 0,
  };
}

/* ---------------- coin burst + floating payout ---------------- */

function CoinParticle({ dx, dy, size, spin, delay }) {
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

function CoinBurst({ burstKey }) {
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

function FloatingAmount({ amount, crit, color }) {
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
          ],
        },
      ]}
      pointerEvents="none"
    >
      <Text
        style={[
          styles.floatText,
          crit ? styles.floatTextCrit : { color },
        ]}
        numberOfLines={1}
      >
        {crit ? 'CRIT ' : ''}+{formatMoney(amount)}
      </Text>
    </Animated.View>
  );
}

/* ---------------- one locker door ---------------- */

function LockerCell({ locker, onOpen }) {
  const scaleAnim = useRef(new Animated.Value(1)).current;
  const [burstKey, setBurstKey] = useState(0);
  const wasOpenedRef = useRef(locker.opened);

  useEffect(() => {
    const justOpened = locker.opened && !wasOpenedRef.current;
    wasOpenedRef.current = locker.opened;
    if (!justOpened) return undefined;
    const delay = locker.openDelay || 0;
    const timer = setTimeout(() => {
      // Pop open: start compressed, spring overshoots to ~1.05 and
      // settles at 1.0.
      scaleAnim.setValue(0.9);
      Animated.spring(scaleAnim, {
        toValue: 1,
        stiffness: 380,
        damping: 11,
        mass: 0.7,
        useNativeDriver: true,
      }).start();
      setBurstKey((k) => k + 1);
    }, delay);
    return () => clearTimeout(timer);
  }, [locker.opened, locker.openDelay, scaleAnim]);

  const tier = TIERS[locker.tier] || TIERS.common;
  const opened = locker.opened;

  return (
    <Pressable
      disabled={opened}
      onPress={() => onOpen(locker)}
      accessibilityRole="button"
      accessibilityLabel={
        opened
          ? `${tier.label} locker, opened for ${formatMoney(locker.amount)}`
          : `${tier.label} locker. Tap to open`
      }
      style={({ pressed }) => [
        styles.lockerPress,
        pressed && !opened && styles.lockerPressed,
      ]}
    >
      <Animated.View
        style={[
          styles.locker,
          {
            borderColor: opened ? palette.border : tier.color,
            backgroundColor: opened
              ? palette.surface
              : softHex(tier.color, 0.14),
            shadowColor: tier.color,
            shadowOpacity: opened ? 0 : 0.55,
          },
          { transform: [{ scale: scaleAnim }] },
        ]}
      >
        <View>
          {[0, 1, 2].map((bar) => (
            <View
              key={bar}
              style={[
                styles.ventBar,
                {
                  backgroundColor: softHex(
                    tier.color,
                    opened ? 0.16 : 0.45,
                  ),
                },
              ]}
            />
          ))}
        </View>
        <View
          style={[
            styles.handle,
            {
              backgroundColor: opened
                ? palette.borderStrong
                : softHex(tier.color, 0.6),
            },
          ]}
        />
        <View
          style={[
            styles.lockBadge,
            opened ? styles.lockBadgeOpened : { borderColor: tier.color },
          ]}
        >
          <Ionicons
            name={opened ? 'lock-open-outline' : 'lock-closed'}
            size={opened ? 21 : 22}
            color={opened ? palette.textFaint : tier.color}
          />
        </View>
        <Text
          style={[
            styles.lockerLabel,
            { color: opened ? palette.textFaint : tier.color },
          ]}
          numberOfLines={1}
        >
          {opened
            ? `+${formatMoney(locker.amount)}`
            : tier.label.toUpperCase()}
        </Text>
        <CoinBurst burstKey={burstKey} />
        {opened && burstKey > 0 ? (
          <FloatingAmount
            key={`float-${burstKey}`}
            amount={locker.amount}
            crit={locker.crit}
            color={tier.color}
          />
        ) : null}
      </Animated.View>
    </Pressable>
  );
}

/* ---------------- animated money counter ---------------- */

function AnimatedMoney({ value, style }) {
  const anim = useRef(new Animated.Value(value || 0)).current;
  const [display, setDisplay] = useState(Math.round(value || 0));

  useEffect(() => {
    const id = anim.addListener(({ value: v }) => {
      setDisplay(Math.round(v));
    });
    return () => anim.removeListener(id);
  }, [anim]);

  useEffect(() => {
    Animated.timing(anim, {
      toValue: value || 0,
      duration: 450,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: false,
    }).start();
  }, [value, anim]);

  return <Text style={style}>{formatMoney(display)}</Text>;
}

/* ---------------- upgrade rows ---------------- */

function UpgradeRow({ meta, level, money, onBuy }) {
  const maxed = isUpgradeMaxed(meta.key, level);
  const cost = upgradeCost(meta.key, level);
  const affordable = !maxed && money >= cost;
  const effect = upgradeEffectText(meta.key, level);
  const showPips = meta.maxLevel !== null && meta.maxLevel <= 8;

  return (
    <View style={styles.upgradeRow}>
      <View
        style={[
          styles.upgradeIcon,
          { backgroundColor: softHex(meta.tint, 0.16) },
        ]}
      >
        <Ionicons name={meta.icon} size={21} color={meta.tint} />
      </View>
      <View style={styles.upgradeTexts}>
        <Text style={styles.upgradeName} numberOfLines={1}>
          {meta.label}
        </Text>
        <Text style={styles.upgradeEffect} numberOfLines={1}>
          {effect.current}
          {!maxed ? (
            <Text style={styles.upgradeEffectNext}> → {effect.next}</Text>
          ) : null}
        </Text>
        {showPips ? (
          <View style={styles.pips}>
            {Array.from({ length: meta.maxLevel }).map((_, i) => (
              <View
                key={i}
                style={[
                  styles.pip,
                  i < level
                    ? { backgroundColor: meta.tint }
                    : styles.pipEmpty,
                ]}
              />
            ))}
          </View>
        ) : (
          <Text style={styles.upgradeLevel}>Level {level}</Text>
        )}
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
          maxed && styles.buyButtonMaxed,
          !maxed && affordable && styles.buyButtonAffordable,
          pressed && affordable && styles.buyButtonPressed,
        ]}
      >
        {maxed ? (
          <Ionicons name="checkmark" size={16} color={palette.textFaint} />
        ) : (
          <View style={styles.coinDot} />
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
    </View>
  );
}

/* ---------------- the game screen ---------------- */

export default function StorageWars({ visible, onClose }) {
  const insets = useSafeAreaInsets();
  const { width: windowWidth, height: windowHeight } = useWindowDimensions();

  const [rendered, setRendered] = useState(false);
  const renderedRef = useRef(false);
  const enterAnim = useRef(new Animated.Value(0)).current;
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  const [loaded, setLoaded] = useState(false);
  const loadStartedRef = useRef(false);
  const [money, setMoney] = useState(0);
  const [wave, setWave] = useState(1);
  const [upgrades, setUpgrades] = useState({
    base: 0,
    rarity: 0,
    multi: 0,
    crit: 0,
  });
  const [lockers, setLockers] = useState([]);
  const [opensSinceRare, setOpensSinceRare] = useState(0);

  const [sheetRendered, setSheetRendered] = useState(false);
  const sheetAnim = useRef(new Animated.Value(0)).current;
  const sheetDragY = useRef(new Animated.Value(0)).current;
  const upgradesOpenRef = useRef(false);

  const newWaveAnim = useRef(new Animated.Value(0)).current;

  /* load saved game once, the first time the screen opens */
  useEffect(() => {
    if (!visible || loadStartedRef.current) return;
    loadStartedRef.current = true;
    (async () => {
      try {
        const raw = await AsyncStorage.getItem(STORAGE_KEY);
        if (raw) {
          const saved = JSON.parse(raw);
          if (saved && Array.isArray(saved.lockers) && saved.lockers.length > 0) {
            setMoney(Number(saved.money) || 0);
            setWave(Number(saved.wave) || 1);
            setUpgrades({
              base: 0,
              rarity: 0,
              multi: 0,
              crit: 0,
              ...(saved.upgrades || {}),
            });
            setLockers(saved.lockers);
            setOpensSinceRare(Number(saved.opensSinceRare) || 0);
          } else {
            const fresh = freshGame();
            setMoney(fresh.money);
            setWave(fresh.wave);
            setUpgrades(fresh.upgrades);
            setLockers(fresh.lockers);
            setOpensSinceRare(fresh.opensSinceRare);
          }
        } else {
          const fresh = freshGame();
          setLockers(fresh.lockers);
        }
      } catch (e) {
        setLockers((prev) => (prev.length ? prev : freshGame().lockers));
      } finally {
        setLoaded(true);
      }
    })();
  }, [visible]);

  /* persist after load */
  useEffect(() => {
    if (!loaded) return;
    AsyncStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({ money, wave, upgrades, lockers, opensSinceRare }),
    ).catch(() => {});
  }, [loaded, money, wave, upgrades, lockers, opensSinceRare]);

  /* screen enter/exit */
  useEffect(() => {
    if (visible) {
      renderedRef.current = true;
      setRendered(true);
      enterAnim.setValue(0);
      Animated.spring(enterAnim, {
        toValue: 1,
        ...EXPAND_LAYOUT_SPRING,
        useNativeDriver: true,
      }).start();
    } else if (renderedRef.current) {
      Animated.timing(enterAnim, {
        toValue: 0,
        duration: 220,
        easing: Easing.in(Easing.cubic),
        useNativeDriver: true,
      }).start(({ finished }) => {
        if (finished) {
          renderedRef.current = false;
          setRendered(false);
        }
      });
    }
  }, [visible, enterAnim]);

  const handleClose = useCallback(() => {
    if (upgradesOpenRef.current) return;
    Animated.timing(enterAnim, {
      toValue: 0,
      duration: 220,
      easing: Easing.in(Easing.cubic),
      useNativeDriver: true,
    }).start(({ finished }) => {
      if (finished) {
        renderedRef.current = false;
        setRendered(false);
        onCloseRef.current();
      }
    });
  }, [enterAnim]);

  /* upgrades sheet open/close */
  const openUpgrades = useCallback(() => {
    upgradesOpenRef.current = true;
    setSheetRendered(true);
    sheetDragY.setValue(0);
    sheetAnim.setValue(0);
    Animated.spring(sheetAnim, {
      toValue: 1,
      stiffness: 320,
      damping: 30,
      mass: 0.9,
      useNativeDriver: true,
    }).start();
  }, [sheetAnim, sheetDragY]);

  const closeUpgrades = useCallback(() => {
    sheetDragY.setValue(0);
    Animated.timing(sheetAnim, {
      toValue: 0,
      duration: 190,
      easing: Easing.in(Easing.cubic),
      useNativeDriver: true,
    }).start(({ finished }) => {
      if (finished) {
        upgradesOpenRef.current = false;
        setSheetRendered(false);
      }
    });
  }, [sheetAnim, sheetDragY]);

  const sheetDragHandlers = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: (_event, gesture) =>
          Math.abs(gesture.dy) > 3,
        onPanResponderMove: (_event, gesture) => {
          sheetDragY.setValue(Math.max(0, gesture.dy));
        },
        onPanResponderRelease: (_event, gesture) => {
          if (gesture.dy > 90 || gesture.vy > 0.5) {
            Animated.timing(sheetDragY, {
              toValue: windowHeight * 0.62,
              duration: 160,
              easing: (t) => t * t,
              useNativeDriver: true,
            }).start(() => closeUpgrades());
          } else {
            animateExpand(sheetDragY, 0, {
              spring: EXPAND_LAYOUT_SPRING,
            }).start();
          }
        },
        onPanResponderTerminate: () => {
          animateExpand(sheetDragY, 0, {
            spring: EXPAND_LAYOUT_SPRING,
          }).start();
        },
      }),
    [sheetDragY, closeUpgrades, windowHeight],
  );

  /* opening lockers */
  const handleOpenLocker = useCallback(
    (locker) => {
      if (!locker || locker.opened) return;
      const multi = multiOpenCount(upgrades.multi);
      const startIndex = lockers.findIndex((l) => l.id === locker.id);
      if (startIndex < 0) return;

      const targets = [];
      for (let i = startIndex; i < lockers.length && targets.length < multi; i += 1) {
        if (!lockers[i].opened) targets.push(lockers[i]);
      }
      if (targets.length === 0) return;

      let counter = opensSinceRare;
      let total = 0;
      const updates = new Map();
      targets.forEach((target, index) => {
        let tier = target.tier;
        // Pity: too many opens without a Rare+ forces this one up.
        if (counter >= PITY_LIMIT && !isRarePlus(tier)) tier = 'rare';
        const { amount, crit } = rollValue(tier, {
          wave,
          baseLevel: upgrades.base,
          critLevel: upgrades.crit,
        });
        counter = isRarePlus(tier) ? 0 : counter + 1;
        total += amount;
        updates.set(target.id, {
          tier,
          opened: true,
          amount,
          crit,
          openDelay: index * 90,
        });
        if (index === 0) hapticTick();
        else setTimeout(hapticTick, index * 90);
      });

      setLockers((prev) =>
        prev.map((l) => (updates.has(l.id) ? { ...l, ...updates.get(l.id) } : l)),
      );
      setOpensSinceRare(counter);
      setMoney((prev) => prev + total);
    },
    [lockers, upgrades, wave, opensSinceRare],
  );

  const handleBuyUpgrade = useCallback(
    (key) => {
      const level = upgrades[key] || 0;
      if (isUpgradeMaxed(key, level)) return;
      const cost = upgradeCost(key, level);
      if (money < cost) return;
      setMoney((prev) => prev - cost);
      setUpgrades((prev) => ({ ...prev, [key]: (prev[key] || 0) + 1 }));
      hapticSuccess();
    },
    [upgrades, money],
  );

  const handleNewWave = useCallback(() => {
    setWave((prev) => prev + 1);
    setLockers(generateLockers(LOCKERS_PER_WAVE, upgrades.rarity));
    hapticSuccess();
  }, [upgrades.rarity]);

  const rows = useMemo(() => {
    const chunks = [];
    for (let i = 0; i < lockers.length; i += COLUMNS) {
      chunks.push(lockers.slice(i, i + COLUMNS));
    }
    return chunks;
  }, [lockers]);

  const openedCount = useMemo(
    () => lockers.filter((l) => l.opened).length,
    [lockers],
  );
  const allOpened = lockers.length > 0 && openedCount === lockers.length;
  const totalLevels =
    (upgrades.base || 0) +
    (upgrades.rarity || 0) +
    (upgrades.multi || 0) +
    (upgrades.crit || 0);
  const pitySoon = opensSinceRare >= 6;

  useEffect(() => {
    if (allOpened) {
      newWaveAnim.setValue(0.85);
      Animated.spring(newWaveAnim, {
        toValue: 1,
        stiffness: 320,
        damping: 14,
        mass: 0.8,
        useNativeDriver: true,
      }).start();
    }
  }, [allOpened, newWaveAnim]);

  const closePress = useInstantPress(handleClose);
  const sheetHeight = windowHeight * 0.62;

  if (!rendered) return null;

  return (
    <Modal
      transparent
      animationType="none"
      visible={rendered}
      onRequestClose={handleClose}
    >
      <Animated.View
        style={[
          styles.root,
          {
            transform: [
              {
                translateY: enterAnim.interpolate({
                  inputRange: [0, 1],
                  outputRange: [windowHeight, 0],
                }),
              },
            ],
          },
        ]}
      >
        <View
          style={[
            styles.header,
            { paddingTop: insets.top + spacing.md },
          ]}
        >
          <View style={styles.headerTexts}>
            <Text style={styles.title}>Storage Wars</Text>
            <Text style={styles.subtitle}>
              Tap a locker to pop it open
            </Text>
          </View>
          <Pressable
            {...closePress}
            hitSlop={10}
            accessibilityRole="button"
            accessibilityLabel="Close Storage Wars"
            style={({ pressed }) => [
              styles.closeButton,
              pressed && styles.closeButtonPressed,
            ]}
          >
            <Ionicons name="close" size={25} color={palette.textDim} />
          </Pressable>
        </View>

        <View style={styles.moneyBar}>
          <View style={styles.coinBadge}>
            <Text style={styles.coinBadgeText}>$</Text>
          </View>
          <AnimatedMoney value={money} style={styles.moneyText} />
          <View style={styles.waveInfo}>
            <Text style={styles.waveText}>
              WAVE {wave} · {openedCount}/{lockers.length} opened
            </Text>
            <Text style={styles.pityText}>
              {pitySoon
                ? `Rare+ guaranteed within ${PITY_LIMIT + 1 - opensSinceRare} opens`
                : `Wave value x${waveMultiplier(wave).toFixed(2)} · base x${baseMultiplier(upgrades.base).toFixed(1)}`}
            </Text>
          </View>
        </View>

        <ScrollView
          style={styles.gridScroll}
          contentContainerStyle={styles.gridContent}
          showsVerticalScrollIndicator
        >
          {rows.map((row, rowIndex) => (
            <View key={rowIndex} style={styles.gridRow}>
              {row.map((locker) => (
                <LockerCell
                  key={locker.id}
                  locker={locker}
                  onOpen={handleOpenLocker}
                />
              ))}
              {row.length === 1 ? <View style={styles.lockerPress} /> : null}
            </View>
          ))}
        </ScrollView>

        {allOpened ? (
          <Animated.View
            style={[
              styles.newWaveWrap,
              {
                opacity: newWaveAnim.interpolate({
                  inputRange: [0.85, 1],
                  outputRange: [0, 1],
                }),
                transform: [{ scale: newWaveAnim }],
              },
            ]}
          >
            <Pressable
              onPress={handleNewWave}
              accessibilityRole="button"
              accessibilityLabel={`New lockers, wave ${wave + 1}`}
              style={({ pressed }) => [
                styles.newWaveButton,
                pressed && styles.newWaveButtonPressed,
              ]}
            >
              <Ionicons name="refresh-outline" size={20} color="#1C1C1E" />
              <Text style={styles.newWaveText}>New Lockers · Wave {wave + 1}</Text>
            </Pressable>
          </Animated.View>
        ) : null}

        <View
          style={[
            styles.bottomBar,
            { paddingBottom: insets.bottom + spacing.md },
          ]}
        >
          <Pressable
            onPress={openUpgrades}
            accessibilityRole="button"
            accessibilityLabel="Upgrades"
            style={({ pressed }) => [
              styles.upgradesButton,
              pressed && styles.upgradesButtonPressed,
            ]}
          >
            <Ionicons name="construct-outline" size={20} color="#FFFFFF" />
            <Text style={styles.upgradesButtonText}>Upgrades</Text>
            {totalLevels > 0 ? (
              <View style={styles.levelBadge}>
                <Text style={styles.levelBadgeText}>{totalLevels}</Text>
              </View>
            ) : null}
          </Pressable>
        </View>

        {sheetRendered ? (
          <View style={styles.sheetLayer} pointerEvents="box-none">
            <Pressable
              style={styles.sheetBackdrop}
              accessibilityLabel="Close upgrades"
              onPress={closeUpgrades}
            >
              <Animated.View
                style={[styles.sheetBackdropFill, { opacity: sheetAnim }]}
              />
            </Pressable>
            <Animated.View
              style={[
                styles.sheet,
                {
                  height: sheetHeight,
                  transform: [
                    {
                      translateY: Animated.add(
                        sheetAnim.interpolate({
                          inputRange: [0, 1],
                          outputRange: [sheetHeight, 0],
                        }),
                        sheetDragY,
                      ),
                    },
                  ],
                },
              ]}
            >
              <View {...sheetDragHandlers} style={styles.sheetHeader}>
                <View style={styles.sheetHandle} />
                <View style={styles.sheetTitleRow}>
                  <Text style={styles.sheetTitle}>Upgrades</Text>
                  <View style={styles.sheetMoney}>
                    <View style={styles.coinDot} />
                    <AnimatedMoney value={money} style={styles.sheetMoneyText} />
                  </View>
                </View>
                <Text style={styles.sheetHint}>
                  Spending:{' '}
                  {`base x${baseMultiplier(upgrades.base).toFixed(1)} · crit ${Math.round(
                    critChance(upgrades.crit) * 100,
                  )}% x5 · open ${multiOpenCount(upgrades.multi)} at once`}
                </Text>
              </View>
              <ScrollView
                style={styles.sheetScroll}
                showsVerticalScrollIndicator
                contentContainerStyle={{
                  paddingBottom: insets.bottom + spacing.md,
                }}
              >
                {UPGRADE_ORDER.map((key) => (
                  <UpgradeRow
                    key={key}
                    meta={UPGRADES[key]}
                    level={upgrades[key] || 0}
                    money={money}
                    onBuy={handleBuyUpgrade}
                  />
                ))}
              </ScrollView>
            </Animated.View>
          </View>
        ) : null}
      </Animated.View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: palette.bg,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    paddingHorizontal: spacing.xl,
    paddingBottom: spacing.sm,
  },
  headerTexts: {
    flex: 1,
  },
  title: {
    fontSize: 26,
    fontWeight: '800',
    letterSpacing: -0.4,
    color: palette.text,
  },
  subtitle: {
    fontSize: 13,
    color: palette.textFaint,
    marginTop: 2,
  },
  closeButton: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: palette.glass,
    overflow: 'hidden',
  },
  closeButtonPressed: {
    backgroundColor: palette.glassStrong,
  },
  moneyBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingHorizontal: spacing.xl,
    paddingVertical: spacing.md,
    marginHorizontal: spacing.xl,
    marginTop: spacing.xs,
    borderRadius: 16,
    backgroundColor: palette.surface,
  },
  coinBadge: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: '#FFC93C',
    alignItems: 'center',
    justifyContent: 'center',
  },
  coinBadgeText: {
    fontSize: 19,
    fontWeight: '900',
    color: '#8A5A00',
  },
  moneyText: {
    fontSize: 25,
    fontWeight: '800',
    color: '#FFC93C',
  },
  waveInfo: {
    flex: 1,
    alignItems: 'flex-end',
  },
  waveText: {
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 0.8,
    color: palette.textDim,
  },
  pityText: {
    fontSize: 11,
    color: palette.textFaint,
    marginTop: 2,
  },
  gridScroll: {
    flex: 1,
  },
  gridContent: {
    paddingHorizontal: spacing.xl,
    paddingTop: spacing.md,
    paddingBottom: spacing.md,
  },
  gridRow: {
    flexDirection: 'row',
    gap: 10,
    marginBottom: 10,
  },
  lockerPress: {
    flex: 1,
  },
  lockerPressed: {
    opacity: 0.82,
  },
  locker: {
    flex: 1,
    aspectRatio: 0.8,
    borderRadius: 14,
    borderWidth: 1.5,
    padding: 12,
    justifyContent: 'space-between',
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 2 },
    elevation: 6,
  },
  ventBar: {
    width: 36,
    height: 4,
    borderRadius: 2,
    marginBottom: 5,
  },
  handle: {
    position: 'absolute',
    right: 11,
    top: '40%',
    width: 6,
    height: 28,
    borderRadius: 3,
  },
  lockBadge: {
    width: 46,
    height: 46,
    borderRadius: 23,
    borderWidth: 1.5,
    backgroundColor: 'rgba(0, 0, 0, 0.38)',
    alignItems: 'center',
    justifyContent: 'center',
    alignSelf: 'center',
  },
  lockBadgeOpened: {
    borderColor: palette.border,
  },
  lockerLabel: {
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 1.2,
    textAlign: 'center',
  },
  particleLayer: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 0,
    bottom: 0,
    alignItems: 'center',
    justifyContent: 'center',
  },
  coin: {
    position: 'absolute',
    backgroundColor: '#FFC93C',
    borderWidth: 1,
    borderColor: '#A97B0F',
  },
  floatWrap: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: '26%',
    alignItems: 'center',
  },
  floatText: {
    fontSize: 16,
    fontWeight: '800',
    color: '#FFC93C',
    textShadowColor: 'rgba(0, 0, 0, 0.55)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 4,
  },
  floatTextCrit: {
    fontSize: 20,
    fontWeight: '900',
    color: '#FFC93C',
    textShadowColor: 'rgba(0, 0, 0, 0.6)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 5,
  },
  newWaveWrap: {
    paddingHorizontal: spacing.xl,
    paddingBottom: spacing.sm,
  },
  newWaveButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    minHeight: 54,
    borderRadius: 14,
    backgroundColor: '#FFC93C',
  },
  newWaveButtonPressed: {
    opacity: 0.85,
  },
  newWaveText: {
    fontSize: 17,
    fontWeight: '800',
    color: '#1C1C1E',
  },
  bottomBar: {
    paddingHorizontal: spacing.xl,
    paddingTop: spacing.sm,
  },
  upgradesButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    minHeight: 52,
    borderRadius: 14,
    backgroundColor: palette.accent,
  },
  upgradesButtonPressed: {
    opacity: 0.85,
  },
  upgradesButtonText: {
    fontSize: 16,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  levelBadge: {
    minWidth: 24,
    height: 24,
    borderRadius: 12,
    paddingHorizontal: 7,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255, 255, 255, 0.22)',
  },
  levelBadgeText: {
    fontSize: 13,
    fontWeight: '800',
    color: '#FFFFFF',
  },
  sheetLayer: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 0,
    bottom: 0,
  },
  sheetBackdrop: {
    ...StyleSheet.absoluteFillObject,
  },
  sheetBackdropFill: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.5)',
  },
  sheet: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: palette.bgElevated,
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderColor: palette.border,
    paddingHorizontal: spacing.xl,
  },
  sheetHeader: {
    paddingTop: spacing.sm,
  },
  sheetHandle: {
    width: 40,
    height: 5,
    borderRadius: 2.5,
    backgroundColor: palette.borderStrong,
    alignSelf: 'center',
    marginVertical: spacing.sm,
  },
  sheetTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  sheetTitle: {
    fontSize: 20,
    fontWeight: '800',
    color: palette.text,
  },
  sheetMoney: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  sheetMoneyText: {
    fontSize: 16,
    fontWeight: '800',
    color: '#FFC93C',
  },
  sheetHint: {
    fontSize: 12,
    color: palette.textFaint,
    marginTop: 3,
    marginBottom: spacing.xs,
  },
  sheetScroll: {
    flex: 1,
  },
  upgradeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: 'rgba(255, 255, 255, 0.07)',
  },
  upgradeIcon: {
    width: 42,
    height: 42,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  upgradeTexts: {
    flex: 1,
  },
  upgradeName: {
    fontSize: 16,
    fontWeight: '700',
    color: palette.text,
  },
  upgradeEffect: {
    fontSize: 13,
    color: palette.textFaint,
    marginTop: 1,
  },
  upgradeEffectNext: {
    color: '#FFC93C',
    fontWeight: '700',
  },
  upgradeLevel: {
    fontSize: 11,
    fontWeight: '600',
    letterSpacing: 0.6,
    color: palette.textFaint,
    marginTop: 3,
  },
  pips: {
    flexDirection: 'row',
    gap: 4,
    marginTop: 5,
  },
  pip: {
    width: 14,
    height: 5,
    borderRadius: 2.5,
  },
  pipEmpty: {
    backgroundColor: palette.surface3,
  },
  buyButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    minWidth: 92,
    minHeight: 42,
    paddingHorizontal: 12,
    borderRadius: 12,
    backgroundColor: palette.surface3,
  },
  buyButtonAffordable: {
    backgroundColor: '#FFC93C',
  },
  buyButtonMaxed: {
    backgroundColor: palette.surface3,
  },
  buyButtonPressed: {
    transform: [{ scale: 0.94 }],
  },
  buyButtonText: {
    fontSize: 15,
    fontWeight: '800',
    color: palette.textFaint,
  },
  buyButtonTextAffordable: {
    color: '#1C1C1E',
  },
  coinDot: {
    width: 12,
    height: 12,
    borderRadius: 6,
    backgroundColor: '#FFC93C',
    borderWidth: 1,
    borderColor: '#A97B0F',
  },
});
