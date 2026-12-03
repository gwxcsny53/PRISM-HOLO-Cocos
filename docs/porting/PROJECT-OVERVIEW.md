# 项目概览

目标是将 [PRISM-HOLO-Pack](https://github.com/gwxcsny53/prism-holo-pack) 完整移植到独立的 Cocos Creator 3.8.8 TypeScript 工程，Web Desktop / Web Mobile 共用规则。原仓库只读，品牌资源由用户后续替换。

审计源码基线 `5a94862acf3c9dda65fcb928b57d31867312484f`；S0 报告提交 `8b8e151011dc42bc9aa3084f8d5a3b94aef77a40`。原仓库 `docs/porting/` 中六份 S0 报告和 S1.0 环境报告是详细依据；S1.1 已确认决策覆盖其中过时的待决建议。原项目为原生 ES modules，核心规则混在 `src/main.js`，视觉为 DOM/CSS/SVG/Canvas，音频为 Web Audio，不是现成 Cocos 工程。原项目不应运行资源生成脚本以免覆写参考素材。

架构方向：纯 TypeScript 核心 → 应用编排及端口 → Cocos 表现与 Web 适配。核心不依赖 cc 或浏览器全局。场景资产保留 meta 和 UUID。不要提前创建大量空框架；测试入口须能脱离 Creator 执行。具体规则见 [RULE-PARITY-SPEC.md](RULE-PARITY-SPEC.md)，阶段见 [ROADMAP.md](ROADMAP.md)。
