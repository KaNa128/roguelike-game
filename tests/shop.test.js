// 商店道具列：3 件展示、买走补位、即时/背包/服务类结算。

import { loadConfig } from '../src/data/ConfigLoader.js';
import { RunController } from '../src/meta/RunController.js';
import { test, assert, assertEqual } from './runner.js';

async function setup() {
  const config = await loadConfig();
  const controller = new RunController({ config, seed: 1234 });
  controller.startRun({ seed: 1234 });
  controller.runState.gold = 1000;
  const column = config.shop.columns.find((entry) => entry.id === 'items');
  return { config, controller, column };
}

function itemsColumn(snapshot) {
  return snapshot.columns.find((column) => column.id === 'items');
}

// 固定货架，避免随机抽取影响断言。
function forceSlots(controller, ids) {
  controller.ensureShopSession().slots.items = [...ids];
}

test('商店道具列固定展示 3 件商品', async () => {
  const { controller } = await setup();
  assertEqual(itemsColumn(controller.getShopSnapshot()).offers.length, 3, '道具列商品数');
});

test('商品快照包含类别、效果与限购次数', async () => {
  const { controller, column } = await setup();
  const offer = itemsColumn(controller.getShopSnapshot()).offers[0];
  const source = column.pool.find((entry) => entry.id === offer.id);
  assert(offer.category && offer.category === source.category, '应带类别');
  assert(offer.effect && offer.effect === source.effect, '应带效果');
  assertEqual(offer.limit, source.limit, '限购次数应与配置一致');
  assertEqual(offer.remaining, source.limit, '初始剩余次数应等于限购');
});

test('未达限购上限时留在货架，达到上限后补入新商品', async () => {
  const { controller } = await setup();
  forceSlots(controller, ['offer_potion', 'offer_ration', 'offer_wuxing']);

  controller.buyShopOffer('items', 'offer_potion');
  let offers = itemsColumn(controller.getShopSnapshot()).offers;
  const first = offers.find((offer) => offer.id === 'offer_potion');
  assert(first, '未达上限应仍在货架');
  assertEqual(first.remaining, 1, '金创药限购 2，买 1 次后应剩 1 次');

  controller.buyShopOffer('items', 'offer_potion');
  offers = itemsColumn(controller.getShopSnapshot()).offers;
  assert(!offers.some((offer) => offer.id === 'offer_potion'), '达到上限后应换新商品');
  assertEqual(offers.length, 3, '补位后商品数');
  assertEqual(new Set(offers.map((offer) => offer.id)).size, 3, '货架不应出现重复商品');
});

test('刷新货架不重置限购次数', async () => {
  const { controller } = await setup();
  forceSlots(controller, ['offer_potion', 'offer_ration', 'offer_wuxing']);
  controller.buyShopOffer('items', 'offer_potion');
  controller.refreshShopColumn('items');
  assertEqual(
    controller.ensureShopSession().purchaseCounts['items::offer_potion'],
    1,
    '刷新后已购次数应保留',
  );
});

test('道具栏空位实时计算：丢弃后可立即购买', async () => {
  const { controller } = await setup();
  controller.runState.itemBar = [
    'item_tiegu_talisman',
    'item_menggong_talisman',
    'item_poqi_san',
  ];
  forceSlots(controller, ['offer_zhanyi', 'offer_wuxing', 'offer_amber']);

  assertEqual(controller.getShopSnapshot().itemBarFree, 0, '满栏时空位为 0');
  assertEqual(controller.buyShopOffer('items', 'offer_zhanyi').reason, 'barFull', '满栏购买失败');

  controller.discardItemBarSlot(1);
  const snapshot = controller.getShopSnapshot();
  assertEqual(snapshot.itemBarFree, 1, '丢弃后空位实时 +1');
  assertEqual(snapshot.itemBarUsed, 2, '已用格数实时更新');

  assert(controller.buyShopOffer('items', 'offer_zhanyi').ok, '有空位时购买成功');
  assertEqual(controller.runState.itemBar.filter(Boolean).length, 3, '购买后道具栏重新填满');
});

test('即时类药品购买后立刻回血且不进入背包', async () => {
  const { controller, column } = await setup();
  controller.runState.hp = 10;
  const offer = column.pool.find((entry) => entry.id === 'offer_guishen');
  controller.applyOffer(offer, column);
  assertEqual(controller.runState.hp, 40, '归神汤应回复 30');
  assertEqual(controller.runState.getItemRemaining('item_guishen_tang'), 0, '不应进入背包');
});

test('背包类道具购买后进入背包', async () => {
  const { controller, column } = await setup();
  const offer = column.pool.find((entry) => entry.id === 'offer_ration');
  const before = controller.runState.getItemRemaining('item_ration');
  controller.applyOffer(offer, column);
  assertEqual(controller.runState.getItemRemaining('item_ration'), before + 1, '行军粮应 +1');
});

test('技能点类商品购买后技能点 +2', async () => {
  const { controller, column } = await setup();
  const offer = column.pool.find((entry) => entry.id === 'offer_wuxing');
  const before = controller.runState.skillPoints;
  controller.applyOffer(offer, column);
  assertEqual(controller.runState.skillPoints, before + 2, '悟性残页应 +2 点');
});

