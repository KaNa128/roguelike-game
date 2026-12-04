// BattleState：单场战斗运行时状态，可整体丢弃而不影响 RunState。
// 多敌人按站位从左到右排列，各自持有独立血量、杀气、阶段与破防状态。

import { round1 } from '../utils/math.js';

export class BattleState {
  constructor({ config, bossConfigs, runState, scaling }) {
    if (!Array.isArray(bossConfigs) || bossConfigs.length === 0) {
      throw new Error('BattleState: bossConfigs 不能为空');
    }
    const floor = Math.max(1, scaling?.floor ?? 1);
    const playerConfig = config.battleConfig.player;

    this.enemies = bossConfigs.map((bossConfig) => {
      const hpScale = 1 + bossConfig.scaling.hpPerFloor * (floor - 1);
      const damageScale = 1 + bossConfig.scaling.damagePerFloor * (floor - 1);
      const rageScale = 1 + bossConfig.scaling.ragePerFloor * (floor - 1);
      const maxHp = round1(bossConfig.maxHp * hpScale);
      const maxRage = round1(bossConfig.maxRage * rageScale);
      return {
        id: bossConfig.id,
        name: bossConfig.name,
        hp: maxHp,
        maxHp,
        rage: maxRage,
        maxRage,
        block: 0,
        maxBlock: bossConfig.maxBlock ?? 0,
        breaking: false,
        breakPending: false,
        rageZeroThisTurn: false,
        defeated: false,
        phaseId: bossConfig.phases[0]?.id ?? null,
        scaling: { floor, damageScale, rageScale },
      };
    });

    // 玩家攻击锁定目标；默认最左敌人。
    this.targetIndex = 0;
    this.turn = 0;
    this.phase = 'BOSS_INTENT';
    this.phaseId = this.enemies[0].phaseId;
    this.scaling = { ...this.enemies[0].scaling };

    const maxRage = playerConfig.maxRage + (runState.maxRageBonus ?? 0);
    this.player = {
      hp: runState.hp,
      maxHp: runState.maxHp,
      rage: maxRage,
      maxRage,
      block: 0,
      blockUsesRemaining: playerConfig.block.usesPerTurn,
      zeroRageRefills: 0,
      rageLocked: false,
    };

    // 特殊武器（巨斧 / 弓箭）共享次数池，每场初始 5 次且不恢复。
    this.specialUses = {
      remaining: config.battleConfig.specialUses.initial,
      initial: config.battleConfig.specialUses.initial,
    };

    this.intent = null;
    this.panelOrder = [...runState.normalWeapons];
    this.specialOrder = [...runState.specialWeapons];
    this.switchCooldownRemaining = 0;
    // 每回合只允许切换一次；撤回只影响预演，不影响已执行记录。
    this.switchUsedThisTurn = false;
    // 道具 Buff / Debuff：boss 列表对全体敌人生效，由 BuffSystem 维护。
    this.buffs = { player: [], boss: [] };
    this.result = null;
  }
}
