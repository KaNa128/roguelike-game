// 宝箱浮层视觉：中央宝箱图，点击开箱后展示获得物清单。

import { effectLabel } from './text.js';
import { TUTORIAL_EVENTS } from '../../tutorial/tutorialEvents.js';

export class ChestModal {
  constructor({ config, texts }) {
    this.config = config;
    this.texts = texts;
  }

  // OverlayManager 关闭浮层时调用：上报 chest.closed（教程宝箱步骤的推进条件）。
  destroy() {
    this.api?.ctx?.tutorial?.notify?.(TUTORIAL_EVENTS.CHEST_CLOSED, { nodeId: this.nodeId });
  }

  mount(container, snapshot, api) {
    this.api = api;
    this.nodeId = snapshot.nodeId;
    this.chest = snapshot.chest;
    this.container = container;
    this.rewards = [];
    this.render(snapshot.opened);
  }

  render(opened) {
    this.container.innerHTML = '';
    this.container.classList.add('chest-modal');

    const stage = document.createElement('div');
    stage.className = 'chest-modal__stage';
    const image = document.createElement('img');
    image.className = 'chest-modal__image';
    image.alt = this.chest.name;
    // 未开启时优先显示静帧，点击开箱后再播放 GIF，避免动画在开箱前自动循环。
    image.src = this.chest.closedImage || this.chest.gif;
    image.addEventListener('error', () => stage.classList.add('is-missing'));
    stage.append(image);

    const name = document.createElement('p');
    name.className = 'chest-modal__name';
    name.textContent = this.chest.name;

    this.container.append(stage, name);

    if (opened) {
      this.renderRewards(this.rewards);
      return;
    }

    const openButton = document.createElement('button');
    openButton.type = 'button';
    openButton.className = 'overlay-button overlay-button--primary';
    openButton.textContent = this.texts['overlay.chest.open'];
    // 教程聚光灯目标：先引导「打开宝箱」。
    openButton.dataset.tutorialTarget = 'chest.open';
    openButton.addEventListener('click', () => this.openBox(openButton));
    this.container.appendChild(openButton);
  }

  openBox(button) {
    button.disabled = true;
    button.textContent = this.texts['overlay.chest.opened'];
    const result = this.api.ctx.openChest(this.nodeId);
    this.rewards = result.rewards ?? [];
    const stage = this.container.querySelector('.chest-modal__stage');
    stage?.classList.add('is-open');
    const image = stage?.querySelector('.chest-modal__image');
    if (image && this.chest.gif) image.src = this.chest.gif;
    // GIF 只播一遍：按配置时长结束后换成完全打开的静帧。
    if (image && this.chest.openedImage && Number(this.chest.openDurationMs) > 0) {
      setTimeout(() => {
        if (image.isConnected) image.src = this.chest.openedImage;
      }, this.chest.openDurationMs);
    }
    this.renderRewards(this.rewards);
    // 上报 chest.opened：教程「打开宝箱」步骤的推进条件。必须在奖励按钮挂载后，
    // 否则下一步（chest.take）解析目标时按钮还不存在会被当作缺失跳过。
    this.api?.ctx?.tutorial?.notify?.(TUTORIAL_EVENTS.CHEST_OPENED, { nodeId: this.nodeId });
  }

  renderRewards(rewards) {
    let list = this.container.querySelector('.chest-modal__rewards');
    if (list) list.remove();

    list = document.createElement('div');
    list.className = 'chest-modal__rewards';
    const title = document.createElement('h4');
    title.textContent = this.texts['overlay.chest.rewards'];
    list.appendChild(title);

    if (rewards.length === 0) {
      const empty = document.createElement('p');
      empty.className = 'overlay-muted';
      empty.textContent = this.texts['overlay.chest.empty'];
      list.appendChild(empty);
    } else {
      const ul = document.createElement('ul');
      for (const effect of rewards) {
        const item = document.createElement('li');
        item.textContent = effectLabel(this.texts, this.config, effect);
        ul.appendChild(item);
      }
      list.appendChild(ul);
    }

    const take = document.createElement('button');
    take.type = 'button';
    take.className = 'overlay-button';
    take.textContent = this.texts['overlay.chest.take'];
    // 教程聚光灯目标：开箱后引导「拿走奖励」收尾。
    take.dataset.tutorialTarget = 'chest.take';
    take.addEventListener('click', () => this.api.close({ completed: true }));
    list.appendChild(take);

    this.container.appendChild(list);
  }
}
