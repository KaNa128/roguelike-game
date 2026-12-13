// 教程浮层（DOM 层）：聚光灯遮罩、高亮挖孔、气泡、入口 / 收尾弹窗。
// 只做展示与意图转发；推进决策全部在 TutorialManager，本文件不写步骤 id。

import { TUTORIAL_EVENTS } from '../../tutorial/tutorialEvents.js';

const GAP = 12;
const MOBILE_BREAKPOINT = '(max-width: 860px)';

export class TutorialOverlay {
  constructor({ host, manager, texts, getScene = null, bosses = [] }) {
    if (!host) throw new Error('TutorialOverlay: host 必填');
    if (!manager) throw new Error('TutorialOverlay: manager 必填');
    this.host = host;
    this.manager = manager;
    this.texts = texts ?? {};
    // 收尾弹窗轮播用的各层 BOSS 待机动图，由 main.js 从 bosses.json 提取后注入。
    this.bosses = bosses;
    // 步骤声明的 scene 与当前场景不一致时先隐藏，等 scene.entered 重绘（避免首页误判目标缺失）。
    this.getScene = getScene;
    this.step = null;
    this.visible = false;
    this.paused = false;
    this.pauseSource = null; // 'esc' | 'overlay'
    // 结算回放期间隐藏聚光灯（§5.5），回放结束后由 awake() 重绘。
    this.busy = false;
    this.dialog = null;
    this.listeners = [];
    this.holePool = [];
    this.blockerPool = [];
    this.media = typeof window.matchMedia === 'function' ? window.matchMedia(MOBILE_BREAKPOINT) : null;

    this._build();
    this._bindWindow();
  }

  _build() {
    this.layer = document.createElement('div');
    this.layer.className = 'tutorial-layer hidden';

    this.mask = document.createElement('div');
    this.mask.className = 'tutorial-mask';

    this.holesEl = document.createElement('div');
    this.holesEl.className = 'tutorial-holes';

    this.blockersEl = document.createElement('div');
    this.blockersEl.className = 'tutorial-blockers';

    // 挡板挖洞时框内不叠遮罩，用这层透明区域继续拦住点击（只指引不误触）。
    this.hitEl = document.createElement('div');
    this.hitEl.className = 'tutorial-hit hidden';
    this.blockersEl.appendChild(this.hitEl);

    this.bubble = document.createElement('div');
    this.bubble.className = 'tutorial-bubble';
    this.bubble.setAttribute('role', 'dialog');
    this.bubble.setAttribute('tabindex', '-1');

    this.bubbleText = document.createElement('p');
    this.bubbleText.className = 'tutorial-bubble__text';

    this.bubbleActions = document.createElement('div');
    this.bubbleActions.className = 'tutorial-bubble__actions';

    this.nextButton = document.createElement('button');
    this.nextButton.type = 'button';
    this.nextButton.className = 'scene-action scene-action--primary tutorial-bubble__next';
    this.nextButton.textContent = this.texts['tutorial.next'];
    this.nextButton.addEventListener('click', () => this.manager.notify(TUTORIAL_EVENTS.NEXT));

    this.skipButton = document.createElement('button');
    this.skipButton.type = 'button';
    this.skipButton.className = 'scene-action tutorial-bubble__skip';
    this.skipButton.textContent = this.texts['tutorial.skip'];
    this.skipButton.addEventListener('click', () => this.manager.skip());

    this.bubbleActions.append(this.nextButton, this.skipButton);
    this.bubble.append(this.bubbleText, this.bubbleActions);
    this.layer.append(this.mask, this.holesEl, this.blockersEl, this.bubble);
    this.host.appendChild(this.layer);

    // Esc 暂停后的恢复入口（§10：再次调用可恢复）。
    this.resumeButton = document.createElement('button');
    this.resumeButton.type = 'button';
    this.resumeButton.className = 'tutorial-resume hidden';
    this.resumeButton.textContent = this.texts['tutorial.entry.resume'];
    this.resumeButton.addEventListener('click', () => this.resume());
    this.host.appendChild(this.resumeButton);
  }

