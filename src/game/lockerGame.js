// Pure rules for the Storage Wars locker minigame: rarity tiers,
// weighted rolls, upgrade curves and payout maths. The screen
// component (StorageWars.js) owns rendering/animation/persistence;
// everything here is deterministic given an rng so it stays testable.

export const LOCKERS_PER_WAVE = 20; // 2 columns x 10 rows
export const PITY_LIMIT = 9; // after 9 opens with no Rare+, the next is forced Rare+

export const TIER_ORDER = [
  'common',
  'uncommon',
  'rare',
  'epic',
  'legendary',
  'mythical',
];

// Base payout ranges per tier (before wave/base/crit multipliers).
export const TIERS = {
  common: { label: 'Common', color: '#A7ADB5', min: 10, max: 30 },
  uncommon: { label: 'Uncommon', color: '#30D158', min: 40, max: 90 },
  rare: { label: 'Rare', color: '#2D7CCC', min: 120, max: 260 },
  epic: { label: 'Epic', color: '#B26BF5', min: 350, max: 700 },
  legendary: { label: 'Legendary', color: '#FFC93C', min: 1000, max: 2500 },
  // Gamble tier above Legendary: opening one either pays the win
  // range (min-max below) or loses the loss range in rollValue.
  mythical: { label: 'Mythical', color: '#FF4D8D', min: 1500, max: 3000 },
};

export function isRarePlus(tierKey) {
  return (
    tierKey === 'rare' ||
    tierKey === 'epic' ||
    tierKey === 'legendary' ||
    tierKey === 'mythical'
  );
}

/** Relative weights per tier at a Rarity Shift level. Rare+
 *  tiers share 1% of rolls by default and gain 1 percentage
 *  point per level bought (max level 15 = 16%); the rest of the
 *  rolls split between Common and Uncommon. Within each group
 *  the original tier proportions are kept. */
export function tierWeights(rarityLevel = 0) {
  const level = Math.max(0, rarityLevel || 0);
  const rarePlusShare = Math.min(1 + level, 16); // percent of rolls
  const rest = 100 - rarePlusShare;
  return {
    common: (rest * 55) / 82,
    uncommon: (rest * 27) / 82,
    rare: (rarePlusShare * 11) / 18.8,
    epic: (rarePlusShare * 5.5) / 18.8,
    legendary: (rarePlusShare * 1.5) / 18.8,
    mythical: (rarePlusShare * 0.8) / 18.8,
  };
}

export function rollTier(rarityLevel = 0, rng = Math.random) {
  const weights = tierWeights(rarityLevel);
  const total = TIER_ORDER.reduce((sum, key) => sum + weights[key], 0);
  let ticket = rng() * total;
  for (const key of TIER_ORDER) {
    ticket -= weights[key];
    if (ticket < 0) return key;
  }
  return 'common';
}

/** Share of Rare+ tiers at a Rarity Shift level (0..1). */
export function rarePlusChance(rarityLevel = 0) {
  const weights = tierWeights(rarityLevel);
  const total = TIER_ORDER.reduce((sum, key) => sum + weights[key], 0);
  return (
    (weights.rare + weights.epic + weights.legendary + weights.mythical) /
    total
  );
}

/** New waves pay slightly more: +18% base value per wave. */
export function waveMultiplier(wave = 1) {
  return 1 + Math.max(0, wave - 1) * 0.18;
}

/** Locker risk (%): how big payouts (and losses) run. Starts low
 *  at 10% and climbs a random 1-3 points every time you move on
 *  to the next set of lockers, capped at 50% - low risk means low
 *  money and smaller losses; high risk means earning and losing
 *  much more. Persisted with the game (see StorageWars). */
export const RISK_START = 10;
export const RISK_MAX = 50;

/** Legacy per-wave risk, kept only to derive a starting risk for
 *  saves written before risk was persisted. */
export function lockerRisk(wave = 1) {
  const w = Math.max(1, Math.floor(wave) || 1);
  return Math.min(RISK_START + (w - 1) * 2, RISK_MAX);
}

