import { loadConfig } from '../src/data/ConfigLoader.js';
import { validateConfig } from '../src/data/Validator.js';
import { BattleModule } from '../src/game/BattleModule.js';
import { Rng } from '../src/game/Rng.js';
import { BossAI } from '../src/game/BossAI.js';
import { BlockSystem } from '../src/game/BlockSystem.js';
import { test, assert, assertEqual } from './runner.js';

async function setup(seed = 3) {
  const config = await loadConfig();
  validateConfig(config);
  const module = new BattleModule({ config, rng: new Rng(seed) });
  const events = [];
  module.subscribe((event) => events.push(event));
  let payload = null;
  module.onResult((result) => {
    payload = result;
  });
  module.start({
    bossId: config.bosses.bosses[0].id,
    scaling: { floor: 1 },
    playerSavedData: null,
  });
  return { config, module, events, getPayload: () => payload };
}

test('格挡：获得 5 点格挡值', async () => {
  const { module, events } = await setup();
  assert(module.enqueue('defend').ok, '格挡入队');
  module.submitPlan();

  const gain = events.find(
    (event) => event.type === 'blockChange' && event.meta.side === 'player' && event.meta.reason === 'gain',
  );
  assert(gain, '应产生玩家格挡值增加事件');
  assertEqual(gain.meta.after, 5, '每次格挡 +5');
  assertEqual(events[0].type, 'turnStart', '回合开始事件在最前');
});

test('格挡值：伤害优先扣盾，盾不足再扣血', async () => {
  const config = await loadConfig();
  const emitted = [];
  const state = {
    player: { block: 5, blockUsesRemaining: 5 },
    enemies: [{ block: 3, maxBlock: 10 }],
  };
  const blocks = new BlockSystem({ config, battleState: state, emit: (type, payload) => emitted.push({ type, ...payload }) });

  const first = blocks.absorbPlayer(3);
  assertEqual(first.absorbed, 3, '3 点伤害全部由盾吸收');
  assertEqual(first.hpDamage, 0, '盾够时不掉血');
  assertEqual(state.player.block, 2, '剩余 2 点盾');

  const second = blocks.absorbPlayer(4);
  assertEqual(second.absorbed, 2, '剩余盾全部消耗');
  assertEqual(second.hpDamage, 2, '穿透 2 点伤害');

  const enemyHit = blocks.absorbEnemy(state.enemies[0], 5);
  assertEqual(enemyHit.absorbed, 3, '敌人盾先被消耗');
  assertEqual(enemyHit.hpDamage, 2, '敌人剩余伤害穿透');
  assert(emitted.some((event) => event.type === 'blockChange' && event.meta.reason === 'absorb'), '应派发扣盾事件');
});

test('格挡次数：每回合 5 次，回合开始恢复', async () => {
  const { module } = await setup();
  for (let i = 0; i < 5; i += 1) {
    assert(module.enqueue('defend').ok, `第 ${i + 1} 次格挡可入队`);
  }
  assert(!module.enqueue('defend').ok, '第 6 次格挡应不可用');
  module.submitPlan();
  assert(module.enqueue('defend').ok, '下回合格挡次数恢复');
});

test('结算顺序 Boss 先行', async () => {
  const { module, events } = await setup(11);
  module.enqueue('defend');
  module.enqueue('1.1');
  module.submitPlan();

  const actions = events.filter((event) => event.type === 'damage');
  assert(actions.length > 0, '应产生结算动作');
  assertEqual(actions[0].actor, 'boss', '第一条动作来自 Boss');
});

test('Boss 阶段：回合开始血量 50 进入第二阶段', async () => {
  const config = await loadConfig();
  const bossConfig = config.bosses.bosses[0];
  const rng = { int: () => 2, pickWeighted: (items) => items[0] };
  const ai = new BossAI({ bossConfig, config, rng });
  ai.setScaling({ damageScale: 1, rageScale: 1 });

  const phaseOne = ai.createIntent({ turn: 1, hp: 51, maxHp: 100 });
  assertEqual(phaseOne.phaseId, 'phase_1', 'HP 51 属于第一阶段');
  const phaseTwo = ai.createIntent({ turn: 2, hp: 50, maxHp: 100 });
  assertEqual(phaseTwo.phaseId, 'phase_2', 'HP 50 属于第二阶段');
  assertEqual(phaseOne.items.length >= 2, true, '意图条数至少 2');
});

test('BossAI：格挡意图携带 blockGain', async () => {
  const config = await loadConfig();
  const bossConfig = config.bosses.bosses[0];
  const defendWeight = bossConfig.phases[0].actionWeights.find((item) => item.actionId === 'b_defend');
  const rng = { int: () => 2, pickWeighted: () => defendWeight };
  const ai = new BossAI({ bossConfig, config, rng });
  ai.setScaling({ damageScale: 1, rageScale: 1 });

  const intent = ai.createIntent({ turn: 1, hp: 100, maxHp: 100 });
  assert(intent.items.length >= 2, '至少两条意图');
  assert(intent.items.every((item) => item.opType === 'defend'), '应全部为格挡');
  assertEqual(intent.items[0].blockGain, 5, '格挡 +5');
});

test('完整一局：不行动则败北', async () => {
  const { module, getPayload } = await setup(5);

  let guard = 0;
  while (!getPayload() && guard < 30) {
    guard += 1;
    module.submitPlan();
  }

  const payload = getPayload();
  assert(payload, '战斗应结束并输出结果');
  assertEqual(payload.result, 'lose', '空队列应被 Boss 击败');
  assertEqual(getPayload().drops.length, 0, '失败时 drops 仍为空数组');
});

test('完整一局：胜利、破防与门面输出', async () => {
  const { module, events, getPayload } = await setup(20261118);

  let guard = 0;
  while (!getPayload() && guard < 60) {
    guard += 1;
    const snapshot = module.getSnapshot();
    if (snapshot.result) break;

    module.enqueue('defend');
    if (snapshot.player.hp <= 30 && snapshot.availability['4.1']) module.enqueue('4.1');
    for (const key of ['2.2', '1.2', '3.1', '1.1', '3.2', '2.1']) {
      module.enqueue(key);
    }
    module.submitPlan();
  }

  const payload = getPayload();
  assert(payload, '战斗应结束并输出结果');
  assertEqual(payload.result, 'win', '该策略应获胜');
  assertEqual(Array.isArray(payload.drops) && payload.drops.length === 0, true, 'drops 恒为空数组');
  assert(payload.battleLog.length > 0, '战斗日志非空');
  assert(payload.playerSavedData.normalWeapons.length === 2, '输出玩家存档');
  assert(
    events.some((event) => event.type === 'breakStart'),
    '应触发过 Boss 破防轮空',
  );
  assert(
    events.some((event) => event.type === 'battleEnd' && event.meta.result === 'win'),
    '结束事件携带胜负',
  );
});
