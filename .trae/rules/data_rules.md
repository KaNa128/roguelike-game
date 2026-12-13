# 配置与数据规范

## 1. 配置文件清单

| 文件 | 作用 |
|---|---|
| `battle.config.json` | 全局规则常量：回合、杀气、防御、切换、连招、面板、显示 |
| `weapons.json` | 武器数值、动画、升级/铸魂引用（预留） |
| `combos.json` | 连招 pattern 与加成 |
| `bosses.json` | 敌人数值、阶段权重、行为、缩放；`role` 区分小兵与层 Boss |
| `effects.json` | 治疗 / Buff / Debuff 原子效果 |
| `items.json` | 药品 / 战斗道具：回血、削气、`battleEffects` 战斗 Buff；`passive` + `reviveOnDeath` 表示致死自动满血复活的被动道具 |
| `upgrades.json` | 装备强化规则（`enhancement`）；武器升级树本期不做 |
| `scenes.json` | 场景注册（仅 home / map / battle）、背景路径、转场时长 |
| `map.json` | 路线图生成：层数、行数、分叉范围、节点类型权重、战斗节点敌人数量权重 |
| `events.json` | 事件文案、配图与选项效果 |
| `chests.json` | 宝箱奖励与开箱表现 |
| `shop.json` | 商店三栏、商品、价格与刷新规则 |
| `skills.json` | 技能树节点、前置与消耗 |
| `tutorial.json` | 新手教程：入口弹窗、固定路线图、步骤脚本与目标/事件引用 |
| `ui.json` | 文案 / Tooltip / HUD 与弹窗标签 |

> `accessories.json`、`soulforge.json`、`drops.json`、`levels.json` 本期未落地，`ConfigLoader` 不加载；新增前先补本节与 `SCHEMA.md`。

> 武器、Boss、操作序列、地图、事件、宝箱、商店、技能树、强化的字段级契约以根目录 `SCHEMA.md` 为准；本文件只补充通用规范、引用、结算顺序与存档要求。

## 2. 通用字段规范

- 每个文件必须带 `schemaVersion`。
- `id` 使用 snake_case 且全局唯一；引用字段统一命名为 `xxxId` / `xxxIds`。
- 数值直接写数字，不写字符串、不写单位；杀气/伤害最多 1 位小数。
- 金币、价格、强化次数必须是整数；禁止出现负价格或负次数。
- 禁止在 JSON 中写公式或表达式；加成一律用 `{ stat, value, condition }` 描述。
- 面板按钮由 `battle.config.json` 的 `panel` 决定，UI 不得写死键位。
- 商店价格写在 `shop.json`，强化上限与每级消耗写在 `upgrades.json.enhancement`，技能点消耗写在 `skills.json`。

## 3. 引用完整性

