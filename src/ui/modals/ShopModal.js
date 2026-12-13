// 商店浮层视觉：三栏商品，每件限购 1 次，每栏底部独立刷新。

import { formatText } from './text.js';
import { SkillTreeModal } from './SkillTreeModal.js';
import { TUTORIAL_EVENTS } from '../../tutorial/tutorialEvents.js';

const SHOP_ICON_DIR = 'assets/icons/shop/';
// 服务类商品没有 itemId 可查，用 kind / 强化类别兜底到固定素材，缺素材时仍退回文字。
const SHOP_ICON_BY_KIND = {
  skillPoint: 'offer_michuan.png',
  upgradeSkill: 'offer_michuan.png',
  refreshVoucher: 'offer_refresh.png',
  maxRage: 'offer_amber.png',
  respec: 'offer_xisui.png',
};
const SHOP_ICON_BY_ENHANCE = {
  normalWeapon: 'offer_enh_normal.png',
  specialWeapon: 'offer_enh_special_v2.png',
};

export class ShopModal {
  constructor({ config, texts }) {
    this.config = config;
    this.texts = texts;
  }

  mount(container, snapshot, api) {
    this.api = api;
    this.container = container;
    this.snapshot = snapshot;
    this.message = null;
    this.render();
  }

  // HUD 使用 / 丢弃道具后重新拉取快照，保证空位数量与购买按钮实时刷新。
  refreshSnapshot() {
    if (!this.api?.ctx?.getShopSnapshot) return;
    this.snapshot = this.api.ctx.getShopSnapshot();
    this.message = null;
    this.render();
  }

  offerLabel(offer) {
    // 道具池商品自带 name（含服务类），优先使用；旧配置没有 name 时按类型兜底。
    if (offer.name) return offer.name;
    if (offer.kind === 'weapon') {
      const weapon = this.config.weapons.weapons.find((entry) => entry.id === offer.weaponId);
      return weapon?.name ?? offer.weaponId;
    }
    if (offer.kind === 'item') {
      const item = this.config.items.items.find((entry) => entry.id === offer.itemId);
      return item?.name ?? offer.itemId;
    }
    const category = this.config.upgrades.enhancement.categories.find(
      (entry) => entry.id === offer.enhanceCategory,
    );
    return `${this.texts[category?.labelKey] ?? offer.enhanceCategory} ×${offer.amount ?? 1}`;
  }

  // 商店图标：优先取商品自带的 shopIcon，其次按 itemId 从道具配置取，最后按 kind / 强化类别兜底。
  offerIcon(offer) {
    if (offer.shopIcon) return offer.shopIcon;
    if (offer.kind === 'item') {
      const item = this.config.items.items.find((entry) => entry.id === offer.itemId);
      return item?.shopIcon ?? null;
    }
    if (offer.kind === 'enhance') {
      const file = SHOP_ICON_BY_ENHANCE[offer.enhanceCategory];
      return file ? `${SHOP_ICON_DIR}${file}` : null;
    }
    const file = SHOP_ICON_BY_KIND[offer.kind];
    return file ? `${SHOP_ICON_DIR}${file}` : null;
  }

