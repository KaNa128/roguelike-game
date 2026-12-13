// 战斗引擎：回合状态机主循环、事件派发、指令入队与面板可用性。
// 纯逻辑层，不访问 DOM，不 import ui。

import { round1 } from '../utils/math.js';
import { deepClone } from '../utils/deepClone.js';
import { CommandQueue } from './CommandQueue.js';
import { RageSystem } from './RageSystem.js';
import { BlockSystem } from './BlockSystem.js';
import { BuffSystem } from './BuffSystem.js';
import { ComboSystem } from './ComboSystem.js';
import { BossAI } from './BossAI.js';
import { TurnController, buildSettlementOrder } from './TurnController.js';
import { CombatResolver } from './CombatResolver.js';
import { derivePanelState } from './PanelState.js';
import { simulateRage } from './RageForecast.js';

const EMPTY_RESOLVED = {
  damage: 0,
  rageCost: 0,
  bossRageCut: 0,
  consumesSpecialUse: false,
  heal: null,
};

export class BattleEngine {
  constructor({ config, runState, battleState, bossConfigs, rng, bus, onFinish }) {
    this.config = config;
    this.runState = runState;
    this.battleState = battleState;
    this.rng = rng;
    this.bus = bus;
    this.onFinish = onFinish;
    this.events = [];
    this.aborted = false;

    this.weaponsById = new Map(config.weapons.weapons.map((weapon) => [weapon.id, weapon]));
    this.itemsById = new Map(config.items.items.map((item) => [item.id, item]));

    this.commandQueue = new CommandQueue();
    this.rageSystem = new RageSystem({ config, battleState });
    this.blockSystem = new BlockSystem({
      config,
      battleState,
      emit: (type, payload) => this.emit(type, payload),
    });
    this.buffSystem = new BuffSystem({
      battleState,
      emit: (type, payload) => this.emit(type, payload),
    });
    this.comboSystem = new ComboSystem({ combos: config.combos.combos });
    // 每个敌人一个 AI / 回合控制器，缩放按各自站位计算。
    this.turnControllers = bossConfigs.map((bossConfig, index) => {
      const bossAI = new BossAI({ bossConfig, config, rng });
      const controller = new TurnController({ bossAI, bossConfig });
      controller.setScaling(battleState.enemies[index].scaling);
      return controller;
    });
    this.resolver = new CombatResolver({
      config,
      battleState,
      rageSystem: this.rageSystem,
      blockSystem: this.blockSystem,
      buffSystem: this.buffSystem,
      emit: (type, payload) => this.emit(type, payload),
    });
  }

  start() {
    this.beginTurn();
  }

  abort() {
    this.aborted = true;
  }

  emit(type, payload = {}) {
    if (this.aborted) return;
    const event = {
      type,
      turn: this.battleState.turn,
      actor: payload.actor ?? null,
      target: payload.target ?? null,
      sourceOpId: payload.sourceOpId ?? null,
      value: payload.value ?? null,
      meta: payload.meta ?? {},
    };
    this.events.push(event);
    this.bus.emit('event', event);
  }

  // ---- 回合流程 -------------------------------------------------------

  beginTurn() {
    const state = this.battleState;
    state.turn += 1;
    state.switchUsedThisTurn = false;
    this.rageSystem.startTurn();
    this.blockSystem.startTurn();
    this.buffSystem.beginTurn();
    this.emit('turnStart', { meta: { turn: state.turn } });

    state.phase = 'BOSS_INTENT';

    // 逐个敌人处理破防：破防者本回合轮空，其余敌人正常生成意图。
    state.enemies.forEach((enemy, index) => {
      if (enemy.defeated) return;
      if (enemy.breakPending) {
        enemy.breaking = true;
        enemy.breakPending = false;
        this.emit('breakStart', {
          actor: 'boss',
          meta: { turn: state.turn, bossIndex: index, bossId: enemy.id },
        });
      }
    });

    state.intent = this.generateIntents();
    state.phaseId = state.intent.items[0]?.phaseId ?? null;
    // 先切到排布阶段再公开意图，外层收到事件时快照已可操作（道具栏可用性依赖 phase）。
    state.phase = 'PLAYER_PLANNING';
    if (state.intent.items.length > 0) {
      this.emit('intentRevealed', {
        meta: { phaseId: state.intent.phaseId, items: deepClone(state.intent.items) },
      });
    }
  }

