// 战斗主视图：只读快照渲染与事件回放，不计算任何战斗数值。

import { toFixed1 } from '../utils/math.js';
import { StatusBars } from './StatusBars.js';
import { BuffBar } from './BuffBar.js';
import { SequenceBar } from './SequenceBar.js';
import { ActionPanel } from './ActionPanel.js';
import { InventoryView } from './InventoryView.js';
import { FeedbackLayer } from './FeedbackLayer.js';
import { GifPlayer } from './anim/GifPlayer.js';

// 战斗表现特效：只做叠加播放，不参与任何数值结算。
const BATTLE_FX = {
  heal: { src: 'assets/fx/heal.gif', durationMs: 2900 },
};

export class BattleView {
  constructor({ root, config, onKey, onInventory = null, onTargetSelect = null }) {
    this.root = root;
    this.config = config;
    this.onKey = onKey;
    // 外层提供 onInventory 时复用全局背包；否则退回战斗内自带实例。
    this.onInventory = onInventory;
    // 点击敌人切换攻击目标，由场景层转发给 BattleModule。
    this.onTargetSelect = onTargetSelect;
    this.texts = config.ui.texts;
    this.interactive = false;
    this.lastSnapshot = null;
    // 通关标记由场景层写入，结算浮层据此显示通关文案。
    this.runComplete = false;
    // 结算回放时当前生效的武器，随 turnStart / switch 事件更新。
    this.replayWeaponId = null;
    // 当前画面上实际展示的血量 / 杀气，供顶部 HUD 与战斗界面逐帧同步。
    this.hudValues = null;
    // 所有敌人共用同一套渲染组件；下标 0 为主敌人，其余为动态副本。
    this.enemyUnits = [];
    this.activeEnemyIndex = 0;

    this.weaponMap = new Map(config.weapons.weapons.map((weapon) => [weapon.id, weapon]));
    this.bossMap = new Map(config.bosses.bosses.map((boss) => [boss.id, boss]));
    this.attackMap = new Map();
    for (const weapon of config.weapons.weapons) {
      for (const attack of Object.values(weapon.attacks)) {
        this.attackMap.set(attack.id, attack);
      }
    }

    this.flashTimers = new Map();
    this.fxTimers = new Map();
    this.build();
  }

  t(key, vars = {}) {
    let template = this.texts[key] ?? key;
    for (const [name, value] of Object.entries(vars)) {
      template = template.replaceAll(`{${name}}`, String(value));
    }
    return template;
  }

  // 不同武器的立绘画布留白不同，按素材目录切换缩放规则，保证切换后角色视觉大小一致。
  applyPlayerArt(art) {
    this.playerArt = art ?? null;
    this.applyPlayerArtScale(art);
  }

  // 缩放规则只跟随「当前正在展示的立绘」，避免异步恢复空闲帧时沿用别的武器缩放。
  applyPlayerArtScale(art) {
    const idle = art?.idle ?? '';
    const zoomed = idle.includes('/单手剑/');
    this.playerImg.classList.toggle('is-zoomed', zoomed);
    this.playerImg.dataset.art = idle.includes('/双手剑/')
      ? 'two_hand_blade'
      : idle.includes('/单手剑/')
        ? 'sword_single'
        : '';
  }

  // 切换回放用的当前武器：只改立绘与待机 GIF，不改战斗数值。
  useWeaponArt(weaponId) {
    this.replayWeaponId = weaponId ?? this.replayWeaponId;
    const weapon = this.weaponMap.get(this.replayWeaponId);
    if (!weapon?.art) return null;
    this.applyPlayerArt(weapon.art);
    this.playerGif.show(weapon.art.idle, false);
    return weapon;
  }

  // 部分 Boss 素材主体只占画布一小块，视觉上放大；其余保持原尺寸。
  applyEnemyArtScale(img, art) {
    const large = Boolean(art?.idle?.includes('/双足翼龙/'));
    img.classList.toggle('is-large', large);
  }

