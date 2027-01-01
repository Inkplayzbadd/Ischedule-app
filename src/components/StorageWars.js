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
  Image,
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
import * as DocumentPicker from 'expo-document-picker';
import * as FileSystem from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { LinearGradient } from 'expo-linear-gradient';
import { BlurView } from 'expo-blur';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { spacing } from '../theme';
import { STORAGE_WARS } from '../data/storageKeys';
import { EXPAND_LAYOUT_SPRING, animateExpand } from '../utils/motion';
import useInstantPress from '../utils/useInstantPress';
import {
  LOCKERS_PER_WAVE,
  PITY_LIMIT,
  RISK_START,
  RISK_MAX,
  TIERS,
  TIER_ORDER,
  tierWeights,
  rollTier,
  UPGRADE_ORDER,
  UPGRADES,
  baseMultiplier,
  formatMoney,
  generateLockers,
  isRarePlus,
  isUpgradeMaxed,
  lockerRisk,
  lossReduction,
  nextRisk,
  rollValue,
  upgradeCost,
  upgradeEffectText,
  ARTIFACT_EQUIPMENT_SIZE,
  ARTIFACT_ORDER,
  addArtifactToInventory,
  artifactIncomePerSecond,
  artifactLossReduction,
  createEmptyArtifactInventory,
  createStartingArtifactInventory,
  getArtifact,
  normalizeArtifactInventory,
  normalizeEquippedArtifacts,
} from '../game/lockerGame';
import LockerCell from './storageWars/LockerCell';
import UpgradeRow from './storageWars/StorageWarsShop';
import ArtifactInventoryCell from './storageWars/ArtifactInventoryCell';
import { styles } from './storageWars/storageWarsStyles';

