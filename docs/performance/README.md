# S5.1 · Web 性能测量方法

任务来源：[S5.1 · 资源预算与性能优化](https://app.notion.com/p/43198a4c29e681cd8a88ef09c4f743e7)。2026-12-09 批准；以 `master / 34a855dbaa845f34e078780ba66773a5e56cd104` 为源代码基线。本阶段结束等待人工验收，不启动 S5.2。

## 测量环境和运行条件

机器信息见 [environment.json](data/environment.json)，浏览器实际版本、WebGL renderer、视口与 drawing buffer 尺寸见各原始 JSON 的 `environment`。同一台 Windows 开发机，Chrome `--headless=new`，通过 CDP 驱动，WebGL 使用实际报告的 ANGLE 渲染器。保持 Creator 编辑器原有状态，构建、核心测试与基准采样顺序执行，不与另一组性能测试并行。不设置 CPU 或网络节流，不加速游戏时钟，不启用 Reduced Motion。

Desktop：1320×1120 CSS / DPR1（Cocos 默认网页模板下 drawing buffer 为 1280×960）。Mobile：390×844 CSS / DPR2，实际 drawing buffer 记录于原始数据。这是开发机的模拟移动视口，不能代表物理手机。

## 复现

需要 Windows、Node.js（本次 26.13.0，内置 WebSocket）及 Chrome。可用 `PRISM_CHROME_PATH` 指定浏览器；脚本不安装依赖。先使用 Creator 3.8.8 构建 `OpeningHostDemo.scene`，UUID `b38aa465-a0b7-4953-9444-a650f36400b9`，分别输出 `build/web-desktop-host` / `build/web-mobile-host`。原始构建参数及结果见 `data/build-*.log` 与 `*-exit.txt`；本项目 Creator 成功退出码为 36。

```powershell
node tests/performance/measure-s51.mjs desktop 50
node tests/performance/measure-s51.mjs mobile 0
node tests/performance/audit-s51.mjs
node tests/performance/cold-s51.mjs
node tests/performance/summarize-s51.mjs
```

顺序执行；测量脚本共用 localhost 8895 和 CDP 9355。每轮使用独立 Chrome profile，位于被 Git 忽略的 `local/reference/s5.1/`；不会删除用户 profile。截图也仅保留本地，不将可能含原品牌字样的画面公开归档。JSON、文本日志和脚本归档至仓库。

大于1 MiB的JSON归档时采用紧凑序列化，前后canonical value hash一致，测量值未修改；脚本重跑会生成便于调试的缩进版本，数据结构相同。`.gitattributes`仅对该目录生成日志保留原换行并关闭空白格式检查，源码/文档仍执行正常diff检查。

## 固定配置、牌组和采样流程

Default：不传 presentation。Custom：现有 Verdant Artwork 完整主题。Minimal：现有 Minimal 预设。三种配置使用相同五卡 `mochi / voxel / blaze / helios / astral`，variant 按槽顺序 `none / reverse / prism / none / reverse`，固定 `VLT-03` 包装主题 ID，不开启 God Pack。Custom 因保持同一牌组而使用内置卡定义搭配自定义框、卡背、包装和舞台；不是 S4.2 五张 Verdant 自定义卡牌的历史场景。

每种模式重新创建组件一次，在同一实例内重复完整流程三次：真实鼠标/触摸撕裂 → 自然飞出/入轨 → revealAll → 五卡 revealed/settled → 完成后 close。帧采样阶段分别为 sealed 1.5s、tear-eject-spread 3.2s 和 completed 1.5s。active 窗口从发送拖动前开始，到窗口结束为止；revealAll 翻面过渡不属于该窗口。三次保留原始帧，不合并成一次“最好结果”。首轮包括初次 Shader/纹理使用的影响，后两轮为较热缓存；不剔除异常帧。

RAF 相邻时间戳用于帧时分布（排除没有前序时间戳的首回调）；`fps=1000/mean(frameMs)`。P50/P95/P99 使用排序后的 `floor((n-1)*p)`，长帧分别计数 `>33.333ms`、`>50ms`。CPU 从已存在的 `cpuUpdateMs` 字段读取，是上一组件 update 的墙钟耗时，不是整帧 CPU 或 GPU 时间；采样不调用每帧生成复杂诊断快照。Draw Calls 来自设备 `numDrawCalls`，包含宿主及 UI，不能作为组件独占 draw count。

阶段外读取现有 `getDiagnosticSnapshot()` / `demoGetRawState()`、纹理缓存、粒子/Ribbon 和音频遥测。checkpoint 会调用 `HeapProfiler.collectGarbage` 后读取 `performance.memory.usedJSHeapSize`；此为 Chrome JS 堆观测值，GC 会影响实际执行节奏，且不等于浏览器进程内存或 GPU 显存。

## 长测及生命周期

Default 在同一实例执行 50 次真实拖动、飞出、揭晓及关闭。以三组确定性排列交替覆盖普通五卡、重复卡及 God Pack；variants 周期切换，六种包主题循环；原始完整请求由脚本 `request()` 固定。关闭后每轮观察缓存桶、估算字节、引用数、节点数、引擎分配统计、JS 堆、provider 借用资源和音频声部；验证缓存桶不超过现有 soft limit、scope 为 1、宿主输入恢复、指针捕获及音频声部清零。只有无法解释的持续增长或异常才扩展至 100 次。

本次首轮 50 次出现 GC 后 JS 堆持续小幅增长，因此按任务条件另行执行 **100 次同实例连续开包**，不是将不同实例的两组 50 次拼为 100 次。命令为 `node tests/performance/measure-s51.mjs desktop 100 soak-only`，写入 `data/desktop-extended.json`；不重复三配置的帧时基准，原 50 轮证据保留。该浏览器运行期间可另开终端执行 `node tests/performance/observe-heap-s51.mjs`，使用固定表达式和 `Runtime.getHeapUsage` / `Performance.getMetrics` 记录 CDP 堆、backing storage、DOM 节点与监听计数。观测只发生在长测，不与三配置帧时数据混用。

三种配置各完成三次基本流程；双平台分别回归 pause/resume、cancel、disable/enable、播放中 dispose、完成后 dispose。独立资源审计补充 5 次全释放/重建、最终 scope=0 清空缓存、宿主纹理存活及 refCount 不变、默认 Resources provider 对全部借用资产对称 decRef。

## 指标边界

- `getResourceSummary()` 只聚合 CardSpreadView 五张卡及 CardPrintBuilder 共享缓存，未覆盖全组件资源。
- `estimatedBytes` 是代码按尺寸×4 计算的未压缩 RGBA 基础层估算；不是真实显存，不含所有共享纹理、Canvas、ImageAsset、驱动及浏览器开销。
- `device.memoryStatus.textureSize/bufferSize` 是 Cocos GFX 设备级分配计数（引擎源码按格式尺寸增减），不是驱动返回的物理 GPU 占用，也不等于组件独占值。
- 资源审计的 Mesh/Material 来自组件节点子树 MeshRenderer 的唯一 mesh/sharedMaterials，包含未激活渲染器；不包括 UI 内部批处理材质。纹理清单来自已知 view 的有限对象遍历，排除引擎对象图；不是全局所有纹理列表。
- 原生 Performance Profiler 不用于此 Web 测量。真实 GPU 显存、GPU 帧时、进程常驻内存、物理 iOS/Android 性能均为 **NOT VERIFIED**。

## 历史数据及优化对照

S4.2 报告在 Desktop 1320×1120 记录 Default/Custom/Minimal 约 60FPS、16.67ms、72/71/66 Draw Calls，但采样只有约 400–450ms，Custom 牌组、配置及音频覆盖情况与本次不同。历史数据仅作参考，不用于宣称提速。

本次先核对并修正宿主测试台 `audioEnabled:true` 覆盖 Minimal 预设的问题。此项为测试配置修正，生产默认行为不变；不能将其作为生产优化前后对照。

随后追加的销毁/重建GFX账面检查发现每轮约13.2 MiB持续增长。实际Web产物将 `CardTextureCache.clearAll()` 中的 Map/Set 迭代器展开编译成 `[].concat(iterator, iterator)`，使销毁回调收到迭代器而非缓存条目，clearAll仅清掉计数而没有销毁卡面纹理。核心修复采用 `Array.from` 加显式遍历，保持原契约。编译片段见 `compiler-iterator-regression.json`；同环境5次完整释放/重建前后对照见 `pre-fix-resource-audit.json` 与 `resource-audit.json`。后者增加“每个生成缓存纹理明确destroy一次”及释放后GFX纹理账面变化小于1 MiB的回归断言；该容差用于隔离13.2 MiB重复泄漏与少量HUD字形波动，不是产品显存预算。

修复后重新构建双Web并重新执行三配置帧时基准、Desktop100次连续开包及Mobile基本流程/生命周期。`desktop.json / mobile.json / summary.json` 为最终版本；`pre-fix-*` 是修复前历史证据（修复前扩展运行原文件desktop-extended.json最终归档为pre-fix-desktop-extended.json）。原始数据中的sourceHashes记录实际测量的缓存核心/测试台源码哈希，tested-build-manifest记录运行产物哈希。修复针对释放泄漏，不宣称帧率提升；首触长帧仍保留。

首次脚本试跑错误调用了仅 demo 品牌模式允许的 `demoFinishTear()`，宿主模式按现有保护返回 false，使长测第一轮等待超时。`pilot-desktop.json` / `pilot-desktop-run.log` 保留失败记录。正式脚本全部改为真实拖动，不改游戏保护或交互规则。

首轮资源审计使用了在该 Web 全局 cc 上未导出的 MeshRenderer 构造器，触发引擎 3804 并得到无效的零计数。按本机 3.8.8 注册名改为 `getComponentsInChildren('cc.MeshRenderer')` 后重新审计；失败记录保留于 `pilot-resource-audit*`。最终清单的纹理格式使用声明及源码核对后的 `getPixelFormat()`，不能读取不存在的 `Texture2D.format` 属性。

`cold-s51.mjs` 是独立首触长帧诊断，使用全新浏览器 profile，对照开启/关闭内置音频，并对 WebGL 方法添加耗时记录。此插桩数据不与未插桩基线混用；WebGL 方法耗时是调用线程墙钟时间，不是 GPU 执行时间。`heap-s51.mjs early/late` 可在主测浏览器存活期间额外采集堆快照，原始快照仅存本地，仓库归档构造类别聚合统计；本次分别在第 21/40 轮采集，不属于帧时基准窗口。
