// 教程浮层（DOM 层）：聚光灯遮罩、高亮挖孔、气泡、入口 / 收尾弹窗。
// 只做展示与意图转发；推进决策全部在 TutorialManager，本文件不写步骤 id。

import { TUTORIAL_EVENTS } from '../../tutorial/tutorialEvents.js';

const GAP = 12;
const MOBILE_BREAKPOINT = '(max-width: 860px)';

export class TutorialOverlay {
  constructor({ host, manager, texts, getScene = null }) {
    if (!host) throw new Error('TutorialOverlay: host 必填');
    if (!manager) throw new Error('TutorialOverlay: manager 必填');
    this.host = host;
    this.manager = manager;
    this.texts = texts ?? {};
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
    this._renderBubble(step, primary);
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

  // 放行洞：allowTargetClick=true 时遮罩不再拦截点击，改用目标四周的挡板条遮住其余区域，
  // 使目标矩形天然成为可点击的「洞」（等价于挖孔放行，且兼容遮罩透明度叠加）。
  _renderBlockers(step, elements) {
    this.blockerPool.forEach((blocker) => blocker.classList.add('hidden'));
    const primary = elements?.[0] ?? null;
    if (step.allowTargetClick && primary) {
      this.mask.classList.add('tutorial-mask--pass');
      // 多个目标或战斗场景：只指引不拦截。多目标时挡板只能挖一个洞，
      // 会把「离开 / 关闭」这类次要目标挡住（§5.3 步骤 10 需要两个都可点）。
      if (step.scene === 'battle' || (elements?.length ?? 0) > 1) {
        this.blockerPool.forEach((blocker) => blocker.classList.add('hidden'));
        return;
      }
      const rect = primary.getBoundingClientRect();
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
          this.blockersEl.appendChild(blocker);
          this.blockerPool.push(blocker);
        }
        const blocker = this.blockerPool[index];
        blocker.classList.remove('hidden');
        blocker.style.left = `${area.left}px`;
        blocker.style.top = `${area.top}px`;
        blocker.style.width = `${Math.max(0, area.width)}px`;
        blocker.style.height = `${Math.max(0, area.height)}px`;
      });
      return;
    }
    this.mask.classList.remove('tutorial-mask--pass');
  }

  _renderBubble(step, primary) {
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
    const rect = primary.getBoundingClientRect();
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
          x = rect.left - GAP;
          y = rect.top + rect.height / 2;
          transform = 'translate(-100%, -50%)';
          break;
        case 'right':
          x = rect.right + GAP;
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
  // 视频静音自动循环播放，避免移动端自动播放被拦截；玩家也可直接点按钮结束。
  showDoneDialog() {
    const caption = document.createElement('p');
    caption.className = 'tutorial-dialog__video-title';
    caption.textContent = this.texts['tutorial.done.videoTitle'];

    const video = document.createElement('video');
    video.className = 'tutorial-dialog__video';
    video.src = 'assets/videos/boss_intro.mp4';
    video.poster = 'assets/敌人/像素/Boss/奶龙/待机.jpg';
    video.muted = true;
    video.autoplay = true;
    video.loop = true;
    video.controls = true;
    video.preload = 'metadata';
    video.setAttribute('playsinline', '');

    const media = document.createElement('div');
    media.className = 'tutorial-dialog__media';
    media.append(caption, video);

    return this._showDialog({
      title: this.texts['tutorial.done.title'],
      text: this.texts['tutorial.done.videoText'],
      media,
      actions: [{ text: this.texts['tutorial.done.button'], primary: true, value: 'done' }],
      dismissValue: 'done',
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

  _showDialog({ title, text, media, actions, dismissValue }) {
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
