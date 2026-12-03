# 项目开发约束

## 目标和引擎
完整移植 PRISM-HOLO-Pack，不重新设计游戏。锁定 Cocos Creator 3.8.8，目标 Web Desktop / Web Mobile。当前本机编辑器 `E:\cocos\editor\Creator\3.8.8\CocosCreator.exe`；引擎源码 `E:\cocos\editor\Creator\3.8.8\resources\resources\3d\engine\`，类型声明为该目录下 `bin\.declarations\cc.d.ts`。不确定的 API、动态 Mesh、材质、Shader、渲染管线及生命周期必须优先核对这两个本机版本来源，禁止编造 API。这些绝对路径只供本机开发参考，不得进入游戏运行时代码。

## 开发
- 核心算法与 Cocos 表现层分离；核心不得直接依赖 cc、DOM、window。
- 职责清晰，避免过度设计，不为未出现的需求预建复杂框架；不随意修改已确认的玩法。
- 保留资源 .meta 文件及 UUID 引用；不得把 library、temp、build 等生成目录作为源码修改。
- 动态网格、材质及粒子避免无意义的逐帧对象分配。
- 新增功能必须实际运行验证，不能仅凭编译成功宣布通过。
- 所有玩法和视觉移植必须可定位到原项目源码；发现原项目缺陷先记录，不擅自修改玩法行为。
- 原项目只读；原品牌资源和含有它们的参考媒体不得未经授权进入公开仓库。

## 交付
每次任务结束说明实现内容、主要变更文件、真实测试证据、已通过和未通过项，保存 Markdown 完成报告，不自行启动下一阶段。
