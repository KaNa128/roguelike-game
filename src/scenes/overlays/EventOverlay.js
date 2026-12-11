// 事件浮层容器：读取事件快照并转交视觉组件。

import { EventModal } from '../../ui/modals/EventModal.js';
import { TUTORIAL_EVENTS } from '../../tutorial/tutorialEvents.js';

export function createEventOverlay({ config, texts }) {
  return {
    id: 'event',
    title: texts['overlay.event.title'],
    defaultCloseResult: null,
    render(body, params, api) {
      // 教程聚光灯目标（§7）：面板与关闭按钮由容器统一挂载，视觉组件不感知层级。
      const panel = body.parentElement;
      panel?.setAttribute('data-tutorial-target', 'event.panel');
      panel?.querySelector('.overlay-close')?.setAttribute('data-tutorial-target', 'event.close');

      const modal = new EventModal({ config, texts });
      modal.mount(body, api.ctx.getEventSnapshot(params.nodeId), api);
      // 上报须在面板 DOM 挂载后：步骤 7 的推进条件就是 event.opened。
      api.ctx.tutorial?.notify?.(TUTORIAL_EVENTS.EVENT_OPENED, { nodeId: params.nodeId });
      return modal;
    },
  };
}
