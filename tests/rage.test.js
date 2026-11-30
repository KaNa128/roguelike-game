import { RageSystem } from '../src/game/RageSystem.js';
import { simulateRage } from '../src/game/RageForecast.js';
import { test, assert, assertEqual, assertClose } from './runner.js';

const config = {
  battleConfig: {
    player: {
      zeroRage: { threshold: 0, refillPerTurn: 1 },
    },
  },
};

function makeState(rage = 10) {
  return {
    player: { rage, maxRage: 10, zeroRageRefills: 0, rageLocked: false },
    enemies: [{ rage: 30, maxRage: 30, rageZeroThisTurn: false, breaking: false, defeated: false }],
  };
}

test('正常支付杀气', () => {
  const state = makeState();
  const system = new RageSystem({ config, battleState: state });
  const result = system.payPlayerRage(3);
  assertEqual(result.status, 'paid', '支付状态');
  assertClose(state.player.rage, 7, '剩余杀气');
});

test('首次归零跳过并立刻回满', () => {
  const state = makeState();
  const system = new RageSystem({ config, battleState: state });
  const result = system.payPlayerRage(11);
  assertEqual(result.status, 'refill', '首次不足应回满');
  assertClose(state.player.rage, 10, '回满后杀气');
  assertEqual(state.player.zeroRageRefills, 1, '回满次数');
});

test('二次归零锁定本回合剩余耗气操作', () => {
  const state = makeState();
  const system = new RageSystem({ config, battleState: state });
  system.payPlayerRage(11);
  const second = system.payPlayerRage(11);
  assertEqual(second.status, 'locked', '二次归零应锁定');
  assertClose(state.player.rage, 0, '锁定后杀气');
  const third = system.payPlayerRage(1);
  assertEqual(third.status, 'locked', '锁定后仍不可支付');
});

test('回合开始重置杀气与锁定', () => {
  const state = makeState(0);
  state.player.rageLocked = true;
  const system = new RageSystem({ config, battleState: state });
  system.startTurn();
  assertClose(state.player.rage, 10, '回合开始回满');
  assertEqual(state.player.rageLocked, false, '解除锁定');
  assertEqual(state.player.zeroRageRefills, 0, '归零次数重置');
});

test('Boss 杀气损耗永久保留并可归零', () => {
  const state = makeState();
  const enemy = state.enemies[0];
  const system = new RageSystem({ config, battleState: state });
  const cut = system.cutBossRage(enemy, 22);
  assertEqual(cut.zeroed, false, '未归零');
  assertClose(enemy.rage, 8, '剩余 Boss 杀气');
  const zero = system.cutBossRage(enemy, 9);
  assertEqual(zero.zeroed, true, '应归零');
  assertClose(enemy.rage, 0, 'Boss 杀气归零');
  assertEqual(enemy.rageZeroThisTurn, true, '标记本回合归零');
});

test('round1 收敛一位小数', async () => {
  const { round1 } = await import('../src/utils/math.js');
  assertEqual(round1(0.1 + 0.2), 0.3, '浮点误差收敛');
  assertEqual(round1(1.15), 1.2, '四舍五入');
  assertEqual(round1(2.04), 2, '截断一位小数');
});

function attack(rageCost = 1, bossRageCut = 0) {
  return { kind: 'attack', resolved: { rageCost, bossRageCut, consumesSpecialUse: false } };
}

function bossItem(seq, playerRageCut, bossIndex = 0) {
  return { seq, bossIndex, playerRageCut, damage: 0, animDurationMs: 0 };
}

test('推演：Boss 削气打空后，后续攻击会被回满跳过', () => {
  const sim = simulateRage({
    config,
    player: { rage: 10, maxRage: 10, zeroRageRefills: 0, rageLocked: false },
    enemies: [{ rage: 30, breaking: false, rageZeroThisTurn: false, defeated: false }],
    intentItems: [1, 2, 3, 4].map((seq) => bossItem(seq, 2)),
    commands: [attack(), attack(), attack(), attack()],
    specialUses: 3,
  });
  assertEqual(sim.executed[0], true, '第 1 次攻击执行');
  assertEqual(sim.executed[1], true, '第 2 次攻击执行');
  assertEqual(sim.executed[2], true, '第 3 次攻击执行');
  assertEqual(sim.executed[3], false, '第 4 次攻击因杀气归零被跳过');
  assertClose(sim.playerRage, 10, '归零后回满');
});

test('推演：Boss 杀气归零后跳过剩余意图，玩家少挨削气', () => {
  const sim = simulateRage({
    config,
    player: { rage: 10, maxRage: 10, zeroRageRefills: 0, rageLocked: false },
    enemies: [{ rage: 2, breaking: false, rageZeroThisTurn: false, defeated: false }],
    intentItems: [1, 2].map((seq) => bossItem(seq, 2)),
    commands: [attack(1, 2)],
    specialUses: 3,
  });
  assertEqual(sim.enemies[0].rage, 0, 'Boss 杀气归零');
  assertEqual(sim.enemies[0].rageZeroThisTurn, true, '本回合剩余意图跳过');
  assertClose(sim.playerRage, 7, '只承受第一下削气');
});

test('推演：格挡不再改变杀气结算', () => {
  const sim = simulateRage({
    config,
    player: { rage: 10, maxRage: 10, zeroRageRefills: 0, rageLocked: false },
    enemies: [{ rage: 30, breaking: false, rageZeroThisTurn: false, defeated: false }],
    intentItems: [bossItem(1, 2)],
    commands: [{ kind: 'defend', resolved: { rageCost: 0, bossRageCut: 0 } }],
    specialUses: 3,
  });
  assertClose(sim.playerRage, 8, 'Boss 削气按原值');
  assertClose(sim.enemies[0].rage, 30, '不再反弹杀气');
});

test('推演：Boss 格挡不削玩家杀气', () => {
  const sim = simulateRage({
    config,
    player: { rage: 10, maxRage: 10, zeroRageRefills: 0, rageLocked: false },
    enemies: [{ rage: 30, breaking: false, rageZeroThisTurn: false, defeated: false }],
    intentItems: [{ seq: 1, bossIndex: 0, opType: 'defend', blockGain: 5, playerRageCut: 0, damage: 0 }],
    commands: [attack()],
    specialUses: 3,
  });
  assertClose(sim.playerRage, 9, '攻击支付 1 点杀气');
  assertClose(sim.enemies[0].rage, 30, 'Boss 格挡不削减也不反弹');
});

test('推演：切换回满杀气并解除归零锁定', () => {
  const sim = simulateRage({
    config,
    player: { rage: 0, maxRage: 10, zeroRageRefills: 1, rageLocked: true },
    enemies: [{ rage: 30, breaking: false, rageZeroThisTurn: false, defeated: false }],
    intentItems: [],
    commands: [
      { kind: 'switch', resolved: { rageCost: 0, bossRageCut: 0 } },
      attack(3),
    ],
    specialUses: 3,
  });
  assertEqual(sim.executed[0], true, '切换执行');
  assertEqual(sim.executed[1], true, '切换后攻击可继续执行');
  assertClose(sim.playerRage, 7, '回满 10 后支付 3 点');
});
