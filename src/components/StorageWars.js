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
import { LinearGradient } from 'expo-linear-gradient';
import { useFonts, Oswald_500, Oswald_600, Oswald_700 } from '@expo-google-fonts/oswald';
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

// Oswald (condensed industrial) for headings/numbers/plates; the
// system font stays for small supporting text. If the font pack
// fails to load the names simply fall back to the default face.
const FONT_MED = 'Oswald_500';
const FONT_SEMI = 'Oswald_600';
const FONT_BOLD = 'Oswald_700';

const STORAGE_KEY = '@ischedule/storagewars/v1';
const COLUMNS = 2;
const DOOR_OPEN_DEG = 80;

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

function FloatingAmount({ amount, crit, color, fontSize = 20 }) {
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
      <Text
        style={[styles.floatText, { color, fontSize }]}
        numberOfLines={1}
      >
        {crit ? 'CRIT ' : ''}+{formatMoney(amount)}
      </Text>
    </Animated.View>
  );
}

/* ---------------- one locker door ----------------
 * A charcoal steel door over a dark cavity. Rarity lives in the
 * accents only: the top edge light, the identification plate and
 * a restrained glow. Opening swings the door on its left hinges
 * with an unlatch shake and a metallic glow flash; the payout
 * plate sits inside the cavity. */

// Two worn-steel gradient flavours, picked per locker by hash so
// no two doors reflect light in quite the same way.
const DOOR_GRADIENTS = [
  ['#3D4046', '#2E3138', '#24272E', '#1F2228'],
  ['#3C3F3C', '#2C2F2C', '#232523', '#1E201E'],
];

// Dark enough to read as stamped text on the light steel plate.
const TIER_TEXT_DARK = {
  common: '#565D64',
  uncommon: '#1E7A34',
  rare: '#1D5FA8',
  epic: '#7C3FB8',
  legendary: '#8A5A00',
};

function hashString(value) {
  const str = String(value || '');
  let h = 0;
  for (let i = 0; i < str.length; i += 1) {
    h = (h * 31 + str.charCodeAt(i)) | 0;
  }
  return Math.abs(h);
}

/** Perforated ventilation field: a tight grid of punched holes,
 *  like the pressed-steel patterns on real locker doors. */
function Perforations({ cols = 5, rows = 4 }) {
  return (
    <View>
      {Array.from({ length: rows }).map((_, rowIndex) => (
        <View key={rowIndex} style={styles.perfRow}>
          {Array.from({ length: cols }).map((_, colIndex) => (
            <View key={colIndex} style={styles.perfDot} />
          ))}
        </View>
      ))}
    </View>
  );
}

