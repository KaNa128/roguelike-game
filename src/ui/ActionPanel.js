// 操作面板：完全按 battle.config.json.panel 渲染；只发键位意图，不计算数值。
// 普通武器只渲染当前手持的一对按钮：1.1 在上、1.2 在下，
// 切换入队后同一对按钮原地变为 2.1 / 2.2，撤回后恢复。

import { attachTooltip } from './Tooltip.js';
import { toFixed1 } from '../utils/math.js';

export class ActionPanel {
  constructor({ container, config, texts, onKey, onInventory }) {
    this.config = config;
    this.texts = texts;
    this.onKey = onKey;
    this.onInventory = onInventory;
    this.lastSnapshot = null;
    this.buttons = [];
    this.staticButtons = new Map();
    this.interactive = false;
    this.weaponMap = new Map(config.weapons.weapons.map((weapon) => [weapon.id, weapon]));
    this.itemMap = new Map(config.items.items.map((item) => [item.id, item]));

    this.root = document.createElement('div');
    this.root.className = 'action-panel';
    // 教程聚光灯目标名（tutorial.json 战斗段）；只加属性，不影响渲染与交互。
    this.root.setAttribute('data-tutorial-target', 'battle.panel');
    this.build();
    container.appendChild(this.root);
  }

  t(key, vars = {}) {
    let template = this.texts[key] ?? key;
    for (const [name, value] of Object.entries(vars)) {
      template = template.replaceAll(`{${name}}`, String(value));
    }
    return template;
  }

  createButton(key, extraClass = '') {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = `action-button ${extraClass}`.trim();
    button.dataset.key = key ?? '';
    // 普通武器键位会在切换时原地变化，点击时读取当前键位。
    button.addEventListener('click', () => {
      const currentKey = button.dataset.key;
      if (currentKey) this.onKey(currentKey);
    });
    this.buttons.push(button);
    if (key) this.staticButtons.set(key, button);
    return button;
  }

