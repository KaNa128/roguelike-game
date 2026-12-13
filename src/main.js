// 组合根：加载配置 → 校验 → 创建 RunController / SceneShell / OverlayManager / SceneManager → 启动首个场景。
// 只有这里可以同时 import data / state / meta / scenes / game，并由它注入场景工厂与战斗门面。

import { loadConfig } from './data/ConfigLoader.js';
import { validateConfig } from './data/Validator.js';
import { Rng } from './game/Rng.js';
import { BattleModule } from './game/BattleModule.js';
import { RunController } from './meta/RunController.js';
import { SaveManager } from './state/SaveManager.js';
import { SceneManager } from './meta/SceneManager.js';
import { createSceneContext } from './meta/SceneContext.js';
import { SceneShell } from './scenes/SceneShell.js';
import { createHomeScene } from './scenes/HomeScene.js';
import { createMapScene } from './scenes/MapScene.js';
import { createBattleScene } from './scenes/BattleScene.js';
import { OverlayManager } from './scenes/overlays/OverlayManager.js';
import { createInventoryOverlay } from './scenes/overlays/InventoryOverlay.js';
import { createEventOverlay } from './scenes/overlays/EventOverlay.js';
import { createChestOverlay } from './scenes/overlays/ChestOverlay.js';
import { createShopOverlay } from './scenes/overlays/ShopOverlay.js';
import { createSkillTreeOverlay } from './scenes/overlays/SkillTreeOverlay.js';
import { createSettingsOverlay } from './scenes/overlays/SettingsOverlay.js';
import { TutorialManager } from './tutorial/TutorialManager.js';
import { TUTORIAL_EVENTS } from './tutorial/tutorialEvents.js';
import { TutorialOverlay } from './ui/tutorial/TutorialOverlay.js';

function showBootError(root, error) {
  root.innerHTML = '';
  const box = document.createElement('div');
  box.className = 'boot-error';

  const title = document.createElement('h1');
  title.textContent = '启动失败';
  const detail = document.createElement('pre');
  detail.textContent = `${error?.message ?? error}`;

  box.append(title, detail);
  root.appendChild(box);
}

