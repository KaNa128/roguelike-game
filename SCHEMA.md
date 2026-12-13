# SCHEMA.md — 数据结构契约（唯一事实来源）

> 本文件是**战斗数据、外层路线图、全局弹窗、HUD 快照**的字段级契约。
> 结构变更只改本文件；数值调整只改 `config/*.json`。两者冲突时，以本文件为准。
> 战斗规则语义见 `.trae/rules/combat_rules.md`，加载与存档规范见 `.trae/rules/data_rules.md`。
> 所有示例为合法 JSON，不含注释。

## 1. 通用约定

| 约定 | 规则 |
|---|---|
| 编码 | UTF-8，无 BOM |
| 版本字段 | 每个配置文件顶层必须带 `schemaVersion`（整数） |
| id | `snake_case`，全局唯一；跨文件引用使用 `xxxId` / `xxxIds` |
| 字段名 | 配置字段 camelCase；`id` 的值 snake_case |
| 数值 | 直接写 JSON number，不写字符串与单位 |
| 精度 | 杀气、伤害最多 1 位小数；内部统一 `round1`。战斗与 meta 快照显示 `toFixed(1)`，HUD 血量按整数显示 |
| 百分比 | 一律写小数（`0.08` 表示 8%），禁止写 `"8%"` |
| 权重 | 非负整数，同一列表内相对比例，不要求和为 100 |
| 时间 | 毫秒整数（`animDurationMs`、`hitAtMs`） |
| 路径 | 相对项目根，正斜杠，如 `assets/角色/单手剑/待机.gif` |
| 未知字段 | 当前不校验；类型错误与引用断裂报错并终止启动 |

## 2. `weapons.json`

### 2.1 顶层

```json
{
  "schemaVersion": 1,
  "weapons": []
}
```

### 2.2 Weapon

| 字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `id` | string | 是 | 唯一 id，如 `sword_single` |
| `name` | string | 是 | 显示名，取 `ui.json` 同 key 文案 |
| `category` | `"normal"` \| `"special"` | 是 | 普通武器 / 特殊武器 |
| `enabled` | boolean | 否 | 默认 `true`；`false` 时不进入面板，但仍参与配置校验 |
| `art` | ArtSet | 是 | 立绘与动画路径 |
| `attacks` | object | 是 | 普通武器含 `normal` + `special`；特殊武器**仅含 `normal`** |
| `upgradeTreeId` | string \| null | 否 | 预留：指向 `upgrades.json` 的树 id；升级树未落地，当前恒为 `null` |
| `soulForgeId` | string \| null | 否 | 预留：指向 `soulforge.json` 的武器条目；铸魂未落地，当前恒为 `null` |
| `comboIds` | string[] | 否 | 该武器可触发的连招，默认 `[]` |

### 2.3 ArtSet

```json
{
  "idle": "assets/gifs/player/player_idle_alpha.gif",
  "attack": "assets/gifs/player/player_attack_alpha.gif",
  "hurt": "assets/gifs/player/player_hurt_alpha.gif"
}
```

### 2.4 Attack

| 字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `id` | string | 是 | 全局唯一，如 `sword_single_normal` |
| `name` | string | 是 | 显示名 |
| `opType` | `"normal"` \| `"special"` | 是 | 与所在键一致，用于连招匹配 |
| `rageCost` | number | 是 | 杀气消耗，≥ 0，1 位小数；特殊武器（巨斧 / 弓箭）固定为 0，改由 `specialUses` 次数池限制 |
| `damage` | number | 是 | 基础伤害（未含任何加成） |
| `bossRageCut` | number | 是 | 削减 Boss 杀气的基础值 |
| `effects` | string[] | 否 | `effects.json` 中 effect id，默认 `[]` |
| `anim` | string | 是 | 动画键，对应 ArtSet 的键 |
| `animDurationMs` | integer | 是 | 动画时长 |
| `hitAtMs` | integer | 否 | 命中判定时点，默认 `animDurationMs / 2` |

> 普通武器的特殊攻击**只消耗杀气、不占次数**；特殊武器（巨斧 / 弓箭）不消耗杀气，攻击次数由 `battle.config.json.specialUses` 的共享次数池管理。

### 2.5 示例（四把武器）

```json
{
  "schemaVersion": 1,
  "weapons": [
    {
      "id": "sword_single",
      "name": "单手剑",
      "category": "normal",
      "enabled": true,
      "art": {
        "idle": "assets/角色/单手剑/待机.gif",
        "attack": "assets/角色/单手剑/攻击.gif",
        "hurt": "assets/角色/单手剑/受击.gif"
      },
      "attacks": {
        "normal": {
          "id": "sword_single_normal",
          "name": "普攻",
          "opType": "normal",
          "rageCost": 1,
          "damage": 5,
          "bossRageCut": 1,
          "effects": [],
          "anim": "attack",
          "animDurationMs": 600,
          "hitAtMs": 300
        },
        "special": {
          "id": "sword_single_special",
          "name": "特殊攻击",
          "opType": "special",
          "rageCost": 2,
          "damage": 7,
          "bossRageCut": 2,
          "effects": [],
          "anim": "attack",
          "animDurationMs": 850,
          "hitAtMs": 420
        }
      },
      "upgradeTreeId": null,
      "soulForgeId": null,
      "comboIds": ["combo_basic", "combo_triple_special"]
    },
    {
      "id": "two_hand_blade",
      "name": "双手剑",
      "category": "normal",
      "enabled": true,
      "art": {
        "idle": "assets/角色/双手剑/待机.gif",
        "attack": "assets/角色/双手剑/攻击.gif",
        "hurt": "assets/角色/双手剑/受击.gif"
      },
      "attacks": {
        "normal": {
          "id": "two_hand_blade_normal",
          "name": "普攻",
          "opType": "normal",
          "rageCost": 2,
          "damage": 7,
          "bossRageCut": 3,
          "effects": [],
          "anim": "attack",
          "animDurationMs": 750,
          "hitAtMs": 360
        },
        "special": {
          "id": "two_hand_blade_special",
          "name": "特殊攻击",
          "opType": "special",
          "rageCost": 3,
          "damage": 10,
          "bossRageCut": 5,
          "effects": [],
          "anim": "attack",
          "animDurationMs": 1000,
          "hitAtMs": 500
        }
      },
      "upgradeTreeId": null,
      "soulForgeId": null,
      "comboIds": ["combo_basic", "combo_triple_special"]
    },
    {
      "id": "axe",
      "name": "巨斧",
      "category": "special",
      "enabled": true,
      "art": {
        "idle": "assets/角色/单手剑/待机.gif",
        "attack": "assets/角色/巨斧/攻击.gif",
        "hurt": "assets/角色/单手剑/受击.gif"
      },
      "attacks": {
        "normal": {
          "id": "axe_normal",
          "name": "劈砍",
          "opType": "normal",
          "rageCost": 0,
          "damage": 9,
          "bossRageCut": 2,
          "effects": [],
          "anim": "attack",
          "animDurationMs": 900,
          "hitAtMs": 450
        }
      },
      "upgradeTreeId": null,
      "soulForgeId": null,
      "comboIds": ["combo_axe_triple"]
    },
    {
      "id": "bow",
      "name": "弓箭",
      "category": "special",
      "enabled": true,
      "art": {
        "idle": "assets/角色/单手剑/待机.gif",
        "attack": "assets/角色/弓箭/攻击.gif",
        "hurt": "assets/角色/单手剑/受击.gif"
      },
      "attacks": {
        "normal": {
          "id": "bow_normal",
          "name": "射击",
          "opType": "normal",
          "rageCost": 0,
          "damage": 3,
          "bossRageCut": 2,
          "effects": [],
          "anim": "attack",
          "animDurationMs": 700,
          "hitAtMs": 350
        }
      },
      "upgradeTreeId": null,
      "soulForgeId": null,
      "comboIds": ["combo_bow_pierce"]
    }
  ]
}
```

## 3. `bosses.json`

### 3.1 顶层

```json
{
  "schemaVersion": 1,
  "bosses": []
}
```

### 3.2 Boss