  build() {
    const panel = this.config.battleConfig.panel;

    // 最左侧：当前武器出招表占位，后续按武器补充具体招式。
    const comboSection = document.createElement('div');
    comboSection.className = 'panel-section panel-section--combo';
    comboSection.dataset.comboList = '';
    comboSection.dataset.tutorialTarget = 'battle.combo';

    const comboTitle = document.createElement('div');
    comboTitle.className = 'panel-slot__title';
    comboTitle.textContent = this.texts['panel.combo'];

    const comboEmpty = document.createElement('div');
    comboEmpty.className = 'panel-combo__empty';
    comboEmpty.textContent = this.texts['panel.comboEmpty'];

    const comboList = document.createElement('div');
    comboList.className = 'panel-combo__list';
    this.comboListEl = comboList;
    this.comboEmptyEl = comboEmpty;

    comboSection.append(comboTitle, comboEmpty, comboList);

    // 第一列：当前手持普通武器 + 切换 / 格挡
    const normalSection = document.createElement('div');
    normalSection.className = 'panel-section panel-section--normal';

    this.normalTitle = document.createElement('div');
    this.normalTitle.className = 'panel-slot__title';

    this.normalButton = this.createButton('', 'action-button--normal');
    this.specialButton = this.createButton('', 'action-button--special');
    // 普通武器一对按钮在切换后原地变为另一把武器的键位，同时挂两组教程目标名供聚光灯定位。
    this.normalButton.setAttribute('data-tutorial-target', 'battle.key.1.1 battle.key.2.1');
    this.specialButton.setAttribute('data-tutorial-target', 'battle.key.1.2 battle.key.2.2');
    // 键位会随切换变化，悬停时按按钮当前键位取预览。
    attachTooltip(this.normalButton, () => this.attackTip(this.normalButton.dataset.key));
    attachTooltip(this.specialButton, () => this.attackTip(this.specialButton.dataset.key));

    const weaponRow = document.createElement('div');
    weaponRow.className = 'panel-weapon__row';
    this.switchButton = this.createButton(panel.switchKey, 'action-button--switch');
    this.defendButton = this.createButton(panel.defendKey, 'action-button--defend');
    this.switchButton.setAttribute('data-tutorial-target', 'battle.switch');
    this.defendButton.setAttribute('data-tutorial-target', 'battle.defend');
    attachTooltip(this.switchButton, () => this.switchTip());
    attachTooltip(this.defendButton, () => this.defendTip());
    weaponRow.append(this.switchButton, this.defendButton);

    normalSection.append(this.normalTitle, this.normalButton, weaponRow, this.specialButton);

    // 背包入口固定在操作区左下角，与线框图一致；不属于战斗指令，不参与可用性判定。
    this.bagButton = document.createElement('button');
    this.bagButton.type = 'button';
    this.bagButton.className = 'action-button action-button--bag';
    this.bagButton.textContent = this.texts['label.inventory'];
    this.bagButton.addEventListener('click', () => this.onInventory?.());
    normalSection.appendChild(this.bagButton);

    // 第二列：特殊武器（常驻，仅普攻）
    const specialSection = document.createElement('div');
    specialSection.className = 'panel-section panel-section--special';
    const specialStack = document.createElement('div');
    specialStack.className = 'panel-stack';
    for (const group of panel.specialGroup) {
      const button = this.createButton(group.key, 'action-button--special');
      button.setAttribute('data-tutorial-target', `battle.key.${group.key}`);
      attachTooltip(button, () => this.attackTip(group.key));
      specialStack.appendChild(button);
    }
    specialSection.appendChild(specialStack);

    // 第三列：药品
    const itemSection = document.createElement('div');
    itemSection.className = 'panel-section panel-section--item';
    const itemStack = document.createElement('div');
    itemStack.className = 'panel-stack';
    panel.itemGroup.forEach((group, index) => {
      const button = this.createButton(group.key, 'action-button--item');
      button.setAttribute('data-tutorial-target', `battle.key.${group.key}`);
      attachTooltip(button, () => this.itemTip(index));
      itemStack.appendChild(button);
    });
    itemSection.appendChild(itemStack);

    // 第四列：撤回 / 出招
    const utilSection = document.createElement('div');
    utilSection.className = 'panel-section panel-section--util';
    const utilStack = document.createElement('div');
    utilStack.className = 'panel-stack';
    const undoButton = this.createButton(panel.undoKey, 'action-button--undo');
    const submitButton = this.createButton(panel.submitKey, 'action-button--submit');
    undoButton.setAttribute('data-tutorial-target', 'battle.undo');
    submitButton.setAttribute('data-tutorial-target', 'battle.submit');
    utilStack.append(undoButton, submitButton);
    utilSection.appendChild(utilStack);

    this.root.append(comboSection, normalSection, specialSection, itemSection, utilSection);
  }

  setInteractive(interactive) {
    this.interactive = interactive;
  }

  setButtonLabel(button, text) {
    button.textContent = text;
  }

  // 药品按钮：图标在文字前；图标缺失或加载失败时只留文字，保持原有表现。
  setItemButtonContent(button, item, text) {
    button.textContent = '';
    if (!item?.icon) {
      button.textContent = text;
      return;
    }
    const icon = document.createElement('img');
    icon.className = 'action-button__icon';
    icon.src = item.icon;
    icon.alt = item.name ?? '';
    icon.addEventListener('error', () => icon.remove());
    button.append(icon, text);
  }

