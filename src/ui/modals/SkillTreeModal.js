// 技能树浮层视觉：左上点数、右上返回；根节点向下分红 / 青 / 白 / 金四枝，紫色独立成列。
// 节点直接展示技能名、当前等级与当前等级效果；前置校验与扣点由 meta 完成。

import { formatText } from './text.js';

// 非根节点的最大偏移量：让技能点像手绘树状图那样松散排布，且每次打开位置一致。
const NODE_SHIFT_X = 30;
const NODE_SHIFT_Y = 8;

// 由技能 id 派生的稳定比例（-1 ~ 1），不用随机数，重开界面位置不会变。
function hashRatio(id, salt) {
  let hash = 0;
  const text = `${id}#${salt}`;
  for (let i = 0; i < text.length; i += 1) {
    hash = (hash * 31 + text.charCodeAt(i)) | 0;
  }
  // 位混合：技能 id 只差一个数字时也能得到明显不同的偏移。
  hash ^= hash >>> 15;
  hash = Math.imul(hash, 0x2c1b3c6d);
  hash ^= hash >>> 12;
  const ratio = ((hash >>> 0) % 1000) / 1000;
  return ratio * 2 - 1;
}

export class SkillTreeModal {
  constructor({ texts, onBack }) {
    this.texts = texts;
    // 从商店进入时返回键只回到商店，不关闭整个浮层。
    this.onBack = onBack;
    this.observer = null;
  }

  mount(container, snapshot, api) {
    this.api = api;
    this.container = container;
    this.snapshot = snapshot;
    this.skillsById = new Map(snapshot.skills.map((skill) => [skill.id, skill]));
    this.message = null;
    this.render();
  }

  destroy() {
    this.observer?.disconnect();
    this.observer = null;
  }

  levelOf(skill) {
    return this.snapshot.skillLevels?.[skill.id] ?? 0;
  }

  isMaxed(skill) {
    return this.levelOf(skill) >= skill.maxLevel;
  }

  isPrerequisiteReady(skill) {
    return (skill.prerequisiteIds ?? []).every((prerequisiteId) => {
      const prerequisite = this.skillsById.get(prerequisiteId);
      if (!prerequisite) return false;
      // 前置技能点亮（≥ 1 级）即可解锁下一阶。
      return this.levelOf(prerequisite) >= 1;
    });
  }

  // 有秘传书时，点击已解锁且未满级的技能会直接升满，不消耗技能点。
  isTomeMode() {
    return (this.snapshot.tomes ?? 0) > 0;
  }

  render() {
    this.container.innerHTML = '';
    this.container.classList.add('skills-modal');

    const head = document.createElement('div');
    head.className = 'skills-modal__head';
    const points = document.createElement('span');
    points.className = 'skills-modal__points';
    points.textContent = formatText(this.texts, 'overlay.skills.points', {
      points: this.snapshot.points,
    });
    const back = document.createElement('button');
    back.type = 'button';
    back.className = 'overlay-button';
    back.textContent = this.texts['overlay.skills.back'];
    back.addEventListener('click', () => {
      if (this.onBack) this.onBack();
      else this.api.close(null);
    });
    head.append(points, back);
    this.container.appendChild(head);

    if (this.isTomeMode()) {
      const hint = document.createElement('p');
      hint.className = 'skills-modal__tome';
      hint.textContent = formatText(this.texts, 'overlay.skills.tomeHint', {
        n: this.snapshot.tomes,
      });
      this.container.appendChild(hint);
    }

    if (this.message) {
      const message = document.createElement('p');
      message.className = 'overlay-muted';
      message.textContent = this.message;
      this.container.appendChild(message);
    }

    const maxRow = Math.max(...this.snapshot.skills.map((skill) => skill.row));
    const maxCol = Math.max(...this.snapshot.skills.map((skill) => skill.col));
    // 树状发散用的中轴列：越靠下的行越向两侧展开。
    this.centerCol = maxCol / 2;
    const grid = document.createElement('div');
    grid.className = 'skills-modal__grid';
    grid.style.setProperty('--skill-rows', String(maxRow + 1));
    grid.style.setProperty('--skill-cols', String(maxCol + 1));

    const bySlot = new Map(
      this.snapshot.skills.map((skill) => [`${skill.row}:${skill.col}`, skill]),
    );

    // 记住每个技能节点对应的按钮，连线需要按它们的实际位置与尺寸裁剪端点。
    this.nodeEls = new Map();

    for (let row = 0; row <= maxRow; row += 1) {
      for (let col = 0; col <= maxCol; col += 1) {
        const skill = bySlot.get(`${row}:${col}`);
        const cell = document.createElement('div');
        cell.className = 'skills-modal__cell';
        if (skill) {
          const node = this.buildNode(skill);
          this.nodeEls.set(skill.id, node);
          cell.appendChild(node);
        }
        grid.appendChild(cell);
      }
    }

    this.grid = grid;

    // 跟随鼠标的详情浮层：展示完整状态与三级效果，不占用树本身的空间。
    this.detail = document.createElement('aside');
    this.detail.className = 'skills-modal__detail';
    this.detail.setAttribute('aria-live', 'polite');

    const board = document.createElement('div');
    board.className = 'skills-modal__board';
    board.append(grid);

    this.container.append(board, this.detail);
    this.observeResize();
    this.drawLinks();
  }

