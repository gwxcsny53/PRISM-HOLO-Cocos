# PRISM-S1.1 阶段报告（未完成）

日期：2026-12-03，Asia/Shanghai。状态：BLOCKED；不具备进入 S1.2 或 S2 的条件。未提交、未推送。

## 工程和变更

目标 `F:\proj\PRISM-HOLO-Cocos`，Git `master`，初始 HEAD `0a35a09e75712b0813aac1962d4402195fa59938`，origin 为 `https://github.com/gwxcsny53/PRISM-HOLO-Cocos.git`，开始时工作区干净。`package.json` 为 Creator 3.8.8。原仓库为独立 Git 根 `F:\proj\prism-holo-pack`，`main` HEAD `8b8e151011dc42bc9aa3084f8d5a3b94aef77a40`，origin 为 `https://github.com/gwxcsny53/prism-holo-pack.git`；原仓库开始及结束时均仅有既存未跟踪 `docs/porting/S1.0-ENV-AUDIT-report.md`，`git diff --exit-code` 通过。未执行 fetch，不能证明远端实时状态。

初始 assets 无已保存资产或场景，已有 settings、package.json、tsconfig.json，library/temp 为引擎生成。现有 .gitignore 排除 library、temp、local、build、profiles、node_modules；无源码或 .meta 的普遍忽略。创建 AGENTS.md、三个 porting 文档、tests/core/README.md；创建 scenes、scripts/core、scripts/cocos/bootstrap 目录，Creator 导入时生成目录 meta。仅建当前用途和测试说明，不预建空类、接口及第三方依赖；应用层、ports 等随实际实现创建。尚无可运行核心测试。绝对路径仅在开发文档中出现。

## 验收

| 编号 | 状态 | 证据及未完成 |
|---|---|---|
| A01 | PASS | 实际路径、版本、独立 Git 根和不同 remote 已检查。 |
| A02 | PASS | 根目录 AGENTS.md 已建立。 |
| A03 | BLOCKED | 最小目录和架构说明已建；可独立运行的核心测试入口和实际应用层尚未建立。 |
| A04 | PASS | 三份参考文档建立，规则定位原源码；内容仍应在后续实现中逐项核对。 |
| A05 | WAITING_USER | 原站已打开并保存部分静态截图；左右撕裂、卷曲脱离、飞牌翻面连续画面、全息动态、桌面视口、听测及真机未完成。 |
| A06 | BLOCKED | 未创建 EnvironmentTest.scene；窗口最小化，自动化无法获取目标编辑器窗口状态，未装配或运行。 |
| A07 | BLOCKED | 场景及按钮尚不存在，未执行交互。 |
| A08 | FAIL | Desktop CLI 退出 34，缺少启动场景；无成功产物或 HTTP 运行。 |
| A09 | FAIL | Mobile CLI 退出 34，缺少启动场景；无成功产物或 HTTP 运行。 |
| A10 | BLOCKED | Creator 导入生成的目录 meta 待加入版本控制；没有场景，无法验证脚本引用、UUID、重新打开和运行错误。忽略规则检查通过，未完成最终 Git 完整性检查。 |

## 实际证据

- 读取原仓库六份 S0 报告及 S1.0；针对关键规则复核 `src/main.js` 和 `src/sound.js`。审计报告的旧工具分工以本次用户决策为准。
- 原站使用 `node server.mjs`，浏览器访问 `http://127.0.0.1:4180/`，实际看到初始包、图鉴 0/12，点击开包后看到卡牌和自动收藏的 Common。静态截图为 `local/reference/initial.png`、`light.png`、`binder.png`、`opened.png`；均为本地忽略文件，包含原品牌，不得推送。截图视口为窄屏浏览器，不等于移动真机验证。未保存动态连续截图，未核验声音或浏览器控制台。
- Creator 路径 `E:\cocos\editor\Creator\3.8.8\CocosCreator.exe`，项目配置版本 3.8.8。执行 `--project F:\proj\PRISM-HOLO-Cocos --build "platform=web-desktop;debug=true"`，退出 34；Desktop 日志还提示 debug 字符串类型不匹配并使用默认值。执行 `--project F:\proj\PRISM-HOLO-Cocos --build "platform=web-mobile"`，退出 34。两者均报告 startScene 未定义或不存在；另有 temp project.log EPERM 和 GPU 缓存错误，需在重新构建时排查。完整 stdout/stderr 在本地忽略的 `local/build-logs/`。没有可运行构建产物，因而没有发布构建 HTTP 地址，不能以原站 HTTP 地址代替。
- `git check-ignore` 确认 local、library、temp、build 忽略。未执行脚本或构建测试通过的声明。

## 待完成与人工事项