  build() {
    this.root.innerHTML = `
      <div class="battle-shell">
        <header class="battle-header">
          <div class="battle-header__title">
            <h1 class="battle-title"></h1>
            <span class="battle-phase"></span>
          </div>
          <div class="battle-header__meta">
            <span class="battle-turn"></span>
          </div>
        </header>
        <main class="battle-arena" data-enemies="1">
          <section class="fighter fighter--player" data-side="player">
            <div class="portrait portrait--player">
              <img class="portrait__img" alt="" />
              <img class="portrait__fx" alt="" aria-hidden="true" />
              <span class="portrait__fallback">侠</span>
            </div>
            <div class="fighter__panel" data-tutorial-target="battle.playerCard">
              <div class="fighter__head">
                <span class="fighter__name"></span>
                <span class="badge badge--break hidden" data-player-break></span>
                <span class="badge badge--block hidden" data-player-block></span>
              </div>
              <div class="fighter__bars" data-player-bars data-tutorial-target="battle.playerBars"></div>
              <div class="fighter__buffs" data-player-buffs data-tutorial-target="battle.playerBuffs"></div>
              <div class="fighter__sequence" data-player-sequence data-tutorial-target="battle.playerSequence"></div>
            </div>
          </section>
          <section class="fighter fighter--boss" data-side="boss" data-slot="0">
            <div class="fighter__intent" data-boss-sequence data-tutorial-target="battle.intent"></div>
            <div class="portrait portrait--boss">
              <img class="portrait__img" alt="" />
              <span class="portrait__fallback">敌</span>
            </div>
            <div class="fighter__panel" data-tutorial-target="battle.enemyCard">
              <div class="fighter__head" data-tutorial-target="battle.badges">
                <span class="fighter__name"></span>
                <span class="badge badge--target hidden" data-boss-target></span>
                <span class="badge badge--break hidden" data-boss-break></span>
                <span class="badge badge--block hidden" data-boss-block></span>
              </div>
              <div class="fighter__bars" data-boss-bars></div>
              <div class="fighter__buffs" data-boss-buffs></div>
            </div>
          </section>
        </main>
        <div class="feedback-layer" data-feedback></div>
        <div class="action-shell" data-action></div>
        <div class="result-overlay hidden" data-result>
          <div class="result-card">
            <h2 class="result-title"></h2>
            <p class="result-desc"></p>
            <button type="button" class="result-retry"></button>
          </div>
        </div>
      </div>
    `;

    this.shell = this.root.querySelector('.battle-shell');
    this.arena = this.root.querySelector('.battle-arena');
    this.playerEl = this.root.querySelector('[data-side="player"]');
    this.bossEl = this.root.querySelector('[data-side="boss"]');
    this.playerNameEl = this.playerEl.querySelector('.fighter__name');
    this.bossNameEl = this.bossEl.querySelector('.fighter__name');
    this.playerBreakBadge = this.root.querySelector('[data-player-break]');
    this.playerBlockBadge = this.root.querySelector('[data-player-block]');
    this.bossBreakBadge = this.root.querySelector('[data-boss-break]');
    this.bossBlockBadge = this.root.querySelector('[data-boss-block]');
    this.playerImg = this.playerEl.querySelector('.portrait__img');
    this.bossImg = this.bossEl.querySelector('.portrait__img');
    this.playerFxImg = this.playerEl.querySelector('.portrait__fx');
    this.turnEl = this.root.querySelector('.battle-turn');
    this.phaseEl = this.root.querySelector('.battle-phase');
    this.titleEl = this.root.querySelector('.battle-title');
    this.overlay = this.root.querySelector('[data-result]');
    this.resultTitle = this.root.querySelector('.result-title');
    this.resultDesc = this.root.querySelector('.result-desc');
    this.resultRetry = this.root.querySelector('.result-retry');

    this.titleEl.textContent = this.texts['battle.title'];
    this.resultRetry.textContent = this.texts['status.retry'];
    this.resultRetry.addEventListener('click', () => window.location.reload());

    this.playerBars = new StatusBars({
      container: this.root.querySelector('[data-player-bars]'),
      labels: { hp: this.texts['player.hp'], rage: this.texts['player.rage'] },
    });
    this.bossBars = new StatusBars({
      container: this.root.querySelector('[data-boss-bars]'),
      labels: { hp: this.texts['boss.hp'], rage: this.texts['boss.rage'] },
    });

    this.playerBuffs = new BuffBar({
      container: this.root.querySelector('[data-player-buffs]'),
      title: this.texts['label.buffs'],
      emptyText: this.texts['label.noBuff'],
      emptyTooltip: this.texts['tooltip.buffEmpty'],
      texts: this.texts,
    });
    this.bossBuffs = new BuffBar({
      container: this.root.querySelector('[data-boss-buffs]'),
      title: this.texts['label.buffs'],
      emptyText: this.texts['label.noBuff'],
      emptyTooltip: this.texts['tooltip.buffEmpty'],
      texts: this.texts,
    });

    this.playerSequence = new SequenceBar({
      container: this.root.querySelector('[data-player-sequence]'),
      title: this.texts['label.queue'],
      emptyText: this.texts['label.emptyQueue'],
    });
    this.bossSequence = new SequenceBar({
      container: this.root.querySelector('[data-boss-sequence]'),
      title: this.texts['label.intent'],
      emptyText: this.texts['label.emptyQueue'],
    });

    this.actionPanel = new ActionPanel({
      container: this.root.querySelector('[data-action]'),
      config: this.config,
      texts: this.texts,
      onKey: this.onKey,
      onInventory: () => {
        if (!this.lastSnapshot || this.lastSnapshot.result) return;
        if (this.onInventory) {
          this.onInventory(this.lastSnapshot);
          return;
        }
        this.inventory?.open(this.lastSnapshot);
      },
    });

    this.feedback = new FeedbackLayer({ container: this.root.querySelector('[data-feedback]') });
    this.playerGif = new GifPlayer(this.playerImg);
    this.bossGif = new GifPlayer(this.bossImg);

    // 主敌人复用模板节点，其余敌人由 setEnemyCount 克隆。
    this.enemyUnits = [
      {
        el: this.bossEl,
        nameEl: this.bossNameEl,
        breakBadge: this.bossBreakBadge,
        blockBadge: this.bossBlockBadge,
        targetBadge: this.bossEl.querySelector('[data-boss-target]'),
        img: this.bossImg,
        intent: this.bossSequence,
        bars: this.bossBars,
        buffs: this.bossBuffs,
        gif: this.bossGif,
        art: null,
      },
    ];
    this.bindTarget(this.bossEl, 0);

    this.inventory = this.onInventory
      ? null
      : new InventoryView({
          container: this.shell,
          config: this.config,
          texts: this.texts,
          inBattle: true,
        });
  }

