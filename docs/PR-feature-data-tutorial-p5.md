# [data] 新手教程：路线奖励、最终 BOSS 讲解与收尾视频

- 分支：`feature/data-tutorial-p5` → `main`
- 提交：`feat(tutorial): 新增完整新手教程（路线奖励、最终Boss讲解与收尾视频）`
- 建议合并方式：Squash Merge

## 1. 改动范围

新增一套数据驱动的完整新手教程（42 步），覆盖 HUD、背包、设置、路线图收益与升层规则、最终 BOSS、战斗信息区、操作区与结算，并在收尾弹窗内嵌最终 BOSS 视频。

**新增**

| 文件 | 说明 |
|---|---|
| `config/tutorial.json` | 教程总契约：入口、固定 MapGraph、`startEventId` / `battleNodeId`、42 步脚本 |
| `src/tutorial/TutorialManager.js` | 纯逻辑状态机（无 DOM）：`start / resume / notify / skip / skipCurrentStep / finish / getResumePlan` |
| `src/tutorial/tutorialEvents.js` | 教程事件名冻结常量 |
| `src/ui/tutorial/TutorialOverlay.js` | 聚光灯遮罩、高亮框、气泡、入口弹窗、续播 FAB、收尾弹窗 |
| `src/styles/tutorial.css` | 教程视觉样式 |
| `assets/videos/boss_intro.mp4` | 收尾弹窗 BOSS 视频（6 秒 720p，静音循环） |
| `tests/tutorial.test.js` | 教程逻辑测试 14 条 |
| `docs/新手教程-变更清单.md` | 变更台账 |

**主要修改**

- 接入：`src/main.js`、`src/meta/SceneContext.js`、`src/meta/SceneManager.js`、`src/scenes/{HomeScene,MapScene,SceneShell,BattleScene}.js`、`src/scenes/overlays/{EventOverlay,OverlayManager}.js`
- 目标标记：`src/ui/hud/HudView.js`、`src/ui/map/MapBoardView.js`、`src/ui/modals/{EventModal,InventoryModal}.js`、`src/ui/{ActionPanel,BattleView}.js`、`src/ui/bridge/BattlePresenter.js`
- 数据与校验：`config/{bosses,events,ui}.json`、`src/data/{ConfigLoader,Validator}.js`
- 契约与规则：`SCHEMA.md`、`.trae/rules/{data_rules,collaboration_rules}.md`
- 文档：`docs/新手教程-设计文档.md`（步骤表与验收同步）
- 样式与测试：`src/styles/{hud,map}.css`、`tests/{index.html,config-validation.test.js}`、`index.html`

## 2. 为什么改

- 战斗面板与 HUD 信息密度高，新玩家难以自行理解杀气 / 连招 / 格挡 / 特殊武器次数。
- 路线图的收益结构（普通战斗只给技能点、金币只来自事件与宝箱、宝箱与商店给大奖励）缺少解释，玩家不知道该如何规划路线。
- 「普通战斗不升层、只有击败层 Boss 才进入下一层」与最终 BOSS 奖励没有任何引导。
- 教程全程不落盘、不读写正式存档，避免污染玩家进度。

## 3. 用户影响

- 点击「踏入江湖」后可选择是否进入教程；教程使用固定路线图与固定教学敌人，结束后回到首页开始正式对局。
- 教程可随时通过 HUD 常驻「教程」按钮重玩；Esc 与打开浮层会暂停并在关闭后恢复。
- 新增内容：路线详解、普通战斗奖励、大奖励节点、升层规则、最终 BOSS 与奖励共 5 步；设置浮层真实演示 2 步；收尾弹窗内嵌 BOSS 视频。
- 教程会话中战斗失败只中断教程，不清除正式存档。

## 4. 如何验证

- 逻辑测试：浏览器打开 `http://localhost:8090/tests/`（必须带尾斜杠），结果 **92 项 / 通过 92 / 失败 0**。
- 浏览器实测：
  - 首页 → 教程入口 → 固定路线图；HUD 各段聚光灯与文案正确。
  - 背包 6 步（打开 → 装备槽 / 详情 / 连招 / 综合属性 → 关闭）。
  - 设置 2 步：点齿轮真实打开设置浮层 → 讲面板 → 点 X 关闭后继续路线图流程。
  - 路线 5 步：路线详解、战斗奖励、节点奖励、升层规则、最终 BOSS。
  - 教学战斗：信息区 / 操作区 / 出招表讲解，玩家亲自出招完成一次结算。
  - 收尾弹窗视频可播放（`readyState = 4`、`duration = 6`、无 error），可跳过。
- 启动：`python -m http.server 8090` 后访问 `http://localhost:8090/`。

## 5. 影响接口

| 接口 | 变更 |
|---|---|
| 教程事件契约 | 新增 `settings.opened` / `settings.closed`、`inventory.opened` / `inventory.closed` |
| 教程目标白名单 | 新增 `settings.panel` / `settings.close`、`inventory.*`、`battle.combo` |
| `OverlayManager` | 构造新增 `onOpen` 钩子；新增 `setCloseResult(value)` 与 `pendingCloseResult`，`close(undefined)` 按 pending → default 取值 |
| `SceneContext` | 新增 `startTutorialSession()` / `resumeTutorialSession(plan)` / `endTutorialSession()` / `openTutorialEntry()` |
| `RunController` | 新增 `startTutorial()` / `fastForwardTutorialStart()` / `getTutorialBattleParams()` / `endTutorial()`；`persist()` 受教程会话门控；`resetRun()` 教程守卫 |
| `BattlePresenter` | 构造函数新增可选只读回调 `onCommand(key, command)` |
| 配置 | 新增 `config/tutorial.json`；`bosses.json` 新增 `tutorialOnly` 与 `tutorial_dummy` |

## 6. 临时数值（待定稿）

- `bosses.json` → `tutorial_dummy.maxHp = 80`、`maxRage = 30`、`maxBlock = 0`，动作「斩击」伤害 2 / 削气 1。
- `events.json` → `tutorial_intro` 的 `hp +5` 等效果数值。

> 以上仅保证教程可一次结算完成，最终平衡数值待定稿；不改变任何现有战斗规则与正式局数值。

## 7. 截图

UI 与视频相关，建议补充：教程气泡 + 聚光灯、设置浮层演示、路线奖励步骤、收尾 BOSS 视频。
