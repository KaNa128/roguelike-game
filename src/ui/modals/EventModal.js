// 事件浮层视觉：左图 + 标题 + 可滚动描述 + 三个选项；结算后展示结果与离开按钮。

import { effectLabel } from './text.js';
import { TUTORIAL_EVENTS } from '../../tutorial/tutorialEvents.js';

export class EventModal {
  constructor({ config, texts }) {
    this.config = config;
    this.texts = texts;
  }

  mount(container, snapshot, api) {
    this.api = api;
    this.nodeId = snapshot.nodeId;
    this.event = snapshot.event;
    this.container = container;
    this.renderChoices();
  }

  // OverlayManager 关闭浮层时调用：上报 event.closed（步骤 10 的推进条件）。
  destroy() {
    this.api?.ctx?.tutorial?.notify?.(TUTORIAL_EVENTS.EVENT_CLOSED, {
      nodeId: this.nodeId,
      eventId: this.event?.id ?? null,
    });
  }

  buildTitle() {
    const title = document.createElement('h3');
    title.className = 'event-modal__title';
    if (this.event.tier === 'floorStart') {
      const badge = document.createElement('span');
      badge.className = 'event-modal__badge';
      badge.textContent = this.texts['overlay.event.chapter'];
      title.appendChild(badge);
    }
    title.append(this.event.title);
    return title;
  }

  renderChoices() {
    this.container.innerHTML = '';
    this.container.classList.add('event-modal');

    const figure = document.createElement('div');
    figure.className = 'event-modal__figure';
    const image = document.createElement('img');
    image.alt = this.event.title;
    image.src = this.event.image;
    image.addEventListener('error', () => figure.classList.add('is-missing'));
    figure.appendChild(image);

    const content = document.createElement('div');
    content.className = 'event-modal__content';
    const title = this.buildTitle();
    const desc = document.createElement('p');
    desc.className = 'event-modal__desc';
    desc.textContent = this.event.description;
    content.append(title, desc);

    const hint = document.createElement('p');
    hint.className = 'event-modal__hint';
    hint.textContent = this.texts['overlay.event.choose'];

    const choices = document.createElement('div');
    choices.className = 'event-modal__choices';
    // 教程聚光灯目标（§7）：步骤 9 高亮整个选项区。
    choices.dataset.tutorialTarget = 'event.choices';
    for (const choice of this.event.choices) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'overlay-button';
      button.textContent = choice.label;
      button.addEventListener('click', () => this.choose(choice.id));
      choices.appendChild(button);
    }

    content.append(hint, choices);
    this.container.append(figure, content);
  }

  choose(choiceId) {
    const result = this.api.ctx.resolveEventChoice(this.nodeId, choiceId);
    // 选完即视为节点完成：后续无论走「离开」还是 X / Esc / 点遮罩，都以 completed 结束浮层，
    // 否则右上角关闭会让节点未完成，教程在 map_battle_node 卡死且重进可能二次结算。
    this.api.setCloseResult({ completed: true });
    this.container.innerHTML = '';
    this.container.classList.add('event-modal');

    const content = document.createElement('div');
    content.className = 'event-modal__content event-modal__content--result';

    const title = this.buildTitle();

    const desc = document.createElement('p');
    desc.className = 'event-modal__desc';
    desc.textContent = result.result;

    const list = document.createElement('ul');
    list.className = 'event-modal__effects';
    for (const effect of result.effects) {
      const item = document.createElement('li');
      item.textContent = effectLabel(this.texts, this.config, effect);
      list.appendChild(item);
    }

    const leave = document.createElement('button');
    leave.type = 'button';
    leave.className = 'overlay-button overlay-button--primary';
    leave.textContent = this.texts['overlay.event.leave'];
    // 教程聚光灯目标（§7）：步骤 10 高亮「离开」而非右上角 X，与选完即完成语义一致。
    leave.dataset.tutorialTarget = 'event.leave';
    leave.addEventListener('click', () => this.api.close({ completed: true }));

    content.append(title, desc);
    if (result.effects.length > 0) content.appendChild(list);
    content.appendChild(leave);
    this.container.appendChild(content);
    // 上报 event.resolved：步骤 9 的推进条件。必须放在「离开」按钮挂载之后，
    // 否则步骤 10 解析目标时 event.leave 尚不存在，会被当作目标缺失直接跳过。
    this.api.ctx.tutorial?.notify?.(TUTORIAL_EVENTS.EVENT_RESOLVED, {
      nodeId: this.nodeId,
      eventId: this.event?.id ?? null,
      choiceId,
    });
  }
}