function LockerCell({ locker, serial, width, height, onOpen }) {
  // Per-locker wear: sheen placement/strength, scratch lines and a
  // scuff mark derived from the locker id, so every door looks
  // individually aged instead of stamped from one template.
  const wear = useMemo(() => {
    const h = hashString(locker.id);
    return {
      gradient: DOOR_GRADIENTS[h % DOOR_GRADIENTS.length],
      sheenLeft: `${16 + (h % 5) * 6}%`,
      sheenOpacity: 0.03 + (h % 3) * 0.012,
      scratches: [
        {
          left: `${12 + (h % 38)}%`,
          top: `${30 + ((h >> 3) % 42)}%`,
          width: 22 + (h % 3) * 9,
          rotate: `${-7 + (h % 5) * 3}deg`,
        },
        {
          left: `${46 + ((h >> 5) % 34)}%`,
          top: `${18 + ((h >> 7) % 30)}%`,
          width: 16 + ((h >> 2) % 3) * 8,
          rotate: `${5 - (h % 4) * 3}deg`,
        },
      ],
      scuffLeft: `${52 + ((h >> 4) % 30)}%`,
      scuffTop: `${60 + ((h >> 6) % 24)}%`,
    };
  }, [locker.id]);
  const doorAnim = useRef(new Animated.Value(locker.opened ? 1 : 0)).current;
  const glowAnim = useRef(new Animated.Value(0)).current;
  const shakeAnim = useRef(new Animated.Value(0)).current;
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
      glowAnim.setValue(0);
      Animated.sequence([
        Animated.timing(glowAnim, {
          toValue: 1,
          duration: 130,
          useNativeDriver: true,
        }),
        Animated.timing(glowAnim, {
          toValue: 0,
          duration: 650,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: true,
        }),
      ]).start();
    }, delay);
    const burstTimer = setTimeout(() => setBurstKey((k) => k + 1), delay + 150);
    return () => {
      clearTimeout(swingTimer);
      clearTimeout(burstTimer);
    };
  }, [locker.opened, locker.openDelay, doorAnim, glowAnim, shakeAnim]);

  const tier = TIERS[locker.tier] || TIERS.common;
  const opened = locker.opened;
  // Profit framing: how the payout compares with the tier's typical
  // drop. Good profits float up big and green; poor ones small and
  // red. Crits always count as the biggest green.
  const expectedAmount = Math.max(1, locker.expected || locker.amount || 1);
  const profitRatio = locker.crit ? 2 : locker.amount / expectedAmount;
  const isProfit = locker.crit || locker.amount >= expectedAmount;
  const profitColor = isProfit ? '#35D465' : '#FF5147';
  const floatFontSize = locker.crit
    ? 27
    : isProfit
      ? Math.min(29, 20 + (profitRatio - 1) * 12)
      : Math.max(15, 19 - (1 - profitRatio) * 9);
  const idleGlow =
    locker.tier === 'legendary'
      ? 0.3
      : locker.tier === 'epic'
        ? 0.17
        : locker.tier === 'rare'
          ? 0.11
          : locker.tier === 'uncommon'
            ? 0.06
            : 0.03;
  const idleEdge = locker.tier === 'common' ? 0.35 : 0.55;

  return (
    <Pressable
      disabled={opened}
      onPress={() => onOpen(locker)}
      accessibilityRole="button"
      accessibilityLabel={
        opened
          ? `${tier.label} locker ${serial}, opened for ${formatMoney(locker.amount)}`
          : `${tier.label} locker ${serial}. Tap to open`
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
                { borderColor: locker.crit ? '#FFC93C' : tier.color },
              ]}
            >
              <Text
                style={[styles.payoutText, { color: profitColor }]}
                numberOfLines={1}
              >
                {locker.crit ? 'CRIT ' : ''}+{formatMoney(locker.amount)}
              </Text>
            </View>
          ) : null}
        </View>

        {/*
          Hinge rig: the animated pivot is a door-sized box shifted
          half its width left of the cell, so the pivot's CENTRE -
          the point rotateY turns around - sits exactly on the
          hinge line at the door's left edge. The door face is
          offset back inside it by the same half width. Rotating
          the pivot therefore swings the door around its true
          hinge edge at every angle: the hinge stays planted on
          the frame and the door can never detach or drift. (This
          avoids transformOrigin entirely: iOS Fabric drops string
          origins during Animated shadow-tree updates, which is
          exactly the failure this rig is immune to.)
        */}
        <Animated.View
          style={[
            styles.doorPivot,
            {
              width,
              height,
              left: -width / 2,
              transform: [
                { perspective: 800 },
                {
                  rotateY: doorAnim.interpolate({
                    inputRange: [0, 1],
                    outputRange: ['0deg', `-${DOOR_OPEN_DEG}deg`],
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
                shadowColor: tier.color,
                shadowOpacity: glowAnim.interpolate({
                  inputRange: [0, 1],
                  outputRange: [idleGlow, 0.7],
                }),
              },
            ]}
          >
            <LinearGradient
              colors={wear.gradient}
              start={{ x: 0, y: 0 }}
              end={{ x: 0.18, y: 1 }}
              style={StyleSheet.absoluteFill}
            />
            <View
              style={[
                styles.sheen,
                { left: wear.sheenLeft, opacity: wear.sheenOpacity },
              ]}
            />
            {wear.scratches.map((scratch, i) => (
              <View
                key={i}
                style={[
                  styles.scratch,
                  {
                    left: scratch.left,
                    top: scratch.top,
                    width: scratch.width,
                    transform: [{ rotate: scratch.rotate }],
                  },
                ]}
              />
            ))}
            <View
              style={[
                styles.scuff,
                { left: wear.scuffLeft, top: wear.scuffTop },
              ]}
            />
            <View style={styles.doorShadeLeft} />
            <View style={styles.doorShadeRight} />
            <Animated.View
              style={[
                styles.edgeLight,
                {
                  backgroundColor: tier.color,
                  opacity: glowAnim.interpolate({
                    inputRange: [0, 1],
                    outputRange: [idleEdge, 1],
                  }),
                },
              ]}
            />
            <View style={styles.doorPerfTop}>
              <Perforations cols={5} rows={4} />
            </View>
            <View style={styles.idPlate}>
              <LinearGradient
                colors={['#9AA1A9', '#767D86', '#60666E']}
                start={{ x: 0, y: 0 }}
                end={{ x: 0.3, y: 1 }}
                style={StyleSheet.absoluteFill}
              />
              <View
                style={[styles.idPlateBar, { backgroundColor: tier.color }]}
              />
              <View style={styles.idPlateTexts}>
                <Text style={styles.idPlateSerial} numberOfLines={1}>
                  {serial}
                </Text>
                <Text
                  style={[
                    styles.idPlateTier,
                    { color: TIER_TEXT_DARK[locker.tier] || tier.color },
                  ]}
                  numberOfLines={1}
                >
                  {tier.label.toUpperCase()}
                </Text>
              </View>
            </View>
            <View style={styles.handleCup}>
              <LinearGradient
                colors={['#0E1013', '#1B1D21', '#0B0C0E']}
                start={{ x: 0, y: 0 }}
                end={{ x: 0, y: 1 }}
                style={StyleSheet.absoluteFill}
              />
              <View style={styles.handleCupShade} />
              <LinearGradient
                colors={['#5D646E', '#33373E']}
                start={{ x: 0, y: 0 }}
                end={{ x: 1, y: 0 }}
                style={styles.handleGrip}
              />
              <View style={styles.lockHousing}>
                <View style={styles.lockKeyhole} />
              </View>
            </View>
            <View style={styles.doorPerfBottom}>
              <Perforations cols={5} rows={3} />
            </View>
          </View>
        </Animated.View>

        {/* fixed frame + hinges above the door seam */}
        <View style={styles.frame} pointerEvents="none">
          <View style={[styles.hinge, styles.hingeTop]} />
          <View style={[styles.hinge, styles.hingeBottom]} />
        </View>

        <CoinBurst burstKey={burstKey} />
        {opened && burstKey > 0 ? (
          <FloatingAmount
            key={`float-${burstKey}`}
            amount={locker.amount}
            crit={locker.crit}
            color={profitColor}
            fontSize={floatFontSize}
          />
        ) : null}
      </View>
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
      <View style={styles.upgradeIcon}>
        <Ionicons name={meta.icon} size={20} color={meta.tint} />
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
          <Text style={styles.upgradeLevel}>LEVEL {level}</Text>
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
          pressed && affordable && !maxed && styles.buyButtonPressed,
        ]}
      >
        {affordable && !maxed ? (
          <LinearGradient
            colors={['#FFD34D', '#F2A93B']}
            style={StyleSheet.absoluteFill}
          />
        ) : null}
        {maxed ? (
          <Ionicons name="checkmark" size={15} color={palette.textFaint} />
        ) : (
          <View style={[styles.coinDot, affordable && styles.coinDotLit]} />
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

export default function StorageWars({ visible, onClose, resetNonce = 0 }) {
  useFonts({ Oswald_500, Oswald_600, Oswald_700 });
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

  /* compact locker sizing from the actual screen width */
  const cellWidth = Math.floor((windowWidth - 24 - 8) / 2);
  const cellHeight = Math.round(cellWidth * 1.12);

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

  /* Restart (Minigames sheet): back to defaults - no cash, no
   * upgrades, wave 1, every locker closed. The persist effect
   * above writes the fresh state over the saved game. */
  const lastResetNonceRef = useRef(0);
  useEffect(() => {
    if (!resetNonce || resetNonce <= lastResetNonceRef.current) return;
    lastResetNonceRef.current = resetNonce;
    const fresh = freshGame();
    setMoney(fresh.money);
    setWave(fresh.wave);
    setUpgrades(fresh.upgrades);
    setLockers(fresh.lockers);
    setOpensSinceRare(fresh.opensSinceRare);
    setLoaded(true);
  }, [resetNonce]);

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
        const { amount, crit, expected } = rollValue(tier, {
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
          expected,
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

  const multiplierLine = pitySoon
    ? `Rare+ guaranteed within ${PITY_LIMIT + 1 - opensSinceRare} opens`
    : `Payout x${waveMultiplier(wave).toFixed(2)} · Base x${baseMultiplier(upgrades.base).toFixed(1)}`;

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
        <LinearGradient
          colors={['rgba(255,255,255,0.05)', 'rgba(255,255,255,0)']}
          style={styles.topLight}
          pointerEvents="none"
        />

        <View
          style={[
            styles.header,
            { paddingTop: insets.top + spacing.md },
          ]}
        >
          <View style={styles.headerTexts}>
            <Text style={styles.title}>STORAGE WARS</Text>
            <Text style={styles.subtitle}>PUBLIC UNIT AUCTION</Text>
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
            <Ionicons name="close" size={19} color="#C9CED6" />
          </Pressable>
        </View>

        <View style={styles.moneyBar}>
          <View style={styles.coinBadge}>
            <LinearGradient
              colors={['#FFD34D', '#E8930C']}
              style={StyleSheet.absoluteFill}
            />
            <Text style={styles.coinBadgeText}>$</Text>
          </View>
          <AnimatedMoney value={money} style={styles.moneyText} />
          <View style={styles.waveInfo}>
            <Text style={styles.waveText}>
              WAVE {wave} · {openedCount}/{lockers.length} OPEN
            </Text>
            <Text
              style={[
                styles.pityText,
                pitySoon && styles.pityTextUrgent,
              ]}
              numberOfLines={1}
            >
              {multiplierLine}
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
              {row.map((locker, colIndex) => {
                const serial = `${colIndex === 0 ? 'A' : 'B'}-${String(rowIndex + 1).padStart(2, '0')}`;
                return (
                  <LockerCell
                    key={locker.id}
                    locker={locker}
                    serial={serial}
                    width={cellWidth}
                    height={cellHeight}
                    onOpen={handleOpenLocker}
                  />
                );
              })}
              {row.length === 1 ? (
                <View style={{ width: cellWidth, height: cellHeight }} />
              ) : null}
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
              <LinearGradient
                colors={['#FFD34D', '#F2A93B']}
                style={StyleSheet.absoluteFill}
              />
              <Ionicons name="refresh-outline" size={19} color="#1A1206" />
              <Text style={styles.newWaveText}>NEW LOCKERS · WAVE {wave + 1}</Text>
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
            <LinearGradient
              colors={['#31363F', '#1F2229']}
              start={{ x: 0, y: 0 }}
              end={{ x: 0, y: 1 }}
              style={StyleSheet.absoluteFill}
            />
            <View style={styles.upgradesButtonTick} />
            <Ionicons name="construct-outline" size={19} color="#E8ECF1" />
            <Text style={styles.upgradesButtonText}>UPGRADES</Text>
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
              <LinearGradient
                colors={['rgba(255,255,255,0.06)', 'rgba(255,255,255,0)']}
                style={styles.sheetTopLight}
                pointerEvents="none"
              />
              <View {...sheetDragHandlers} style={styles.sheetHeader}>
                <View style={styles.sheetHandle} />
                <View style={styles.sheetTitleRow}>
                  <Text style={styles.sheetTitle}>UPGRADES</Text>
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
    backgroundColor: '#0A0B0D',
  },
  topLight: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: 150,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    paddingHorizontal: spacing.md,
    paddingBottom: spacing.sm,
  },
  headerTexts: {
    flex: 1,
  },
  title: {
    fontFamily: FONT_BOLD,
    fontSize: 21,
    letterSpacing: 2.2,
    color: '#F2F4F7',
  },
  subtitle: {
    fontSize: 9.5,
    fontWeight: '600',
    letterSpacing: 2.4,
    color: '#6E747E',
    marginTop: 3,
  },
  closeButton: {
    width: 38,
    height: 38,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#14161A',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.09)',
  },
  closeButtonPressed: {
    backgroundColor: '#1E2127',
  },
  moneyBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    height: 48,
    paddingHorizontal: spacing.md,
    marginHorizontal: spacing.md,
    marginTop: spacing.xs,
    borderRadius: 10,
    backgroundColor: '#14161A',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.08)',
  },
  coinBadge: {
    width: 27,
    height: 27,
    borderRadius: 13.5,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: 'rgba(0,0,0,0.4)',
  },
  coinBadgeText: {
    fontFamily: FONT_BOLD,
    fontSize: 15,
    color: '#7A4A00',
  },
  moneyText: {
    fontFamily: FONT_BOLD,
    fontSize: 21,
    letterSpacing: 0.3,
    color: '#FFC93C',
  },
  waveInfo: {
    flex: 1,
    alignItems: 'flex-end',
  },
  waveText: {
    fontFamily: FONT_SEMI,
    fontSize: 12,
    letterSpacing: 1.4,
    color: '#C9CED6',
  },
  pityText: {
    fontSize: 10.5,
    color: '#7A8089',
    marginTop: 2,
  },
  pityTextUrgent: {
    color: '#FFC93C',
    fontWeight: '600',
  },
  gridScroll: {
    flex: 1,
  },
  gridContent: {
    paddingHorizontal: spacing.md,
    paddingTop: 10,
    paddingBottom: spacing.md,
  },
  gridRow: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 8,
  },
  lockerPress: {
    flexShrink: 0,
  },
  lockerPressed: {
    transform: [{ scale: 0.985 }],
    opacity: 0.94,
  },
  lockerCell: {
    borderRadius: 10,
  },
  cavity: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 0,
    bottom: 0,
    borderRadius: 10,
    overflow: 'hidden',
    backgroundColor: '#0A0B0D',
  },
  cavityTopShade: {
    height: 14,
    backgroundColor: 'rgba(0,0,0,0.65)',
  },
  cavitySideLeft: {
    position: 'absolute',
    left: 0,
    top: 0,
    bottom: 0,
    width: 6,
    backgroundColor: 'rgba(0,0,0,0.5)',
  },
  cavitySideRight: {
    position: 'absolute',
    right: 0,
    top: 0,
    bottom: 0,
    width: 6,
    backgroundColor: 'rgba(0,0,0,0.5)',
  },
  cavityFloor: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    height: 12,
    backgroundColor: 'rgba(255,255,255,0.05)',
    borderTopWidth: 1,
    borderTopColor: 'rgba(255,255,255,0.07)',
  },
  payoutPlate: {
    position: 'absolute',
    bottom: 16,
    alignSelf: 'center',
    backgroundColor: '#0C0E11',
    borderWidth: 1,
    borderRadius: 4,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  payoutText: {
    fontFamily: FONT_SEMI,
    fontSize: 13,
    letterSpacing: 0.4,
  },
  doorPivot: {
    position: 'absolute',
    top: 0,
  },
  doorFace: {
    position: 'absolute',
    top: 0,
    borderRadius: 10,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.09)',
    borderBottomColor: 'rgba(0,0,0,0.55)',
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 3 },
    elevation: 5,
  },
  sheen: {
    position: 'absolute',
    top: '-20%',
    width: 44,
    height: '150%',
    backgroundColor: '#FFFFFF',
    transform: [{ rotate: '16deg' }],
  },
  scratch: {
    position: 'absolute',
    height: 1,
    backgroundColor: 'rgba(255,255,255,0.06)',
  },
  scuff: {
    position: 'absolute',
    width: 22,
    height: 9,
    borderRadius: 4.5,
    backgroundColor: 'rgba(0,0,0,0.14)',
  },
  doorShadeLeft: {
    position: 'absolute',
    left: 0,
    top: 0,
    bottom: 0,
    width: 7,
    backgroundColor: 'rgba(0,0,0,0.28)',
  },
  doorShadeRight: {
    position: 'absolute',
    right: 0,
    top: 0,
    bottom: 0,
    width: 7,
    backgroundColor: 'rgba(0,0,0,0.22)',
  },
  edgeLight: {
    position: 'absolute',
    top: 0,
    left: 8,
    right: 8,
    height: 2,
    borderRadius: 1,
  },
  doorPerfTop: {
    position: 'absolute',
    top: 11,
    left: 12,
  },
  doorPerfBottom: {
    position: 'absolute',
    left: 12,
    bottom: 11,
  },
  perfRow: {
    flexDirection: 'row',
    marginBottom: 5,
  },
  perfDot: {
    width: 3,
    height: 3,
    borderRadius: 1.5,
    marginRight: 5,
    backgroundColor: 'rgba(0,0,0,0.55)',
    borderTopWidth: 0.5,
    borderTopColor: 'rgba(255,255,255,0.1)',
  },
  idPlate: {
    position: 'absolute',
    top: 10,
    right: 10,
    flexDirection: 'row',
    alignItems: 'stretch',
    borderWidth: 1,
    borderColor: 'rgba(0,0,0,0.35)',
    borderRadius: 4,
    paddingRight: 8,
    paddingVertical: 4,
    overflow: 'hidden',
  },
  idPlateBar: {
    width: 3,
    borderRadius: 1.5,
    marginLeft: 6,
    marginRight: 6,
  },
  idPlateTexts: {
    justifyContent: 'center',
  },
  idPlateSerial: {
    fontFamily: FONT_BOLD,
    fontSize: 13,
    letterSpacing: 1,
    color: '#14161A',
    lineHeight: 15,
  },
  idPlateTier: {
    fontSize: 7.5,
    fontWeight: '700',
    letterSpacing: 1.6,
    lineHeight: 9,
  },
  handleCup: {
    position: 'absolute',
    right: 10,
    top: '34%',
    width: 38,
    height: 64,
    borderRadius: 12,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.13)',
    alignItems: 'center',
  },
  handleCupShade: {
    height: 9,
    alignSelf: 'stretch',
    backgroundColor: 'rgba(0,0,0,0.5)',
  },
  handleGrip: {
    width: 7,
    height: 26,
    borderRadius: 3.5,
    marginTop: 3,
  },
  lockHousing: {
    width: 14,
    height: 14,
    borderRadius: 7,
    marginTop: 5,
    backgroundColor: '#26292F',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.16)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  lockKeyhole: {
    width: 3.5,
    height: 3.5,
    borderRadius: 1.75,
    backgroundColor: '#050607',
  },
  frame: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 0,
    bottom: 0,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.07)',
  },
  hinge: {
    position: 'absolute',
    left: -3,
    width: 7,
    height: 20,
    borderRadius: 2,
    backgroundColor: '#464B54',
    borderWidth: 1,
    borderColor: 'rgba(0,0,0,0.45)',
  },
  hingeTop: {
    top: '15%',
  },
  hingeBottom: {
    top: '68%',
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
    top: '30%',
    alignItems: 'center',
  },
  floatText: {
    fontFamily: FONT_BOLD,
    fontSize: 20,
    letterSpacing: 0.4,
    textShadowColor: 'rgba(0,0,0,0.7)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 5,
  },
  newWaveWrap: {
    paddingHorizontal: spacing.md,
    paddingBottom: spacing.sm,
  },
  newWaveButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    height: 50,
    borderRadius: 10,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: 'rgba(0,0,0,0.35)',
  },
  newWaveButtonPressed: {
    opacity: 0.88,
  },
  newWaveText: {
    fontFamily: FONT_BOLD,
    fontSize: 16,
    letterSpacing: 1.2,
    color: '#1A1206',
  },
  bottomBar: {
    paddingHorizontal: spacing.md,
    paddingTop: spacing.sm,
  },
  upgradesButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    height: 48,
    borderRadius: 10,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.1)',
  },
  upgradesButtonTick: {
    position: 'absolute',
    left: 0,
    top: 0,
    bottom: 0,
    width: 3,
    backgroundColor: '#FFC93C',
  },
  upgradesButtonPressed: {
    opacity: 0.88,
  },
  upgradesButtonText: {
    fontFamily: FONT_SEMI,
    fontSize: 15,
    letterSpacing: 1.6,
    color: '#EDEFF2',
  },
  levelBadge: {
    backgroundColor: '#FFC93C',
    borderRadius: 4,
    paddingHorizontal: 6,
    paddingVertical: 1,
  },
  levelBadgeText: {
    fontFamily: FONT_BOLD,
    fontSize: 11.5,
    color: '#1A1206',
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
    backgroundColor: 'rgba(0, 0, 0, 0.55)',
  },
  sheet: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: '#121317',
    borderTopLeftRadius: 14,
    borderTopRightRadius: 14,
    borderTopWidth: 1,
    borderColor: 'rgba(255,255,255,0.1)',
    paddingHorizontal: spacing.md,
    overflow: 'hidden',
  },
  sheetTopLight: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: 90,
  },
  sheetHeader: {
    paddingTop: spacing.sm,
  },
  sheetHandle: {
    width: 44,
    height: 4,
    borderRadius: 2,
    backgroundColor: '#3A3E45',
    alignSelf: 'center',
    marginVertical: spacing.sm,
  },
  sheetTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  sheetTitle: {
    fontFamily: FONT_SEMI,
    fontSize: 17,
    letterSpacing: 1.8,
    color: '#F2F4F7',
  },
  sheetMoney: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  sheetMoneyText: {
    fontFamily: FONT_SEMI,
    fontSize: 15,
    letterSpacing: 0.3,
    color: '#FFC93C',
  },
  sheetHint: {
    fontSize: 11.5,
    color: '#7A8089',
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
    paddingVertical: 13,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: 'rgba(255,255,255,0.06)',
  },
  upgradeIcon: {
    width: 40,
    height: 40,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#1D2026',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.07)',
  },
  upgradeTexts: {
    flex: 1,
  },
  upgradeName: {
    fontFamily: FONT_SEMI,
    fontSize: 15,
    letterSpacing: 0.4,
    color: '#EDEFF2',
  },
  upgradeEffect: {
    fontSize: 12.5,
    color: '#9BA1A9',
    marginTop: 1,
  },
  upgradeEffectNext: {
    fontFamily: FONT_SEMI,
    color: '#FFC93C',
  },
  upgradeLevel: {
    fontSize: 10,
    fontWeight: '600',
    letterSpacing: 1.2,
    color: '#7A8089',
    marginTop: 4,
  },
  pips: {
    flexDirection: 'row',
    gap: 4,
    marginTop: 6,
  },
  pip: {
    width: 13,
    height: 4,
    borderRadius: 2,
  },
  pipEmpty: {
    backgroundColor: '#26292F',
  },
  buyButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    minWidth: 94,
    minHeight: 42,
    paddingHorizontal: 12,
    borderRadius: 8,
    overflow: 'hidden',
    backgroundColor: '#1E2127',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.07)',
  },
  buyButtonPressed: {
    transform: [{ scale: 0.95 }],
  },
  buyButtonText: {
    fontFamily: FONT_SEMI,
    fontSize: 14.5,
    letterSpacing: 0.3,
    color: '#6E747E',
  },
  buyButtonTextAffordable: {
    fontFamily: FONT_BOLD,
    color: '#1A1206',
  },
  coinDot: {
    width: 11,
    height: 11,
    borderRadius: 5.5,
    backgroundColor: '#3A3E45',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.14)',
  },
  coinDotLit: {
    backgroundColor: 'rgba(138,90,0,0.35)',
    borderColor: '#8A5A00',
  },
});
