// 一局生命周期的唯一写入口：持有 RunState 与路线图，负责战斗结果、节点、事件、宝箱、商店、技能树结算。
// 当前为骨架版本：存档接入 SaveManager 前只保留内存态，结算逻辑在 P4 按 Resolver 拆分。

import { RunState, weaponEnhanceCategory } from '../state/RunState.js';
import { Rng } from '../game/Rng.js';
import { deepClone } from '../utils/deepClone.js';
import { generateMap } from './MapGenerator.js';
import { computeStats } from './StatsCalculator.js';

function seedFromString(text) {
  let hash = 2166136261;
  for (let i = 0; i < text.length; i += 1) {
    hash = Math.imul(hash ^ text.charCodeAt(i), 16777619);
  }
  return hash >>> 0;
}

export class RunController {
  constructor({ config, seed = 20261118, saveManager = null }) {
    this.config = config;
    this.seed = seed;
    this.seedNonce = 0;
    this.saveManager = saveManager;
    this.floor = 1;
    this.floorSeed = seedFromString(`${seed}:1`);
    this.nodeId = null;
    this.runState = null;
    this.map = null;
    // 记录当前所处场景，刷新页面后据此恢复；战斗不落盘，恢复时重打当前节点。
    this.lastScene = 'home';
    this.shopSession = null;
    this.shopRng = null;
    this.openedChests = new Set();
    // 入战时记录本场敌人数：战斗结果包不回传敌人数，胜利金币需要它。
    this.activeBattleEnemies = null;
    // 教程会话标记：教程临时局不写 IndexedDB 存档，结束后按快照还原（设计文档 §3）。
    this.tutorialSession = false;
    this.tutorialStartEventId = null;
    this.preTutorialSnapshot = null;
  }

  startRun({ seed, floor = 1 } = {}) {
    // 未指定种子时按时间随机，并用自增序号避免同一毫秒内连开两局拿到相同种子。
    if (seed !== undefined) {
      this.seed = seed;
    } else {
      this.seedNonce = (this.seedNonce + 1) >>> 0;
      this.seed = (Date.now() + this.seedNonce) >>> 0;
    }
    this.tutorialSession = false;
    this.tutorialStartEventId = null;
    this.preTutorialSnapshot = null;
    this.floor = Math.max(1, floor);
    this.floorSeed = seedFromString(`${this.seed}:${this.floor}`);
    this.nodeId = null;
    this.runState = new RunState({ config: this.config });
    this.map = this.createMap(this.floor);
    this.shopSession = null;
    this.shopRng = null;
    this.openedChests.clear();
    this.persist();
    return this.getSnapshot();
  }

  // 教程会话：初始玩家状态与正常开局一致，但地图直接用固定教程图（不调 MapGenerator），全程不写档。
  startTutorial(tutorialMap, { startEventId = null } = {}) {
    if (!Array.isArray(tutorialMap?.nodes) || !Array.isArray(tutorialMap?.rows)) {
      throw new Error('RunController.startTutorial: 教程地图结构无效');
    }
    // 快照教程前的内存局（可能来自已恢复的存档），endTutorial 时还原；IndexedDB 原档全程未动。
    this.preTutorialSnapshot = this.runState ? this.toSaveRecord() : null;
    this.tutorialSession = true;
    this.tutorialStartEventId = startEventId;
    this.floor = 1;
    this.floorSeed = seedFromString(`${this.seed}:1`);
    this.nodeId = null;
    this.runState = new RunState({ config: this.config });
    // config 深冻结，教程图必须先深拷贝再交给会话使用。
    this.map = deepClone(tutorialMap);
    this.shopSession = null;
    this.shopRng = null;
    this.openedChests.clear();
    this.lastScene = 'map';
    return this.getSnapshot();
  }

  isTutorialSession() {
    return this.tutorialSession;
  }

  // 断点续播快进：把起点事件节点视为已完成，使下一层战斗节点可达（修复刷新续播后聚光灯目标不可点）。
  // 起点节点从固定地图「无入边的节点」推导，不写死 id；只做最小状态对齐，不模拟事件选项结算。
  // completeNode 内部的 persist 已被教程门控拦截，快进不写档。
  fastForwardTutorialStart() {
    if (!this.tutorialSession) throw new Error('RunController.fastForwardTutorialStart: 不在教程会话内');
    const map = this.ensureMap();
    const referenced = new Set();
    for (const node of map.nodes) {
      for (const nextId of node.nextIds) referenced.add(nextId);
    }
    const start = map.nodes.find((node) => !referenced.has(node.id));
    if (!start) throw new Error('RunController.fastForwardTutorialStart: 教程地图缺少起点节点');
    this.completeNode(start.id);
    return start.id;
  }

  // 续播回战斗：跳转参数取教程固定图登记的战斗节点，与 MapScene 点击战斗节点的入参保持一致。
  getTutorialBattleParams(battleNodeId) {
    const node = this.findNode(battleNodeId);
    if (!node || node.type !== 'battle') {
      throw new Error(`RunController.getTutorialBattleParams: 教程战斗节点 ${battleNodeId} 无效`);
    }
    return {
      nodeId: node.id,
      nodeType: node.type,
      bossId: node.bossId,
      enemies: node.enemies,
      floor: this.floor,
    };
  }

