// 顶部 HUD：背包 / 头像（技能树）/ 血量 / 杀气 / 金币 / 两类武器强化次数 / 设置。
// 只渲染 RunController 提供的快照，不计算任何属性或结算。

export class HudView {
  constructor({ container, config, texts, onAction }) {
    this.config = config;
    this.texts = texts;
    this.onAction = onAction;
    this.itemMap = new Map((config.items?.items ?? []).map((item) => [item.id, item]));
    this.itemSlots = [];
    this.build(container);
  }

  t(key, vars = {}) {
    let template = this.texts[key] ?? key;
    for (const [name, value] of Object.entries(vars)) {
      template = template.replaceAll(`{${name}}`, String(value));
    }
    return template;
  }

  build(container) {
    this.root = document.createElement('div');
    this.root.className = 'hud';
    this.root.dataset.tutorialTarget = 'hud.root';
    this.root.innerHTML = `
      <button type="button" class="hud__button hud__bag" data-hud-action="inventory" data-tutorial-target="hud.inventory"></button>
      <button type="button" class="hud__avatar" data-hud-action="skills" data-tutorial-target="hud.avatar"></button>
      <div class="hud__bars">
        <div class="hud__bar hud__bar--hp" data-tutorial-target="hud.hp">
          <span class="hud__bar-label"></span>
          <span class="hud__bar-track"><span class="hud__bar-fill" data-hud="hp-fill"></span></span>
          <span class="hud__bar-value" data-hud="hp-value"></span>
        </div>
        <div class="hud__bar hud__bar--rage" data-tutorial-target="hud.rage">
          <span class="hud__bar-label"></span>
          <span class="hud__bar-track"><span class="hud__bar-fill" data-hud="rage-fill"></span></span>
          <span class="hud__bar-value" data-hud="rage-value"></span>
        </div>
      </div>
      <div class="hud__items" data-hud="items"></div>
      <div class="hud__gold" data-tutorial-target="hud.gold">
        <span class="hud__gold-label"></span>
        <strong data-hud="gold"></strong>
      </div>
      <div class="hud__enhance" data-hud="enhance"></div>
      <button type="button" class="hud__button hud__tutorial" data-hud-action="tutorial"></button>
      <button type="button" class="hud__button hud__settings" data-hud-action="settings" data-tutorial-target="hud.settings"></button>
    `;
    container.appendChild(this.root);

    this.root.querySelector('.hud__bag').textContent = this.texts['hud.inventory'];
    this.root.querySelector('.hud__avatar').textContent = this.texts['player.name'].slice(0, 1);
    this.root.querySelector('.hud__settings').textContent = this.texts['hud.settings'];
    this.root.querySelector('.hud__tutorial').textContent = this.texts['hud.tutorial'];
    this.root.querySelector('.hud__bar--hp .hud__bar-label').textContent = this.texts['hud.hp'];
    this.root.querySelector('.hud__bar--rage .hud__bar-label').textContent = this.texts['hud.rage'];
    this.root.querySelector('.hud__gold-label').textContent = this.texts['hud.gold'];

    this.hpFill = this.root.querySelector('[data-hud="hp-fill"]');
    this.hpValue = this.root.querySelector('[data-hud="hp-value"]');
    this.rageFill = this.root.querySelector('[data-hud="rage-fill"]');
    this.rageValue = this.root.querySelector('[data-hud="rage-value"]');
    this.goldValue = this.root.querySelector('[data-hud="gold"]');
    this.enhanceEl = this.root.querySelector('[data-hud="enhance"]');
    this.itemsEl = this.root.querySelector('[data-hud="items"]');
    this.buildItemSlots();

    for (const button of this.root.querySelectorAll('[data-hud-action]')) {
      button.addEventListener('click', () => this.onAction?.(button.dataset.hudAction));
    }
    this.buildEnhanceChips();
  }