| 字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `id` | string | 是 | 如 `boss_01` |
| `name` | string | 是 | 显示名 |
| `role` | `"minion"` \| `"boss"` | 是 | `minion` 进普通战斗节点小兵池；`boss` 进每层 Boss 池 |
| `tutorialOnly` | boolean | 否 | 为 `true` 时不进随机小兵池（`MapGenerator` / `RunController` 过滤），仅供教程固定图引用；当前仅 `tutorial_dummy` 使用 |
| `maxHp` | number | 是 | 基础血量（缩放前） |
| `maxRage` | number | 是 | 杀气上限，不随回合回满 |
| `maxBlock` | integer | 是 | 敌人格挡值上限，每次格挡动作 +5，超过上限不增加 |
| `art` | BossArtSet | 是 | 含 `break` 破防立绘 |
| `phases` | Phase[] | 是 | 至少 1 个，按 `hpRange` 覆盖 `[0, maxHp]` |
| `actions` | BossAction[] | 是 | 该 Boss 所有可用行为 |
| `scaling` | Scaling | 是 | 无尽模式层数缩放 |
| `reward` | object | 否 | 预留：`{ "dropPoolId": "drop_pool_01" }`；`drops.json` 未落地，当前配置不写该字段 |

### 3.3 Phase

| 字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `id` | string | 是 | 如 `phase_1` |
| `hpRange` | `{ min, max }` | 是 | 闭区间，判定用**回合开始时**的 Boss 血量 |
| `opsPerTurn` | `{ min, max }` | 是 | 每回合操作数，整数，`1 ≤ min ≤ max ≤ 5` |
| `actionWeights` | `{ actionId, weight }[]` | 是 | 至少 1 项，权重和 > 0 |
| `comboIds` | string[] | 否 | 该阶段启用的 Boss 连招，默认 `[]` |

### 3.4 BossAction

| 字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `id` | string | 是 | 在同一 Boss 内唯一 |
| `name` | string | 是 | 显示名 |
| `opType` | `"normal"` \| `"special"` \| `"defend"` | 是 | 影响玩家防御时的连招匹配；`defend` 表示敌人格挡 |
| `damage` | number | 是 | 对玩家伤害；`defend` 为 0 |
| `playerRageCut` | number | 是 | 对玩家杀气削减，普攻 1.0 / 特殊 2.0；`defend` 为 0 |
| `blockGain` | integer | 否 | 仅 `defend` 使用：每次获得的格挡值，默认 0 |
| `effects` | string[] | 否 | 命中的 effect id，默认 `[]` |
| `anim` | string | 是 | `attack` / `break` 等 |
| `animDurationMs` | integer | 是 | 动画时长 |
| `hitAtMs` | integer | 否 | 默认 `animDurationMs / 2` |

### 3.5 BossArtSet / Scaling

```json
{
  "idle": "assets/敌人/GIF/小兵/小兵 刀/待机.gif",
  "attack": "assets/敌人/GIF/小兵/小兵 刀/攻击.gif",
  "hurt": "assets/敌人/GIF/小兵/小兵 刀/受击.gif",
  "break": "assets/敌人/GIF/小兵/小兵 刀/破防.gif"
}
```

```json
{
  "hpPerFloor": 0.15,
  "damagePerFloor": 0.10,
  "ragePerFloor": 0.0
}
```

缩放公式（唯一口径）：

```text
effective = base * (1 + perFloor * (floor - 1))
result   = round1(effective)
```

### 3.6 示例

```json
{
  "schemaVersion": 1,
  "bosses": [
    {
      "id": "boss_01",
      "name": "小兵 刀",
      "role": "minion",
      "maxHp": 100,
      "maxRage": 30,
      "maxBlock": 10,
      "art": {
        "idle": "assets/敌人/GIF/小兵/小兵 刀/待机.gif",
        "attack": "assets/敌人/GIF/小兵/小兵 刀/攻击.gif",
        "hurt": "assets/敌人/GIF/小兵/小兵 刀/受击.gif",
        "break": "assets/敌人/GIF/小兵/小兵 刀/破防.gif"
      },
      "phases": [
        {
          "id": "phase_1",
          "hpRange": { "min": 51, "max": 100 },
          "opsPerTurn": { "min": 2, "max": 3 },
          "actionWeights": [
            { "actionId": "b_slash", "weight": 60 },
            { "actionId": "b_heavy", "weight": 25 },
            { "actionId": "b_defend", "weight": 15 }
          ],
          "comboIds": []
        },
        {
          "id": "phase_2",
          "hpRange": { "min": 0, "max": 50 },
          "opsPerTurn": { "min": 2, "max": 3 },
          "actionWeights": [
            { "actionId": "b_slash", "weight": 40 },
            { "actionId": "b_heavy", "weight": 50 },
            { "actionId": "b_defend", "weight": 10 }
          ],
          "comboIds": ["combo_boss_double"]
        }
      ],
      "actions": [
        {
          "id": "b_slash",
          "name": "斩击",
          "opType": "normal",
          "damage": 6,
          "playerRageCut": 1,
          "effects": [],
          "anim": "attack",
          "animDurationMs": 600,
          "hitAtMs": 300
        },
        {
          "id": "b_heavy",
          "name": "重斩",
          "opType": "special",
          "damage": 10,
          "playerRageCut": 2,
          "effects": [],
          "anim": "attack",
          "animDurationMs": 900,
          "hitAtMs": 450
        },
        {
          "id": "b_defend",
          "name": "格挡",
          "opType": "defend",
          "damage": 0,
          "playerRageCut": 0,
          "blockGain": 5,
          "effects": [],
          "anim": "idle",
          "animDurationMs": 600
        }
      ],
      "scaling": { "hpPerFloor": 0.15, "damagePerFloor": 0.10, "ragePerFloor": 0.0 }
    }
  ]
}
```

## 4. 操作序列（运行时结构）

> 本节结构**只存在于内存与存档**，不对应独立配置文件。
> 序列的数值来源：`weapons.json`、`bosses.json`、`battle.config.json`。

### 4.1 操作类型枚举

| `kind` | 含义 | 是否耗杀气 | 是否有次数限制 |
|---|---|---|---|
| `attack` | 武器攻击（`attackType` 区分 normal / special） | 普通武器是；特殊武器否 | 普通武器无；特殊武器受共享次数池限制 |
| `defend` | 格挡 | 否 | 否 |
| `switch` | 切换普通武器 | 否 | 受 `switch.cooldownTurns` 回合冷却限制，且每回合只能切换一次 |

> 药品（4.1 / 4.2）不再生成指令：排布阶段点击即时使用并生效，不进入操作队列、不可撤回、不影响连招。

### 4.2 玩家指令快照 PlayerCommand

入队瞬间生成，**不可变**。结算阶段只读此结构，禁止回读面板。

| 字段 | 类型 | 说明 |
|---|---|---|
| `opId` | string | 运行时唯一，格式 `cmd_<8位hex>` |
| `seq` | integer | 队列内序号，从 1 开始 |
| `kind` | OperationKind | 见 4.1 |
| `panelKey` | string | 触发按钮：`1.1`~`3.2` / `defend` / `switch`（药品 `4.x` 不入队） |
| `weaponId` | string \| null | `attack` 与 `switch` 必填（switch 为切换前的当前武器） |
| `attackType` | `"normal"` \| `"special"` \| null | 仅 `attack` 有效 |
| `sourceId` | string \| null | 攻击为 attack id；防御 / 切换为 `null` |
| `resolved` | ResolvedStats | 入队时已结算的固定值 |
| `effects` | string[] | 攻击附带 effect id 的副本 |

**ResolvedStats**

| 字段 | 类型 | 说明 |
|---|---|---|
| `damage` | number | 已含升级 / 铸魂 / 饰品 / 常驻 Buff，未含连招与预判期 Buff |
| `rageCost` | number | 实际扣减的杀气 |
| `bossRageCut` | number | 实际削减的 Boss 杀气 |
| `consumesSpecialUse` | boolean | 是否消耗特殊武器共享次数（仅巨斧 / 弓箭为 `true`） |
| `rageFree` | boolean | 是否免杀气执行（仅特殊武器为 `true`） |
| `heal` | number \| null | 预留；药品已改为即时使用 |

示例：

```json
{
  "opId": "cmd_7f3a91c2",
  "seq": 2,
  "kind": "attack",
  "panelKey": "1.2",
  "weaponId": "sword_single",
  "attackType": "special",
  "sourceId": "sword_single_special",
  "resolved": {
    "damage": 7.7,
    "rageCost": 2,
    "bossRageCut": 2,
    "consumesSpecialUse": false,
    "rageFree": false,
    "heal": null
  },
  "effects": []
}
```

### 4.3 玩家指令队列 CommandQueue

| 字段 | 类型 | 说明 |
|---|---|---|
| `structure` | `"lifo"` | 固定值 |
| `items` | PlayerCommand[] | 按执行顺序排列，`seq` 严格递增 |
| `nextSeq` | integer | 下一个可用序号 |

约束：

