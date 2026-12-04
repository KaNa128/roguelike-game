// 战斗道具的 Buff / Debuff：施加、修正值汇总、回合开始结算与到期清理。
// 只读写 BattleState.buffs，数值全部来自 items.json 的 battleEffects。

import { round1 } from '../utils/math.js';

export class BuffSystem {
  constructor({ battleState, emit }) {
    this.state = battleState;
    this.emit = emit;
  }

  list(side) {
    return this.state.buffs[side] ?? [];
  }

  // 同类 Buff 的修正值累加，供伤害 / 杀气 / 耗气计算使用。
  total(side, kind) {
    return round1(
      this.list(side).reduce((sum, buff) => (buff.kind === kind ? sum + buff.value : sum), 0),
    );
  }

  // 使用道具时把配置里的 battleEffects 转成运行时 Buff。
  applyItem(item) {
    const effects = item?.battleEffects ?? [];
    for (const effect of effects) {
      const side = effect.kind === 'enemyDamageTaken' ? 'boss' : 'player';
      const remainingTurns = effect.duration === 'battle'
        ? null
        : Math.max(1, Math.floor(effect.durationTurns ?? 1));
      const buff = {
        itemId: item.id,
        name: item.name,
        description: item.desc ?? '',
        kind: effect.kind,
        value: round1(effect.value ?? 0),
        remainingTurns,
      };
      this.list(side).push(buff);
      this.emit('buffApplied', {
        actor: 'player',
        target: side === 'boss' ? 'boss' : 'player',
        meta: { side, buff: { ...buff }, itemId: item.id },
      });
    }
  }

  // 回合开始：持续恢复 / 持续格挡先于玩家操作生效。
  beginTurn() {
    const player = this.state.player;
    const heal = this.total('player', 'turnStartHeal');
    if (heal > 0) {
      const before = player.hp;
      player.hp = round1(Math.min(player.maxHp, round1(before + heal)));
      if (player.hp !== before) {
        this.emit('heal', {
          actor: 'player',
          target: 'player',
          value: round1(player.hp - before),
          meta: { hpBefore: before, hpAfter: player.hp, reason: 'buff' },
        });
      }
    }

    const block = this.total('player', 'turnStartBlock');
    if (block > 0) {
      const before = player.block;
      player.block = round1(before + block);
      this.emit('blockChange', {
        actor: 'player',
        target: 'player',
        value: round1(player.block - before),
        meta: { side: 'player', before, after: player.block, reason: 'buff' },
      });
    }
  }

  // 回合结束：有限回合数的 Buff 递减，归零移除；整场 Buff 保留。
  endTurn() {
    for (const side of ['player', 'boss']) {
      const list = this.list(side);
      for (let index = list.length - 1; index >= 0; index -= 1) {
        const buff = list[index];
        if (buff.remainingTurns === null) continue;
        buff.remainingTurns -= 1;
        if (buff.remainingTurns > 0) continue;
        list.splice(index, 1);
        this.emit('buffExpired', {
          actor: 'player',
          target: side === 'boss' ? 'boss' : 'player',
          meta: { side, buff: { ...buff } },
        });
      }
    }
  }

  // 保命丹：每场首次致死时拦截，返回是否触发。
  consumeDeathSave() {
    const list = this.list('player');
    const index = list.findIndex((buff) => buff.kind === 'deathSave' && buff.value > 0);
    if (index < 0) return null;
    const [buff] = list.splice(index, 1);
    this.emit('buffExpired', {
      actor: 'player',
      target: 'player',
      meta: { side: 'player', buff: { ...buff }, reason: 'deathSave' },
    });
    return buff;
  }
}
