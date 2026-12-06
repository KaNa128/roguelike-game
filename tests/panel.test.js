import { loadConfig } from '../src/data/ConfigLoader.js';
import { validateConfig } from '../src/data/Validator.js';
import { BattleModule } from '../src/game/BattleModule.js';
import { Rng } from '../src/game/Rng.js';
import { derivePanelState } from '../src/game/PanelState.js';
import { test, assert, assertEqual, assertDeepEqual } from './runner.js';

async function createModule(seed = 7) {
  const config = await loadConfig();
  validateConfig(config);
  const module = new BattleModule({ config, rng: new Rng(seed) });
  module.start({ bossId: config.bosses.bosses[0].id, scaling: { floor: 1 }, playerSavedData: null });
  return { module, config };
}

test('面板由队列中的 switch 指令推导', () => {
  const panel = derivePanelState({
    baseOrder: ['sword_single', 'two_hand_blade'],
    specialOrder: ['axe', 'bow'],
    queue: { items: [{ kind: 'switch' }] },
    switchCooldownRemaining: 0,
  });
  assertDeepEqual(panel.currentOrder, ['two_hand_blade', 'sword_single'], '应用一次切换');
});

test('撤回唯一的 switch 后面板回退', async () => {
  const { module } = await createModule();
  const before = module.getSnapshot().panel.currentOrder;
  assertDeepEqual(before, ['sword_single', 'two_hand_blade'], '初始顺序');

  const pushed = module.enqueue('switch');
  assert(pushed.ok, '切换应可入队');
  assertDeepEqual(module.getSnapshot().panel.currentOrder, ['two_hand_blade', 'sword_single'], '切换后顺序');

  module.undo();
  assertDeepEqual(module.getSnapshot().panel.currentOrder, before, '撤回后顺序回退');
});

test('入队即快照，切换不影响已入队指令', async () => {
  const { module } = await createModule();
  assert(module.enqueue('1.1').ok, '1.1 入队');
  const first = module.getSnapshot().queue[0];
  assertEqual(first.weaponId, 'sword_single', '快照武器');
  assertEqual(first.resolved.damage, 5, '快照伤害');

  assert(module.enqueue('switch').ok, '切换入队');
  const snapshot = module.getSnapshot();
  assertEqual(snapshot.queue[0].weaponId, 'sword_single', '已入队武器不变');
  assertEqual(snapshot.queue[0].resolved.damage, 5, '已入队伤害不变');
});

test('杀气推演：普通武器特殊攻击只耗杀气，不占特殊武器次数', async () => {
  const { module } = await createModule();
  // 清空本回合 Boss 意图，隔离玩家自身的杀气推演。
  module.engine.battleState.intent = { ...module.engine.battleState.intent, items: [] };

  assert(module.enqueue('2.2').ok, '第一次特殊攻击');
  assert(module.enqueue('2.2').ok, '第二次特殊攻击');
  assert(module.enqueue('2.2').ok, '第三次特殊攻击');

  let snapshot = module.getSnapshot();
  assertEqual(snapshot.queue[0].resolved.rageCost, 3, '双手剑特殊攻击耗气 3');
  assertEqual(snapshot.queue[0].resolved.consumesSpecialUse, false, '不占特殊武器次数');
  assertEqual(snapshot.specialUses.remaining, 5, '次数池保持 5');
  assertEqual(snapshot.availability['1.2'], false, '剩余 1 点杀气不足以再放特殊攻击');
  assertEqual(snapshot.availability['1.1'], true, '剩余 1 点杀气仍可普攻');

  assert(module.enqueue('1.1').ok, '普攻耗光最后 1 点杀气');
  snapshot = module.getSnapshot();
  assertEqual(snapshot.availability['1.2'], false, '杀气归零后需等待回满');
  assertEqual(module.enqueue('1.2').ok, false, '超发应被拒绝');

  module.submitPlan();
  assertEqual(module.getSnapshot().specialUses.remaining, 5, '结算后特殊武器次数仍为 5');
});

