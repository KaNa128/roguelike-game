// 教程状态机：纯逻辑、无 DOM，可在 Node 下单测。
// 进度只写 localStorage（UI 偏好范畴，§3），永不触碰 IndexedDB 局内存档。

import { TUTORIAL_EVENTS } from './tutorialEvents.js';

const STORAGE_KEY = 'tutorial.v1';
const STATUSES = ['in_progress', 'done', 'skipped'];

export class TutorialManager {
  constructor({ tutorialConfig, texts = null, storage, onStepChange = null }) {
    if (!tutorialConfig) throw new Error('TutorialManager: tutorialConfig 必填');
    if (!storage) throw new Error('TutorialManager: storage 必填');
    if (!Array.isArray(tutorialConfig.steps) || tutorialConfig.steps.length === 0) {
      throw new Error('TutorialManager: tutorialConfig.steps 必须是非空数组');
    }
    this.config = tutorialConfig;
    // texts 预留给气泡外的文案查询（如入口弹窗按钮由 UI 层自取），状态机本身不消费。
    this.texts = texts ?? {};
    this.storage = storage;
    this.onStepChange = onStepChange;
    this.steps = tutorialConfig.steps;
    // 教程版本（§11）：配置 version 大于本地记录时视为未开始，重新可触发。
    this.version = Number.isInteger(tutorialConfig.version) ? tutorialConfig.version : 1;
    this.stepIndex = 0;
    this.active = false;
  }

  _readRecord() {
    let raw = null;
    try {
      raw = this.storage.getItem(STORAGE_KEY);
    } catch {
      return null;
    }
    if (!raw) return null;
    try {
      const record = JSON.parse(raw);
      if (!record || !STATUSES.includes(record.status)) return null;
      // 旧版记录没有 version 字段：按当前版本处理，避免升级后把老玩家重新拉回教程。
      record.version = Number.isInteger(record.version) ? record.version : this.version;
      return record;
    } catch {
      return null;
    }
  }

  _writeRecord(status, stepId) {
    try {
      this.storage.setItem(
        STORAGE_KEY,
        JSON.stringify({ status, stepId, version: this.version, updatedAt: Date.now() }),
      );
    } catch {
      // 存储不可用只影响进度记忆，不中断教程流程。
    }
  }

  _emit() {
    this.onStepChange?.(this.currentStep());
  }

  // 'done' | 'skipped' | 'in_progress' | 'none'
  // 教程版本升级（记录 version < 配置 version）时返回 none，重新弹入口询问（§11）。
  getEntryStatus() {
    const record = this._readRecord();
    if (!record) return 'none';
    if (record.version < this.version) return 'none';
    return record.status;
  }

  start() {
    this.active = true;
    this.stepIndex = 0;
    this._writeRecord('in_progress', this.steps[0].id);
    this._emit();
    return this.currentStep();
  }

  // 按本地记录的 stepId 恢复；记录缺失或 id 已不在当前版本步骤表中时回到第一步。
  resume() {
    const record = this._readRecord();
    const index = record?.status === 'in_progress'
      ? this.steps.findIndex((step) => step.id === record.stepId)
      : -1;
    this.active = true;
    this.stepIndex = index >= 0 ? index : 0;
    this._writeRecord('in_progress', this.steps[this.stepIndex].id);
    this._emit();
    return this.currentStep();
  }

  // 断点续播对齐方案：从步骤表推导需要快进的局内状态与应落场景，不写死索引与节点 id。
  // - 越过等待 event.opened 的步骤（map_start_node）即说明起点事件已被点开，而刷新后事件浮层不恢复、
  //   事件段必然被 §11 级联跳过，重开会话的地图却停在起点，需快进对齐；停在 map_start_node 本身不快进；
  // - 步骤本身属于 battle 场景：刷新后应直接回到战斗而不是路线图；
  // - 停在最后一步（tutorial_done）视为教程已结束，调用方应直接 finish 而不进入教程会话。
  getResumePlan() {
    const step = this.currentStep();
    if (!step) return null;
    const openedIndex = this.steps.findIndex(
      (entry) => entry.advanceOn?.event === TUTORIAL_EVENTS.EVENT_OPENED,
    );
    const firstBattleIndex = this.steps.findIndex((entry) => entry.scene === 'battle');
    return {
      stepId: step.id,
      finished: this.stepIndex >= this.steps.length - 1,
      fastForwardStart: openedIndex >= 0 && this.stepIndex > openedIndex,
      targetScene:
        firstBattleIndex >= 0 && this.stepIndex >= firstBattleIndex ? 'battle' : 'map',
    };
  }