- `undo` 移除 `items` 最后一项，其余 `seq` 不重排。
- 新入队项的 `seq = nextSeq`，随后 `nextSeq += 1`。
- 排布期用当前队列与已公开意图在后台按真实结算顺序推演杀气：候选操作必须在推演中真正被执行才允许入队，会被归零回满或锁定跳过的操作按钮置灰（不再使用累计预扣）。
- 特殊武器（巨斧 / 弓箭）在推演中按实际执行次数扣减共享剩余次数，次数不足时按钮置灰；不耗杀气，因此不受杀气归零 / 锁定影响。普通武器特殊攻击只按杀气推演。
- 药品即时使用，不参与队列推演；可用性只看排布阶段与剩余次数。

### 4.4 面板派生 PanelState

| 字段 | 类型 | 说明 |
|---|---|---|
| `baseOrder` | string[2] | 战斗开始时两把普通武器的固定顺序 |
| `currentOrder` | string[2] | 当前顺序，由队列推导 |
| `specialOrder` | string[2] | 巨斧 / 弓箭，固定 |
| `switchCooldownRemaining` | integer | 剩余待冷却回合数（0 表示本回合可切换） |

推导规则（唯一实现口径）：

```text
currentOrder = baseOrder
for each switch 指令 in queue（按 seq 升序）:
    swap(currentOrder[0], currentOrder[1])
```

- 因此撤回切换指令后，面板**自动回退**，不额外存状态。
- `switchCooldownRemaining` 只由**已执行的**切换操作写入（写入 `battle.config.json.switch.cooldownTurns`），撤回不影响；之后每个回合结束减 1，切换当回合不递减。
- 每回合只能切换一次，由 `battleState.switchUsedThisTurn` 记录；切换执行时玩家杀气回满并解除归零锁定（不重置本回合已用的归零回满次数）。
- 战斗快照 `panel.combos[]` 为四把已装备武器的可用连招摘要：`{ id, name, pattern, patternWeapons, damageMultiplier, extraBossRageCut }`；`patternWeapons` 与 `pattern` 等长（`null` 表示不限武器），供出招表按位显示武器名。

示例：

```json
{
  "baseOrder": ["sword_single", "two_hand_blade"],
  "currentOrder": ["two_hand_blade", "sword_single"],
  "specialOrder": ["axe", "bow"],
  "switchCooldownRemaining": 0
}
```

### 4.5 Boss 意图 BossIntent

| 字段 | 类型 | 说明 |
|---|---|---|
| `turn` | integer | 所属回合 |
| `phaseId` | string | 生成时命中的阶段 |
| `revealed` | boolean | 是否已公开 |
| `items` | BossIntentItem[] | 顺序即执行顺序 |
| `cursor` | integer | 下一条待执行的下标，从 0 开始 |

**BossIntentItem**

| 字段 | 类型 | 说明 |
|---|---|---|
| `seq` | integer | **整条加长意图队列内**的全局序号，从 1 开始 |
| `enemySeq` | integer | 该敌人在本回合内的序号，从 1 开始 |
| `bossIndex` | integer | 所属敌人站位下标，从左到右从 0 开始 |
| `bossName` | string | 冗余敌人名，供 Tooltip 直接显示 |
| `phaseId` | string | 生成时命中的阶段，用于连招判定 |
| `actionId` | string | 对应 `bosses.json.actions[].id` |
| `name` | string | 冗余显示名 |
| `opType` | `"normal"` \| `"special"` | 冗余，便于 UI 直接渲染 |
| `damage` | number | 已应用层数缩放 |
| `playerRageCut` | number | 已应用层数缩放 |
| `effects` | string[] | 冗余副本 |
| `anim` | string | 动画键 |
| `animDurationMs` | integer | 动画时长 |

> 单敌人战斗时 `bossIndex` 恒为 0，`seq` 与 `enemySeq` 相同。
> 多敌人时每个敌人各自生成意图，按 `bossIndex` 升序拼接；`intent.items` 的顺序即执行顺序。

示例：

```json
{
  "turn": 3,
  "phaseId": "phase_2",
  "revealed": true,
  "items": [
    {
      "seq": 1,
      "actionId": "b_slash",
      "name": "斩击",
      "opType": "normal",
      "damage": 6,
      "playerRageCut": 1,
      "effects": [],
      "anim": "attack",
      "animDurationMs": 600
    },
    {
      "seq": 2,
      "actionId": "b_heavy",
      "name": "重斩",
      "opType": "special",
      "damage": 10,
      "playerRageCut": 2,
      "effects": [],
      "anim": "attack",
      "animDurationMs": 900
    }
  ],
  "cursor": 0
}
```

### 4.6 结算计划 SettlementPlan

| 字段 | 类型 | 说明 |
|---|---|---|
| `turn` | integer | 所属回合 |
| `order` | `{ actor, index }[]` | 交替顺序，`actor` 为 `player` / `boss` |
| `cursor` | `{ boss, player }` | 双方各自的执行下标 |

生成规则：

1. Boss 固定先行。
2. 交替生成：`boss[0] → player[0] → boss[1] → player[1] …`
3. 一方条目耗尽即停止追加该方，另一方继续。
4. 因杀气归零被跳过的操作仍占用一个条目，结算时派发 `skip` 事件。

```json
{
  "turn": 3,
  "order": [
    { "actor": "boss", "index": 0 },
    { "actor": "player", "index": 0 },
    { "actor": "boss", "index": 1 },
    { "actor": "player", "index": 1 }
  ],
  "cursor": { "boss": 0, "player": 0 }
}
```

### 4.7 结算事件 SettlementEvent

逻辑层 → UI 的唯一事件载荷。

| 字段 | 类型 | 说明 |
|---|---|---|
| `type` | EventType | 见下表 |
| `turn` | integer | 所属回合 |
| `actor` | `"player"` \| `"boss"` \| null | 发起方 |
| `target` | `"player"` \| `"boss"` \| null | 承受方 |
| `sourceOpId` | string \| null | 玩家指令 id 或 Boss 意图 seq 标识 |
| `value` | number \| null | 主数值（伤害 / 杀气变化 / 治疗量） |
| `meta` | object | 事件附加信息，见下表 |

| EventType | 触发点 | `meta` 关键字段 |
|---|---|---|
| `turnStart` | 回合开始 | `turn` |
| `intentRevealed` | Boss 意图公开 | `items` |
| `queueChanged` | 队列增删 | `queue` |
| `switch` | 切换执行 | `fromWeaponId`, `toWeaponId` |
| `damage` | 造成伤害 | `hpBefore`, `hpAfter`, `absorbed`（格挡值抵消量） |
| `blockChange` | 格挡值获得或抵消伤害 | `side`, `before`, `after`, `reason`: `gain` \| `absorb`；`bossIndex` |
| `heal` | 药品 / 道具回血、持续回复、保命丹满血复活 | `hpBefore`, `hpAfter`, `reason`: `item` \| `buff` \| `revive` |
| `rageChange` | 杀气变动 | `side`, `before`, `after`, `reason` |
| `specialUsesChange` | 特殊次数变动 | `before`, `after` |
| `skip` | 操作被跳过 | `reason`: `rageZero` \| `specialUsesEmpty` \| `break` \| `defeated`；`bossIndex` |
| `combo` | 连招触发 | `comboId`, `applyAtSeq` |
| `breakStart` | Boss 进入破防 | `turn`, `bossIndex` |
| `breakEnd` | 破防结束 | `turn`, `bossIndex` |
| `enemyDefeated` | 某个敌人阵亡 | `bossIndex`, `bossId`, `name` |
| `targetChanged` | 玩家切换攻击目标 | `targetIndex` |
| `turnEnd` | 回合结束 | `turn` |
| `battleEnd` | 战斗结束 | `result`: `win` \| `lose` |

示例：

```json
{
  "type": "damage",
  "turn": 3,
  "actor": "player",
  "target": "boss",
  "sourceOpId": "cmd_7f3a91c2",
  "value": 7.7,
  "meta": { "hpBefore": 61, "hpAfter": 53.3 }
}
```

### 4.8 回合阶段枚举

| 值 | 含义 |
|---|---|
| `BOSS_INTENT` | 生成并公开 Boss 意图 |
| `PLAYER_PLANNING` | 玩家排布、撤回、切换，点击即时使用药品 / 道具栏 |
| `PRE_CHECK` | 连招与 Boss 特殊效果判定，标记加成落点 |
| `SETTLEMENT` | 交替逐条结算 |
| `TURN_END` | 回满杀气、冷却递减、Buff 计时 |
| `BREAK_TURN` | Boss 破防轮空回合 |
| `BATTLE_END` | 战斗结束 |

## 5. `combos.json`（序列判定结构）

