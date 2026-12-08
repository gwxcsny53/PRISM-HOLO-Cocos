# PRISM-S2.4.4 · 程序化音效系统完成报告

日期：2026-12-08（Asia/Shanghai）
目标工程：`F:\proj\PRISM-HOLO-Cocos`（Cocos Creator 3.8.8，Web Desktop / Web Mobile）
参考工程：`F:\proj\prism-holo-pack`（只读，源码基线 `5a94862acf3c9dda65fcb928b57d31867312484f`）
进入阶段前基线提交：`fe98c2ebbe9864b8bb797cfcaed63aaf944bfef8`

---

## 1. 实现概述

本阶段零外部音频资源（无 MP3/WAV）、零第三方音频框架，完整移植原版 [src/sound.js](file:///f:/proj/prism-holo-pack/src/sound.js) 与 [src/main.js](file:///f:/proj/prism-holo-pack/src/main.js) 的程序化 Web Audio 合成架构与 14 项 SFX 事件触发链路，并保持纯 TypeScript 核心层与 Cocos/Web 平台适配层严格解耦：

1. **纯 TS 核心层（零 `cc` / `DOM` / `window` 依赖）**
   - [AudioSfxMath.ts](file:///f:/proj/PRISM-HOLO-Cocos/assets/scripts/core/audio/AudioSfxMath.ts)：五声音阶频率映射 `pentatonicFreq`（C5 起五声音阶）、实时撕裂强度 `computeRipIntensity(deltaProgress, rawDtSec)` 与参数曲线 `computeRipParams`（音量 `pow(v, 0.8) * 0.16`、带通 `1750 + 2100 * v`、倍速 `0.72 + 0.82 * v`）、5 槽位立体声定位 `computeCardSlotPan`、`computeSmoothBellCurve`、白噪声/铝箔碎裂噪声（880 组冲击包络）/ 混响脉冲响应缓冲生成器与压缩器/钟铃谐波常量。
   - [AudioEventTypes.ts](file:///f:/proj/PRISM-HOLO-Cocos/assets/scripts/core/audio/AudioEventTypes.ts)：定义 14 项 `SfxEventName`、`ProceduralAudioInterface`、`AudioTelemetry` 与集中路由控制器 `AudioEventRouter`（统一管理 Reduced Motion 仅抑制 `packArrive` 与 `swirl`、`ouch` 单次撕裂防重、`openingGeneration` 爆破/环绕幂等、松手后弹簧尾帧不重触 `setRip`、悬停态边沿触发与 `cardTease`/`cardHover` 分流）。
   - [CardSpreadController.ts](file:///f:/proj/PRISM-HOLO-Cocos/assets/scripts/core/card/CardSpreadController.ts)：在 `SpreadLifecycleEvents` 补充 `onCardHoverChanged` 并将 `CardMotionController` 现有的 `onHoverChange` 边沿回调接入统一生命周期。

2. **Web Audio 平台适配层**
   - [ProceduralAudioManager.ts](file:///f:/proj/PRISM-HOLO-Cocos/assets/scripts/cocos/audio/ProceduralAudioManager.ts)：
     - 单例 `AudioContext`（`latencyHint: 'interactive'`）在首次用户 `pointerdown` 或 `keydown` 手势时惰性创建/恢复，重复解锁不重建 Context；Web Audio 不可用时安全降级为空操作，不阻断游戏流程。
     - 完整混音总线：`Master Gain`（默认 `0.78`）→ `DynamicsCompressorNode`（`-10dB / knee 6 / ratio 8`）→ `destination`，并联 `ConvolverNode`（`0.85s` 双声道程序化混响，`wet = 0.3`）。
     - 预生成 `2.0s` 白噪声与 `2.0s` 铝箔碎裂噪声 `AudioBuffer`，由长生命周期循环音源 `ripSource`（`Bandpass Q=0.65` → `Lowpass 6200Hz` → `ripGain` + `0.12` 混响发送）连续动态调参，零逐帧节点分配。
     - 48 路并发声部上限（`MAX_ACTIVE_VOICES = 48`）+ 一次性节点 `onended` 自动 `disconnect()` 与 `activeVoiceCount` / `peakVoiceCount` / `droppedVoiceCount` 遥测统计；`destroy()` 停止循环音源、清理所有活动声部并关闭 `AudioContext`。
     - 通过 Cocos `sys.localStorage`（键 `smkt-pack-muted`）安全持久化静音状态，并提供 `setMuted`、`toggleMute`、`setMasterVolume` 接口。

3. **事件接入与 HUD / Debug Dock 控制**
   - [PackOpeningController.ts](file:///f:/proj/PRISM-HOLO-Cocos/assets/scripts/cocos/opening/PackOpeningController.ts)：
     - 在 `onCanvasPointerDown` 提前返回之前及 `onWindowKeyDown` 入口同步调用 `audio.unlock()`，保证点击 HUD 按钮也可解锁音频。
     - 接入全部 14 项 SFX：`packArrive`、`grab`、`ouch`、`setRip`（使用原始帧时间 `dt` 而非调速后的 `effectiveDt`）、`relief` / `boing`、`burst(isGodPack)`（普通 4 钟铃 vs 神包 9 钟铃）、`shake(maxRank)`（`rank >= 4` 附加五声音阶钟铃；欧皇武装保持原版 `click` + `shake` 行为，不另加独立音效）、`swirl(ORBIT_DURATION_SEC)`、`cardLand(slot)`、`cardTease` / `cardHover`、`cardFlip(rarity, slot)`（5 档稀有度差异化层次）、`click`。
     - 暂停、窗口失焦（`blur`）、页面隐藏（`visibilitychange`）、再开一包与 `onDisable`/`onDestroy` 均即时归零撕裂循环音（`setRip(0)`）。
     - 正式 HUD 右上角新增紧凑 `MuteToggleBtn`（`声音: 开` / `声音: 静音`），Debug Dock 新增第 6 排音频调试控制（`SFX: ON/MUTE`、`Vol -10%`、`Vol+: XX%`、`SFX: GodBurst`、`SFX: SecretFlip`）及 `__PRISM_OPENING_DEBUG__` 音频遥测与调试接口。

---

## 2. 主要变更文件

- **新增纯 TS 核心与 `.meta`**：
  - [AudioSfxMath.ts](file:///f:/proj/PRISM-HOLO-Cocos/assets/scripts/core/audio/AudioSfxMath.ts)（含 `.meta`）
  - [AudioEventTypes.ts](file:///f:/proj/PRISM-HOLO-Cocos/assets/scripts/core/audio/AudioEventTypes.ts)（含 `.meta`）
  - `assets/scripts/core/audio.meta`
- **新增 Web Audio 适配与 `.meta`**：
  - [ProceduralAudioManager.ts](file:///f:/proj/PRISM-HOLO-Cocos/assets/scripts/cocos/audio/ProceduralAudioManager.ts)（含 `.meta`）
  - `assets/scripts/cocos/audio.meta`
- **更新控制器**：
  - [CardSpreadController.ts](file:///f:/proj/PRISM-HOLO-Cocos/assets/scripts/core/card/CardSpreadController.ts)
  - [PackOpeningController.ts](file:///f:/proj/PRISM-HOLO-Cocos/assets/scripts/cocos/opening/PackOpeningController.ts)
- **新增测试与报告**：
  - [audio-sfx-math.test.mjs](file:///f:/proj/PRISM-HOLO-Cocos/tests/core/audio-sfx-math.test.mjs)
  - [audio-event-routing.test.mjs](file:///f:/proj/PRISM-HOLO-Cocos/tests/core/audio-event-routing.test.mjs)
  - [PRISM-S2.4.4-report.md](file:///f:/proj/PRISM-HOLO-Cocos/docs/reports/PRISM-S2.4.4-report.md)
  - [ROADMAP.md](file:///f:/proj/PRISM-HOLO-Cocos/docs/porting/ROADMAP.md)

---

## 3. 真实测试与构建证据

1. **全量核心单元测试（Node v26.13.0，`TOTAL=22 FAILED=0`）**：
   - 新增 `audio-sfx-math.test.mjs` 与 `audio-event-routing.test.mjs` 全部通过；既有 20 套核心单测全部通过；验证 `assets/scripts/core/audio/` 零 `cc`/`DOM`/`window` 引用。
2. **Cocos Creator 3.8.8 CLI 双 Web 构建**：
   - `web-desktop`：`DESKTOP_EXIT=36`（日志 `local/build-logs/build-desktop-s244.out.log`）。
   - `web-mobile`：`MOBILE_EXIT=36`（日志 `local/build-logs/build-mobile-s244.out.log`）。
3. **无头 Chromium Web Audio 实测（`local/verify-s244.mjs`，`VERIFY_S244_OK`）**：
   - `desktop`（`1440×1080`）+ 10 轮连续拆封 Soak：`contextCreateCount = 1`、`contextState = 'running'`、`peakRipSeen = 0.5691`、`peakVoiceCount = 36`、`activeVoiceCount = 0`（等待尾音自然结束后全量回收）、`droppedVoiceCount = 0`、`totalCalls = 202`（`packArrive=13`, `grab=1`, `ouch=13`, `setRip=22`, `relief=1`, `burst=12`, `shake=11`, `swirl=11`, `cardLand=60`, `cardTease=1`, `cardFlip=55`, `click=2`），`consoleErrors = 0`、`pageExceptions = 0`。
   - `unsupported`（注入屏蔽 `AudioContext`/`webkitAudioContext`）：`supported = false, contextState = 'unsupported', contextCreateCount = 0`，完整拆封-翻牌-再开一包流程正常运行，`consoleErrors = 0`。
   - `mobile`（`390×844` DPR 2、`320×568` DPR 2 及 `1280×720`）：点击解锁成功，`contextCreateCount = 1`、`contextState = 'running'`，且已审阅截图确认右上角 `声音: 开` 与 `Debug: OFF` 在各分辨率下无遮挡/重叠。

---

## 4. 验收矩阵（`SFX-A01`–`SFX-A20`）

| 编号 | 验收项目 | 状态 | 实测证据 |
|---|---|---|---|
| `SFX-A01` | `AudioContext` 首次手势解锁 | **PASS** | HUD/Canvas 首次 `pointerdown` 后 `unlocked=true`, `contextState='running'` |
| `SFX-A02` | 重复解锁不重建 Context | **PASS** | 全流程及 10 轮 Soak `contextCreateCount === 1` |
| `SFX-A03` | 浏览器不支持音频时游戏正常 | **PASS** | 屏蔽 `AudioContext` 后完成拆封/翻牌/再开一包，零报错 |
| `SFX-A04` | 白噪声和铝箔碎裂噪声合成 | **PASS** | `audio-sfx-math.test.mjs` 校验缓冲区分布与边界 |
| `SFX-A05` | 振荡器及钟铃音色 | **PASS** | 五声音阶频点与 3 次谐波钟铃在浏览器真实运行通过 |
| `SFX-A06` | 混响与总线压缩 | **PASS** | `ConvolverNode(0.85s, wet 0.3)` + `DynamicsCompressorNode(-10/6/8)` 运行无异常 |
| `SFX-A07` | 撕裂音效随速度实时同步 | **PASS** | 实机拖动 `peakRipSeen = 0.5691`，原始 `dt` 驱动 `setRip` |
| `SFX-A08` | 撕裂中断循环声及时停止 | **PASS** | 半途松手 `relief` 后 `ripIntensity === 0`（含弹簧尾帧屏蔽） |
| `SFX-A09` | 拆封爆破普通包与 God Pack 区分 | **PASS** | `burst(false)` 4 钟铃 vs `burst(true)` 9 钟铃；同代幂等 |
| `SFX-A10` | 摇包验包稀有度声音层级 | **PASS** | `shake(maxRank)` 双段碎裂噪声 + `rank>=4` 附加五声音阶钟铃 |
| `SFX-A11` | 卡牌环绕音效只触发一次 | **PASS** | `onOrbitStarted` 单代防重，`swirl` 仅触发 1 次 |
| `SFX-A12` | 五张卡牌分别落定音效 | **PASS** | 单局 `cardLand = 5`，10 轮后累计 `60` |
| `SFX-A13` | 卡牌悬停不逐帧重复 | **PASS** | 悬停 Secret 卡多帧仅触发 `cardTease = 1`；离焦静音 |
| `SFX-A14` | 卡牌翻面 5 种稀有度区分 | **PASS** | `cardFlip` 分别映射 `common/rare/holo/ultra/secret` 层级 |
| `SFX-A15` | UI 点击无重复播放 | **PASS** | HUD 按钮与放大检视触发 `click`，无重复回响 |
| `SFX-A16` | 静音与恢复持久化正确 | **PASS** | HUD 静音按钮切换并跨 `Page.reload` 通过 `sys.localStorage` 恢复 |
| `SFX-A17` | `Reduced Motion` 声音行为 | **PASS** | 仅抑制 `packArrive` 与 `swirl`，保留 `burst`/`cardLand`/`cardFlip`/`shake`/`click` |
| `SFX-A18` | 暂停、`blur`、`visibilitychange` 停循环 | **PASS** | 三种情况实测均立即将 `ripIntensity` 归零 |
| `SFX-A19` | 连续 10 轮开包无音源泄漏 | **PASS** | 10 轮后 `activeVoiceCount === 0`、`droppedVoiceCount === 0`、`contextCreateCount === 1` |
| `SFX-A20` | Desktop / Mobile 双端构建 | **PASS** | `DESKTOP_EXIT=36`、`MOBILE_EXIT=36`，各分辨率 HUD 截图无重叠 |
| `SFX-MANUAL` | 人工主观听感验收 | **WAITING_USER** | 见下节人工听感确认清单（待用户实际戴耳机试听确认） |

---

## 5. 待用户确认及边界说明

1. **人工听感验收清单（`WAITING_USER`）**：
   - 撕裂声是否接近真实铝箔揉碎摩擦，而非普通白噪声；
   - 拖动撕裂速度变化时的音色与音量起伏是否自然；
   - 拆封爆破是否有足够低频冲击力，God Pack（9 钟铃）是否具有明显惊喜感；
   - 五张卡牌落定节奏感及 Secret 翻牌（6 钟铃 + 上扫噪声）是否明显高于 Common/Rare/Holo；
   - 连续点击「一键翻开」时声音是否清晰不嘈杂；
   - 整体声音风格与视觉反馈是否匹配。
2. **阶段边界与已知限制**：
   - 本阶段未引入任何 S3 功能（正式抽卡概率、保底计数、12 卡完整图鉴/收藏/NEW 徽标与存档）；
   - 原项目 `f:\proj\prism-holo-pack` 未做任何修改；
   - 真机 iOS Safari / Android 物理设备的扬声器/锁屏自动播放策略验证按 `ROADMAP` 延后至 S5 平台真机阶段。