  // 按数量生成敌人站位副本；下标 0 始终为主敌人模板节点。
  setEnemyCount(count = 1) {
    const n = Math.min(3, Math.max(1, Math.floor(Number(count)) || 1));
    this.arena.dataset.enemies = String(n);

    for (const unit of this.enemyUnits.slice(1)) unit.el.remove();
    this.enemyUnits = this.enemyUnits.slice(0, 1);
    this.enemyUnits[0].el.dataset.slot = '0';

    for (let slot = 1; slot < n; slot += 1) {
      const el = this.bossEl.cloneNode(true);
      el.classList.add('fighter--boss-clone');
      el.dataset.slot = String(slot);
      el.removeAttribute('data-side');

      // 清理主敌人的渲染产物与选择器钩子，避免与副本互相命中。
      el.querySelector('[data-boss-break]')?.removeAttribute('data-boss-break');
      el.querySelector('[data-boss-block]')?.removeAttribute('data-boss-block');
      const targetBadge = el.querySelector('[data-boss-target]');
      targetBadge?.removeAttribute('data-boss-target');
      targetBadge?.classList.add('hidden');
      const intentContainer = el.querySelector('[data-boss-sequence]');
      const barsContainer = el.querySelector('[data-boss-bars]');
      const buffsContainer = el.querySelector('[data-boss-buffs]');
      intentContainer.removeAttribute('data-boss-sequence');
      barsContainer.removeAttribute('data-boss-bars');
      buffsContainer.removeAttribute('data-boss-buffs');
      intentContainer.replaceChildren();
      barsContainer.replaceChildren();
      buffsContainer.replaceChildren();

      const unit = {
        el,
        nameEl: el.querySelector('.fighter__name'),
        breakBadge: el.querySelector('.badge--break'),
        blockBadge: el.querySelector('.badge--block'),
        targetBadge,
        img: el.querySelector('.portrait__img'),
        intent: new SequenceBar({
          container: intentContainer,
          title: this.t('label.intent', { boss: this.lastSnapshot?.bossName ?? '' }),
          emptyText: this.texts['label.emptyQueue'],
        }),
        bars: new StatusBars({
          container: barsContainer,
          labels: { hp: this.texts['boss.hp'], rage: this.texts['boss.rage'] },
        }),
        buffs: new BuffBar({
          container: buffsContainer,
          title: this.texts['label.buffs'],
          emptyText: this.texts['label.noBuff'],
          emptyTooltip: this.texts['tooltip.buffEmpty'],
          texts: this.texts,
        }),
        art: null,
      };
      unit.gif = new GifPlayer(unit.img);
      this.enemyUnits.push(unit);
      this.bindTarget(el, slot);
      this.arena.appendChild(el);
    }
  }