| 字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `id` | string | 是 | 唯一 |
| `name` | string | 是 | 显示名 |
| `owner` | `"player"` \| `"boss"` | 是 | 归属方 |
| `scope` | `"global"` \| `"weapon"` \| `"boss"` | 是 | 全局 / 指定武器 / 指定 Boss |
| `weaponId` | string \| null | 条件 | `scope = "weapon"` 必填 |
| `bossId` | string \| null | 条件 | `scope = "boss"` 必填 |
| `pattern` | string[] | 是 | 玩家为 `"normal"` / `"special"`；Boss 为 actionId |
| `patternWeapons` | (string \| null)[] | 否 | 与 `pattern` 等长，逐位限定武器 id（`null` 不限），用于「巨斧-巨斧-巨斧」这类同 token 连招；同一段操作命中多条时武器限定连招优先，不叠加通用连招 |
| `match.consecutive` | boolean | 是 | 是否要求连续 |
| `match.interruptOn` | string[] | 是 | 断连操作类型，可为空数组（即不断连） |
| `match.breakMode` | `"reset"` \| `"ignore"` | 是 | 断连后重置计数 / 忽略断连 |
| `bonus.damageMultiplier` | number | 是 | 乘算，`1.0` 表示无加成 |
| `bonus.extraBossRageCut` | number | 是 | 额外削减 Boss 杀气 |
| `applyTo` | `"patternLastOp"` \| `"patternAllOps"` | 是 | 加成落点 |
| `unlock.type` | `"none"` \| `"upgradeNode"` | 是 | 解锁方式 |
| `unlock.id` | string \| null | 条件 | `upgradeNode` 时为节点 id |

```json
{
  "schemaVersion": 1,
  "combos": [
    {
      "id": "combo_basic",
      "name": "基础连招",
      "owner": "player",
      "scope": "global",
      "weaponId": null,
      "bossId": null,
      "pattern": ["normal", "special", "normal"],
      "match": {
        "consecutive": true,
        "interruptOn": ["defend", "switch"],
        "breakMode": "reset"
      },
      "bonus": { "damageMultiplier": 1.1, "extraBossRageCut": 4 },
      "applyTo": "patternLastOp",
      "unlock": { "type": "none", "id": null }
    },
    {
      "id": "combo_triple_special",
      "name": "三连特殊",
      "owner": "player",
      "scope": "global",
      "weaponId": null,
      "bossId": null,
      "pattern": ["special", "special", "special"],
      "match": {
        "consecutive": true,
        "interruptOn": ["defend", "switch"],
        "breakMode": "reset"
      },
      "bonus": { "damageMultiplier": 1.5, "extraBossRageCut": 6 },
      "applyTo": "patternLastOp",
      "unlock": { "type": "none", "id": null }
    },
    {
      "id": "combo_axe_triple",
      "name": "巨斧三连",
      "owner": "player",
      "scope": "weapon",
      "weaponId": "axe",
      "bossId": null,
      "pattern": ["normal", "normal", "normal"],
      "patternWeapons": ["axe", "axe", "axe"],
      "match": {
        "consecutive": true,
        "interruptOn": ["defend", "switch"],
        "breakMode": "reset"
      },
      "bonus": { "damageMultiplier": 2.0, "extraBossRageCut": 10 },
      "applyTo": "patternLastOp",
      "unlock": { "type": "none", "id": null }
    },
    {
      "id": "combo_bow_pierce",
      "name": "弓箭连射",
      "owner": "player",
      "scope": "global",
      "weaponId": null,
      "bossId": null,
      "pattern": ["normal", "special", "normal"],
      "patternWeapons": ["bow", null, "bow"],
      "match": {
        "consecutive": true,
        "interruptOn": ["defend", "switch"],
        "breakMode": "reset"
      },
      "bonus": { "damageMultiplier": 1, "extraBossRageCut": 15 },
      "applyTo": "patternLastOp",
      "unlock": { "type": "none", "id": null }
    },
    {
      "id": "combo_boss_double",
      "name": "Boss 双连",
      "owner": "boss",
      "scope": "boss",
      "weaponId": null,
      "bossId": "boss_01",
      "pattern": ["b_slash", "b_heavy"],
      "match": { "consecutive": true, "interruptOn": [], "breakMode": "reset" },
      "bonus": { "damageMultiplier": 1.15, "extraBossRageCut": 0 },
      "applyTo": "patternLastOp",
      "unlock": { "type": "none", "id": null }
    }
  ]
}
```

## 6. 与操作序列相关的全局常量（`battle.config.json`）

| 键 | 类型 | 含义 |
|---|---|---|
| `turn.bossOps.min` / `.max` | integer | Boss 每回合操作数范围 |
| `turn.firstActor` | `"boss"` \| `"player"` | 固定 `"boss"` |
| `turn.mode` | `"alternate"` | 固定交替结算 |
| `queue.structure` | `"lifo"` | 队列结构 |
| `queue.undoCount` | integer | 每次撤回条数，固定 1 |
| `switch.cooldownTurns` | integer | 切换后需冷却的回合数（当前 2）：切换当回合不递减，之后每回合结束减 1 |
| `specialUses.shared` | boolean | 固定 `true` |
| `specialUses.initial` | integer | 特殊武器共享次数池初始值（当前 5，巨斧 / 弓箭共用） |
| `specialUses.refill` | `"none"` | 战斗内不恢复 |
| `itemBar.slotCount` | integer | 顶部道具栏槽数，存放商店购买的战斗消耗道具，按个数占格 |
| `rewards.minionGoldPerEnemy` | integer | 小兵（普通战斗）节点胜利金币单价：本场敌人数 × 该值，当前 `30` |
| `rewards.bossGoldByFloor.<floor>` | integer | Boss 节点胜利金币，按当前楼层取值，当前 `1 → 150`、`2 → 250`、`3 → 350` |
| `player.maxHp` | number | 玩家血量上限，新开局 `RunState.maxHp` 的初值 |
| `player.maxRage` | number | 玩家杀气上限，每回合回满 |
| `player.defaultLoadout.normalWeapons` / `.specialWeapons` | string[2] | 新开局默认装备，必须是已存在武器且类别匹配 |
| `player.zeroRage.threshold` | number | 固定 `0`，判定 `<=` |
| `player.zeroRage.refillPerTurn` | integer | 固定 `1` |
| `boss.break.skipAllOps` | boolean | 破防回合跳过全部操作 |
| `boss.break.refillAfterBreak` | boolean | 破防轮空结束后 Boss 杀气回满 |
| `player.block.usesPerTurn` | integer | 玩家每回合格挡次数，当前 `5` |
| `player.block.gainPerUse` | number | 每次格挡获得的格挡值，当前 `5` |
| `combo.checkAt` | `"preSettlement"` | 连招判定时点 |
| `display.decimals` | integer | 固定 1 |

## 7. 面板键位绑定（`battle.config.json.panel`）

```json
{
  "normalGroup": [
    {
      "slot": 1,
      "keys": { "normal": "1.1", "special": "1.2" }
    },
    {
      "slot": 2,
      "keys": { "normal": "2.1", "special": "2.2" }
    }
  ],
  "specialGroup": [
    { "key": "3.1", "weaponId": "axe" },
    { "key": "3.2", "weaponId": "bow" }
  ],
  "itemGroup": [
    { "key": "4.1", "itemId": null },
    { "key": "4.2", "itemId": null }
  ],
  "defendKey": "defend",
  "switchKey": "switch",
  "undoKey": "undo",
  "submitKey": "submit"
}
```

- `normalGroup` 的 `slot` 为 1 基装备位（1 / 2），与 `PanelState.activeSlot` 对应；当前面板只渲染手持武器那一组键位，武器 id 由 `RunState` 装备决定，不写死在配置里。
- `specialGroup` 的 `weaponId` 必须指向 `category = "special"` 的武器。
- `itemGroup` 的数组长度即药品槽数量；`itemId` 恒为 `null`，运行期按 `RunState.equippedItemIds[槽位下标]` 动态绑定，空槽渲染为禁用占位。药品点击即时使用，不进入操作队列。
- `defendKey` / `switchKey` / `undoKey` / `submitKey` 为独立功能键，所有键位必须非空且全局唯一。
- 按钮映射变更只改此配置，UI 不得硬编码键位。

## 8. 校验清单（Validator 当前覆盖）

