// 场景外壳：背景层 + HUD + 内容层 + 转场遮罩 + 全局浮层宿主。
// 这里是唯一创建场景层级 DOM 的位置，SceneManager 只负责调用顺序。

import { HudView } from '../ui/hud/HudView.js';

export class SceneShell {
  constructor({ root, config, transitionMs = 320 }) {
    if (!root) throw new Error('SceneShell: root 必填');
    this.root = root;
    this.config = config;
    this.texts = config.ui.texts;
    this.transitionMs = transitionMs;
    this.context = null;

    this.sceneMap = new Map((config.scenes?.scenes ?? []).map((scene) => [scene.id, scene]));
    this.build();
  }

  setContext(context) {
    this.context = context;
    return this;
  }

  // 场景切换 / 战斗阶段变化后由外部触发，保证 HUD 读到当前场景的快照。
  refreshHud() {
    this.hud.render(this.context?.getHudSnapshot?.());
  }

  build() {
    this.root.innerHTML = `
      <div class="scene-shell" data-scene="">
        <div class="scene-bg" data-scene-bg></div>
        <div class="scene-bg__veil"></div>
        <div class="scene-hud" data-scene-hud></div>
        <div class="scene-layer-host" data-scene-layer-host></div>
        <!-- 教程聚光灯容器：排在 overlay-host 之前，层级由 tutorial.css 的 z-index 抬高 -->
        <div class="tutorial-host" data-tutorial-host></div>
        <div class="overlay-host" data-overlay-host></div>
        <div class="scene-transition hidden" data-scene-transition aria-hidden="true">
          <div class="scene-transition__inner">
            <span class="scene-transition__spinner"></span>
            <span class="scene-transition__text" data-scene-transition-text></span>
          </div>
        </div>
      </div>
    `;

    this.shell = this.root.querySelector('.scene-shell');
    this.shell.style.setProperty('--scene-transition-ms', `${this.transitionMs}ms`);
    this.bg = this.root.querySelector('[data-scene-bg]');
    this.layerHost = this.root.querySelector('[data-scene-layer-host]');
    this.tutorialHost = this.root.querySelector('[data-tutorial-host]');
    this.overlayHost = this.root.querySelector('[data-overlay-host]');
    this.transition = this.root.querySelector('[data-scene-transition]');
    this.transitionText = this.root.querySelector('[data-scene-transition-text]');

    this.transitionText.textContent = this.texts['scene.loading'];

    this.hud = new HudView({
      container: this.root.querySelector('[data-scene-hud]'),
      config: this.config,
      texts: this.texts,
      onAction: (action, detail) => {
        if (action === 'itemBarUse') {
          this.context?.useItemBarSlot?.(detail);
          this.refreshHud();
          // 商店等浮层保持打开时，同步刷新其中的道具栏空位与购买按钮。
          this.context?.refreshOverlay?.();
          return;
        }
        if (action === 'itemBarDiscard') {
          this.context?.discardItemBarSlot?.(detail);
          this.refreshHud();
          this.context?.refreshOverlay?.();
          return;
        }
        if (action === 'tutorial') {
          // HUD 教程按钮：随时重看 / 重玩新手教程（教程结束后仍可用）。
          this.context?.openTutorialEntry?.();
          return;
        }
        this.context?.openOverlay?.(action);
      },
    });
  }

  // ---- SceneManager 宿主接口 ----------------------------------------

  async cover(text) {
    this.transitionText.textContent = text || this.texts['scene.loading'];
    this.transition.setAttribute('aria-hidden', 'false');
    this.transition.classList.remove('hidden');
    // 强制 reflow，保证从 hidden 切到可见时 opacity 过渡真正生效。
    void this.transition.offsetWidth;
    this.transition.classList.add('is-visible');
  }

  async uncover() {
    this.transition.classList.remove('is-visible');
    this.transition.setAttribute('aria-hidden', 'true');
    await this.waitTransitionEnd();
    if (!this.transition.classList.contains('is-visible')) {
      this.transition.classList.add('hidden');
    }
  }

  waitTransitionEnd() {
    return new Promise((resolve) => {
      let done = false;
      const finish = () => {
        if (done) return;
        done = true;
        this.transition.removeEventListener('transitionend', onEnd);
        resolve();
      };
      const onEnd = (event) => {
        if (event.target === this.transition && event.propertyName === 'opacity') finish();
      };
      this.transition.addEventListener('transitionend', onEnd);
      // 兜底：过渡被系统禁用或页面在后台时不依赖 transitionend。
      setTimeout(finish, this.transitionMs + 80);
    });
  }

  createLayer(sceneId) {
    const layer = document.createElement('div');
    layer.className = 'scene-layer';
    layer.dataset.scene = sceneId;
    this.layerHost.appendChild(layer);
    return layer;
  }

  async show({ sceneId, element }) {
    const sceneConfig = this.sceneMap.get(sceneId);
    this.shell.dataset.scene = sceneId;
    this.shell.dataset.sceneTitle = sceneConfig?.title ?? sceneId;

    // 背景在遮罩未揭开前先加载，避免转场结束后再闪一次。
    await this.loadBackground(sceneConfig?.background);

    for (const layer of this.layerHost.children) {
      layer.classList.toggle('is-active', layer === element);
    }
    element.classList.add('is-active');

    // 首页不显示 HUD，也不要在进入首页时隐式创建一局。
    if (sceneId !== 'home') this.hud.render(this.context?.getHudSnapshot?.());
  }

  async loadBackground(background) {
    this.bg.style.backgroundImage = '';
    if (!background) return;

    await new Promise((resolve) => {
      const image = new Image();
      let done = false;
      const finish = () => {
        if (done) return;
        done = true;
        resolve();
      };
      image.onload = finish;
      image.onerror = finish;
      image.src = background;
      if (image.complete) finish();
      setTimeout(finish, 1000);
    });

    this.bg.style.backgroundImage = `url("${background}")`;
  }

  clear() {
    this.layerHost.innerHTML = '';
  }

  destroy() {
    this.root.innerHTML = '';
  }
}
