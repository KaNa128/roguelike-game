// 配置校验：启动即校验必填、类型、枚举与引用完整性。
// 任一致命问题都会抛出带「文件 + 字段路径」的错误，禁止静默兜底。

const WEAPON_CATEGORIES = ['normal', 'special'];
const OP_TYPES = ['normal', 'special'];
const BOSS_OP_TYPES = [...OP_TYPES, 'defend'];
const OWNERS = ['player', 'boss'];
const SCOPES = ['global', 'weapon', 'boss'];
const BREAK_MODES = ['reset', 'ignore'];
const APPLY_TOS = ['patternLastOp', 'patternAllOps'];
const UNLOCK_TYPES = ['none', 'upgradeNode'];
const MAP_NODE_TYPES = ['battle', 'event', 'chest', 'shop', 'boss'];
const EFFECT_KINDS = ['gold', 'hp', 'skillPoint', 'enhanceCount', 'item'];
const SKILL_BRANCHES = ['root', 'red', 'cyan', 'white', 'gold', 'purple'];
// 根节点直接连出的四条主分支；紫色是独立分支，不接根节点。
const ROOT_BRANCHES = ['red', 'cyan', 'white', 'gold'];
const SKILLS_PER_BRANCH = 5;
const ENHANCE_CATEGORIES = ['normalWeapon', 'specialWeapon'];
// 商店列允许的商品类型：weapons 只放武器；items 为道具池，可包含道具与各类服务。
const SHOP_COLUMN_KINDS = {
  weapons: ['weapon'],
  items: ['item', 'enhance', 'skillPoint', 'upgradeSkill', 'respec', 'maxRage', 'refreshVoucher'],
};
// 教程目标白名单（设计文档 §7）：精确名；map.node.<nodeId> 与 battle.key.<键位> 按规则动态放行。
const TUTORIAL_TARGET_NAMES = [
  'home.startButton',
  'hud.root', 'hud.inventory', 'hud.avatar', 'hud.hp', 'hud.rage', 'hud.gold',
  'hud.enhanceNormal', 'hud.enhanceSpecial', 'hud.enhanceItem', 'hud.settings',
  'map.nodeArea', 'event.panel', 'event.choices', 'event.close', 'event.leave',
  'chest.panel', 'chest.open', 'chest.take', 'chest.close',
  'shop.panel', 'shop.buy', 'shop.close',
  'inventory.panel', 'inventory.list', 'inventory.equipment', 'inventory.detail',
  'inventory.combo', 'inventory.stats', 'inventory.close',
  'settings.panel', 'settings.close',
  'skills.panel', 'skills.close',
  'battle.playerCard', 'battle.playerBars', 'battle.playerBuffs', 'battle.playerSequence',
  'battle.intent', 'battle.enemyCard', 'battle.enemyRage', 'battle.badges', 'battle.panel',
  'battle.switch', 'battle.defend', 'battle.undo', 'battle.submit', 'battle.combo',
];
const TUTORIAL_PANEL_KEYS = ['1.1', '1.2', '2.1', '2.2', '3.1', '3.2', '4.1', '4.2'];
const TUTORIAL_SCENES = ['map', 'battle'];
const TUTORIAL_PLACEMENTS = ['top', 'bottom', 'left', 'right', 'center'];
// 教程推进可用的事件名集合（设计文档 §8 事件契约）。
const TUTORIAL_EVENTS = [
  'tutorial.started', 'tutorial.next', 'tutorial.skip', 'scene.entered',
  'event.opened', 'event.resolved', 'event.closed',
  'chest.entered', 'chest.opened', 'chest.closed',
  'shop.entered', 'shop.bought', 'shop.closed',
  'inventory.opened', 'inventory.closed',
  'settings.opened', 'settings.closed',
  'skills.opened', 'skills.closed',
  'battle.entered', 'battle.commandAdded', 'battle.switchResolved',
  'battle.turnStarted', 'battle.settlementCompleted', 'tutorial.finished',
];

// 判定教程目标名是否合法：白名单精确名 + map.node.start / map.node.<固定图节点id> / battle.key.<面板键位>。
function isTutorialTargetAllowed(target, nodeIds) {
  if (TUTORIAL_TARGET_NAMES.includes(target)) return true;
  if (target === 'map.node.start') return true;
  if (target.startsWith('map.node.')) return nodeIds.has(target.slice('map.node.'.length));
  if (target.startsWith('battle.key.')) return TUTORIAL_PANEL_KEYS.includes(target.slice('battle.key.'.length));
  return false;
}

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isNumber(value) {
  return typeof value === 'number' && Number.isFinite(value);
}

function isInteger(value) {
  return Number.isInteger(value);
}

function isNonEmptyString(value) {
  return typeof value === 'string' && value.length > 0;
}

function hasOneDecimal(value) {
  return Math.abs(value * 10 - Math.round(value * 10)) < 1e-9;
}

class ConfigValidator {
  constructor(config) {
    this.config = config;
    this.errors = [];
    this.warnings = [];
    this.weaponsById = new Map();
    this.attacksById = new Map();
    this.bossesById = new Map();
    this.itemsById = new Map();
    this.combosById = new Map();
    this.effectIds = new Set();
    this.enhanceCategoryIds = new Set();
  }

  fail(path, message) {
    this.errors.push(`${path}: ${message}`);
  }

  check(condition, path, message) {
    if (!condition) this.fail(path, message);
    return condition;
  }

  validateFile(root, path) {
    this.check(isPlainObject(root), path, '必须是对象');
    if (!isPlainObject(root)) return false;
    this.check(isInteger(root.schemaVersion), `${path}.schemaVersion`, '必须是整数');
    return true;
  }

  validate() {
    if (!isPlainObject(this.config)) {
      throw new Error('配置校验失败：配置根节点必须是对象');
    }

    this.validateWeapons();
    this.validateEffects();
    this.validateCombos();
    this.validateBosses();
    this.validateItems();
    this.validateUpgrades();
    this.validateMap();
    this.validateEvents();
    this.validateChests();
    this.validateShop();
    this.validateSkills();
    this.validateScenes();
    this.validateUi();
    this.validateTutorial();
    this.validateBattleConfig();

    if (this.errors.length > 0) {
      const detail = this.errors.map((line) => `  - ${line}`).join('\n');
      const error = new Error(`配置校验失败（${this.errors.length} 处）：\n${detail}`);
      error.validationErrors = this.errors;
      throw error;
    }
    return this.warnings;
  }

  validateWeapons() {
    const root = this.config.weapons;
    if (!this.validateFile(root, 'weapons.json')) return;
    if (!this.check(Array.isArray(root.weapons), 'weapons.json.weapons', '必须是数组')) return;

    root.weapons.forEach((weapon, index) => {
      const path = `weapons.json.weapons[${index}]`;
      if (!isPlainObject(weapon)) {
        this.fail(path, '必须是对象');
        return;
      }
      this.check(isNonEmptyString(weapon.id), `${path}.id`, '必填非空字符串');
      this.check(isNonEmptyString(weapon.name), `${path}.name`, '必填非空字符串');
      this.check(WEAPON_CATEGORIES.includes(weapon.category), `${path}.category`, `必须是 ${WEAPON_CATEGORIES.join(' / ')}`);

      if (isNonEmptyString(weapon.id)) {
        if (this.weaponsById.has(weapon.id)) {
          this.fail(`${path}.id`, `武器 id 重复：${weapon.id}`);
        }
        this.weaponsById.set(weapon.id, weapon);
      }

      if (weapon.enabled !== undefined) {
        this.check(typeof weapon.enabled === 'boolean', `${path}.enabled`, '必须是布尔值');
      }

      if (this.check(isPlainObject(weapon.art), `${path}.art`, '必须是对象')) {
        ['idle', 'attack', 'hurt'].forEach((key) => {
          this.check(isNonEmptyString(weapon.art[key]), `${path}.art.${key}`, '必须是资源路径字符串');
        });
      }

      if (!this.check(isPlainObject(weapon.attacks), `${path}.attacks`, '必须是对象')) return;

      if (weapon.category === 'normal') {
        this.check(isPlainObject(weapon.attacks.normal), `${path}.attacks.normal`, '普通武器必须包含普攻');
        this.check(isPlainObject(weapon.attacks.special), `${path}.attacks.special`, '普通武器必须包含特殊攻击');
      } else if (weapon.category === 'special') {
        this.check(isPlainObject(weapon.attacks.normal), `${path}.attacks.normal`, '特殊武器必须包含普攻');
        this.check(!weapon.attacks.special, `${path}.attacks.special`, '特殊武器不允许包含特殊攻击');
      }

      for (const key of Object.keys(weapon.attacks)) {
        if (!OP_TYPES.includes(key)) {
          this.fail(`${path}.attacks.${key}`, '攻击键只能是 normal / special');
          continue;
        }
        this.validateAttack(weapon.attacks[key], `${path}.attacks.${key}`, key);
      }

      if (weapon.comboIds !== undefined) {
        if (this.check(Array.isArray(weapon.comboIds), `${path}.comboIds`, '必须是数组')) {
          weapon.comboIds.forEach((comboId, comboIndex) => {
            if (!isNonEmptyString(comboId)) {
              this.fail(`${path}.comboIds[${comboIndex}]`, '必须是非空字符串');
            }
          });
        }
      }
    });

    // attack id 在全部武器间唯一
    const seenAttackIds = new Set();
    root.weapons.forEach((weapon, weaponIndex) => {
      if (!isPlainObject(weapon.attacks)) return;
      for (const key of Object.keys(weapon.attacks)) {
        const attack = weapon.attacks[key];
        if (!isPlainObject(attack) || !isNonEmptyString(attack.id)) continue;
        if (seenAttackIds.has(attack.id)) {
          this.fail(`weapons.json.weapons[${weaponIndex}].attacks.${key}.id`, `攻击 id 重复：${attack.id}`);
        }
        seenAttackIds.add(attack.id);
      }
    });
  }

