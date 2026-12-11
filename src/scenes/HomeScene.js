// 首页：新开一局、继续当前局、查看背包、图鉴（预留）。

export function createHomeScene() {
  let ctx;
  let page;
  let continueButton;

  function build(container) {
    page = document.createElement('section');
    page.className = 'home-scene';

    // 教程入口询问需要 await 弹窗结果，故抽成独立函数。
    async function promptTutorial(tutorial, status) {
      const choice = await tutorial.showEntryDialog(status);
      if (choice !== 'yes') {
        // 明确拒绝（点「否」/ 关闭弹窗）记录为 skipped，避免每次新开局重复询问（§5.1）。
        tutorial.skip();
        ctx.startRun();
        ctx.navigate('map', {});
        return;
      }
      // in_progress 记录走断点恢复，否则从第一步开始（§5.1）。
      if (status === 'in_progress') {
        tutorial.resume();
        const plan = tutorial.getResumePlan();
        // 续播记录停在收尾步骤：视为教程已结束，不进入教程会话，留在首页。
        if (plan?.finished) {
          tutorial.finish();
          return;
        }
        // 按步骤进度对齐局内状态（起点节点快进），battle 段续播直接回战斗。
        const target = ctx.resumeTutorialSession(plan);
        ctx.navigate(target.scene, target.params);
        return;
      }
      tutorial.start();
      ctx.startTutorialSession();
      ctx.navigate('map', {});
    }

    const hero = document.createElement('div');
    hero.className = 'home-scene__hero';
    const title = document.createElement('h1');
    title.className = 'home-scene__title';
    title.textContent = ctx.texts['scene.home.title'];
    const subtitle = document.createElement('p');
    subtitle.className = 'home-scene__subtitle';
    subtitle.textContent = ctx.texts['scene.home.subtitle'];
    const tagline = document.createElement('p');
    tagline.className = 'home-scene__tagline';
    tagline.textContent = ctx.texts['scene.home.tagline'];
    hero.append(title, subtitle, tagline);

    const actions = document.createElement('div');
    actions.className = 'home-scene__actions';

    const start = document.createElement('button');
    start.type = 'button';
    start.className = 'scene-action scene-action--primary';
    start.textContent = ctx.texts['scene.home.start'];
    start.dataset.tutorialTarget = 'home.startButton';
    start.addEventListener('click', () => {
      const tutorial = ctx.tutorial;
      const entry = ctx.config.tutorial?.tutorials?.find((item) => item.enabled)?.entry;
      const status = tutorial?.getEntryStatus?.() ?? 'none';
      // 教程启用且未定稿（done / skipped）时先询问；选「否」保持原本的新开局流程。
      if (tutorial && entry?.promptOnNewRun && status !== 'done' && status !== 'skipped') {
        promptTutorial(tutorial, status);
        return;
      }
      ctx.startRun();
      ctx.navigate('map', {});
    });

    continueButton = document.createElement('button');
    continueButton.type = 'button';
    continueButton.className = 'scene-action';
    continueButton.textContent = ctx.texts['scene.home.continue'];
    continueButton.addEventListener('click', () => {
      if (!ctx.hasRun()) return;
      ctx.navigate('map', {});
    });

    const inventory = document.createElement('button');
    inventory.type = 'button';
    inventory.className = 'scene-action';
    inventory.textContent = ctx.texts['scene.home.inventory'];
    inventory.addEventListener('click', () => ctx.openOverlay('inventory'));

    const codex = document.createElement('button');
    codex.type = 'button';
    codex.className = 'scene-action';
    codex.disabled = true;
    codex.textContent = ctx.texts['scene.home.codex'];

    actions.append(start, continueButton, inventory, codex);
    page.append(hero, actions);
    container.appendChild(page);
  }

  return {
    id: 'home',

    mount(container, context) {
      ctx = context;
      build(container);
    },

    init() {
      const hasRun = ctx.hasRun();
      continueButton.disabled = !hasRun;
      page.classList.toggle('has-run', hasRun);
    },

    leave() {},

    destroy() {
      page?.remove();
    },
  };
}
