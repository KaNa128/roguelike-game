// 战斗场景：把现有 BattleView / BattlePresenter / BattleModule 包装成标准场景。
// 只通过 BattleModule 门面接入战斗；结果交回 RunController 后按胜负分流。
// 失败停在结算页，点击「返回首页」才清档回首页；胜利回到路线图。

import { BattleView } from '../ui/BattleView.js';
import { BattlePresenter } from '../ui/bridge/BattlePresenter.js';

export function createBattleScene() {
  let ctx;
  let view;
  let presenter = null;
  let module = null;
  let params = {};
  let resultHandled = false;
  let result = null;
  let runComplete = false;
  let returnButton = null;

  function setupReturnButton() {
    if (returnButton || !view?.resultRetry) return;
    // 克隆节点以移除 BattleView 自带的「刷新页面」监听，改为按胜负分流。
    const button = view.resultRetry.cloneNode(false);
    view.resultRetry.replaceWith(button);
    view.resultRetry = button;
    button.classList.add('hidden');
    button.addEventListener('click', () => {
      // 失败或通关都回首页并清档；仅普通 / Boss 胜利回路线图。
      if (result === 'lose' || runComplete) {
        ctx.abandonRun();
        ctx.navigate('home', {}, { replace: true });
        return;
      }
      ctx.navigate('map', { nodeId: params.nodeId });
    });
    returnButton = button;
  }

  function handleResult(payload) {
    if (resultHandled) return;
    resultHandled = true;
    result = payload.result;
    try {
      const snapshot = ctx.applyBattleResult(payload, {
        nodeId: params.nodeId,
        nodeType: params.nodeType,
      });
      runComplete = Boolean(snapshot?.runComplete);
      // 结果浮层在事件回放结束后才显示，先写入标记让它使用通关文案。
      if (view) view.runComplete = runComplete;
    } catch (error) {
      console.error('战斗结果写回失败', error);
    }

    if (returnButton) {
      returnButton.textContent =
        result === 'lose' || runComplete
          ? ctx.texts['scene.battle.returnHome']
          : ctx.texts['scene.battle.returnMap'];
      returnButton.classList.remove('hidden');
    }
  }

  return {
    id: 'battle',

    mount(container, context) {
      ctx = context;
      view = new BattleView({
        root: container,
        config: ctx.config,
        onKey: (key) => presenter?.handleKey(key),
        // 战斗中点击敌人切换攻击目标。
        onTargetSelect: (index) => presenter?.selectTarget(index),
        // 战斗内背包统一走全局浮层，避免两套背包。
        onInventory: () => ctx.openOverlay('inventory'),
      });
      setupReturnButton();
    },

    init(nextParams = {}) {
      params = nextParams;
      resultHandled = false;
      result = null;
      runComplete = false;
      view.runComplete = false;

      view.overlay.classList.add('hidden');
      returnButton?.classList.add('hidden');

      module = ctx.createBattle();
      presenter = new BattlePresenter({
        module,
        view,
        config: ctx.config,
        // 回放结束后刷新 HUD，保证排布阶段的道具栏「使用」及时解禁。
        onSettled: () => ctx.refreshHud?.(),
        // 每条事件应用后刷新 HUD，让顶部血量 / 杀气与战斗画面逐帧同步。
        onEvent: () => ctx.refreshHud?.(),
      });
      module.onResult((payload) => handleResult(payload));

      const enemyCount = Math.min(3, Math.max(1, Number(params.enemies) || 1));
      view.setEnemyCount(enemyCount);

      const input = ctx.getBattleInput({
        nodeId: params.nodeId,
        bossId: params.bossId,
        enemies: params.enemies,
        scaling: params.floor ? { floor: params.floor } : params.scaling,
      });
      // 多敌人：按站位从左到右复制同一个 boss，后续接入不同敌人配置时改为不同 id。
      if (enemyCount > 1) input.bossIds = Array.from({ length: enemyCount }, () => input.bossId);
      presenter.start(input);
      ctx.refreshHud?.();
    },

    // 顶部道具栏：仅排布阶段可点用，立即生效、不占操作队列。
    useItemBarSlot(index) {
      const outcome = module?.useItemBarSlot(index);
      if (outcome?.ok) {
        if (!presenter?.playing) view?.render(module.getSnapshot());
        ctx.refreshHud?.();
      }
      return outcome ?? null;
    },

    canUseItemBar() {
      const snapshot = module?.getSnapshot?.();
      return Boolean(snapshot && snapshot.phase === 'PLAYER_PLANNING' && !snapshot.result);
    },

    getItemBarSnapshot() {
      return module?.getSnapshot?.()?.itemBar ?? null;
    },

    // HUD 用：优先读取战斗画面当前展示的血量 / 杀气，保证回放过程逐帧同步。
    getBattleHudSnapshot() {
      const displayed = view?.getPlayerHudSnapshot?.();
      if (displayed) return displayed;
      const snapshot = module?.getSnapshot?.();
      if (!snapshot) return null;
      return {
        hp: snapshot.player.hp,
        maxHp: snapshot.player.maxHp,
        rage: snapshot.player.rage,
        maxRage: snapshot.player.maxRage,
      };
    },

    // 战斗中丢弃道具：同步战斗内快照，避免战斗结束回写时复活该道具。
    discardItemBarSlot(index) {
      const outcome = module?.discardItemBarSlot?.(index) ?? { ok: false };
      if (outcome.ok) ctx.refreshHud?.();
      return outcome;
    },

    leave() {
      presenter?.destroy();
      module?.abort();
      presenter = null;
      module = null;
    },

    destroy() {
      view?.root.replaceChildren();
      presenter = null;
      module = null;
    },
  };
}
