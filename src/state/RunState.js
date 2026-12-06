// RunState：局内持久化状态（血量、金币、装备、强化、技能点、药品剩余次数）。
// 与单场 BattleState 严格分离，不写入回合/意图等临时数据。

import { deepClone } from '../utils/deepClone.js';

const REQUIRED_FIELDS = ['hp', 'maxHp', 'normalWeapons', 'specialWeapons', 'items'];

// 武器类别 → 强化次数类别（配置 categories[].id 使用同一套命名）。
export function weaponEnhanceCategory(weapon) {
  return weapon?.category === 'special' ? 'specialWeapon' : 'normalWeapon';
}

export class RunState {
  constructor({ config, savedData }) {
    this.maxHp = config.battleConfig.player.maxHp;
    this.defaultEnhanceCounts = defaultEnhanceCounts(config);
    // 战斗面板的药品槽数量由配置决定，装备表按槽位保存 itemId。
    this.itemSlotCount = config.battleConfig.panel.itemGroup.length;
    // 顶部道具栏：存放商店购买的战斗消耗道具，按个数占格。
    this.itemBarSlotCount = config.battleConfig.itemBar.slotCount;

    if (savedData) {
      this.hydrate(savedData, config);
    } else {
      const loadout = config.battleConfig.player.defaultLoadout;
      this.hp = this.maxHp;
      this.normalWeapons = [...loadout.normalWeapons];
      this.specialWeapons = [...loadout.specialWeapons];
      this.ownedWeaponIds = [...loadout.normalWeapons, ...loadout.specialWeapons];
      this.items = {};
      for (const item of config.items.items) {
        this.items[item.id] = item.initialCount ?? item.usesPerBattle;
      }
      this.equippedItemIds = defaultEquippedItems(config, this.items, this.itemSlotCount);
      this.itemBar = new Array(this.itemBarSlotCount).fill(null);
      this.gold = 0;
      this.skillPoints = 0;
      this.skillLevels = {};
      this.skillTomes = 0;
      this.enhanceCounts = { ...this.defaultEnhanceCounts };
      this.enhanceLevels = {};
      this.maxRageBonus = 0;
    }
  }

