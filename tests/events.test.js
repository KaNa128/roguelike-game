import { loadConfig } from '../src/data/ConfigLoader.js';
import { RunController } from '../src/meta/RunController.js';
import { validateConfig } from '../src/data/Validator.js';
import { deepClone } from '../src/utils/deepClone.js';
import { test, assert, assertEqual } from './runner.js';

test('每层起点固定播放对应章节事件', async () => {
  const config = await loadConfig();
  const controller = new RunController({ config, seed: 42 });
  controller.startRun({ seed: 42 });

  for (const floor of [1, 2, 3]) {
    controller.floor = floor;
    controller.floorSeed = 1000 + floor;
    controller.map = controller.createMap(floor);
    const startNode = controller.map.nodes.find((node) => node.row === 0);
    const snapshot = controller.getEventSnapshot(startNode.id);
    assertEqual(snapshot.event.id, `event_chapter_${floor}`, `第 ${floor} 层起点事件`);
    assertEqual(snapshot.event.tier, 'floorStart', `第 ${floor} 层起点事件标记`);
  }
});

test('普通事件节点不会抽到章节事件', async () => {
  const config = await loadConfig();
  const controller = new RunController({ config, seed: 7 });
  controller.startRun({ seed: 7 });
  controller.floorSeed = 2001;
  controller.map = controller.createMap(1);

  const ordinaryNodes = controller.map.nodes.filter((node) => node.row > 0);
  assert(ordinaryNodes.length > 0, '地图中应存在普通节点');
  for (const node of ordinaryNodes) {
    const snapshot = controller.getEventSnapshot(node.id);
    assert(snapshot.event.tier !== 'floorStart', `普通节点 ${node.id} 抽到了章节事件`);
  }
});

test('章节事件不进入普通事件池', async () => {
  const config = await loadConfig();
  const pool = config.events.events.filter((event) => event.tier !== 'floorStart');
  assert(pool.length >= 2, '普通事件池至少保留原有事件');
  const chapterFloors = config.events.events
    .filter((event) => event.tier === 'floorStart')
    .map((event) => event.floor)
    .sort();
  assertEqual(chapterFloors.join(','), '1,2,3', '章节事件楼层');
});

test('缺少某层章节事件时配置校验失败', async () => {
  const config = await loadConfig();
  const broken = deepClone(config);
  broken.events.events = broken.events.events.filter(
    (event) => !(event.tier === 'floorStart' && event.floor === 2),
  );

  let message = '';
  try {
    validateConfig(broken);
  } catch (error) {
    message = error.message;
  }
  assert(message.includes('第 2 层的章节事件'), `错误信息应指出缺少第 2 层章节事件，实际：${message}`);
});