  _bindWindow() {
    this._onResize = () => this.relayout();
    window.addEventListener('resize', this._onResize);
    this._onKeydown = (event) => {
      if (event.key !== 'Escape') return;
      if (this.dialog) {
        // 弹窗 Esc 等同「否 / 关闭」，并阻止 OverlayManager 的同键处理。
        event.stopPropagation();
        event.preventDefault();
        this.dialog.settle('no');
        return;
      }
      if (!this.visible || this.paused) return;
      event.stopPropagation();
      event.preventDefault();
      this.pause('esc');
    };
    // 捕获阶段拦截，防止 Esc 同时关掉底层 OverlayManager 浮层。
    document.addEventListener('keydown', this._onKeydown, true);
    // 地图重排、HUD 重建等引起的尺寸变化也要重算挖孔。
    this.resizeObserver = typeof ResizeObserver === 'function'
      ? new ResizeObserver(() => this.relayout())
      : null;
    this.resizeObserver?.observe(this.host);
    this.media?.addEventListener?.('change', this._onResize);
  }

  addStepListener(cb) {
    this.listeners.push(cb);
  }

  // TutorialManager.onStepChange 接这里。
  handleStepChange(step) {
    this.listeners.forEach((cb) => cb(step));
    if (!step) {
      this.hide();
      return;
    }
    this.step = step;
    if (this.paused) return;
    this.renderStep(step);
  }

  _lookupTarget(name) {
    // ~= 匹配空格分隔多值，允许同一元素挂多个教程目标名。
    return document.querySelector(`[data-tutorial-target~="${name}"]`);
  }

  _sceneMatches(step) {
    if (!this.getScene) return true;
    const scene = this.getScene();
    return !scene || scene === step.scene;
  }

  renderStep(step) {
    if (!this.manager.isActive()) {
      this.hide();
      return;
    }
    if (this.busy) {
      // 结算回放中保持隐藏，回放结束 awake() 后再定位。
      this.visible = false;
      this.layer.classList.add('hidden');
      return;
    }
    if (!this._sceneMatches(step)) {
      // 场景切换过渡期：保持隐藏，scene.entered 上报后 relayout 再渲染。
      this.hide();
      return;
    }
    // 收尾步骤（无目标 + 居中）：隐藏聚光灯层，弹出收尾弹窗；关闭即上报 tutorial.finished。
    if ((step.targets?.length ?? 0) === 0 && step.placement === 'center') {
      this.layer.classList.add('hidden');
      this.visible = false;
      if (!this.dialog) {
        this.showDoneDialog().then(() => this.manager.notify(TUTORIAL_EVENTS.FINISHED));
      }
      return;
    }
    const elements = this.manager.resolveTargets(step, (name) => this._lookupTarget(name));
    if (elements === null) {
      // §11：目标缺失跳过该步继续（skipCurrentStep 会再次触发 onStepChange）。
      this.manager.skipCurrentStep();
      return;
    }
    const primary = elements[0] ?? null;
    // 战斗页在小视口下会纵向滚动，出招表等目标可能在首屏之外；先挪到可见区再挖孔，
    // 否则聚光灯会打在屏幕外，玩家看不到任何高亮。
    if (primary) {
      const rect = primary.getBoundingClientRect();
      if (rect.top < 8 || rect.bottom > window.innerHeight - 8) {
        primary.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      }
    }
    this.visible = true;
    this.layer.classList.remove('hidden');
    this._renderHoles(elements);
    this._renderBlockers(step, elements);
    this._renderBubble(step, primary, elements);
  }

  relayout() {
    if (!this.manager.isActive()) return;
    if (this.busy) return;
    const step = this.manager.currentStep() ?? this.step;
    if (!step || this.paused) return;
    this.renderStep(step);
  }