  validateAttack(attack, path, expectedOpType) {
    if (!this.check(isPlainObject(attack), path, '必须是对象')) return;
    this.check(isNonEmptyString(attack.id), `${path}.id`, '必填非空字符串');
    this.check(isNonEmptyString(attack.name), `${path}.name`, '必填非空字符串');
    this.check(attack.opType === expectedOpType, `${path}.opType`, `必须与所在键一致（${expectedOpType}）`);
    this.check(isNumber(attack.rageCost) && attack.rageCost >= 0, `${path}.rageCost`, '必须 ≥ 0 的数字');
    this.check(isNumber(attack.damage) && attack.damage >= 0, `${path}.damage`, '必须 ≥ 0 的数字');
    this.check(isNumber(attack.bossRageCut) && attack.bossRageCut >= 0, `${path}.bossRageCut`, '必须 ≥ 0 的数字');
    this.check(isNonEmptyString(attack.anim), `${path}.anim`, '必填非空字符串');
    this.check(isInteger(attack.animDurationMs) && attack.animDurationMs > 0, `${path}.animDurationMs`, '必须是正整数');
    if (attack.hitAtMs !== undefined) {
      this.check(isInteger(attack.hitAtMs) && attack.hitAtMs >= 0, `${path}.hitAtMs`, '必须是非负整数');
    }
    [attack.rageCost, attack.damage, attack.bossRageCut].forEach((value, index) => {
      if (isNumber(value)) {
        this.check(hasOneDecimal(value), `${path}.${['rageCost', 'damage', 'bossRageCut'][index]}`, '最多 1 位小数');
      }
    });
    if (attack.effects !== undefined) {
      if (this.check(Array.isArray(attack.effects), `${path}.effects`, '必须是数组')) {
        attack.effects.forEach((effectId, index) => {
          this.check(isNonEmptyString(effectId), `${path}.effects[${index}]`, '必须是非空字符串');
        });
      }
    }
  }

  validateEffects() {
    const root = this.config.effects;
    if (!this.validateFile(root, 'effects.json')) return;
    if (!this.check(Array.isArray(root.effects), 'effects.json.effects', '必须是数组')) return;

    root.effects.forEach((effect, index) => {
      const path = `effects.json.effects[${index}]`;
      if (!isPlainObject(effect)) {
        this.fail(path, '必须是对象');
        return;
      }
      if (!this.check(isNonEmptyString(effect.id), `${path}.id`, '必填非空字符串')) return;
      if (this.effectIds.has(effect.id)) {
        this.fail(`${path}.id`, `effect id 重复：${effect.id}`);
      }
      this.effectIds.add(effect.id);
    });
  }

  validateCombos() {
    const root = this.config.combos;
    if (!this.validateFile(root, 'combos.json')) return;
    if (!this.check(Array.isArray(root.combos), 'combos.json.combos', '必须是数组')) return;

    root.combos.forEach((combo, index) => {
      const path = `combos.json.combos[${index}]`;
      if (!isPlainObject(combo)) {
        this.fail(path, '必须是对象');
        return;
      }
      if (!this.check(isNonEmptyString(combo.id), `${path}.id`, '必填非空字符串')) return;
      if (this.combosById.has(combo.id)) {
        this.fail(`${path}.id`, `连招 id 重复：${combo.id}`);
      }
      this.combosById.set(combo.id, combo);

      this.check(isNonEmptyString(combo.name), `${path}.name`, '必填非空字符串');
      this.check(OWNERS.includes(combo.owner), `${path}.owner`, `必须是 ${OWNERS.join(' / ')}`);
      this.check(SCOPES.includes(combo.scope), `${path}.scope`, `必须是 ${SCOPES.join(' / ')}`);
      if (combo.scope === 'weapon') {
        this.check(isNonEmptyString(combo.weaponId), `${path}.weaponId`, 'scope=weapon 时必须填写');
      }
      if (combo.scope === 'boss') {
        this.check(isNonEmptyString(combo.bossId), `${path}.bossId`, 'scope=boss 时必须填写');
      }

      if (this.check(Array.isArray(combo.pattern) && combo.pattern.length > 0, `${path}.pattern`, '必须是非空数组')) {
        combo.pattern.forEach((token, tokenIndex) => {
          this.check(isNonEmptyString(token), `${path}.pattern[${tokenIndex}]`, '必须是非空字符串');
        });
      }

      if (combo.patternWeapons !== undefined) {
        if (this.check(Array.isArray(combo.patternWeapons), `${path}.patternWeapons`, '必须是数组')) {
          this.check(
            combo.patternWeapons.length === (combo.pattern?.length ?? 0),
            `${path}.patternWeapons`,
            '长度必须与 pattern 一致',
          );
          combo.patternWeapons.forEach((weaponId, weaponIndex) => {
            this.check(
              weaponId === null || isNonEmptyString(weaponId),
              `${path}.patternWeapons[${weaponIndex}]`,
              '必须是 null 或非空字符串',
            );
          });
        }
      }

      if (this.check(isPlainObject(combo.match), `${path}.match`, '必须是对象')) {
        this.check(typeof combo.match.consecutive === 'boolean', `${path}.match.consecutive`, '必须是布尔值');
        if (this.check(Array.isArray(combo.match.interruptOn), `${path}.match.interruptOn`, '必须是数组')) {
          combo.match.interruptOn.forEach((token, tokenIndex) => {
            this.check(isNonEmptyString(token), `${path}.match.interruptOn[${tokenIndex}]`, '必须是非空字符串');
          });
        }
        this.check(BREAK_MODES.includes(combo.match.breakMode), `${path}.match.breakMode`, `必须是 ${BREAK_MODES.join(' / ')}`);
      }

      if (this.check(isPlainObject(combo.bonus), `${path}.bonus`, '必须是对象')) {
        this.check(isNumber(combo.bonus.damageMultiplier) && combo.bonus.damageMultiplier >= 1, `${path}.bonus.damageMultiplier`, '必须 ≥ 1 的数字');
        this.check(isNumber(combo.bonus.extraBossRageCut) && combo.bonus.extraBossRageCut >= 0, `${path}.bonus.extraBossRageCut`, '必须 ≥ 0 的数字');
      }

      this.check(APPLY_TOS.includes(combo.applyTo), `${path}.applyTo`, `必须是 ${APPLY_TOS.join(' / ')}`);

      if (this.check(isPlainObject(combo.unlock), `${path}.unlock`, '必须是对象')) {
        this.check(UNLOCK_TYPES.includes(combo.unlock.type), `${path}.unlock.type`, `必须是 ${UNLOCK_TYPES.join(' / ')}`);
        if (combo.unlock.type === 'upgradeNode') {
          this.check(isNonEmptyString(combo.unlock.id), `${path}.unlock.id`, 'upgradeNode 时必须填写节点 id');
        }
      }
    });
  }