  // 每个存活敌人各自生成 2~3 条意图，按从左到右拼成一条加长队列。
  generateIntents() {
    const state = this.battleState;
    const items = [];
    let seq = 0;

    state.enemies.forEach((enemy, index) => {
      if (enemy.defeated || enemy.breaking) {
        enemy.phaseId = null;
        return;
      }
      const intent = this.turnControllers[index].generateIntent(state.turn, enemy);
      enemy.phaseId = intent.phaseId;
      for (const action of intent.items) {
        seq += 1;
        items.push({
          ...action,
          seq,
          enemySeq: action.seq,
          bossIndex: index,
          bossName: enemy.name,
          phaseId: intent.phaseId,
        });
      }
    });

    return {
      turn: state.turn,
      phaseId: items[0]?.phaseId ?? null,
      revealed: true,
      items,
      cursor: 0,
    };
  }

  // 玩家攻击锁定目标；若目标已阵亡则自动切到最左存活敌人。
  currentTarget() {
    const state = this.battleState;
    let target = state.enemies[state.targetIndex];
    if (!target || target.defeated || target.hp <= 0) {
      const nextIndex = state.enemies.findIndex((enemy) => !enemy.defeated && enemy.hp > 0);
      if (nextIndex >= 0) {
        state.targetIndex = nextIndex;
        target = state.enemies[nextIndex];
      }
    }
    return target ?? null;
  }

  selectTarget(index) {
    const state = this.battleState;
    if (state.result || state.phase !== 'PLAYER_PLANNING') {
      return { ok: false, reason: '当前不在排布阶段' };
    }
    const targetIndex = Math.floor(Number(index));
    const enemy = state.enemies[targetIndex];
    if (!enemy || enemy.defeated || enemy.hp <= 0) {
      return { ok: false, reason: '目标不可选' };
    }
    state.targetIndex = targetIndex;
    this.emit('targetChanged', { meta: { targetIndex } });
    return { ok: true };
  }

  submitPlan() {
    const state = this.battleState;
    if (state.result) return;
    if (state.phase !== 'PLAYER_PLANNING') {
      throw new Error(`BattleEngine.submitPlan: 当前阶段 ${state.phase} 不可提交`);
    }

    const commands = this.commandQueue.snapshot();

    state.phase = 'PRE_CHECK';
    const check = this.preCheck(commands);
    for (const combo of check.comboEvents) {
      this.emit('combo', {
        actor: combo.owner,
        meta: { comboId: combo.comboId, name: combo.name, applyAtSeq: combo.applyAtSeq },
      });
    }

    state.phase = 'SETTLEMENT';
    this.settle(commands, check.playerBonuses, check.bossBonuses);

    if (state.result) {
      state.phase = 'BATTLE_END';
      this.commandQueue.clear();
      this.emit('queueChanged', { meta: { queue: [] } });
      this.emit('battleEnd', { meta: { result: state.result } });
      this.onFinish?.(state.result, this.events);
      return;
    }

    this.turnEnd();
    this.commandQueue.clear();
    this.emit('queueChanged', { meta: { queue: [] } });
    this.beginTurn();
  }