  _renderHoles(elements) {
    while (this.holePool.length < elements.length) {
      const hole = document.createElement('div');
      hole.className = 'tutorial-hole';
      this.holesEl.appendChild(hole);
      this.holePool.push(hole);
    }
    this.holePool.forEach((hole, index) => {
      const element = elements[index];
      if (!element) {
        hole.classList.add('hidden');
        return;
      }
      const rect = element.getBoundingClientRect();
      hole.classList.remove('hidden');
      hole.style.left = `${rect.left - 4}px`;
      hole.style.top = `${rect.top - 4}px`;
      hole.style.width = `${rect.width + 8}px`;
      hole.style.height = `${rect.height + 8}px`;
    });
  }

  // 放行洞：遮罩不再铺满全屏，改用目标四周的挡板条围出洞，
  // 框内完全不叠遮罩，亮度与「没有教程遮罩」时一致；框外才被挡板压暗。
  _renderBlockers(step, elements) {
    this.blockerPool.forEach((blocker) => blocker.classList.add('hidden'));
    this.hitEl.classList.add('hidden');
    const primary = elements?.[0] ?? null;
    // 挡板只能挖一个洞：多目标或战斗场景若也挖洞，会挡住次要目标，故仍用整屏遮罩。
    const canCarve = Boolean(primary) && (elements?.length ?? 0) === 1 && step.scene !== 'battle';
    if (!canCarve) {
      this.layer.classList.remove('tutorial-layer--carve');
      // 放行步（多目标 / 战斗）不能有任何拦截层，沿用整屏透明；否则玩家点不到目标。
      this.mask.classList.toggle('tutorial-mask--pass', Boolean(step.allowTargetClick));
      return;
    }
    this.mask.classList.add('tutorial-mask--pass');
    this.layer.classList.add('tutorial-layer--carve');
    const rect = primary.getBoundingClientRect();
    // 不允许点击目标时，用透明层替遮罩拦住框内，避免误触被高亮的控件。
    if (!step.allowTargetClick) {
      this.hitEl.classList.remove('hidden');
      this.hitEl.style.left = `${rect.left}px`;
      this.hitEl.style.top = `${rect.top}px`;
      this.hitEl.style.width = `${rect.width}px`;
      this.hitEl.style.height = `${rect.height}px`;
    }
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const areas = [
      { left: 0, top: 0, width: vw, height: rect.top },
      { left: 0, top: rect.bottom, width: vw, height: vh - rect.bottom },
      { left: 0, top: rect.top, width: rect.left, height: rect.height },
      { left: rect.right, top: rect.top, width: vw - rect.right, height: rect.height },
    ];
    areas.forEach((area, index) => {
      while (this.blockerPool.length <= index) {
        const blocker = document.createElement('div');
        blocker.className = 'tutorial-blocker';
        this.blockersEl.insertBefore(blocker, this.hitEl);
        this.blockerPool.push(blocker);
      }
      const blocker = this.blockerPool[index];
      blocker.classList.remove('hidden');
      blocker.style.left = `${area.left}px`;
      blocker.style.top = `${area.top}px`;
      blocker.style.width = `${Math.max(0, area.width)}px`;
      blocker.style.height = `${Math.max(0, area.height)}px`;
    });
  }

  // 多目标（如 HUD 的气血条 + 杀气条）取并集后再算气泡位置：
  // 只按 primary 定位会把气泡压在下方的另一个目标上。
  _unionRect(elements) {
    if (!elements || elements.length === 0) return null;
    const rects = elements.map((element) => element.getBoundingClientRect());
    return {
      left: Math.min(...rects.map((rect) => rect.left)),
      top: Math.min(...rects.map((rect) => rect.top)),
      right: Math.max(...rects.map((rect) => rect.right)),
      bottom: Math.max(...rects.map((rect) => rect.bottom)),
      width: Math.max(...rects.map((rect) => rect.right)) - Math.min(...rects.map((rect) => rect.left)),
      height: Math.max(...rects.map((rect) => rect.bottom)) - Math.min(...rects.map((rect) => rect.top)),
    };
  }

