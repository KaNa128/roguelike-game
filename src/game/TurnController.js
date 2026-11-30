// 回合调度：单个敌人的意图生成与缩放；交替结算顺序由纯函数生成。
// 多敌人时每个敌人各自持有一个 TurnController，由 BattleEngine 统一拼接。

export function buildSettlementOrder(bossCount, playerCount) {
  const order = [];
  let boss = 0;
  let player = 0;
  while (boss < bossCount || player < playerCount) {
    if (boss < bossCount) {
      order.push({ actor: 'boss', index: boss });
      boss += 1;
    }
    if (player < playerCount) {
      order.push({ actor: 'player', index: player });
      player += 1;
    }
  }
  return order;
}

export class TurnController {
  constructor({ bossAI, bossConfig }) {
    this.bossAI = bossAI;
    this.bossConfig = bossConfig;
  }

  setScaling(scaling) {
    this.bossAI.setScaling(scaling);
  }

  generateIntent(turn, enemy) {
    return this.bossAI.createIntent({
      turn,
      hp: enemy.hp,
      maxHp: enemy.maxHp,
    });
  }
}