async function boot() {
  const root = document.getElementById('app');
  try {
    const config = await loadConfig();
    validateConfig(config);

    const query = new URLSearchParams(window.location.search);
    const querySeed = Number(query.get('seed'));
    const debugSeed = Number.isInteger(querySeed) && querySeed > 0 ? querySeed : undefined;
    const seed = debugSeed ?? 20261118;
    const floor = Math.max(1, Number(query.get('floor')) || 1);
    const transitionMs = config.scenes.transition?.durationMs ?? 320;
    const texts = config.ui.texts;

    const saveManager = new SaveManager({
      schemaVersion: config.battleConfig.schemaVersion ?? 1,
    });
    const runController = new RunController({ config, seed, saveManager });
    // 读取失败（含高版本存档）只提示，不清理用户存档。
    try {
      const saved = await saveManager.load();
      if (saved) runController.restore(saved);
    } catch (error) {
      console.warn('读取存档失败，本次按新开局处理：', error);
    }
    const shell = new SceneShell({ root, config, transitionMs });

    // 教程组装：状态机（无 DOM）+ 浮层（DOM 层）。tutorial.json 无启用教程时整条链路为 null，行为与旧版一致。
    let tutorialOverlay = null;
    const tutorialConfig = (config.tutorial?.tutorials ?? []).find((item) => item.enabled) ?? null;
    const tutorialManager = tutorialConfig
      ? new TutorialManager({
          tutorialConfig,
          texts,
          // localStorage 适配器：隐私模式等写入失败只影响进度记忆（§3 教程进度属 UI 偏好）。
          storage: {
            getItem: (key) => {
              try {
                return localStorage.getItem(key);
              } catch {
                return null;
              }
            },
            setItem: (key, value) => {
              try {
                localStorage.setItem(key, value);
              } catch {
                // 忽略：教程不因存储不可用而中断。
              }
            },
          },
          onStepChange: (step) => tutorialOverlay?.handleStepChange(step),
        })
      : null;
    tutorialOverlay = tutorialManager
      ? new TutorialOverlay({
          host: shell.tutorialHost,
          manager: tutorialManager,
          texts,
          // 步骤声明的 scene 与当前场景不一致时先隐藏，等 scene.entered 再重绘。
          getScene: () => manager.current(),
          // 收尾弹窗轮播各层 BOSS：只取 role = boss 的待机动图，不写死资源路径。
          bosses: (config.bosses?.bosses ?? [])
            .filter((boss) => boss.role === 'boss')
            .map((boss) => ({ name: boss.name, gif: boss.art?.idle })),
        })
      : null;
    const tutorialFacade = tutorialManager
      ? Object.freeze({
          isActive: () => tutorialManager.isActive(),
          notify: (event, payload) => {
            const advanced = tutorialManager.notify(event, payload);
            // 事件上报往往伴随场景 / 浮层 DOM 变化，统一重算挖孔与气泡。
            tutorialOverlay?.relayout();
            return advanced;
          },
          start: () => tutorialManager.start(),
          resume: () => tutorialManager.resume(),
          // 断点续播对齐方案（纯步骤表推导），由 HomeScene 交给 ctx.resumeTutorialSession 消费。
          getResumePlan: () => tutorialManager.getResumePlan(),
          skip: () => tutorialManager.skip(),
          // 异常退出（教程战斗失败）：结束会话但保留 in_progress，下次可继续学习（§5.5）。
          stop: () => tutorialManager.stop(),
          finish: () => tutorialManager.finish(),
          getEntryStatus: () => tutorialManager.getEntryStatus(),
          currentStep: () => tutorialManager.currentStep(),
          // 场景 / 棋盘重建 DOM 后由接入点调用，重算聚光灯位置。
          relayout: () => tutorialOverlay?.relayout(),
          // 结算回放期间隐藏聚光灯，回放结束恢复（§5.5）。
          suspend: () => tutorialOverlay?.suspend(),
          awake: () => tutorialOverlay?.awake(),
          onStepChange: (cb) => tutorialOverlay?.addStepListener(cb),
          showEntryDialog: (status) => tutorialOverlay?.showEntryDialog(status) ?? Promise.resolve('no'),
          showDoneDialog: () => tutorialOverlay?.showDoneDialog() ?? Promise.resolve('done'),
          // 教程战斗失败提示（§5.5）：结束后可再次从「踏入江湖」继续学习。
          showFailDialog: () => tutorialOverlay?.showFailDialog() ?? Promise.resolve('ok'),
          reveal: () => tutorialOverlay?.reveal(),
        })
      : null;

    const overlays = {
      inventory: createInventoryOverlay({ config, texts }),
      event: createEventOverlay({ config, texts }),
      chest: createChestOverlay({ config, texts }),
      shop: createShopOverlay({ config, texts }),
      skills: createSkillTreeOverlay({ config, texts }),
      settings: createSettingsOverlay({ config, texts }),
    };
    const overlayManager = new OverlayManager({
      host: shell.overlayHost,
      overlays,
      // 浮层关闭后刷新 HUD，保证金币 / 强化次数 / 技能点 / 道具栏立即同步；同时恢复被暂停的教程。
      onClose: (id) => {
        // 背包 / 技能树 / 设置讲解的收尾步骤依靠各自的关闭事件推进（§5.2），只上报刚关闭的那个浮层。
        if (id === 'inventory') tutorialFacade?.notify(TUTORIAL_EVENTS.INVENTORY_CLOSED, {});
        if (id === 'settings') tutorialFacade?.notify(TUTORIAL_EVENTS.SETTINGS_CLOSED, {});
        if (id === 'skills') tutorialFacade?.notify(TUTORIAL_EVENTS.SKILLS_CLOSED, {});
        shell.hud.render(context.getHudSnapshot());
        tutorialOverlay?.handleOverlayClosed();
      },
      // 教程激活且当前步骤不指向该浮层时暂停聚光灯（§2 层级约束）。
      onOpen: (id) => {
        if (id === 'inventory') tutorialFacade?.notify(TUTORIAL_EVENTS.INVENTORY_OPENED, {});
        if (id === 'settings') tutorialFacade?.notify(TUTORIAL_EVENTS.SETTINGS_OPENED, {});
        if (id === 'skills') tutorialFacade?.notify(TUTORIAL_EVENTS.SKILLS_OPENED, {});
        tutorialOverlay?.handleOverlayOpened(id);
      },
    });

    const manager = new SceneManager({
      host: shell,
      scenes: {
        home: createHomeScene,
        map: createMapScene,
        battle: createBattleScene,
      },
      loadingText: texts['scene.loading'],
      transitionMs,
    });

    // 教程会话统一退出出口（P2）：skip 或收尾弹窗触发 finish（步骤变为 null）后，
    // 还原教程前的正式局快照（不删档）并回到首页；未开过会话（如续播直接完成）不动正式局。
    tutorialFacade?.onStepChange((step) => {
      if (step) return;
      if (!runController.isTutorialSession()) return;
      runController.endTutorial();
      shell.refreshHud();
      manager.navigate('home', {}, { replace: true });
    });

    // 每场战斗使用独立 Rng，避免同一次会话内重复同一套 Boss 意图。
    let battleCount = 0;
    const context = createSceneContext({
      manager,
      runController,
      config,
      overlayManager,
      tutorial: tutorialFacade,
      // HUD 在战斗内也要随道具栏使用 / 阶段变化刷新。
      refreshHud: () => shell.refreshHud(),
      createBattle: () => {
        battleCount += 1;
        return new BattleModule({ config, rng: new Rng(seed + battleCount) });
      },
    });

    manager.setContext(context);
    shell.setContext(context);
    overlayManager.setContext(context);

    // 每次切场景都记录，刷新后由 runController.lastScene 决定落到哪一页。
    manager.onChange(({ to, params }) => {
      runController.setLastScene(to, params);
    });

    // 调试入口：?scene=battle 直接进战斗，?scene=map 直接进路线图，?scene=shop 直接开商店。
    const requested = query.get('scene');
    if (requested === 'battle' || requested === 'map' || requested === 'shop') {
      if (!runController.hasRun()) runController.startRun({ floor, seed: debugSeed });
    }

    // 调试用：?gold=1000 设置金币；?itembar=item_a,item_b 预填充道具栏。
    if (runController.hasRun()) {
      const debugGold = Number(query.get('gold'));
      if (Number.isFinite(debugGold) && debugGold >= 0) {
        runController.runState.gold = Math.floor(debugGold);
      }
      const barIds = (query.get('itembar') ?? '')
        .split(',')
        .map((id) => id.trim())
        .filter(Boolean);
      if (barIds.length > 0) {
        const validIds = new Set(config.items.items.map((item) => item.id));
        const bar = runController.runState.itemBar;
        bar.fill(null);
        barIds
          .filter((id) => validIds.has(id))
          .slice(0, bar.length)
          .forEach((id, index) => {
            bar[index] = id;
          });
      }
    }

    // 无调试参数时按存档恢复上次页面：路线图直接回到地图，战斗则重打当前节点。
    let startScene = requested === 'shop' ? 'map' : (requested ?? 'home');
    let startParams = {
      bossId: query.get('boss') ?? undefined,
      // 调试用：?enemies=2 / 3 预览多敌人站位，正式战斗默认 1。
      enemies: query.get('enemies') ?? undefined,
      nodeId: requested ? `debug_${requested}` : undefined,
      nodeType: requested === 'battle' ? 'battle' : undefined,
    };

    if (!requested && runController.hasRun()) {
      const savedScene = runController.getLastScene();
      const savedNodeId = runController.nodeId;
      const savedNodeType = savedNodeId ? runController.findNode(savedNodeId)?.type : null;
      if (savedScene === 'map') {
        startScene = 'map';
        startParams = savedNodeId ? { nodeId: savedNodeId } : {};
      } else if (savedScene === 'battle' && (savedNodeType === 'battle' || savedNodeType === 'boss')) {
        startScene = 'battle';
        startParams = { nodeId: savedNodeId, nodeType: savedNodeType };
      }
    }

    await manager.start(startScene, startParams);

    // 预留: 供控制台调试与自动化验收使用。
    window.game = { manager, runController, shell, overlayManager, saveManager, context };

    // 调试用：?scene=shop 直接打开商店浮层，方便验证购买入道具栏。
    if (requested === 'shop') await context.openOverlay('shop', {});
  } catch (error) {
    console.error(error);
    showBootError(root, error);
  }
}

boot();