  // 教程退出：丢弃临时局数据并还原教程前的内存态；不触碰 IndexedDB 存档。
  endTutorial() {
    const snapshot = this.preTutorialSnapshot;
    this.tutorialSession = false;
    this.tutorialStartEventId = null;
    this.preTutorialSnapshot = null;
    if (snapshot) {
      this.restore(snapshot);
      this.lastScene = 'home';
      return this.getSnapshot();
    }
    this.runState = null;
    this.map = null;
    this.nodeId = null;
    this.lastScene = 'home';
    this.shopSession = null;
    this.shopRng = null;
    this.openedChests.clear();
    return this.getSnapshot();
  }

  // 从 SaveManager 迁移后的存档恢复整局进度；地图缺失时按种子重建。
  restore(record) {
    if (!record?.player) throw new Error('RunController.restore: 存档缺少玩家数据');
    this.seed = Number.isInteger(record.seed) ? record.seed : this.seed;
    this.floor = Number.isInteger(record.floor) && record.floor >= 1 ? record.floor : 1;
    this.floorSeed = Number.isInteger(record.floorSeed)
      ? record.floorSeed
      : seedFromString(`${this.seed}:${this.floor}`);
    this.nodeId = record.nodeId ?? null;
    this.runState = new RunState({ config: this.config, savedData: record.player });
    this.map =
      record.map && Array.isArray(record.map.nodes) && Array.isArray(record.map.rows)
        ? deepClone(record.map)
        : this.createMap(this.floor);
    this.decorateLegacyMap(this.map);
    this.lastScene = ['home', 'map', 'battle'].includes(record.lastScene)
      ? record.lastScene
      : 'home';
    this.shopSession = null;
    this.shopRng = null;
    this.openedChests.clear();
    return this.getSnapshot();
  }

  toSaveRecord() {
    return {
      seed: this.seed,
      floor: this.floor,
      floorSeed: this.floorSeed,
      nodeId: this.nodeId,
      lastScene: this.lastScene,
      player: this.runState ? this.runState.toSavedData() : null,
      map: this.map ? deepClone(this.map) : null,
    };
  }

  // 场景切换后调用：记录当前页面并立即写档，保证刷新时能回到同一页。
  setLastScene(sceneId, params = {}) {
    const next = ['home', 'map', 'battle'].includes(sceneId) ? sceneId : 'home';
    if (next === 'battle' && params?.nodeId !== undefined) this.nodeId = params.nodeId;
    if (next === this.lastScene) return;
    this.lastScene = next;
    this.persist();
  }

  getLastScene() {
    return this.lastScene;
  }

  // 失败只打日志，不阻塞玩法；IndexedDB 不可用时由 SaveManager 抛错并被这里吞掉。
  persist() {
    // 教程临时局一律不落盘，保证教程前后原存档不变（§3）。
    if (this.tutorialSession) return;
    if (!this.saveManager || !this.runState) return;
    Promise.resolve(this.saveManager.save(this.toSaveRecord())).catch((error) => {
      console.error('[存档写入失败]', error);
    });
  }

  resetRun() {
    // 教程会话中失败 / 放弃：只丢弃临时局并还原教程前状态，绝不能清除玩家正式存档（§10）。
    if (this.tutorialSession) {
      this.endTutorial();
      return;
    }
    this.runState = null;
    this.map = null;
    this.nodeId = null;
    this.lastScene = 'home';
    this.floor = 1;
    this.floorSeed = seedFromString(`${this.seed}:1`);
    this.shopSession = null;
    this.openedChests.clear();
    Promise.resolve(this.saveManager?.clear()).catch((error) => {
      console.error('[存档清理失败]', error);
    });
  }

  hasRun() {
    return Boolean(this.runState);
  }

  ensureRun() {
    if (!this.runState) this.startRun();
    return this.runState;
  }

  ensureMap() {
    this.ensureRun();
    if (!this.map) {
      this.map = this.createMap(this.floor);
    }
    return this.map;
  }

  getMaxFloor() {
    return Math.max(1, Number(this.config.map?.floors) || 1);
  }

  // 每层 Boss 从 role=boss 的敌人中按本局种子洗牌后依次取用，保证三层不重复。
  getBossPlan() {
    const pool = this.config.bosses.bosses.filter((boss) => boss.role === 'boss');
    const rng = new Rng(seedFromString(`${this.seed}:boss-plan`));
    const list = [...pool];
    for (let index = list.length - 1; index > 0; index -= 1) {
      const swap = rng.int(0, index);
      [list[index], list[swap]] = [list[swap], list[index]];
    }
    return list.slice(0, this.getMaxFloor()).map((boss) => boss.id);
  }

  getFloorBossId(floor = this.floor) {
    const plan = this.getBossPlan();
    const index = Math.min(plan.length, Math.max(1, floor)) - 1;
    return plan[index] ?? null;
  }