1. `weapons[].attacks.special` 只允许出现在 `category = "normal"` 的武器上；`category` 只能是 `normal / special`。
2. 所有 `attack.id` 跨武器唯一；`opType` 必须与所在键（`normal / special`）一致。
3. `weapons.comboIds` 必须指向已存在的连招；武器攻击与 Boss 行为的 `effects[]` 必须存在于 `effects.json`。
4. `phases[].hpRange` 互不重叠，并完整覆盖 `[0, maxHp]`。
5. `phases[].actionWeights[].actionId` 必须存在于同一 Boss 的 `actions`，权重为非负整数。
6. `phases[].opsPerTurn` 满足 `1 ≤ min ≤ max ≤ 5`。
7. `combo.pattern` 中玩家 token 只能是 `"normal"` / `"special"`；Boss token 必须是有效 actionId。
8. `combo.weaponId` / `bossId` 在 `scope` 匹配时必须存在；`weaponId / bossId / unlock.id` 只校验非空字符串，`unlock.id` 的存在性本期不校验（升级树未落地）。
9. 攻击的 `rageCost / damage / bossRageCut` 非负且最多 1 位小数；`effects.json` 只校验 `id` 唯一。
10. `battle.config.json` 的 `turn / player / switch / queue / specialUses / combo / panel / display / rewards` 字段类型与固定值；`player.defaultLoadout` 两把普通 + 两把特殊武器必须存在且类别匹配；`rewards.minionGoldPerEnemy` 为非负整数，`rewards.bossGoldByFloor` 必须为 `1 ~ map.floors` 每层提供非负整数。
11. `panel` 的全部键位（`normalGroup / specialGroup / itemGroup / defendKey / switchKey / undoKey / submitKey`）非空且全局唯一；`specialGroup` 引用特殊武器，`itemGroup.itemId` 为 `null` 或已存在物品。
12. `map.rows ≥ 3`；`map.floors ≥ 1`；`startType = "event"`；`bossType = "boss"`；`1 ≤ columns.min ≤ columns.max`。
13. `map.nodeTypes[].id` 只能是 `battle / event / chest / shop / boss`，权重为非负整数且总和大于 0，必须包含 `battle`；`battleEnemies` 必须按楼层提供非空数组，`count` 为 1~3 的整数、权重为非负整数且每层总和大于 0。
13.1 `bosses[].role` 只能是 `minion / boss`；`role = "boss"` 的数量必须不少于 `map.floors`，且至少存在 1 个 `role = "minion"`，否则无法保证每层 Boss 不重复。
14. `events[].choices` 固定 3 项；`effects[].kind` 只能是 `gold / hp / skillPoint / enhanceCount / item`，`itemId` / `enhanceCategory` 引用必须存在；`gold` 可用 `min / max / step` 区间替代固定 `value`，三者必须为非负 / ≥ 1 的整数且 `max ≥ min`。
15. `chests[].gif` 与可选 `closedImage / openedImage` 均位于 `assets/chests/`；有 `openedImage` 时 `openDurationMs` 必须是正整数；`rewards` 使用与事件相同的 Effect 结构（`gold` 区间随机由 `RunController` 按注入 `Rng` 抽取）。
16. `shop.columns` 的 `id` 只能是 `weapons / items`；每个栏位必须提供非空 `offers`，或 `pool + slotCount`（`1 ≤ slotCount ≤ pool.length`）；`price` / `refresh.baseCost` / `refresh.costStep` 为非负整数；商品 `kind` 必须与栏位匹配（`weapons → weapon`、`items → item / enhance / skillPoint / upgradeSkill / respec / maxRage / refreshVoucher`），`enhance` / `skillPoint` / `maxRage` 的 `amount ≥ 1`、`respec.refundRate` 在 `(0, 1]`、`refreshVoucher.count ≥ 1`；`shopIcon` 存在时必须位于 `assets/icons/` 下。
17. `skills` 有且仅有一个空前置的根节点且 `cost = 0`；`prerequisiteIds` 必须存在、无自引用且无环；`upgrades.enhancement.maxLevel ≥ 1` 且 `categories[].id` 只能是 `normalWeapon / specialWeapon`（药品升级本期不做）。
18. `scenes.scenes` 非空且 id 唯一、`background` 位于 `assets/backgrounds/`（不限制 id 枚举，运行时只注册 `home / map / battle`）；`ui.texts` 必须是非空对象。
19. `tutorial.json` 恰好 1 个教程且 `enabled = true`；`steps[].id` 唯一，`scene / placement` 属于枚举，`targets` 全部在教程目标白名单（含 `map.node.<固定图节点id>`、`battle.key.<面板键位>`、`inventory.*`、`skills.*` 与 `battle.combo`），`textKey` 存在于 `ui.json.texts`，`advanceOn.event` 属于事件契约集合；`map` 与 `MapGenerator` 输出结构一致（rows/nodes 一一对应、nextIds 引用完整、battle 节点带 `enemies` 与 `bossId`）；`battleNodeId` 指向 `type = battle` 且有 `bossId` 的节点；`startEventId` 存在于 `events.json` 且选项恰 3 个；`bosses.json` 必须含 `tutorial_dummy`（`role = minion`、`tutorialOnly = true`、血量严格低于其它全部小兵）；`tutorialOnly` 为可选布尔，标记的敌人不进随机小兵池；`shopPrices` 可选，`price` 为 ≥ 0 的数字、`refreshCost` 为 ≥ 0 的整数。

## 9. 外层与全局系统契约

> 本节覆盖路线图、事件、宝箱、商店、技能树、装备强化与 HUD 快照。
> 这些系统不使用 Scene 路由：事件 / 宝箱 / 商店 / 背包 / 技能树 / 设置均为浮层。

### 9.1 `map.json` 与 `MapGraph`

```json
{
  "schemaVersion": 1,
  "rows": 8,
  "floors": 3,
  "startType": "event",
  "bossType": "boss",
  "columns": { "min": 2, "max": 4 },
  "nodeTypes": [
    { "id": "battle", "weight": 52 },
    { "id": "event", "weight": 18 },
    { "id": "chest", "weight": 15 },
    { "id": "shop", "weight": 15 }
  ],
  "battleEnemies": [
    [{ "count": 1, "weight": 1 }],
    [{ "count": 1, "weight": 7 }, { "count": 2, "weight": 2 }],
    [{ "count": 1, "weight": 7 }, { "count": 2, "weight": 2 }, { "count": 3, "weight": 1 }]
  ]
}
```

| 字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `rows` | integer | 是 | 总行数，含底部起始行与顶部 Boss 行，≥ 3 |
| `floors` | integer | 是 | 整局固定层数，≥ 1；最后一层 Boss 完成后整局通关 |
| `startType` | string | 是 | 底部唯一节点类型，固定 `event` |
| `bossType` | string | 是 | 顶部唯一节点类型，固定 `boss` |
| `columns.min` / `.max` | integer | 是 | 中间行节点数范围，`1 ≤ min ≤ max` |
| `nodeTypes[].id` | string | 是 | `battle` / `event` / `chest` / `shop` / `boss` |
| `nodeTypes[].weight` | integer | 是 | 中间行抽取权重，≥ 0，总和 > 0；`battle` 权重必须存在 |
| `battleEnemies` | `{ count, weight }[][]` | 是 | 按楼层分组的敌人数量权重，下标 `floor - 1`；第 1 层固定 1 人，第 2 层 1~2 人，第 3 层 1~3 人 |
| `battleEnemies[f][].count` | integer | 是 | 战斗节点敌人数量，1~3 |
| `battleEnemies[f][].weight` | integer | 是 | 该层数量抽取权重，≥ 0，每层总和 > 0 |

`MapGraph`（运行时，由 `MapGenerator.generateMap` 输出并写入存档）：

| 字段 | 类型 | 说明 |
|---|---|---|
| `floor` | integer | 所属楼层 |
| `seed` | integer | 本层种子，对应 `runState.floorSeed` |
| `rows` | string[][] | 行优先的节点 id 网格，`rows[0]` 为底部起始行 |
| `nodes` | MapNode[] | 全部节点平铺列表 |
| `completedNodeIds` | string[] | 已完成节点 id |
| `completed` | boolean | 最后一层 Boss 完成后为 `true`，表示整局通关 |

**MapNode**

| 字段 | 类型 | 说明 |
|---|---|---|
| `id` | string | 格式 `f<floor>_r<row>_c<col>`，全局唯一 |
| `row` | integer | 0 基行号，0 为底部起始行 |
| `col` | integer | 行内横向序号 |
| `type` | string | `battle` / `event` / `chest` / `shop` / `boss` |
| `bossId` | string | 该节点使用的敌人 id：战斗节点为小兵，Boss 节点为每层唯一 Boss；随机地图由 `MapGenerator` 从池中抽取写入，教程固定图（`tutorial.json.map`）直接预置（如 `tutorial_dummy`） |
| `enemies` | integer | 仅战斗节点：敌人数量，按 `battleEnemies` 权重抽取 |
| `nextIds` | string[] | 连通的上一行节点 id，顶部 Boss 为 `[]` |

约束：

