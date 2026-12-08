# 原项目规则基准

基于原仓库 `5a94862acf3c9dda65fcb928b57d31867312484f`，下述路径均相对原仓库。首次移植保留原行为；若发现缺陷，记录而不擅自修正。数字为源码权重，百分比是各槽内比例，不是总体出货概率。

## 五槽和全闪

`src/main.js:181-259`：普通包第一槽 Common 78 / Rare 22；第二槽 Common 74 / Rare 22 / Holo 4；第三槽 Common 68 / Rare 25 / Holo 7；第四槽 Rare 72 / Holo 22 / Ultra 6；第五槽 Holo 54 / Ultra 34 / Secret 12。自然全闪概率 8%；欧皇武装强制全闪，不武装仍可能自然全闪。全闪槽序为 Holo、Holo、65% Ultra 否则 Holo、Ultra、72% Secret 否则 Ultra，因而全部 Holo+ 且至少一 Secret 或两 Ultra。开关在未开始撕时重掷当前包；已开始撕后作用下一包（`main.js:1579-1607`）。

三包必金：连续两包无 Ultra/Secret 时普通包第五槽改为 Ultra 72 / Secret 28；开包按整包最高稀有度结算，有 Ultra/Secret 清零，否则加一（`main.js:201-231,1716-1734`）。每个稀有度池优先选本包未使用 ID，池耗尽允许重复。最高稀有卡按 rank 排序后取最后一张，其余使用原生 `.sort(() => Math.random() - 0.5)`，再把最高卡插入索引 1、2 或 3；这是原有非均匀排序，不能替换成 Fisher–Yates（`main.js:205-246`）。普通包 Common 异画概率 16%、其他 24%，全闪 55%；选中时从 reverse/prism 中选一种。

## 结算和图鉴

开包时立即计包和更新保底并保存；每张卡在 `flipCard` 首次翻开时才收藏，重复翻牌无效。未翻牌跳下一包或刷新不会收藏；计包与保底已经结算。无异画的 Common 会自动翻牌。`src/main.js:103-140,1198-1241,1716-1734,1803-1813`。图鉴按 12 个 ID 统计拥有数及每 ID 次数、已收异画去重集合；图鉴展示第一种已存异画，详见 `main.js:1455-1575`。

## S4.1 组件边界声明（核心表现 vs 宿主业务）

自 S4.1 起，正式发布定位收口为**可复用卡包开启表现组件**（`PrismPackOpeningComponent` + `PrismPackOpening.prefab`）：

1. **宿主负责**：抽卡权重、8% 自然全闪与欧皇武装策略、三包必金保底状态、图鉴/收藏/NEW 判定、背包与账号持久化（含 `localStorage`/存档）、网络请求与商店闭环均由宿主游戏侧管理；宿主向组件传入确定性 5 张卡结果清单 `PackOpeningRequest`。
2. **组件负责**：只负责卡包形态渲染、撕裂物理、弹射入轨、5 卡展开（保留宿主顺序，`slot = 4 - inputIndex`）、全息着色与粒子/光晕/横幅/程序化音效交互体验，并通过事件流汇报 `opened`、`orbitStarted`、`spreadReady`、`cardRevealed`、`cardRevealSettled`、`completed`、`requestNext`、`cancelled`、`closed`、`error`。
3. **验证台留存**：上述「五槽和全闪」及「结算」规则若在独立 `PackOpening.scene` Demo 中出现，仅作为可视化调测与验证规则工具保留在 `assets/scripts/demo/` 与 `PackOpeningController.ts`，不进入生产组件运行时。

## 撕裂、弹簧和音频

`src/main.js:451-656,1816-1905,2084-2131`：撕裂线 96 段、97 点，水平坐标带扰动，但 `tearYAt` 按均匀段索引插值。首次水平拖动决定左右方向；目标进度单调不退，后续拖动的水平绝对位移可继续推进。释放时目标大于 0.54 自动补完，低进度保留裂口，仅姿态回弹；点击可自动开包。动态卷条按粗指针 8 片、否则 12 片。

`main.js:356-381,2017-2082`：omega=2π/response，k=omega²，c=4π(1-bounce)/response；每子步先 `v += (k*(to-x)-c*v)*dt`，再 `x += v*dt`。帧 dt 上限 0.05 秒，子步数 `max(1,ceil(dt*240))`。

`main.js:2084-2090` 对正的撕裂进度增量 dp 计算 `(dp/max(dt,0.004)/4)^0.6`，否则强度 0；`src/sound.js:214-223` 限制 0..1，驱动噪声增益、频率和播放速率，升降平滑时间不同。需保留速度与声效关系，实际听感待采集。