  createMap(floor) {
    return generateMap({
      floor,
      seed: this.floorSeed,
      config: this.config,
      bossId: this.getFloorBossId(floor),
    });
  }

  // 旧存档的地图节点没有敌人组成时补齐，保证刷新后仍按同一规则重打。
  decorateLegacyMap(map) {
    if (!map || !Array.isArray(map.nodes)) return;
    if (!map.nodes.some((node) => node.type === 'battle' && (!node.bossId || !node.enemies))) {
      return;
    }
    // 教程专用敌人（tutorialOnly）不进随机池，与 MapGenerator 口径一致。
    const minions = this.config.bosses.bosses.filter((boss) => boss.role === 'minion' && !boss.tutorialOnly);
    const rng = new Rng(seedFromString(`${map.seed ?? this.floorSeed}:content`));
    for (const node of map.nodes) {
      if (node.type === this.config.map?.bossType && !node.bossId) {
        node.bossId = this.getFloorBossId(map.floor ?? this.floor);
      }
      if (node.type === 'battle') {
        if (!node.enemies) node.enemies = rng.pickWeighted(this.config.map.battleEnemies).count;
        if (!node.bossId && minions.length > 0) {
          node.bossId = minions[rng.int(0, minions.length - 1)].id;
        }
      }
    }
  }

  findNode(nodeId) {
    if (!nodeId) return null;
    return this.ensureMap().nodes.find((node) => node.id === nodeId) ?? null;
  }

  // ---- 快照 ---------------------------------------------------------

  getSnapshot() {
    const run = this.ensureRun();
    this.ensureMap();
    return deepClone({
      seed: this.seed,
      floor: this.floor,
      nodeId: this.nodeId,
      hp: run.hp,
      maxHp: run.maxHp,
      gold: run.gold,
      skillPoints: run.skillPoints,
      normalWeapons: run.normalWeapons,
      specialWeapons: run.specialWeapons,
      items: { ...run.items },
      enhanceCounts: { ...run.enhanceCounts },
      maxFloor: this.getMaxFloor(),
      runComplete: Boolean(this.map?.completed),
    });
  }

  getHudSnapshot() {
    const run = this.ensureRun();
    return deepClone({
      floor: this.floor,
      hp: run.hp,
      maxHp: run.maxHp,
      // 战斗外杀气按满条渲染；战斗内由场景覆写为实时值。
      rage: this.config.battleConfig.player.maxRage,
      maxRage: this.config.battleConfig.player.maxRage,
      gold: run.gold,
      skillPoints: run.skillPoints,
      enhanceCounts: { ...run.enhanceCounts },
      itemBar: [...run.itemBar],
    });
  }

  getStatsSnapshot() {
    return computeStats({ config: this.config, runState: this.ensureRun() });
  }

  getInventorySnapshot() {
    const run = this.ensureRun();
    const weaponById = new Map(this.config.weapons.weapons.map((weapon) => [weapon.id, weapon]));
    return {
      equipment: {
        normalWeapons: [...run.normalWeapons],
        specialWeapons: [...run.specialWeapons],
      },
      weapons: run.ownedWeaponIds
        .map((weaponId) => weaponById.get(weaponId))
        .filter(Boolean)
        .map((weapon) => ({
          id: weapon.id,
          name: weapon.name,
          category: weapon.category,
          attacks: deepClone(weapon.attacks),
          // 武器表展示用：把 comboIds 解析成可直接渲染的连招摘要。
          combos: (weapon.comboIds ?? [])
            .map((comboId) => this.config.combos.combos.find((combo) => combo.id === comboId))
            .filter((combo) => combo && combo.owner === 'player')
            .map((combo) => ({ name: combo.name, pattern: [...combo.pattern] })),
          enhanceLevel: run.getEnhanceLevel(weapon.id),
        })),
      items: this.config.items.items.map((item) => ({
        id: item.id,
        name: item.name,
        heal: item.heal,
        usesPerBattle: item.usesPerBattle,
        remaining: run.getItemRemaining(item.id),
        equipped: run.isItemEquipped(item.id),
      })),
      equippedItemIds: [...run.equippedItemIds],
      enhanceCounts: { ...run.enhanceCounts },
      enhanceMax: this.config.upgrades.enhancement.maxLevel,
      gold: run.gold,
      stats: this.getStatsSnapshot(),
    };
  }

  getMapSnapshot() {
    const map = this.ensureMap();
    return deepClone({
      floor: this.floor,
      seed: this.floorSeed,
      rows: map.rows,
      nodes: map.nodes,
      currentNodeId: this.nodeId,
      completedNodeIds: map.completedNodeIds,
    });
  }