- 底部行只有 1 个起始 `event`，顶部行只有 1 个 `boss`。
- 相邻行按归一化列位置就近连线，每个非顶部节点出度 1~2，且每个节点至少 1 个入边。
- 每层生成后立即写入存档，当层内不再重算；升层时用新的 `floorSeed` 重新生成。
- 节点完成状态不入 `MapNode`，统一记在 `completedNodeIds`。
- 整局层数由 `floors` 固定；每层顶部 Boss 从 `role = "boss"` 池按本局种子洗牌后依次取用，层与层之间不重复。
- 普通战斗节点的敌人从 `role = "minion"` 池随机，数量按该层 `battleEnemies[floor - 1]` 权重抽取：第 1 层固定 1 人，第 2 层 1~2 人，第 3 层 1~3 人。
- 最后一层 Boss 完成后不再升层，`MapGraph.completed = true`，战斗结算页显示通关文案并返回首页清档。

### 9.2 `events.json`

```json
{
  "schemaVersion": 1,
  "events": [
    {
      "id": "event_wounded_monk",
      "title": "受伤的行脚僧",
      "description": "山道旁的破庙里，一位行脚僧捂着伤口靠在柱子上。",
      "image": "assets/events/wounded_monk.png",
      "choices": [
        {
          "id": "help",
          "label": "递上金创药",
          "result": "行脚僧合十道谢，塞给你几枚铜钱。",
          "effects": [{ "kind": "gold", "value": 20 }]
        }
      ]
    }
  ]
}
```

| 字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `id` | string | 是 | 唯一 |
| `title` / `description` | string | 是 | 事件标题与正文 |
| `image` | string | 是 | `assets/events/` 下的相对路径 |
| `choices` | EventChoice[] | 是 | 固定 3 项 |
| `choices[].id` | string | 是 | 事件内唯一 |
| `choices[].label` / `.result` | string | 是 | 选项文案 / 结算文案 |
| `choices[].effects` | Effect[] | 是 | 结构化效果，可为空数组 |

**Effect**（事件与宝箱共用）

| 字段 | 类型 | 说明 |
|---|---|---|
| `kind` | string | `gold` / `hp` / `skillPoint` / `enhanceCount` / `item` |
| `value` | integer | 效果数值；`gold` / `skillPoint` 结果最低为 0，`hp` 结果最高为 `maxHp`；与 `min / max / step` 二选一 |
| `min` / `max` / `step` | integer | 仅 `gold`：区间随机，取值 `min` 起按 `step` 步进且不超过 `max`；由运行时注入的 `Rng` 抽取，写区间时不再写 `value` |
| `itemId` | string | 仅 `item`，必须存在于 `items.json` |
| `enhanceCategory` | string | 仅 `enhanceCount`，必须存在于 `upgrades.enhancement.categories` |

运行时接口：

- `getEventSnapshot(nodeId)` → `{ nodeId, event }`；事件由 `floorSeed + nodeId` 稳定选取。
- `resolveEventChoice(nodeId, choiceId)` → `{ nodeId, choiceId, result, effects }`，效果立即合并进 `RunState` 并存档。

### 9.3 `chests.json`

```json
{
  "schemaVersion": 1,
  "chests": [
    {
      "id": "chest_old",
      "name": "旧木箱",
      "closedImage": "assets/chests/chest_closed.png",
      "gif": "assets/chests/chest_open.gif",
      "openDurationMs": 960,
      "openedImage": "assets/chests/chest_opened.png",
      "rewards": [{ "kind": "gold", "min": 60, "max": 120, "step": 10 }]
    }
  ]
}
```

| 字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `id` | string | 是 | 唯一 |
| `name` | string | 是 | 宝箱显示名 |
| `closedImage` | string | 否 | `assets/chests/` 下的未开箱静帧，缺省时直接显示 `gif` |
| `gif` | string | 是 | `assets/chests/` 下的开箱 GIF，只播放一遍 |
| `openDurationMs` | integer | 条件 | 有 `openedImage` 时必填，GIF 播放时长（毫秒） |
| `openedImage` | string | 否 | `assets/chests/` 下的完全打开静帧，GIF 播完后替换显示 |
| `rewards` | Effect[] | 是 | 固定奖励，全部生效；`gold` 可用 `min / max / step` 表示区间随机，按 `floorSeed + nodeId` 派生种子抽取 |

运行时接口：

- `getChestSnapshot(nodeId)` → `{ nodeId, chest, opened }`。
- `openChest(nodeId)` → `{ nodeId, rewards, alreadyOpened }`，效果合并进 `RunState` 并存档。
- `opened` 属于当次会话状态，不写入存档。

### 9.4 `shop.json` 与 `ShopSession`

```json
{
  "schemaVersion": 1,
  "columns": [
    {
      "id": "weapons",
      "titleKey": "overlay.shop.column.weapons",
      "refresh": { "baseCost": 50, "costStep": 50 },
      "offers": [
        { "id": "offer_sword", "kind": "weapon", "weaponId": "sword_single", "price": 40 }
      ]
    }
  ]
}
```

| 字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `columns[].id` | string | 是 | `weapons` / `items`，唯一 |
| `columns[].titleKey` | string | 是 | `ui.json` 文案键 |
| `columns[].refresh.baseCost` | integer | 是 | 首次刷新价格，≥ 0 |
| `columns[].refresh.costStep` | integer | 是 | 每次刷新的涨价幅度，≥ 0 |
| `columns[].slotCount` | integer | 池模式必填 | 货架格数，≥ 1 |
| `columns[].pool` | ShopOffer[] | 条件 | 动态道具池，与 `offers` 二选一 |
| `columns[].offers` | ShopOffer[] | 条件 | 固定货架，与 `pool` 二选一 |
| `offers[].id` | string | 是 | 全局唯一商品 id |
| `offers[].kind` | string | 是 | `weapon` / `item` / `enhance` / `skillPoint` / `upgradeSkill` / `respec` / `maxRage` / `refreshVoucher`；`upgradeSkill` 购买后获得 1 本秘传书并打开技能树，指定已解锁且未满级的技能升至满级 |
| `offers[].price` | integer | 是 | 金币价格，≥ 0 |
| `offers[].limit` | integer | 池模式必填 | 单次商店会话内的限购次数，≥ 1 |
| `offers[].name` / `.category` / `.effect` | string | 池模式必填 | 展示名、类别与效果文案 |
| `offers[].weaponId` / `.itemId` | string | 条件 | 分别对应 `weapon` / `item` |
| `offers[].mode` | string | 条件 | 仅 `item`：`inventory` 入背包 / `immediate` 购买即生效 / `bar` 进入顶部道具栏 |
| `offers[].enhanceCategory` / `.amount` | string / integer | 条件 | 仅 `enhance`；`skillPoint` / `maxRage` 也使用 `amount`，均要求 ≥ 1 |
| `offers[].refundRate` | number | 条件 | 仅 `respec`，取值 `(0, 1]`，按已花点数返还的比例 |
| `offers[].count` | integer | 条件 | 仅 `refreshVoucher`，≥ 1，免费刷新次数 |
| `offers[].shopIcon` | string | 否 | 商品卡图标，必须位于 `assets/icons/` 下的相对路径（如 `assets/icons/shop/offer_michuan.png`）；缺失时按 `kind` 兜底，仍无图标则只显示文字 |

**`items.json` 条目（药品 / 战斗消耗道具）**

| 字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `id` / `name` | string | 是 | 唯一 id 与显示名 |
| `icon` | string | 是 | 战斗界面与 HUD 道具栏使用的图标，必须位于 `assets/icons/` 下的相对路径（如 `assets/icons/items/item_ration.png`） |
| `inventoryIcon` | string | 是 | 背包列表使用的图标，必须位于 `assets/icons/` 下的相对路径（如 `assets/icons/inventory/inv_item_ration.png`） |
| `shopIcon` | string | 是 | 商店商品卡使用的图标，必须位于 `assets/icons/` 下的相对路径（如 `assets/icons/shop/offer_item_ration.png`） |
| `heal` | number | 是 | 使用时回复气血，0 表示不回血 |
| `enemyRageCut` | number | 否 | 顶部道具栏使用时立刻削减当前目标敌人杀气，默认 0 |
| `desc` | string | 否 | 道具效果说明；无 `heal` / `enemyRageCut` 等结构化数值时由 HUD 悬停与菜单展示 |
| `battleEffects` | ItemBattleEffect[] | 否 | 使用后施加的战斗 Buff / Debuff，默认 `[]` |
| `passive` | boolean | 否 | 被动道具：不可主动使用，不进入药品槽与快捷栏，默认 `false` |
| `reviveOnDeath` | boolean | 否 | 气血归零时自动消耗 1 个并满血复活；持有多个可多次触发，默认 `false` |
| `usesPerBattle` | integer | 是 | 每场使用次数，≥ 1 |
| `initialCount` | integer | 否 | 新开局初始存量，默认 `0` |
| `animDurationMs` | integer | 是 | 使用表现时长，正整数 |