  // PRE_CHECK：玩家连招按队列判定；每个敌人只用自己的阶段连招，避免跨敌人拼接触发连招。
  preCheck(commands) {
    const state = this.battleState;
    const target = this.currentTarget();
    const playerResult = this.comboSystem.matchPlayer(commands, {
      bossId: target?.id,
    });

    const bossBonuses = new Map();
    const comboEvents = [...playerResult.events];
    const groups = new Map();
    (state.intent?.items ?? []).forEach((item, globalIndex) => {
      if (!groups.has(item.bossIndex)) groups.set(item.bossIndex, []);
      groups.get(item.bossIndex).push({ item, globalIndex });
    });

    for (const [bossIndex, group] of groups) {
      const enemy = state.enemies[bossIndex];
      const controller = this.turnControllers[bossIndex];
      const phase = controller.bossConfig.phases.find((item) => item.id === enemy.phaseId);
      const result = this.comboSystem.matchBoss(
        group.map((entry) => entry.item),
        { bossId: enemy.id, enabledComboIds: phase?.comboIds ?? [] },
      );
      for (const [localIndex, bonus] of result.bonuses) {
        bossBonuses.set(group[localIndex].globalIndex, bonus);
      }
      comboEvents.push(...result.events);
    }

    return { playerBonuses: playerResult.bonuses, bossBonuses, comboEvents };
  }

  settle(commands, playerBonuses, bossBonuses) {
    const state = this.battleState;
    const intentItems = state.intent?.items ?? [];
    const plan = buildSettlementOrder(intentItems.length, commands.length);

    for (const step of plan) {
      if (state.result) break;

      if (step.actor === 'boss') {
        const item = intentItems[step.index];
        const enemy = state.enemies[item.bossIndex];
        // 该敌人已阵亡 / 破防 / 本回合杀气归零：只跳过它自己的条目，其余敌人继续。
        if (enemy.defeated || enemy.breaking || enemy.rageZeroThisTurn) {
          this.emit('skip', {
            actor: 'boss',
            sourceOpId: `boss_op_${item.seq}`,
            meta: { reason: enemy.defeated ? 'defeated' : 'break', bossIndex: item.bossIndex },
          });
          continue;
        }
        this.resolver.resolveBossAction(enemy, item, bossBonuses.get(step.index));
      } else {
        const command = commands[step.index];
        this.resolver.resolvePlayerCommand(command, playerBonuses.get(step.index), {
          target: this.currentTarget(),
        });
      }

      this.afterAction();
    }
  }

  // 每次结算后同步敌人阵亡、自动换目标与胜负。
  afterAction() {
    const state = this.battleState;

    state.enemies.forEach((enemy, index) => {
      if (enemy.defeated || enemy.hp > 0) return;
      enemy.hp = 0;
      enemy.defeated = true;
      enemy.breaking = false;
      enemy.breakPending = false;
      enemy.rageZeroThisTurn = false;
      this.emit('enemyDefeated', {
        actor: 'player',
        target: 'boss',
        meta: { bossIndex: index, bossId: enemy.id, name: enemy.name },
      });
    });

    if (state.player.hp <= 0) {
      // 被动复活道具（保命丹）：每次致死自动消耗 1 个并满血复活，持有多个可多次触发。
      const reviveItem = this.config.items.items.find(
        (item) => item.reviveOnDeath && this.runState.getItemRemaining(item.id) > 0,
      );
      if (reviveItem) {
        this.runState.consumeItem(reviveItem.id);
        state.player.hp = state.player.maxHp;
        this.emit('heal', {
          actor: 'player',
          target: 'player',
          value: state.player.maxHp,
          meta: {
            hpBefore: 0,
            hpAfter: state.player.maxHp,
            reason: 'revive',
            itemId: reviveItem.id,
            name: reviveItem.name,
          },
        });
      } else {
        state.result = 'lose';
        return;
      }
    }

    if (state.enemies.every((enemy) => enemy.defeated)) {
      state.result = 'win';
      return;
    }

    const target = state.enemies[state.targetIndex];
    if (!target || target.defeated) {
      const nextIndex = state.enemies.findIndex((enemy) => !enemy.defeated);
      if (nextIndex >= 0 && nextIndex !== state.targetIndex) {
        state.targetIndex = nextIndex;
        this.emit('targetChanged', { meta: { targetIndex: nextIndex } });
      }
    }
  }

