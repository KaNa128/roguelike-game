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

test('即时类药品购买后立刻回血且不进入背包', async () => {
  const { controller, column } = await setup();
  controller.runState.hp = 10;
  const offer = column.pool.find((entry) => entry.id === 'offer_guishen');
  controller.applyOffer(offer, column);
  assertEqual(controller.runState.hp, 30, '归神汤应回复 20');
  assertEqual(controller.runState.getItemRemaining('item_guishen_tang'), 0, '不应进入背包');
});

test('背包类道具购买后进入背包', async () => {
  const { controller, column } = await setup();
  const offer = column.pool.find((entry) => entry.id === 'offer_ration');
  const before = controller.runState.getItemRemaining('item_ration');
  controller.applyOffer(offer, column);
  assertEqual(controller.runState.getItemRemaining('item_ration'), before + 1, '行军粮应 +1');
});

test('技能点类商品购买后技能点 +1', async () => {
  const { controller, column } = await setup();
  const offer = column.pool.find((entry) => entry.id === 'offer_wuxing');
  const before = controller.runState.skillPoints;
  controller.applyOffer(offer, column);
  assertEqual(controller.runState.skillPoints, before + 1, '悟性残页应 +1 点');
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
  assertEqual(controller.runState.maxRageBonus, before + 3, '杀气上限应 +3');
});
