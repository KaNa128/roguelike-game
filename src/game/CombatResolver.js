// 单条操作结算：攻击 / 防御 / 药品 / 切换，产出 SettlementEvent。
// 只读指令快照与当前战斗状态，不访问 DOM。

import { round1 } from '../utils/math.js';

export class CombatResolver {
  constructor({ config, battleState, rageSystem, blockSystem, buffSystem, emit }) {
    this.config = config;
    this.state = battleState;
    this.rageSystem = rageSystem;
    this.blockSystem = blockSystem;
    this.buffSystem = buffSystem;
    this.emit = emit;
    this.attacksById = new Map();
    for (const weapon of config.weapons.weapons) {
      for (const attack of Object.values(weapon.attacks)) {
        this.attacksById.set(attack.id, attack);
      }
    }
  }

  tickSwitchCooldown() {
    if (this.state.switchCooldownRemaining > 0) {
      this.state.switchCooldownRemaining -= 1;
    }
  }

  bossIndexOf(enemy) {
    return this.state.enemies.indexOf(enemy);
  }

  resolveBossAction(enemy, item, bonus) {
    const player = this.state.player;
    const bossIndex = this.bossIndexOf(enemy);

    // 敌人格挡：只增加自身格挡值，不造成伤害、不削玩家杀气。
    if (item.opType === 'defend') {
      this.blockSystem.gainEnemyBlock(enemy, item.blockGain ?? 0);
      this.emit('defendAction', {
        actor: 'boss',
        target: 'boss',
        sourceOpId: `boss_op_${item.seq}`,
        meta: { bossIndex, blockGain: item.blockGain ?? 0, animDurationMs: item.animDurationMs },
      });
      return { defended: true, damage: 0 };
    }

    // 受伤修正：铁骨符 / 金钟罩符为负，猛攻符为正；减到 0 以下按 0 处理。
    const mitigation = this.buffSystem.total('player', 'damageTaken');
    const damage = Math.max(0, round1(item.damage * (bonus?.damageMultiplier ?? 1) + mitigation));
    const { absorbed, hpDamage } = this.blockSystem.absorbPlayer(damage);
    const hpBefore = player.hp;
    player.hp = round1(Math.max(0, round1(hpBefore - hpDamage)));
    this.emit('damage', {
      actor: 'boss',
      target: 'player',
      sourceOpId: `boss_op_${item.seq}`,
      value: damage,
      meta: {
        hpBefore,
        hpAfter: player.hp,
        absorbed,
        hpDamage,
        animDurationMs: item.animDurationMs,
        bossIndex,
      },
    });

    const rage = this.rageSystem.cutPlayerRage(item.playerRageCut);
    this.emit('rageChange', {
      actor: 'boss',
      target: 'player',
      value: round1(rage.after - rage.before),
      meta: { side: 'player', before: rage.before, after: rage.after, reason: 'bossAttack', bossIndex },
    });

    return { defended: false, damage };
  }

  resolvePlayerCommand(command, bonus, { target = null } = {}) {
    switch (command.kind) {
      case 'attack':
        return this.resolveAttack(command, bonus, target);
      case 'defend': {
        const gained = this.blockSystem.gainPlayerBlock();
        this.tickSwitchCooldown();
        return { executed: Boolean(gained) };
      }
      case 'switch':
        return this.resolveSwitch(command);
      default:
        throw new Error(`CombatResolver: 未知指令类型 ${command.kind}`);
    }
  }