  turnEnd() {
    const state = this.battleState;
    state.phase = 'TURN_END';

    state.enemies.forEach((enemy, index) => {
      if (enemy.defeated || !enemy.breaking) return;
      if (this.config.battleConfig.boss.break.refillAfterBreak) {
        const before = enemy.rage;
        enemy.rage = enemy.maxRage;
        this.emit('rageChange', {
          actor: 'boss',
          target: 'boss',
          value: round1(enemy.rage - before),
          meta: { side: 'boss', before, after: enemy.rage, reason: 'breakRefill', bossIndex: index },
        });
      }
      enemy.breaking = false;
      enemy.breakPending = false;
      enemy.rageZeroThisTurn = false;
      this.emit('breakEnd', { actor: 'boss', meta: { turn: state.turn, bossIndex: index } });
    });

    this.buffSystem.endTurn();

    // 切换冷却按回合推进：切换当回合不递减，之后每个回合结束减 1。
    // 剩余值即「还需等待的回合数」，为 0 时下一回合才可再次切换。
    if (!state.switchUsedThisTurn && state.switchCooldownRemaining > 0) {
      state.switchCooldownRemaining -= 1;
    }

    this.emit('turnEnd', { meta: { turn: state.turn } });
  }

  // ---- 指令入队与面板 -------------------------------------------------

  getPanelState() {
    return derivePanelState({
      baseOrder: this.battleState.panelOrder,
      specialOrder: this.battleState.specialOrder,
      queue: this.commandQueue,
      switchCooldownRemaining: this.battleState.switchCooldownRemaining,
    });
  }

  resolvePanelBinding(panelKey) {
    const panel = this.config.battleConfig.panel;

    // 键位固定绑定装备位：1.x = 第一把普通武器，2.x = 第二把普通武器。
    for (const group of panel.normalGroup) {
      const weaponId = this.runState.normalWeapons[group.slot - 1];
      if (group.keys.normal === panelKey) return { kind: 'attack', weaponId, attackType: 'normal' };
      if (group.keys.special === panelKey) return { kind: 'attack', weaponId, attackType: 'special' };
    }

    const specialGroup = panel.specialGroup.find((group) => group.key === panelKey);
    if (specialGroup) {
      return { kind: 'attack', weaponId: specialGroup.weaponId, attackType: 'normal' };
    }

    // 药品键位不再生成操作指令：4.x 由 usePotionSlot 即时使用。

    if (panelKey === panel.defendKey) return { kind: 'defend' };
    if (panelKey === panel.switchKey) return { kind: 'switch' };
    return null;
  }

  buildCommand(binding, panelKey) {
    if (binding.kind === 'attack') {
      const weapon = this.weaponsById.get(binding.weaponId);
      if (!weapon) throw new Error(`面板 ${panelKey} 指向未知武器：${binding.weaponId}`);
      const attack = weapon.attacks[binding.attackType];
      if (!attack) throw new Error(`面板 ${panelKey} 指向不存在的攻击：${binding.attackType}`);
      return {
        kind: 'attack',
        panelKey,
        weaponId: weapon.id,
        attackType: binding.attackType,
        sourceId: attack.id,
        resolved: {
          damage: round1(attack.damage),
          rageCost: round1(attack.rageCost),
          bossRageCut: round1(attack.bossRageCut),
          // 只有特殊武器（巨斧 / 弓箭）消耗每场共享次数；不耗杀气。
          consumesSpecialUse: weapon.category === 'special',
          rageFree: weapon.category === 'special',
          heal: null,
        },
        effects: [...(attack.effects || [])],
      };
    }

    if (binding.kind === 'switch') {
      return {
        kind: 'switch',
        panelKey,
        weaponId: this.getPanelState().currentOrder[0],
        attackType: null,
        sourceId: null,
        resolved: { ...EMPTY_RESOLVED },
        effects: [],
      };
    }

    return {
      kind: 'defend',
      panelKey,
      weaponId: null,
      attackType: null,
      sourceId: null,
      resolved: { ...EMPTY_RESOLVED },
      effects: [],
    };
  }