- `weapons.comboIds` 必须存在；`weapons.upgradeTreeId` / `soulForgeId` 为预留字段，当前恒为 `null`（`upgrades` 树与 `soulforge` 未落地，不校验引用）。
- `bosses.phases[].actionWeights[].actionId` 必须存在于同 Boss 的 `actions`。
- `bosses.reward` / `dropPoolId` 为预留字段，`drops.json` 未落地，当前 `bosses.json` 不写该字段，`Validator` 不校验掉落引用。
- `bosses[].role` 只能是 `minion / boss`；`minion` 进普通战斗节点敌人池，`boss` 进每层 Boss 池。`role = "boss"` 的数量必须 ≥ `map.floors`，且至少存在 1 个 `minion`。
- `combos.weaponId` / `bossId` 必须存在；`combos.patternWeapons` 中的非 `null` 项必须是已存在的武器 id。
- `scenes.scenes[*].id` 必须非空且唯一；`background` 必须是 `assets/backgrounds/` 下的相对路径；文件缺失时由样式兜底，但键不得缺失。`Validator` 不限制 id 枚举，运行时只注册 `home / map / battle`。
- `map.nodeTypes[].id` 必须属于 `battle / event / chest / shop / boss`；权重为非负整数且总和大于 0，必须包含 `battle`。
- `map.floors` 为整局固定层数；每层顶部 Boss 由 `role = "boss"` 池按本局种子洗牌取用，三层不重复；最后一层 Boss 完成后整局通关，不再升层。
- `map.battleEnemies[]` 按楼层分组（下标 `floor - 1`）定义普通战斗节点敌人数量权重：第 1 层固定 1 人，第 2 层 1~2 人，第 3 层 1~3 人；敌人 id 从 `role = "minion"` 池随机。
- `events[].choices[].effects[]` 使用 `{ kind, value, itemId?, enhanceCategory? }`；`kind` 只能是 `gold / hp / skillPoint / enhanceCount / item`，`itemId` / `enhanceCategory` 必须存在；`gold` 允许改用 `min / max / step` 区间，运行时按注入 `Rng` 抽取；选项数量固定为 3，`image` 必须在 `assets/events/` 下。
- `chests[].rewards[]` 使用与事件相同的 Effect 结构；`gif` 与可选 `closedImage / openedImage` 必须是 `assets/chests/` 下的相对路径；有 `openedImage` 时必须配置正整数 `openDurationMs`，GIF 播完一遍后切换为静帧。
- `shop.columns[].offers[].weaponId` / `itemId` / `enhanceCategory` 必须存在；`kind` 必须与栏位匹配（`weapons → weapon`、`items → item / enhance / skillPoint / upgradeSkill / respec / maxRage / refreshVoucher`），每栏至少 1 个货架位（`offers` 或 `pool + slotCount`）。
- `shop.columns[].pool[].limit` 为 ≥1 的整数，按单次商店会话计数；`item` 类 `mode` 只能是 `inventory / immediate / bar`。
- `shop.columns[].refresh.baseCost` / `costStep` 为非负整数；刷新涨价规则由这两项表达，不写公式。
- `skills[].prerequisiteIds` 必须存在且无环；必须存在且仅存在 1 个无前置的 `root` 节点，`branch` 只能是 `root / red / cyan / white / gold / purple`。
- `upgrades.enhancement.categories[].id` 只能是 `normalWeapon / specialWeapon`（药品升级本期不做）。
- `tutorial.json`：`tutorials` 恰 1 个且 `enabled = true`；`startEventId` 必须存在于 `events.json` 且选项恰 3 个；`battleNodeId` 必须存在于其 `map.nodes`、`type = battle` 且节点 `bossId` 引用存在的敌人；`map` 结构必须与 `MapGenerator` 输出一致（rows/nodes 一一对应、`nextIds` 引用完整、battle 节点带 `enemies` 与 `bossId`）；可选 `shopPrices`（`{ price, refreshCost }`，教程商店独立价格，`price` 为非负数、`refreshCost` 为非负整数，与 `shop.json` 正式价格解耦）；`steps[].targets` 必须在教程目标白名单内，`textKey` 必须存在于 `ui.json.texts`，`advanceOn.event` 必须在教程事件契约集合内（含 `chest.entered / chest.opened / shop.entered / shop.bought`）。
- `bosses[].tutorialOnly` 为可选布尔；`tutorialOnly = true` 的敌人（`tutorial_dummy`）不进随机小兵池（`MapGenerator` / `RunController` 过滤），且血量必须严格低于其它全部小兵，保证教程一次结算可完成。
- `Validator` 在启动时校验，失败即抛错并输出具体路径。

## 4. 加成模型与结算顺序

当前 `StatsCalculator` 只汇总基础值：`maxHp`、`maxRage`（取 `battle.config.json`）、`attackPower`（四把已装备武器普攻伤害之和）、`gold`、`skillPoints`。装备强化、技能树、饰品与 Buff 尚未参与属性计算，以下命名与顺序为后续接入前的预留契约。

- 战斗统计字段（stat）统一命名：`damagePercent`、`damageFlat`、`comboRageCutPercent`、`rageCutFlat`、`defensePercent`、`damagePercentAfterBlock`。
- 外层属性字段统一命名：`maxHpFlat`、`maxRageFlat`、`attackPowerFlat`、`attackPowerPercent`、`healPercent`、`goldPercent`。
- 战斗结算顺序（预留）：
  1. 基础值（武器快照）
  2. 装备强化
  3. 升级树（预留）
  4. 铸魂
  5. 饰品
  6. Buff / Debuff
  7. 连招
  8. `round1`
- 当前实际只实现基础值与连招；外层属性结算顺序（预留）为：基础值 → 装备强化 → 技能树 → 饰品（预留）→ `round1`。
- percent 类加成为加法叠加，最后统一乘算一次；避免逐层四舍五入。
- HUD 只展示 meta 计算后的结果，禁止 UI 二次叠加。

## 5. 存档结构

`saveVersion` 与 `schemaVersion` 必须同时写入；结构变更时提升 `saveVersion` 并补迁移函数。

`SaveRecord`（`SaveManager` 单存档位落盘结构）：

| 字段 | 类型 | 说明 |
|---|---|---|
| `saveVersion` / `schemaVersion` | integer | 存档结构版本 / 配置契约版本 |
| `savedAt` | integer | 写入时间戳 |
| `seed` | integer | 本局总种子 |
| `floor` | integer | 当前楼层，从 1 开始 |
| `floorSeed` | integer | 当前层地图种子，升层时重算 |
| `nodeId` | string \| null | 当前所在节点 |
| `lastScene` | `'home' \| 'map' \| 'battle'` | 刷新前所在场景；启动时据此恢复页面，缺失或非法时按 `home` 处理 |
| `player` | object | `RunState.toSavedData()` 输出 |
| `map` | MapGraph | 当前层地图，必填；缺失时 `SaveManager.migrate` 拒绝读取 |

