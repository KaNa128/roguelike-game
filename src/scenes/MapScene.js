// 路线图：自下而上分叉，底部固定起始事件，顶部唯一 Boss。
// 只读 MapSnapshot，点击已连通的节点发起跳转或打开浮层。
// 棋盘渲染交给 ui/map/MapBoardView，本文件只保留导航规则。

import { MapBoardView } from '../ui/map/MapBoardView.js';

export function createMapScene() {
  let ctx;
  let root;
  let subtitle;
  let board;
  let boardView;
  let snapshot = null;

  function nodeById(id) {
    return snapshot?.nodes.find((node) => node.id === id) ?? null;
  }

  // 教程门控（§11）：教程激活时只放行「当前步骤目标内且允许目标点击」的节点，其余点击忽略。
  function tutorialBlocksNode(node) {
    const tutorial = ctx.tutorial;
    if (!tutorial?.isActive?.()) return false;
    const step = tutorial.currentStep();
    if (!step?.allowTargetClick) return true;
    const names = step.targets ?? [];
    if (names.includes(`map.node.${node.id}`)) return false;
    if (names.includes('map.node.start') && node.row === 0) return false;
    return true;
  }

  function isAvailable(node) {
    const completed = snapshot.completedNodeIds.includes(node.id);
    const isCurrent = snapshot.currentNodeId === node.id;
    if (completed) {
      // 商店节点在离开后、选择下一个节点前仍可重新进入。
      return node.type === 'shop' && isCurrent;
    }
    if (!snapshot.currentNodeId) return node.row === 0;
    const current = nodeById(snapshot.currentNodeId);
    return Boolean(current?.nextIds.includes(node.id));
  }

  function build(container) {
    root = document.createElement('section');
    root.className = 'map-scene';

    const head = document.createElement('header');
    head.className = 'map-scene__head';
    const title = document.createElement('h1');
    title.className = 'map-scene__title';
    title.textContent = ctx.texts['scene.map.title'];
    subtitle = document.createElement('p');
    subtitle.className = 'map-scene__subtitle';
    head.append(title, subtitle);

    const hint = document.createElement('p');
    hint.className = 'map-scene__hint';
    hint.textContent = ctx.texts['scene.map.hint'];

    board = document.createElement('div');
    board.className = 'map-scene__board';
    boardView = new MapBoardView({ texts: ctx.texts });

    const footer = document.createElement('div');
    footer.className = 'map-scene__footer';
    const back = document.createElement('button');
    back.type = 'button';
    back.className = 'scene-action';
    back.textContent = ctx.texts['scene.map.home'];
    back.addEventListener('click', () => ctx.navigate('home', {}, { replace: true }));
    footer.appendChild(back);

    root.append(head, hint, board, footer);
    container.appendChild(root);
  }

  function render() {
    snapshot = ctx.getMapSnapshot();
    subtitle.textContent = ctx.texts['scene.map.floor'].replace(
      '{floor}',
      String(snapshot.floor),
    );

    boardView.render(board, snapshot, {
      isAvailable,
      onSelect: handleNode,
    });
    // 棋盘重建后节点按钮是新元素，教程聚光灯需要重新定位。
    ctx.tutorial?.relayout?.();
  }

  async function handleNode(node) {
    if (tutorialBlocksNode(node)) return;
    // 离开商店去选择一个新节点时，才丢弃上一家商店的货架与购买记录。
    if (node.id !== snapshot.currentNodeId) ctx.resetShopSession();

    if (node.type === 'battle' || node.type === 'boss') {
      ctx.navigate('battle', {
        nodeId: node.id,
        nodeType: node.type,
        bossId: node.bossId,
        enemies: node.enemies,
        floor: snapshot.floor,
      });
      return;
    }

    const result = await ctx.openOverlay(node.type, { nodeId: node.id });
    // 商店即使是通过 HUD 切走（result 为 null），也记录为当前节点，便于重新进入。
    // 教程内事件 / 宝箱浮层只要关闭就视为完成：新手可能直接 Esc 离开，若不算完成会卡死后续节点门控。
    const tutorialClosed = ctx.tutorial?.isActive?.()
      && (node.type === 'event' || node.type === 'chest');
    if (result?.completed || tutorialClosed || node.type === 'shop') {
      ctx.completeNode(node.id);
      render();
    }
  }

  return {
    id: 'map',

    mount(container, context) {
      ctx = context;
      build(container);
    },

    init() {
      render();
    },

    leave() {},

    destroy() {
      boardView?.destroy();
      root?.remove();
    },
  };
}