  getAvailability() {
    const panel = this.config.battleConfig.panel;
    const availability = {};
    const allKeys = [
      ...panel.normalGroup.flatMap((group) => [group.keys.normal, group.keys.special]),
      ...panel.specialGroup.map((group) => group.key),
      ...panel.itemGroup.map((group) => group.key),
      panel.defendKey,
      panel.switchKey,
      panel.undoKey,
      panel.submitKey,
    ];
    for (const key of allKeys) availability[key] = false;

    const state = this.battleState;
    const planning = state.phase === 'PLAYER_PLANNING' && !state.result;
    if (!planning) return availability;

    const queued = this.commandQueue.snapshot();

    // 每次候选操作都追加到队尾做一次完整推演：只有推演中「真正被执行」才允许入队。
    const forecastFor = (commands) => {
      const target = this.currentTarget();
      const bonuses = this.comboSystem.matchPlayer(commands, { bossId: target?.id }).bonuses;
      return simulateRage({
        config: this.config,
        player: state.player,
        enemies: state.enemies,
        intentItems: state.intent?.items ?? [],
        commands,
        playerBonuses: bonuses,
        targetIndex: state.targetIndex,
        specialUses: state.specialUses.remaining,
        rageCostReduction: this.buffSystem.total('player', 'rageCostReduction'),
        bossRageCutBonus: this.buffSystem.total('player', 'bossRageCut'),
      });
    };

    const canAttack = (weaponId, attackType) => {
      const weapon = this.weaponsById.get(weaponId);
      if (!weapon) return false;
      const attack = weapon.attacks[attackType];
      if (!attack) return false;
      const candidate = this.buildCommand(
        { kind: 'attack', weaponId, attackType },
        `sim:${weaponId}:${attackType}`,
      );
      const sim = forecastFor([...queued, candidate]);
      return sim.executed[queued.length] === true;
    };

    for (const group of panel.normalGroup) {
      const weaponId = this.runState.normalWeapons[group.slot - 1];
      availability[group.keys.normal] = canAttack(weaponId, 'normal');
      availability[group.keys.special] = canAttack(weaponId, 'special');
    }
    for (const group of panel.specialGroup) {
      availability[group.key] = canAttack(group.weaponId, 'normal');
    }
    panel.itemGroup.forEach((group, index) => {
      const itemId = this.runState.getEquippedItemId(index);
      availability[group.key] = Boolean(itemId) && this.runState.getItemRemaining(itemId) > 0;
    });

    const hasSwitchQueued = queued.some((command) => command.kind === 'switch');
    const queuedDefends = queued.filter((command) => command.kind === 'defend').length;
    availability[panel.defendKey] = queuedDefends < state.player.blockUsesRemaining;
    availability[panel.switchKey] =
      state.switchCooldownRemaining === 0 && !state.switchUsedThisTurn && !hasSwitchQueued;
    availability[panel.undoKey] = queued.length > 0;
    availability[panel.submitKey] = true;
    return availability;
  }

  enqueue(panelKey) {
    const state = this.battleState;
    if (state.result || state.phase !== 'PLAYER_PLANNING') {
      return { ok: false, reason: '当前不在排布阶段' };
    }
    const availability = this.getAvailability();
    if (!availability[panelKey]) {
      return { ok: false, reason: '按钮当前不可用' };
    }
    const binding = this.resolvePanelBinding(panelKey);
    if (!binding) return { ok: false, reason: '面板键位不存在' };

    const command = this.commandQueue.push(this.buildCommand(binding, panelKey));
    this.emit('queueChanged', { meta: { queue: this.commandQueue.snapshot() } });
    return { ok: true, command };
  }

  undo() {
    const state = this.battleState;
    if (state.result || state.phase !== 'PLAYER_PLANNING') {
      return { ok: false, reason: '当前不在排布阶段' };
    }
    const removed = this.commandQueue.undo();
    this.emit('queueChanged', { meta: { queue: this.commandQueue.snapshot() } });
    return { ok: Boolean(removed), command: removed };
  }

