// 教程事件契约（设计文档 §8）：事件名统一在此定义，接入点不得散写字符串。
// 与 config/tutorial.json 的 steps[].advanceOn.event、Validator 的 TUTORIAL_EVENTS 保持一致。

export const TUTORIAL_EVENTS = Object.freeze({
  STARTED: 'tutorial.started',
  NEXT: 'tutorial.next',
  SKIP: 'tutorial.skip',
  FINISHED: 'tutorial.finished',
  SCENE_ENTERED: 'scene.entered',
  EVENT_OPENED: 'event.opened',
  EVENT_RESOLVED: 'event.resolved',
  EVENT_CLOSED: 'event.closed',
  CHEST_ENTERED: 'chest.entered',
  CHEST_OPENED: 'chest.opened',
  CHEST_CLOSED: 'chest.closed',
  SHOP_ENTERED: 'shop.entered',
  SHOP_BOUGHT: 'shop.bought',
  SHOP_CLOSED: 'shop.closed',
  INVENTORY_OPENED: 'inventory.opened',
  INVENTORY_CLOSED: 'inventory.closed',
  SETTINGS_OPENED: 'settings.opened',
  SETTINGS_CLOSED: 'settings.closed',
  SKILLS_OPENED: 'skills.opened',
  SKILLS_CLOSED: 'skills.closed',
  BATTLE_ENTERED: 'battle.entered',
  BATTLE_COMMAND_ADDED: 'battle.commandAdded',
  BATTLE_SWITCH_RESOLVED: 'battle.switchResolved',
  BATTLE_TURN_STARTED: 'battle.turnStarted',
  BATTLE_SETTLEMENT_COMPLETED: 'battle.settlementCompleted',
});

export const TUTORIAL_EVENT_NAMES = Object.freeze(Object.values(TUTORIAL_EVENTS));

// 供接入点与测试校验事件名是否属于契约集合，避免拼错后静默不推进。
export function isKnownTutorialEvent(eventName) {
  return TUTORIAL_EVENT_NAMES.includes(eventName);
}