  // 点击敌人切换攻击目标；由场景层转给 BattleModule 校验阶段。
  bindTarget(el, index) {
    el.addEventListener('click', () => {
      if (!this.lastSnapshot || this.lastSnapshot.result) return;
      this.onTargetSelect?.(index);
    });
  }

  render(snapshot) {
    this.lastSnapshot = snapshot;

    const playerWeapon = this.weaponMap.get(snapshot.panel.currentOrder[0]);
    this.applyPlayerArt(playerWeapon?.art ?? null);
    // 结算回放结束后统一回到当前武器的空闲帧，避免残留上一把武器的攻击 / 受击 GIF。
    if (playerWeapon?.art) this.playerGif.show(playerWeapon.art.idle, false);

    const enemies = snapshot.enemies ?? [
      {
        index: 0,
        id: snapshot.bossId,
        name: snapshot.bossName,
        hp: snapshot.boss.hp,
        maxHp: snapshot.boss.maxHp,
        rage: snapshot.boss.rage,
        maxRage: snapshot.boss.maxRage,
        block: snapshot.boss.block ?? 0,
        maxBlock: snapshot.boss.maxBlock ?? 0,
        breaking: snapshot.boss.breaking,
        defeated: false,
      },
    ];
    if (enemies.length !== this.enemyUnits.length) {
      this.setEnemyCount(enemies.length);
    }
    this.activeEnemyIndex = snapshot.targetIndex ?? 0;

    this.playerNameEl.textContent = this.texts['player.name'];
    this.turnEl.textContent = this.t('battle.turn', { turn: snapshot.turn });
    this.phaseEl.textContent = this.texts['label.phase'][snapshot.phase] ?? snapshot.phase;

    this.playerBars.render(snapshot.player);
    this.hudValues = {
      hp: snapshot.player.hp,
      maxHp: snapshot.player.maxHp,
      rage: snapshot.player.rage,
      maxRage: snapshot.player.maxRage,
    };
    this.playerBuffs.render(snapshot.buffs?.player ?? []);
    this.playerBreakBadge.classList.add('hidden');
    this.setBlockBadge(this.playerBlockBadge, snapshot.player.block);

    // replaySame=false：排布期间频繁重渲染时不打断待机动画。
    if (this.playerArt) this.playerGif.show(this.playerArt.idle, false);

    enemies.forEach((enemy, index) => {
      const unit = this.enemyUnits[index];
      if (!unit) return;
      const art = this.bossMap.get(enemy.id)?.art ?? null;
      unit.art = art;
      this.applyEnemyArtScale(unit.img, art);

      unit.nameEl.textContent = enemy.name;
      unit.intent.title.textContent = this.t('label.intent', { boss: enemy.name });
      unit.intent.render(this.buildIntentItems(snapshot, index));
      unit.bars.render(enemy);
      unit.buffs.render(enemy.defeated ? [] : (snapshot.buffs?.boss ?? []));

      unit.breakBadge.classList.toggle('hidden', !enemy.breaking || enemy.defeated);
      unit.breakBadge.textContent = this.texts['status.breaking'];
      this.setBlockBadge(unit.blockBadge, enemy.block);

      const isTarget = index === this.activeEnemyIndex && !enemy.defeated;
      unit.targetBadge.textContent = this.texts['label.target'];
      unit.targetBadge.classList.toggle('hidden', !isTarget);
      unit.el.classList.toggle('is-target', isTarget);
      unit.el.classList.toggle('is-defeated', Boolean(enemy.defeated));
      unit.el.classList.toggle('is-dim', Boolean(enemy.defeated));

      if (art) unit.gif.show(enemy.breaking ? art.break : art.idle, false);
    });

    this.playerSequence.render(this.buildQueueItems(snapshot));
    // 排布阶段展示预演后的剩余杀气；结算阶段恢复普通标题。
    const forecast = snapshot.rageForecast;
    this.playerSequence.title.textContent = forecast
      ? `${this.texts['label.queue']} · ${this.t('panel.forecast', { value: toFixed1(forecast.playerRage) })}`
      : this.texts['label.queue'];
    this.actionPanel.render(snapshot);

    if (snapshot.result) this.showResult(snapshot.result);
  }