test('特殊武器在杀气归零时仍可使用', async () => {
  const { module } = await createModule();
  module.engine.battleState.intent = { ...module.engine.battleState.intent, items: [] };
  module.engine.battleState.player.rage = 0;

  assertEqual(module.getSnapshot().availability['1.1'], false, '普通攻击需要杀气');
  assert(module.enqueue('3.1').ok, '特殊武器不耗杀气，归零时仍可入队');
  module.submitPlan();
  assertEqual(module.getSnapshot().specialUses.remaining, 4, '结算后消耗 1 次');
});

test('特殊武器不耗杀气，两把共用每场 5 次', async () => {
  const { module } = await createModule();
  module.engine.battleState.intent = { ...module.engine.battleState.intent, items: [] };

  for (let index = 0; index < 5; index += 1) {
    const key = index % 2 === 0 ? '3.2' : '3.1';
    assert(module.enqueue(key).ok, `第 ${index + 1} 次特殊武器攻击（${key}）`);
  }

  let snapshot = module.getSnapshot();
  assertEqual(snapshot.player.rage, 10, '特殊武器不消耗杀气');
  assertEqual(snapshot.availability['3.1'], false, '次数用完后巨斧置灰');
  assertEqual(snapshot.availability['3.2'], false, '次数用完后弓箭置灰');

  module.submitPlan();
  snapshot = module.getSnapshot();
  assertEqual(snapshot.specialUses.remaining, 0, '结算后共享次数归零');
});

test('药品点击即时使用，不进入操作队列', async () => {
  const { module } = await createModule();
  const events = [];
  module.subscribe((event) => events.push(event));
  module.engine.battleState.player.hp = 10;
  const before = module.getSnapshot();
  const itemId = before.panel.itemIds[0];
  const item = before.items.find((entry) => entry.id === itemId);

  const used = module.usePotionSlot(0);
  assert(used.ok, '药品应可即时使用');

  const after = module.getSnapshot();
  assertEqual(after.queue.length, 0, '药品不进入操作队列');
  assertEqual(after.player.hp, 30, `使用 ${itemId} 立刻回复 ${item.heal} 点`);
  assertEqual(
    after.items.find((entry) => entry.id === itemId).remaining,
    item.remaining - 1,
    '使用后次数减 1',
  );
  assertEqual(module.enqueue('4.1').ok, false, '药品键位不再入队');

  const heal = events.find((event) => event.type === 'heal');
  assertEqual(heal.meta.hpBefore, 10, '回血事件带使用前血量');
  assertEqual(heal.meta.hpAfter, 30, '回血事件带使用后血量');
});

test('面板预览给出按键将产生的数值', async () => {
  const { module } = await createModule();
  module.engine.battleState.intent = { ...module.engine.battleState.intent, items: [] };

  let snapshot = module.getSnapshot();
  assertEqual(snapshot.panel.previews['1.1'].damage, 5, '普攻预览伤害');
  assertEqual(snapshot.panel.previews['1.1'].rageCost, 1, '普攻预览耗气');
  assertEqual(snapshot.panel.previews['1.1'].bossRageCut, 1, '普攻预览削敌杀气');
  assertEqual(snapshot.panel.previews['3.1'].rageCost, 0, '特殊武器预览不耗气');
  assertEqual(snapshot.panel.previews['3.1'].consumesSpecialUse, true, '特殊武器预览标注次数');
  assertEqual(snapshot.panel.previews.defend.blockGain, 5, '格挡预览格挡值');
  assertEqual(snapshot.panel.previews.switch.toWeaponId, 'two_hand_blade', '切换预览目标武器');

  module.enqueue('1.1');
  module.enqueue('1.2');
  snapshot = module.getSnapshot();
  assertEqual(snapshot.panel.previews['1.1'].damage, 5.5, '连招段预览伤害 5 × 1.1');
  assertEqual(snapshot.panel.previews['1.1'].bossRageCut, 5, '连招段预览削气 1 + 4');
  assert(snapshot.panel.previews['1.1'].comboName, '预览标注连招名');
});