// sw226/sw241 FROZEN KEY: never rename/bump/clear (see ../data/storageKeys.js).
const STORAGE_KEY = STORAGE_WARS;
const COIN_ICON = require('../../assets/coin.png');
const ARTIFACT_ARTWORK = {
  'knight-helmet': require('../../assets/artifacts/knight-helmet.png'),
  'golden-sword': require('../../assets/artifacts/golden-sword.png'),
  shield: require('../../assets/artifacts/shield.png'),
};
// Dev-only test grant for the three starting artifacts. Visible in
// __DEV__ builds (and in web previews exported with
// EXPO_PUBLIC_ARTIFACT_DEV_TOOLS=1); never in production builds.
const SHOW_ARTIFACT_DEV_TOOLS =
  (typeof __DEV__ !== 'undefined' && __DEV__) ||
  process.env.EXPO_PUBLIC_ARTIFACT_DEV_TOOLS === '1';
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
    upgrades: { base: 0, rarity: 0, shield: 0, crit: 0 },
    lockers: generateLockers(LOCKERS_PER_WAVE, 0),
    opensSinceRare: 0,
    risk: RISK_START,
    artifactInventory: createStartingArtifactInventory(),
    equippedArtifacts: Array.from({ length: ARTIFACT_EQUIPMENT_SIZE }, () => null),
  };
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
    shield: 0,
    crit: 0,
  });
  const [lockers, setLockers] = useState([]);
  const [opensSinceRare, setOpensSinceRare] = useState(0);
  const [risk, setRisk] = useState(RISK_START);

  // Restart (button beside the title): two-tap confirm. The first
  // tap arms it (label flips to "Confirm?" on a red-tinted pill);
  // a second tap within the window resets the whole game. Letting
  // the window lapse, or closing the screen, disarms it.
  const [restartArmed, setRestartArmed] = useState(false);
  const [showOdds, setShowOdds] = useState(false);
  const [oddsMounted, setOddsMounted] = useState(false);
  const oddsAnim = useRef(new Animated.Value(0)).current;
  // sw233: the odds overlay stays mounted through its close -
  // springs in on open, eases out over 160ms, then unmounts.
  useEffect(() => {
    if (showOdds) {
      setOddsMounted(true);
      const raf = requestAnimationFrame(() => {
        Animated.spring(oddsAnim, {
          toValue: 1,
          stiffness: 340,
          damping: 26,
          mass: 0.85,
          useNativeDriver: true,
        }).start();
      });
      return () => cancelAnimationFrame(raf);
    }
    Animated.timing(oddsAnim, {
      toValue: 0,
      duration: 160,
      easing: Easing.in(Easing.cubic),
      useNativeDriver: true,
    }).start(({ finished }) => {
      if (finished) setOddsMounted(false);
    });
    return undefined;
  }, [showOdds, oddsAnim]);
  const restartTimerRef = useRef(null);
  const clearRestartTimer = useCallback(() => {
    if (restartTimerRef.current) {
      clearTimeout(restartTimerRef.current);
      restartTimerRef.current = null;
    }
  }, []);
  useEffect(() => {
    if (!visible) {
      setRestartArmed(false);
      clearRestartTimer();
    }
  }, [visible, clearRestartTimer]);
  useEffect(() => clearRestartTimer, [clearRestartTimer]);

  const [sheetRendered, setSheetRendered] = useState(false);
  const sheetAnim = useRef(new Animated.Value(0)).current;
  const sheetDragY = useRef(new Animated.Value(0)).current;
  const [artifactsRendered, setArtifactsRendered] = useState(false);
  const artifactsAnim = useRef(new Animated.Value(0)).current;
  const artifactsDragY = useRef(new Animated.Value(0)).current;
  const artifactsClosingRef = useRef(false);
  const [artifactInventory, setArtifactInventory] = useState(() =>
    createStartingArtifactInventory(),
  );
  const [equippedArtifacts, setEquippedArtifacts] = useState(() =>
    Array.from({ length: ARTIFACT_EQUIPMENT_SIZE }, () => null),
  );
  const [selectedArtifactUid, setSelectedArtifactUid] = useState(null);
  const [pendingEquipSlot, setPendingEquipSlot] = useState(null);
  const [artifactNotice, setArtifactNotice] = useState('');
  const artifactNoticeTimerRef = useRef(null);
  const artifactInfoAnim = useRef(new Animated.Value(0)).current;
  const [artifactAnchor, setArtifactAnchor] = useState(null);
  const [artifactDrag, setArtifactDrag] = useState(null);
  const equipmentSlotRefs = useRef([]);
  const equipmentRectsRef = useRef({});
  const upgradesOpenRef = useRef(false);

  const artifactInventoryByUid = useMemo(() => {
    const map = new Map();
    artifactInventory.forEach((entry) => {
      if (entry) map.set(entry.uid, entry);
    });
    return map;
  }, [artifactInventory]);
  const equippedArtifactEntries = useMemo(
    () =>
      equippedArtifacts.map((uid) =>
        uid ? artifactInventoryByUid.get(uid) || null : null,
      ),
    [equippedArtifacts, artifactInventoryByUid],
  );
  const equippedArtifactIds = useMemo(
    () => equippedArtifactEntries.map((entry) => (entry ? entry.artifactId : null)),
    [equippedArtifactEntries],
  );
  const selectedArtifactEntry = selectedArtifactUid
    ? artifactInventoryByUid.get(selectedArtifactUid) || null
    : null;
  const selectedArtifact = selectedArtifactEntry
    ? getArtifact(selectedArtifactEntry.artifactId)
    : null;
  const selectedEquippedSlot = selectedArtifactUid
    ? equippedArtifacts.indexOf(selectedArtifactUid)
    : -1;
  // Helmet + Shield add up (5% + 80% = 85%), clamped in lockerGame.
  const artifactProtection = useMemo(
    () => artifactLossReduction(equippedArtifactIds),
    [equippedArtifactIds],
  );
  const passiveIncomePerSecond = useMemo(
    () => artifactIncomePerSecond(equippedArtifactIds),
    [equippedArtifactIds],
  );
  // Info panel expands/collapses smoothly with selection.
  useEffect(() => {
    Animated.timing(artifactInfoAnim, {
      toValue: selectedArtifact ? 1 : 0,
      duration: 220,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: false,
    }).start();
  }, [selectedArtifactUid, artifactInfoAnim]);

  const newWaveAnim = useRef(new Animated.Value(0)).current;

  /* compact locker sizing from the actual screen width */
  const cellWidth = Math.floor((windowWidth - 24 - 8) / 2);
  const cellHeight = Math.round(cellWidth * 1.12);
  const artifactSlotGap = 8;
  const artifactInventorySlotSize = Math.max(
    44,
    Math.floor((windowWidth - spacing.md * 2 - artifactSlotGap * 4) / 5),
  );
  const artifactEquipSlotSize = artifactInventorySlotSize + 16;
  const artifactsSheetHeight = Math.min(
    windowHeight * 0.86,
    Math.max(480, windowHeight - insets.top - spacing.md),
  );

  /* load saved game once, the first time the screen opens */
  useEffect(() => {
    if (!visible || loadStartedRef.current) return;
    loadStartedRef.current = true;
    (async () => {
      try {
        const raw = await AsyncStorage.getItem(STORAGE_KEY);
        if (raw) {
          const saved = JSON.parse(raw);
          if (saved && typeof saved === 'object') {
            setMoney(Number(saved.money) || 0);
            setWave(Number(saved.wave) || 1);
            const mergedUpgrades = {
              base: 0,
              rarity: 0,
              shield: 0,
              crit: 0,
              ...(saved.upgrades || {}),
            };
            // Saves from before Loss Shield replaced Multi-Open
            // carry their levels over to the shield.
            if (
              saved.upgrades &&
              saved.upgrades.shield === undefined &&
              typeof saved.upgrades.multi === 'number'
            ) {
              mergedUpgrades.shield = saved.upgrades.multi;
            }
            setUpgrades(mergedUpgrades);
            // sw226: a save with zero lockers is still the user's
            // progress (money/wave/upgrades) — restore it as-is
            // instead of resetting to a fresh game and persisting
            // that over the top of the save.
            setLockers(Array.isArray(saved.lockers) ? saved.lockers : freshGame().lockers);
            setOpensSinceRare(Number(saved.opensSinceRare) || 0);
            setRisk(
              Number(saved.risk) > 0
                ? Number(saved.risk)
                : lockerRisk(Number(saved.wave) || 1),
            );
            const normalizedSavedInventory = normalizeArtifactInventory(
              saved.artifactInventory,
            );
            // Saves written before artifacts existed (field absent)
            // start with the three artifacts in the first slots.
            // A stored inventory — even an empty one — is the
            // user's progress and is kept exactly as saved.
            const savedInventory =
              saved.artifactInventory === undefined
                ? createStartingArtifactInventory()
                : normalizedSavedInventory;
            setArtifactInventory(savedInventory);
            setEquippedArtifacts(
              normalizeEquippedArtifacts(
                saved.equippedArtifacts,
                savedInventory,
              ),
            );
          } else {
            const fresh = freshGame();
            setMoney(fresh.money);
            setWave(fresh.wave);
            setUpgrades(fresh.upgrades);
            setLockers(fresh.lockers);
            setOpensSinceRare(fresh.opensSinceRare);
            setRisk(fresh.risk);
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
      JSON.stringify({
        money,
        wave,
        upgrades,
        lockers,
        opensSinceRare,
        risk,
        artifactInventory,
        equippedArtifacts,
      }),
    ).catch(() => {});
  }, [
    loaded,
    money,
    wave,
    upgrades,
    lockers,
    opensSinceRare,
    risk,
    artifactInventory,
    equippedArtifacts,
  ]);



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

  /* artifacts sheet (empty for now): opens like upgrades, X closes */
  const openArtifacts = useCallback(() => {
    artifactsClosingRef.current = false;
    setArtifactsRendered(true);
    artifactsDragY.setValue(0);
    artifactsAnim.setValue(0);
    Animated.spring(artifactsAnim, {
      toValue: 1,
      stiffness: 320,
      damping: 30,
      mass: 0.9,
      useNativeDriver: true,
    }).start();
  }, [artifactsAnim, artifactsDragY]);

  const closeArtifacts = useCallback(() => {
    if (artifactsClosingRef.current) return;
    artifactsClosingRef.current = true;
    artifactsDragY.setValue(0);
    Animated.timing(artifactsAnim, {
      toValue: 0,
      duration: 190,
      easing: Easing.in(Easing.cubic),
      useNativeDriver: true,
    }).start(({ finished }) => {
      if (finished) setArtifactsRendered(false);
      else artifactsClosingRef.current = false;
    });
    setTimeout(() => {
      if (artifactsClosingRef.current) {
        artifactsClosingRef.current = false;
        setArtifactsRendered(false);
      }
    }, 450);
  }, [artifactsAnim, artifactsDragY]);

  const handleRestart = useCallback(() => {
    if (!restartArmed) {
      setRestartArmed(true);
      clearRestartTimer();
      restartTimerRef.current = setTimeout(() => {
        restartTimerRef.current = null;
        setRestartArmed(false);
      }, 2800);
      return;
    }
    clearRestartTimer();
    setRestartArmed(false);
    if (upgradesOpenRef.current) closeUpgrades();
    // Back to defaults: no cash, no upgrades, wave 1, every
    // locker closed. The persist effect writes the fresh state
    // over the saved game.
    const fresh = freshGame();
    setMoney(fresh.money);
    setWave(fresh.wave);
    setUpgrades(fresh.upgrades);
    setLockers(fresh.lockers);
    setOpensSinceRare(fresh.opensSinceRare);
    setRisk(fresh.risk);
    setArtifactInventory(fresh.artifactInventory);
    setEquippedArtifacts(fresh.equippedArtifacts);
    setSelectedArtifactUid(null);
    setPendingEquipSlot(null);
    setArtifactNotice('');
    setLoaded(true);
  }, [restartArmed, clearRestartTimer, closeUpgrades]);
  const restartPress = useInstantPress(handleRestart);

  /* Save / import the whole game as a JSON file: written to the
     cache and sent through the iOS share sheet on save (so it can
     land in Files), picked from the document picker on import.
     Invalid files are ignored, leaving the game untouched. */
  const handleSaveData = useCallback(async () => {
    try {
      const payload = {
        app: 'ischedule-storagewars',
        version: 1,
        savedAt: new Date().toISOString(),
        money,
        wave,
        upgrades,
        lockers,
        opensSinceRare,
        risk,
        artifactInventory,
        equippedArtifacts,
      };
      const uri = `${FileSystem.cacheDirectory}storagewars-save.json`;
      await FileSystem.writeAsStringAsync(
        uri,
        JSON.stringify(payload, null, 2),
      );
      if (await Sharing.isAvailableAsync()) {
        await Sharing.shareAsync(uri, {
          mimeType: 'application/json',
          dialogTitle: 'Save Storage Wars data',
        });
      }
    } catch (e) {
      // Best-effort: no file system / share sheet (e.g. web).
    }
  }, [
    money,
    wave,
    upgrades,
    lockers,
    opensSinceRare,
    risk,
    artifactInventory,
    equippedArtifacts,
  ]);

  const handleImportData = useCallback(async () => {
    try {
      const result = await DocumentPicker.getDocumentAsync({
        type: 'application/json',
        copyToCacheDirectory: true,
      });
      const asset =
        result && !result.canceled ? result.assets && result.assets[0] : null;
      if (!asset || !asset.uri) return;
      const raw = await FileSystem.readAsStringAsync(asset.uri);
      const data = JSON.parse(raw);
      if (!data || !Array.isArray(data.lockers) || data.lockers.length === 0) {
        return;
      }
      const cleanLockers = data.lockers.map((l, i) => ({
        id: l && typeof l.id === 'string' && l.id ? l.id : `imported-${i}`,
        tier: l && TIERS[l.tier] ? l.tier : 'common',
        opened: !!(l && l.opened),
        amount: Math.max(0, Math.round(Number(l && l.amount) || 0)),
        crit: !!(l && l.crit),
        expected: Math.max(0, Math.round(Number(l && l.expected) || 0)),
        openDelay: 0,
      }));
      const mergedUpgrades = {
        base: 0,
        rarity: 0,
        shield: 0,
        crit: 0,
        ...(data.upgrades || {}),
      };
      if (
        data.upgrades &&
        data.upgrades.shield === undefined &&
        typeof data.upgrades.multi === 'number'
      ) {
        mergedUpgrades.shield = data.upgrades.multi;
      }
      const cleanUpgrades = {
        base: Math.max(0, Math.floor(Number(mergedUpgrades.base) || 0)),
        rarity: Math.max(0, Math.floor(Number(mergedUpgrades.rarity) || 0)),
        shield: Math.max(0, Math.floor(Number(mergedUpgrades.shield) || 0)),
        crit: Math.max(0, Math.floor(Number(mergedUpgrades.crit) || 0)),
      };
      const importedWave = Math.max(1, Math.floor(Number(data.wave) || 1));
      if (upgradesOpenRef.current) closeUpgrades();
      clearRestartTimer();
      setRestartArmed(false);
      setMoney(Math.round(Number(data.money) || 0));
      setWave(importedWave);
      setUpgrades(cleanUpgrades);
      setLockers(cleanLockers);
      setOpensSinceRare(
        Math.max(0, Math.floor(Number(data.opensSinceRare) || 0)),
      );
      setRisk(
        Number(data.risk) > 0
          ? Math.min(RISK_MAX, Number(data.risk))
          : lockerRisk(importedWave),
      );
      const normalizedImportedInventory = normalizeArtifactInventory(
        data.artifactInventory,
      );
      const importedInventory = normalizedImportedInventory.every(
        (entry) => !entry,
      )
        ? createStartingArtifactInventory()
        : normalizedImportedInventory;
      setArtifactInventory(importedInventory);
      setEquippedArtifacts(
        normalizeEquippedArtifacts(data.equippedArtifacts, importedInventory),
      );
      setSelectedArtifactUid(null);
      setPendingEquipSlot(null);
      setLoaded(true);
      hapticSuccess();
    } catch (e) {
      // Not a valid save file - current game stays as it is.
    }
  }, [closeUpgrades, clearRestartTimer]);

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

  const artifactsDragHandlers = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: (_event, gesture) =>
          Math.abs(gesture.dy) > 3,
        onPanResponderMove: (_event, gesture) => {
          artifactsDragY.setValue(Math.max(0, gesture.dy));
        },
        onPanResponderRelease: (_event, gesture) => {
          if (gesture.dy > 90 || gesture.vy > 0.5) {
            Animated.timing(artifactsDragY, {
              toValue: artifactsSheetHeight,
              duration: 160,
              easing: (t) => t * t,
              useNativeDriver: true,
            }).start(() => closeArtifacts());
          } else {
            animateExpand(artifactsDragY, 0, {
              spring: EXPAND_LAYOUT_SPRING,
            }).start();
          }
        },
        onPanResponderTerminate: () => {
          animateExpand(artifactsDragY, 0, {
            spring: EXPAND_LAYOUT_SPRING,
          }).start();
        },
      }),
    [artifactsDragY, closeArtifacts, windowHeight, artifactsSheetHeight],
  );

  /* artifacts: notices, acquisition, equip/unequip */
  const showArtifactNotice = useCallback((message) => {
    setArtifactNotice(message);
    if (artifactNoticeTimerRef.current) {
      clearTimeout(artifactNoticeTimerRef.current);
    }
    artifactNoticeTimerRef.current = setTimeout(() => {
      artifactNoticeTimerRef.current = null;
      setArtifactNotice('');
    }, 3500);
  }, []);
  useEffect(
    () => () => {
      if (artifactNoticeTimerRef.current) {
        clearTimeout(artifactNoticeTimerRef.current);
      }
    },
    [],
  );

  // Acquisition entry point: first free inventory slot, never an
  // overwrite; a full inventory reports back instead of losing it.
  const grantArtifact = useCallback(
    (artifactId) => {
      const result = addArtifactToInventory(artifactInventory, artifactId);
      const def = getArtifact(artifactId);
      if (!result.added) {
        showArtifactNotice(
          result.reason === 'full'
            ? 'Inventory full — artifact could not be added.'
            : 'Unknown artifact.',
        );
        return false;
      }
      setArtifactInventory(result.inventory);
      showArtifactNotice(`${def ? def.name : 'Artifact'} added to inventory.`);
      return true;
    },
    [artifactInventory, showArtifactNotice],
  );

  // Dev-only: populate the three starting artifacts (missing ones
  // only) through the same acquisition path as real grants.
  const populateStartingArtifactsForDev = useCallback(() => {
    let next = artifactInventory;
    let added = 0;
    let full = false;
    ARTIFACT_ORDER.forEach((artifactId) => {
      if (next.some((entry) => entry && entry.artifactId === artifactId)) return;
      const result = addArtifactToInventory(next, artifactId);
      if (result.added) {
        next = result.inventory;
        added += 1;
      } else {
        full = true;
      }
    });
    if (added > 0) setArtifactInventory(next);
    if (full) {
      showArtifactNotice('Inventory full — starting artifact could not be added.');
    } else if (added > 0) {
      showArtifactNotice('Starting artifacts added to inventory.');
    } else {
      showArtifactNotice('Starting artifacts are already in your inventory.');
    }
  }, [artifactInventory, showArtifactNotice]);

  const equipArtifact = useCallback(
    (uid, preferredSlot = null) => {
      const entry = artifactInventoryByUid.get(uid);
      if (!entry || equippedArtifacts.includes(uid)) return false;
      const preferredFree =
        preferredSlot !== null &&
        preferredSlot >= 0 &&
        preferredSlot < equippedArtifacts.length &&
        !equippedArtifacts[preferredSlot];
      const target = preferredFree
        ? preferredSlot
        : equippedArtifacts.findIndex((slot) => !slot);
      if (target < 0) {
        showArtifactNotice('Equipment full — unequip an artifact first.');
        return false;
      }
      setEquippedArtifacts((prev) => {
        if (prev.includes(uid) || prev[target]) return prev;
        const next = [...prev];
        next[target] = uid;
        return next;
      });
      setPendingEquipSlot(null);
      setSelectedArtifactUid(uid);
      const def = getArtifact(entry.artifactId);
      showArtifactNotice(`${def ? def.name : 'Artifact'} equipped.`);
      return true;
    },
    [artifactInventoryByUid, equippedArtifacts, showArtifactNotice],
  );

  const handleTapInventoryArtifact = useCallback(
    (entry, rect) => {
      if (!entry) return;
      if (rect) setArtifactAnchor(rect);
      if (pendingEquipSlot !== null) {
        if (equipArtifact(entry.uid, pendingEquipSlot)) return;
        if (equippedArtifacts.includes(entry.uid)) {
          setSelectedArtifactUid(entry.uid);
          setPendingEquipSlot(null);
          const def = getArtifact(entry.artifactId);
          showArtifactNotice(
            `${def ? def.name : 'Artifact'} is already equipped — unequip it first.`,
          );
        }
        return;
      }
      setSelectedArtifactUid(entry.uid);
    },
    [
      pendingEquipSlot,
      equipArtifact,
      equippedArtifacts,
      showArtifactNotice,
    ],
  );

  const handleTapEquipmentSlot = useCallback(
    (slotIndex) => {
      const uid = equippedArtifacts[slotIndex];
      if (!uid) {
        setPendingEquipSlot(slotIndex);
        setSelectedArtifactUid(null);
        return;
      }
      setPendingEquipSlot(null);
      setSelectedArtifactUid(uid);
      const rect = equipmentRectsRef.current[slotIndex];
      if (rect) setArtifactAnchor(rect);
      const node = equipmentSlotRefs.current[slotIndex];
      if (node && node.measureInWindow) {
        node.measureInWindow((x, y, width, height) => {
          if (width > 0 && height > 0) setArtifactAnchor({ x, y, width, height });
        });
      }
    },
    [equippedArtifacts],
  );

  const handleEquipSelected = useCallback(() => {
    if (selectedArtifactUid) {
      equipArtifact(selectedArtifactUid, pendingEquipSlot);
    }
  }, [selectedArtifactUid, pendingEquipSlot, equipArtifact]);

  const handleUnequipSelected = useCallback(() => {
    if (!selectedArtifactUid) return;
    const entry = artifactInventoryByUid.get(selectedArtifactUid);
    setEquippedArtifacts((prev) =>
      prev.map((uid) => (uid === selectedArtifactUid ? null : uid)),
    );
    setPendingEquipSlot(null);
    const def = entry ? getArtifact(entry.artifactId) : null;
    showArtifactNotice(`${def ? def.name : 'Artifact'} unequipped.`);
  }, [selectedArtifactUid, artifactInventoryByUid, showArtifactNotice]);

  // sw239: square frosted dropdown anchored beneath the tapped
  // artifact cell, clamped horizontally inside the screen.
  const dismissArtifactDropdown = useCallback(() => {
    setSelectedArtifactUid(null);
    setPendingEquipSlot(null);
  }, []);
  const artifactDropdownLeft = artifactAnchor
    ? Math.max(
        8,
        Math.min(
          artifactAnchor.x + artifactAnchor.width / 2 - 105,
          windowWidth - 210 - 8,
        ),
      )
    : 8;
  const artifactDropdownTop = artifactAnchor
    ? Math.min(artifactAnchor.y + artifactAnchor.height + 8, windowHeight - 205)
    : 8;
  const showArtifactDropdown = !!(
    artifactsRendered &&
    selectedArtifact &&
    selectedArtifactEntry &&
    artifactAnchor
  );

  /* drag & drop: measure the equipment slots, track the ghost,
   * and drop the item into whichever slot the finger releases on */
  const measureEquipmentSlots = useCallback(() => {
    equipmentSlotRefs.current.forEach((node, slotIndex) => {
      try {
        node?.measureInWindow?.((x, y, width, height) => {
          if (width > 0 && height > 0) {
            equipmentRectsRef.current[slotIndex] = { x, y, width, height };
          }
        });
      } catch (e) {
        // Best effort; the next drag retries.
      }
    });
  }, []);
  useEffect(() => {
    if (!artifactsRendered) return undefined;
    const timer = setTimeout(measureEquipmentSlots, 400);
    return () => clearTimeout(timer);
  }, [artifactsRendered, measureEquipmentSlots]);
  const equipmentSlotAtPoint = useCallback((x, y) => {
    for (let slotIndex = 0; slotIndex < ARTIFACT_EQUIPMENT_SIZE; slotIndex += 1) {
      const rect = equipmentRectsRef.current[slotIndex];
      if (!rect) continue;
      const pad = 10;
      if (
        x >= rect.x - pad &&
        x <= rect.x + rect.width + pad &&
        y >= rect.y - pad &&
        y <= rect.y + rect.height + pad
      ) {
        return slotIndex;
      }
    }
    return -1;
  }, []);
  const beginArtifactDrag = useCallback(
    (entry, x, y) => {
      if (!entry) return;
      measureEquipmentSlots();
      setPendingEquipSlot(null);
      setArtifactDrag({
        uid: entry.uid,
        artifactId: entry.artifactId,
        x,
        y,
        overSlot: equipmentSlotAtPoint(x, y),
      });
    },
    [measureEquipmentSlots, equipmentSlotAtPoint],
  );
  const moveArtifactDrag = useCallback(
    (x, y) => {
      setArtifactDrag((prev) =>
        prev ? { ...prev, x, y, overSlot: equipmentSlotAtPoint(x, y) } : prev,
      );
    },
    [equipmentSlotAtPoint],
  );
  const endArtifactDrag = useCallback(
    (entry, x, y) => {
      const slotIndex = equipmentSlotAtPoint(x, y);
      setArtifactDrag(null);
      if (!entry || slotIndex < 0) return;
      if (equippedArtifacts.includes(entry.uid)) {
        setSelectedArtifactUid(entry.uid);
        showArtifactNotice('Already equipped — unequip it first.');
        return;
      }
      if (equippedArtifacts[slotIndex]) {
        setSelectedArtifactUid(entry.uid);
        showArtifactNotice('That equipment slot is occupied — unequip it first.');
        return;
      }
      equipArtifact(entry.uid, slotIndex);
    },
    [
      equipmentSlotAtPoint,
      equippedArtifacts,
      equipArtifact,
      showArtifactNotice,
    ],
  );
  const cancelArtifactDrag = useCallback(() => setArtifactDrag(null), []);

  // Golden Sword passive income: one interval for the whole
  // screen, running only while Storage Wars is open with the
  // sword equipped. Cleanup on hide/unequip prevents duplicates.
  useEffect(() => {
    if (!visible || passiveIncomePerSecond <= 0) return undefined;
    const timer = setInterval(() => {
      setMoney((prev) => prev + passiveIncomePerSecond);
    }, 1000);
    return () => clearInterval(timer);
  }, [visible, passiveIncomePerSecond]);

  /* opening lockers */
  const handleOpenLocker = useCallback(
    (locker) => {
      if (!locker || locker.opened) return;
      const startIndex = lockers.findIndex((l) => l.id === locker.id);
      if (startIndex < 0) return;

      // Only the tapped locker opens - nothing else is touched.
      const targets = [lockers[startIndex]];

      let counter = opensSinceRare;
      let total = 0;
      const updates = new Map();
      targets.forEach((target, index) => {
        // sw237: rarity is rolled live at open time against the
        // CURRENT Rarity Shift level — the tier pre-rolled at wave
        // creation (or restored from a save) no longer decides the
        // payout, so every unopened locker always has a live chance
        // at any rarity.
        let tier = rollTier(upgrades.rarity || 0);
        // Pity: too many opens without a Rare+ forces this one up.
        if (counter >= PITY_LIMIT && !isRarePlus(tier)) tier = 'rare';
        // Locker risk scales the stakes (see riskMultiplier):
        // low risk pays little and loses little; the risk climbs
        // every new set, so later lockers earn and cost more.
        const { amount, crit, expected } = rollValue(tier, {
          wave,
          baseLevel: upgrades.base,
          critLevel: upgrades.crit,
          riskLevel: risk,
        });
        counter = isRarePlus(tier) ? 0 : counter + 1;
        // Same rule that colours the payout: at/above the tier's
        // typical drop (or a crit) you gain the amount; a poor
        // roll costs you the amount instead. Balances may go
        // negative - there is no floor. Loss Shield cushions
        // poor rolls: the stored (and displayed) amount is what
        // actually leaves your balance.
        const isLoss = !crit && amount < expected;
        const paidAmount = isLoss
          ? Math.max(
              1,
              Math.round(
                amount *
                  (1 - lossReduction(upgrades.shield)) *
                  (1 - artifactProtection),
              ),
            )
          : amount;
        total += isLoss ? -paidAmount : paidAmount;
        updates.set(target.id, {
          tier,
          opened: true,
          amount: paidAmount,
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
    [lockers, upgrades, wave, opensSinceRare, risk, artifactProtection],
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
    setRisk((prev) => nextRisk(prev));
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
  // sw232: drop odds now live behind the info button next to
  // Locker risk (frosted card) instead of a permanent text line.
  const dropOdds = useMemo(() => {
    const weights = tierWeights(upgrades.rarity || 0);
    const fmt = (v) => {
      if (v >= 10) return `${Math.round(v)}%`;
      if (v >= 1) return `${(Math.round(v * 10) / 10).toString().replace(/\.0$/, '')}%`;
      return `${(Math.round(v * 100) / 100).toString()}%`;
    };
    return TIER_ORDER.map((key) => ({
      key,
      label: TIERS[key].label,
      color: TIERS[key].color,
      pct: fmt(weights[key] || 0),
    }));
  }, [upgrades.rarity]);
  // A wave clears once half its lockers are open - the rest are
  // simply left behind when you move on to the next set.
  const waveCleared = lockers.length > 0 && openedCount >= lockers.length / 2;
  // sw238: the Upgrades badge counts upgrades you can afford
  // right now (not maxed and within your cash), 0..4.
  const affordableCount = UPGRADE_ORDER.filter((key) => {
    const level = upgrades[key] || 0;
    return (
      !isUpgradeMaxed(key, level) && money >= upgradeCost(key, level)
    );
  }).length;
  useEffect(() => {
    if (waveCleared) {
      newWaveAnim.setValue(0.85);
      Animated.spring(newWaveAnim, {
        toValue: 1,
        stiffness: 320,
        damping: 14,
        mass: 0.8,
        useNativeDriver: true,
      }).start();
    }
  }, [waveCleared, newWaveAnim]);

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
            <View style={styles.titleRow}>
              <Text style={styles.title}>Storage Wars</Text>
            </View>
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
          <View style={styles.moneyBarMain}>
            <Image
              source={COIN_ICON}
              style={styles.coinIcon}
              resizeMode="contain"
            />
            <AnimatedMoney value={money} style={styles.moneyText} />
            {/* sw235: Import / Save / Restart ride inline with the
                coin counter (was a separate header sub-row). */}
            <View style={styles.moneyActions}>
              <Pressable
                onPress={handleImportData}
                hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel="Import data"
                style={({ pressed }) => [
                  styles.restartButton,
                  pressed && styles.restartButtonPressed,
                ]}
              >
                <Ionicons name="download-outline" size={14} color="#C9CED6" />
                <Text style={styles.restartButtonText}>Import</Text>
              </Pressable>
              <Pressable
                onPress={handleSaveData}
                hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel="Save data"
                style={({ pressed }) => [
                  styles.restartButton,
                  pressed && styles.restartButtonPressed,
                ]}
              >
                <Ionicons name="save-outline" size={14} color="#C9CED6" />
                <Text style={styles.restartButtonText}>Save</Text>
              </Pressable>
              <Pressable
                {...restartPress}
                hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel={
                  restartArmed
                    ? 'Confirm restart Storage Wars'
                    : 'Restart Storage Wars'
                }
                style={({ pressed }) => [
                  styles.restartButton,
                  restartArmed && styles.restartButtonArmed,
                  pressed && styles.restartButtonPressed,
                ]}
              >
                <Ionicons
                  name={restartArmed ? 'alert-circle-outline' : 'refresh-outline'}
                  size={14}
                  color={restartArmed ? '#FF6359' : '#C9CED6'}
                />
                <Text
                  style={[
                    styles.restartButtonText,
                    restartArmed && styles.restartButtonTextArmed,
                  ]}
                >
                  {restartArmed ? 'Confirm?' : 'Restart'}
                </Text>
              </Pressable>
            </View>
          </View>
          <View style={styles.waveInfo}>
            <Text style={styles.waveText} numberOfLines={1}>
              Locker risk {risk}%
            </Text>
            <Pressable
              onPress={() => setShowOdds((v) => !v)}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel={showOdds ? 'Hide drop odds' : 'Show drop odds'}
              accessibilityState={{ expanded: showOdds }}
              style={({ pressed }) => [
                styles.oddsInfoButton,
                pressed && styles.oddsInfoButtonPressed,
              ]}
            >
              <Ionicons name="information" size={13} color="#FFC93C" />
            </Pressable>
            <Text style={styles.waveText} numberOfLines={1}>
              Opened {openedCount}/{lockers.length}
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

        {waveCleared ? (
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
              accessibilityLabel="Next lockers"
              style={({ pressed }) => [
                styles.newWaveButton,
                pressed && styles.newWaveButtonPressed,
              ]}
            >
              <LinearGradient
                colors={['#FFD34D', '#F2A93B']}
                style={StyleSheet.absoluteFill}
              />
              <Text style={styles.newWaveText}>Next lockers</Text>
              <Ionicons name="arrow-forward" size={17} color="#1A1206" />
            </Pressable>
          </Animated.View>
        ) : null}

        <View
          style={[
            styles.bottomBar,
            { paddingBottom: Math.max(insets.bottom, 12) + spacing.md },
          ]}
        >
          <Pressable
            onPress={openArtifacts}
            accessibilityRole="button"
            accessibilityLabel="Artifacts"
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
            <Ionicons name="diamond-outline" size={19} color="#E8ECF1" />
            <Text style={styles.upgradesButtonText}>Artifacts</Text>
          </Pressable>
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
            <Ionicons name="construct-outline" size={19} color="#E8ECF1" />
            <Text style={styles.upgradesButtonText}>Upgrades</Text>
            {affordableCount > 0 ? (
              <View style={styles.levelBadge}>
                <Text style={styles.levelBadgeText}>{affordableCount}</Text>
              </View>
            ) : null}
          </Pressable>
        </View>

        {/* sw233: drop-odds overlay — backdrop fades in behind a
            card that springs (scale .92->1, rise -8->0); tap the
            backdrop or the info button again to glide it out. */}
        {oddsMounted ? (
          <View style={styles.oddsOverlay} pointerEvents="box-none">
            <Pressable
              style={StyleSheet.absoluteFill}
              onPress={() => setShowOdds(false)}
              accessibilityRole="button"
              accessibilityLabel="Dismiss drop odds"
            >
              <Animated.View
                style={[styles.oddsBackdrop, { opacity: oddsAnim }]}
              />
            </Pressable>
            <Animated.View
              style={[
                styles.oddsCardWrap,
                { top: insets.top + 118 },
                {
                  opacity: oddsAnim,
                  transform: [
                    {
                      scale: oddsAnim.interpolate({
                        inputRange: [0, 1],
                        outputRange: [0.92, 1],
                      }),
                    },
                    {
                      translateY: oddsAnim.interpolate({
                        inputRange: [0, 1],
                        outputRange: [-8, 0],
                      }),
                    },
                  ],
                },
              ]}
            >
              <View style={styles.oddsCard}>
                <BlurView
                  intensity={55}
                  tint="dark"
                  style={StyleSheet.absoluteFill}
                />
                <Text style={styles.oddsTitle}>Drop odds</Text>
                <View style={styles.oddsGrid}>
                  {dropOdds.map((odd) => (
                    <View key={odd.key} style={styles.oddItem}>
                      <View
                        style={[styles.oddDot, { backgroundColor: odd.color }]}
                      />
                      <Text style={styles.oddLabel} numberOfLines={1}>
                        {odd.label}
                      </Text>
                      <Text style={styles.oddPct}>{odd.pct}</Text>
                    </View>
                  ))}
                </View>
              </View>
            </Animated.View>
          </View>
        ) : null}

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
                  <Text style={styles.sheetTitle}>Upgrades</Text>
                  <View style={styles.sheetMoney}>
                    <Image
                      source={COIN_ICON}
                      style={styles.sheetCoinIcon}
                      resizeMode="contain"
                    />
                    <AnimatedMoney value={money} style={styles.sheetMoneyText} />
                  </View>
                  <View style={styles.sheetMoneySpacer} />
                </View>
              </View>
              <ScrollView
                style={styles.sheetScroll}
                showsVerticalScrollIndicator
                contentContainerStyle={{
                  paddingBottom: Math.max(insets.bottom, 12) + spacing.md,
                }}
              >
                <View style={styles.shopList}>
                  {UPGRADE_ORDER.map((key) => (
                    <UpgradeRow
                      key={key}
                      meta={UPGRADES[key]}
                      level={upgrades[key] || 0}
                      money={money}
                      onBuy={handleBuyUpgrade}
                    />
                  ))}
                </View>
              </ScrollView>
            </Animated.View>
          </View>
        ) : null}

        {artifactsRendered ? (
          <View style={styles.sheetLayer} pointerEvents="box-none">
            <Pressable
              style={styles.sheetBackdrop}
              accessibilityLabel="Close artifacts"
              onPress={closeArtifacts}
            >
              <Animated.View
                style={[styles.sheetBackdropFill, { opacity: artifactsAnim }]}
              />
            </Pressable>
            <Animated.View
              style={[
                styles.sheet,
                {
                  height: artifactsSheetHeight,
                  transform: [
                    {
                      translateY: Animated.add(
                        artifactsAnim.interpolate({
                          inputRange: [0, 1],
                          outputRange: [artifactsSheetHeight, 0],
                        }),
                        artifactsDragY,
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
              <View {...artifactsDragHandlers} style={styles.sheetHeader}>
                <View style={styles.sheetHandle} />
                <View style={styles.artifactCloseRow}>
                  <Text style={styles.sheetTitle}>Artifacts</Text>
                  <Pressable
                    onPress={closeArtifacts}
                    hitSlop={10}
                    accessibilityRole="button"
                    accessibilityLabel="Close artifacts sheet"
                    style={({ pressed }) => [
                      styles.closeButton,
                      pressed && styles.closeButtonPressed,
                    ]}
                  >
                    <Ionicons name="close" size={19} color="#C9CED6" />
                  </Pressable>
                </View>
              </View>
              <ScrollView
                style={styles.artifactsScroll}
                scrollEnabled={!artifactDrag}
                showsVerticalScrollIndicator={false}
                contentContainerStyle={{
                  paddingBottom: Math.max(insets.bottom, 12) + spacing.md,
                }}
              >
                <Text style={styles.artifactSectionLabel}>
                  EQUIPPED ARTIFACTS
                </Text>
                <View style={styles.equipmentRow}>
                  {equippedArtifactEntries.map((entry, slotIndex) => {
                    const def = entry ? getArtifact(entry.artifactId) : null;
                    const isSelected =
                      !!entry && entry.uid === selectedArtifactUid;
                    const isPending = pendingEquipSlot === slotIndex;
                    const isDragOver = artifactDrag?.overSlot === slotIndex;
                    return (
                      <Pressable
                        key={slotIndex}
                        ref={(node) => {
                          equipmentSlotRefs.current[slotIndex] = node;
                        }}
                        onPress={() => handleTapEquipmentSlot(slotIndex)}
                        accessibilityRole="button"
                        accessibilityLabel={
                          entry && def
                            ? `${def.name} equipped. Tap for details`
                            : `Empty equipment slot ${slotIndex + 1}`
                        }
                        style={[
                          styles.artifactEquipSlot,
                          entry && styles.artifactEquipSlotOccupied,
                          isSelected && styles.artifactEquipSlotSelected,
                          isPending && styles.artifactEquipSlotPending,
                          isDragOver && styles.artifactEquipSlotDragOver,
                          {
                            width: artifactEquipSlotSize,
                            height: artifactEquipSlotSize,
                          },
                        ]}
                      >
                        {entry && def && ARTIFACT_ARTWORK[def.id] ? (
                          <Image
                            source={ARTIFACT_ARTWORK[def.id]}
                            style={styles.artifactSlotImage}
                            resizeMode="cover"
                          />
                        ) : (
                          <Text
                            style={[
                              styles.artifactPlus,
                              isDragOver && styles.artifactPlusActive,
                            ]}
                          >
                            +
                          </Text>
                        )}
                      </Pressable>
                    );
                  })}
                </View>
                {pendingEquipSlot !== null ? (
                  <Text style={styles.artifactHint}>
                    Choose an artifact from your inventory
                  </Text>
                ) : null}

                <View style={styles.artifactGrid}>
                  {[0, 1].map((rowIndex) => (
                    <View key={rowIndex} style={styles.artifactGridRow}>
                      {artifactInventory
                        .slice(rowIndex * 5, rowIndex * 5 + 5)
                        .map((entry, slotOffset) => {
                          const slotIndex = rowIndex * 5 + slotOffset;
                          const def = entry
                            ? getArtifact(entry.artifactId)
                            : null;
                          const isEquipped =
                            !!entry && equippedArtifacts.includes(entry.uid);
                          const isSelected =
                            !!entry && entry.uid === selectedArtifactUid;
                          if (entry && def && ARTIFACT_ARTWORK[def.id]) {
                            return (
                              <ArtifactInventoryCell
                                key={slotIndex}
                                entry={entry}
                                def={def}
                                artwork={ARTIFACT_ARTWORK[def.id]}
                                size={artifactInventorySlotSize}
                                isEquipped={isEquipped}
                                isSelected={isSelected}
                                onTap={handleTapInventoryArtifact}
                                onDragBegin={beginArtifactDrag}
                                onDragMove={moveArtifactDrag}
                                onDragEnd={endArtifactDrag}
                                onDragCancel={cancelArtifactDrag}
                              />
                            );
                          }
                          return (
                            <Pressable
                              key={slotIndex}
                              disabled
                              accessibilityRole="button"
                              accessibilityLabel={`Empty inventory slot ${slotIndex + 1}`}
                              style={[
                                styles.artifactInventorySlot,
                                styles.artifactInventorySlotEmpty,
                                {
                                  width: artifactInventorySlotSize,
                                  height: artifactInventorySlotSize,
                                },
                              ]}
                            />
                          );
                        })}
                    </View>
                  ))}
                </View>

                {SHOW_ARTIFACT_DEV_TOOLS ? (
                  <Pressable
                    onPress={populateStartingArtifactsForDev}
                    accessibilityRole="button"
                    accessibilityLabel="Add starting artifacts"
                    style={styles.artifactDevButton}
                  >
                    <Text style={styles.artifactDevButtonText}>
                      Add starting artifacts
                    </Text>
                  </Pressable>
                ) : null}

                {artifactNotice ? (
                  <View style={styles.artifactNotice}>
                    <Text style={styles.artifactNoticeText}>
                      {artifactNotice}
                    </Text>
                  </View>
                ) : null}

              </ScrollView>
            </Animated.View>
          </View>
        ) : null}

        {/* sw239: square frosted dropdown beneath the tapped
            artifact; tap outside (backdrop) dismisses it. */}
        {showArtifactDropdown ? (
          <View style={styles.artifactDropdownLayer} pointerEvents="box-none">
            <Pressable
              style={StyleSheet.absoluteFill}
              onPress={dismissArtifactDropdown}
              accessibilityRole="button"
              accessibilityLabel="Close artifact details"
            />
            <Animated.View
              style={[
                styles.artifactDropdown,
                {
                  left: artifactDropdownLeft,
                  top: artifactDropdownTop,
                  opacity: artifactInfoAnim,
                  transform: [
                    {
                      scale: artifactInfoAnim.interpolate({
                        inputRange: [0, 1],
                        outputRange: [0.92, 1],
                      }),
                    },
                  ],
                },
              ]}
            >
              <Text style={styles.artifactDropdownName} numberOfLines={2}>
                {selectedArtifact.name}
              </Text>
              <Text style={styles.artifactDropdownCategory}>
                {selectedArtifact.category}
              </Text>
              <Text style={styles.artifactDropdownEffect}>
                {selectedArtifact.effectText}
              </Text>
              <View style={styles.artifactDropdownSpacer} />
              <Pressable
                onPress={
                  selectedEquippedSlot >= 0
                    ? handleUnequipSelected
                    : handleEquipSelected
                }
                accessibilityRole="button"
                accessibilityLabel={
                  selectedEquippedSlot >= 0
                    ? `Unequip ${selectedArtifact.name}`
                    : `Equip ${selectedArtifact.name}`
                }
                style={({ pressed }) => [
                  styles.artifactDropdownButton,
                  selectedEquippedSlot >= 0 &&
                    styles.artifactDropdownButtonUnequip,
                  pressed && styles.artifactDropdownButtonPressed,
                ]}
              >
                <Text
                  style={[
                    styles.artifactDropdownButtonText,
                    selectedEquippedSlot >= 0 &&
                      styles.artifactDropdownButtonTextUnequip,
                  ]}
                >
                  {selectedEquippedSlot >= 0 ? 'Unequip' : 'Equip'}
                </Text>
              </Pressable>
            </Animated.View>
          </View>
        ) : null}

        {artifactDrag && ARTIFACT_ARTWORK[artifactDrag.artifactId] ? (
          <View
            pointerEvents="none"
            style={[
              styles.artifactDragGhost,
              {
                left: artifactDrag.x - artifactInventorySlotSize / 2,
                top: artifactDrag.y - artifactInventorySlotSize / 2,
                width: artifactInventorySlotSize,
                height: artifactInventorySlotSize,
              },
            ]}
          >
            <Image
              source={ARTIFACT_ARTWORK[artifactDrag.artifactId]}
              style={styles.artifactSlotImage}
              resizeMode="cover"
            />
          </View>
        ) : null}
      </Animated.View>
    </Modal>
  );
}