  showDetail(skill, point) {
    if (!this.detail) return;
    this.detail.replaceChildren();

    const name = document.createElement('strong');
    name.className = 'skills-detail__name';
    name.textContent = skill.name;

    const meta = document.createElement('span');
    meta.className = 'skills-detail__meta';
    meta.textContent = this.statusText(skill);

    const list = document.createElement('ol');
    list.className = 'skills-detail__levels';
    const current = this.levelOf(skill);
    skill.levels.forEach((text, index) => {
      const item = document.createElement('li');
      item.className = 'skills-detail__level';
      if (index + 1 === current) item.classList.add('is-current');
      item.textContent = `LV${index + 1}　${text}`;
      list.appendChild(item);
    });

    this.detail.append(name, meta, list);
    this.positionDetail(point);
  }

  // 把详情浮层放到鼠标右下方；靠近视口边缘时翻转到另一侧，避免被裁掉。
  positionDetail(point) {
    if (!this.detail || !point) return;
    const gap = 16;
    const { width, height } = this.detail.getBoundingClientRect();
    let left = point.x + gap;
    let top = point.y + gap;
    if (left + width > window.innerWidth - 8) left = point.x - width - gap;
    if (left < 8) left = 8;
    if (top + height > window.innerHeight - 8) top = window.innerHeight - height - 8;
    if (top < 8) top = 8;
    this.detail.style.left = `${left}px`;
    this.detail.style.top = `${top}px`;
  }

  hideDetail() {
    this.detail?.replaceChildren();
  }

  statusText(skill) {
    const level = this.levelOf(skill);
    const levelText = formatText(this.texts, 'overlay.skills.level', {
      level,
      max: skill.maxLevel,
    });
    if (this.isMaxed(skill)) {
      return `${levelText} · ${this.texts['overlay.skills.maxed']}`;
    }
    if (this.isTomeMode() && level > 0) {
      return `${levelText} · ${this.texts['overlay.skills.tomeReady']}`;
    }
    if (!this.isPrerequisiteReady(skill)) return `${levelText} · ${this.texts['overlay.skills.locked']}`;
    return `${levelText} · ${formatText(this.texts, 'overlay.skills.need', {
      cost: skill.costPerLevel,
    })}`;
  }

  observeResize() {
    if (typeof ResizeObserver === 'undefined' || !this.grid) return;
    if (!this.observer) {
      this.observer = new ResizeObserver(() => this.drawLinks());
    }
    this.observer.disconnect();
    this.observer.observe(this.grid);
  }