  validateBosses() {
    const root = this.config.bosses;
    if (!this.validateFile(root, 'bosses.json')) return;
    if (!this.check(Array.isArray(root.bosses), 'bosses.json.bosses', '必须是数组')) return;

    root.bosses.forEach((boss, index) => {
      const path = `bosses.json.bosses[${index}]`;
      if (!isPlainObject(boss)) {
        this.fail(path, '必须是对象');
        return;
      }
      if (!this.check(isNonEmptyString(boss.id), `${path}.id`, '必填非空字符串')) return;
      if (this.bossesById.has(boss.id)) {
        this.fail(`${path}.id`, `Boss id 重复：${boss.id}`);
      }
      this.bossesById.set(boss.id, boss);

      this.check(isNonEmptyString(boss.name), `${path}.name`, '必填非空字符串');
      this.check(['minion', 'boss'].includes(boss.role), `${path}.role`, '必须是 minion / boss');
      if (boss.tutorialOnly !== undefined) {
        this.check(typeof boss.tutorialOnly === 'boolean', `${path}.tutorialOnly`, '必须是布尔值');
      }
      this.check(isNumber(boss.maxHp) && boss.maxHp > 0, `${path}.maxHp`, '必须是正数');
      this.check(isNumber(boss.maxRage) && boss.maxRage > 0, `${path}.maxRage`, '必须是正数');
      this.check(isNumber(boss.maxBlock) && boss.maxBlock >= 0, `${path}.maxBlock`, '必须 ≥ 0 的数字');

      if (this.check(isPlainObject(boss.art), `${path}.art`, '必须是对象')) {
        ['idle', 'attack', 'hurt', 'break'].forEach((key) => {
          this.check(isNonEmptyString(boss.art[key]), `${path}.art.${key}`, '必须是资源路径字符串');
        });
      }

      if (this.check(isPlainObject(boss.scaling), `${path}.scaling`, '必须是对象')) {
        ['hpPerFloor', 'damagePerFloor', 'ragePerFloor'].forEach((key) => {
          this.check(isNumber(boss.scaling[key]) && boss.scaling[key] >= 0, `${path}.scaling.${key}`, '必须 ≥ 0 的数字');
        });
      }

      const actionIds = new Set();
      if (this.check(Array.isArray(boss.actions) && boss.actions.length > 0, `${path}.actions`, '必须是非空数组')) {
        boss.actions.forEach((action, actionIndex) => {
          const actionPath = `${path}.actions[${actionIndex}]`;
          if (!isPlainObject(action)) {
            this.fail(actionPath, '必须是对象');
            return;
          }
          if (!this.check(isNonEmptyString(action.id), `${actionPath}.id`, '必填非空字符串')) return;
          if (actionIds.has(action.id)) {
            this.fail(`${actionPath}.id`, `同一 Boss 内 action id 重复：${action.id}`);
          }
          actionIds.add(action.id);

          this.check(isNonEmptyString(action.name), `${actionPath}.name`, '必填非空字符串');
          this.check(BOSS_OP_TYPES.includes(action.opType), `${actionPath}.opType`, `必须是 ${BOSS_OP_TYPES.join(' / ')}`);
          this.check(isNumber(action.damage) && action.damage >= 0, `${actionPath}.damage`, '必须 ≥ 0 的数字');
          this.check(isNumber(action.playerRageCut) && action.playerRageCut >= 0, `${actionPath}.playerRageCut`, '必须 ≥ 0 的数字');
          if (action.opType === 'defend') {
            this.check(isNumber(action.blockGain) && action.blockGain >= 0, `${actionPath}.blockGain`, '格挡动作必须提供 ≥ 0 的 blockGain');
          }
          this.check(isNonEmptyString(action.anim), `${actionPath}.anim`, '必填非空字符串');
          this.check(isInteger(action.animDurationMs) && action.animDurationMs > 0, `${actionPath}.animDurationMs`, '必须是正整数');
          if (action.effects !== undefined) {
            if (this.check(Array.isArray(action.effects), `${actionPath}.effects`, '必须是数组')) {
              action.effects.forEach((effectId, effectIndex) => {
                this.check(isNonEmptyString(effectId), `${actionPath}.effects[${effectIndex}]`, '必须是非空字符串');
              });
            }
          }
        });
      }

      if (!this.check(Array.isArray(boss.phases) && boss.phases.length > 0, `${path}.phases`, '必须是非空数组')) return;

      const ranges = [];
      boss.phases.forEach((phase, phaseIndex) => {
        const phasePath = `${path}.phases[${phaseIndex}]`;
        if (!isPlainObject(phase)) {
          this.fail(phasePath, '必须是对象');
          return;
        }
        this.check(isNonEmptyString(phase.id), `${phasePath}.id`, '必填非空字符串');

        if (this.check(isPlainObject(phase.hpRange), `${phasePath}.hpRange`, '必须是对象')) {
          const { min, max } = phase.hpRange;
          this.check(isInteger(min) && isInteger(max) && min >= 0 && min <= max, `${phasePath}.hpRange`, '必须是 0 ≤ min ≤ max 的整数');
          if (isInteger(min) && isInteger(max)) ranges.push({ min, max, path: phasePath });
        }

        if (this.check(isPlainObject(phase.opsPerTurn), `${phasePath}.opsPerTurn`, '必须是对象')) {
          const { min, max } = phase.opsPerTurn;
          this.check(isInteger(min) && isInteger(max) && min >= 1 && min <= max && max <= 5, `${phasePath}.opsPerTurn`, '必须是 1 ≤ min ≤ max ≤ 5');
        }

        if (this.check(Array.isArray(phase.actionWeights) && phase.actionWeights.length > 0, `${phasePath}.actionWeights`, '必须是非空数组')) {
          phase.actionWeights.forEach((weightItem, weightIndex) => {
            const weightPath = `${phasePath}.actionWeights[${weightIndex}]`;
            if (!isPlainObject(weightItem)) {
              this.fail(weightPath, '必须是对象');
              return;
            }
            this.check(isNonEmptyString(weightItem.actionId), `${weightPath}.actionId`, '必填非空字符串');
            this.check(isInteger(weightItem.weight) && weightItem.weight >= 0, `${weightPath}.weight`, '必须是非负整数');
            if (isNonEmptyString(weightItem.actionId) && !actionIds.has(weightItem.actionId)) {
              this.fail(`${weightPath}.actionId`, `引用了不存在的 Boss 行为：${weightItem.actionId}`);
            }
          });
        }

        if (phase.comboIds !== undefined) {
          if (this.check(Array.isArray(phase.comboIds), `${phasePath}.comboIds`, '必须是数组')) {
            phase.comboIds.forEach((comboId, comboIndex) => {
              this.check(isNonEmptyString(comboId), `${phasePath}.comboIds[${comboIndex}]`, '必须是非空字符串');
            });
          }
        }
      });

      // 阶段区间必须互不重叠且完整覆盖 [0, maxHp]
      ranges.sort((a, b) => a.min - b.min);
      if (ranges.length > 0 && isNumber(boss.maxHp)) {
        this.check(ranges[0].min === 0, `${ranges[0].path}.hpRange.min`, '阶段必须覆盖 0');
        this.check(ranges[ranges.length - 1].max === boss.maxHp, `${ranges[ranges.length - 1].path}.hpRange.max`, `阶段必须覆盖 maxHp（${boss.maxHp}）`);
        for (let i = 1; i < ranges.length; i += 1) {
          this.check(ranges[i].min === ranges[i - 1].max + 1, `${ranges[i].path}.hpRange.min`, `阶段区间不连续或重叠（上一段结束于 ${ranges[i - 1].max}）`);
        }
      }
    });
  }

  validateItems() {
    const root = this.config.items;
    if (!this.validateFile(root, 'items.json')) return;
    if (!this.check(Array.isArray(root.items), 'items.json.items', '必须是数组')) return;

    root.items.forEach((item, index) => {
      const path = `items.json.items[${index}]`;
      if (!isPlainObject(item)) {
        this.fail(path, '必须是对象');
        return;
      }
      if (!this.check(isNonEmptyString(item.id), `${path}.id`, '必填非空字符串')) return;
      if (this.itemsById.has(item.id)) {
        this.fail(`${path}.id`, `物品 id 重复：${item.id}`);
      }
      this.itemsById.set(item.id, item);

      this.check(isNonEmptyString(item.name), `${path}.name`, '必填非空字符串');
      // 三个图标路径分别服务战斗 / HUD、背包与商店，缺任何一个都会让对应界面退回文字。
      ['icon', 'inventoryIcon', 'shopIcon'].forEach((field) => {
        this.check(
          isNonEmptyString(item[field]) && item[field].startsWith('assets/icons/'),
          `${path}.${field}`,
          '必须是非空字符串且位于 assets/icons/ 下',
        );
      });
      this.check(isNumber(item.heal) && item.heal >= 0, `${path}.heal`, '必须 ≥ 0 的数字');
      this.check(isInteger(item.usesPerBattle) && item.usesPerBattle >= 1, `${path}.usesPerBattle`, '必须 ≥ 1 的整数');
      this.check(isInteger(item.animDurationMs) && item.animDurationMs > 0, `${path}.animDurationMs`, '必须是正整数');
      if (item.initialCount !== undefined) {
        this.check(isInteger(item.initialCount) && item.initialCount >= 0, `${path}.initialCount`, '必须是 ≥ 0 的整数');
      }
      if (item.passive !== undefined) {
        this.check(typeof item.passive === 'boolean', `${path}.passive`, '必须是布尔值');
      }
      if (item.reviveOnDeath !== undefined) {
        this.check(typeof item.reviveOnDeath === 'boolean', `${path}.reviveOnDeath`, '必须是布尔值');
      }
      if (item.enemyRageCut !== undefined) {
        this.check(isNumber(item.enemyRageCut) && item.enemyRageCut >= 0, `${path}.enemyRageCut`, '必须 ≥ 0 的数字');
      }
      if (item.battleEffects !== undefined) {
        if (this.check(Array.isArray(item.battleEffects), `${path}.battleEffects`, '必须是数组')) {
          const kinds = new Set([
            'comboDamage',
            'damageTaken',
            'bossRageCut',
            'enemyDamageTaken',
            'rageCostReduction',
            'turnStartHeal',
            'turnStartBlock',
          ]);
          item.battleEffects.forEach((effect, effectIndex) => {
            const effectPath = `${path}.battleEffects[${effectIndex}]`;
            if (!isPlainObject(effect)) {
              this.fail(effectPath, '必须是对象');
              return;
            }
            this.check(kinds.has(effect.kind), `${effectPath}.kind`, `不支持的战斗效果：${effect.kind}`);
            this.check(isNumber(effect.value), `${effectPath}.value`, '必须是数字');
            if (effect.duration !== undefined) {
              this.check(
                effect.duration === 'turn' || effect.duration === 'battle',
                `${effectPath}.duration`,
                '只能是 turn / battle',
              );
            }
            if (effect.durationTurns !== undefined) {
              this.check(
                isInteger(effect.durationTurns) && effect.durationTurns >= 1,
                `${effectPath}.durationTurns`,
                '必须是 ≥ 1 的整数',
              );
            }
          });
        }
      }
    });
  }

  validateScenes() {
    const root = this.config.scenes;
    if (!this.validateFile(root, 'scenes.json')) return;

    if (root.transition !== undefined && this.check(isPlainObject(root.transition), 'scenes.json.transition', '必须是对象')) {
      this.check(
        isInteger(root.transition.durationMs) && root.transition.durationMs >= 0,
        'scenes.json.transition.durationMs',
        '必须是非负整数',
      );
    }

    if (!this.check(Array.isArray(root.scenes) && root.scenes.length > 0, 'scenes.json.scenes', '必须是非空数组')) return;

    const ids = new Set();
    root.scenes.forEach((scene, index) => {
      const path = `scenes.json.scenes[${index}]`;
      if (!isPlainObject(scene)) {
        this.fail(path, '必须是对象');
        return;
      }
      if (!this.check(isNonEmptyString(scene.id), `${path}.id`, '必填非空字符串')) return;
      if (ids.has(scene.id)) this.fail(`${path}.id`, `场景 id 重复：${scene.id}`);
      ids.add(scene.id);

      this.check(isNonEmptyString(scene.title), `${path}.title`, '必填非空字符串');
      if (this.check(isNonEmptyString(scene.background), `${path}.background`, '必填非空字符串')) {
        this.check(
          scene.background.startsWith('assets/backgrounds/'),
          `${path}.background`,
          '必须是 assets/backgrounds/ 下的相对路径',
        );
      }
    });
  }

  validateUi() {
    const root = this.config.ui;
    if (!this.validateFile(root, 'ui.json')) return;
    this.check(isPlainObject(root.texts), 'ui.json.texts', '必须是对象');
    if (isPlainObject(root.texts)) {
      this.check(Object.keys(root.texts).length > 0, 'ui.json.texts', '不能为空');
    }
  }