test('刷新券购买后一次刷新不扣金币', async () => {
  const { controller, column } = await setup();
  const offer = column.pool.find((entry) => entry.id === 'offer_refresh');
  controller.applyOffer(offer, column);
  const gold = controller.runState.gold;
  const result = controller.refreshShopColumn('items');
  assert(result.ok, '免费刷新应成功');
  assertEqual(controller.runState.gold, gold, '免费刷新不应扣金币');
});

test('杀气琥珀提升本局杀气上限', async () => {
  const { controller, column } = await setup();
  const offer = column.pool.find((entry) => entry.id === 'offer_amber');
  const before = controller.runState.maxRageBonus;
  controller.applyOffer(offer, column);
  assertEqual(controller.runState.maxRageBonus, before + 5, '杀气上限应 +5');
});

test('前置技能达到 1 级即可解锁下一阶', async () => {
  const { controller } = await setup();
  controller.runState.skillPoints = 10;
  controller.runState.skillLevels.red_duanhun = 1;

  const next = controller.upgradeSkill('red_zhuiming');
  assert(next.ok, '前置 1 级时应可升级');
  assertEqual(controller.runState.skillLevels.red_zhuiming, 1, '下一阶应升到 1 级');

  const locked = controller.upgradeSkill('cyan_liejia');
  assertEqual(locked.reason, 'locked', '未点亮前置的分支仍应锁定');
});

test('秘传书购买后保留满级机会，由玩家指定已解锁技能', async () => {
  const { controller } = await setup();
  controller.runState.gold = 1000;
  controller.runState.skillLevels.red_duanhun = 1;
  forceSlots(controller, ['offer_michuan', 'offer_wuxing', 'offer_amber']);
  const result = controller.buyShopOffer('items', 'offer_michuan');
  assert(result.ok, '有已解锁技能时应可购买');
  assertEqual(controller.runState.skillTomes, 1, '应保留 1 本秘传书');
  assertEqual(controller.runState.skillLevels.red_duanhun, 1, '购买时不应立即升级');

  const used = controller.useSkillTome('red_duanhun');
  assert(used.ok, '应能指定技能');
  assertEqual(controller.runState.skillLevels.red_duanhun, 3, '应直接升至满级');
  assertEqual(controller.runState.skillTomes, 0, '秘传书应被消耗');
});

test('没有已解锁技能时无法购买秘传书', async () => {
  const { controller } = await setup();
  controller.runState.gold = 1000;
  forceSlots(controller, ['offer_michuan', 'offer_wuxing', 'offer_amber']);
  const gold = controller.runState.gold;
  const result = controller.buyShopOffer('items', 'offer_michuan');
  assert(!result.ok, '没有目标时应购买失败');
  assertEqual(result.reason, 'noTarget', '失败原因');
  assertEqual(controller.runState.gold, gold, '不应扣金币');
});

test('离开商店后保留货架会话，选择下一节点才重置', async () => {
  const { controller } = await setup();
  controller.runState.gold = 1000;
  forceSlots(controller, ['offer_wuxing', 'offer_amber', 'offer_zhanyi']);
  controller.getShopSnapshot();
  controller.buyShopOffer('items', 'offer_wuxing');
  assertEqual(
    controller.shopSession.purchaseCounts['items::offer_wuxing'],
    1,
    '购买记录应写入商店会话',
  );

  controller.map.nodes.push({ id: 'test_shop', type: 'shop', row: 1, nextIds: [] });
  controller.completeNode('test_shop');
  assert(controller.shopSession, '离开商店后应保留会话');

  controller.resetShopSession();
  assert(!controller.shopSession, '选择下一节点后应清空会话');
});

test('战斗消耗道具购买后进入顶部道具栏', async () => {
  const { controller } = await setup();
  forceSlots(controller, ['offer_zhanyi', 'offer_poqi', 'offer_wuxing']);
  const result = controller.buyShopOffer('items', 'offer_zhanyi');
  assert(result.ok, '购买应成功');
  assert(controller.runState.itemBar.includes('item_zhanyi_talisman'), '应进入道具栏');
  assertEqual(
    controller.runState.getItemRemaining('item_zhanyi_talisman'),
    0,
    '不应进入背包次数',
  );
});

test('道具栏满 3 格后购买失败且不扣金币', async () => {
  const { controller } = await setup();
  controller.runState.addToItemBar('item_zhanyi_talisman');
  controller.runState.addToItemBar('item_tiegu_talisman');
  controller.runState.addToItemBar('item_menggong_talisman');
  forceSlots(controller, ['offer_poqi', 'offer_wuxing', 'offer_amber']);
  const gold = controller.runState.gold;
  const result = controller.buyShopOffer('items', 'offer_poqi');
  assert(!result.ok, '栏满应购买失败');
  assertEqual(result.reason, 'barFull', '失败原因');
  assertEqual(controller.runState.gold, gold, '不应扣金币');
});