  // 顶部 HUD 读取：返回当前画面上已展示的血量 / 杀气。
  getPlayerHudSnapshot() {
    return this.hudValues ? { ...this.hudValues } : null;
  }

  buildQueueItems(snapshot) {
    return snapshot.queue.map((command) => {
      const base = { seq: command.seq, opId: command.opId };
      if (command.kind === 'attack') {
        const attack = this.attackMap.get(command.sourceId);
        const weapon = this.weaponMap.get(command.weaponId);
        const lines = [
          this.t('tooltip.attackTitle', {
            weapon: weapon?.name ?? command.weaponId,
            attack: attack?.name ?? command.attackType,
          }),
          this.t('tooltip.damage', { value: toFixed1(command.resolved.damage) }),
          this.t('tooltip.rageCost', { value: toFixed1(command.resolved.rageCost) }),
          this.t('tooltip.bossRageCut', { value: toFixed1(command.resolved.bossRageCut) }),
        ];
        if (command.resolved.consumesSpecialUse) lines.push(this.texts['tooltip.specialUse']);
        return {
          ...base,
          // 特殊武器没有「普攻 / 特殊」之分，用武器专属字（巨 / 弓）区分图标。
          glyph: this.texts[`icon.weapon.${command.weaponId}`]
            ?? this.texts[`icon.attack.${command.attackType}`],
          tone: command.attackType,
          tooltip: lines.join('\n'),
        };
      }
      if (command.kind === 'switch') {
        return {
          ...base,
          glyph: this.texts['icon.switch'],
          tone: 'switch',
          tooltip: this.texts['tooltip.switch'],
        };
      }
      return {
        ...base,
        glyph: this.texts['icon.defend'],
        tone: 'defend',
        tooltip: this.texts['tooltip.defend'],
      };
    });
  }

  buildIntentItem(item, bossName = '') {
    const isDefend = item.opType === 'defend';
    return {
      seq: item.enemySeq ?? item.seq,
      opId: `boss_op_${item.seq}`,
      glyph: this.texts[`icon.boss.${item.opType}`],
      tone: item.opType,
      tooltip: isDefend
        ? [
            this.t('tooltip.bossTitle', { boss: bossName || item.bossName || '', name: item.name }),
            this.t('tooltip.blockGain', { value: toFixed1(item.blockGain ?? 0) }),
          ].join('\n')
        : [
            this.t('tooltip.bossTitle', { boss: bossName || item.bossName || '', name: item.name }),
            this.t('tooltip.damage', { value: toFixed1(item.damage) }),
            this.t('tooltip.playerRageCut', { value: toFixed1(item.playerRageCut) }),
          ].join('\n'),
    };
  }