  // 新手教程契约：入口、固定 MapGraph、步骤脚本与跨文件引用（tutorial_dummy / tutorial_intro）。
  validateTutorial() {
    const root = this.config.tutorial;
    if (!this.validateFile(root, 'tutorial.json')) return;
    if (!this.check(
      Array.isArray(root.tutorials) && root.tutorials.length === 1,
      'tutorial.json.tutorials',
      '必须恰好包含 1 个教程',
    )) return;

    const tutorial = root.tutorials[0];
    const path = 'tutorial.json.tutorials[0]';
    if (!isPlainObject(tutorial)) {
      this.fail(path, '必须是对象');
      return;
    }
    this.check(isNonEmptyString(tutorial.id), `${path}.id`, '必填非空字符串');
    this.check(tutorial.enabled === true, `${path}.enabled`, '当前版本教程必须启用');
    this.check(isInteger(tutorial.version) && tutorial.version >= 1, `${path}.version`, '必须是 ≥ 1 的整数');

    if (this.check(isPlainObject(tutorial.entry), `${path}.entry`, '必须是对象')) {
      this.check(typeof tutorial.entry.promptOnNewRun === 'boolean', `${path}.entry.promptOnNewRun`, '必须是布尔值');
      ['titleKey', 'yesKey', 'noKey'].forEach((key) => {
        this.check(isNonEmptyString(tutorial.entry[key]), `${path}.entry.${key}`, '必填非空字符串');
      });
    }

    const nodeIds = this.validateTutorialMap(tutorial, path);

    // 教程商店独立价格：与 shop.json 正式价格解耦，供教程演示统一标成 0。
    if (tutorial.shopPrices !== undefined) {
      if (this.check(isPlainObject(tutorial.shopPrices), `${path}.shopPrices`, '必须是对象')) {
        this.check(
          isNumber(tutorial.shopPrices.price) && tutorial.shopPrices.price >= 0,
          `${path}.shopPrices.price`,
          '必须是 ≥ 0 的数字',
        );
        this.check(
          isInteger(tutorial.shopPrices.refreshCost) && tutorial.shopPrices.refreshCost >= 0,
          `${path}.shopPrices.refreshCost`,
          '必须是 ≥ 0 的整数',
        );
      }
    }

    if (this.check(isNonEmptyString(tutorial.startEventId), `${path}.startEventId`, '必填非空字符串')) {
      const events = this.config.events?.events ?? [];
      const startEvent = events.find((event) => isPlainObject(event) && event.id === tutorial.startEventId);
      if (this.check(Boolean(startEvent), `${path}.startEventId`, `引用了不存在的事件：${tutorial.startEventId}`)) {
        this.check(
          Array.isArray(startEvent.choices) && startEvent.choices.length === 3,
          `${path}.startEventId`,
          '教程起点事件的选项必须恰好 3 个',
        );
      }
    }

    if (this.check(isNonEmptyString(tutorial.battleNodeId), `${path}.battleNodeId`, '必填非空字符串')) {
      const battleNode = (tutorial.map?.nodes ?? []).find((node) => isPlainObject(node) && node.id === tutorial.battleNodeId);
      if (this.check(Boolean(battleNode), `${path}.battleNodeId`, `引用了不存在的节点：${tutorial.battleNodeId}`)) {
        this.check(battleNode.type === 'battle', `${path}.battleNodeId`, '必须指向 type=battle 的节点');
        this.check(isNonEmptyString(battleNode.bossId), `${path}.battleNodeId`, '教学战斗节点必须配置 bossId');
      }
    }

    // 教学敌人：必须存在、不进随机池，且血量严格低于其它全部小兵，保证一次结算即可完成教学。
    const dummy = (this.config.bosses?.bosses ?? []).find((boss) => isPlainObject(boss) && boss.id === 'tutorial_dummy');
    if (this.check(Boolean(dummy), 'bosses.json.bosses', '缺少 tutorial_dummy（教学战斗敌人）')) {
      this.check(dummy.role === 'minion', 'bosses.json.tutorial_dummy.role', '必须是 minion');
      this.check(dummy.tutorialOnly === true, 'bosses.json.tutorial_dummy.tutorialOnly', '必须为 true');
      const otherMinionHp = (this.config.bosses.bosses ?? [])
        .filter((boss) => isPlainObject(boss) && boss.role === 'minion' && boss.id !== 'tutorial_dummy')
        .map((boss) => boss.maxHp)
        .filter(isNumber);
      if (otherMinionHp.length > 0 && isNumber(dummy.maxHp)) {
        this.check(
          dummy.maxHp < Math.min(...otherMinionHp),
          'bosses.json.tutorial_dummy.maxHp',
          '必须严格低于其它全部小兵的血量',
        );
      }
    }

    if (!this.check(Array.isArray(tutorial.steps) && tutorial.steps.length > 0, `${path}.steps`, '必须是非空数组')) return;

    const texts = this.config.ui?.texts ?? {};
    const stepIds = new Set();
    tutorial.steps.forEach((step, index) => {
      const stepPath = `${path}.steps[${index}]`;
      if (!isPlainObject(step)) {
        this.fail(stepPath, '必须是对象');
        return;
      }
      if (!this.check(isNonEmptyString(step.id), `${stepPath}.id`, '必填非空字符串')) return;
      if (stepIds.has(step.id)) this.fail(`${stepPath}.id`, `步骤 id 重复：${step.id}`);
      stepIds.add(step.id);

      this.check(TUTORIAL_SCENES.includes(step.scene), `${stepPath}.scene`, `必须是 ${TUTORIAL_SCENES.join(' / ')}`);
      this.check(TUTORIAL_PLACEMENTS.includes(step.placement), `${stepPath}.placement`, `必须是 ${TUTORIAL_PLACEMENTS.join(' / ')}`);
      this.check(typeof step.allowTargetClick === 'boolean', `${stepPath}.allowTargetClick`, '必须是布尔值');
      if (isNonEmptyString(step.textKey)) {
        if (!Object.prototype.hasOwnProperty.call(texts, step.textKey)) {
          this.fail(`${stepPath}.textKey`, `引用了不存在的文案键：${step.textKey}`);
        }
      } else {
        this.fail(`${stepPath}.textKey`, '必填非空字符串');
      }

      if (this.check(Array.isArray(step.targets), `${stepPath}.targets`, '必须是数组')) {
        step.targets.forEach((target, targetIndex) => {
          const targetPath = `${stepPath}.targets[${targetIndex}]`;
          if (!this.check(isNonEmptyString(target), targetPath, '必须是非空字符串')) return;
          if (!isTutorialTargetAllowed(target, nodeIds)) {
            this.fail(targetPath, `不在教程目标白名单内：${target}`);
          }
        });
      }

      if (this.check(isPlainObject(step.advanceOn), `${stepPath}.advanceOn`, '必须是对象')) {
        this.check(
          TUTORIAL_EVENTS.includes(step.advanceOn.event),
          `${stepPath}.advanceOn.event`,
          `必须是事件契约中的事件名，实际为 ${step.advanceOn.event}`,
        );
      }
    });
  }

  // 校验教程固定 MapGraph 与 MapGenerator 输出结构一致，返回节点 id 集合供 targets 校验。
  validateTutorialMap(tutorial, path) {
    const map = tutorial.map;
    if (!this.check(isPlainObject(map), `${path}.map`, '必须是对象')) return new Set();
    this.check(isInteger(map.floor), `${path}.map.floor`, '必须是整数');
    this.check(isInteger(map.seed), `${path}.map.seed`, '必须是整数');
    const rowsOk = this.check(Array.isArray(map.rows) && map.rows.length > 0, `${path}.map.rows`, '必须是非空数组');
    const nodesOk = this.check(Array.isArray(map.nodes) && map.nodes.length > 0, `${path}.map.nodes`, '必须是非空数组');
    if (!rowsOk || !nodesOk) return new Set();

    const nodeIds = new Set();
    map.nodes.forEach((node, index) => {
      const nodePath = `${path}.map.nodes[${index}]`;
      if (!isPlainObject(node)) {
        this.fail(nodePath, '必须是对象');
        return;
      }
      if (isNonEmptyString(node.id)) {
        if (nodeIds.has(node.id)) this.fail(`${nodePath}.id`, `节点 id 重复：${node.id}`);
        nodeIds.add(node.id);
      } else {
        this.fail(`${nodePath}.id`, '必填非空字符串');
      }
      this.check(isInteger(node.row) && node.row >= 0, `${nodePath}.row`, '必须是 ≥ 0 的整数');
      this.check(isInteger(node.col) && node.col >= 0, `${nodePath}.col`, '必须是 ≥ 0 的整数');
      this.check(MAP_NODE_TYPES.includes(node.type), `${nodePath}.type`, `必须是 ${MAP_NODE_TYPES.join(' / ')}`);

      if (this.check(Array.isArray(node.nextIds), `${nodePath}.nextIds`, '必须是数组')) {
        node.nextIds.forEach((nextId, nextIndex) => {
          const nextPath = `${nodePath}.nextIds[${nextIndex}]`;
          if (!this.check(isNonEmptyString(nextId), nextPath, '必须是非空字符串')) return;
          if (!nodeIds.has(nextId) && !map.nodes.some((item) => isPlainObject(item) && item.id === nextId)) {
            this.fail(nextPath, `引用了不存在的节点：${nextId}`);
          }
        });
      }

      if (node.type === 'battle') {
        this.check(isInteger(node.enemies) && node.enemies >= 1, `${nodePath}.enemies`, '战斗节点必须配置 ≥ 1 的整数 enemies');
        if (this.check(isNonEmptyString(node.bossId), `${nodePath}.bossId`, '战斗节点必须配置 bossId')) {
          if (!this.bossesById.has(node.bossId)) {
            this.fail(`${nodePath}.bossId`, `引用了不存在的敌人：${node.bossId}`);
          }
        }
      }
    });

    // rows 与 nodes 必须一一对应：每个 id 存在且 row/col 与网格位置一致，节点不重不漏。
    map.rows.forEach((rowIds, rowIndex) => {
      const rowPath = `${path}.map.rows[${rowIndex}]`;
      if (!this.check(Array.isArray(rowIds) && rowIds.length > 0, rowPath, '必须是非空数组')) return;
      rowIds.forEach((nodeId, colIndex) => {
        const node = map.nodes.find((item) => isPlainObject(item) && item.id === nodeId);
        if (!this.check(Boolean(node), `${rowPath}[${colIndex}]`, `引用了不存在的节点：${nodeId}`)) return;
        this.check(
          node.row === rowIndex && node.col === colIndex,
          `${rowPath}[${colIndex}]`,
          `与节点 row/col（${node.row}, ${node.col}）不一致`,
        );
      });
    });
    const flatIds = map.rows.filter(Array.isArray).flat();
    this.check(
      flatIds.length === nodeIds.size,
      `${path}.map.rows`,
      'rows 必须恰好包含全部节点一次',
    );

    return nodeIds;
  }

