import { loadConfig } from '../src/data/ConfigLoader.js';
import { validateConfig } from '../src/data/Validator.js';
import { RunController } from '../src/meta/RunController.js';
import { test, assert, assertEqual } from './runner.js';

async function createController(seed = 42) {
  const config = await loadConfig();
  validateConfig(config);
  const controller = new RunController({ config, seed });
  controller.startRun({ seed });
  return { controller, config };
}

test('整局固定三层，每层 Boss 从 boss 池随机且不重复', async () => {
  const { controller, config } = await createController(20261206);
  const plan = controller.getBossPlan();
  assertEqual(plan.length, config.map.floors, '层数等于配置 floors');
  assertEqual(new Set(plan).size, plan.length, '三层 Boss 不重复');

  const bossRoleIds = new Set(
    config.bosses.bosses.filter((boss) => boss.role === 'boss').map((boss) => boss.id),
  );
  for (const bossId of plan) assert(bossRoleIds.has(bossId), 'Boss 必须来自 role=boss');

  const bossNode = controller.getMapSnapshot().nodes.find((node) => node.type === 'boss');
  assertEqual(bossNode.bossId, plan[0], '首层 Boss 节点绑定本层 Boss');
});

test('战斗节点敌人来自小兵池，人数按楼层限制', async () => {
  const { controller, config } = await createController(7);
  const minionIds = new Set(
    config.bosses.bosses.filter((boss) => boss.role === 'minion').map((boss) => boss.id),
  );

  for (let floor = 1; floor <= config.map.floors; floor += 1) {
    controller.floor = floor;
    controller.floorSeed = 1000 + floor;
    const map = controller.createMap(floor);
    const counts = new Set(config.map.battleEnemies[floor - 1].map((entry) => entry.count));
    for (const node of map.nodes.filter((entry) => entry.type === 'battle')) {
      assert(counts.has(node.enemies), `第 ${floor} 层敌人数量必须在配置范围内`);
      assert(node.enemies <= floor, `第 ${floor} 层战斗人数不能超过 ${floor}`);
      assert(minionIds.has(node.bossId), '战斗节点必须使用小兵');
    }
  }
});

test('普通层 Boss 完成后升层，第三层完成后标记通关', async () => {
  const { controller } = await createController(99);

  const firstBoss = controller.getMapSnapshot().nodes.find((node) => node.type === 'boss');
  controller.completeNode(firstBoss.id);
  assertEqual(controller.floor, 2, '第一层 Boss 后升到第二层');
  assertEqual(controller.getSnapshot().runComplete, false, '尚未通关');

  controller.floor = 3;
  controller.floorSeed = 3003;
  controller.map = controller.createMap(3);
  const lastBoss = controller.getMapSnapshot().nodes.find((node) => node.type === 'boss');
  controller.completeNode(lastBoss.id);
  assertEqual(controller.floor, 3, '最后一层不再升层');
  assertEqual(controller.getSnapshot().runComplete, true, '第三层 Boss 完成后标记通关');
});