1. 恢复目标 Creator 窗口，创建并保存 `assets/scenes/EnvironmentTest.scene`，添加 3D Camera、Cube、光照、Canvas、标题、Rotate/Reset 和计数 Label，编写并挂载交互脚本，核验序列化引用与 meta；运行并逐项测试 0 → 3 → 0 → 1，鼠标与触摸共用逻辑。当前尚无脚本，不能仅按挂载步骤假装已完成。
2. 指定实际启动场景重跑两个官方 CLI 构建，保留命令、完整日志、退出码（36 为官方成功码）、产物目录；用 HTTP 分别启动并检查真实画面、控制台及完整按钮序列。桌面模拟移动不是移动真机。必要时关闭占用该项目日志的编辑器后再诊断 EPERM，不能直接归因。
3. 在原站补采左右方向撕裂、卷曲与脱离、飞出翻面、全息动态的连续图像或视频；补桌面、移动视口和暗亮主题、图鉴，听测音效；真机需用户参与。S2 对应视觉验证开始之前必须先具备对应参考证据。所有含原品牌素材的媒体只保留本地。
4. 检查场景重开、UUID、缺失脚本、构建和控制台；审阅 git diff 与暂存清单，不纳入缓存、构建、凭据、本机配置或参考媒体。完成并验收 S1.1 后才按授权提交推送；本报告不代表已完成。

## 续作记录：2026-12-03

用户恢复窗口后，在 Creator 3.8.8 保存了 `assets/scenes/EnvironmentTest.scene`，由编辑器建立 Main Light、Main Camera、Cube 和根级 Canvas。新增 `assets/scripts/cocos/bootstrap/EnvironmentTest.ts`，计划运行时用 Cocos UI 创建标题、计数与按钮，并生成脚本 meta。该脚本尚未挂载、编译或运行，不能视作 A06/A07 通过；场景保存本身不代表引用和交互验证通过。重启 Creator 重新扫描资源后出现开发者登录提示，等待用户在本机登录或从 Dashboard 重新打开工程。双端构建需要在场景完成后重跑，现有失败记录仍然有效。

## 登录后续作

用户已完成 Creator 登录。重新打开的编辑器显示 EnvironmentTest 场景、Cube、Canvas 和已导入脚本，控制台显示 0 错误。尝试将脚本拖到 Canvas 及使用 Add Component 菜单，但没有观察到组件成功挂载；没有保存或声称运行通过。A06/A07 和双端构建仍待完成。

## 2026-12-03：用户完成场景装配后的双端构建

用户报告已在 Creator 完成界面改动和测试；本次复核实际场景 diff，`EnvironmentTest` 脚本从 Cube 移至 Canvas，Canvas 已引用该脚本。编辑器显示 Canvas、Camera、Cube 和灯光；用户自测的详细过程未由本次代验。

Creator `E:\cocos\editor\Creator\3.8.8\CocosCreator.exe` 构建面板显示 Web Desktop 的 Start Scene 为 `db://assets/scenes/EnvironmentTest.scene`，Included Scenes 包含该场景。CLI 使用场景 meta 的真实 UUID `b25f306c-b4d7-49ef-a0db-56caf5a39e87`：

- `--project F:\proj\PRISM-HOLO-Cocos --build "platform=web-desktop;startScene=b25f306c-b4d7-49ef-a0db-56caf5a39e87"`：日志显示 build task Finished（约 125.6 秒），生成 `build/web-desktop/index.html`；由于启动脚本先结束等待，未捕获实际退出码。完整日志 `local/build-logs/desktop-new.log` 和对应 error 日志。
- 同样参数改为 `platform=web-mobile`：退出码 **36**，日志显示 Finished（约 69.5 秒），生成 `build/web-mobile/index.html`；日志为 `local/build-logs/mobile-new.log` 和对应 error 日志。两者有 runtime-bridge 诊断警告及 Rollup 警告；未将其等同运行错误。
- 本机 Python HTTP 服务绑定 `127.0.0.1:8765`，分别访问 `http://127.0.0.1:8765/web-desktop/` 和 `http://127.0.0.1:8765/web-mobile/`。在桌面浏览器中两份构建均实际显示 Cube、标题、按钮，鼠标操作分别观察到 Count 0 → 3 → 0 → 1，Cube 旋转及恢复；浏览器捕获的 warning/error 均为空。Desktop 页面在当前视口需要滚动才能看全按钮。以上不是触摸或移动真机测试。

本节更新前文历史状态：A06、A07 的桌面鼠标运行通过；A08、A09 的构建产物与桌面浏览器交互通过，桌面退出码未捕获；A10 的场景重新打开、引用及 Git 仍须最终核对。用户报告的编辑器自测与本次独立发布构建检查分开记录。原站动态连续参考、音频听测、移动真机和触摸仍待人工验收；S2 对应视觉验证开始前须补齐参考证据。尚不宣布 S1.1 全部验收通过或具备 S2 条件。

## 最终状态确认（S1.1 验收与 S1.2 跳过）

- **S1.1 最终状态**：PASS（对应验收提交 `df951027750952931cfd006c0ff0fb2a222c1c16`）。前文历史记录中的早期阻塞、CLI 退出码 34 失败及修复过程完整保留；未完成的专项测试（独立可运行核心测试入口、原站动态连续参考、音频听测、移动真机触控等）已明确延后至对应开发阶段（如 S2.1 起已补齐独立核心测试与卡包参考采集）。
- **S1.2（OhMyGame 接入）**：主动跳过（SKIPPED），后续阶段不再依赖该工具。