  validateEffect(effect, path) {
    if (!isPlainObject(effect)) {
      this.fail(path, '必须是对象');
      return;
    }
    if (!this.check(EFFECT_KINDS.includes(effect.kind), `${path}.kind`, `必须是 ${EFFECT_KINDS.join(' / ')}`)) {
      return;
    }
    // gold 允许用 min / max / step 区间代替固定 value，运行时按注入 Rng 抽取。
    if (effect.kind === 'gold' && effect.min !== undefined) {
      this.check(isInteger(effect.min) && effect.min >= 0, `${path}.min`, '必须是 ≥ 0 的整数');
      this.check(
        isInteger(effect.max) && isInteger(effect.min) && effect.max >= effect.min,
        `${path}.max`,
        '必须是 ≥ min 的整数',
      );
      this.check(isInteger(effect.step) && effect.step >= 1, `${path}.step`, '必须是 ≥ 1 的整数');
      this.check(effect.value === undefined, `${path}.value`, '区间金币效果不要再写固定 value');
    } else {
      this.check(isInteger(effect.value), `${path}.value`, '必须是整数');
    }

    if (effect.kind === 'item') {
      if (this.check(isNonEmptyString(effect.itemId), `${path}.itemId`, 'item 效果必须提供 itemId')) {
        if (!this.itemsById.has(effect.itemId)) {
          this.fail(`${path}.itemId`, `引用了不存在的物品：${effect.itemId}`);
        }
      }
    }
    if (effect.kind === 'enhanceCount') {
      if (this.check(isNonEmptyString(effect.enhanceCategory), `${path}.enhanceCategory`, 'enhanceCount 效果必须提供 enhanceCategory')) {
        if (!this.enhanceCategoryIds.has(effect.enhanceCategory)) {
          this.fail(`${path}.enhanceCategory`, `未知强化类别：${effect.enhanceCategory}`);
        }
      }
    }
  }

  validateUpgrades() {
    const root = this.config.upgrades;
    if (!this.validateFile(root, 'upgrades.json')) return;
    if (!this.check(isPlainObject(root.enhancement), 'upgrades.json.enhancement', '必须是对象')) return;

    const enhancement = root.enhancement;
    this.check(
      isInteger(enhancement.maxLevel) && enhancement.maxLevel >= 1,
      'upgrades.json.enhancement.maxLevel',
      '必须是 ≥ 1 的整数',
    );

    if (!this.check(
      Array.isArray(enhancement.categories) && enhancement.categories.length > 0,
      'upgrades.json.enhancement.categories',
      '必须是非空数组',
    )) return;

    enhancement.categories.forEach((category, index) => {
      const path = `upgrades.json.enhancement.categories[${index}]`;
      if (!isPlainObject(category)) {
        this.fail(path, '必须是对象');
        return;
      }
      if (!this.check(isNonEmptyString(category.id), `${path}.id`, '必填非空字符串')) return;
      if (this.enhanceCategoryIds.has(category.id)) {
        this.fail(`${path}.id`, `强化类别重复：${category.id}`);
      }
      this.enhanceCategoryIds.add(category.id);
      this.check(ENHANCE_CATEGORIES.includes(category.id), `${path}.id`, `必须是 ${ENHANCE_CATEGORIES.join(' / ')}`);
      this.check(isNonEmptyString(category.labelKey), `${path}.labelKey`, '必填非空字符串');
      this.check(
        isInteger(category.initialCount) && category.initialCount >= 0,
        `${path}.initialCount`,
        '必须是 ≥ 0 的整数',
      );
    });
  }

  validateMap() {
    const root = this.config.map;
    if (!this.validateFile(root, 'map.json')) return;

    this.check(isInteger(root.rows) && root.rows >= 3, 'map.json.rows', '必须是 ≥ 3 的整数');
    const floorsOk = this.check(isInteger(root.floors) && root.floors >= 1, 'map.json.floors', '必须是 ≥ 1 的整数');
    this.check(root.startType === 'event', 'map.json.startType', '必须是 event');
    this.check(root.bossType === 'boss', 'map.json.bossType', '必须是 boss');

    const bossPool = (this.config.bosses?.bosses ?? []).filter((boss) => boss.role === 'boss');
    const minionPool = (this.config.bosses?.bosses ?? []).filter((boss) => boss.role === 'minion');
    if (floorsOk) {
      this.check(bossPool.length >= root.floors, 'map.json.floors', 'Boss 数量必须不少于层数，否则无法保证每层不重复');
      this.check(minionPool.length > 0, 'bosses.json.bosses', '至少需要 1 个 role=minion 的小兵');
    }

    // battleEnemies 按楼层分组，下标 floor-1：第 1 层固定 1 人，第 2 层最多 2 人，第 3 层最多 3 人。
    if (this.check(
      Array.isArray(root.battleEnemies) && root.battleEnemies.length >= (root.floors ?? 0),
      'map.json.battleEnemies',
      '必须按楼层提供非空权重数组',
    )) {
      root.battleEnemies.forEach((floorWeights, floorIndex) => {
        const floorPath = `map.json.battleEnemies[${floorIndex}]`;
        if (!this.check(
          Array.isArray(floorWeights) && floorWeights.length > 0,
          floorPath,
          '必须是非空数组',
        )) return;
        let enemyWeight = 0;
        floorWeights.forEach((entry, index) => {
          const path = `${floorPath}[${index}]`;
          if (!isPlainObject(entry)) {
            this.fail(path, '必须是对象');
            return;
          }
          this.check(
            isInteger(entry.count) && entry.count >= 1 && entry.count <= 3,
            `${path}.count`,
            '必须是 1~3 的整数',
          );
          if (this.check(isInteger(entry.weight) && entry.weight >= 0, `${path}.weight`, '必须是 ≥ 0 的整数')) {
            enemyWeight += entry.weight;
          }
        });
        this.check(enemyWeight > 0, floorPath, '权重之和必须大于 0');
      });
    }

    if (this.check(isPlainObject(root.columns), 'map.json.columns', '必须是对象')) {
      const { min, max } = root.columns;
      const minOk = this.check(isInteger(min) && min >= 1, 'map.json.columns.min', '必须是 ≥ 1 的整数');
      const maxOk = this.check(isInteger(max) && max >= 1, 'map.json.columns.max', '必须是 ≥ 1 的整数');
      if (minOk && maxOk) this.check(min <= max, 'map.json.columns', 'min 不能大于 max');
    }

    if (!this.check(
      Array.isArray(root.nodeTypes) && root.nodeTypes.length > 0,
      'map.json.nodeTypes',
      '必须是非空数组',
    )) return;

    const ids = new Set();
    let totalWeight = 0;
    root.nodeTypes.forEach((nodeType, index) => {
      const path = `map.json.nodeTypes[${index}]`;
      if (!isPlainObject(nodeType)) {
        this.fail(path, '必须是对象');
        return;
      }
      if (!this.check(isNonEmptyString(nodeType.id), `${path}.id`, '必填非空字符串')) return;
      if (ids.has(nodeType.id)) this.fail(`${path}.id`, `节点类型重复：${nodeType.id}`);
      ids.add(nodeType.id);
      this.check(MAP_NODE_TYPES.includes(nodeType.id), `${path}.id`, `必须是 ${MAP_NODE_TYPES.join(' / ')}`);
      if (this.check(
        isInteger(nodeType.weight) && nodeType.weight >= 0,
        `${path}.weight`,
        '必须是 ≥ 0 的整数',
      )) {
        totalWeight += nodeType.weight;
      }
    });

    this.check(ids.has('battle'), 'map.json.nodeTypes', '必须包含 battle 类型');
    this.check(totalWeight > 0, 'map.json.nodeTypes', '权重之和必须大于 0');
  }

  validateEvents() {
    const root = this.config.events;
    if (!this.validateFile(root, 'events.json')) return;
    if (!this.check(
      Array.isArray(root.events) && root.events.length > 0,
      'events.json.events',
      '必须是非空数组',
    )) return;

    const ids = new Set();
    root.events.forEach((event, index) => {
      const path = `events.json.events[${index}]`;
      if (!isPlainObject(event)) {
        this.fail(path, '必须是对象');
        return;
      }
      if (!this.check(isNonEmptyString(event.id), `${path}.id`, '必填非空字符串')) return;
      if (ids.has(event.id)) this.fail(`${path}.id`, `事件 id 重复：${event.id}`);
      ids.add(event.id);

      this.check(isNonEmptyString(event.title), `${path}.title`, '必填非空字符串');
      this.check(isNonEmptyString(event.description), `${path}.description`, '必填非空字符串');
      if (this.check(isNonEmptyString(event.image), `${path}.image`, '必填非空字符串')) {
        this.check(event.image.startsWith('assets/events/'), `${path}.image`, '必须是 assets/events/ 下的相对路径');
      }

      if (!this.check(
        Array.isArray(event.choices) && event.choices.length === 3,
        `${path}.choices`,
        '必须是长度为 3 的数组',
      )) return;

      const choiceIds = new Set();
      event.choices.forEach((choice, choiceIndex) => {
        const choicePath = `${path}.choices[${choiceIndex}]`;
        if (!isPlainObject(choice)) {
          this.fail(choicePath, '必须是对象');
          return;
        }
        if (!this.check(isNonEmptyString(choice.id), `${choicePath}.id`, '必填非空字符串')) return;
        if (choiceIds.has(choice.id)) this.fail(`${choicePath}.id`, `选项 id 重复：${choice.id}`);
        choiceIds.add(choice.id);

        this.check(isNonEmptyString(choice.label), `${choicePath}.label`, '必填非空字符串');
        this.check(isNonEmptyString(choice.result), `${choicePath}.result`, '必填非空字符串');
        if (this.check(Array.isArray(choice.effects), `${choicePath}.effects`, '必须是数组')) {
          choice.effects.forEach((effect, effectIndex) => {
            this.validateEffect(effect, `${choicePath}.effects[${effectIndex}]`);
          });
        }
      });
    });

    // 章节事件：每层起点必须且只能有一条 floorStart 事件，保证首节点必然是当层章节事件。
    const chapterFloors = new Set();
    root.events.forEach((event, index) => {
      if (!isPlainObject(event) || event.tier === undefined) return;
      const path = `events.json.events[${index}]`;
      if (!this.check(event.tier === 'floorStart', `${path}.tier`, '仅允许 floorStart')) return;
      if (!this.check(isInteger(event.floor) && event.floor >= 1, `${path}.floor`, '章节事件必须填写正整数 floor')) {
        return;
      }
      if (chapterFloors.has(event.floor)) {
        this.fail(`${path}.floor`, `第 ${event.floor} 层章节事件重复`);
      }
      chapterFloors.add(event.floor);
    });
    const floorTotal = this.config.map?.floors;
    if (isInteger(floorTotal)) {
      for (let floor = 1; floor <= floorTotal; floor += 1) {
        if (!chapterFloors.has(floor)) {
          this.fail('events.json.events', `缺少第 ${floor} 层的章节事件（tier=floorStart）`);
        }
      }
      root.events.forEach((event, index) => {
        if (isPlainObject(event) && isInteger(event.floor) && event.floor > floorTotal) {
          this.fail(`events.json.events[${index}].floor`, `不能超过地图层数 ${floorTotal}`);
        }
      });
    }
  }