  // 左下角出招表：展示当前武器可用的连招与加成，按钮化零散拼接由引擎快照提供。
  renderCombos(combos) {
    if (!this.comboListEl) return;
    this.comboListEl.innerHTML = '';
    this.comboEmptyEl.hidden = combos.length > 0;
    for (const combo of combos) {
      const row = document.createElement('div');
      row.className = 'panel-combo__item';

      const pattern = document.createElement('span');
      pattern.className = 'panel-combo__pattern';
      // 配置了 patternWeapons 的位置直接显示武器名（巨斧 / 弓箭），其余按普攻 / 特殊显示。
      pattern.textContent = combo.pattern
        .map((token, index) => {
          const weaponId = combo.patternWeapons?.[index] ?? null;
          if (weaponId) return this.weaponMap.get(weaponId)?.name ?? weaponId;
          return this.texts[token === 'special' ? 'icon.attack.special' : 'icon.attack.normal'];
        })
        .join(' → ');

      const name = document.createElement('span');
      name.className = 'panel-combo__name';
      name.textContent = combo.name;

      row.append(pattern, name);

      const bonus = [];
      if (combo.damageMultiplier !== 1) {
        bonus.push(this.t('panel.comboDamage', { value: toFixed1(combo.damageMultiplier) }));
      }
      if (combo.extraBossRageCut > 0) {
        bonus.push(this.t('panel.comboRageCut', { value: toFixed1(combo.extraBossRageCut) }));
      }
      if (bonus.length > 0) attachTooltip(row, () => bonus.join('\n'));

      this.comboListEl.appendChild(row);
    }
  }

  // 攻击按键预览：数值全部来自引擎快照 panel.previews，这里只做文案拼装。
  attackTip(key) {
    const snapshot = this.lastSnapshot;
    const preview = snapshot?.panel?.previews?.[key];
    if (!snapshot || snapshot.result || !preview) return '';
    const weapon = this.weaponMap.get(preview.weaponId);
    const attack = weapon?.attacks?.[preview.attackType];
    const lines = [
      this.t('tooltip.attackTitle', {
        weapon: weapon?.name ?? preview.weaponId,
        attack: attack?.name ?? preview.attackType ?? '',
      }),
      this.t('tooltip.damage', { value: toFixed1(preview.damage) }),
    ];
    if (preview.consumesSpecialUse) {
      lines.push(this.texts['tooltip.rageFree']);
    } else {
      lines.push(this.t('tooltip.rageCost', { value: toFixed1(preview.rageCost) }));
    }
    lines.push(this.t('tooltip.bossRageCut', { value: toFixed1(preview.bossRageCut) }));
    if (preview.consumesSpecialUse) {
      const left = snapshot.rageForecast?.specialUsesRemaining ?? snapshot.specialUses.remaining;
      lines.push(this.texts['tooltip.specialUse']);
      lines.push(this.t('tooltip.specialUsesLeft', { n: left }));
    }
    if (preview.comboName) {
      lines.push(this.t('tooltip.comboPreview', { name: preview.comboName }));
    }
    return lines.join('\n');
  }

  defendTip() {
    const snapshot = this.lastSnapshot;
    const preview = snapshot?.panel?.previews?.[this.defendButton?.dataset.key];
    if (!snapshot || snapshot.result || !preview) return this.texts['tooltip.defend'];
    const lines = [this.texts['tooltip.defend']];
    if (Number(preview.blockGain) > 0) {
      lines.push(this.t('tooltip.blockGain', { value: toFixed1(preview.blockGain) }));
    }
    if (Number.isFinite(preview.usesRemaining)) {
      lines.push(this.t('tooltip.usesLeft', { n: preview.usesRemaining }));
    }
    return lines.join('\n');
  }

  switchTip() {
    const snapshot = this.lastSnapshot;
    const preview = snapshot?.panel?.previews?.[this.switchButton?.dataset.key];
    if (!snapshot || snapshot.result || !preview?.toWeaponId) return this.texts['tooltip.switch'];
    const weapon = this.weaponMap.get(preview.toWeaponId);
    return [
      this.texts['tooltip.switch'],
      this.t('tooltip.switchTo', { name: weapon?.name ?? preview.toWeaponId }),
    ].join('\n');
  }

  itemTip(index) {
    const snapshot = this.lastSnapshot;
    if (!snapshot || snapshot.result) return '';
    const itemId = snapshot.panel?.itemIds?.[index];
    if (!itemId) return '';
    const item = this.itemMap.get(itemId);
    if (!item) return itemId;
    const lines = [item.name];
    if (Number(item.heal) > 0) {
      lines.push(this.t('hud.itemBar.heal', { value: toFixed1(item.heal) }));
    }
    if (Number(item.enemyRageCut) > 0) {
      lines.push(this.t('hud.itemBar.rageCut', { value: toFixed1(item.enemyRageCut) }));
    }
    if (item.desc) lines.push(item.desc);
    const remaining = snapshot.items?.find((entry) => entry.id === itemId)?.remaining;
    if (Number.isFinite(remaining)) {
      lines.push(this.t('inventory.uses', { n: remaining }));
    }
    return lines.join('\n');
  }