  _renderBubble(step, primary, elements = []) {
    this.bubbleText.textContent = this.texts[step.textKey] ?? step.textKey;
    this.nextButton.classList.toggle('hidden', step.advanceOn?.event !== TUTORIAL_EVENTS.NEXT);

    if (this.media?.matches || !primary || step.placement === 'center') {
      // 窄屏统一底部卡片；center 或无目标（收尾步骤）居中显示。
      this.bubble.classList.add('tutorial-bubble--card');
      this.bubble.classList.toggle('tutorial-bubble--center', !this.media?.matches);
      this.bubble.style.left = '';
      this.bubble.style.top = '';
      this.bubble.style.transform = '';
      return;
    }
    this.bubble.classList.remove('tutorial-bubble--card', 'tutorial-bubble--center');
    const rect = this._unionRect(elements.length > 0 ? elements : [primary]) ?? primary.getBoundingClientRect();
    // 需要玩家点击的浮层内目标（宝箱 / 商店按钮）左右放置时贴到浮层面板外侧，
    // 否则气泡会压在面板内容甚至按钮上；只对操作步生效，讲解步仍贴着目标本身。
    const overlayPanel = step.allowTargetClick ? primary.closest?.('.overlay-panel') : null;
    const panelRect = overlayPanel ? overlayPanel.getBoundingClientRect() : null;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const margin = 8;

    // 按 placement 求位置；默认在目标下方，放不下就翻到上方。
    const applyPlacement = (mode) => {
      let x = rect.left;
      let y = rect.top;
      let transform = '';
      switch (mode) {
        case 'top':
          y = rect.top - GAP;
          transform = 'translateY(-100%)';
          break;
        case 'left':
          x = (panelRect ? Math.min(rect.left, panelRect.left) : rect.left) - GAP;
          y = rect.top + rect.height / 2;
          transform = 'translate(-100%, -50%)';
          break;
        case 'right':
          x = (panelRect ? Math.max(rect.right, panelRect.right) : rect.right) + GAP;
          y = rect.top + rect.height / 2;
          transform = 'translateY(-50%)';
          break;
        default:
          y = rect.bottom + GAP;
      }
      this.bubble.style.transform = transform;
      this.bubble.style.left = `${x}px`;
      this.bubble.style.top = `${y}px`;
    };

    let placement = step.placement || 'bottom';
    applyPlacement(placement);

    // 目标靠近屏幕下缘时（路线图起点、窄高视口）下方会超出视口，翻到上方显示。
    let box = this.bubble.getBoundingClientRect();
    if (box.bottom > vh - margin && placement !== 'top') {
      placement = 'top';
      applyPlacement(placement);
      box = this.bubble.getBoundingClientRect();
    } else if (box.top < margin && placement !== 'bottom') {
      placement = 'bottom';
      applyPlacement(placement);
      box = this.bubble.getBoundingClientRect();
    }

    // 最终夹取到视口内，保证气泡与按钮一定可见（翻转到左右时也适用）。
    box = this.bubble.getBoundingClientRect();
    let dx = 0;
    let dy = 0;
    if (box.right > vw - margin) dx = vw - margin - box.right;
    if (box.left + dx < margin) dx = margin - box.left;
    if (box.bottom > vh - margin) dy = vh - margin - box.bottom;
    if (box.top + dy < margin) dy = margin - box.top;
    if (dx) this.bubble.style.left = `${(parseFloat(this.bubble.style.left) || 0) + dx}px`;
    if (dy) this.bubble.style.top = `${(parseFloat(this.bubble.style.top) || 0) + dy}px`;
  }

  pause(source = 'esc') {
    if (!this.visible || this.paused) return;
    this.paused = true;
    this.pauseSource = source;
    this.layer.classList.add('hidden');
    this.resumeButton.classList.remove('hidden');
  }

  resume() {
    if (!this.paused) return;
    this.paused = false;
    this.pauseSource = null;
    this.resumeButton.classList.add('hidden');
    const step = this.manager.currentStep();
    if (step) this.renderStep(step);
  }