  validateChests() {
    const root = this.config.chests;
    if (!this.validateFile(root, 'chests.json')) return;
    if (!this.check(
      Array.isArray(root.chests) && root.chests.length > 0,
      'chests.json.chests',
      '必须是非空数组',
    )) return;

    const ids = new Set();
    root.chests.forEach((chest, index) => {
      const path = `chests.json.chests[${index}]`;
      if (!isPlainObject(chest)) {
        this.fail(path, '必须是对象');
        return;
      }
      if (!this.check(isNonEmptyString(chest.id), `${path}.id`, '必填非空字符串')) return;
      if (ids.has(chest.id)) this.fail(`${path}.id`, `宝箱 id 重复：${chest.id}`);
      ids.add(chest.id);

      this.check(isNonEmptyString(chest.name), `${path}.name`, '必填非空字符串');
      if (this.check(isNonEmptyString(chest.gif), `${path}.gif`, '必填非空字符串')) {
        this.check(chest.gif.startsWith('assets/chests/'), `${path}.gif`, '必须是 assets/chests/ 下的相对路径');
      }
      if (chest.closedImage !== undefined) {
        if (this.check(isNonEmptyString(chest.closedImage), `${path}.closedImage`, '必须是字符串')) {
          this.check(
            chest.closedImage.startsWith('assets/chests/'),
            `${path}.closedImage`,
            '必须是 assets/chests/ 下的相对路径',
          );
        }
      }
      if (chest.openedImage !== undefined) {
        if (this.check(isNonEmptyString(chest.openedImage), `${path}.openedImage`, '必须是字符串')) {
          this.check(
            chest.openedImage.startsWith('assets/chests/'),
            `${path}.openedImage`,
            '必须是 assets/chests/ 下的相对路径',
          );
        }
        this.check(
          isInteger(chest.openDurationMs) && chest.openDurationMs > 0,
          `${path}.openDurationMs`,
          '有 openedImage 时必须是正整数毫秒',
        );
      }
      if (this.check(Array.isArray(chest.rewards), `${path}.rewards`, '必须是数组')) {
        chest.rewards.forEach((reward, rewardIndex) => {
          this.validateEffect(reward, `${path}.rewards[${rewardIndex}]`);
        });
      }
    });
  }

  validateShop() {
    const root = this.config.shop;
    if (!this.validateFile(root, 'shop.json')) return;
    if (!this.check(
      Array.isArray(root.columns) && root.columns.length > 0,
      'shop.json.columns',
      '必须是非空数组',
    )) return;

    const columnIds = new Set();
    const offerIds = new Set();
    root.columns.forEach((column, index) => {
      const path = `shop.json.columns[${index}]`;
      if (!isPlainObject(column)) {
        this.fail(path, '必须是对象');
        return;
      }
      if (!this.check(isNonEmptyString(column.id), `${path}.id`, '必填非空字符串')) return;
      if (columnIds.has(column.id)) this.fail(`${path}.id`, `商店栏位重复：${column.id}`);
      columnIds.add(column.id);
      if (!this.check(
        Object.prototype.hasOwnProperty.call(SHOP_COLUMN_KINDS, column.id),
        `${path}.id`,
        `必须是 ${Object.keys(SHOP_COLUMN_KINDS).join(' / ')}`,
      )) return;

      this.check(isNonEmptyString(column.titleKey), `${path}.titleKey`, '必填非空字符串');
      if (this.check(isPlainObject(column.refresh), `${path}.refresh`, '必须是对象')) {
        this.check(
          isInteger(column.refresh.baseCost) && column.refresh.baseCost >= 0,
          `${path}.refresh.baseCost`,
          '必须是 ≥ 0 的整数',
        );
        this.check(
          isInteger(column.refresh.costStep) && column.refresh.costStep >= 0,
          `${path}.refresh.costStep`,
          '必须是 ≥ 0 的整数',
        );
      }

      const allowedKinds = SHOP_COLUMN_KINDS[column.id];

      if (Array.isArray(column.pool)) {
        // 动态道具池：运行时随机抽 slotCount 件展示，买走一件补一件。
        if (!this.check(isInteger(column.slotCount) && column.slotCount >= 1, `${path}.slotCount`, '必须是 ≥ 1 的整数')) return;
        if (!this.check(column.pool.length > 0, `${path}.pool`, '必须是非空数组')) return;
        this.check(column.slotCount <= column.pool.length, `${path}.slotCount`, '不能大于 pool 长度');
        column.pool.forEach((offer, offerIndex) => {
          this.validateShopOffer(offer, `${path}.pool[${offerIndex}]`, allowedKinds, offerIds, true);
        });
        return;
      }

      if (!this.check(
        Array.isArray(column.offers) && column.offers.length > 0,
        `${path}.offers`,
        '必须是非空数组',
      )) return;

      column.offers.forEach((offer, offerIndex) => {
        this.validateShopOffer(offer, `${path}.offers[${offerIndex}]`, allowedKinds, offerIds, false);
      });
    });
  }

  validateShopOffer(offer, path, allowedKinds, offerIds, requireName) {
    if (!isPlainObject(offer)) {
      this.fail(path, '必须是对象');
      return;
    }
    if (!this.check(isNonEmptyString(offer.id), `${path}.id`, '必填非空字符串')) return;
    if (offerIds.has(offer.id)) this.fail(`${path}.id`, `商品 id 重复：${offer.id}`);
    offerIds.add(offer.id);

    if (!this.check(allowedKinds.includes(offer.kind), `${path}.kind`, `必须是 ${allowedKinds.join(' / ')}`)) return;
    this.check(isInteger(offer.price) && offer.price >= 0, `${path}.price`, '必须是 ≥ 0 的整数');
    // 图标与道具配置同规则：存在时必须位于 assets/icons/ 下，缺失时商品卡退回文字表现。
    if (offer.shopIcon !== undefined) {
      this.check(
        isNonEmptyString(offer.shopIcon) && offer.shopIcon.startsWith('assets/icons/'),
        `${path}.shopIcon`,
        '必须是非空字符串且位于 assets/icons/ 下',
      );
    }
    if (requireName) {
      this.check(isNonEmptyString(offer.name), `${path}.name`, '道具池商品必须提供 name');
      this.check(isNonEmptyString(offer.category), `${path}.category`, '道具池商品必须提供 category');
      this.check(isNonEmptyString(offer.effect), `${path}.effect`, '道具池商品必须提供 effect');
      this.check(isInteger(offer.limit) && offer.limit >= 1, `${path}.limit`, '必须是 ≥ 1 的整数');
    }

    switch (offer.kind) {
      case 'weapon':
        if (this.check(isNonEmptyString(offer.weaponId), `${path}.weaponId`, '武器商品必须提供 weaponId')) {
          if (!this.weaponsById.has(offer.weaponId)) {
            this.fail(`${path}.weaponId`, `引用了不存在的武器：${offer.weaponId}`);
          }
        }
        break;
      case 'item':
        if (this.check(isNonEmptyString(offer.itemId), `${path}.itemId`, '物品商品必须提供 itemId')) {
          if (!this.itemsById.has(offer.itemId)) {
            this.fail(`${path}.itemId`, `引用了不存在的物品：${offer.itemId}`);
          }
        }
        if (offer.mode !== undefined) {
          this.check(['inventory', 'immediate', 'bar'].includes(offer.mode), `${path}.mode`, '必须是 inventory / immediate / bar');
        }
        break;
      case 'enhance':
        if (this.check(isNonEmptyString(offer.enhanceCategory), `${path}.enhanceCategory`, '强化商品必须提供 enhanceCategory')) {
          if (!this.enhanceCategoryIds.has(offer.enhanceCategory)) {
            this.fail(`${path}.enhanceCategory`, `未知强化类别：${offer.enhanceCategory}`);
          }
        }
        this.check(isInteger(offer.amount) && offer.amount >= 1, `${path}.amount`, '必须是 ≥ 1 的整数');
        break;
      case 'skillPoint':
      case 'maxRage':
        this.check(isInteger(offer.amount) && offer.amount >= 1, `${path}.amount`, '必须是 ≥ 1 的整数');
        break;
      case 'respec':
        this.check(
          typeof offer.refundRate === 'number' && offer.refundRate > 0 && offer.refundRate <= 1,
          `${path}.refundRate`,
          '必须是 (0, 1] 的数字',
        );
        break;
      case 'refreshVoucher':
        this.check(isInteger(offer.count) && offer.count >= 1, `${path}.count`, '必须是 ≥ 1 的整数');
        break;
      default:
        break;
    }
  }