  buildEnhanceChips() {
    const categories = [
      { key: 'normalWeapon', labelKey: 'hud.enhance.normal', target: 'hud.enhanceNormal' },
      { key: 'specialWeapon', labelKey: 'hud.enhance.special', target: 'hud.enhanceSpecial' },
    ];
    this.enhanceEl.innerHTML = '';
    this.enhanceValues = new Map();
    for (const category of categories) {
      const chip = document.createElement('span');
      chip.className = `hud__chip hud__chip--${category.key}`;
      if (category.pending) chip.classList.add('hud__chip--pending');
      chip.dataset.tutorialTarget = category.target;
      const label = document.createElement('span');
      label.className = 'hud__chip-label';
      label.textContent = this.texts[category.labelKey];
      const value = document.createElement('strong');
      value.className = 'hud__chip-value';
      chip.append(label, value);
      this.enhanceEl.appendChild(chip);
      if (category.pending) {
        value.textContent = this.texts['hud.enhance.pending'];
      } else {
        this.enhanceValues.set(category.key, value);
      }
    }
  }

  // 道具栏：存放商店购买的战斗消耗道具，按个数占格；槽数来自配置。
  // 悬停显示功能说明，点击弹出「使用 / 丢弃」菜单。
  buildItemSlots() {
    this.itemsEl.innerHTML = '';
    this.itemSlots = [];
    const slotCount = this.config.battleConfig.itemBar.slotCount;
    for (let index = 0; index < slotCount; index += 1) {
      const slot = document.createElement('button');
      slot.type = 'button';
      slot.className = 'hud__item-slot';
      slot.dataset.slot = String(index);
      slot.addEventListener('click', () => this.openItemMenu(index, slot));
      slot.addEventListener('mouseenter', () => this.showItemTip(index, slot));
      slot.addEventListener('focus', () => this.showItemTip(index, slot));
      slot.addEventListener('mouseleave', () => this.hideItemTip());
      slot.addEventListener('blur', () => this.hideItemTip());
      this.itemsEl.appendChild(slot);
      this.itemSlots.push(slot);
    }

    // 点击菜单外部或按 Esc 关闭道具菜单。
    document.addEventListener('pointerdown', (event) => {
      if (this.itemMenu && !this.itemMenu.contains(event.target)) this.closeItemMenu();
    }, true);
    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') this.closeItemMenu();
    });
  }

  getBarItem(index) {
    const itemId = this.itemBarIds?.[index];
    if (!itemId) return null;
    return this.itemMap.get(itemId) ?? { id: itemId, name: itemId };
  }

  describeItem(item) {
    const lines = [];
    if (Number(item.heal) > 0) {
      lines.push(this.t('hud.itemBar.heal', { value: item.heal }));
    }
    if (Number(item.enemyRageCut) > 0) {
      lines.push(this.t('hud.itemBar.rageCut', { value: item.enemyRageCut }));
    }
    // 没有可结构化描述的数值时（符咒等），读配置里的说明文案。
    if (lines.length === 0 && item.desc) lines.push(item.desc);
    return lines;
  }

  ensureItemTip() {
    if (this.itemTip) return;
    this.itemTip = document.createElement('div');
    this.itemTip.className = 'hud-item-tip';
    this.itemTip.hidden = true;
    document.body.appendChild(this.itemTip);
  }

  showItemTip(index, slot) {
    const item = this.getBarItem(index);
    if (!item) return;
    this.ensureItemTip();
    this.itemTip.innerHTML = '';
    const title = document.createElement('strong');
    title.textContent = item.name;
    this.itemTip.appendChild(title);
    for (const line of this.describeItem(item)) {
      const row = document.createElement('div');
      row.textContent = line;
      this.itemTip.appendChild(row);
    }
    if (!this.itemBarUsable) {
      const locked = document.createElement('div');
      locked.className = 'hud-item-tip__locked';
      locked.textContent = this.texts['hud.itemBar.locked'];
      this.itemTip.appendChild(locked);
    }
    this.itemTip.hidden = false;
    const rect = slot.getBoundingClientRect();
    const width = this.itemTip.offsetWidth;
    const left = Math.max(8, Math.min(rect.left + rect.width / 2 - width / 2, window.innerWidth - width - 8));
    this.itemTip.style.left = `${left}px`;
    this.itemTip.style.top = `${rect.bottom + 6}px`;
  }

  hideItemTip() {
    if (this.itemTip) this.itemTip.hidden = true;
  }

  openItemMenu(index, slot) {
    const item = this.getBarItem(index);
    if (!item) return;
    this.hideItemTip();
    this.closeItemMenu();

    const menu = document.createElement('div');
    menu.className = 'hud-item-menu';

    const title = document.createElement('strong');
    title.className = 'hud-item-menu__title';
    title.textContent = item.name;
    menu.appendChild(title);

    for (const line of this.describeItem(item)) {
      const row = document.createElement('div');
      row.className = 'hud-item-menu__desc';
      row.textContent = line;
      menu.appendChild(row);
    }

    const actions = document.createElement('div');
    actions.className = 'hud-item-menu__actions';

    const use = document.createElement('button');
    use.type = 'button';
    use.className = 'hud-item-menu__button';
    use.textContent = this.texts['hud.itemBar.use'];
    use.disabled = !this.itemBarUsable;
    if (use.disabled) use.title = this.texts['hud.itemBar.locked'];
    use.addEventListener('click', () => {
      this.closeItemMenu();
      this.onAction?.('itemBarUse', index);
    });

    const discard = document.createElement('button');
    discard.type = 'button';
    discard.className = 'hud-item-menu__button hud-item-menu__button--danger';
    discard.textContent = this.texts['hud.itemBar.discard'];
    discard.addEventListener('click', () => {
      this.closeItemMenu();
      this.onAction?.('itemBarDiscard', index);
    });

    actions.append(use, discard);
    menu.appendChild(actions);
    document.body.appendChild(menu);
    this.itemMenu = menu;

    const rect = slot.getBoundingClientRect();
    const left = Math.max(8, Math.min(rect.left + rect.width / 2 - menu.offsetWidth / 2, window.innerWidth - menu.offsetWidth - 8));
    menu.style.left = `${left}px`;
    menu.style.top = `${rect.bottom + 6}px`;
  }

  closeItemMenu() {
    this.itemMenu?.remove();
    this.itemMenu = null;
  }

  render(snapshot) {
    if (!snapshot) return;
    const hpRatio = snapshot.maxHp > 0 ? snapshot.hp / snapshot.maxHp : 0;
    this.hpFill.style.width = `${Math.max(0, Math.min(1, hpRatio)) * 100}%`;
    this.hpValue.textContent = `${snapshot.hp.toFixed(0)} / ${snapshot.maxHp.toFixed(0)}`;

    // 战斗中显示实时杀气；战斗外缺省按满条渲染。
    const rage = Number.isFinite(snapshot.rage) ? snapshot.rage : snapshot.maxRage;
    const rageRatio = snapshot.maxRage > 0 ? rage / snapshot.maxRage : 0;
    this.rageFill.style.width = `${Math.max(0, Math.min(1, rageRatio)) * 100}%`;
    this.rageValue.textContent = `${rage.toFixed(1)} / ${snapshot.maxRage.toFixed(1)}`;

    this.goldValue.textContent = String(snapshot.gold);
    for (const [key, element] of this.enhanceValues) {
      element.textContent = String(snapshot.enhanceCounts?.[key] ?? 0);
    }

    const itemBar = snapshot.itemBar ?? [];
    this.itemBarIds = [...itemBar];
    this.itemBarUsable = Boolean(snapshot.itemBarUsable);
    this.closeItemMenu();
    this.itemSlots.forEach((slot, index) => {
      const itemId = itemBar[index] ?? null;
      const item = itemId ? this.itemMap.get(itemId) : null;
      const label = item?.name ?? itemId ?? '';
      // 有图标时槽内只放图片，道具名退到 title / aria-label；图标缺失或加载失败回退为文字，避免空槽。
      slot.textContent = '';
      if (item?.icon) {
        const icon = document.createElement('img');
        icon.className = 'hud__item-slot-icon';
        icon.src = item.icon;
        icon.alt = label;
        icon.addEventListener('error', () => {
          slot.textContent = label;
        });
        slot.appendChild(icon);
      } else {
        slot.textContent = label;
      }
      slot.classList.toggle('is-filled', Boolean(itemId));
      slot.classList.toggle('is-locked', Boolean(itemId) && !this.itemBarUsable);
      // 有道具即可点击查看菜单；「使用」是否可用由菜单里的按钮控制。
      slot.disabled = !itemId;
      slot.setAttribute('aria-haspopup', itemId ? 'menu' : 'false');
      slot.title = itemId ? label : '';
      if (itemId) slot.setAttribute('aria-label', label);
      else slot.removeAttribute('aria-label');
    });

    // 浮层需要知道 HUD 实际高度，才能让遮罩从顶部栏下方开始。
    document.documentElement.style.setProperty('--hud-height', `${this.root.offsetHeight}px`);
  }
}