  // 顶部道具栏：仅在玩家排布阶段可点用；立即生效，不占操作队列。
  useItemBarSlot(index) {
    const state = this.battleState;
    if (!state || state.result) return { ok: false, reason: 'ended' };
    if (state.phase !== 'PLAYER_PLANNING') return { ok: false, reason: 'phase' };
    const slotItemId = this.runState.getItemBarSlot(index);
    if (!slotItemId) return { ok: false, reason: 'empty' };
    // 被动道具由引擎在触发条件满足时消耗，不允许玩家主动使用。
    if (this.itemsById.get(slotItemId)?.passive) return { ok: false, reason: 'passive' };
    this.runState.removeItemBarSlot(index);
    this.applyConsumableEffect(slotItemId, { slot: index, source: 'itemBar' });
    return { ok: true, snapshot: this.getSnapshot() };
  }

  // 药品槽（4.1 / 4.2）：点击立即使用并消耗次数，不进入操作队列。
  usePotionSlot(index) {
    const state = this.battleState;
    if (!state || state.result) return { ok: false, reason: 'ended' };
    if (state.phase !== 'PLAYER_PLANNING') return { ok: false, reason: 'phase' };
    const itemId = this.runState.getEquippedItemId(index);
    if (!itemId) return { ok: false, reason: 'empty' };
    if (this.itemsById.get(itemId)?.passive) return { ok: false, reason: 'passive' };
    if (!this.runState.consumeItem(itemId)) return { ok: false, reason: 'empty' };
    this.applyConsumableEffect(itemId, { slot: index, source: 'potion' });
    return { ok: true, itemId, snapshot: this.getSnapshot() };
  }

  // 回血 / 立刻削气 / battleEffects 的公共结算；药品与道具栏共用。
  applyConsumableEffect(itemId, meta = {}) {
    const state = this.battleState;
    const item = this.itemsById.get(itemId);
    const heal = round1(item?.heal ?? 0);
    if (heal > 0) {
      const player = state.player;
      const before = player.hp;
      player.hp = round1(Math.min(player.maxHp, round1(before + heal)));
      // 满血时不派发 0 点治疗事件，保留道具已使用的提示即可。
      if (player.hp !== before) {
        this.emit('heal', {
          actor: 'player',
          target: 'player',
          value: round1(player.hp - before),
          meta: {
            itemId,
            name: item?.name ?? itemId,
            hpBefore: before,
            hpAfter: player.hp,
            ...meta,
          },
        });
      }
    }

    const rageCut = round1(item?.enemyRageCut ?? 0);
    if (rageCut > 0) {
      const current = state.enemies[state.targetIndex];
      const targetIndex = current && !current.defeated
        ? state.targetIndex
        : state.enemies.findIndex((enemy) => !enemy.defeated);
      const enemy = state.enemies[targetIndex];
      if (enemy) {
        const result = this.rageSystem.cutBossRage(enemy, rageCut);
        if (result.before !== result.after) {
          this.emit('rageChange', {
            actor: 'player',
            target: 'boss',
            value: round1(result.after - result.before),
            meta: {
              side: 'boss',
              before: result.before,
              after: result.after,
              reason: 'item',
              bossIndex: targetIndex,
              itemId,
            },
          });
        }
        // 归零后沿用现有破防规则：本回合跳过剩余意图，下回合轮空。
        if (result.zeroed && !enemy.breaking) enemy.breakPending = true;
      }
    }

    // 符咒 / 持续类道具：把配置中的战斗效果转为运行时 Buff。
    if (item?.battleEffects?.length) this.buffSystem.applyItem(item);
    this.emit('itemUsed', {
      actor: 'player',
      target: 'player',
      meta: { itemId, name: item?.name ?? itemId, ...meta },
    });
  }

  discardItemBarSlot(index) {
    const itemId = this.runState.removeItemBarSlot(index);
    if (!itemId) return { ok: false, reason: 'empty' };
    return { ok: true, snapshot: this.getSnapshot() };
  }