  // 外部传入的存档字段缺失或结构错误时立即报错，不做静默补全。
  // 外围新增字段允许缺省：旧存档缺字段时补安全初始值，结构兼容由 saveVersion 负责。
  hydrate(savedData, config) {
    if (savedData === null || typeof savedData !== 'object' || Array.isArray(savedData)) {
      throw new Error('playerSavedData: 必须是对象');
    }
    for (const field of REQUIRED_FIELDS) {
      if (!(field in savedData)) {
        throw new Error(`playerSavedData.${field}: 缺少必填字段`);
      }
    }
    if (typeof savedData.hp !== 'number' || !Number.isFinite(savedData.hp)) {
      throw new Error('playerSavedData.hp: 必须是数字');
    }
    if (!Array.isArray(savedData.normalWeapons) || savedData.normalWeapons.length !== 2) {
      throw new Error('playerSavedData.normalWeapons: 必须是长度为 2 的数组');
    }
    if (!Array.isArray(savedData.specialWeapons) || savedData.specialWeapons.length !== 2) {
      throw new Error('playerSavedData.specialWeapons: 必须是长度为 2 的数组');
    }
    if (savedData.items === null || typeof savedData.items !== 'object' || Array.isArray(savedData.items)) {
      throw new Error('playerSavedData.items: 必须是对象');
    }

    this.hp = savedData.hp;
    this.maxHp = typeof savedData.maxHp === 'number' ? savedData.maxHp : this.maxHp;
    this.normalWeapons = [...savedData.normalWeapons];
    this.specialWeapons = [...savedData.specialWeapons];
    this.items = { ...savedData.items };
    this.gold = Number.isInteger(savedData.gold) ? savedData.gold : 0;
    this.skillPoints = Number.isInteger(savedData.skillPoints) ? savedData.skillPoints : 0;
    // v2 起用 skillLevels 记录每个技能的等级；v1 的 unlockedSkillIds 视为 1 级迁移。
    this.skillLevels = {};
    if (
      savedData.skillLevels
      && typeof savedData.skillLevels === 'object'
      && !Array.isArray(savedData.skillLevels)
    ) {
      for (const [skillId, level] of Object.entries(savedData.skillLevels)) {
        if (Number.isInteger(level) && level > 0) this.skillLevels[skillId] = level;
      }
    } else if (Array.isArray(savedData.unlockedSkillIds)) {
      for (const skillId of savedData.unlockedSkillIds) {
        if (typeof skillId === 'string') this.skillLevels[skillId] = 1;
      }
    }
    this.ownedWeaponIds = Array.isArray(savedData.ownedWeaponIds)
      ? [...savedData.ownedWeaponIds]
      : [...this.normalWeapons, ...this.specialWeapons];
    this.enhanceCounts = {
      ...this.defaultEnhanceCounts,
      ...(savedData.enhanceCounts && typeof savedData.enhanceCounts === 'object'
        ? savedData.enhanceCounts
        : {}),
    };
    this.enhanceLevels =
      savedData.enhanceLevels && typeof savedData.enhanceLevels === 'object'
        ? { ...savedData.enhanceLevels }
        : {};
    this.maxRageBonus = Number.isFinite(savedData.maxRageBonus) ? savedData.maxRageBonus : 0;
    // 秘传书存量：购买后未选择技能时保留，刷新页面后仍可使用。
    this.skillTomes = Number.isInteger(savedData.skillTomes) && savedData.skillTomes > 0
      ? savedData.skillTomes
      : 0;
    this.equippedItemIds = normalizeEquippedItems(
      savedData.equippedItemIds,
      config,
      this.items,
      this.itemSlotCount,
    );
    // 旧存档里被动道具可能占用了快捷栏，折算回库存数量，避免迁移时丢失。
    for (const entry of Array.isArray(savedData.itemBar) ? savedData.itemBar : []) {
      const item = config.items.items.find((candidate) => candidate.id === entry);
      if (item?.passive) this.items[item.id] = this.getItemRemaining(item.id) + 1;
    }
    this.itemBar = normalizeItemBar(savedData.itemBar, config, this.itemBarSlotCount);

    // 装备必须真实存在且类别匹配，避免 UI 拿到未知武器。
    const weaponIds = new Set(config.weapons.weapons.map((weapon) => weapon.id));
    for (const weaponId of this.normalWeapons) {
      if (!weaponIds.has(weaponId)) {
        throw new Error(`playerSavedData.normalWeapons: 未知武器 ${weaponId}`);
      }
    }
    for (const weaponId of this.specialWeapons) {
      if (!weaponIds.has(weaponId)) {
        throw new Error(`playerSavedData.specialWeapons: 未知武器 ${weaponId}`);
      }
    }
  }

  getItemRemaining(itemId) {
    return this.items[itemId] ?? 0;
  }

  consumeItem(itemId) {
    if (this.getItemRemaining(itemId) <= 0) return false;
    this.items[itemId] -= 1;
    return true;
  }

  addItem(itemId, amount = 1) {
    this.items[itemId] = this.getItemRemaining(itemId) + amount;
  }

  // ---- 秘传书 ---------------------------------------------------------

  addSkillTome() {
    this.skillTomes += 1;
  }

  consumeSkillTome() {
    if (this.skillTomes <= 0) return false;
    this.skillTomes -= 1;
    return true;
  }

  // ---- 药品装备槽 -----------------------------------------------------

  getEquippedItemId(slotIndex) {
    return this.equippedItemIds[slotIndex] ?? null;
  }

  isItemEquipped(itemId) {
    return this.equippedItemIds.includes(itemId);
  }

  // 装入第一个空槽；槽位满时返回 false，由调用方提示玩家先卸下。
  equipItem(itemId) {
    if (this.isItemEquipped(itemId)) return true;
    const index = this.equippedItemIds.findIndex((entry) => !entry);
    if (index < 0) return false;
    this.equippedItemIds[index] = itemId;
    return true;
  }

  unequipItem(itemId) {
    const index = this.equippedItemIds.indexOf(itemId);
    if (index < 0) return false;
    this.equippedItemIds[index] = null;
    return true;
  }

  // ---- 顶部道具栏 -----------------------------------------------------
  // 每个槽位放一个道具实例，同名道具可占多格；没有次数概念。

