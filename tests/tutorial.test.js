// 新手教程逻辑层用例（§13）：状态机推进、持久化门控与还原、断点续播、
// skip / finish 落库、目标缺失跳过、固定地图与步骤契约校验。全部无 DOM。
import { loadConfig } from '../src/data/ConfigLoader.js';
import { RunController } from '../src/meta/RunController.js';
import {
  TutorialManager,
  TUTORIAL_STORAGE_KEY,
} from '../src/tutorial/TutorialManager.js';
import {
  TUTORIAL_EVENTS,
  isKnownTutorialEvent,
} from '../src/tutorial/tutorialEvents.js';
import { test, assert, assertEqual } from './runner.js';

// ---- 测试脚手架 -------------------------------------------------------

// 注入用的假 localStorage：与浏览器 Storage 同接口（getItem / setItem / removeItem）。
function createFakeStorage() {
  const map = new Map();
  return {
    map,
    getItem: (key) => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => map.set(key, String(value)),
    removeItem: (key) => map.delete(key),
  };
}

function readRecord(storage) {
  const raw = storage.getItem(TUTORIAL_STORAGE_KEY);
  return raw ? JSON.parse(raw) : null;
}

// 合成脚本：覆盖 map / battle 两个场景与动作步、收尾步，避免测试依赖正式配置演进。
// 结构与真实 tutorial.json 一致：等待 battle.entered 的步骤仍属 map 场景（点战斗节点），
// 首个 battle 场景步骤是 battle_try。
function makeTutorialConfig() {
  return {
    id: 'tutorial_synthetic',
    version: 1,
    steps: [
      { id: 'map_intro', scene: 'map', targets: ['hud.root'], textKey: 'k1', placement: 'bottom', allowTargetClick: false, advanceOn: { event: 'tutorial.next' } },
      { id: 'map_start_node', scene: 'map', targets: ['map.node.start'], textKey: 'k2', placement: 'top', allowTargetClick: true, advanceOn: { event: 'event.opened' } },
      { id: 'event_intro', scene: 'map', targets: ['event.panel'], textKey: 'k3', placement: 'center', allowTargetClick: false, advanceOn: { event: 'tutorial.next' } },
      { id: 'battle_enter', scene: 'map', targets: ['map.node.battle'], textKey: 'k4', placement: 'top', allowTargetClick: true, advanceOn: { event: 'battle.entered' } },
      { id: 'battle_try', scene: 'battle', targets: ['battle.panel'], textKey: 'k5', placement: 'top', allowTargetClick: true, advanceOn: { event: 'battle.turnStarted' } },
      { id: 'done_step', scene: 'battle', targets: [], textKey: 'k6', placement: 'center', allowTargetClick: false, advanceOn: { event: 'tutorial.finished' } },
    ],
  };
}

function createManager(tutorialConfig = makeTutorialConfig(), storage = createFakeStorage()) {
  const emitted = [];
  const manager = new TutorialManager({
    tutorialConfig,
    storage,
    onStepChange: (step) => emitted.push(step ? step.id : null),
  });
  return { manager, storage, emitted, tutorialConfig };
}

// ---- 1. 入口：选「是」建会话，选「否」不留任何状态 ----------------------

test('教程入口: start 建立会话并写入 in_progress，未开始时无记录', async () => {
  const { manager, storage } = createManager();
  assertEqual(manager.getEntryStatus(), 'none', '未开始时应为 none');
  assertEqual(manager.isActive(), false);
  assertEqual(manager.currentStep(), null);
  assertEqual(storage.map.size, 0, '未开始时不得写 storage');

  // 选「是」：start 建立会话。
  const first = manager.start();
  assertEqual(first.id, 'map_intro');
  assertEqual(manager.isActive(), true);
  assertEqual(manager.currentStep().id, 'map_intro');
  const record = readRecord(storage);
  assertEqual(record.status, 'in_progress');
  assertEqual(record.stepId, 'map_intro');
});

// ---- 2. 步骤按 advanceOn.event 推进 ------------------------------------