  getSnapshot() {
    const state = this.battleState;
    const target = state.enemies[state.targetIndex] ?? state.enemies[0];
    // 面板展示的实际耗气：叠加凝神散等整场减耗 Buff，UI 不自行计算。
    const panelState = this.getPanelState();
    const activeWeapon = this.weaponsById.get(panelState.activeWeaponId);
    const costReduction = this.buffSystem.total('player', 'rageCostReduction');
    const costOf = (type) =>
      Math.max(0, round1((activeWeapon?.attacks?.[type]?.rageCost ?? 0) - costReduction));
    return {
      turn: state.turn,
      phase: state.phase,
      bossId: target.id,
      bossName: target.name,
      phaseId: state.phaseId,
      result: state.result,
      targetIndex: state.targetIndex,
      player: {
        hp: state.player.hp,
        maxHp: state.player.maxHp,
        rage: state.player.rage,
        maxRage: state.player.maxRage,
        block: state.player.block,
        blockUsesRemaining: state.player.blockUsesRemaining,
      },
      enemies: state.enemies.map((enemy, index) => ({
        index,
        id: enemy.id,
        name: enemy.name,
        hp: enemy.hp,
        maxHp: enemy.maxHp,
        rage: enemy.rage,
        maxRage: enemy.maxRage,
        block: enemy.block,
        maxBlock: enemy.maxBlock,
        breaking: enemy.breaking,
        defeated: enemy.defeated,
      })),
      // 兼容单敌人读法：boss 指向当前锁定目标。
      boss: {
        hp: target.hp,
        maxHp: target.maxHp,
        rage: target.rage,
        maxRage: target.maxRage,
        block: target.block,
        maxBlock: target.maxBlock,
        breaking: target.breaking,
      },
      intent: deepClone(state.intent),
      queue: this.commandQueue.snapshot(),
      itemBar: [...this.runState.itemBar],
      panel: {
        ...panelState,
        normalWeapons: [...this.runState.normalWeapons],
        itemIds: [...this.runState.equippedItemIds],
        attackCosts: { normal: costOf('normal'), special: costOf('special') },
        // 当前武器可用连招，供左下角出招表展示。
        combos: this.getWeaponCombos(),
        // 悬停预览：按键 → 该操作在当前队列下会产生的数值，UI 只格式化不计算。
        previews: this.getPanelPreviews(),
      },
      equipment: {
        normalWeapons: [...this.runState.normalWeapons],
        specialWeapons: [...this.runState.specialWeapons],
      },
      buffs: deepClone(state.buffs),
      specialUses: { ...state.specialUses },
      items: this.config.items.items.map((item) => ({
        id: item.id,
        name: item.name,
        heal: item.heal,
        usesPerBattle: item.usesPerBattle,
        remaining: this.runState.getItemRemaining(item.id),
      })),
      availability: this.getAvailability(),
      rageForecast: this.getRageForecast(),
      scaling: { ...state.scaling },
    };
  }

  // 当前手持武器可用的玩家连招（含全局连招），供战斗界面左下角出招表渲染。
  getWeaponCombos() {
    // 出招表覆盖面板两把普通武器与两把特殊武器，切换武器后不会丢掉另一把的连招。
    const weaponIds = [...this.runState.normalWeapons, ...this.runState.specialWeapons];
    const comboIds = [];
    for (const weaponId of weaponIds) {
      const weapon = this.config.weapons.weapons.find((entry) => entry.id === weaponId);
      for (const comboId of weapon?.comboIds ?? []) {
        if (!comboIds.includes(comboId)) comboIds.push(comboId);
      }
    }
    return comboIds
      .map((comboId) => this.config.combos.combos.find((combo) => combo.id === comboId))
      .filter((combo) => combo && combo.owner === 'player')
      .map((combo) => ({
        id: combo.id,
        name: combo.name,
        pattern: [...combo.pattern],
        // 武器限定连招（如巨斧三连）需要按位显示武器名，UI 不做二次推断。
        patternWeapons: [...(combo.patternWeapons ?? [])],
        damageMultiplier: combo.bonus?.damageMultiplier ?? 1,
        extraBossRageCut: combo.bonus?.extraBossRageCut ?? 0,
      }));
  }