  addToItemBar(itemId) {
    const index = this.itemBar.findIndex((entry) => !entry);
    if (index < 0) return false;
    this.itemBar[index] = itemId;
    return true;
  }

  getItemBarSlot(index) {
    return this.itemBar[index] ?? null;
  }

  removeItemBarSlot(index) {
    const itemId = this.itemBar[index] ?? null;
    if (!itemId) return null;
    this.itemBar[index] = null;
    return itemId;
  }

  hasItemBarSpace() {
    return this.itemBar.some((entry) => !entry);
  }

  // 商店即时类药品：购买后立刻回复，不进入背包。
  healNow(amount) {
    const healed = Math.max(0, Number(amount) || 0);
    this.hp = Math.min(this.maxHp, this.hp + healed);
    return this.hp;
  }

  addMaxRage(amount) {
    this.maxRageBonus += Math.max(0, Number(amount) || 0);
  }

  getEnhanceLevel(equipmentId) {
    return this.enhanceLevels[equipmentId] ?? 0;
  }

  addEnhanceLevel(equipmentId, amount = 1) {
    this.enhanceLevels[equipmentId] = this.getEnhanceLevel(equipmentId) + amount;
  }

  getEnhanceCount(category) {
    return this.enhanceCounts[category] ?? 0;
  }

  addEnhanceCount(category, amount = 1) {
    this.enhanceCounts[category] = this.getEnhanceCount(category) + amount;
  }

  consumeEnhanceCount(category) {
    if (this.getEnhanceCount(category) <= 0) return false;
    this.enhanceCounts[category] -= 1;
    return true;
  }

  toSavedData() {
    return deepClone({
      hp: this.hp,
      maxHp: this.maxHp,
      normalWeapons: this.normalWeapons,
      specialWeapons: this.specialWeapons,
      items: this.items,
      equippedItemIds: this.equippedItemIds,
      itemBar: this.itemBar,
      gold: this.gold,
      skillPoints: this.skillPoints,
      skillLevels: this.skillLevels,
      skillTomes: this.skillTomes,
      ownedWeaponIds: this.ownedWeaponIds,
      enhanceCounts: this.enhanceCounts,
      enhanceLevels: this.enhanceLevels,
      maxRageBonus: this.maxRageBonus,
    });
  }
}

function defaultEnhanceCounts(config) {
  const categories = config.upgrades?.enhancement?.categories ?? [];
  return Object.fromEntries(categories.map((category) => [category.id, category.initialCount ?? 0]));
}

// 新开局默认装上仓库里有存量的前几种药品，避免进战斗后 4.x 全空。
function defaultEquippedItems(config, items, slotCount) {
  const equipped = [];
  for (const item of config.items.items) {
    if (equipped.length >= slotCount) break;
    // 被动道具由引擎自动触发，不进入药品槽。
    if (item.passive) continue;
    if ((items[item.id] ?? 0) > 0) equipped.push(item.id);
  }
  while (equipped.length < slotCount) equipped.push(null);
  return equipped;
}

// 旧存档没有 equippedItemIds 时按剩余存量补默认装备；未知或重复 id 直接丢弃。
function normalizeEquippedItems(saved, config, items, slotCount) {
  const validIds = new Set(
    config.items.items.filter((item) => !item.passive).map((item) => item.id),
  );
  const equipped = [];
  if (Array.isArray(saved)) {
    for (const entry of saved) {
      if (equipped.length >= slotCount) break;
      if (typeof entry !== 'string' || !validIds.has(entry)) continue;
      // 同一药品只允许占用一个槽位。
      equipped.push(equipped.includes(entry) ? null : entry);
    }
  }
  if (equipped.length === 0) return defaultEquippedItems(config, items, slotCount);
  while (equipped.length < slotCount) equipped.push(null);
  return equipped;
}

// 道具栏补空槽；未知或被动道具直接丢弃，同名道具允许各占一格。
function normalizeItemBar(saved, config, slotCount) {
  const validIds = new Set(
    config.items.items.filter((item) => !item.passive).map((item) => item.id),
  );
  const bar = [];
  if (Array.isArray(saved)) {
    for (const entry of saved) {
      if (bar.length >= slotCount) break;
      bar.push(typeof entry === 'string' && validIds.has(entry) ? entry : null);
    }
  }
  while (bar.length < slotCount) bar.push(null);
  return bar;
}