/** Payout scale from locker risk: 10% pays half, 50% pays 2.5x.
 *  Applied to amount and expected alike, so the red/green
 *  balance of a roll is unchanged - only the stakes move. */
export function riskMultiplier(riskPercent = RISK_START) {
  return Math.max(0, riskPercent || 0) / 20;
}

/** Risk for the next set of lockers: up a random 1-3 points. */
export function nextRisk(current = RISK_START, rng = Math.random) {
  const step = 1 + Math.floor(rng() * 3);
  return Math.min(Math.max(0, current || 0) + step, RISK_MAX);
}

/** Base Value upgrade: +0.1 payout multiplier per level. */
export function baseMultiplier(level = 0) {
  return 1 + Math.max(0, level || 0) * 0.1;
}

/** Crit Chance upgrade: +1 percentage point per level bought,
 *  hard-capped at 80%. */
export function critChance(level = 0) {
  return Math.min(Math.max(0, level || 0) * 0.01, 0.8);
}

/** Loss Shield upgrade: each level cuts the money lost on poor
 *  (red) lockers by 3% (level 6 = 18% less lost). Wins unchanged. */
export function lossReduction(level = 0) {
  return Math.min(Math.max(0, level || 0) * 0.03, 0.18);
}

/* ---------------- artifacts ----------------
 * Collectible equipment held in a 10-slot inventory (2 rows x 5);
 * up to 3 may be equipped at once. Definitions live here so new
 * artifacts are just another entry in ARTIFACTS. Protection
 * stacks additively (Helmet 5% + Shield 80% = 85%) and the total
 * is clamped to 0..1 so a loss can never become a gain. */
export const ARTIFACT_INVENTORY_SIZE = 10;
export const ARTIFACT_EQUIPMENT_SIZE = 3;

export const ARTIFACTS = {
  'knight-helmet': {
    id: 'knight-helmet',
    name: 'Knight Helmet',
    category: 'Protection',
    effectText: 'Reduces money lost from failed locker openings by 5%.',
    lossReduction: 0.05,
    incomePerSecond: 0,
  },
  'golden-sword': {
    id: 'golden-sword',
    name: 'Golden Sword',
    category: 'Passive Income',
    effectText: 'Generates $5 every second while Storage Wars is open.',
    lossReduction: 0,
    incomePerSecond: 5,
  },
  shield: {
    id: 'shield',
    name: 'Shield',
    category: 'Protection',
    effectText: 'Reduces money lost from failed locker openings by 80%.',
    lossReduction: 0.8,
    incomePerSecond: 0,
  },
};

export const ARTIFACT_ORDER = ['knight-helmet', 'golden-sword', 'shield'];

export function getArtifact(artifactId) {
  return ARTIFACTS[artifactId] || null;
}