  // 当前步骤的 advanceOn.event 匹配才推进；不匹配时尝试「事件追赶」（§8），仍不匹配则不动作。payload 预留给 P2 条件判定。
  notify(eventName, payload = {}) {
    if (!this.active) return false;
    const step = this.currentStep();
    if (!step) return false;
    if (step.advanceOn?.event === eventName) {
      this._advance();
      return true;
    }
    return this._catchUp(step, eventName);
  }

  // 事件追赶：玩家可能不点说明步骤的「下一步」而直接完成动作，动作事件会先于步骤到达对应动作步骤。
  // 不追赶会让聚光灯卡死在说明步骤（如 event_intro 卡住时直接结算并关闭事件浮层）。
  // 只扫描同 scene 的后续步骤：跨场景边界交给该场景自身的事件链，避免战斗步骤回追地图事件；
  // 命中后跳到动作步骤的下一步，被越过的说明 / 动作步骤视为已完成。
  _catchUp(fromStep, eventName) {
    for (let index = this.stepIndex + 1; index < this.steps.length; index += 1) {
      const candidate = this.steps[index];
      if (candidate.scene !== fromStep.scene) break;
      if (candidate.advanceOn?.event === eventName) {
        this._advanceTo(index + 1);
        return true;
      }
    }
    return false;
  }

  // §11：UI 层发现目标缺失时跳过当前步骤继续，不改变整体状态。
  skipCurrentStep() {
    if (!this.active) return null;
    this._advance();
    return this.currentStep();
  }

  skip() {
    // 未开始会话时（入口弹窗选「否」）也要落 skipped，否则每次新开局都会重复询问。
    const stepId = this.currentStep()?.id ?? this._readRecord()?.stepId ?? this.steps[0].id;
    this.active = false;
    this._writeRecord('skipped', stepId);
    this._emit();
  }

  // 异常退出（如教程战斗失败，§5.5）：结束会话但保留 in_progress 记录，下次可从「踏入江湖」继续学习。
  stop() {
    if (!this.active) return;
    this.active = false;
    this._emit();
  }

  finish() {
    if (!this.active) {
      this._writeRecord('done', this.steps[this.steps.length - 1].id);
      return;
    }
    this.active = false;
    this._writeRecord('done', this.steps[this.steps.length - 1].id);
    this._emit();
  }

  currentStep() {
    if (!this.active) return null;
    return this.steps[this.stepIndex] ?? null;
  }

  isActive() {
    return this.active;
  }

  // 由 UI 层注入 lookupFn 把 targets 名解析为元素；任一目标缺失返回 null（调用方应 skipCurrentStep）。
  resolveTargets(step, lookupFn) {
    const found = [];
    for (const target of step.targets ?? []) {
      const element = lookupFn(target);
      if (!element) {
        console.warn(`[tutorial] 目标缺失：${target}，跳过步骤 ${step.id}`);
        return null;
      }
      found.push(element);
    }
    return found;
  }

  _advance() {
    this._advanceTo(this.stepIndex + 1);
  }

  // 统一推进出口：越过末尾即结束；事件追赶时一次性跳到命中步骤的下一步。
  _advanceTo(index) {
    this.stepIndex = index;
    if (this.stepIndex >= this.steps.length) {
      this.finish();
      return;
    }
    this._writeRecord('in_progress', this.currentStep().id);
    this._emit();
  }
}

export { STORAGE_KEY as TUTORIAL_STORAGE_KEY, TUTORIAL_EVENTS };