**ItemBattleEffect**（`items.json` 道具战斗效果）

| 字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `kind` | string | 是 | `comboDamage` / `damageTaken` / `bossRageCut` / `enemyDamageTaken` / `rageCostReduction` / `turnStartHeal` / `turnStartBlock` |
| `value` | number | 是 | 修正值；`damageTaken` 为负表示减伤、为正表示增伤；最低 0 的修正由结算层保证 |
| `duration` | `"turn"` \| `"battle"` | 否 | 默认 `turn`；`battle` 表示整场战斗持续，`turn` 在本回合结算后移除 |
| `durationTurns` | integer | 否 | 有限回合数，如 `enemyDamageTaken` 的 3 回合；缺省按 1 回合处理 |

- `comboDamage` 只加成触发连招的那一段攻击；`bossRageCut` 加成玩家每次攻击的削杀气；`enemyDamageTaken` 作用于全体存活敌人。
- `turnStartHeal` / `turnStartBlock` 在每个回合开始时结算；被动复活由 `reviveOnDeath` 道具在气血归零时直接触发，不落 Buff。
- 运行时落在 `battleState.buffs.player[]` / `battleState.buffs.boss[]`，元素为 `{ itemId, name, description, kind, value, remainingTurns }`；`remainingTurns = null` 表示整场持续。

**ShopSession**（运行时，离开商店后保留，选择下一个节点时丢弃）

| 字段 | 类型 | 说明 |
|---|---|---|
| `refreshCounts` | object | `columnId → 已刷新次数` |
| `purchaseCounts` | object | `"columnId::offerId" → 已购次数` |
| `slots` | object | `columnId → 当前货架 offerId 列表` |
| `freeRefresh` | object | `columnId → 剩余免费刷新次数` |

`getShopSnapshot()` 输出：

| 字段 | 类型 | 说明 |
|---|---|---|
| `gold` | integer | 当前金币 |
| `itemBar` | (string \| null)[] | 当前道具栏槽位快照 |
| `itemBarTotal` / `itemBarUsed` / `itemBarFree` | integer | 道具栏总格 / 已占用 / 空闲格数，每次取快照实时计算 |
| `columns[].id` / `.titleKey` | string | 栏位信息 |
| `columns[].refreshCount` / `.refreshCost` | integer | 已刷新次数与当前刷新价 |
| `columns[].offers[]` | object | 商品模板字段 + `limit` / `remaining` / `purchased` + `owned`（仅武器） |

运行时接口：

- `buyShopOffer(columnId, offerId)` → `{ ok, reason?, snapshot? }`；`reason` 为 `soldOut / owned / noTarget / barFull / gold`，未知商品直接抛错。
- `refreshShopColumn(columnId)` → `{ ok, reason?, snapshot? }`；`reason` 为 `gold`，未知栏位直接抛错。

约束：

- 刷新价格 = `baseCost + costStep × refreshCount`，由 meta 计算，UI 只显示。
- 各栏刷新互不影响；刷新后该栏 `purchased` 全部重置。
- 每件商品按 `limit` 限购（缺省 1 次）；已拥有的武器置灰。
- 刷新次数与购买记录不写入存档。

### 9.5 `skills.json`

```json
{
  "schemaVersion": 2,
  "skills": [
    {
      "id": "skill_root",
      "name": "内息根基",
      "branch": "root",
      "tier": 0,
      "maxLevel": 1,
      "costPerLevel": 0,
      "row": 0,
      "col": 2,
      "prerequisiteIds": [],
      "levels": ["武学之始，点亮后开启红 / 青 / 白 / 金四条分支。"]
    }
  ]
}
```

| 字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `skills[].id` | string | 是 | 唯一 |
| `skills[].name` | string | 是 | 显示名称 |
| `skills[].branch` | string | 是 | `root` / `red` / `cyan` / `white` / `gold` / `purple` |
| `skills[].tier` | integer | 是 | 0 ~ 5，根节点为 0，分支内从 1 递增 |
| `skills[].maxLevel` | integer | 是 | 1 ~ 3；根节点为 1，其余为 3 |
| `skills[].costPerLevel` | integer | 是 | 每升 1 级的技能点消耗；根节点为 0，其余 ≥ 1 |
| `skills[].row` / `.col` | integer | 是 | 树形布局坐标，≥ 0 |
| `skills[].prerequisiteIds` | string[] | 是 | 前置技能 id；前置达到 1 级（已点亮）即可升级，不要求前置满级 |
| `skills[].levels` | string[] | 是 | 每级一条效果文案，长度等于 `maxLevel` |

约束：

- 有且仅有 1 个 `branch = root` 的根节点：无前置、`maxLevel = 1`、`costPerLevel = 0`。
- 红 / 青 / 白 / 金各 5 个技能：T1 前置 `skill_root`，T2–T5 前置同一分支的上一阶。
- 紫色 5 个技能全部无前置，可任意顺序升级。
- 前置引用必须存在且无环，校验器会输出环路径。
- 技能效果本期仅做展示与预留，数值结算由战斗层后续接入。

运行时接口：

- `getSkillTreeSnapshot()` → `{ points, skillLevels, tomes, skills }`。
- `upgradeSkill(skillId)` → `{ ok, reason?, missing?, snapshot? }`，成功时扣 1 级消耗并存档；`reason` 为 `max / locked / points`，未知 id 直接抛错。
- `useSkillTome(skillId)` → `{ ok, reason?, snapshot? }`，消耗 1 本秘传书把已解锁（等级 > 0）且未满级的技能直接升到满级；`reason` 为 `none / unknown / locked / max`。

### 9.6 `upgrades.json.enhancement`

```json
{
  "schemaVersion": 1,
  "enhancement": {
    "maxLevel": 30,
    "categories": [
      { "id": "normalWeapon", "labelKey": "hud.enhance.normal", "initialCount": 3 },
      { "id": "specialWeapon", "labelKey": "hud.enhance.special", "initialCount": 2 }
    ]
  }
}
```

| 字段 | 类型 | 说明 |
|---|---|---|
| `enhancement.maxLevel` | integer | 单件装备强化上限 |
| `categories[].id` | string | `normalWeapon` / `specialWeapon`，唯一；药品升级本期不做 |
| `categories[].labelKey` | string | `ui.json` 文案键 |
| `categories[].initialCount` | integer | 新开局每类强化次数 |

- 强化次数写入 `runState.enhanceCounts[category]`，等级写入 `runState.enhanceLevels[equipmentId]`。
- `enhanceWeapon(weaponId)` → `{ ok, reason?, snapshot? }`；`reason` 为 `unknown / notOwned / max / count`，成功时返回最新 `InventorySnapshot`。
- 每强化 1 级消耗 1 次对应类别次数，单件不超过 `maxLevel`。
- 战斗中禁止强化与换装，UI 依据 `InventorySnapshot.inBattle` 置灰。
- 武器异变 / 升级树本期不做，`upgrades.json` 仅保留 `enhancement` 段，不含升级树。

### 9.7 快照契约

**HudSnapshot**（`RunController.getHudSnapshot()`）

| 字段 | 类型 | 说明 |
|---|---|---|
| `floor` | integer | 当前楼层 |
| `hp` / `maxHp` | number | 当前血量与上限 |
| `maxRage` | number | 杀气上限，战斗外按满条渲染 |
| `rage` | number | 当前杀气；战斗外等于 `maxRage`，战斗内由 `BattleScene` 覆写为实时值 |
| `gold` | integer | 金币 |
| `skillPoints` | integer | 可用技能点 |
| `enhanceCounts` | object | 两类（普通武器 / 特殊武器）剩余强化次数 |
| `itemBar` | (string \| null)[] | 顶部道具栏，长度等于 `battle.config.json.itemBar.slotCount` |
| `itemBarUsable` | boolean | 由 `SceneContext` 注入：当前是否可点用道具栏（战斗中仅排布阶段） |

**StatsSnapshot**（`RunController.getStatsSnapshot()`）

| 字段 | 类型 | 说明 |
|---|---|---|
| `maxHp` / `maxRage` | number | 上限汇总 |
| `attackPower` | number | 已装备武器普攻伤害之和，`round1` |
| `gold` / `skillPoints` | integer | 直接透传 |

**InventorySnapshot**（`RunController.getInventorySnapshot()`）

