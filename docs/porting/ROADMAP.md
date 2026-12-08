# 路线和关口

- S1.1（工程基础初始化）：PASS — 独立工程、规则基线、原站基础参考媒体、独立测试说明及双 Web 发布构建验证已完成（见 `docs/reports/PRISM-S1.1-report.md`）；未完成的专项测试已延后至对应开发阶段。
- S1.2（OhMyGame 接入）：SKIPPED — 已确认主动跳过，不再依赖该工具。
- S2.1（卡包三维表现开发）：PASS（含 S2.1.1 吉祥物单 Quad 着色器合成修复与 S2.1.2 几何闭合收尾；见 `docs/reports/PRISM-S2.1-report.md`、`docs/reports/PRISM-S2.1.1-report.md`、`docs/reports/PRISM-S2.1.2-report.md`）。
- S2.2.1（动态撕裂几何开发）：PASS — 已完成纯 TS 97 点撕裂轮廓与转向算法、动态互补 Body / TearStrip / Foil Lining / BackCenterFin / SideGusset / Foil Lip 网格、`DynamicPackMesh` GPU 更新封装、`pouch-tear-lip.effect`、调测界面及核心单测/双 Web 构建/无头 WebGL 验证（见 `docs/reports/PRISM-S2.2.1-report.md`，含 S2.2.2 同步文档修订）。
- S2.2.2（封条三维卷曲与脱离动画）：PASS — 已完成 8/12 分段连续铰链卷曲矩阵、银色铝箔内衬与卷曲明暗、切片锁定与动态网格性能优化、撕条整体弹簧姿态、飞离与空袋反冲下落动画、单测及双 Web 实机连续验证（见 `docs/reports/PRISM-S2.2.2-report.md`）。
- S2.2.3（完整卡包撕裂交互）：PASS — 已完成 3D 射线命中、单一 Web Pointer/Capture 与键盘输入适配、方向锁定与转向/续撕/54% 自动完成/单击与防误触规则、挤压回弹与纵向拉扯、单 Quad 吉祥物咬牙流汗着色、局部切片顶点缓存、正式模式默认入口及双 Web 实机交互验证（见 `docs/reports/PRISM-S2.2.3-report.md`）。
- S2.2.3.1（卡包手势误触修复）：PASS — 已完成按指针 ID 全生命周期手势归属绑定、零外扩严格局部命中与 `HIT-01～HIT-15` 双端实测回归（见 `docs/reports/PRISM-S2.2.3.1-report.md`）。
- S2.3.1（卡牌基础三维表现）：PASS — 已完成 `CardData`/`CardGeometry`（5:7、5.2% 圆角、不镜像背面、闭合侧壁与独立角色 Z 浮出）、`CardPrintBuilder` Canvas 印刷、`card-base.effect` 基础 Unlit、`CardView` 与独立 `CardPrototype.scene`（Mochi 001/012），及单测/双 Web 构建/无头 WebGL 实机验证（见 `docs/reports/PRISM-S2.3.1-report.md`）。
- S2.3.2（卡牌全息 Shader 开发）：PASS — 已完成 6 张代表卡与 3 种异画定义、零依赖 `CardHoloData` 光学及 15 种稀有度×变体级联参数、`card-holo.effect` 单 Pass 7 层全息合成、`CardPrintBuilder` 分层纹理与 `256×256` 共享噪点/共享卡背、`CardView` 复用与 `CardPrototypeController` 光学调测 Dock、全量 6 套核心单测及双 Web 实机渲染验证（见 `docs/reports/PRISM-S2.3.2-report.md`）。
- S2.3.3（卡牌三维倾斜与翻转交互）：PASS — 已完成 `CardMotionController`/`CardInteractionController`（240Hz 弹簧、Common None 自动揭晓、鼠标/触摸倾斜与 1.1s 反馈、CSS↔Cocos 四元数矩阵对齐、90° 角色浮出、`card-character.effect` 眨眼/Joy、`card-back.effect` 徽章缩放与 `card-aura.effect` 卡背悬念光环、放大检视三路退出、捕获期键盘接入、S2.3.2 技术债清理）、全量 8 套核心单测及双 Web 真实输入交互验证，已获用户验收通过（见 `docs/reports/PRISM-S2.3.3-report.md`）。
- S2.3.4（五张卡牌飞出、排列及完整拆封流程衔接）：PASS — 已完成 `CardFanLayout`/`CardOrbitMotion`/`CardSpreadController`/`CardSpreadInteractionController`、`CardSpreadView`/`PackOpeningController` 与独立 `PackOpening.scene`（封包撕裂→5 卡错峰弹出→实时袋口清出判定→`1.22s` 螺旋入轨→桌面宽扇/紧排与移动 2-1-2 扇形→悬停/点击/滑动揭晓/`一键翻开`/唯一放大退避/`再开一包`闭环及 3 组固定测试牌组）、S2.3.3 `setFiveCardStress` 竞态修复与共享纹理引用计数/有界缓存、全量 12 套核心单测及双 Web 构建与实机 15 组/Soak 验证，已获用户验收通过（见 `docs/reports/PRISM-S2.3.4-report.md`）。
- S2.4.1（彩虹 Ribbon 与流光喷射）：PASS — 已完成 `RibbonJetController`/`RibbonJetGeometry`（32 道彩虹条带、33 共享波浪边界、240Hz 弹簧与 `deltaProgress * 6` 冲量、`0.92s` 爆破喷射上收、10 个浮动光点及 Fine/Coarse/Reduced Motion 降载）、`DynamicRibbonMesh`/`RibbonJetView`（独立 `RibbonAnchorRoot` 冻结与指数衰减）与 `ribbon-jet.effect`（GPU 径向遮罩衰减与白心光点着色）、`PackOpeningController` 接入（含 `getPackFallState()` 冻结修复）、全量 14 套核心单测及双 Web 构建与无头 Chromium 20 场景/10-Cycle Soak/ON-OFF 性能验证，已获用户验收通过（见 `docs/reports/PRISM-S2.4.1-report.md`，S2.4.2 同步完成隐藏时钟修复与参数勘误）。
- S2.4.2（撕裂火花、庆祝纸屑与冲击波粒子系统）：PASS — 已完成纯 TS 核心（`ParticleProjection`/`ParticlePresets`/`OpeningParticleController`/`ParticleBatchGeometry`：4-pt 撕裂尖端火花、`210/260/120` 袋内起升出袋及 3D 翻滚纸屑、`1~3` 环卡牌揭晓与双环拆封冲击波）、`opening-particles.effect` 解析 SDF 批量着色器与独立正交 `ParticleCamera` 3 批次渲染（`DynamicParticleMesh`/`OpeningParticleView`）、`PackOpeningController` 接入及 S2.4.1 隐藏时钟修复、全量 17 套核心单测（`TOTAL=17 FAILED=0`）与双 Web 构建/无头 Chromium 30 场景/10-Cycle Soak 验证，已获用户验收通过（见 `docs/reports/PRISM-S2.4.2-report.md`，S2.4.3 同步完成生成校验与 `emitPackBurst` 幂等技术债修复）。
- S2.4.3（稀有度特效与舞台反馈）：PASS — 已完成纯 TS 核心（`StageImpactController`/`PullBannerController`/`PackFeedbackController`：CSS 分段贝塞尔舞台震动、31 点 `--spring-css` 出货横幅、6 档摇包验包与指针横向甩动感应、`0.32s` 冷却、`.god-mode` 呼吸光晕优先级、独立 `luckArmed` 状态机、`all-high-rarity` 全员高罕修正与 S2.4.2 粒子技术债修复）、`stage-feedback.effect` Screen 混合径向闪光与卡包光晕（`StageFeedbackView`/`PullBannerView`）、双相机震动锁步及 `cssToUi` 响应式适配、全量 20 套核心单测（`TOTAL=20 FAILED=0`）与双 Web 构建/无头 Chromium 实机验证（`VERIFY_S243_OK`，见 `docs/reports/PRISM-S2.4.3-report.md`）。
- S2.4.4（程序化 Web Audio 音效系统）：COMPLETED（待人工听感验收） — 已完成纯 TS 音频数学与事件路由核心（`AudioSfxMath.ts` / `AudioEventTypes.ts` / `CardSpreadController.onCardHoverChanged`）、Web Audio 实时合成器与单 Context / 48 路并发声部回收（`ProceduralAudioManager.ts`）、`PackOpeningController` 全部 14 项 SFX 接入与右上角静音开关/Debug Dock 第 6 排音频控制，全量 22 套核心单测（`TOTAL=22 FAILED=0`）、双 Web 构建（`EXIT=36`）及 Chromium 实机/10 轮 Soak 验证（`VERIFY_S244_OK`，见 `docs/reports/PRISM-S2.4.4-report.md`）。
- S3：纯 TS 抽卡、保底、收藏、弹簧和几何完整集成；以原源码和可控随机源覆盖边界。
- S4：整合主玩法闭环和 UI。
- S5：平台、真机和性能验证。
- S6：回归、素材替换及交接。

详细风险和原验收计划见原仓库 S0.3–S0.5；本任务不自动启动下一阶段。参考媒体仅本地保留，不提交含原品牌的素材。