  validateSkills() {
    const root = this.config.skills;
    if (!this.validateFile(root, 'skills.json')) return;
    if (!this.check(
      Array.isArray(root.skills) && root.skills.length > 0,
      'skills.json.skills',
      '必须是非空数组',
    )) return;

    const skills = new Map();
    root.skills.forEach((skill, index) => {
      const path = `skills.json.skills[${index}]`;
      if (!isPlainObject(skill)) {
        this.fail(path, '必须是对象');
        return;
      }
      if (!this.check(isNonEmptyString(skill.id), `${path}.id`, '必填非空字符串')) return;
      if (skills.has(skill.id)) this.fail(`${path}.id`, `技能 id 重复：${skill.id}`);
      skills.set(skill.id, skill);

      this.check(isNonEmptyString(skill.name), `${path}.name`, '必填非空字符串');
      this.check(SKILL_BRANCHES.includes(skill.branch), `${path}.branch`, `必须是 ${SKILL_BRANCHES.join(' / ')}`);
      this.check(isInteger(skill.tier) && skill.tier >= 0 && skill.tier <= 5, `${path}.tier`, '必须是 0 ~ 5 的整数');
      this.check(isInteger(skill.maxLevel) && skill.maxLevel >= 1 && skill.maxLevel <= 3, `${path}.maxLevel`, '必须是 1 ~ 3 的整数');
      this.check(isInteger(skill.costPerLevel) && skill.costPerLevel >= 0, `${path}.costPerLevel`, '必须是 ≥ 0 的整数');
      this.check(isInteger(skill.row) && skill.row >= 0, `${path}.row`, '必须是 ≥ 0 的整数');
      this.check(isInteger(skill.col) && skill.col >= 0, `${path}.col`, '必须是 ≥ 0 的整数');
      this.check(Array.isArray(skill.prerequisiteIds), `${path}.prerequisiteIds`, '必须是数组');
      this.check(
        Array.isArray(skill.levels) && skill.levels.length === skill.maxLevel,
        `${path}.levels`,
        '必须是每级一条、长度等于 maxLevel 的数组',
      );
      if (Array.isArray(skill.levels)) {
        skill.levels.forEach((line, levelIndex) => {
          this.check(isNonEmptyString(line), `${path}.levels[${levelIndex}]`, '必须是非空字符串');
        });
      }
    });

    root.skills.forEach((skill, index) => {
      const path = `skills.json.skills[${index}]`;
      if (!Array.isArray(skill.prerequisiteIds)) return;
      skill.prerequisiteIds.forEach((prerequisiteId, prerequisiteIndex) => {
        const prerequisitePath = `${path}.prerequisiteIds[${prerequisiteIndex}]`;
        if (!isNonEmptyString(prerequisiteId)) {
          this.fail(prerequisitePath, '必须是非空字符串');
          return;
        }
        if (prerequisiteId === skill.id) {
          this.fail(prerequisitePath, '不能以自身为前置');
          return;
        }
        if (!skills.has(prerequisiteId)) {
          this.fail(prerequisitePath, `引用了不存在的技能：${prerequisiteId}`);
        }
      });
    });

    const roots = [...skills.values()].filter((skill) => skill.branch === 'root');
    this.check(roots.length === 1, 'skills.json.skills', '必须有且仅有一个 branch 为 root 的根节点');
    if (roots.length === 1) {
      const rootSkill = roots[0];
      this.check(
        Array.isArray(rootSkill.prerequisiteIds) && rootSkill.prerequisiteIds.length === 0,
        'skills.json.skills',
        '根节点不能有前置技能',
      );
      this.check(rootSkill.maxLevel === 1, 'skills.json.skills', '根节点 maxLevel 必须为 1');
      this.check(rootSkill.costPerLevel === 0, 'skills.json.skills', '根节点 costPerLevel 必须为 0');
    }

    // 四条主分支：各 5 个技能，T1 接根节点，之后逐级线性前置。
    ROOT_BRANCHES.forEach((branch) => {
      const branchSkills = [...skills.values()].filter((skill) => skill.branch === branch);
      const path = `skills.json.skills(branch=${branch})`;
      if (!this.check(
        branchSkills.length === SKILLS_PER_BRANCH,
        path,
        `必须有 ${SKILLS_PER_BRANCH} 个技能`,
      )) return;

      const byTier = branchSkills.sort((a, b) => a.tier - b.tier);
      this.check(
        new Set(byTier.map((skill) => skill.tier)).size === SKILLS_PER_BRANCH,
        path,
        'tier 必须为 1 ~ 5 且不重复',
      );
      byTier.forEach((skill) => {
        const expected = skill.tier === 1 ? 'skill_root' : byTier[skill.tier - 2]?.id;
        const actual = Array.isArray(skill.prerequisiteIds) ? skill.prerequisiteIds : [];
        this.check(
          actual.length === 1 && actual[0] === expected,
          `${path}.${skill.id}.prerequisiteIds`,
          `前置必须是 ${expected}`,
        );
      });
    });

    // 紫色是独立分支：5 个技能，无前置，任意升级。
    const purple = [...skills.values()].filter((skill) => skill.branch === 'purple');
    this.check(
      purple.length === SKILLS_PER_BRANCH,
      'skills.json.skills(branch=purple)',
      `必须有 ${SKILLS_PER_BRANCH} 个技能`,
    );
    purple.forEach((skill) => {
      this.check(
        Array.isArray(skill.prerequisiteIds) && skill.prerequisiteIds.length === 0,
        `skills.json.skills(branch=purple).${skill.id}.prerequisiteIds`,
        '紫色分支不能设置前置技能',
      );
    });

    // 非根技能统一三级，每级至少消耗 1 点。
    skills.forEach((skill) => {
      if (skill.branch === 'root') return;
      this.check(skill.maxLevel === 3, `skills.json.skills.${skill.id}.maxLevel`, '非根技能 maxLevel 必须为 3');
      this.check(
        isInteger(skill.costPerLevel) && skill.costPerLevel >= 1,
        `skills.json.skills.${skill.id}.costPerLevel`,
        '非根技能每级消耗必须 ≥ 1',
      );
    });

    const cycle = this.findSkillCycle(skills);
    if (cycle) this.fail('skills.json.skills', `前置关系存在环：${cycle.join(' → ')}`);
  }

  // DFS 三色标记，返回环上的节点序列，便于直接定位配置错误。
  findSkillCycle(skills) {
    const state = new Map();

    const visit = (id, trail) => {
      const current = state.get(id) ?? 0;
      if (current === 2) return null;
      if (current === 1) return [...trail, id];

      state.set(id, 1);
      for (const prerequisiteId of skills.get(id)?.prerequisiteIds ?? []) {
        if (!skills.has(prerequisiteId)) continue;
        const cycle = visit(prerequisiteId, [...trail, id]);
        if (cycle) return cycle;
      }
      state.set(id, 2);
      return null;
    };

    for (const id of skills.keys()) {
      const cycle = visit(id, []);
      if (cycle) return cycle;
    }
    return null;
  }

  validateBattleConfig() {
    const root = this.config.battleConfig;
    if (!this.validateFile(root, 'battle.config.json')) return;

    if (this.check(isPlainObject(root.turn), 'battle.config.json.turn', '必须是对象')) {
      this.check(root.turn.firstActor === 'boss', 'battle.config.json.turn.firstActor', '必须是 boss');
      this.check(root.turn.mode === 'alternate', 'battle.config.json.turn.mode', '必须是 alternate');
      if (this.check(isPlainObject(root.turn.bossOps), 'battle.config.json.turn.bossOps', '必须是对象')) {
        const { min, max } = root.turn.bossOps;
        this.check(isInteger(min) && isInteger(max) && min >= 1 && min <= max && max <= 5, 'battle.config.json.turn.bossOps', '必须是 1 ≤ min ≤ max ≤ 5');
      }
    }

    if (this.check(isPlainObject(root.player), 'battle.config.json.player', '必须是对象')) {
      this.check(isNumber(root.player.maxHp) && root.player.maxHp > 0, 'battle.config.json.player.maxHp', '必须是正数');
      this.check(isNumber(root.player.maxRage) && root.player.maxRage > 0, 'battle.config.json.player.maxRage', '必须是正数');

      if (this.check(isPlainObject(root.player.block), 'battle.config.json.player.block', '必须是对象')) {
        this.check(
          isInteger(root.player.block.usesPerTurn) && root.player.block.usesPerTurn >= 0,
          'battle.config.json.player.block.usesPerTurn',
          '必须是非负整数',
        );
        this.check(
          isNumber(root.player.block.gainPerUse) && root.player.block.gainPerUse >= 0,
          'battle.config.json.player.block.gainPerUse',
          '必须 ≥ 0 的数字',
        );
      }

      if (this.check(isPlainObject(root.player.defaultLoadout), 'battle.config.json.player.defaultLoadout', '必须是对象')) {
        this.validateLoadout(root.player.defaultLoadout);
      }

      if (this.check(isPlainObject(root.player.zeroRage), 'battle.config.json.player.zeroRage', '必须是对象')) {
        this.check(isNumber(root.player.zeroRage.threshold), 'battle.config.json.player.zeroRage.threshold', '必须是数字');
        this.check(isInteger(root.player.zeroRage.refillPerTurn) && root.player.zeroRage.refillPerTurn >= 1, 'battle.config.json.player.zeroRage.refillPerTurn', '必须是 ≥ 1 的整数');
      }
    }

    if (this.check(isPlainObject(root.switch), 'battle.config.json.switch', '必须是对象')) {
      this.check(isInteger(root.switch.cooldownTurns) && root.switch.cooldownTurns >= 0, 'battle.config.json.switch.cooldownTurns', '必须是 ≥ 0 的整数');
    }

    if (this.check(isPlainObject(root.queue), 'battle.config.json.queue', '必须是对象')) {
      this.check(root.queue.structure === 'lifo', 'battle.config.json.queue.structure', '必须是 lifo');
      this.check(isInteger(root.queue.undoCount) && root.queue.undoCount >= 1, 'battle.config.json.queue.undoCount', '必须是 ≥ 1 的整数');
    }

    if (this.check(isPlainObject(root.specialUses), 'battle.config.json.specialUses', '必须是对象')) {
      this.check(root.specialUses.shared === true, 'battle.config.json.specialUses.shared', '必须是 true');
      this.check(isInteger(root.specialUses.initial) && root.specialUses.initial >= 0, 'battle.config.json.specialUses.initial', '必须是 ≥ 0 的整数');
      this.check(root.specialUses.refill === 'none', 'battle.config.json.specialUses.refill', '必须是 none');
    }

    if (this.check(isPlainObject(root.itemBar), 'battle.config.json.itemBar', '必须是对象')) {
      this.check(
        isInteger(root.itemBar.slotCount) && root.itemBar.slotCount >= 1,
        'battle.config.json.itemBar.slotCount',
        '必须是 ≥ 1 的整数',
      );
    }

    if (this.check(isPlainObject(root.combo), 'battle.config.json.combo', '必须是对象')) {
      this.check(root.combo.checkAt === 'preSettlement', 'battle.config.json.combo.checkAt', '必须是 preSettlement');
    }

    if (this.check(isPlainObject(root.panel), 'battle.config.json.panel', '必须是对象')) {
      this.validatePanel(root.panel);
    } else {
      return;
    }

    if (this.check(isPlainObject(root.display), 'battle.config.json.display', '必须是对象')) {
      this.check(root.display.decimals === 1, 'battle.config.json.display.decimals', '当前版本固定为 1');
    }

    if (this.check(isPlainObject(root.rewards), 'battle.config.json.rewards', '必须是对象')) {
      this.check(
        isInteger(root.rewards.minionGoldPerEnemy) && root.rewards.minionGoldPerEnemy >= 0,
        'battle.config.json.rewards.minionGoldPerEnemy',
        '必须是 ≥ 0 的整数',
      );
      if (this.check(isPlainObject(root.rewards.bossGoldByFloor), 'battle.config.json.rewards.bossGoldByFloor', '必须是对象')) {
        const floors = Math.max(1, Number(this.config.map?.floors) || 1);
        for (let floor = 1; floor <= floors; floor += 1) {
          const gold = root.rewards.bossGoldByFloor[String(floor)];
          this.check(
            isInteger(gold) && gold >= 0,
            `battle.config.json.rewards.bossGoldByFloor.${floor}`,
            '必须是 ≥ 0 的整数',
          );
        }
      }
    }
  }

