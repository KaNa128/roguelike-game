// 杀气预演：入队时在克隆状态上按真实结算顺序推演，不修改战斗状态。
// 用于排布阶段判断「追加这条操作后是否真的能执行」，并预知结算后的双方杀气。

import { round1 } from '../utils/math.js';
import { buildSettlementOrder } from './TurnController.js';

export function simulateRage({
  config,
  player,
  enemies,
  intentItems = [],
  commands = [],
  playerBonuses = null,
  targetIndex = 0,
  specialUses = 0,
  rageCostReduction = 0,
  bossRageCutBonus = 0,
}) {
  const zeroRage = config.battleConfig.player.zeroRage;

  const p = {
    rage: player.rage,
    maxRage: player.maxRage,
    zeroRageRefills: player.zeroRageRefills ?? 0,
    rageLocked: Boolean(player.rageLocked),
  };
  const list = enemies.map((enemy) => ({
    rage: enemy.rage,
    breaking: Boolean(enemy.breaking),
    rageZeroThisTurn: Boolean(enemy.rageZeroThisTurn),
    breakPending: Boolean(enemy.breakPending),
    defeated: Boolean(enemy.defeated),
  }));
  let uses = specialUses;
  const executed = new Array(commands.length).fill(false);

  const cutPlayerRage = (amount) => {
    if (!amount) return;
    p.rage = round1(Math.max(0, round1(p.rage - amount)));
  };

  const cutEnemyRage = (enemy, amount) => {
    if (!enemy) return;
    if (amount > 0) enemy.rage = round1(Math.max(0, round1(enemy.rage - amount)));
    if (enemy.rage <= 0) {
      enemy.rage = 0;
      enemy.rageZeroThisTurn = true;
    }
  };

  // 与 RageSystem.payPlayerRage 保持一致：paid 执行，refill / locked 跳过。
  const payPlayerRage = (cost) => {
    if (!p.rageLocked && p.rage > zeroRage.threshold && p.rage >= cost) {
      p.rage = round1(p.rage - cost);
      return 'paid';
    }
    if (!p.rageLocked && p.zeroRageRefills < zeroRage.refillPerTurn) {
      p.zeroRageRefills += 1;
      p.rage = p.maxRage;
      return 'refill';
    }
    p.rageLocked = true;
    p.rage = 0;
    return 'locked';
  };

  const plan = buildSettlementOrder(intentItems.length, commands.length);

  for (const step of plan) {
    if (step.actor === 'boss') {
      const item = intentItems[step.index];
      if (!item) continue;
      const enemy = list[item.bossIndex ?? 0];
      if (!enemy || enemy.defeated || enemy.breaking || enemy.rageZeroThisTurn) continue;

      // 敌人格挡不造成伤害，也不削玩家杀气。
      if (item.opType === 'defend') continue;
      cutPlayerRage(item.playerRageCut);
      continue;
    }

    const command = commands[step.index];
    if (command?.kind === 'switch') {
      // 切换主动调息：回满并解除归零锁定，不重置本回合已用的归零回满次数。
      p.rage = p.maxRage;
      p.rageLocked = false;
      executed[step.index] = true;
      continue;
    }
    if (!command || command.kind !== 'attack') {
      executed[step.index] = Boolean(command);
      continue;
    }

    const consumesSpecialUse = Boolean(command.resolved?.consumesSpecialUse);
    // 特殊武器不消耗杀气，因此不受归零 / 锁定影响。
    const rageFree = Boolean(command.resolved?.rageFree);
    if (consumesSpecialUse && uses <= 0) continue;

    const cost = Math.max(0, round1(command.resolved.rageCost - rageCostReduction));
    if (!rageFree && payPlayerRage(cost) !== 'paid') continue;
    if (consumesSpecialUse) uses -= 1;
    executed[step.index] = true;

    const enemy = list[targetIndex];
    const bonus = playerBonuses?.get?.(step.index);
    const cut = round1(
      command.resolved.bossRageCut + (bonus?.extraBossRageCut ?? 0) + bossRageCutBonus,
    );
    cutEnemyRage(enemy, cut);
    if (enemy && enemy.rage <= 0 && !enemy.breaking) enemy.breakPending = true;
  }

  return {
    playerRage: p.rage,
    playerRageLocked: p.rageLocked,
    zeroRageRefills: p.zeroRageRefills,
    specialUsesRemaining: uses,
    enemies: list.map((enemy, index) => ({
      index,
      rage: enemy.rage,
      rageZeroThisTurn: enemy.rageZeroThisTurn,
      breakPending: enemy.breakPending,
    })),
    executed,
  };
}
