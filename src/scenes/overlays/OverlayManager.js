// 浮层单例：遮罩、面板、标题、Esc / 点击遮罩关闭、焦点与结果 Promise。
// 浮层内容由 ui/modals 提供，容器只负责开关与意图转发，不计算数值。

export class OverlayManager {
  constructor({ host, overlays = {}, onClose = null, onOpen = null }) {
    if (!host) throw new Error('OverlayManager: host 必填');
    this.host = host;
    this.overlays = overlays;
    this.onClose = onClose;
    // 教程聚光灯需要在浮层内容渲染后决定是否暂停 / 重绘（§2 层级约束）。
    this.onOpen = onOpen;
    this.context = null;

    this.mask = null;
    this.overlay = null;
    this.instance = null;
    this.resolve = null;
    this.currentId = null;
    this.onKeydown = null;
    // 浮层实例在会话中改写的关闭结果（如事件已结算后，任意关闭途径都应视为完成）。
    this.pendingCloseResult = null;
  }

  setContext(context) {
    this.context = context;
    return this;
  }

  open(id, params = {}) {
    const overlay = this.overlays[id];
    if (!overlay) return Promise.reject(new Error(`OverlayManager: 未注册的浮层 ${id}`));

    // 同一时刻只允许一个浮层：旧浮层以 null 结束。
    if (this.currentId) this.teardown(null);

    const result = new Promise((resolve) => {
      this.resolve = resolve;
    });

    const mask = document.createElement('div');
    mask.className = `overlay-mask overlay-mask--${id}`;
    // 商店等浮层要求顶部 HUD 不被遮住，遮罩从 HUD 下方开始。
    if (overlay.keepHud) mask.classList.add('overlay-mask--hud-shared');

    // 背包 / 技能树 / 设置 / 宝箱 / 商店需要被教程聚光灯定位，面板与关闭按钮挂统一目标名。
    const tutorialPrefix = ['inventory', 'settings', 'skills', 'chest', 'shop'].includes(id) ? id : null;

    const panel = document.createElement('div');
    panel.className = 'overlay-panel';
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-modal', 'true');
    if (tutorialPrefix) panel.dataset.tutorialTarget = `${tutorialPrefix}.panel`;

    const header = document.createElement('header');
    header.className = 'overlay-header';
    const title = document.createElement('h2');
    title.className = 'overlay-title';
    title.textContent = typeof overlay.title === 'function' ? overlay.title() : overlay.title ?? '';
    const closeButton = document.createElement('button');
    closeButton.type = 'button';
    closeButton.className = 'overlay-close';
    closeButton.textContent = this.context.texts['overlay.close'];
    closeButton.setAttribute('aria-label', this.context.texts['overlay.close']);
    if (tutorialPrefix) closeButton.dataset.tutorialTarget = `${tutorialPrefix}.close`;
    closeButton.addEventListener('click', () => this.close(undefined));
    header.append(title, closeButton);

    const body = document.createElement('div');
    body.className = 'overlay-body';

    panel.append(header, body);
    mask.appendChild(panel);
    mask.addEventListener('click', (event) => {
      if (event.target === mask) this.close(undefined);
    });
    this.host.appendChild(mask);

    this.mask = mask;
    this.overlay = overlay;
    this.currentId = id;

    this.pendingCloseResult = null;

    const api = {
      close: (value) => this.close(value),
      // 覆盖后续默认关闭（X / Esc / 点遮罩传 undefined）的返回值，避免浮层内容自己拦截关闭途径。
      setCloseResult: (value) => { this.pendingCloseResult = value; },
      ctx: this.context,
      config: this.context.config,
      texts: this.context.texts,
    };
    this.instance = overlay.render(body, params, api) ?? null;
    this.onOpen?.(id);

    this.onKeydown = (event) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      this.close(undefined);
    };
    document.addEventListener('keydown', this.onKeydown);
    closeButton.focus();

    return result;
  }

  close(result) {
    if (!this.currentId) return;
    const overlay = this.overlay;
    const finalResult = result === undefined
      ? this.pendingCloseResult ?? overlay.defaultCloseResult ?? null
      : result;
    this.teardown(finalResult);
  }

  teardown(result) {
    const resolve = this.resolve;
    // 关闭钩子要能区分是哪个浮层：教程按浮层 id 上报对应 closed 事件，避免误推进别的步骤。
    const closedId = this.currentId;
    if (this.onKeydown) document.removeEventListener('keydown', this.onKeydown);
    this.instance?.destroy?.();
    this.mask?.remove();

    this.mask = null;
    this.overlay = null;
    this.instance = null;
    this.resolve = null;
    this.currentId = null;
    this.onKeydown = null;

    if (resolve) resolve(result);
    this.onClose?.(closedId);
  }

  current() {
    return this.currentId;
  }

  // 当前浮层按最新状态重绘（例如商店打开时 HUD 改动了道具栏）。
  refreshCurrent() {
    if (!this.instance?.refreshSnapshot) return false;
    this.instance.refreshSnapshot();
    return true;
  }

  destroy() {
    this.teardown(null);
  }
}