test('步骤推进: 匹配事件前进、未匹配事件不推进', async () => {
  const { manager } = createManager();
  manager.start();

  assertEqual(manager.notify(TUTORIAL_EVENTS.NEXT), true);
  assertEqual(manager.currentStep().id, 'map_start_node');

  // 当前步期待 event.opened；没有任何同场景后续步骤期待的事件一律不推进。
  assertEqual(manager.notify('event.closed'), false);
  assertEqual(manager.currentStep().id, 'map_start_node');
  // battle.turnStarted 由 battle_try 期待，但跨场景边界（battle）不追赶。
  assertEqual(manager.notify(TUTORIAL_EVENTS.BATTLE_TURN_STARTED, { turn: 2 }), false);
  assertEqual(manager.currentStep().id, 'map_start_node');

  assertEqual(manager.notify(TUTORIAL_EVENTS.EVENT_OPENED, { nodeId: 't0_0' }), true);
  assertEqual(manager.currentStep().id, 'event_intro');

  // event_intro 之后：battle.entered 会被同场景 battle_enter 追赶命中，
  // 但 battle.turnStarted 属 battle 场景步骤，扫描在场景边界停止 → 不推进。
  assertEqual(manager.notify(TUTORIAL_EVENTS.BATTLE_TURN_STARTED, { turn: 2 }), false);
  assertEqual(manager.currentStep().id, 'event_intro');

  assertEqual(manager.notify(TUTORIAL_EVENTS.NEXT), true);
  assertEqual(manager.currentStep().id, 'battle_enter');
  assertEqual(manager.notify(TUTORIAL_EVENTS.BATTLE_ENTERED), true);
  assertEqual(manager.currentStep().id, 'battle_try');
});

test('步骤推进: 未激活时 notify 一律返回 false', async () => {
  const { manager } = createManager();
  assertEqual(manager.notify(TUTORIAL_EVENTS.NEXT), false);
  assertEqual(manager.currentStep(), null);
});

test('事件追赶: 直接完成动作可跳过同场景描述步', async () => {
  const { manager } = createManager();
  manager.start();
  // map_intro 期待 tutorial.next，直接上报 event.opened：
  // 追赶命中同场景的 map_start_node（动作步视为已完成）→ 落到 event_intro。
  assertEqual(manager.notify(TUTORIAL_EVENTS.EVENT_OPENED, { nodeId: 't0_0' }), true);
  assertEqual(manager.currentStep().id, 'event_intro');
});

// ---- 3. 教程会话不产生 SaveRecord、结束后原存档不变 ---------------------

test('教程会话: persist 门控生效，endTutorial 还原且不删档', async () => {
  const config = await loadConfig();
  const saved = [];
  const cleared = [];
  const saveManager = {
    save: (record) => {
      saved.push(JSON.parse(JSON.stringify(record)));
      return Promise.resolve();
    },
    clear: () => {
      cleared.push(1);
      return Promise.resolve();
    },
  };
  const controller = new RunController({ config, seed: 123, saveManager });
  controller.startRun({ seed: 123 });
  assertEqual(saved.length, 1, '正式开局应写一次档');
  const before = controller.toSaveRecord();

  const tutorial = config.tutorial.tutorials[0];
  controller.startTutorial(tutorial.map, { startEventId: tutorial.startEventId });
  assertEqual(controller.isTutorialSession(), true);
  assertEqual(saved.length, 1, 'startTutorial 本身不得写档');
  // 教程固定图已接管路线图。
  assertEqual(controller.getMapSnapshot().nodes[0].id, 't0_0');

  // 教程内的各类进度操作全部被 persist 门控拦截。
  controller.completeNode('t0_0');
  controller.setLastScene('battle', { nodeId: 't3_0' });
  controller.applyBattleResult(
    { result: 'win', playerSavedData: controller.runState.toSavedData() },
    { nodeId: 't3_0' },
  );
  assertEqual(saved.length, 1, '教程会话内不得写 SaveRecord');

  controller.endTutorial();
  assertEqual(controller.isTutorialSession(), false);
  assertEqual(saved.length, 1, 'endTutorial 不得追加写档');
  assertEqual(cleared.length, 0, 'endTutorial 不得清档');
  // 还原教程前快照：楼层 / 节点 / 玩家状态与正式图一致。
  const after = controller.toSaveRecord();
  assertEqual(after.floor, before.floor);
  assertEqual(after.nodeId, before.nodeId);
  assertEqual(after.player.hp, before.player.hp);
  assertEqual(after.map.nodes[0].id, before.map.nodes[0].id);
  assert(after.map.nodes[0].id !== 't0_0', '还原后不应停留在教程固定图');
});

// ---- 4. localStorage 断点续播 ------------------------------------------

test('断点续播: 新实例从 storage 的 stepId 恢复', async () => {
  const { manager, storage, tutorialConfig } = createManager();
  manager.start();
  manager.notify(TUTORIAL_EVENTS.NEXT);
  manager.notify(TUTORIAL_EVENTS.EVENT_OPENED, { nodeId: 't0_0' });
  assertEqual(readRecord(storage).stepId, 'event_intro');

  const resumed = new TutorialManager({ tutorialConfig, storage });
  const step = resumed.resume();
  assertEqual(step.id, 'event_intro', '应从断点步骤恢复');
  assertEqual(resumed.isActive(), true);
});

