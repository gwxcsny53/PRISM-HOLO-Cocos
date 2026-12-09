# S5.1 · 资源预算与所有权

本文件记录现有实现的容量规则及测量范围，不新增性能降级、不降低贴图尺寸，也不将开发机观测值承诺为手机指标。实际测量见 `data/summary.json`，运行时尺寸/格式/引用清单见 `data/resource-audit.json`。字节统一按 byte 归档，MiB = byte / 1048576。

## 纹理和缓存

| 资源 | 当前尺寸/规则 | 预算口径与来源 |
| --- | --- | --- |
| 卡正面底版、铭牌、Fallback | 每张 1024×1434 | 每份 RGBA 基础层估算 5,873,664 bytes；`CardPrintBuilder.ts` 的 `CARD_PRINT_* / BYTES_FRONT_PRINT` |
| 角色 body / joy / composite | 每份 512×512 | 每份估算 1,048,576 bytes；`CHAR_PRINT_SIZE / BYTES_CHAR_PRINT` |
| 卡侧边 | 16×64 | 每份估算 4096 bytes；`SIDE_PRINT_* / BYTES_SIDE_PRINT` |
| 卡背共享图、卡背底版 | 1024×1434 | Shared scope 中共享；不包括在分桶 `estimatedBytes` 总数中 |
| Glitter | 256×256 | 共享程序化噪点；另有共享眼睛、嘴、徽章与缺失占位纹理；逐项尺寸以审计清单为准 |
| 卡包正/背印刷 | 各 1024×1484 | 内部 Canvas 合成纹理，每份基础层估算 6,078,464 bytes；`PackPrintBuilder.buildFront/BackTexture`；同步纠正自定义指南的过期尺寸说明 |
| 卡包折痕、痛表情、五官 | crease/ouch 各 512×512；其余见清单 | 组件生成并拥有，PackView.destroy 销毁；宿主自定义原纹理借用保留 |
| 舞台背景 | 内部 512×512 拷贝 | 自定义素材绘制到内部副本，组件释放副本，不销毁宿主原纹理；阴影纹理另计 |

七个缓存桶：`frontBase / frontPlaque / frontFallback / sideEdge / charBody / charJoy / charComposite`。每桶现有 soft limit **48 条**，并非整个缓存 48 条。引用大于 0 的条目不可驱逐；无引用时超过上限按 LRU 驱逐，失效的活跃条目延迟到最后一个 lease 归还后销毁。故 soft limit 不是任何情况下绝对成立的显存硬上限。

若七桶都恰有 48 个未压缩基础层条目，估算合计 `48 × (3 × 1024 × 1434 × 4 + 3 × 512 × 512 × 4 + 16 × 64 × 4) = 996,999,168 bytes`（约 950.8125 MiB）。这是既有容量规则的数学包络，不是本次实测分配，也不是建议宿主用到的目标值；不含共享图、原始素材、mipmap、Canvas 或驱动开销。当前单活跃五卡流程的活跃 lease 和实际缓存条目远低于此包络，具体值以原始 JSON 为准。本阶段未凭理论大值擅改缓存规则。

`CardView.estimatedTotalBytes=0` 在 pooled prints 下仅表示该 view 没有独占印刷纹理，不表示卡牌没有纹理占用。需同时读取共享缓存统计；多卡的 `sharedTextureCount` 不可直接求和作为唯一纹理数。`peakEntries/peakBytes` 是各桶历史峰值之和，也不一定是同一帧的全局峰值。

## Mesh、Material 与动态数组

| 范围 | 现有容量与复用规则 |
| --- | --- |
| 五张卡 | 正/背/侧/角色/光环最多 5 Mesh + 5 Material 每卡；CardSpreadView 汇总当前五卡，实例销毁逐一释放 |
| 卡包 body 动态网格 | 前/后各 8192 vertices / 24000 indices；侧 2048 / 8192；前后 lip 各 1200 / 3000 |
| 撕条切片 | 每切片 front/lining 各 1200 / 3000，lip 600 / 1400；构造时预分配、更新复用，销毁时释放 |
| Ribbon | glow 4096 / 12288、bands 10240 / 30720、seams 10560 / 31680、motes 64 / 96；4 材质/4 批次 |
| 粒子 | rings 4096 / 12288、sparks 2048 / 3072、confetti 2080 / 3120；3 材质/3 批次，独立正交相机 |
| Stage feedback | 光晕/闪光及其他背景/HUD 独立资源；不包含在五卡 summary 统计中 |

