// 场景能力集合：场景只能通过这里读快照、发跳转、开关浮层。
// 不持有 DOM；所有 DOM 行为由 main.js 注入的渲染宿主实现。

export function createSceneContext({ manager, runController, config, createBattle, overlayManager, refreshHud, tutorial = null }) {
  const openOverlay = (id, params) => overlayManager.open(id, params);

  const startTutorialSession = () => {
    const tutorialConfig = (config.tutorial?.tutorials ?? []).find((item) => item.enabled);
    if (!tutorialConfig) throw new Error('SceneContext: config/tutorial.json 缺少启用的教程');
    return runController.startTutorial(tutorialConfig.map, {
      startEventId: tutorialConfig.startEventId,
    });
  };

  return Object.freeze({
    config,
    texts: config.ui.texts,

    // 教程门面（由 main.js 组装注入）：场景与 UI 只 notify 事件、查询步骤，不 import ui 层。
    tutorial,
    startTutorialSession,
    // 断点续播：重开教程会话后按步骤推导的对齐方案快进局内状态，返回应落到的场景与参数。
    // 教程会话每次全新重建，若不把起点节点标记完成，续播步骤的目标节点会不可达。
    resumeTutorialSession: (plan) => {
      const tutorialConfig = (config.tutorial?.tutorials ?? []).find((item) => item.enabled);
      if (!tutorialConfig) throw new Error('SceneContext: config/tutorial.json 缺少启用的教程');
      runController.startTutorial(tutorialConfig.map, {
        startEventId: tutorialConfig.startEventId,
      });
      if (plan?.fastForwardStart) runController.fastForwardTutorialStart();
      if (plan?.targetScene === 'battle') {
        return {
          scene: 'battle',
          params: runController.getTutorialBattleParams(tutorialConfig.battleNodeId),
        };
      }
      return { scene: 'map', params: {} };
    },
    endTutorialSession: () => runController.endTutorial(),

    // HUD「教程」按钮入口：教程进行中恢复聚光灯；已结束 / 未开始则弹询问，选「是」重开教程会话。
    // 战斗中不打断正式局，直接忽略。
    openTutorialEntry: async () => {
      if (!tutorial || manager.current() === 'battle') return;
      if (tutorial.isActive()) {
        tutorial.reveal();
        return;
      }
      const choice = await tutorial.showEntryDialog(tutorial.getEntryStatus() ?? 'none');
      if (choice !== 'yes') return;
      tutorial.start();
      startTutorialSession();
      manager.navigate('map', {});
    },

    navigate: (sceneId, params, options) => manager.navigate(sceneId, params, options),
    back: (params) => manager.back(params),
    current: () => manager.current(),
    onChange: (listener) => manager.onChange(listener),

    hasRun: () => runController.hasRun(),
    getRunSnapshot: () => runController.getSnapshot(),
    getHudSnapshot: () => {
      const snapshot = runController.getHudSnapshot();
      const scene = manager.currentScene?.();
      // 战斗中血量 / 杀气以战斗实时快照为准，保证顶部栏与战斗界面同步。
      const battleHud = scene?.getBattleHudSnapshot?.();
      if (battleHud) Object.assign(snapshot, battleHud);
      // 战斗中道具栏以战斗内快照为准，使用后立刻反映到 HUD。
      const battleBar = scene?.getItemBarSnapshot?.();
      if (battleBar) snapshot.itemBar = battleBar;
      snapshot.itemBarUsable = Boolean(scene?.canUseItemBar?.());
      return snapshot;
    },
    getStatsSnapshot: () => runController.getStatsSnapshot(),
    getInventorySnapshot: () => ({
      ...runController.getInventorySnapshot(),
      inBattle: manager.current() === 'battle',
    }),
    getMapSnapshot: () => runController.getMapSnapshot(),
    completeNode: (nodeId) => runController.completeNode(nodeId),

    getEventSnapshot: (nodeId) => runController.getEventSnapshot(nodeId),
    resolveEventChoice: (nodeId, choiceId) => runController.resolveEventChoice(nodeId, choiceId),
    getChestSnapshot: (nodeId) => runController.getChestSnapshot(nodeId),
    openChest: (nodeId) => runController.openChest(nodeId),
    getShopSnapshot: () => runController.getShopSnapshot(),
    resetShopSession: () => runController.resetShopSession(),
    buyShopOffer: (columnId, offerId) => runController.buyShopOffer(columnId, offerId),
    refreshShopColumn: (columnId) => runController.refreshShopColumn(columnId),
    getSkillTreeSnapshot: () => runController.getSkillTreeSnapshot(),
    upgradeSkill: (skillId) => runController.upgradeSkill(skillId),
    useSkillTome: (skillId) => runController.useSkillTome(skillId),
    enhanceWeapon: (weaponId) => runController.enhanceWeapon(weaponId),
    toggleEquipItem: (itemId) => runController.toggleEquipItem(itemId),

    getBattleInput: (params) => runController.getBattleInput(params),
    useItemBarSlot: (index) => manager.currentScene?.()?.useItemBarSlot?.(index) ?? null,
    discardItemBarSlot: (index) => {
      const outcome = runController.discardItemBarSlot(index);
      // 战斗中道具栏在战斗内另有一份快照，需同步丢弃，否则战斗结束会回写复活。
      if (outcome.ok) manager.currentScene?.()?.discardItemBarSlot?.(index);
      return outcome;
    },
    refreshHud: () => refreshHud?.(),
    refreshOverlay: () => overlayManager.refreshCurrent(),
    applyBattleResult: (payload, meta) => runController.applyBattleResult(payload, meta),
    startRun: (options) => runController.startRun(options),
    abandonRun: () => runController.resetRun(),
    // 立即写档：设置里的「返回首页」用它保存当前进度。
    persistRun: () => runController.persist(),

    createBattle,
    openOverlay,
    closeOverlay: (result) => overlayManager.close(result),
    openInventory: () => openOverlay('inventory'),
    closeInventory: () => overlayManager.close(null),
  });
}