  hide() {
    this.visible = false;
    this.paused = false;
    this.pauseSource = null;
    this.layer.classList.add('hidden');
    this.resumeButton.classList.add('hidden');
  }

  // HUD「教程」按钮：暂停中恢复展示，否则按当前步重绘聚光灯与气泡。
  reveal() {
    if (this.paused) {
      this.resume();
      return;
    }
    const step = this.manager.currentStep();
    if (step) this.renderStep(step);
  }

  // 战斗结算回放期间：隐藏聚光灯，避免遮罩挡住演出（§5.5）。
  suspend() {
    if (!this.manager.isActive()) return;
    this.busy = true;
    this.visible = false;
    this.layer.classList.add('hidden');
  }

  // 回放结束：恢复聚光灯；若此时已推进到收尾步骤则由 renderStep 弹出收尾弹窗。
  awake() {
    if (!this.busy) return;
    this.busy = false;
    const step = this.manager.currentStep();
    if (step) this.renderStep(step);
  }

  // ---- 与其它浮层（OverlayManager）的层级协作（§2） ----

  handleOverlayOpened(id) {
    if (!this.manager.isActive()) return;
    const step = this.manager.currentStep();
    const targetsEvent = Boolean(step?.targets?.some((target) => target.startsWith('event.')));
    if (targetsEvent && id === 'event') {
      // 事件演示步骤要照亮刚挂载的事件面板，重绘而不是暂停。
      this.relayout();
      return;
    }
    // 背包 / 设置讲解同样属于教程步骤：照亮浮层而不是暂停（打开动作步或浮层内讲解步）。
    const targetsInventory = Boolean(step?.targets?.some((target) => target.startsWith('inventory.')));
    const openingInventory = step?.advanceOn?.event === TUTORIAL_EVENTS.INVENTORY_OPENED;
    if (id === 'inventory' && (targetsInventory || openingInventory)) {
      this.relayout();
      return;
    }
    const targetsSettings = Boolean(step?.targets?.some((target) => target.startsWith('settings.')));
    const openingSettings = step?.advanceOn?.event === TUTORIAL_EVENTS.SETTINGS_OPENED;
    if (id === 'settings' && (targetsSettings || openingSettings)) {
      this.relayout();
      return;
    }
    // 技能树同样属于教程步骤：打开动作步或浮层内讲解步都照亮浮层而不是暂停。
    const targetsSkills = Boolean(step?.targets?.some((target) => target.startsWith('skills.')));
    const openingSkills = step?.advanceOn?.event === TUTORIAL_EVENTS.SKILLS_OPENED;
    if (id === 'skills' && (targetsSkills || openingSkills)) {
      this.relayout();
      return;
    }
    // 宝箱 / 商店同理：进入动作步、开箱步与购买步都要照亮浮层，不能被暂停遮住引导。
    const targetsChest = Boolean(step?.targets?.some((target) => target.startsWith('chest.')));
    const openingChest = step?.advanceOn?.event === TUTORIAL_EVENTS.CHEST_ENTERED;
    if (id === 'chest' && (targetsChest || openingChest)) {
      this.relayout();
      return;
    }
    const targetsShop = Boolean(step?.targets?.some((target) => target.startsWith('shop.')));
    const openingShop = step?.advanceOn?.event === TUTORIAL_EVENTS.SHOP_ENTERED;
    if (id === 'shop' && (targetsShop || openingShop)) {
      this.relayout();
      return;
    }
    this.pause('overlay');
  }

  handleOverlayClosed() {
    if (this.paused && this.pauseSource === 'overlay' && this.manager.isActive()) {
      this.resume();
    }
  }

  // ---- 入口 / 收尾弹窗（样式复用 modals.css 的遮罩 + 面板） ----

  showEntryDialog(status) {
    const yesText = status === 'in_progress'
      ? this.texts['tutorial.entry.resume']
      : this.texts['tutorial.entry.yes'];
    return this._showDialog({
      title: this.texts['tutorial.entry.title'],
      actions: [
        { text: yesText, primary: true, value: 'yes' },
        { text: this.texts['tutorial.entry.no'], value: 'no' },
      ],
      dismissValue: 'no',
    });
  }