| 字段 | 类型 | 说明 |
|---|---|---|
| `equipment.normalWeapons` / `.specialWeapons` | string[] | 两把普通 / 两把特殊武器 |
| `weapons[]` | object | `id / name / category / attacks / combos / enhanceLevel`；`combos` 为 `{ name, pattern }[]`，供武器表展示连招 |
| `items[]` | object | `id / name / heal / usesPerBattle / remaining / equipped` |
| `equippedItemIds` | (string \| null)[] | 药品槽装备表，长度等于 `panel.itemGroup` 槽数 |
| `enhanceCounts` | object | 两类（普通武器 / 特殊武器）剩余次数 |
| `enhanceMax` | integer | 强化等级上限 |
| `gold` | integer | 金币 |
| `stats` | StatsSnapshot | 综合属性 |

- `SceneContext.getInventorySnapshot()` 额外注入 `inBattle`；战斗中 `inBattle = true`，修改类操作置灰。
- 背包为全局唯一浮层，数值只读快照。

**MapSnapshot**（`RunController.getMapSnapshot()`）

| 字段 | 类型 | 说明 |
|---|---|---|
| `floor` / `seed` | integer | 楼层与本层种子 |
| `rows` | string[][] | 节点 id 网格 |
| `nodes` | MapNode[] | 节点平铺列表 |
| `currentNodeId` | string \| null | 当前所在节点 |
| `completedNodeIds` | string[] | 已完成节点 |

**其他快照**：`getEventSnapshot` / `getChestSnapshot` / `getShopSnapshot` / `getSkillTreeSnapshot` 见 9.2 ~ 9.5。

### 9.8 存档 `SaveRecord`

`SaveManager` 使用 IndexedDB 单存档位，原子 `put` 整条记录：

| 字段 | 类型 | 说明 |
|---|---|---|
| `saveVersion` | integer | 存档结构版本，读取时迁移 |
| `schemaVersion` | integer | 与配置契约对应 |
| `savedAt` | integer | 写入时间戳 |
| `seed` / `floor` / `floorSeed` | integer | 本局种子、楼层、本层种子 |
| `nodeId` | string \| null | 当前节点 |
| `lastScene` | `'home' \| 'map' \| 'battle'` | 刷新前所在场景；启动时据此恢复页面，缺失或非法时按 `home` 处理 |
| `player` | object | `RunState.toSavedData()` 输出（hp / maxHp / 武器 / 药品 / 金币 / 技能点 / 强化 等） |
| `map` | MapGraph | 当前层地图，必填；缺失时 `SaveManager.migrate` 拒绝读取 |

- 节点完成、战斗写回、事件 / 宝箱 / 商店 / 技能树 / 强化结算后立即写档。
- 每次场景切换写入 `lastScene`：刷新后 `map` 直接回到路线图，`battle` 重打当前节点（战斗内部状态不落盘），`home` 停留首页。
- 失败或主动放弃调用 `clear()` 删除存档；商店会话与开箱记录不写入。
- `saveVersion` 高于客户端支持版本时拒绝读取；`main.js` 捕获后 `console.warn` 并按无存档启动，不覆盖原存档。

### 9.9 `tutorial.json`（新手教程）

```json
{
  "schemaVersion": 1,
  "tutorials": [
    {
      "id": "tutorial_v1",
      "enabled": true,
      "version": 1,
      "entry": {
        "promptOnNewRun": true,
        "titleKey": "tutorial.entry.title",
        "yesKey": "tutorial.entry.yes",
        "noKey": "tutorial.entry.no"
      },
      "map": {
        "floor": 0,
        "seed": 0,
        "rows": [["t0_0"], ["t1_0"], ["t2_0"], ["t3_0"]],
        "nodes": [
          { "id": "t0_0", "row": 0, "col": 0, "type": "event", "nextIds": ["t1_0"] },
          { "id": "t1_0", "row": 1, "col": 0, "type": "chest", "nextIds": ["t2_0"] },
          { "id": "t2_0", "row": 2, "col": 0, "type": "shop", "nextIds": ["t3_0"] },
          { "id": "t3_0", "row": 3, "col": 0, "type": "battle", "nextIds": [], "enemies": 1, "bossId": "tutorial_dummy" }
        ],
        "completedNodeIds": []
      },
      "startEventId": "tutorial_intro",
      "battleNodeId": "t3_0",
      "shopPrices": { "price": 0, "refreshCost": 0 },
      "steps": []
    }
  ]
}
```

| 字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `tutorials` | Tutorial[] | 是 | 当前版本恰好 1 个教程，且 `enabled = true` |
| `tutorials[].id` | string | 是 | 如 `tutorial_v1` |
| `tutorials[].enabled` | boolean | 是 | 总开关；关闭后「踏入江湖」不弹询问窗 |
| `tutorials[].version` | integer | 是 | 教程版本；大于本地记录时允许重新触发 |
| `entry.promptOnNewRun` | boolean | 是 | 点击「踏入江湖」时是否弹窗询问 |
| `entry.titleKey` / `yesKey` / `noKey` | string | 是 | 入口弹窗文案键，位于 `ui.json.texts` |
| `map` | MapGraph | 是 | 固定路线图，结构必须与 `MapGenerator` 输出一致（`floor / seed / rows / nodes / completedNodeIds`），不走随机生成 |
| `map.nodes[].bossId` | string? | 否 | 仅教程固定图使用：指定该战斗节点进入的敌人；随机地图不预置该字段，由 `MapGenerator` 抽取 |
| `startEventId` | string | 是 | 起点事件节点使用的事件 id，必须存在于 `events.json` 且选项恰 3 个 |
| `battleNodeId` | string | 是 | 教学战斗节点 id，必须存在于 `map.nodes`、`type = battle` 且配置 `bossId` |
| `shopPrices` | `{ price, refreshCost }`? | 否 | 教程商店独立价格：`tutorialSession` 内商品与刷新一律按此报价，与 `shop.json` 正式价格解耦；`price` 为 ≥ 0 的数字，`refreshCost` 为 ≥ 0 的整数 |
| `steps` | TutorialStep[] | 是 | 步骤脚本，按数组顺序推进 |

**TutorialStep**

| 字段 | 类型 | 说明 |
|---|---|---|
| `id` | string | 步骤 id，教程内唯一 |
| `scene` | `"map"` \| `"battle"` | 该步骤所处场景 |
| `targets` | string[] | 高亮目标名（可多目标合并挖孔）；收尾步骤可为 `[]`；只允许设计文档 §7 白名单（与 `Validator` 的 `TUTORIAL_TARGET_NAMES` 一致）：`home.startButton`、`hud.*`、`map.nodeArea`、`map.node.start`、`map.node.<固定图节点id>`、`event.panel / choices / close / leave`、`chest.panel / open / take / close`、`shop.panel / buy / close`、`inventory.panel / list / equipment / detail / combo / stats / close`、`settings.panel / close`、`skills.panel / close`、`battle.playerCard / playerBars / playerBuffs / playerSequence / intent / enemyCard / enemyRage / badges / panel`、`battle.key.<面板键位>`、`battle.switch / defend / undo / submit`、`battle.combo` |
| `textKey` | string | 气泡文案键，必须存在于 `ui.json.texts` |
| `placement` | `"top"` \| `"bottom"` \| `"left"` \| `"right"` \| `"center"` | 气泡相对目标的方位；`center` 用于居中弹窗步骤 |
| `allowTargetClick` | boolean | 是否只放行目标点击（需要玩家操作的步骤为 `true`） |
| `advanceOn` | `{ event }` | 推进事件；事件名限于设计文档 §8 事件契约（与 `src/tutorial/tutorialEvents.js` 一致）：`tutorial.started / next / skip / finished`、`scene.entered`、`event.opened / resolved / closed`、`chest.entered / opened / closed`、`shop.entered / bought / closed`、`inventory.opened / closed`、`settings.opened / closed`、`skills.opened / closed`、`battle.entered / commandAdded / switchResolved / turnStarted / settlementCompleted` |

约束：

- 教程使用临时会话，不写入 `SaveRecord`；进度仅记 `localStorage`（UI 偏好范畴）。
- 教学敌人 `tutorial_dummy` 标记 `tutorialOnly = true`，不进随机小兵池，血量严格低于其它全部小兵。
- 教程步骤结构可增删，运行代码不得写死步骤 id；文案全部落 `ui.json`。

## 10. 版本策略

| 变更类型 | 处理 |
|---|---|
| 新增可选字段 | 保持 `schemaVersion`，更新本文件 |
| 新增必填字段 / 改语义 | `schemaVersion + 1`，配置同步迁移 |
| 删除或重命名字段 | `schemaVersion + 1`，写迁移函数 |
| 仅数值调整 | 不动版本，只改 `config/` |
| 运行时结构变更 | 同时提升 `saveVersion`，避免旧存档解析错误 |