  getBattleInput(overrides = {}) {
    const run = this.ensureRun();
    const node = overrides.nodeId ? this.findNode(overrides.nodeId) : null;
    const bossId =
      overrides.bossId ?? node?.bossId ?? this.getFloorBossId(this.floor) ?? this.config.bosses.bosses[0]?.id;
    if (!bossId) throw new Error('RunController.getBattleInput: 配置中没有任何敌人');

    if (overrides.nodeId !== undefined) this.nodeId = overrides.nodeId;
    const enemies = overrides.enemies ?? node?.enemies ?? 1;
    // 战斗结果包不含敌人数，入战时记下来，胜利结算的小兵金币按它计算。
    this.activeBattleEnemies = enemies;
    return {
      bossId,
      enemies,
      scaling: overrides.scaling ?? { floor: this.floor },
      playerSavedData: run.toSavedData(),
    };
  }

  applyBattleResult(payload, meta = {}) {
    if (!payload?.playerSavedData) {
      throw new Error('RunController.applyBattleResult: 缺少 playerSavedData');
    }
    const node = meta.nodeId ? this.findNode(meta.nodeId) : null;
    const previous = node?.type ?? null;
    this.runState = new RunState({ config: this.config, savedData: payload.playerSavedData });

    if (meta.nodeId !== undefined) this.nodeId = meta.nodeId;
    if (payload.result === 'win') {
      const nodeType = meta.nodeType ?? previous;
      // 楼层与敌人数必须在 completeNode 之前取：Boss 节点完成会升层换图；Boss 金币不看敌人数。
      const floor = this.floor;
      const enemies = nodeType === 'boss' ? null : this.getBattleEnemyCount(node);
      // 调试入口的伪节点不在路线图中，只写回玩家状态，不推进地图。
      if (meta.nodeId && node) this.completeNode(meta.nodeId);
      // 普通战斗 +1 技能点，Boss 战 +3。
      this.runState.skillPoints += nodeType === 'boss' ? 3 : 1;
      this.runState.gold += this.getBattleGoldReward(nodeType, floor, enemies);
    }
    this.persist();
    return this.getSnapshot();
  }

  // 战斗结果包不回传敌人数：优先读入战节点上 MapGenerator 写入的 enemies，缺省退回入战时的记录。
  getBattleEnemyCount(node) {
    const count = node?.enemies ?? this.activeBattleEnemies;
    if (!Number.isInteger(count) || count < 1) {
      throw new Error('RunController.getBattleEnemyCount: 无法确定本场战斗的敌人数');
    }
    return count;
  }

  // 胜利金币全部读配置：小兵按本场敌人数，Boss 按当前楼层固定值，缺配置直接报错。
  getBattleGoldReward(nodeType, floor, enemies) {
    const rewards = this.config.battleConfig?.rewards;
    if (!rewards) throw new Error('RunController.getBattleGoldReward: 缺少 config/battle.config.json 的 rewards');
    const gold =
      nodeType === 'boss'
        ? rewards.bossGoldByFloor?.[String(floor)]
        : rewards.minionGoldPerEnemy * enemies;
    if (!Number.isInteger(gold) || gold < 0) {
      throw new Error(`RunController.getBattleGoldReward: config/battle.config.json 缺少第 ${floor} 层的金币奖励`);
    }
    return gold;
  }

  // ---- 路线图 -------------------------------------------------------

  getNodeType(nodeId) {
    return this.findNode(nodeId)?.type ?? null;
  }

  completeNode(nodeId) {
    const map = this.ensureMap();
    const node = map.nodes.find((entry) => entry.id === nodeId);
    if (!node) throw new Error(`RunController.completeNode: 未知节点 ${nodeId}`);

    if (!map.completedNodeIds.includes(nodeId)) map.completedNodeIds.push(nodeId);
    this.nodeId = nodeId;
    // 商店会话在离开商店后保留，直到玩家选择下一个节点。
    if (node.type !== 'shop') this.shopSession = null;

    // 只有 Boss 节点完成才进入下一层。
    if (node.type === 'boss') this.advanceFloor();
    this.persist();
    return this.getSnapshot();
  }

  advanceFloor() {
    // 教程会话防御守卫：固定教程图正常流程到不了升层 Boss 节点，教程内一律不升层 / 不判通关。
    if (this.tutorialSession) return;
    // 最后一层 Boss 完成后不再升层，标记整局通关。
    if (this.floor >= this.getMaxFloor()) {
      if (this.map) this.map.completed = true;
      return;
    }
    this.floor += 1;
    this.floorSeed = seedFromString(`${this.seed}:${this.floor}`);
    this.nodeId = null;
    this.shopSession = null;
    this.map = this.createMap(this.floor);
  }

  // ---- 事件 / 宝箱 ---------------------------------------------------