  resolveAttack(command, bonus, target) {
    if (!target || target.defeated || target.hp <= 0) {
      throw new Error('CombatResolver.resolveAttack: 目标不可用');
    }
    const boss = target;
    const bossIndex = this.bossIndexOf(boss);
    // 特殊武器（巨斧 / 弓箭）消耗每场共享次数，不消耗杀气。
    const consumesSpecialUse = Boolean(command.resolved.consumesSpecialUse);
    if (consumesSpecialUse && this.state.specialUses.remaining <= 0) {
      this.emit('skip', {
        actor: 'player',
        sourceOpId: command.opId,
        meta: { reason: 'specialUsesEmpty', panelKey: command.panelKey },
      });
      return { executed: false, skipped: true };
    }

    if (!command.resolved.rageFree) {
      // 凝神散：本场所有攻击耗气按固定值下调，最低 0。
      const costReduction = this.buffSystem.total('player', 'rageCostReduction');
      const rage = this.rageSystem.payPlayerRage(
        Math.max(0, round1(command.resolved.rageCost - costReduction)),
      );

      if (rage.status !== 'paid') {
        this.emit('skip', {
          actor: 'player',
          sourceOpId: command.opId,
          meta: { reason: 'rageZero', panelKey: command.panelKey },
        });
        this.emit('rageChange', {
          actor: 'player',
          target: 'player',
          value: round1(rage.after - rage.before),
          meta: {
            side: 'player',
            before: rage.before,
            after: rage.after,
            reason: rage.status === 'refill' ? 'zeroRefill' : 'rageLocked',
          },
        });
        return { executed: false, skipped: true };
      }

      if (rage.before !== rage.after) {
        this.emit('rageChange', {
          actor: 'player',
          target: 'player',
          value: round1(rage.after - rage.before),
          meta: { side: 'player', before: rage.before, after: rage.after, reason: 'attackCost' },
        });
      }
    }

    if (consumesSpecialUse) {
      const before = this.state.specialUses.remaining;
      this.state.specialUses.remaining = Math.max(0, before - 1);
      this.emit('specialUsesChange', {
        actor: 'player',
        value: this.state.specialUses.remaining,
        meta: { before, after: this.state.specialUses.remaining },
      });
    }

    const attack = this.attacksById.get(command.sourceId);
    // 战意符 / 猛攻符只加成「触发连招的那一段」；蚀心毒囊对所有玩家攻击生效。
    const comboFlat = bonus ? this.buffSystem.total('player', 'comboDamage') : 0;
    const enemyFlat = this.buffSystem.total('boss', 'enemyDamageTaken');
    const damage = round1(
      command.resolved.damage * (bonus?.damageMultiplier ?? 1) + comboFlat + enemyFlat,
    );
    const { absorbed, hpDamage } = this.blockSystem.absorbEnemy(boss, damage);
    const hpBefore = boss.hp;
    boss.hp = round1(Math.max(0, round1(hpBefore - hpDamage)));
    this.emit('damage', {
      actor: 'player',
      target: 'boss',
      sourceOpId: command.opId,
      value: damage,
      meta: {
        hpBefore,
        hpAfter: boss.hp,
        absorbed,
        hpDamage,
        animDurationMs: attack?.animDurationMs ?? 0,
        bossIndex,
        // 回放时按该指令的武器播放 GIF，不受后续切换影响。
        weaponId: command.weaponId,
      },
    });

    const cut = round1(
      command.resolved.bossRageCut +
        (bonus?.extraBossRageCut ?? 0) +
        this.buffSystem.total('player', 'bossRageCut'),
    );
    const bossRage = this.rageSystem.cutBossRage(boss, cut);
    if (bossRage.before !== bossRage.after) {
      this.emit('rageChange', {
        actor: 'player',
        target: 'boss',
        value: round1(bossRage.after - bossRage.before),
        meta: {
          side: 'boss',
          before: bossRage.before,
          after: bossRage.after,
          reason: 'attack',
          bossIndex,
        },
      });
    }
    if (bossRage.zeroed && !boss.breaking) boss.breakPending = true;

    this.tickSwitchCooldown();
    return { executed: true, damage, bossRageCut: cut };
  }

  resolveSwitch(command) {
    const state = this.state;
    const player = state.player;
    const fromWeaponId = state.panelOrder[0];
    [state.panelOrder[0], state.panelOrder[1]] = [state.panelOrder[1], state.panelOrder[0]];
    state.switchCooldownRemaining = this.config.battleConfig.switch.cooldownOps;
    state.switchUsedThisTurn = true;

    // 切换视为主动调息：杀气回满并解除本回合归零锁定，但不重置已用的归零回满次数。
    const before = player.rage;
    player.rage = player.maxRage;
    player.rageLocked = false;
    if (before !== player.rage) {
      this.emit('rageChange', {
        actor: 'player',
        target: 'player',
        value: round1(player.rage - before),
        meta: { side: 'player', before, after: player.rage, reason: 'switchRefill' },
      });
    }

    this.emit('switch', {
      actor: 'player',
      sourceOpId: command.opId,
      meta: { fromWeaponId, toWeaponId: state.panelOrder[0] },
    });
    return { executed: true };
  }
}
