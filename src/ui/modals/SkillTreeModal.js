// 技能树浮层视觉：左上点数、右上返回；根节点向下分红 / 青 / 白 / 金四枝，紫色独立成列。
// 节点直接展示技能名、当前等级与当前等级效果；前置校验与扣点由 meta 完成。

import { formatText } from './text.js';

export class SkillTreeModal {
  constructor({ texts }) {
    this.texts = texts;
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
      return this.isMaxed(prerequisite);
    });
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
    back.addEventListener('click', () => this.api.close(null));
    head.append(points, back);
    this.container.appendChild(head);

    if (this.message) {
      const message = document.createElement('p');
      message.className = 'overlay-muted';
      message.textContent = this.message;
      this.container.appendChild(message);
    }

    const maxRow = Math.max(...this.snapshot.skills.map((skill) => skill.row));
    const maxCol = Math.max(...this.snapshot.skills.map((skill) => skill.col));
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

    // 右侧留白：悬停技能点时展示完整状态与三级效果。
    this.detail = document.createElement('aside');
    this.detail.className = 'skills-modal__detail';
    this.detail.setAttribute('aria-live', 'polite');

    const board = document.createElement('div');
    board.className = 'skills-modal__board';
    board.append(grid, this.detail);

    this.container.appendChild(board);
    this.observeResize();
    this.drawLinks();
  }

  showDetail(skill) {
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

  // 按前置关系画连线：布局完全由 row / col 决定，两端裁到卡片边框。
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
      rects.set(id, { x, y, w, h, cx: x + w / 2, cy: y + h / 2 });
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

  // 矩形卡片：连线端点落在卡片边框上，而不是中心。
  edgePoint(rect, toward) {
    const dx = toward.cx - rect.cx;
    const dy = toward.cy - rect.cy;
    if (!dx && !dy) return { x: rect.cx, y: rect.cy };
    const scaleX = dx === 0 ? Infinity : rect.w / 2 / Math.abs(dx);
    const scaleY = dy === 0 ? Infinity : rect.h / 2 / Math.abs(dy);
    const scale = Math.min(scaleX, scaleY);
    return { x: rect.cx + dx * scale, y: rect.cy + dy * scale };
  }

  buildNode(skill) {
    const level = this.levelOf(skill);
    const maxed = this.isMaxed(skill);
    const locked = !this.isPrerequisiteReady(skill);
    const affordable = this.snapshot.points >= skill.costPerLevel;
    const blocked = maxed || locked || !affordable;

    const button = document.createElement('button');
    button.type = 'button';
    button.className = `skill-node skill-node--${skill.branch}`;
    button.classList.toggle('is-owned', level > 0);
    button.classList.toggle('is-locked', locked && level === 0);
    button.classList.toggle('is-maxed', maxed);
    // 不用 disabled：禁用的按钮在部分浏览器收不到鼠标事件，会导致详情无法悬停查看。
    button.setAttribute('aria-disabled', String(blocked));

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

    button.addEventListener('pointerenter', () => this.showDetail(skill));
    button.addEventListener('pointerleave', () => this.hideDetail());
    button.addEventListener('focus', () => this.showDetail(skill));
    button.addEventListener('blur', () => this.hideDetail());
    button.addEventListener('click', () => {
      this.showDetail(skill);
      if (!blocked) this.upgrade(skill.id);
    });
    return button;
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
}