  pickEntry(collectionKey, nodeId) {
    const list = this.config[collectionKey]?.[collectionKey === 'events' ? 'events' : 'chests'];
    if (!Array.isArray(list) || list.length === 0) {
      throw new Error(`RunController: config/${collectionKey}.json 没有可用条目`);
    }
    if (collectionKey === 'events') {
      // 教程会话固定播放 tutorial.json 登记的起点事件，不走章节 / 随机池选择。
      if (this.tutorialSession && this.tutorialStartEventId) {
        const tutorialEvent = list.find((entry) => entry.id === this.tutorialStartEventId);
        if (tutorialEvent) return tutorialEvent;
      }
      // 层首节点固定播放该层的章节事件；普通事件池永远不包含章节事件。
      if (this.isFloorStartNode(nodeId)) {
        const chapter = list.find(
          (entry) => entry.tier === 'floorStart' && entry.floor === this.floor,
        );
        if (!chapter) {
          throw new Error(
            `RunController: 第 ${this.floor} 层缺少章节事件（tier=floorStart, floor=${this.floor}）`,
          );
        }
        return chapter;
      }
      // 教程开场事件只在教程会话内播放：无论当前是否处于教程，都把它排除出普通随机池，
      // 否则跳过教程后（tutorialStartEventId 已重置）普通事件节点会抽到开场引导。
      const tutorialEventId =
        this.tutorialStartEventId ??
        this.config.tutorial?.tutorials?.[0]?.startEventId ??
        null;
      const pool = list.filter(
        (entry) => entry.tier !== 'floorStart' && entry.id !== tutorialEventId,
      );
      if (pool.length > 0) {
        // 同层去重：按节点 id 排序后依次分配，保证同一层的多个普通事件节点不抽到同一条。
        // 顺序与种子都固定，因此仍是确定性函数，重进路线图结果不变。
        const layerNodeIds = (this.map?.nodes ?? [])
          .filter((node) => node.type === 'event' && node.row > 0)
          .map((node) => node.id)
          .sort();
        const order = layerNodeIds.indexOf(nodeId);
        if (order < 0) {
          return pool[seedFromString(`${this.floorSeed}:${nodeId}`) % pool.length];
        }
        const used = new Set();
        let picked = null;
        for (let i = 0; i <= order; i += 1) {
          const key = layerNodeIds[i];
          const remaining = pool.filter((entry) => !used.has(entry.id));
          // 池子小于节点数时退化为全池取模，允许重复但不报错。
          const source = remaining.length > 0 ? remaining : pool;
          picked = source[seedFromString(`${this.floorSeed}:${key}`) % source.length];
          used.add(picked.id);
        }
        return picked;
      }
    }
    const index = seedFromString(`${this.floorSeed}:${nodeId}`) % list.length;
    return list[index];
  }

  isFloorStartNode(nodeId) {
    const node = this.map?.nodes?.find((entry) => entry.id === nodeId);
    return node ? node.row === 0 : false;
  }

  getEventSnapshot(nodeId) {
    return deepClone({ nodeId, event: this.pickEntry('events', nodeId) });
  }

  resolveEventChoice(nodeId, choiceId) {
    const event = this.pickEntry('events', nodeId);
    const choice = event.choices.find((entry) => entry.id === choiceId);
    if (!choice) throw new Error(`RunController.resolveEventChoice: 未知选项 ${choiceId}`);
    const resolved = {
      nodeId,
      choiceId,
      result: choice.result,
      effects: this.applyEffects(choice.effects ?? []),
    };
    this.persist();
    return resolved;
  }

  getChestSnapshot(nodeId) {
    return deepClone({
      nodeId,
      chest: this.pickEntry('chests', nodeId),
      opened: this.openedChests.has(nodeId),
    });
  }

  openChest(nodeId) {
    if (this.openedChests.has(nodeId)) return { nodeId, rewards: [], alreadyOpened: true };
    const chest = this.pickEntry('chests', nodeId);
    // 宝箱金币区间随机按节点派生种子，同一种子同节点奖励可复现。
    const rng = new Rng(seedFromString(`${this.floorSeed}:chest:${nodeId}`));
    const rewards = this.applyEffects(chest.rewards ?? [], rng);
    this.openedChests.add(nodeId);
    this.persist();
    return { nodeId, rewards, alreadyOpened: false };
  }

  // 效果统一走这里，保证 UI 只拿到结构化结果，不自行计算。
  applyEffects(effects, rng = null) {
    const run = this.ensureRun();
    const applied = [];
    for (const effect of effects) {
      const value = this.resolveEffectValue(effect, rng);
      switch (effect.kind) {
        case 'gold':
          run.gold = Math.max(0, run.gold + value);
          break;
        case 'hp':
          // 外层没有战斗外的死亡结算：事件扣血最低保留 1 点，避免残血触发后出现 0/负数气血。
          run.hp = Math.max(1, Math.min(run.maxHp, run.hp + value));
          break;
        case 'skillPoint':
          run.skillPoints = Math.max(0, run.skillPoints + value);
          break;
        case 'enhanceCount':
          run.addEnhanceCount(effect.enhanceCategory, value);
          break;
        case 'item':
          run.addItem(effect.itemId, value);
          break;
        default:
          throw new Error(`RunController.applyEffects: 未知效果类型 ${effect.kind}`);
      }
      // 区间效果把抽到的值写回 value，UI 直接展示实际数值。
      applied.push({ ...deepClone(effect), value });
    }
    return applied;
  }

