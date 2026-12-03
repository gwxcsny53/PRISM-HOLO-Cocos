# 路线和关口

- S1.1（工程基础初始化）：PASS — 独立工程、规则基线、原站基础参考媒体、独立测试说明及双 Web 发布构建验证已完成（见 `docs/reports/PRISM-S1.1-report.md`）；未完成的专项测试已延后至对应开发阶段。
- S1.2（OhMyGame 接入）：SKIPPED — 已确认主动跳过，不再依赖该工具。
- S2.1（卡包三维表现开发）：COMPLETED（待用户视觉与真机验收） — 已完成纯 TS 弹簧/主题/3D 程序化卡包网格/动态交互核心、`pouch-foil.effect` 与 `pouch-mascot.effect` 自定义 Unlit Shader、`PackPrototype.scene`、独立核心数值测试及 `web-desktop` / `web-mobile` 构建与 HTTP WebGL 验证（见 `docs/reports/PRISM-S2.1-report.md`）。
- S2.2–S2.x：待验收通过后依次推进撕裂/卷曲、深度排序、卡牌全息材质、Ribbon 与粒子组合及音频输入。
- S3：纯 TS 抽卡、保底、收藏、弹簧和几何完整集成；以原源码和可控随机源覆盖边界。
- S4：整合主玩法闭环和 UI。
- S5：平台、真机和性能验证。
- S6：回归、素材替换及交接。

详细风险和原验收计划见原仓库 S0.3–S0.5；本任务不自动启动下一阶段。参考媒体仅本地保留，不提交含原品牌的素材。