test('断点续播: 未知 stepId / 非 in_progress 记录回退第一步', async () => {
  const { storage, tutorialConfig } = createManager();
  storage.setItem(TUTORIAL_STORAGE_KEY, JSON.stringify({
    stepId: 'ghost_step',
    status: 'in_progress',
    updatedAt: 1,
  }));
  const resumed = new TutorialManager({ tutorialConfig, storage });
  assertEqual(resumed.resume().id, 'map_intro');

  storage.setItem(TUTORIAL_STORAGE_KEY, JSON.stringify({
    stepId: 'event_intro',
    status: 'done',
    updatedAt: 1,
  }));
  const doneResumed = new TutorialManager({ tutorialConfig, storage });
  assertEqual(doneResumed.resume().id, 'map_intro', 'done 状态不应续播到中间步');
});

test('续播计划: fastForwardStart 与 targetScene 边界', async () => {
  const { manager } = createManager();
  manager.start();
  // openedIndex = 1（map_start_node），首个 battle 场景步骤 = battle_try（index 4）。
  let plan = manager.getResumePlan();
  assertEqual(plan.fastForwardStart, false, '起点事件未打开前不追补');
  assertEqual(plan.targetScene, 'map');
  assertEqual(plan.finished, false);

  manager.notify(TUTORIAL_EVENTS.NEXT); // → map_start_node（stepIndex === openedIndex）
  plan = manager.getResumePlan();
  assertEqual(plan.fastForwardStart, false, '停在动作步本身不算已越过');

  manager.notify(TUTORIAL_EVENTS.EVENT_OPENED, { nodeId: 't0_0' }); // → event_intro
  plan = manager.getResumePlan();
  assertEqual(plan.fastForwardStart, true, 'event.opened 之后应追补起点完成');
  assertEqual(plan.targetScene, 'map');

  manager.notify(TUTORIAL_EVENTS.NEXT); // → battle_enter（仍属 map 场景：点战斗节点）
  plan = manager.getResumePlan();
  assertEqual(plan.targetScene, 'map', '等待 battle.entered 的地图步应落路线图');

  manager.notify(TUTORIAL_EVENTS.BATTLE_ENTERED); // → battle_try（首个 battle 场景步）
  plan = manager.getResumePlan();
  assertEqual(plan.targetScene, 'battle', 'battle 场景步骤起应直达战斗');

  manager.notify(TUTORIAL_EVENTS.BATTLE_TURN_STARTED, { turn: 2 }); // → done_step
  plan = manager.getResumePlan();
  assertEqual(plan.finished, true, '最后一步视为已完成');
});

// ---- 5. skip / finish 状态落库 ------------------------------------------

test('skip 写入 skipped + 当前步，finish 写入 done + 末步', async () => {
  const { manager, storage, emitted } = createManager();
  manager.start();
  manager.notify(TUTORIAL_EVENTS.NEXT);
  manager.skip();
  const record = readRecord(storage);
  assertEqual(record.status, 'skipped');
  assertEqual(record.stepId, 'map_start_node');
  assertEqual(manager.isActive(), false);
  assertEqual(manager.currentStep(), null);
  assertEqual(emitted[emitted.length - 1], null, 'skip 应广播步骤结束(null)');

  // 收尾：重新进入会话后 finish 写 done + 末步 id。
  manager.start();
  manager.finish();
  const done = readRecord(storage);
  assertEqual(done.status, 'done');
  assertEqual(done.stepId, 'done_step');
});

test('收尾步: 上报 tutorial.finished 即完成会话', async () => {
  const { manager, storage } = createManager();
  manager.start();
  manager.notify(TUTORIAL_EVENTS.NEXT);
  manager.notify(TUTORIAL_EVENTS.EVENT_OPENED, { nodeId: 't0_0' });
  manager.notify(TUTORIAL_EVENTS.NEXT);
  manager.notify(TUTORIAL_EVENTS.BATTLE_ENTERED);
  manager.notify(TUTORIAL_EVENTS.BATTLE_TURN_STARTED, { turn: 2 });
  assertEqual(manager.currentStep().id, 'done_step');
  assertEqual(manager.notify(TUTORIAL_EVENTS.FINISHED), true);
  assertEqual(readRecord(storage).status, 'done');
  assertEqual(manager.isActive(), false);
});

// ---- 6. 目标缺失跳过该步并继续 ------------------------------------------

