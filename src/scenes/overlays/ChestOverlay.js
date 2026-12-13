// 宝箱浮层容器：读取宝箱快照并转交视觉组件。

import { ChestModal } from '../../ui/modals/ChestModal.js';
import { TUTORIAL_EVENTS } from '../../tutorial/tutorialEvents.js';

export function createChestOverlay({ config, texts }) {
  return {
    id: 'chest',
    title: texts['overlay.chest.title'],
    defaultCloseResult: null,
    render(body, params, api) {
      // 开箱后正下方已有「拿走奖励」，右上角关闭与它重复，这里收起。
      body.parentElement?.querySelector('.overlay-close')?.classList.add('hidden');
      const modal = new ChestModal({ config, texts });
      modal.mount(body, api.ctx.getChestSnapshot(params.nodeId), api);
      // 面板挂载后上报 chest.entered：教程地图步骤据此切到「打开宝箱」引导。
      api.ctx.tutorial?.notify?.(TUTORIAL_EVENTS.CHEST_ENTERED, { nodeId: params.nodeId });
      return modal;
    },
  };
}
