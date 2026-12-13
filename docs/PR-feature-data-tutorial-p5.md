# [data] 新手教程：节点演示、战斗讲解与收尾 BOSS 轮播

- 分支：`feature/data-tutorial-p5` → `main`
- 提交：`feat(tutorial): 新增完整新手教程（节点演示、战斗讲解与收尾BOSS轮播）`
- 建议合并方式：Squash Merge

## 1. 改动范围

新增一套数据驱动的完整新手教程（48 步），覆盖 HUD、背包、技能树、设置、事件 / 宝箱 / 商店节点、战斗信息区、操作区与结算，并在收尾弹窗内轮播各层 BOSS 待机 GIF。

**新增**

| 文件 | 说明 |
|---|---|
| `config/tutorial.json` | 教程总契约：入口、固定 MapGraph（t0_0 事件 → t1_0 宝箱 → t2_0 商店 → t3_0 教学战斗）、`startEventId` / `battleNodeId` / `shopPrices`、48 步脚本 |
| `src/tutorial/TutorialManager.js` | 纯逻辑状态机（无 DOM）：`start / resume / notify / skip / skipCurrentStep / finish / getResumePlan` |
| `src/tutorial/tutorialEvents.js` | 教程事件名冻结常量 |
| `src/ui/tutorial/TutorialOverlay.js` | 聚光灯遮罩、高亮框、气泡、入口弹窗、续播 FAB、收尾弹窗 |
| `src/styles/tutorial.css` | 教程视觉样式 |
| `assets/videos/boss_intro.mp4` | 原收尾弹窗视频，已停用（收尾改为各层 BOSS 待机 GIF 轮播，文件保留未引用） |
| `tests/tutorial.test.js` | 教程逻辑测试 14 条 |
| `docs/新手教程-变更清单.md` | 变更台账 |

**主要修改**

- 接入：`src/main.js`、`src/meta/{SceneContext,SceneManager,RunController}.js`、`src/scenes/{HomeScene,MapScene,SceneShell,BattleScene}.js`、`src/scenes/overlays/{EventOverlay,ChestOverlay,ShopOverlay,OverlayManager}.js`
- 目标标记：`src/ui/hud/HudView.js`、`src/ui/map/MapBoardView.js`、`src/ui/modals/{EventModal,InventoryModal,ChestModal,ShopModal}.js`、`src/ui/{ActionPanel,BattleView}.js`、`src/ui/bridge/BattlePresenter.js`
- 数据与校验：`config/{bosses,events,ui}.json`、`src/data/{ConfigLoader,Validator}.js`
- 契约与规则：`SCHEMA.md`、`.trae/rules/{data_rules,collaboration_rules}.md`
- 文档：`docs/新手教程-设计文档.md`（步骤表与验收同步）
- 样式与测试：`src/styles/{hud,map}.css`、`tests/{index.html,config-validation.test.js}`、`index.html`

## 2. 为什么改

- 战斗面板与 HUD 信息密度高，新玩家难以自行理解杀气 / 连招 / 格挡 / 特殊武器次数，也不知道敌人杀气归零会整回合无法行动。
- 宝箱与商店是两步操作（点节点进入浮层后还要开箱 / 购买、再关闭离开），缺少引导时玩家容易在浮层里迷路。
- 教程全程不落盘、不读写正式存档，避免污染玩家进度。

## 3. 用户影响

- 点击「踏入江湖」后可选择是否进入教程；教程使用固定路线图与固定教学敌人，结束后回到首页开始正式对局。
- 教程可随时通过 HUD 常驻「教程」按钮重玩；Esc 与打开浮层会暂停并在关闭后恢复。
- 新增内容：技能树 4 步、宝箱 3 步、商店 3 步、敌人杀气 1 步、设置浮层真实演示 3 步；收尾弹窗轮播各层 BOSS 待机 GIF。
- 教程会话中商店价格由 `tutorial.json` 的 `shopPrices` 覆盖为 0，与正式商店价格解耦。
- 教程会话中战斗失败只中断教程，不清除正式存档。

## 4. 如何验证

- 逻辑测试：浏览器打开 `http://localhost:8090/tests/`（必须带尾斜杠），结果 **92 项 / 通过 92 / 失败 0**。
- 浏览器实测：
  - 首页 → 教程入口 → 固定路线图；HUD 各段聚光灯与文案正确。
  - 背包 6 步（打开 → 装备槽 / 详情 / 连招 / 综合属性 → 关闭）；技能树 4 步（点头像 → 面板 / 技能点 → 关闭）。
  - 设置 3 步：点齿轮真实打开设置浮层 → 讲面板 → 点 X 关闭后继续路线图流程。
  - 事件 3 步；宝箱 3 步（点节点 → 打开宝箱 → 拿走奖励）；商店 3 步（点节点 → 买第一件商品 → 关闭离开），教程内商品价格显示为 0。
  - 教学战斗：信息区（含敌方杀气）/ 操作区 / 出招表讲解，玩家亲自出招完成一次结算。
  - 收尾弹窗轮播各层 BOSS 待机 GIF（标题取 `boss.name`，每 2.4 秒切换），可关闭。
- 启动：`python -m http.server 8090` 后访问 `http://localhost:8090/`。

## 5. 影响接口

| 接口 | 变更 |
|---|---|
| 教程事件契约 | 新增 `settings.*`、`inventory.*`、`chest.*`、`shop.*`、`skills.*`（当前共 25 个事件名） |
| 教程目标白名单 | 新增 `settings.panel` / `settings.close`、`inventory.*`、`skills.panel` / `skills.close`、`chest.panel` / `open` / `take` / `close`、`shop.panel` / `buy` / `close`、`battle.combo`、`battle.enemyRage` |
| `OverlayManager` | 构造新增 `onOpen` 钩子；新增 `setCloseResult(value)` 与 `pendingCloseResult`，`close(undefined)` 按 pending → default 取值 |
| `SceneContext` | 新增 `startTutorialSession()` / `resumeTutorialSession(plan)` / `endTutorialSession()` / `openTutorialEntry()` |
| `RunController` | 新增 `startTutorial()` / `fastForwardTutorialStart()` / `getTutorialBattleParams()` / `endTutorial()` / `tutorialShopPrices()`；`persist()` 受教程会话门控；`resetRun()` 教程守卫 |
| `BattlePresenter` | 构造函数新增可选只读回调 `onCommand(key, command)` |
| `TutorialOverlay` | 构造新增 `bosses`（各层 BOSS 待机 GIF），收尾弹窗改为 GIF 轮播 |
| 配置 | 新增 `config/tutorial.json`（含 `shopPrices`）；`bosses.json` 新增 `tutorialOnly` 与 `tutorial_dummy` |

## 6. 临时数值（待定稿）

- `bosses.json` → `tutorial_dummy.maxHp = 80`、`maxRage = 30`、`maxBlock = 0`，动作「斩击」伤害 2 / 削气 1。
- `events.json` → `tutorial_intro` 的 `hp +5` 等效果数值。
- `tutorial.json` → `shopPrices` 的 `price = 0` / `refreshCost = 0`（仅教程会话生效）。

> 以上仅保证教程可一次结算完成，最终平衡数值待定稿；不改变任何现有战斗规则与正式局数值。

## 7. 截图

UI 相关，建议补充：教程气泡 + 聚光灯、设置浮层演示、宝箱 / 商店节点演示、收尾 BOSS 轮播。