  render() {
    this.container.innerHTML = '';
    this.container.classList.add('shop-modal');

    const head = document.createElement('div');
    head.className = 'shop-modal__head';
    const gold = document.createElement('span');
    gold.className = 'shop-modal__gold';
    gold.textContent = formatText(this.texts, 'overlay.shop.gold', { gold: this.snapshot.gold });
    head.appendChild(gold);

    // 道具栏占用实时展示；栏满时常驻提示，避免玩家反复点击才知道买不了。
    const barState = document.createElement('span');
    barState.className = 'overlay-muted';
    barState.textContent = formatText(this.texts, 'overlay.shop.itemBar', {
      used: this.snapshot.itemBarUsed ?? 0,
      total: this.snapshot.itemBarTotal ?? 0,
    });
    head.appendChild(barState);

    const barFull = this.snapshot.itemBarFree === 0;
    const messageText = this.message || (barFull ? this.texts['overlay.shop.barFull'] : null);
    if (messageText) {
      const message = document.createElement('span');
      message.className = 'overlay-muted';
      message.textContent = messageText;
      head.appendChild(message);
    }

    const grid = document.createElement('div');
    grid.className = 'shop-modal__columns';
    // 教程需要定位「第一件商品」的购买按钮，按渲染顺序记序号。
    let offerIndex = 0;

    const footer = document.createElement('div');
    footer.className = 'shop-modal__footer';

    for (const column of this.snapshot.columns) {
      // 每件商品独占一个位置，商品名直接作为该位置的标题。
      for (const offer of column.offers) {        const section = document.createElement('section');
        section.className = 'shop-modal__column';

        const title = document.createElement('h4');
        title.textContent = this.offerLabel(offer);

        const iconSrc = this.offerIcon(offer);
        if (iconSrc) {
          const icon = document.createElement('img');
          icon.className = 'shop-modal__icon';
          icon.src = iconSrc;
          icon.alt = title.textContent;
          // 图标缺失时整块移除，商品卡退回原有纯文字表现。
          icon.addEventListener('error', () => icon.remove());
          section.appendChild(icon);
        }

        section.appendChild(title);

        if (offer.category) {
          const category = document.createElement('p');
          category.className = 'shop-modal__category';
          category.textContent = formatText(this.texts, 'overlay.shop.category', {
            category: offer.category,
          });
          section.appendChild(category);
        }

        if (offer.effect) {
          const effect = document.createElement('p');
          effect.className = 'shop-modal__effect';
          effect.textContent = formatText(this.texts, 'overlay.shop.effect', { effect: offer.effect });
          section.appendChild(effect);
        }

        if (Number.isFinite(offer.limit)) {
          const limit = document.createElement('p');
          limit.className = 'shop-modal__limit';
          limit.textContent = formatText(this.texts, 'overlay.shop.limit', {
            limit: offer.limit,
            remaining: offer.remaining ?? offer.limit,
          });
          section.appendChild(limit);
        }

        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'overlay-button';
        const owned = offer.owned;
        const soldOut = offer.purchased || (offer.remaining ?? 1) <= 0;
        // 战斗消耗道具按个数占格：空位实时为 0 时禁买，避免点击后才提示。
        const barBlocked =
          offer.kind === 'item' && offer.mode === 'bar' && this.snapshot.itemBarFree === 0;
        const disabled = soldOut || owned || barBlocked || this.snapshot.gold < offer.price;
        button.disabled = disabled;
        if (barBlocked && !soldOut && !owned) button.title = this.texts['overlay.shop.barFull'];
        button.textContent = soldOut
          ? this.texts['overlay.shop.soldOut']
          : owned
            ? this.texts['overlay.shop.owned']
            : formatText(this.texts, 'overlay.shop.buy', { price: offer.price });
        // 教程聚光灯目标：只给第一件商品挂名，引导玩家先买这一件。
        if (offerIndex === 0) button.dataset.tutorialTarget = 'shop.buy';
        offerIndex += 1;
        button.addEventListener('click', () => this.buy(column.id, offer.id));
        section.appendChild(button);

        grid.appendChild(section);
      }

      const refresh = document.createElement('button');
      refresh.type = 'button';
      refresh.className = 'overlay-button shop-modal__refresh';
      const free = column.freeRefresh ?? 0;
      refresh.disabled = free <= 0 && this.snapshot.gold < column.refreshCost;
      refresh.textContent = free > 0
        ? this.texts['overlay.shop.refreshFree']
        : formatText(this.texts, 'overlay.shop.refresh', {
          price: column.refreshCost,
        });
      refresh.addEventListener('click', () => this.refresh(column.id));
      footer.appendChild(refresh);
    }

    this.container.append(head, grid);
    if (footer.childElementCount > 0) this.container.appendChild(footer);
  }

  buy(columnId, offerId) {
    const offer = this.snapshot.columns
      .find((column) => column.id === columnId)
      ?.offers.find((entry) => entry.id === offerId);
    const result = this.api.ctx.buyShopOffer(columnId, offerId);
    if (result.ok) {
      // 上报 shop.bought：教程「购买第一件商品」步骤的推进条件（面板已换新，下一步目标不受影响）。
      this.api.ctx.tutorial?.notify?.(TUTORIAL_EVENTS.SHOP_BOUGHT, { columnId, offerId });
      // 秘传书：不关闭商店，把当前面板切换成技能树，返回时回到商店。
      if (offer?.kind === 'upgradeSkill') {
        this.snapshot = result.snapshot;
        this.message = null;
        this.openTomeTree();
        return;
      }
      this.snapshot = result.snapshot;
      this.message = null;
      // 购买后立即刷新 HUD，道具栏占用与金币实时变化。
      this.api.ctx.refreshHud?.();
    } else if (result.reason === 'gold') {
      this.message = this.texts['overlay.shop.noGold'];
    } else if (result.reason === 'soldOut') {
      this.message = this.texts['overlay.shop.soldOut'];
    } else if (result.reason === 'barFull') {
      this.message = this.texts['overlay.shop.barFull'];
    } else if (result.reason === 'noTarget') {
      this.message = this.texts['overlay.shop.tomeNoTarget'];
    } else {
      this.message = this.texts['overlay.shop.bought'];
    }
    this.render();
  }

  refresh(columnId) {
    const result = this.api.ctx.refreshShopColumn(columnId);
    if (result.ok) {
      this.snapshot = result.snapshot;
      this.message = null;
    } else {
      this.message = this.texts['overlay.shop.noGold'];
    }
    this.render();
  }

  // 秘传书模式：复用技能树组件，返回键切回商店面板。
  openTomeTree() {
    this.container.classList.remove('shop-modal');
    this.container.innerHTML = '';
    this.tomeModal = new SkillTreeModal({
      texts: this.texts,
      onBack: () => this.closeTomeTree(),
    });
    this.tomeModal.mount(this.container, this.api.ctx.getSkillTreeSnapshot(), this.api);
  }

  closeTomeTree() {
    this.tomeModal?.destroy();
    this.tomeModal = null;
    this.container.classList.remove('skills-modal');
    this.render();
  }

  destroy() {
    this.tomeModal?.destroy();
    this.tomeModal = null;
    // 商店关闭：上报 shop.closed 供教程商店步骤推进（与 event.closed 同一接入点）。
    this.api?.ctx?.tutorial?.notify?.(TUTORIAL_EVENTS.SHOP_CLOSED, {});
  }
}
