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

test('道具栏：排布阶段点击立即消耗且不进入操作队列', async () => {
  const { module } = await setup();
  module.engine.runState.addToItemBar('item_poqi_san');
  const queueBefore = module.getSnapshot().queue.length;
  const result = module.useItemBarSlot(0);
  assert(result.ok, '应有道具时可使用');
  assertEqual(module.getSnapshot().itemBar[0], null, '使用后槽位应清空');
  assertEqual(module.getSnapshot().queue.length, queueBefore, '不应进入操作队列');
  assert(!module.useItemBarSlot(0).ok, '空槽不可使用');
});

test('破气散：使用后立刻削减目标敌人 10 点杀气', async () => {
  const { module, events } = await setup();
  module.engine.runState.addToItemBar('item_poqi_san');
  const before = module.getSnapshot().enemies[0].rage;
  const result = module.useItemBarSlot(0);
  assert(result.ok, '应有道具时可使用');
  const after = module.getSnapshot().enemies[0].rage;
  assertEqual(after, Math.max(0, before - 10), '应削减 10 点杀气');
  const change = events.find(
    (event) => event.type === 'rageChange' && event.meta.reason === 'item',
  );
  assert(change, '应产生道具削气事件');
  assertEqual(change.meta.side, 'boss', '削减对象应为敌人');
});

test('破气散：削至归零后跳过本回合意图并进入破防轮空', async () => {
  const { module, events } = await setup();
  module.engine.runState.addToItemBar('item_poqi_san');
  module.engine.battleState.enemies[0].rage = 5;
  assert(module.useItemBarSlot(0).ok, '应可使用破气散');
  assertEqual(module.getSnapshot().enemies[0].rage, 0, '敌人杀气应归零');

  module.enqueue('defend');
  module.submitPlan();
  assert(
    events.some((event) => event.type === 'breakStart'),
    '下回合应进入破防轮空',
  );
});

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
    module.enqueue('defend');
    if (snapshot.player.hp <= 30 && snapshot.availability['4.1']) module.usePotionSlot(0);
    // 先集中削气触发破防，再全力输出，避免 Boss 在破防前被击杀。
    const broke = events.some((event) => event.type === 'breakStart');
    const keys = broke
      ? ['2.2', '2.1', '1.2', '1.1', '3.1', '3.2']
      : ['2.2', '1.2'];
    for (const key of keys) module.enqueue(key);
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

// ---- 战斗道具效果 -----------------------------------------------------

function forceIntent(module, items) {
  module.engine.battleState.intent = {
    turn: module.engine.battleState.turn,
    phaseId: null,
    revealed: true,
    items,
    cursor: 0,
  };
}

function bossAttack(damage = 6, seq = 1) {
  return { seq, bossIndex: 0, opType: 'attack', damage, playerRageCut: 0, animDurationMs: 0, phaseId: null };
}

function playerDamageEvents(events) {
  return events.filter((event) => event.type === 'damage' && event.actor === 'player');
}

test('战意符：本回合连招触发段伤害 +5，回合结束后失效', async () => {
  const { module, events } = await setup();
  module.engine.runState.addToItemBar('item_zhanyi_talisman');
  assert(module.useItemBarSlot(0).ok, '战意符应可使用');
  assertEqual(module.getSnapshot().buffs.player[0].kind, 'comboDamage', '应登记连招伤害 Buff');

  forceIntent(module, []);
  module.enqueue('1.1');
  module.enqueue('1.2');
  module.enqueue('1.1');
  module.submitPlan();

  const hits = playerDamageEvents(events);
  assertEqual(hits[hits.length - 1].value, 10.5, '连招最后一段 5×1.1+5');
  assertEqual(module.getSnapshot().buffs.player.length, 0, '本回合 Buff 应已移除');
});

test('铁骨符：本回合受到伤害 −5', async () => {
  const { module, events } = await setup();
  module.engine.runState.addToItemBar('item_tiegu_talisman');
  assert(module.useItemBarSlot(0).ok, '铁骨符应可使用');

  forceIntent(module, [bossAttack(6)]);
  module.submitPlan();

  const taken = events.find((event) => event.type === 'damage' && event.actor === 'boss');
  assertEqual(taken.value, 1, '6 点伤害应减为 1');
  assertEqual(module.getSnapshot().player.hp, 49, '只掉 1 点血');
});

test('猛攻符：连招伤害 +10，但本回合受到伤害 +3', async () => {
  const { module, events } = await setup();
  module.engine.runState.addToItemBar('item_menggong_talisman');
  assert(module.useItemBarSlot(0).ok, '猛攻符应可使用');

  forceIntent(module, [bossAttack(6)]);
  module.enqueue('1.1');
  module.enqueue('1.2');
  module.enqueue('1.1');
  module.submitPlan();

  const hits = playerDamageEvents(events);
  assertEqual(hits[hits.length - 1].value, 15.5, '连招最后一段 5×1.1+10');
  const taken = events.find((event) => event.type === 'damage' && event.actor === 'boss');
  assertEqual(taken.value, 9, '受到伤害 6+3');
});

