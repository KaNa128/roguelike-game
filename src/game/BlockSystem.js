// 格挡值系统：玩家与敌人各自独立，每回合清零；受伤时优先扣盾，盾不足再扣血。

import { round1 } from '../utils/math.js';

export class BlockSystem {
  constructor({ config, battleState, emit }) {
    this.config = config;
    this.state = battleState;
    this.emit = emit;
  }

  playerConfig() {
    return this.config.battleConfig.player.block;
  }

  // 回合开始：双方格挡值清零，玩家格挡次数恢复。
  startTurn() {
    const player = this.state.player;
    player.block = 0;
    player.blockUsesRemaining = this.playerConfig().usesPerTurn;
    for (const enemy of this.state.enemies) {
      enemy.block = 0;
    }
  }

  gainPlayerBlock() {
    const player = this.state.player;
    if (player.blockUsesRemaining <= 0) return null;

    const gain = this.playerConfig().gainPerUse;
    const before = player.block;
    player.block = round1(before + gain);
    player.blockUsesRemaining -= 1;
    this.emit('blockChange', {
      actor: 'player',
      target: 'player',
      value: round1(player.block - before),
      meta: {
        side: 'player',
        before,
        after: player.block,
        reason: 'gain',
        usesRemaining: player.blockUsesRemaining,
      },
    });
    return { before, after: player.block };
  }

  gainEnemyBlock(enemy, gain) {
    if (!enemy || gain <= 0) return null;
    const before = enemy.block;
    enemy.block = round1(Math.min(enemy.maxBlock, before + gain));
    this.emit('blockChange', {
      actor: 'boss',
      target: 'boss',
      value: round1(enemy.block - before),
      meta: {
        side: 'boss',
        bossIndex: this.state.enemies.indexOf(enemy),
        before,
        after: enemy.block,
        reason: 'gain',
      },
    });
    return { before, after: enemy.block };
  }

  // 玩家受伤：先扣玩家格挡值，返回穿透到血量的伤害。
  absorbPlayer(damage) {
    const player = this.state.player;
    const absorbed = round1(Math.min(player.block, damage));
    if (absorbed > 0) {
      const before = player.block;
      player.block = round1(player.block - absorbed);
      this.emit('blockChange', {
        actor: 'boss',
        target: 'player',
        value: round1(player.block - before),
        meta: { side: 'player', before, after: player.block, reason: 'absorb' },
      });
    }
    return { absorbed, hpDamage: round1(Math.max(0, damage - absorbed)) };
  }

  // 敌人受伤：先扣该敌人的格挡值，返回穿透到血量的伤害。
  absorbEnemy(enemy, damage) {
    const absorbed = round1(Math.min(enemy.block, damage));
    if (absorbed > 0) {
      const before = enemy.block;
      enemy.block = round1(enemy.block - absorbed);
      this.emit('blockChange', {
        actor: 'player',
        target: 'boss',
        value: round1(enemy.block - before),
        meta: {
          side: 'boss',
          bossIndex: this.state.enemies.indexOf(enemy),
          before,
          after: enemy.block,
          reason: 'absorb',
        },
      });
    }
    return { absorbed, hpDamage: round1(Math.max(0, damage - absorbed)) };
  }
}