上述 vertices / indices 是初始分配容量；动态适配器超过容量才扩为两倍，并销毁旧 Mesh。Pack typed-array 基础容量约 `V×32 + I×2` bytes；Ribbon/Particle 为 `V×36 + I×2` bytes（位置/法线/UV 或颜色布局），均为 CPU 数组估算，不代表 GPU 实际分配。索引为 Uint16 并有越界保护。运行时整个组件节点子树中的唯一 Mesh/Material 计数由审计脚本另行采集，包含隐藏网格，但不包括 UI 内部批处理资源。

本次 Desktop 三种配置实际均为 **77 Mesh / 77 Material**，五卡 summary 单独为 25 / 25。Minimal 通过关闭表现减少活跃绘制，但仍保留既有预分配网格和材质，不应将其误解为所有资源均按开关省略。已知 view 纹理清单分别为 Default 38、Custom 40、Minimal 38 项，另有 18 个宿主程序化原纹理；该清单不含缓存中未绑定到当前 view 的纹理、背景/阴影及 UI 内部纹理。当前采集纹理 PixelFormat 为 35（本机引擎 RGBA8888 / RGBA8），ImageAsset mipmap 数组长度为 1；数值原样保存在审计文件。

来源：`DynamicPackMesh.ts`、`DynamicRibbonMesh.ts`、`DynamicParticleMesh.ts`、`PackView.ts`、`TearStripView.ts`、`RibbonJetView.ts`、`OpeningParticleView.ts`、`CardView.ts`。本阶段不改变其分配策略。

本阶段唯一生产修复在 `CardTextureCache.clearAll`：避免Creator Web编译对迭代器展开的错误降级，确保真正遍历并销毁当前/retired条目。原有dispose所有权规则、活跃期lease保护、soft limit和最终作用域释放语义均不变。仅检查entryCount=0不足以验证纹理释放，必须结合实际destroy调用和GFX账面分配回落；本轮审计已据此加严。

## 引用、宿主所有权和音频

- 默认 `ResourcesOpeningAssetProvider` 每个去重 path 的 Asset 只 addRef 一次；release 对每个借用资产 decRef(true) 一次并清表。组件只有 ownsAssetProvider 才调用 release；宿主注入 provider 由宿主释放。
- `CompositeOpeningAssetProvider` 的直接纹理/Effect 与 customLoader 结果保留宿主所有权；只释放自身创建的 fallback。Demo 在同一个宿主 provider 中保留已加载原素材，这些资源不会每次 close 清除，应作为宿主缓存观察，而非误判为组件泄漏。
- 五卡 print leases 随 view 释放；共享 scope 数从活动实例增减，最后一个 scope 销毁所有桶与共享图。close 后组件可复用，卡面及缓存允许保留；dispose 后必须释放组件拥有资源。不能以“关闭后仍有缓存”判为泄漏。
- 内置音效 `ProceduralAudioManager` 每实例一个懒创建 AudioContext，最多 **48** 活跃声部；事件总次数为累计计数，不能当作存活声部。close/cancel 停止声部，dispose 销毁自有音频；借入 `audioSink` 不 destroy，factory 创建的 sink 则由组件拥有。
- 通过现有遥测记录 peakVoiceCount / droppedVoiceCount / contextCreateCount / activeVoiceCount；无掉声及退出后 activeVoiceCount=0 是本次检查项。没有实际听感人工验收的项目不据遥测宣称听感通过。

## 3.8.8 本机引擎核对

核对 `bin/.declarations/cc.d.ts` 的 `Node.getComponentsInChildren(string)`、`MeshRenderer.mesh/sharedMaterials`、Asset.refCount 与 GFX `MemoryStatus`。核对 `cocos/gfx/webgl2/webgl2-texture.ts` / `webgl2-buffer.ts` 中分配和释放对 memoryStatus 的增减。memoryStatus 是引擎账面值，不是显卡遥测。

真实 GPU 显存、GPU 时间、浏览器进程内存、物理移动设备预算均为 **NOT VERIFIED**，留给相应平台实测阶段；本阶段不使用模拟视口替代真机结论。
