# CLAUDE.md — ReadCode 项目工作指引

## 项目概述

ReadCode 是一个面向 VibeCoding 初学者的代码阅读桌面工具。用户在 VSCode 中选中代码 → 按 Ctrl+R → 弹出 Swiss Design 风格解释卡片。产品形态为独立 .exe（Electron + Monaco Editor），不依赖 VSCode 运行，通过桥接扩展与 VSCode 通信。

## 标准文件路径

所有项目标准文档位于 `docs/` 目录，开发日志位于 `devlog/` 目录。

| 文档 | 路径 | 用途 |
|------|------|------|
| 需求规格 | [docs/01-需求规格.md](docs/01-需求规格.md) | 产品定位、功能需求、非功能需求、语言规划 |
| 技术架构 | [docs/02-技术架构.md](docs/02-技术架构.md) | 技术栈选型、系统架构图、数据流、组件模块、风险对策 |
| 设计规范 | [docs/03-设计规范.md](docs/03-设计规范.md) | Swiss Design 规范、色彩/字体/间距、弹窗卡片布局、框选交互、双窗口布局、收藏系统、高频统计、边界情况（共十二章） |
| 开发计划 | [docs/04-开发计划.md](docs/04-开发计划.md) | 6 个 Phase、每个 Phase 的任务拆分与产出 |
| 开发日志 | [devlog/](devlog/) | 每日开发记录（yyyy-mm-dd.md 格式），记录完成事项与待办 |
| README | [README.md](README.md) | 项目总览 |

## 工作机制

### R0 → R1 → R2 三阶段

本项目使用 `zytskill` 技能的角色分工：

| 角色 | 职责 |
|------|------|
| **R0 · 导师** | 规划路径、梳理需求、做决策。不写代码，只定标准。 |
| **R1 · 秘书** | 搜索案例、竞品、参考。只搜不做。 |
| **R2 · 伙伴** | 按 R0 确定的规范写代码。不超出规范范围。 |

**当前状态**：R0 四个阶段（Research / Analysis / Design / Architecture）已全部关闭。准备进入 R2 编码。

### 关键决策速查

| 决策项 | 结论 |
|--------|------|
| 产品形态 | 独立 .exe（Electron） |
| 编辑器 | 不内置 Monaco，用户在 VSCode 中编码 |
| VSCode 通信 | 桥接扩展（HTTP localhost:9527），降级模式剪贴板 |
| 代码解析 | Tree-sitter WASM（本地 AST） |
| AI 后端 | OpenAI / Claude / Ollama 可切换 |
| 打包 | electron-builder |
| 设计风格 | Swiss Design · 白色圆角卡片 |
| 交互 | VSCode 中选中 → Ctrl+R → 弹窗 |
| 弹窗定位 | 屏幕坐标，智能浮动（右→下→左→上） |
| 主窗口 | 左右布局 48px 左侧栏，最小化到托盘 |
| Phase 1 语言 | JavaScript / TypeScript + Python |

### 开发原则

1. 每个 Phase 结束产生可运行的版本（可打断、可测试）
2. 先跑通再打磨（功能优先，UI 精调在 Phase 5）
3. AST 结构信息优先于 AI 解释（离线可用 > 在线依赖）
4. 每完成一个任务记录到 `devlog/`

### 新功能讨论

当用户提出新功能或需求变更时：
- 如功能已在规范中 → R2 直接实现
- 如功能超出规范范围 → 切回 R0 评估，走 Research → Analysis → Design → Architecture 流程，更新对应标准文档后再进入 R2

### 设计规范更新

任何 UI/UX 变更必须在 [docs/03-设计规范.md](docs/03-设计规范.md) 中同步更新。设计规范是 UI 实现的唯一依据。