export function createArtifactUid() {
  return `artifact-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

export function createEmptyArtifactInventory() {
  return Array.from({ length: ARTIFACT_INVENTORY_SIZE }, () => null);
}

/** Starting inventory: the three artifacts in the first three
 *  slots of the top row. Used for fresh games and as a one-time
 *  migration for saves written before artifacts existed. */
export function createStartingArtifactInventory() {
  const inventory = createEmptyArtifactInventory();
  ARTIFACT_ORDER.forEach((artifactId, index) => {
    if (index < inventory.length) {
      inventory[index] = { uid: createArtifactUid(), artifactId };
    }
  });
  return inventory;
}

/** Coerce any saved shape into exactly 15 slots of {uid, artifactId}
 *  or null. Unknown ids drop out; missing uids get stable ones. */
export function normalizeArtifactInventory(value) {
  const source = Array.isArray(value) ? value : [];
  return Array.from({ length: ARTIFACT_INVENTORY_SIZE }, (_, index) => {
    const entry = source[index];
    if (typeof entry === 'string') {
      const def = getArtifact(entry);
      return def ? { uid: `artifact-${index}-${entry}`, artifactId: entry } : null;
    }
    if (entry && typeof entry === 'object') {
      const artifactId = entry.artifactId || entry.id;
      const def = getArtifact(artifactId);
      if (!def) return null;
      return {
        uid:
          typeof entry.uid === 'string' && entry.uid
            ? entry.uid
            : `artifact-${index}-${artifactId}`,
        artifactId,
      };
    }
    return null;
  });
}

/** Equipped slots store inventory uids: exactly 3 entries, each
 *  the uid of a real inventory item, never duplicated. */
export function normalizeEquippedArtifacts(value, inventory) {
  const source = Array.isArray(value) ? value : [];
  const validUids = new Set(
    normalizeArtifactInventory(inventory)
      .filter(Boolean)
      .map((entry) => entry.uid),
  );
  const seen = new Set();
  return Array.from({ length: ARTIFACT_EQUIPMENT_SIZE }, (_, index) => {
    const raw = source[index];
    const uid = raw && typeof raw === 'object' ? raw.uid : raw;
    if (typeof uid !== 'string' || !validUids.has(uid) || seen.has(uid)) {
      return null;
    }
    seen.add(uid);
    return uid;
  });
}

export function firstEmptyArtifactSlot(inventory) {
  return normalizeArtifactInventory(inventory).findIndex((entry) => !entry);
}

/** Acquisition: place an artifact in the first free inventory
 *  slot. Returns the new inventory plus whether it fit - callers
 *  must surface the full case instead of losing the item. */
export function addArtifactToInventory(
  inventory,
  artifactId,
  uid = createArtifactUid(),
) {
  const next = normalizeArtifactInventory(inventory);
  const def = getArtifact(artifactId);
  if (!def) return { inventory: next, added: false, index: -1, reason: 'unknown' };
  const index = next.findIndex((entry) => !entry);
  if (index < 0) return { inventory: next, added: false, index: -1, reason: 'full' };
  next[index] = { uid, artifactId };
  return { inventory: next, added: true, index, reason: null };
}

/** Total loss protection from equipped artifact ids: each
 *  artifact's reduction added together, clamped to 0..1. */
export function artifactLossReduction(equippedArtifactIds = []) {
  const total = (equippedArtifactIds || []).reduce((sum, id) => {
    const def = getArtifact(id);
    return sum + (def ? def.lossReduction || 0 : 0);
  }, 0);
  return Math.min(1, Math.max(0, total));
}

/** Passive coin income per second from equipped artifact ids. */
export function artifactIncomePerSecond(equippedArtifactIds = []) {
  return (equippedArtifactIds || []).reduce((sum, id) => {
    const def = getArtifact(id);
    return sum + (def ? def.incomePerSecond || 0 : 0);
  }, 0);
}

export const UPGRADES = {
  base: {
    key: 'base',
    label: 'Base Value',
    icon: 'cash-outline',
    tint: '#FFC93C',
    blurb: 'Multiplier on all drops',
    baseCost: 100,
    growth: 1.9,
    maxLevel: 10,
  },
  rarity: {
    key: 'rarity',
    label: 'Rarity Shift',
    icon: 'diamond-outline',
    tint: '#A87FE0',
    blurb: 'Better odds of higher tiers',
    baseCost: 250,
    growth: 2.15,
    maxLevel: 15,
  },
  shield: {
    key: 'shield',
    label: 'Loss Shield',
    icon: 'shield-outline',
    tint: '#5FBF8F',
    blurb: 'Lose less on poor lockers',
    baseCost: 300,
    growth: 2.1,
    maxLevel: 6,
  },
  crit: {
    key: 'crit',
    label: 'Crit Chance',
    icon: 'flash-outline',
    tint: '#E07A5F',
    blurb: 'Drops can pay out 5x',
    baseCost: 400,
    growth: 2.0,
    maxLevel: 10,
  },
};

export const UPGRADE_ORDER = ['base', 'rarity', 'shield', 'crit'];

/** Exponential cost curve, rounded to the nearest $10. */
export function upgradeCost(key, level = 0) {
  const meta = UPGRADES[key];
  if (!meta) return 0;
  const raw = meta.baseCost * Math.pow(meta.growth, Math.max(0, level || 0));
  return Math.max(10, Math.round(raw / 10) * 10);
}

export function isUpgradeMaxed(key, level = 0) {
  const meta = UPGRADES[key];
  return Boolean(meta && meta.maxLevel !== null && level >= meta.maxLevel);
}

/** "current -> next" effect strings for the upgrade rows. */
export function upgradeEffectText(key, level = 0) {
  const currentLevel = Math.max(0, level || 0);
  switch (key) {
    case 'base':
      return {
        current: `x${baseMultiplier(currentLevel).toFixed(1)}`,
        next: `x${baseMultiplier(currentLevel + 1).toFixed(1)}`,
      };
    case 'rarity':
      return {
        current: `${Math.round(rarePlusChance(currentLevel) * 100)}%`,
        next: `${Math.round(rarePlusChance(currentLevel + 1) * 100)}%`,
      };
    case 'shield':
      return {
        current: `${Math.round(lossReduction(currentLevel) * 100)}%`,
        next: `${Math.round(lossReduction(currentLevel + 1) * 100)}%`,
      };
    case 'crit':
      return {
        current: `${Math.round(critChance(currentLevel) * 100)}%`,
        next: `${Math.round(critChance(currentLevel + 1) * 100)}%`,
      };
    default:
      return { current: '', next: '' };
  }
}

let lockerCounter = 0;
function lockerId() {
  lockerCounter += 1;
  return `locker-${Date.now()}-${lockerCounter}-${Math.floor(Math.random() * 1e6)}`;
}

/** A fresh wave of lockers with tiers rolled at the given Rarity
 *  Shift level. Values roll at open time (see rollValue) so upgrades
 *  bought mid-wave still pay off on the remaining lockers. */
export function generateLockers(count = LOCKERS_PER_WAVE, rarityLevel = 0) {
  const lockers = [];
  for (let i = 0; i < count; i += 1) {
    lockers.push({
      id: lockerId(),
      tier: rollTier(rarityLevel),
      opened: false,
      amount: 0,
      crit: false,
      openDelay: 0,
    });
  }
  return lockers;
}

/** Payout for opening one locker of `tierKey` under the current
 *  wave/upgrades. Returns the rounded amount, whether it crit, and
 *  the tier's typical payout under the same multipliers (`expected`:
 *  the range midpoint before any crit) so the UI can frame the drop
 *  as a good or bad profit. */
export function rollValue(
  tierKey,
  { wave = 1, baseLevel = 0, critLevel = 0, riskLevel = RISK_START } = {},
  rng = Math.random,
) {
  const tier = TIERS[tierKey] || TIERS.common;
  const multiplier =
    waveMultiplier(wave) * baseMultiplier(baseLevel) * riskMultiplier(riskLevel);

  // Mythical is a gamble, not a normal roll: coin flip whether
  // the locker pays its win range (1500-3000) or takes its loss
  // range (1000-2500), scaled by the same global multipliers.
  // No crits - the ranges above are the whole outcome. The
  // returned `expected` encodes the sign (at/below the win floor
  // for wins, just above the amount for losses) so the existing
  // profit colouring and Loss Shield treat it correctly.
  if (tierKey === 'mythical') {
    const win = rng() < 0.5;
    const raw = win
      ? tier.min + Math.floor(rng() * (tier.max - tier.min + 1))
      : 1000 + Math.floor(rng() * 1501);
    const amount = Math.max(1, Math.round(raw * multiplier));
    const expected = win
      ? Math.max(1, Math.round(tier.min * multiplier))
      : amount + 1;
    return { amount, crit: false, expected };
  }

  const raw = tier.min + Math.floor(rng() * (tier.max - tier.min + 1));
  const crit = rng() < critChance(critLevel);
  const amount = Math.round(raw * multiplier * (crit ? 5 : 1));
  const expected = Math.max(1, Math.round(((tier.min + tier.max) / 2) * multiplier));
  return { amount: Math.max(1, amount), crit, expected };
}

export function formatMoney(amount) {
  const n = Math.round(amount || 0);
  const sign = n < 0 ? '-' : '';
  return `${sign}$${Math.abs(n).toLocaleString('en-US')}`;
}