  // 按前置关系画连线：布局完全由 row / col 决定，两端裁到节点圆周。
  drawLinks() {
    const grid = this.grid;
    if (!grid || !this.nodeEls) return;

    const width = grid.scrollWidth;
    const height = grid.scrollHeight;
    if (!width || !height) return;

    const gridRect = grid.getBoundingClientRect();
    const rects = new Map();
    for (const [id, el] of this.nodeEls) {
      const box = el.getBoundingClientRect();
      const x = box.left - gridRect.left + grid.scrollLeft;
      const y = box.top - gridRect.top + grid.scrollTop;
      const w = box.width;
      const h = box.height;
      // 紫色分支是方框，端点按矩形边框裁；其余为圆形，按半径裁。
      const square = el.classList.contains('skill-node--purple');
      rects.set(id, { x, y, w, h, cx: x + w / 2, cy: y + h / 2, square });
    }

    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('class', 'skills-modal__links');
    svg.setAttribute('viewBox', '0 0 100 100');
    svg.setAttribute('preserveAspectRatio', 'none');
    svg.setAttribute('aria-hidden', 'true');
    // 窄屏下网格可横向滚动，画布要覆盖整个可滚动区域。
    svg.style.width = `${width}px`;
    svg.style.height = `${height}px`;

    for (const skill of this.snapshot.skills) {
      const to = rects.get(skill.id);
      if (!to) continue;
      const lit = this.levelOf(skill) > 0;
      for (const prerequisiteId of skill.prerequisiteIds ?? []) {
        const from = rects.get(prerequisiteId);
        if (!from) continue;

        const start = this.edgePoint(from, to);
        const end = this.edgePoint(to, from);
        const line = document.createElementNS('http://www.w3.org/2000/svg', 'line');
        line.setAttribute('x1', (start.x / width) * 100);
        line.setAttribute('y1', (start.y / height) * 100);
        line.setAttribute('x2', (end.x / width) * 100);
        line.setAttribute('y2', (end.y / height) * 100);
        line.setAttribute('vector-effect', 'non-scaling-stroke');
        line.setAttribute(
          'class',
          `skills-link skills-link--${skill.branch}${lit ? ' is-lit' : ''}`,
        );
        svg.appendChild(line);
      }
    }

    grid.querySelector('.skills-modal__links')?.remove();
    grid.insertBefore(svg, grid.firstChild);
  }

  // 连线端点裁到节点边界：方框取矩形边框交点，圆形取圆周。
  edgePoint(rect, toward) {
    const dx = toward.cx - rect.cx;
    const dy = toward.cy - rect.cy;
    if (!dx && !dy) return { x: rect.cx, y: rect.cy };

    if (rect.square) {
      const scale = Math.min(
        dx === 0 ? Infinity : rect.w / 2 / Math.abs(dx),
        dy === 0 ? Infinity : rect.h / 2 / Math.abs(dy),
      );
      return { x: rect.cx + dx * scale, y: rect.cy + dy * scale };
    }

    const dist = Math.hypot(dx, dy);
    const radius = Math.min(rect.w, rect.h) / 2;
    return { x: rect.cx + (dx / dist) * radius, y: rect.cy + (dy / dist) * radius };
  }

