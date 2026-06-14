# 踩坑戒律 · Pitfalls

> **用法**：写代码前通读一遍。每一条都是从实际踩坑中提炼的执行约束。
> **添加门槛**：只记录挖出了根因 + 能提炼成一条规则的坑。命令式添加，不自动记录。

---

## RULE-01 · 本地服务端口必须处理占用与清理 · 2026-06-12

### 现象
启动时报 `EADDRINUSE: address already in use 127.0.0.1:9527`。

### 直接原因
上一次关闭 Electron 窗口时子进程未完全退出，9527 端口仍被占用。

### 根因分析
写 `server.js` 时的**错误假设**：关闭窗口 = 程序完全退出 = 端口自动释放。
实际 Electron 子进程（特别是 Node HTTP Server）不会随窗口关闭自动终止。
之所以写代码时没考虑，是因为**只关注了"启动路径"而没设计"退出路径"**。

### 戒律
**任何创建本地监听服务（HTTP/WS/Socket）的代码，必须同时：**
1. 监听 `EADDRINUSE` 错误并给出可操作的提示（而非裸崩溃）
2. 在 app `before-quit` / `will-quit` 中显式 `server.close()`
3. 启动流程设计时，同步画出"退出 → 清理 → 端口释放"路径

### 执行记录（2026-06-12）

`server.js` 已实施三级自愈策略：
1. **首次重试**：EADDRINUSE → 等 2s（TIME_WAIT 自然释放）→ 重试
2. **二次重试**：Windows 自动 PowerShell 杀端口占用进程 → 重试
3. **最终降级**：打印清晰的修复命令，不裸崩溃

### 关联
- [[RULE-02]] 进程生命周期（待补充）

---

## RULE-02 · 样式变更必须同时检查 JS 动态生成的 DOM · 2026-06-12

### 现象
命令库详情展开后的子标题仍使用 emoji（📖📋💡🔗），未跟随全局图标规范切换为 Lucide icon。

### 直接原因
改了 CSS 类名（`.cmd-detail-label` → `.content-subtitle`）和静态 HTML 中的 icon，但**漏掉了 JS 中 `innerHTML` 拼接的动态内容**。

### 根因分析
设计规范变更流程中，只验证了"静态 HTML 看起来对不对"，没有验证"JS 生成的那部分 DOM 有没有一并改"。根本问题是：**每次样式/结构变更时，没有把「搜索所有相关代码路径」作为强制环节。**

### 戒律
**任何涉及 DOM 结构、CSS 类名、图标、文案的变更，修改后必须：**
1. Grep 搜索 `innerHTML` / `insertAdjacentHTML` / `createElement` / `appendChild` 等动态 DOM 操作
2. 检查匹配结果中是否使用了旧的类名/emoji/文案
3. 同步修改所有命中位置

---

## RULE-03 · 任何时候禁止使用 emoji · 2026-06-12

### 现象
多次在 HTML、JS、注释、文案中出现 emoji 作为图标或语义标记，与 Lucide 图标体系不一致。

### 根因分析
emoji 在不同操作系统/字体下渲染效果不一致（Windows 彩色、macOS 简化、Linux 可能缺字），且无法用 CSS 统一控制颜色和大小。之前因为"方便快捷"无意识使用，没有形成绝对禁止的习惯。

### 戒律
**项目代码（HTML/JS/CSS/注释）、文案、设计文档中，任何时候禁止使用 emoji。**
图标一律用 Lucide `<i data-lucide="...">`，无合适图标时用纯文字。

### 关联
- [[RULE-01]] 启动/退出路径对称设计

---

## RULE-04 · Lucide createIcons() 后会替换 <i> 为 <svg>，禁止再 querySelector('i') · 2026-06-14

### 现象
弹窗中点击收藏星标按钮，`saveCurrentFavorite()` 从未执行。弹窗无任何 UI 错误提示。

### 直接原因
`this.querySelector('i')` 返回 `null`，`null.setAttribute(...)` 抛出 TypeError，异常发生在业务逻辑之前。

### 根因分析
Lucide `createIcons()` 将 `<i data-lucide="star">` 的 innerHTML 替换为 `<svg>...</svg>`。在某些 Lucide 版本/配置下，甚至整个 `<i>` 元素被替换。

**错误假设**：Lucide 只修改 innerHTML，`<i>` 标签本身仍可被 querySelector 找到。

实际行为：不同版本行为不一致，但 `querySelector('i')` 返回 null 是已知风险。

### 戒律
**任何在 Lucide `createIcons()` 执行之后的代码，禁止通过 `querySelector('i')` 或 `querySelector('[data-lucide]')` 查找已被 Lucide 渲染过的图标元素。**