test('目标解析: 任一目标缺失返回 null，全部命中返回元素数组', async () => {
  const { manager } = createManager();
  manager.start();
  manager.notify(TUTORIAL_EVENTS.NEXT); // map_start_node: targets = [map.node.start]
  const step = manager.currentStep();

  const hit = manager.resolveTargets(step, () => ({ fake: true }));
  assertEqual(hit.length, 1);
  assertEqual(manager.resolveTargets(step, () => null), null);

  // 多目标缺一即视为缺失。
  const multi = manager.resolveTargets(
    { id: 'multi', targets: ['a', 'b'] },
    (name) => (name === 'a' ? { fake: true } : null),
  );
  assertEqual(multi, null);
});

test('skipCurrentStep: 跳过当前步继续下一步，越过末步即 finish', async () => {
  const { manager, storage } = createManager();
  manager.start();
  const next = manager.skipCurrentStep();
  assertEqual(next.id, 'map_start_node');
  assertEqual(readRecord(storage).stepId, 'map_start_node');

  // 一路跳到底：越过末步后 finish（status done、会话关闭、返回 null）。
  let guard = 0;
  while (manager.skipCurrentStep() && guard < 10) guard += 1;
  assertEqual(manager.isActive(), false);
  assertEqual(manager.currentStep(), null);
  assertEqual(readRecord(storage).status, 'done');
  assertEqual(readRecord(storage).stepId, 'done_step');
});

// ---- 7. 固定地图与步骤契约（config 校验） --------------------------------

test('固定教程图: 结构、战斗节点与起点事件引用完整', async () => {
  const config = await loadConfig();
  assertEqual(config.tutorial.tutorials.length, 1, 'tutorials 恰 1 个');
  const tutorial = config.tutorial.tutorials[0];
  assertEqual(tutorial.enabled, true);

  // 起点事件存在且选项恰 3 个。
  const startEvent = config.events.events.find((entry) => entry.id === tutorial.startEventId);
  assert(startEvent, `起点事件 ${tutorial.startEventId} 必须存在于 events.json`);
  assertEqual(startEvent.choices.length, 3);

  // 战斗节点存在、type=battle、bossId 引用有效。
  const battleNode = tutorial.map.nodes.find((node) => node.id === tutorial.battleNodeId);
  assert(battleNode, `战斗节点 ${tutorial.battleNodeId} 必须存在`);
  assertEqual(battleNode.type, 'battle');
  assert(
    config.bosses.bosses.some((boss) => boss.id === battleNode.bossId),
    '战斗节点 bossId 必须指向存在的敌人',
  );

  // rows / nodes 一一对应，nextIds 引用完整。
  const nodeIds = new Set(tutorial.map.nodes.map((node) => node.id));
  const listed = tutorial.map.rows.flat();
  assertEqual(listed.length, nodeIds.size, 'rows 与 nodes 必须一一对应');
  for (const id of listed) assert(nodeIds.has(id), `rows 引用未知节点 ${id}`);
  for (const node of tutorial.map.nodes) {
    for (const nextId of node.nextIds) assert(nodeIds.has(nextId), `nextIds 引用未知节点 ${nextId}`);
  }
});

test('教程步骤: 事件名 / 文案键 / 目标前缀 / 收尾步契约', async () => {
  const config = await loadConfig();
  const tutorial = config.tutorial.tutorials[0];
  const steps = tutorial.steps;
  assert(steps.length > 0);

  const seen = new Set();
  const allowedPrefixes = ['home.', 'hud.', 'map.', 'event.', 'chest.', 'shop.', 'inventory.', 'settings.', 'skills.', 'battle.'];
  for (const step of steps) {
    assert(!seen.has(step.id), `步骤 id 重复: ${step.id}`);
    seen.add(step.id);
    assert(isKnownTutorialEvent(step.advanceOn.event), `步骤 ${step.id} 事件名越界: ${step.advanceOn.event}`);
    assert(config.ui.texts[step.textKey], `步骤 ${step.id} 缺少文案键 ${step.textKey}`);
    for (const target of step.targets) {
      assert(allowedPrefixes.some((prefix) => target.startsWith(prefix)), `目标 ${target} 不在白名单前缀`);
    }
  }

  // 最后一步（tutorial_done）：无目标、居中、以 tutorial.finished 收尾。
  const last = steps[steps.length - 1];
  assertEqual(last.targets.length, 0, '收尾步不得有目标');
  assertEqual(last.placement, 'center');
  assertEqual(last.advanceOn.event, TUTORIAL_EVENTS.FINISHED);
});