  // gold 效果支持 min / max / step 区间：按注入 Rng 取一个步进整数，禁止裸 Math.random。
  resolveEffectValue(effect, rng) {
    if (effect.kind !== 'gold' || effect.min === undefined) return effect.value ?? 0;
    const { min, max, step } = effect;
    if (!rng) throw new Error('RunController.resolveEffectValue: 区间金币效果缺少注入的 Rng');
    if (!Number.isInteger(min) || !Number.isInteger(max) || !Number.isInteger(step) || step < 1 || max < min) {
      throw new Error(
        `RunController.resolveEffectValue: 金币区间配置非法（min=${min}, max=${max}, step=${step}）`,
      );
    }
    const steps = Math.floor((max - min) / step);
    return min + rng.int(0, steps) * step;
  }

  // ---- 商店 ---------------------------------------------------------

  ensureShopSession() {
    if (!this.shopSession) {
      this.shopSession = { refreshCounts: {}, purchaseCounts: {}, slots: {}, freeRefresh: {} };
    }
    if (!this.shopSession.slots) this.shopSession.slots = {};
    if (!this.shopSession.freeRefresh) this.shopSession.freeRefresh = {};
    if (!this.shopSession.purchaseCounts) this.shopSession.purchaseCounts = {};
    return this.shopSession;
  }

  // 选择下一个节点时调用：丢弃上一家商店的货架、刷新与购买记录。
  resetShopSession() {
    this.shopSession = null;
    this.shopRng = null;
  }

  // 商店随机走种子化 Rng，与会话同生命周期；禁止裸 Math.random。
  ensureShopRng() {
    if (!this.shopRng) this.shopRng = new Rng(seedFromString(`${this.seed}:shop`));
    return this.shopRng;
  }

  offerKey(columnId, offerId) {
    return `${columnId}::${offerId}`;
  }