  // 面板按键的数值预览：把候选操作接到当前队列末尾，复用连招与 Buff 规则计算。
  getPanelPreviews() {
    const state = this.battleState;
    const panel = this.config.battleConfig.panel;
    const previews = {};
    if (state.phase !== 'PLAYER_PLANNING' || state.result) return previews;

    const queued = this.commandQueue.snapshot();
    const target = this.currentTarget();
    const enemyDamageTaken = this.buffSystem.total('boss', 'enemyDamageTaken');
    const bossRageCutBonus = this.buffSystem.total('player', 'bossRageCut');
    const costReduction = this.buffSystem.total('player', 'rageCostReduction');
    const comboDamage = this.buffSystem.total('player', 'comboDamage');

    const addAttack = (binding, key) => {
      const command = this.buildCommand(binding, key);
      const { bonuses } = this.comboSystem.matchPlayer([...queued, command], {
        bossId: target?.id,
      });
      const bonus = bonuses.get(queued.length) ?? null;
      previews[key] = {
        kind: 'attack',
        weaponId: command.weaponId,
        attackType: command.attackType,
        damage: round1(
          command.resolved.damage * (bonus?.damageMultiplier ?? 1) +
            (bonus ? comboDamage : 0) +
            enemyDamageTaken,
        ),
        rageCost: command.resolved.rageFree
          ? 0
          : Math.max(0, round1(command.resolved.rageCost - costReduction)),
        bossRageCut: round1(
          command.resolved.bossRageCut + (bonus?.extraBossRageCut ?? 0) + bossRageCutBonus,
        ),
        consumesSpecialUse: Boolean(command.resolved.consumesSpecialUse),
        comboName: bonus?.name ?? null,
      };
    };

    for (const group of panel.normalGroup) {
      const weaponId = this.runState.normalWeapons[group.slot - 1];
      addAttack({ kind: 'attack', weaponId, attackType: 'normal' }, group.keys.normal);
      addAttack({ kind: 'attack', weaponId, attackType: 'special' }, group.keys.special);
    }
    for (const group of panel.specialGroup) {
      addAttack({ kind: 'attack', weaponId: group.weaponId, attackType: 'normal' }, group.key);
    }

    const queuedDefends = queued.filter((command) => command.kind === 'defend').length;
    previews[panel.defendKey] = {
      kind: 'defend',
      blockGain: this.config.battleConfig.player.block.gainPerUse,
      usesRemaining: Math.max(0, state.player.blockUsesRemaining - queuedDefends),
    };

    previews[panel.switchKey] = {
      kind: 'switch',
      toWeaponId: this.getPanelState().currentOrder[1] ?? null,
    };

    return previews;
  }

  // 排布阶段的杀气预演结果，用于 UI 提前展示结算后的剩余杀气。
  getRageForecast() {
    const state = this.battleState;
    if (state.phase !== 'PLAYER_PLANNING' || state.result) return null;
    const commands = this.commandQueue.snapshot();
    const target = this.currentTarget();
    const bonuses = this.comboSystem.matchPlayer(commands, { bossId: target?.id }).bonuses;
    const sim = simulateRage({
      config: this.config,
      player: state.player,
      enemies: state.enemies,
      intentItems: state.intent?.items ?? [],
      commands,
      playerBonuses: bonuses,
      targetIndex: state.targetIndex,
      specialUses: state.specialUses.remaining,
      rageCostReduction: this.buffSystem.total('player', 'rageCostReduction'),
      bossRageCutBonus: this.buffSystem.total('player', 'bossRageCut'),
    });
    return {
      playerRage: sim.playerRage,
      playerRageLocked: sim.playerRageLocked,
      enemies: sim.enemies,
      specialUsesRemaining: sim.specialUsesRemaining,
    };
  }
}