`player`（`runState`）字段：

| 字段 | 类型 | 说明 |
|---|---|---|
| `hp` | number | 当前血量 |
| `maxHp` | number | 血量上限 |
| `gold` | integer | 金币，非负 |
| `skillPoints` | integer | 可用技能点 |
| `skillLevels` | object | 技能 id → 等级（≥ 1；`saveVersion` < 3 的 `unlockedSkillIds` 迁移为 1 级） |
| `skillTomes` | integer | 秘传书存量；购买后未选择技能时保留，≥ 0 |
| `normalWeapons` | string[2] | 两把普通武器 |
| `specialWeapons` | string[2] | 巨斧 / 弓箭 |
| `ownedWeaponIds` | string[] | 已拥有武器，用于商店去重 |
| `items` | object | 药品 id → 剩余次数 |
| `equippedItemIds` | (string \| null)[] | 药品槽 4.1 / 4.2，长度等于 `panel.itemGroup.length` |
| `enhanceCounts` | object | `normalWeapon / specialWeapon` → 剩余强化次数（药品强化不做） |
| `enhanceLevels` | object | 装备 id → 强化等级（0~30） |
| `maxRageBonus` | number | 杀气上限加成（商店 `maxRage` 商品累计） |
| `itemBar` | (string \| null)[] | 顶部道具栏，长度等于 `battle.config.json.itemBar.slotCount`；每格一个道具实例，同名道具可占多格 |

约束：

- `battleState`：`enemies[]`（每个敌人独立血量 / 杀气 / 格挡 / 阶段 / 破防，含 `id`、`name`、`scaling`）、`targetIndex`（玩家当前攻击目标）、`turn`、`phase`、`phaseId`、`scaling`、`player` 运行时、`specialUses`（特殊武器共享次数，每场 5 次、巨斧 / 弓箭共用）、`intent`（多敌人拼接的加长意图队列）、`panelOrder`、`specialOrder`、`switchCooldownRemaining`、`switchUsedThisTurn`、`buffs`（`player[] / boss[]`，元素含 `kind / value / remainingTurns`，`null` 表示整场持续）、`result`。
- 两棵树必须分离；`battleState` 可整体丢弃而不影响 `runState`。
- 场景参数只用于当次跳转，不写入存档；场景结果由 `RunController` 合并进 `runState` 后再存档。
- 每次场景切换由 `SceneManager.onChange` 写入 `lastScene` 并落盘：刷新后 `map` 直接回到路线图，`battle` 重打当前节点（战斗内部状态不落盘），`home` 停留首页；浮层与商店会话不恢复。
- 商店购买记录、每栏刷新次数属于当次会话状态，不写入存档；离开商店后保留，直到玩家选择下一个节点时丢弃。
- 节点完成、升层、失败清理后必须立即写档。
- `player` 的 `hp / maxHp / normalWeapons / specialWeapons / items` 为必填，缺失或类型错误时 `RunState.hydrate` 直接抛错；其余字段缺省时补安全初始值。
- `RunState.toSavedData()` 直接输出当前数值，不再额外做 `round1` 归一化；金币与次数保持整数。

## 6. 存档迁移

- 改变 `SaveRecord` 顶层结构必须提升 `saveVersion`，并写迁移函数补齐安全初始值（`0`、空数组、空对象）。
- `player` 内新增可选字段可保持版本，由 `RunState.hydrate` 补默认值（`gold` / `skillPoints` / `skillLevels` / `skillTomes` / `ownedWeaponIds` / `enhanceCounts` / `enhanceLevels` / `equippedItemIds` / `itemBar` / `maxRageBonus`）。
- 迁移只做结构补齐，不改变既有数值语义；无法识别的高版本存档直接拒绝读取，`main.js` 捕获后 `console.warn` 并按无存档启动，不覆盖原存档。
- 删除或重命名 `player` 字段必须提升 `saveVersion` 并写迁移函数（当前迁移链 v1→v3，`unlockedSkillIds` 已改为 `skillLevels`），无法自动迁移时才提升 `schemaVersion` 并同步更新 `SCHEMA.md`。
- 战斗失败或主动放弃：删除存档并重置 `RunState`，不得留下半局残留。

## 7. 禁止事项

- 不把玩家持久状态塞进 `battleState`。
- 不在 config 中写像素、颜色、CSS 类名（表现参数归 `src/styles/`）。
- 不在代码里复制一份配置默认值；缺配置就报错。
- 不在代码里写死商店价格、刷新涨幅、强化上限、技能点消耗。
- 不在 UI 层计算属性加成、金币结算或强化结果。