  render(snapshot) {
    this.lastSnapshot = snapshot;
    const panel = this.config.battleConfig.panel;
    const { activeSlot, activeWeaponId, switchCooldownRemaining } = snapshot.panel;

    // 只渲染当前手持武器的一对按钮；切换入队后 activeSlot 变化，按钮原地换键位。
    const group =
      panel.normalGroup.find((entry) => entry.slot === activeSlot) ?? panel.normalGroup[0];
    const weapon = this.weaponMap.get(activeWeaponId);
    // 面板只显示武器名，键位与耗气等细节保留在悬停提示中。
    this.normalTitle.textContent = weapon?.name ?? '—';

    this.renderCombos(snapshot.panel.combos ?? []);

    // 普通武器的普攻与特殊攻击都只看杀气；数值细节通过悬停提示展示。
    this.normalButton.dataset.key = group.keys.normal;
    this.specialButton.dataset.key = group.keys.special;
    this.setButtonLabel(this.normalButton, this.texts['panel.normal']);
    this.setButtonLabel(this.specialButton, this.texts['panel.special']);

    // 特殊武器共用每场次数池；展示推演后的剩余次数，入队后即时减少。
    const specialLeft = snapshot.rageForecast?.specialUsesRemaining ?? snapshot.specialUses.remaining;
    for (const groupEntry of panel.specialGroup) {
      const weaponEntry = this.weaponMap.get(groupEntry.weaponId);
      const button = this.staticButtons.get(groupEntry.key);
      if (button) {
        this.setButtonLabel(button, `${weaponEntry?.name ?? groupEntry.weaponId} (${specialLeft})`);
      }
    }

    panel.itemGroup.forEach((groupEntry, index) => {
      const button = this.staticButtons.get(groupEntry.key);
      if (!button) return;
      // 键位对应玩家的装备槽，未装备时显示空槽占位。
      const itemId = snapshot.panel.itemIds?.[index] ?? null;
      if (!itemId) {
        this.setButtonLabel(button, this.texts['panel.itemEmpty']);
        return;
      }
      const item = this.itemMap.get(itemId);
      const runtime = snapshot.items.find((entry) => entry.id === itemId);
      const remaining = runtime?.remaining ?? 0;
      this.setItemButtonContent(button, item, `${item?.name ?? itemId} (${remaining})`);
    });

    if (this.switchButton) {
      const cooldown = switchCooldownRemaining > 0 ? ` (${switchCooldownRemaining})` : '';
      this.setButtonLabel(this.switchButton, `${this.texts['panel.switch']}${cooldown}`);
    }
    if (this.defendButton) {
      const queuedDefends = (snapshot.queue ?? []).filter((command) => command.kind === 'defend').length;
      const uses = snapshot.player?.blockUsesRemaining;
      const remaining = Number.isFinite(uses) ? Math.max(0, uses - queuedDefends) : null;
      const suffix = remaining === null ? '' : ` (${remaining})`;
      this.setButtonLabel(this.defendButton, `${this.texts['panel.defend']}${suffix}`);
    }
    const undoButton = this.staticButtons.get(panel.undoKey);
    if (undoButton) this.setButtonLabel(undoButton, this.texts['panel.undo']);
    const submitButton = this.staticButtons.get(panel.submitKey);
    if (submitButton) this.setButtonLabel(submitButton, this.texts['panel.submit']);

    for (const button of this.buttons) {
      const key = button.dataset.key;
      const available = Boolean(key && snapshot.availability[key]);
      const enabled = this.interactive && available;
      button.disabled = !enabled;
      button.classList.toggle('is-disabled', !enabled);
    }
  }
}