  buildNode(skill) {
    const level = this.levelOf(skill);
    const maxed = this.isMaxed(skill);
    const locked = !this.isPrerequisiteReady(skill);
    const affordable = this.snapshot.points >= skill.costPerLevel;
    const tomeMode = this.isTomeMode();
    // 秘传书只能用于已解锁（等级 > 0）且未满级的技能。
    const tomeEligible = level > 0 && !maxed;
    const blocked = tomeMode ? !tomeEligible : (maxed || locked || !affordable);

    const button = document.createElement('button');
    button.type = 'button';
    button.className = `skill-node skill-node--${skill.branch}`;
    button.classList.toggle('is-owned', level > 0);
    button.classList.toggle('is-locked', locked && level === 0);
    button.classList.toggle('is-maxed', maxed);
    // 不用 disabled：禁用的按钮在部分浏览器收不到鼠标事件，会导致详情无法悬停查看。
    button.setAttribute('aria-disabled', String(blocked));

    // 根节点保持居中，其余节点做固定偏移，形成树枝状的松散排布。
    const shift = this.nodeOffset(skill);
    button.style.transform = `translate(${shift.x.toFixed(1)}px, ${shift.y.toFixed(1)}px)`;

    const name = document.createElement('strong');
    name.className = 'skill-node__name';
    name.textContent = skill.name;

    const levelText = document.createElement('span');
    levelText.className = 'skill-node__level';
    levelText.textContent = formatText(this.texts, 'overlay.skills.level', {
      level,
      max: skill.maxLevel,
    });
    if (maxed) levelText.textContent += ` · ${this.texts['overlay.skills.maxed']}`;

    button.append(name, levelText);

    button.addEventListener('pointerenter', (event) => {
      this.showDetail(skill, { x: event.clientX, y: event.clientY });
    });
    button.addEventListener('pointerleave', () => this.hideDetail());
    button.addEventListener('focus', () => {
      const box = button.getBoundingClientRect();
      this.showDetail(skill, { x: box.right, y: box.top });
    });
    button.addEventListener('blur', () => this.hideDetail());
    button.addEventListener('click', (event) => {
      this.showDetail(skill, { x: event.clientX, y: event.clientY });
      if (tomeMode) {
        this.useTome(skill, tomeEligible);
        return;
      }
      if (!blocked) this.upgrade(skill.id);
    });
    return button;
  }

  // 根节点与紫色分支保持原网格位置；青色按 id 偏移，红 / 白 / 金在相邻行左右交错，上下两点位移更明显。
  nodeOffset(skill) {
    if (skill.branch === 'root' || skill.branch === 'purple') return { x: 0, y: 0 };

    if (skill.branch === 'cyan') {
      const fan = (skill.col - this.centerCol) * skill.row * 1.2;
      const x = hashRatio(skill.id, 'x') * NODE_SHIFT_X + fan;
      return {
        x: Math.max(-40, Math.min(40, x)),
        y: hashRatio(skill.id, 'y') * NODE_SHIFT_Y,
      };
    }

    // 红 / 白 / 金：奇偶行反向错开，再叠加固定抖动，上下两点的左右位移更明显。
    const sway = (skill.row % 2 === 0 ? -1 : 1) * 26;
    const x = sway + hashRatio(skill.id, 'x') * 26;
    return {
      x: Math.max(-52, Math.min(52, x)),
      y: hashRatio(skill.id, 'y') * NODE_SHIFT_Y,
    };
  }

  upgrade(skillId) {
    const result = this.api.ctx.upgradeSkill(skillId);
    if (result.ok) {
      this.snapshot = result.snapshot;
      this.skillsById = new Map(result.snapshot.skills.map((skill) => [skill.id, skill]));
      this.message = null;
    } else if (result.reason === 'points') {
      this.message = this.texts['overlay.skills.noPoints'];
    } else if (result.reason === 'locked') {
      this.message = this.texts['overlay.skills.locked'];
    } else if (result.reason === 'max') {
      this.message = this.texts['overlay.skills.maxed'];
    }
    this.render();
  }

  useTome(skill, eligible) {
    if (!eligible) {
      this.message = this.levelOf(skill) === 0
        ? this.texts['overlay.skills.tomeOnlyUnlocked']
        : this.texts['overlay.skills.maxed'];
      this.render();
      return;
    }
    const result = this.api.ctx.useSkillTome(skill.id);
    if (result.ok) {
      this.snapshot = result.snapshot;
      this.skillsById = new Map(result.snapshot.skills.map((entry) => [entry.id, entry]));
      this.message = null;
    } else if (result.reason === 'none') {
      this.message = this.texts['overlay.skills.tomeNone'];
    } else if (result.reason === 'locked') {
      this.message = this.texts['overlay.skills.tomeOnlyUnlocked'];
    } else if (result.reason === 'max') {
      this.message = this.texts['overlay.skills.maxed'];
    }
    this.render();
  }
}