test('破杀散：本回合所有削杀气 +5', async () => {
  const { module, events } = await setup();
  module.engine.runState.addToItemBar('item_posha_san');
  assert(module.useItemBarSlot(0).ok, '破杀散应可使用');

  forceIntent(module, []);
  const before = module.getSnapshot().enemies[0].rage;
  module.enqueue('1.1');
  module.submitPlan();

  const after = module.getSnapshot().enemies[0].rage;
  assertEqual(after, before - 6, '普攻 1 + 破杀散 5 = 6');
  assert(
    events.some((event) => event.type === 'rageChange' && event.meta.reason === 'attack'),
    '应派发攻击削气事件',
  );
});

test('蚀心毒囊：全体敌人受到伤害 +5，持续 3 回合', async () => {
  const { module, events } = await setup();
  module.engine.runState.addToItemBar('item_shixin_pouch');
  assert(module.useItemBarSlot(0).ok, '蚀心毒囊应可使用');

  const hits = [];
  for (let turn = 0; turn < 4; turn += 1) {
    forceIntent(module, []);
    module.enqueue('1.1');
    const size = events.length;
    module.submitPlan();
    const damage = events
      .slice(size)
      .find((event) => event.type === 'damage' && event.actor === 'player');
    hits.push(damage.value);
  }

  assertEqual(hits[0], 10, '第 1 回合 5+5');
  assertEqual(hits[1], 10, '第 2 回合仍生效');
  assertEqual(hits[2], 10, '第 3 回合仍生效');
  assertEqual(hits[3], 5, '第 4 回合已失效');
});

test('凝神散：本次战斗所有攻击耗气 −5（最低 0）', async () => {
  const { module, events } = await setup();
  module.engine.runState.addToItemBar('item_ningshen_san');
  assert(module.useItemBarSlot(0).ok, '凝神散应可使用');

  forceIntent(module, []);
  for (let index = 0; index < 6; index += 1) {
    assert(module.enqueue('2.1').ok, `第 ${index + 1} 次双手剑普攻应可入队`);
  }
  module.submitPlan();

  assertEqual(playerDamageEvents(events).length, 6, '6 次攻击全部执行（原耗气 12 > 10）');
});

test('金钟罩符：本次战斗每次受到伤害 −5', async () => {
  const { module, events } = await setup();
  module.engine.runState.addToItemBar('item_jinzhongzhao');
  assert(module.useItemBarSlot(0).ok, '金钟罩符应可使用');

  forceIntent(module, [bossAttack(6)]);
  module.submitPlan();
  forceIntent(module, [bossAttack(6)]);
  module.submitPlan();

  const taken = events.filter((event) => event.type === 'damage' && event.actor === 'boss');
  assertEqual(taken[0].value, 1, '第 1 回合减为 1');
  assertEqual(taken[1].value, 1, '第 2 回合仍减为 1');
});

test('保命丹：被动消耗并在致死时满血复活，可多次触发', async () => {
  const { module, events, getPayload } = await setup();
  module.engine.runState.addItem('item_baoming_dan', 2);
  const maxHp = module.getSnapshot().player.maxHp;

  module.engine.battleState.player.hp = 1;
  forceIntent(module, [bossAttack(6)]);
  module.submitPlan();
  assertEqual(module.getSnapshot().player.hp, maxHp, '首次致死应满血复活');
  assertEqual(module.getSnapshot().result, null, '不应判负');
  assert(
    events.some((event) => event.type === 'heal' && event.meta.reason === 'revive'),
    '应派发复活事件',
  );
  assertEqual(module.engine.runState.getItemRemaining('item_baoming_dan'), 1, '应消耗 1 个保命丹');

  module.engine.battleState.player.hp = 1;
  forceIntent(module, [bossAttack(6)]);
  module.submitPlan();
  assertEqual(module.getSnapshot().player.hp, maxHp, '持有多个保命丹应再次复活');
  assertEqual(module.engine.runState.getItemRemaining('item_baoming_dan'), 0, '保命丹应耗尽');

  module.engine.battleState.player.hp = 1;
  forceIntent(module, [bossAttack(6)]);
  module.submitPlan();
  assertEqual(getPayload()?.result, 'lose', '保命丹耗尽后致死应判负');
});

test('回风符：每回合开始获得 5 点格挡值', async () => {
  const { module } = await setup();
  module.engine.runState.addToItemBar('item_huifeng_talisman');
  assert(module.useItemBarSlot(0).ok, '回风符应可使用');

  forceIntent(module, []);
  module.submitPlan();
  assertEqual(module.getSnapshot().player.block, 5, '第 2 回合开始获得 5 点格挡');

  forceIntent(module, []);
  module.submitPlan();
  assertEqual(module.getSnapshot().player.block, 5, '第 3 回合开始再次获得 5 点格挡');
});

test('回春散：本次战斗每回合回复 10 点生命', async () => {
  const { module, events } = await setup();
  const run = module.engine.runState;
  run.items.item_huichun_san = 1;
  run.equippedItemIds[0] = 'item_huichun_san';
  module.engine.battleState.player.hp = 20;

  forceIntent(module, []);
  assert(module.usePotionSlot(0).ok, '回春散应可即时使用');
  assertEqual(module.getSnapshot().queue.length, 0, '药品不进入操作队列');
  module.submitPlan();

  assertEqual(module.getSnapshot().player.hp, 30, '下回合开始回复 10 点');
  assert(
    events.some((event) => event.type === 'heal' && event.meta.reason === 'buff'),
    '应派发持续回复事件',
  );
});