  // 收尾弹窗：tutorial_done 步骤（无目标 + 居中）由 renderStep 触发，关闭即上报 tutorial.finished。
  // 下方动图轮播各层 BOSS 的待机 GIF，关掉弹窗时停掉定时器。
  showDoneDialog() {
    const caption = document.createElement('p');
    caption.className = 'tutorial-dialog__video-title';

    const frame = document.createElement('img');
    frame.className = 'tutorial-dialog__video';
    frame.alt = '';

    const media = document.createElement('div');
    media.className = 'tutorial-dialog__media';
    media.append(caption, frame);

    const bosses = (this.bosses ?? []).filter((boss) => boss?.gif);
    let index = 0;
    let timer = null;
    const paint = () => {
      const boss = bosses[index % bosses.length];
      index += 1;
      caption.textContent = boss.name;
      frame.src = boss.gif;
      frame.alt = boss.name;
    };
    if (bosses.length === 0) {
      caption.textContent = this.texts['tutorial.done.videoTitle'];
    } else {
      paint();
      if (bosses.length > 1) timer = setInterval(paint, 2400);
    }

    return this._showDialog({
      title: this.texts['tutorial.done.title'],
      text: this.texts['tutorial.done.videoText'],
      media,
      actions: [{ text: this.texts['tutorial.done.button'], primary: true, value: 'done' }],
      dismissValue: 'done',
      onSettle: () => {
        if (timer) clearInterval(timer);
        timer = null;
      },
    });
  }

  // 教程战斗失败（§5.5 / §11）：结束会话后提示可再次从「踏入江湖」继续学习。
  showFailDialog() {
    return this._showDialog({
      title: this.texts['tutorial.fail.title'],
      text: this.texts['tutorial.fail.text'],
      actions: [{ text: this.texts['tutorial.fail.confirm'], primary: true, value: 'ok' }],
      dismissValue: 'ok',
    });
  }

  _showDialog({ title, text, media, actions, dismissValue, onSettle = null }) {
    return new Promise((resolve) => {
      const mask = document.createElement('div');
      mask.className = 'overlay-mask tutorial-dialog-mask';
      const panel = document.createElement('div');
      panel.className = 'overlay-panel tutorial-dialog';
      panel.setAttribute('role', 'dialog');
      panel.setAttribute('aria-modal', 'true');

      const heading = document.createElement('h2');
      heading.className = 'overlay-title tutorial-dialog__title';
      heading.textContent = title;
      const row = document.createElement('div');
      row.className = 'tutorial-dialog__actions';

      let settled = false;
      const settle = (value) => {
        if (settled) return;
        settled = true;
        this.dialog = null;
        onSettle?.();
        mask.remove();
        resolve(value);
      };
      this.dialog = { settle: () => settle(dismissValue) };

      actions.forEach((action) => {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = action.primary ? 'scene-action scene-action--primary' : 'scene-action';
        button.textContent = action.text;
        button.addEventListener('click', () => settle(action.value));
        row.appendChild(button);
      });

      panel.append(heading);
      if (text) {
        const body = document.createElement('p');
        body.className = 'tutorial-dialog__text';
        body.textContent = text;
        panel.appendChild(body);
      }
      if (media) panel.appendChild(media);
      panel.appendChild(row);
      mask.appendChild(panel);
      mask.addEventListener('click', (event) => {
        if (event.target === mask) settle(dismissValue);
      });
      this.host.appendChild(mask);
      row.querySelector('button')?.focus();
    });
  }

  destroy() {
    window.removeEventListener('resize', this._onResize);
    document.removeEventListener('keydown', this._onKeydown, true);
    this.media?.removeEventListener?.('change', this._onResize);
    this.resizeObserver?.disconnect();
    this.layer.remove();
    this.resumeButton.remove();
  }
}