  setBlockBadge(el, value) {
    if (!el) return;
    const amount = Number(value) || 0;
    el.classList.toggle('hidden', amount <= 0);
    el.textContent = `${this.texts['label.block']} ${toFixed1(amount)}`;
  }

  buildIntentItems(snapshot, bossIndex = 0) {
    const bossName = snapshot.enemies?.[bossIndex]?.name ?? snapshot.bossName ?? '';
    return (snapshot.intent?.items ?? [])
      .filter((item) => (item.bossIndex ?? 0) === bossIndex)
      .map((item) => this.buildIntentItem(item, bossName));
  }

  setInteractive(interactive) {
    this.interactive = interactive;
    this.actionPanel.setInteractive(interactive);
    if (this.lastSnapshot) this.actionPanel.render(this.lastSnapshot);
  }

  setActive(side, bossIndex = null) {
    this.playerEl.classList.toggle('is-active', side === 'player');
    this.playerEl.classList.toggle('is-dim', side === 'boss');

    const activeIndex = bossIndex ?? this.activeEnemyIndex ?? 0;
    this.enemyUnits.forEach((unit, index) => {
      const isBossActive = side === 'boss' && index === activeIndex;
      unit.el.classList.toggle('is-active', isBossActive);
      unit.el.classList.toggle(
        'is-dim',
        side === 'player' && !unit.el.classList.contains('is-defeated'),
      );
    });
  }

  unitAt(bossIndex = 0) {
    return this.enemyUnits[bossIndex] ?? this.enemyUnits[0] ?? null;
  }

  // 事件若携带 bossIndex 则精确指向行动 / 受击的敌人，否则退回当前锁定目标。
  eventBossIndex(event) {
    return event.meta?.bossIndex ?? this.activeEnemyIndex ?? 0;
  }

  flash(side, bossIndex = 0) {
    const el = side === 'player' ? this.playerEl : this.unitAt(bossIndex)?.el;
    if (!el) return;
    el.classList.add('is-hit');
    const key = side === 'player' ? 'player' : `boss-${bossIndex}`;
    const previous = this.flashTimers.get(key);
    if (previous) clearTimeout(previous);
    const timer = setTimeout(() => el.classList.remove('is-hit'), 320);
    this.flashTimers.set(key, timer);
  }

  showHurt(side, bossIndex = 0) {
    const unit = this.unitAt(bossIndex);
    const art = side === 'player' ? this.playerArt : unit?.art;
    const gif = side === 'player' ? this.playerGif : unit?.gif;
    if (!art || !gif) return;
    if (side === 'player') this.applyPlayerArtScale(art);
    gif.show(art.hurt);
    const timer = setTimeout(() => {
      if (side === 'boss') {
        const enemy = this.lastSnapshot?.enemies?.[bossIndex];
        gif.show(enemy?.breaking ? art.break : art.idle);
      } else {
        // 回放期间可能已切换武器，恢复空闲帧时按当前立绘重新应用缩放。
        if (!this.playerArt) return;
        this.applyPlayerArtScale(this.playerArt);
        this.playerGif.show(this.playerArt.idle);
      }
    }, 600);
    this.flashTimers.set(`${side}-gif-${bossIndex}`, timer);
  }

  // 玩家攻击按指令快照的武器播放 GIF，避免切换后统一用最后一把武器。
  showAttack(side, bossIndex = 0, artOverride = null) {
    const unit = this.unitAt(bossIndex);
    const art = artOverride ?? (side === 'player' ? this.playerArt : unit?.art);
    const gif = side === 'player' ? this.playerGif : unit?.gif;
    if (!art || !gif) return;
    // 攻击 GIF 可能属于另一把武器，缩放必须跟随这条攻击的素材，而不是面板当前武器。
    if (side === 'player') this.applyPlayerArtScale(art);
    gif.show(art.attack);
  }