  // 道具列从 pool 中抽取未售罄的商品展示；exclude 用于避免与当前货架其它位置重复。
  rollSlots(column, exclude = []) {
    const session = this.ensureShopSession();
    const pool = column.pool.filter((entry) => {
      if (exclude.includes(entry.id)) return false;
      const bought = session.purchaseCounts[this.offerKey(column.id, entry.id)] ?? 0;
      return bought < (entry.limit ?? 1);
    });
    const copy = [...pool];
    const rng = this.ensureShopRng();
    for (let i = copy.length - 1; i > 0; i -= 1) {
      const j = rng.int(0, i);
      [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    const count = Math.min(column.slotCount ?? 3, copy.length);
    return copy.slice(0, count).map((entry) => entry.id);
  }

  ensureColumnSlots(column) {
    const session = this.ensureShopSession();
    if (!column.pool) return column.offers.map((offer) => offer.id);
    if (!session.slots[column.id]) session.slots[column.id] = this.rollSlots(column);
    return session.slots[column.id];
  }

  findOffer(column, offerId) {
    if (column.pool) return column.pool.find((entry) => entry.id === offerId) ?? null;
    return column.offers.find((entry) => entry.id === offerId) ?? null;
  }

  // 教程商店使用 tutorial.json 里独立的一套价格，与正式商店价格解耦：
  // 正式价格后续单独调整时不会影响教程演示，教程价格也不写进 shop.json。
  tutorialShopPrices() {
    if (!this.tutorialSession) return null;
    const tutorial = this.config.tutorial?.tutorials?.find((entry) => entry.enabled) ?? null;
    return tutorial?.shopPrices ?? null;
  }

  getShopSnapshot() {
    const run = this.ensureRun();
    const session = this.ensureShopSession();
    const prices = this.tutorialShopPrices();
    const columns = this.config.shop.columns.map((column) => {
      const refreshCount = session.refreshCounts[column.id] ?? 0;
      const source = column.pool
        ? this.ensureColumnSlots(column)
          .map((id) => column.pool.find((entry) => entry.id === id))
          .filter(Boolean)
        : column.offers;
      return {
        id: column.id,
        titleKey: column.titleKey,
        refreshCount,
        refreshCost: prices
          ? prices.refreshCost
          : column.refresh.baseCost + column.refresh.costStep * refreshCount,
        freeRefresh: session.freeRefresh[column.id] ?? 0,
        offers: source.map((offer) => {
          const key = this.offerKey(column.id, offer.id);
          const limit = offer.limit ?? 1;
          const buyCount = session.purchaseCounts[key] ?? 0;
          return {
            ...deepClone(offer),
            price: prices ? prices.price : offer.price,
            limit,
            buyCount,
            remaining: Math.max(0, limit - buyCount),
            purchased: buyCount >= limit,
            owned: offer.kind === 'weapon' && run.ownedWeaponIds.includes(offer.weaponId),
          };
        }),
      };
    });
    // 道具栏空位实时计算：商店购买与 UI 展示都以这里的值为准，避免用打开商店时的旧快照。
    const itemBar = [...run.itemBar];
    const itemBarFree = itemBar.filter((entry) => !entry).length;
    return {
      gold: run.gold,
      itemBar,
      itemBarTotal: itemBar.length,
      itemBarUsed: itemBar.length - itemBarFree,
      itemBarFree,
      columns,
    };
  }

  buyShopOffer(columnId, offerId) {
    const run = this.ensureRun();
    const session = this.ensureShopSession();
    const column = this.config.shop.columns.find((entry) => entry.id === columnId);
    if (!column) throw new Error(`RunController.buyShopOffer: 未知栏位 ${columnId}`);
    if (column.pool && !this.ensureColumnSlots(column).includes(offerId)) {
      return { ok: false, reason: 'unknown' };
    }
    const offer = this.findOffer(column, offerId);
    if (!offer) throw new Error(`RunController.buyShopOffer: 未知商品 ${columnId}/${offerId}`);

    const key = this.offerKey(columnId, offer.id);
    const limit = offer.limit ?? 1;
    const buyCount = session.purchaseCounts[key] ?? 0;
    if (buyCount >= limit) return { ok: false, reason: 'soldOut' };

    if (offer.kind === 'weapon' && run.ownedWeaponIds.includes(offer.weaponId)) {
      return { ok: false, reason: 'owned' };
    }
    // 秘传书必须有一个已解锁且未满级的目标，否则不扣金币。
    if (offer.kind === 'upgradeSkill' && !this.hasTomeTarget(run)) {
      return { ok: false, reason: 'noTarget' };
    }
    // 战斗消耗道具按个数占道具栏；栏位已满时购买失败，不扣金币。
    if (offer.kind === 'item' && offer.mode === 'bar' && !run.hasItemBarSpace()) {
      return { ok: false, reason: 'barFull' };
    }
    const price = this.tutorialShopPrices()?.price ?? offer.price;
    if (run.gold < price) return { ok: false, reason: 'gold' };

    run.gold -= price;
    this.applyOffer(offer, column);
    session.purchaseCounts[key] = buyCount + 1;

    // 道具列：达到该商品限购上限后补一件新商品；未达上限则留在原位可继续购买。
    if (column.pool && buyCount + 1 >= limit) {
      const slots = this.ensureColumnSlots(column);
      const index = slots.indexOf(offer.id);
      const [next] = this.rollSlots(column, slots);
      if (index >= 0 && next) slots[index] = next;
    }

    this.persist();
    return { ok: true, snapshot: this.getShopSnapshot() };
  }

  applyOffer(offer, column = null) {
    const run = this.ensureRun();
    switch (offer.kind) {
      case 'weapon':
        if (!run.ownedWeaponIds.includes(offer.weaponId)) run.ownedWeaponIds.push(offer.weaponId);
        return;
      case 'item':
        if (offer.mode === 'immediate') {
          const item = this.config.items.items.find((entry) => entry.id === offer.itemId);
          run.healNow(item?.heal ?? 0);
        } else if (offer.mode === 'bar') {
          run.addToItemBar(offer.itemId);
        } else {
          run.addItem(offer.itemId, 1);
        }
        return;
      case 'enhance':
        run.addEnhanceCount(offer.enhanceCategory, offer.amount ?? 1);
        return;
      case 'skillPoint':
        run.skillPoints += offer.amount ?? 1;
        return;
      case 'upgradeSkill':
        // 购买后由技能树界面指定一个已解锁节点升至满级，先记一本秘传书。
        run.addSkillTome();
        return;
      case 'respec':
        this.applyRespec(run, offer.refundRate ?? 0.8);
        return;
      case 'maxRage':
        run.addMaxRage(offer.amount ?? 1);
        return;
      case 'refreshVoucher': {
        const session = this.ensureShopSession();
        const id = column?.id ?? 'items';
        session.freeRefresh[id] = (session.freeRefresh[id] ?? 0) + (offer.count ?? 1);
        return;
      }
      default:
        throw new Error(`RunController.applyOffer: 未知商品类型 ${offer.kind}`);
    }
  }

  // 秘传书：把指定技能直接升到满级；只对已解锁（等级 > 0）且未满级的技能生效。
  useSkillTome(skillId) {
    const run = this.ensureRun();
    if (run.skillTomes <= 0) return { ok: false, reason: 'none' };
    const skill = this.config.skills.skills.find((entry) => entry.id === skillId);
    if (!skill) return { ok: false, reason: 'unknown' };

    const level = run.skillLevels[skillId] ?? 0;
    if (level <= 0) return { ok: false, reason: 'locked' };
    if (level >= skill.maxLevel) return { ok: false, reason: 'max' };

    run.consumeSkillTome();
    run.skillLevels[skillId] = skill.maxLevel;
    this.persist();
    return { ok: true, snapshot: this.getSkillTreeSnapshot() };
  }

  hasTomeTarget(run) {
    return this.config.skills.skills.some((skill) => {
      const level = run.skillLevels[skill.id] ?? 0;
      return level > 0 && level < skill.maxLevel;
    });
  }

  // 洗髓丹：清空技能树，按已消耗点数返还 refundRate（向下取整）。
  applyRespec(run, refundRate) {
    const skillsById = new Map(this.config.skills.skills.map((skill) => [skill.id, skill]));
    let spent = 0;
    for (const [skillId, level] of Object.entries(run.skillLevels)) {
      spent += (skillsById.get(skillId)?.costPerLevel ?? 0) * level;
    }
    const refund = Math.floor(spent * refundRate);
    run.skillLevels = {};
    run.skillPoints += refund;
  }

  refreshShopColumn(columnId) {
    const run = this.ensureRun();
    const session = this.ensureShopSession();
    const column = this.config.shop.columns.find((entry) => entry.id === columnId);
    if (!column) throw new Error(`RunController.refreshShopColumn: 未知栏位 ${columnId}`);

    const refreshCount = session.refreshCounts[columnId] ?? 0;
    const cost = this.tutorialShopPrices()?.refreshCost
      ?? column.refresh.baseCost + column.refresh.costStep * refreshCount;
    const free = session.freeRefresh[columnId] ?? 0;
    if (free > 0) {
      session.freeRefresh[columnId] = free - 1;
    } else {
      if (run.gold < cost) return { ok: false, reason: 'gold' };
      run.gold -= cost;
    }

    session.refreshCounts[columnId] = refreshCount + 1;
    // 限购按「单次商店」计数，刷新只换货不重置已购次数。
    if (column.pool) session.slots[columnId] = this.rollSlots(column);
    this.persist();
    return { ok: true, snapshot: this.getShopSnapshot() };
  }

  // ---- 技能树 -------------------------------------------------------

  getSkillTreeSnapshot() {
    const run = this.ensureRun();
    return deepClone({
      points: run.skillPoints,
      skillLevels: run.skillLevels,
      tomes: run.skillTomes,
      skills: this.config.skills.skills,
    });
  }

  // 升级一次技能：等级 +1，扣掉该级消耗；前置技能必须全部满级（紫色分支无前置）。
  upgradeSkill(skillId) {
    const run = this.ensureRun();
    const skill = this.config.skills.skills.find((entry) => entry.id === skillId);
    if (!skill) throw new Error(`RunController.upgradeSkill: 未知技能 ${skillId}`);

    const current = run.skillLevels[skillId] ?? 0;
    if (current >= skill.maxLevel) return { ok: false, reason: 'max' };

    const missing = (skill.prerequisiteIds ?? []).filter((prerequisiteId) => {
      const prerequisite = this.config.skills.skills.find((entry) => entry.id === prerequisiteId);
      if (!prerequisite) return true;
      // 前置技能点亮（≥ 1 级）即可解锁下一阶，不要求前置升满。
      return (run.skillLevels[prerequisiteId] ?? 0) < 1;
    });
    if (missing.length > 0) return { ok: false, reason: 'locked', missing };
    if (run.skillPoints < skill.costPerLevel) return { ok: false, reason: 'points' };

    run.skillPoints -= skill.costPerLevel;
    run.skillLevels[skillId] = current + 1;
    this.persist();
    return { ok: true, snapshot: this.getSkillTreeSnapshot() };
  }

  // ---- 背包装备强化 ---------------------------------------------------

  enhanceWeapon(weaponId) {
    const run = this.ensureRun();
    const weapon = this.config.weapons.weapons.find((entry) => entry.id === weaponId);
    if (!weapon) return { ok: false, reason: 'unknown' };
    if (!run.ownedWeaponIds.includes(weaponId)) return { ok: false, reason: 'notOwned' };

    const maxLevel = this.config.upgrades.enhancement.maxLevel;
    if (run.getEnhanceLevel(weaponId) >= maxLevel) return { ok: false, reason: 'max' };

    const category = weaponEnhanceCategory(weapon);
    if (!run.consumeEnhanceCount(category)) return { ok: false, reason: 'count' };

    run.addEnhanceLevel(weaponId, 1);
    this.persist();
    return { ok: true, snapshot: this.getInventorySnapshot() };
  }

  // ---- 背包药品装备 ---------------------------------------------------

  // 已装备则卸下；否则装入第一个空槽。战斗内由 UI 禁用手柄，不在此判断。
  // 丢弃顶部道具栏中的道具；战斗中与战斗外都允许。
  discardItemBarSlot(index) {
    const run = this.ensureRun();
    const itemId = run.removeItemBarSlot(index);
    if (!itemId) return { ok: false, reason: 'empty' };
    this.persist();
    return { ok: true, snapshot: this.getHudSnapshot() };
  }

  toggleEquipItem(itemId) {
    const run = this.ensureRun();
    const item = this.config.items.items.find((entry) => entry.id === itemId);
    if (!item) return { ok: false, reason: 'unknown' };
    // 被动道具由引擎自动触发，不能手动装备到药品槽。
    if (item.passive) return { ok: false, reason: 'passive' };

    if (run.isItemEquipped(itemId)) {
      run.unequipItem(itemId);
      this.persist();
      return { ok: true, snapshot: this.getInventorySnapshot() };
    }
    if (run.getItemRemaining(itemId) <= 0) return { ok: false, reason: 'empty' };
    if (!run.equipItem(itemId)) return { ok: false, reason: 'noSlot' };
    this.persist();
    return { ok: true, snapshot: this.getInventorySnapshot() };
  }
}
