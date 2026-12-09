# PRISM S5.1 · 资源预算与性能优化 · R01

执行日期：2026-12-09（Asia/Shanghai）。执行者：Codex 桌面本地代理，通过终端及连接器执行；Notion Agent 关联使用现有 Codex CLI 档案。

任务：[S5.1 · 资源预算与性能优化](https://app.notion.com/p/43198a4c29e681cd8a88ef09c4f743e7)。执行结论：**PASS（约定自动化范围）；S5.1 待人工验收**。已定位并修复Creator Web编译导致的缓存纹理释放遗漏，并完成最终版本重跑；保留首次交互长帧风险，不宣称已消除所有内存风险或实现帧率提升。

## 1. 基线、授权及实际改动

开工前本地分支 `master`、HEAD 与远端 `origin/master` 均为 `34a855dbaa845f34e078780ba66773a5e56cd104`，与任务指定代码基线一致。已有未跟踪的 `deliverables/` 和 `docs/reports/PRISM-S4.3-report.md` 保留，不覆盖、不纳入本轮提交。原参考工程只读，其原有未跟踪环境报告未修改。

已读取 AGENTS、Notion 全局/任务/报告/数据库规范、项目基线、组件 API、自定义文档及资源管理代码。按已批准任务将 Notion Task 转为进行中，在正式测量前修正 ROADMAP 中 S4.2 / S4.3 过期状态；AGENTS 没有过期阶段状态，不作改写。

主要变更：

- `assets/scripts/demo/OpeningHostDemoController.ts`：宿主演示初始化不再无条件传 `audioEnabled:true`，改为尊重显式 presentation.audio.enabled；纠正 Minimal 被演示台重新开启音频的问题。Default 仍为 true。未改变生产组件 API、配置契约、视觉、交互或资源所有权。
- `assets/scripts/core/card/CardTextureCache.ts`：最终清理改用Array.from加显式遍历，修复Web产物错误展开迭代器导致的纹理释放遗漏；补充当前/retired条目全释放及幂等核心回归，并在实际Web审计检查纹理destroy次数与分配回落。
- `tests/performance/`：复用 S4.2 的 Node/CDP 辅助逻辑，新增可复现三配置基准、真实拖动长测、资源/生命周期审计、首触诊断、堆观测与汇总脚本。无运行时监控框架或新增依赖。
- `docs/performance/README.md`、`RESOURCE-BUDGET.md`、`data/`：方法、环境、预算、原始帧与资源数据、日志、失败试跑及诊断聚合。
- `docs/COMPONENT_CUSTOMIZATION.md`：按实现和运行时尺寸纠正卡包印刷 1024×1484、卡背 1024×1434，未修改纹理资源。
- `docs/porting/ROADMAP.md`：同步已确认验收状态及 S5.1 边界。

实施了一处有实测依据的生产资源释放修复，没有改动Mesh、Shader、材质、默认视觉或公开API。首触长帧尚未定位到生产代码内部的明确原因，因此不编造帧率优化收益。音频一行修改是测试台配置修复，不作为“游戏提速”对照。

## 2. 环境、口径及历史对照

Windows 11 10.0.26300，i5-12400F（6C/12T），约 31.85 GiB 可见物理内存，GTX 1060 6GB / 驱动 32.0.15.6094；Creator 3.8.8、Node 26.13.0、Headless Chrome 159。浏览器 WebGL 报告 ANGLE NVIDIA D3D11，未使用软件光栅。机器清单见 `docs/performance/data/environment.json`。

Desktop CSS 1320×1120 / DPR1 / drawing buffer 1280×960；Mobile CSS 390×844 / DPR2 / drawing buffer 780×1688。两者均运行于该开发机；Mobile 是模拟移动视口，不是物理手机性能。

同五卡/variants、主题 ID、流程，三配置各三次完整开包；sealed 1.5s、tear/eject/spread 3.2s、completed 1.5s。RAF 原始相邻帧时，P95 为 floor((n−1)×0.95)。CPU 为现有组件 update 墙钟耗时；Draw Calls 为设备级（含宿主和 UI）。详细边界见性能方法文件。

S4.2 历史报告同桌面视口约 60 FPS，Default/Custom/Minimal 完成态 Draw Calls 72/71/66；其采样仅 400–450ms，Custom 牌组和音频覆盖条件不同。本次 Custom 为同一内置五卡搭配 Verdant 配置，因此约72次Draw Calls。不能将历史差异认定为提速或回退。本轮优化对照采用相同脚本、机器、牌组与5次销毁重建，比较修复前后的实际纹理释放及GFX账面增长。

## 3. 当前版本帧时基线

三次采样合并，完整分布及每次结果见 `data/summary.json` 与 `desktop.json / mobile.json`。表中 Draw Calls 为采样均值。

| 环境 | 配置 | 完成态 FPS | 完成态帧时 P95 ms | 完成态 CPU P95 ms | 完成态 Draw Calls | 动画窗口 FPS | 动画 CPU P95 ms | 动画最大帧 ms |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Desktop | Default | 60.00 | 16.80 | 0.70 | 72.07 | 57.72 | 8.80 | 283.30 |
| Desktop | Custom | 60.00 | 16.80 | 0.60 | 72.03 | 60.00 | 8.60 | 17.00 |
| Desktop | Minimal | 60.00 | 16.80 | 0.40 | 66.00 | 60.00 | 7.70 | 17.00 |
| Mobile 模拟 | Default | 60.00 | 16.80 | 0.60 | 72.05 | 58.02 | 8.10 | 266.70 |
| Mobile 模拟 | Custom | 60.00 | 16.80 | 0.60 | 72.02 | 60.00 | 8.30 | 17.00 |
| Mobile 模拟 | Minimal | 60.00 | 16.80 | 0.60 | 66.00 | 60.00 | 7.90 | 17.10 |

sealed各配置约60 FPS、51 Draw Calls；所有完成态没有>50ms长帧。Default动画窗口存在>50ms长帧，最大值仍发生在首次交互，未从基线中剔除。不能只用P95或60FPS掩盖首次交互停顿。修复前相同流程见pre-fix-summary.json：完成态均约60 FPS，Default动画最大帧Desktop266.7ms/Mobile266.6ms；本次释放修复没有消除此现象，不宣称帧率提升。

独立首触 A/B（`cold-probe.json`）：音频开启最大帧 266.6ms，解锁最大 18.7ms，组件 update 最大 19.6ms；音频关闭仍有最大帧 300ms。插桩未记录超过 5ms 的同步 compileShader/linkProgram/drawElements/drawArrays/bufferSubData/texImage2D 调用。此结果排除“仅由音频解锁解释全部停顿”的推断，**未确定根因**；不是 GPU 帧时测量，也不证明 Shader 无影响。保持默认表现，未贸然增加预热、改写生命周期或降低视觉质量。

## 4. 资源预算和稳定性

### 4.1 已定位并修复的生产缺陷

初次审计只检查cache计数、Asset有效标志及Mesh/Material，得到的旧`AUDIT_S51_OK`并不足以证明全部释放。追加GFX分配回落及生成纹理生命周期跟踪后，发现重复销毁/重建存在持续纹理增长，已保存原始失败现象于`pre-fix-resource-audit.json`。这项缺陷不能用“宿主缓存”或JS堆编译元数据解释。

根因：原`clearAll`的`[...map.values(), ...set.values()]`在本工程Creator 3.8.8 Web产物中变成`[].concat(map.values(), set.values())`。循环拿到两个迭代器对象，`entry.value`为空，isValid检查跳过所有缓存纹理销毁；同时容器和计数已清零，掩盖泄漏。Node直接执行TS时没有该降级，因此原单测不能发现。构建前后实际片段见`compiler-iterator-regression.json`。

修复使用`Array.from(this.entries.values())`和显式retired遍历，在clear容器后逐项销毁；保持原有最终清理及所有权契约。没有扩大scope、销毁宿主资源或改变玩法。新增核心断言覆盖当前/retired同key条目全释放及幂等，实际Web审计加上缓存纹理destroy一次和释放后分配不持续增长的检查。

同机器、同脚本、同五次销毁/重建对照（GFX设备账面textureSize，单位bytes，不是真实显存）：

| 轮次 | 修复前销毁后 | 修复后销毁后 |
| --- | --- | --- |
| 1 | 288,557,932 | 11,606,892 |
| 2 | 302,406,028 | 11,606,412 |
| 3 | 316,252,924 | 11,604,732 |
| 4 | 330,101,416 | 11,604,732 |
| 5 | 343,949,516 | 11,604,172 |

修复前后读数前缀包含此前同脚本的配置切换历史，因此不把第1行差值等同一个组件独占显存；**关键对照是重复重建的斜率：从约13.2 MiB/轮变为无持续增长（末值比首值低2720 bytes）**。最终累计110份缓存纹理均明确destroy且各一次，宿主纹理引用、77/77网格材质及scope清零保持不变。修复后的严格审计才作为完整释放PASS依据。

### 4.2 预算与连续运行证据

完整预算及源代码定位见 `RESOURCE-BUDGET.md`。已知 view 纹理格式通过 `getPixelFormat()` 实测为 35（RGBA8888），尺寸清单有运行时证据。`estimatedBytes` 是基础层尺寸×4估算，不是真实显存；GFX memoryStatus 同样为引擎设备级分配账面值。

- 三配置 Desktop 各 **77 Mesh / 77 Material**（整个组件渲染子树，含隐藏渲染器，不含 UI 内部批处理），五卡 summary 为 25/25；Minimal 仍保留预分配资源，主要降低活跃效果及绘制。
- 卡包正背各 1024×1484；卡面/铭牌/卡背 1024×1434；角色层 512×512；具体数量与纹理 mipmap 数组记录见 `resource-audit.json`。
- 七个 print cache 桶分别 soft limit=48，活跃引用不可驱逐；这个规则不是全组件 48 条，也不是硬显存上限。数学包络约 950.8125 MiB，不等于实际使用，不在本阶段凭理论值更改已验收规则。
- 修复前初始50轮：节点保持172；缓存预热后固定36条、基础层估算118,333,440 bytes（112.85 MiB），lease总数25，provider始终11 Effect / 6 Texture、inflight=0。音频peak=17（既有上限48），退出activeVoiceCount=0、droppedVoiceCount=0、每实例Context数不超1。这些计数稳定没有覆盖最终scope清理缺陷。
- 50 轮 GC 后近似 JS 堆从40.20升至41.15 MiB。第21/40轮诊断快照编译代码 self bytes 增172,380、普通 object self bytes降2,896；仅为类别聚合，不作无泄漏证明。因仍有持续小幅上升，按任务条件扩展新的100轮连续长测，并补充CDP堆/监听观测。
- 资源释放审计5次：scope最终0、七桶全部0；自有包纹理销毁；18个宿主原纹理有效且refCount不变；重建77/77计数一致。空实例间DOM Nodes=132、JSEventListeners=35、Documents=1。默认独立provider借用17个资产均refCount从2归还为1，借用表和inflight清零。

修复前100轮扩展结果：**VERIFY_S51_OK，退出0**，`pre-fix-desktop-extended.json`及历史`desktop-extended-run.log`。这100轮在一个新实例连续完成，未把首轮50次累加凑数。缓存预热后36条、25 leases、172个Cocos节点、provider 11/6与inflight=0保持不变；音频peak=17、每次退出0声部且无掉声。GFX账面buffer为43,747,984 bytes，预热后texture为167,064,012–167,071,164 bytes的窄幅波动。与首轮50的GFX总值不同，前置配置重建历史及上述清理泄漏会影响初始存量；不能把该差值视为优化对照。

修复前100轮近似JS堆37.94→40.92 MiB；CDP在第7至97轮观测usedSize 26,384,444→27,999,000 bytes，backingStorageSize 14,824,862→14,824,744 bytes；DOM Nodes=183、Listeners=35、Documents=1保持一致（DOM节点不是上文Cocos节点）。第79/95轮堆快照：compiled code self bytes增60,376，普通object self bytes减5,608、数量减202，array self bytes减7,660，browser native self bytes增15,325。后段小幅增长有编译代码/浏览器类别证据，不能据此证明整个组件无泄漏；后续GFX重建审计确实发现并修复了scope清理缺陷。完整类别聚合与CDP连续记录归档，原始大型heapsnapshot只存本地，不将所有JS增长强行归为编译器。

最终修复版本：`desktop.json`的100次连续开包与后续5类生命周期、`mobile.json`三配置各3次完整触摸流程与5类生命周期均为**PASS / VERIFY_S51_OK**，脚本退出0。预热后36条缓存、25 leases、172个Cocos节点及11/6 provider借用稳定；纹理账面范围153,216,024–153,222,588 bytes（约6.6KB波动），GFX buffer为43,747,984 bytes。近似JS堆40.23→41.20 MiB，后段有回落（第96轮43,539,321 bytes→第97轮43,187,098 bytes），不把该值当作真实显存或整个进程内存。100轮每次关闭都通过输入、捕获、声部、scope及缓存桶断言。最终性能数据包含实际源码sourceHashes，构建指纹另存tested-build-manifest.json。

## 5. 回归、构建与失败记录

- 核心回归：38/38 PASS，0失败，`core-tests.log`，退出0；未为一行可逆测试台修正创建镜像实现测试。
- Web Desktop / Web Mobile 的 OpeningHostDemo 构建均退出36；完整stdout/stderr及退出文件归档。编辑器并行打开造成project.log占用、磁盘/GPU缓存和Runtime Bridge统计警告，构建仍记录Finished；不把这些日志说成全零错误。
- 双Web真实鼠标/触摸输入各三种配置×三次完整流程，通过revealed=5、settled=5、close归还输入和音频断言。两端各5类生命周期（pause/resume、cancel、disable/enable、播放中dispose、完成后dispose）通过，业务HTTP失败、浏览器console error、page exception均0。
- 查看了双Web三配置共6张本地完成态截图，确认五卡及HUD实际渲染；这不是用户最终人工验收。固定内置五卡套用Verdant框时部分深色卡名字体对比度较低；Minimal禁用音频但默认HUD的“声音开”仍表示mute状态而非audio.enabled。按本任务不改既有视觉/交互规则，保留这两项观察供人工判断；截图可能含品牌字样，仅本地留存。
- 资源审计 `AUDIT_S51_OK`，首触探针真实执行。人工视觉/听感与物理设备体验未由本轮自动化替代。
- 第一次长测脚本调用host模式拒绝的demoFinishTear导致超时；改为真实拖动，失败JSON/log保留于pilot-desktop*。首轮资源审计错误使用未导出的全局MeshRenderer构造器，触发3804；核对3.8.8注册名后重跑，失败留在pilot-resource-audit*。这些是测试脚本缺陷，未修改游戏保护或隐藏失败。
- 本轮未重新构建其他两个旧原型场景；生产代码与资产不变，任务所需两Web宿主产物已执行。额外场景矩阵标记NOT RUN。

## 6. 验收覆盖及未验证项

| 任务验收项 | 本轮状态及依据 |
| --- | --- |
| 三配置可复现基线 | PASS：双Web、同环境牌组、三次原始帧/CPU/Draw Calls；历史条件差异已注明 |
| 资源预算可信 | PASS（所列边界内）：尺寸/格式、cache、Mesh/Material、音频、引用都有来源；真实显存NOT VERIFIED |
| 连续开包与生命周期 | PASS（可观测计数及所测流程）：修复前50+100诊断，修复后100完整连续开包、双Web生命周期、5次严格全释放重建；JS堆非严格持平，证据和边界如上 |
| 优化有证据 | PASS：Web clearAll释放遗漏有编译产物、生成纹理destroy跟踪和同流程5次重建前后对照；不宣称帧率提升，首触长帧仍保留 |
| 回归与双Web构建 | PASS（自动化范围）；最终人工视觉/体验WAITING_USER |
| GitHub及Notion交付 | 本轮资料按报告所在提交归档，Notion摘要保存固定SHA和Relation；人工验收未通过前不标记完成 |

**NOT VERIFIED**：物理iOS/Android性能、浏览器兼容矩阵、真实GPU显存与GPU时间、浏览器进程常驻内存、所有可能牌组/宿主与无限时长资源稳定性。**未解决**：首次交互约267–300ms长帧根因（最终版本Desktop283.3ms/Mobile266.7ms）。没有GPU采样器证据，不将它归因于特定Shader或驱动；不承诺所有设备60FPS。

## 7. 交付和下一步

本报告、性能资料、必要脚本及测试台修正按本任务授权提交至项目仓库；最终提交以本报告所在Git版本为准，Notion摘要记录固定SHA。原有未跟踪用户交付物不混入本轮。提交后只等待S5.1人工验收；S5.2仍未批准执行。

人工验收：**WAITING_USER**。本轮测试结果不等于人工验收。