正确做法：
1. 操作容器元素（button/div）的 class，用 CSS 驱动图标颜色/大小变化
2. 如需查找图标，用 `querySelector('svg')`（Lucide 渲染后的产物）
3. CSS 选择器同步改为 `.parent svg { ... }`，不要写 `.parent i { ... }`

### 关联
- [[RULE-02]] 样式变更检查 JS 动态 DOM（同一类"静态分析看不到运行时 DOM 变化"问题）
- [[RULE-05]] 弹窗调试必须先开 Console

---

## RULE-05 · 弹窗/副窗口调试必须第一时间打开 Console · 2026-06-14

### 现象
弹窗中 JS 异常完全静默——无红色报错弹层、无 toast、无任何用户可见提示。Bug 存在数日未被发现，直到手动 `Ctrl+Shift+I` 打开 Console 才看到 `Uncaught TypeError`。

### 根因分析
Electron 的 BrowserWindow（特别是 `frame: false` 的弹窗）没有浏览器地址栏，也没有默认的错误展示机制。JS 异常仅写入 Console，而 Console 需要手动打开。

**错误假设**：代码逻辑看起来正确 → 问题一定在 IPC/架构层 → 排查了两轮复杂方案。

**实际情况**：一个 `querySelector` 返回 null 的简单 DOM 错误，但因为 Console 没开，完全不可见。

### 戒律
**弹窗/副窗口出现任何异常行为时，第一步不是分析代码逻辑——而是打开该窗口的 DevTools Console（`Ctrl+Shift+I`），查看是否有红色错误。** 确认 Console 无异常后，再开始分析逻辑。

开发阶段建议：
1. 弹窗创建后自动 `openDevTools({ mode: 'detach' })`（调试期临时开启）
2. 关键路径加 `console.log` 而非仅依赖静态分析
3. 事件处理函数第一行加 try-catch 并 `console.error` 输出

### 关联
- [[RULE-04]] Lucide DOM 替换（本次 Bug A 的根因）
- [[RULE-02]] 样式变更检查 JS 动态 DOM

---

## RULE-06 · 启动 Electron 前必须清除 ELECTRON_RUN_AS_NODE · 2026-06-14

### 现象
启动报 `TypeError: Cannot read properties of undefined (reading 'getPath')`，`require('electron')` 返回 exe 路径字符串（`E:\...\electron.exe`）而非 API 对象。`process.type` 为 `undefined`（正常应为 `'browser'`）。

### 直接原因
环境变量 `ELECTRON_RUN_AS_NODE=1` 被设置。Electron 检测到该变量后以纯 Node.js 模式运行，不初始化原生绑定、不注册内部 `electron` 模块，`require('electron')` 穿透到 npm 包返回路径字符串。

### 根因分析
VSCode 终端或其他工具可能在会话级别设置了 `ELECTRON_RUN_AS_NODE=1`。该变量本意是让 Electron 作为 Node.js 运行时执行脚本（如构建工具集成），但会禁用整个 Electron API 层。

**错误假设**：`require('electron')` 始终返回 API 对象。实际返回什么取决于运行模式——RUN_AS_NODE 模式下 npm 包的 `index.js` 导出的字符串路径会遮蔽内置模块。

排查耗时 2+ 小时，依次误判为：
1. Electron 33 Windows 模块加载 Bug（GitHub #49034）→ 换 30.5.1 同样症状
2. `process._linkedBinding` 直接崩溃进程 → 以为是原生绑定损坏
3. 内部模块 `node:electron/js2c/browser_init` 抛出 `activateUvLoop is not a function` → 以为是运行时未就绪

最终在环境变量排查中发现 `$env:ELECTRON_RUN_AS_NODE=1`。

### 戒律
**项目启动脚本（`npm start` / `npm dev` / `npm run xxx`）必须在启动 Electron 前显式清除 `ELECTRON_RUN_AS_NODE`。**

```powershell
$env:ELECTRON_RUN_AS_NODE = $null; & '.\node_modules\electron\dist\electron.exe' .
```

检查清单：
1. `package.json` 中所有调用 Electron 的脚本是否清除了该变量
2. 排查 `require('electron')` 异常时，**第一时间检查 `$env:ELECTRON_RUN_AS_NODE`**，而非分析代码逻辑
3. 确认 `process.type === 'browser'`（主进程）或 `'renderer'`（渲染进程）

### 关联
- [[RULE-05]] 弹窗调试必须先开 Console（同类：排查方向被错误假设误导）
- [[RULE-01]] 启动退出路径对称设计（同类：只关注启动路径而忽略运行时环境）