  // 玩家回血特效：只做透明 GIF 叠加，不参与任何数值结算。
  playFx(kind) {
    const fx = BATTLE_FX[kind];
    if (!fx) return;
    const img = this.playerFxImg;
    if (!img) return;
    const key = 'player';
    const previous = this.fxTimers.get(key);
    if (previous) clearTimeout(previous);
    // 清空后重设 src，连续触发同一特效时也会从头播放。
    img.classList.remove('is-playing');
    img.removeAttribute('src');
    void img.offsetWidth;
    img.dataset.fx = kind;
    img.src = fx.src;
    img.classList.add('is-playing');
    const timer = setTimeout(() => {
      img.classList.remove('is-playing');
      this.fxTimers.delete(key);
    }, fx.durationMs);
    this.fxTimers.set(key, timer);
  }

  applyEvent(event) {
    switch (event.type) {
      case 'turnStart':
        this.turnEl.textContent = this.t('battle.turn', { turn: event.turn });
        this.phaseEl.textContent = this.texts['label.phase'].BOSS_INTENT;
        this.setActive(null);
        // 每回合从基础武器顺序开始回放，切换指令之后再换成新武器。
        this.useWeaponArt(this.lastSnapshot?.panel?.baseOrder?.[0]);
        break;
      case 'intentRevealed': {
        const items = event.meta.items ?? [];
        this.setActive('boss', items[0]?.bossIndex ?? this.activeEnemyIndex);
        this.phaseEl.textContent = this.texts['label.phase'].PLAYER_PLANNING;
        // 每个敌人只展示自己的意图条目。
        this.enemyUnits.forEach((unit, index) => {
          const bossName = unit.nameEl.textContent;
          unit.intent.render(
            items
              .filter((item) => (item.bossIndex ?? 0) === index)
              .map((item) => this.buildIntentItem(item, bossName)),
          );
        });
        break;
      }
      case 'damage': {
        const bossIndex = this.eventBossIndex(event);
        this.setActive(event.actor, bossIndex);
        const weaponArt =
          event.actor === 'player' && event.meta?.weaponId
            ? this.weaponMap.get(event.meta.weaponId)?.art ?? null
            : null;
        this.showAttack(event.actor, bossIndex, weaponArt);
        this.showHurt(event.target, bossIndex);
        this.flash(event.target, bossIndex);
        this.playerSequence.highlight(event.sourceOpId);
        this.unitAt(bossIndex)?.intent.highlight(event.sourceOpId);
        if (event.target === 'player') {
          this.playerBars.setHp(event.meta.hpAfter);
          if (this.hudValues) this.hudValues.hp = event.meta.hpAfter;
        }
        if (event.target === 'boss') this.unitAt(bossIndex)?.bars.setHp(event.meta.hpAfter);
        const hpDamage = event.meta.hpDamage ?? event.value;
        if (event.meta.absorbed > 0 && hpDamage <= 0) {
          this.feedback.toast(this.texts['toast.blocked'], 'block');
        } else {
          this.feedback.toast(`-${toFixed1(hpDamage)}`, 'damage');
        }
        break;
      }
      case 'blockChange': {
        const bossIndex = event.meta.bossIndex ?? 0;
        if (event.meta.side === 'player') {
          this.setBlockBadge(this.playerBlockBadge, event.meta.after);
        } else {
          this.setBlockBadge(this.unitAt(bossIndex)?.blockBadge, event.meta.after);
        }
        if (event.meta.reason === 'gain') {
          this.feedback.toast(this.t('toast.block', { value: toFixed1(event.value) }), 'block');
        }
        break;
      }
      case 'defendAction': {
        const bossIndex = this.eventBossIndex(event);
        this.setActive('boss', bossIndex);
        this.unitAt(bossIndex)?.intent.highlight(event.sourceOpId);
        break;
      }
      case 'heal':
        if (event.target === 'player') {
          this.playerBars.setHp(event.meta.hpAfter);
          if (this.hudValues) this.hudValues.hp = event.meta.hpAfter;
        }
        // 药品 / 道具回血时才播治疗特效；复活与 Buff 回血保持原表现。
        if (event.target === 'player' && event.meta.source && event.meta.reason !== 'revive') {
          this.playFx('heal');
        }
        this.playerSequence.highlight(event.sourceOpId);
        this.feedback.toast(`+${toFixed1(event.value)}`, 'heal');
        break;
      case 'rageChange': {
        const bossIndex = this.eventBossIndex(event);
        if (event.meta.side === 'player') {
          this.playerBars.setRage(event.meta.after);
          if (this.hudValues) this.hudValues.rage = event.meta.after;
        }
        if (event.meta.side === 'boss') this.unitAt(bossIndex)?.bars.setRage(event.meta.after);
        break;
      }
      case 'skip': {
        const bossIndex = this.eventBossIndex(event);
        this.playerSequence.highlight(event.sourceOpId);
        this.unitAt(bossIndex)?.intent.highlight(event.sourceOpId);
        const reason = event.meta.reason;
        const text =
          reason === 'break'
            ? this.texts['skip.break']
            : reason === 'defeated'
              ? this.texts['skip.defeated']
              : this.texts['skip.rageZero'];
        this.feedback.toast(text, 'skip');
        break;
      }
      case 'combo':
        this.feedback.toast(`${event.meta.name} · ${this.texts['combo.trigger']}`, 'combo');
        break;
      case 'itemUsed':
        this.feedback.toast(this.t('toast.itemUsed', { name: event.meta.name }), 'item');
        break;
      case 'switch': {
        this.playerSequence.highlight(event.sourceOpId);
        this.feedback.toast(this.texts['toast.switch'], 'switch');
        // 切换执行后，后续操作才换成新武器立绘；切换前的攻击仍用旧武器 GIF。
        this.useWeaponArt(event.meta.toWeaponId);
        break;
      }
      case 'breakStart': {
        const bossIndex = this.eventBossIndex(event);
        const unit = this.unitAt(bossIndex);
        if (unit) {
          unit.breakBadge.classList.remove('hidden');
          unit.breakBadge.textContent = this.texts['status.breaking'];
          if (unit.art) unit.gif.show(unit.art.break);
        }
        this.feedback.toast(this.texts['status.breaking'], 'break');
        break;
      }
      case 'breakEnd': {
        const unit = this.unitAt(this.eventBossIndex(event));
        if (unit) {
          unit.breakBadge.classList.add('hidden');
          if (unit.art) unit.gif.show(unit.art.idle);
        }
        break;
      }
      case 'enemyDefeated': {
        const bossIndex = this.eventBossIndex(event);
        const unit = this.unitAt(bossIndex);
        if (unit) {
          unit.el.classList.remove('is-target', 'is-active');
          unit.el.classList.add('is-defeated', 'is-dim');
          unit.targetBadge?.classList.add('hidden');
          unit.breakBadge.classList.add('hidden');
        }
        this.feedback.toast(this.t('toast.enemyDefeated', { name: event.meta.name ?? '' }), 'skip');
        break;
      }
      case 'targetChanged':
        this.applyTarget(event.meta.targetIndex);
        break;
      case 'turnEnd':
        this.setActive(null);
        break;
      case 'battleEnd':
        this.showResult(event.meta.result);
        break;
      default:
        break;
    }
  }

  // 选中目标的高亮与角标，只改表现，不改数值。
  applyTarget(targetIndex = 0) {
    this.activeEnemyIndex = targetIndex;
    this.enemyUnits.forEach((unit, index) => {
      const enemy = this.lastSnapshot?.enemies?.[index];
      const isTarget = index === targetIndex && !enemy?.defeated;
      unit.targetBadge?.classList.toggle('hidden', !isTarget);
      unit.el.classList.toggle('is-target', isTarget);
    });
  }

  showResult(result) {
    const bossName = this.lastSnapshot?.bossName ?? '';
    this.overlay.classList.remove('hidden');
    if (result === 'win' && this.runComplete) {
      this.resultTitle.textContent = this.texts['status.runComplete'];
      this.resultDesc.textContent = this.texts['result.runCompleteDesc'];
    } else {
      this.resultTitle.textContent = result === 'win' ? this.texts['status.win'] : this.texts['status.lose'];
      this.resultDesc.textContent =
        result === 'win'
          ? this.t('result.winDesc', { boss: bossName })
          : this.t('result.loseDesc', { boss: bossName });
    }
    this.setInteractive(false);
  }
}