test('意图公开事件触发时已进入排布阶段', async () => {
  const config = await loadConfig();
  validateConfig(config);
  const module = new BattleModule({ config, rng: new Rng(11) });
  let phaseAtReveal = null;
  module.subscribe((event) => {
    if (event.type === 'intentRevealed') phaseAtReveal = module.getSnapshot().phase;
  });

  module.start({ bossId: config.bosses.bosses[0].id, scaling: { floor: 1 }, playerSavedData: null });
  // 外层在 intentRevealed 时刷新 HUD，此刻必须已是排布阶段，否则顶部道具栏会被错误锁住。
  assertEqual(phaseAtReveal, 'PLAYER_PLANNING', '公开意图时快照应为排布阶段');
});

test('药品仅排布阶段可用', async () => {
  const { module } = await createModule();
  module.engine.battleState.phase = 'SETTLEMENT';
  assertEqual(module.usePotionSlot(0).ok, false, '非排布阶段不可使用药品');
});

test('切换冷却期间不可再次切换', async () => {
  const { module } = await createModule();
  assert(module.enqueue('switch').ok, '首次切换');
  assertEqual(module.getSnapshot().availability.switch, false, '同回合不可再切');
});

test('切换后 2.x 绑定第二把武器，撤回后恢复', async () => {
  const { module } = await createModule();
  assert(module.enqueue('switch').ok, '切换入队');

  const switched = module.getSnapshot();
  assertEqual(switched.panel.activeSlot, 2, '当前手持变为第二把');
  assertEqual(switched.panel.activeWeaponId, 'two_hand_blade', '当前手持武器');

  const second = module.enqueue('2.1');
  assert(second.ok, '2.1 可入队');
  assertEqual(second.command.weaponId, 'two_hand_blade', '2.1 绑定第二把武器');

  module.undo();
  module.undo();
  const restored = module.getSnapshot();
  assertEqual(restored.panel.activeSlot, 1, '撤回切换后恢复第一把');
  assertEqual(restored.panel.activeWeaponId, 'sword_single', '恢复第一把武器');
  assertEqual(module.enqueue('1.1').command.weaponId, 'sword_single', '1.1 绑定第一把武器');
});

test('结算伤害事件按指令武器标记 weaponId，切换前后各自绑定', async () => {
  const { module } = await createModule();
  module.engine.battleState.intent = { ...module.engine.battleState.intent, items: [] };
  const events = [];
  module.subscribe((event) => events.push(event));

  assert(module.enqueue('1.1').ok, '切换前普攻入队');
  assert(module.enqueue('switch').ok, '切换入队');
  assert(module.enqueue('2.1').ok, '切换后普攻入队');
  module.submitPlan();

  const damage = events.filter((event) => event.type === 'damage' && event.actor === 'player');
  assertEqual(damage[0]?.meta.weaponId, 'sword_single', '切换前攻击绑定旧武器 GIF');
  assertEqual(damage[1]?.meta.weaponId, 'two_hand_blade', '切换后攻击绑定新武器 GIF');
});

test('撤回为 LIFO', async () => {
  const { module } = await createModule();
  module.enqueue('1.1');
  module.enqueue('switch');
  module.enqueue('2.1');
  const seqs = module.getSnapshot().queue.map((command) => command.seq);
  assertDeepEqual(seqs, [1, 2, 3], '入队序号');

  module.undo();
  assertDeepEqual(module.getSnapshot().queue.map((command) => command.seq), [1, 2], '撤回最后一条');
  module.undo();
  assertDeepEqual(module.getSnapshot().queue.map((command) => command.seq), [1], '不重排序号');
});