  validateLoadout(loadout) {
    const path = 'battle.config.json.player.defaultLoadout';
    const normalIds = loadout.normalWeapons;
    const specialIds = loadout.specialWeapons;

    if (this.check(Array.isArray(normalIds) && normalIds.length === 2, `${path}.normalWeapons`, '必须是长度为 2 的数组')) {
      normalIds.forEach((weaponId, index) => {
        const weaponPath = `${path}.normalWeapons[${index}]`;
        if (!isNonEmptyString(weaponId)) {
          this.fail(weaponPath, '必须是非空字符串');
          return;
        }
        const weapon = this.weaponsById.get(weaponId);
        if (!weapon) {
          this.fail(weaponPath, `引用了不存在的武器：${weaponId}`);
        } else {
          this.check(weapon.category === 'normal', weaponPath, `必须是普通武器：${weaponId}`);
        }
      });
    }

    if (this.check(Array.isArray(specialIds) && specialIds.length === 2, `${path}.specialWeapons`, '必须是长度为 2 的数组')) {
      specialIds.forEach((weaponId, index) => {
        const weaponPath = `${path}.specialWeapons[${index}]`;
        if (!isNonEmptyString(weaponId)) {
          this.fail(weaponPath, '必须是非空字符串');
          return;
        }
        const weapon = this.weaponsById.get(weaponId);
        if (!weapon) {
          this.fail(weaponPath, `引用了不存在的武器：${weaponId}`);
        } else {
          this.check(weapon.category === 'special', weaponPath, `必须是特殊武器：${weaponId}`);
        }
      });
    }
  }

  validatePanel(panel) {
    const path = 'battle.config.json.panel';
    const keys = new Set();
    const registerKey = (key, keyPath) => {
      if (!isNonEmptyString(key)) {
        this.fail(keyPath, '必须是非空字符串');
        return;
      }
      if (keys.has(key)) this.fail(keyPath, `面板键位重复：${key}`);
      keys.add(key);
    };

    if (this.check(Array.isArray(panel.normalGroup) && panel.normalGroup.length === 2, `${path}.normalGroup`, '必须是长度为 2 的数组')) {
      panel.normalGroup.forEach((group, index) => {
        const groupPath = `${path}.normalGroup[${index}]`;
        this.check(group.slot === index + 1, `${groupPath}.slot`, `必须是 ${index + 1}`);
        if (this.check(isPlainObject(group.keys), `${groupPath}.keys`, '必须是对象')) {
          registerKey(group.keys.normal, `${groupPath}.keys.normal`);
          registerKey(group.keys.special, `${groupPath}.keys.special`);
        }
      });
    }

    if (this.check(Array.isArray(panel.specialGroup) && panel.specialGroup.length === 2, `${path}.specialGroup`, '必须是长度为 2 的数组')) {
      panel.specialGroup.forEach((group, index) => {
        const groupPath = `${path}.specialGroup[${index}]`;
        if (!isPlainObject(group)) {
          this.fail(groupPath, '必须是对象');
          return;
        }
        registerKey(group.key, `${groupPath}.key`);
        if (!isNonEmptyString(group.weaponId)) {
          this.fail(`${groupPath}.weaponId`, '必须是非空字符串');
          return;
        }
        const weapon = this.weaponsById.get(group.weaponId);
        if (!weapon) {
          this.fail(`${groupPath}.weaponId`, `引用了不存在的武器：${group.weaponId}`);
        } else {
          this.check(weapon.category === 'special', `${groupPath}.weaponId`, `必须是特殊武器：${group.weaponId}`);
        }
      });
    }

    if (this.check(Array.isArray(panel.itemGroup), `${path}.itemGroup`, '必须是数组')) {
      panel.itemGroup.forEach((group, index) => {
        const groupPath = `${path}.itemGroup[${index}]`;
        if (!isPlainObject(group)) {
          this.fail(groupPath, '必须是对象');
          return;
        }
        registerKey(group.key, `${groupPath}.key`);
        if (group.itemId !== null) {
          if (!isNonEmptyString(group.itemId)) {
            this.fail(`${groupPath}.itemId`, '必须是 null 或非空字符串');
          } else if (!this.itemsById.has(group.itemId)) {
            this.fail(`${groupPath}.itemId`, `引用了不存在的物品：${group.itemId}`);
          }
        }
      });
    }

    registerKey(panel.defendKey, `${path}.defendKey`);
    registerKey(panel.switchKey, `${path}.switchKey`);
    registerKey(panel.undoKey, `${path}.undoKey`);
    registerKey(panel.submitKey, `${path}.submitKey`);
  }
}

export function validateConfig(config) {
  const context = new ConfigValidator(config);
  const result = context.validate();
  validateCrossReferences(context);
  return result;
}

// 需要等所有索引建立后才能做的跨文件引用校验。
function validateCrossReferences(context) {
  const { config } = context;

  config.weapons.weapons.forEach((weapon, weaponIndex) => {
    const path = `weapons.json.weapons[${weaponIndex}]`;
    if (weapon.comboIds) {
      weapon.comboIds.forEach((comboId, comboIndex) => {
        if (!context.combosById.has(comboId)) {
          context.fail(`${path}.comboIds[${comboIndex}]`, `引用了不存在的连招：${comboId}`);
        }
      });
    }
    if (isPlainObject(weapon.attacks)) {
      for (const key of Object.keys(weapon.attacks)) {
        const attack = weapon.attacks[key];
        if (!isPlainObject(attack) || !Array.isArray(attack.effects)) continue;
        attack.effects.forEach((effectId, effectIndex) => {
          if (!context.effectIds.has(effectId)) {
            context.fail(`${path}.attacks.${key}.effects[${effectIndex}]`, `引用了不存在的效果：${effectId}`);
          }
        });
      }
    }
  });

  config.bosses.bosses.forEach((boss, bossIndex) => {
    const path = `bosses.json.bosses[${bossIndex}]`;
    if (Array.isArray(boss.actions)) {
      boss.actions.forEach((action, actionIndex) => {
        if (!isPlainObject(action) || !Array.isArray(action.effects)) return;
        action.effects.forEach((effectId, effectIndex) => {
          if (!context.effectIds.has(effectId)) {
            context.fail(`${path}.actions[${actionIndex}].effects[${effectIndex}]`, `引用了不存在的效果：${effectId}`);
          }
        });
      });
    }
    if (Array.isArray(boss.phases)) {
      boss.phases.forEach((phase, phaseIndex) => {
        if (!isPlainObject(phase) || !Array.isArray(phase.comboIds)) return;
        phase.comboIds.forEach((comboId, comboIndex) => {
          if (!context.combosById.has(comboId)) {
            context.fail(`${path}.phases[${phaseIndex}].comboIds[${comboIndex}]`, `引用了不存在的连招：${comboId}`);
          }
        });
      });
    }
  });

  config.combos.combos.forEach((combo, comboIndex) => {
    const path = `combos.json.combos[${comboIndex}]`;
    if (combo.scope === 'weapon' && isNonEmptyString(combo.weaponId) && !context.weaponsById.has(combo.weaponId)) {
      context.fail(`${path}.weaponId`, `引用了不存在的武器：${combo.weaponId}`);
    }
    if (combo.scope === 'boss' && isNonEmptyString(combo.bossId) && !context.bossesById.has(combo.bossId)) {
      context.fail(`${path}.bossId`, `引用了不存在的 Boss：${combo.bossId}`);
    }
    if (!Array.isArray(combo.pattern)) return;
    if (combo.owner === 'player') {
      combo.pattern.forEach((token, tokenIndex) => {
        if (!['normal', 'special'].includes(token)) {
          context.fail(`${path}.pattern[${tokenIndex}]`, `玩家连招 token 只能是 normal / special，实际为 ${token}`);
        }
      });
    } else if (combo.owner === 'boss' && isNonEmptyString(combo.bossId)) {
      const boss = context.bossesById.get(combo.bossId);
      const actionIds = new Set((boss.actions || []).map((action) => action.id));
      combo.pattern.forEach((token, tokenIndex) => {
        if (!actionIds.has(token)) {
          context.fail(`${path}.pattern[${tokenIndex}]`, `Boss 连招 token 必须是对应 Boss 的 actionId：${token}`);
        }
      });
    }
  });

  if (context.errors.length > 0) {
    const detail = context.errors.map((line) => `  - ${line}`).join('\n');
    const error = new Error(`配置校验失败（${context.errors.length} 处）：\n${detail}`);
    error.validationErrors = context.errors;
    throw error;
  }
}
