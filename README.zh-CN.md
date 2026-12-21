<p align="center">
  <img src="src-tauri/icons/128x128@2x.png" width="96" height="96" alt="Nice Diff Logo" />
</p>

<h1 align="center">Nice Diff</h1>

<p align="center">
  <strong>独立于 IntelliJ IDEA 的跨平台轻量级 2-Way 对比 &amp; 3-Way 合并工具</strong><br/>
  基于 Tauri v2 (Rust) + React + TypeScript + CodeMirror 6 构建
</p>

<p align="center">
  <a href="./README.md">English</a> ·
  <a href="./CHANGELOG.md">更新日志</a> ·
  <a href="./CONTRIBUTING.md">参与贡献</a> ·
  <a href="./LICENSE">MIT 协议</a>
</p>

---

## 为什么做 Nice Diff？

IntelliJ IDEA 的代码对比与三方合并工具一直是开发者心中体验最好的一档：流畅的弧形连接带、行内逐字精准高亮、锚点同步滚动、魔棒一键解决非冲突变更以及顺手的 `F7` / `Shift+F7` 导航。但平时只想跑一次 `git difftool` 或 `git mergetool` 时，启动完整的 IDEA 显得过于沉重。

**Nice Diff** 将 IDEA 的核心 Diff 与 Merge 体验独立封装成了一个 **仅约 12 MB 的跨平台原生桌面客户端**，毫秒级启动，开箱即用对接 `git difftool` 与 `git mergetool`，支持 **macOS / Windows / Linux**。

### 界面预览与核心亮点

**1. 2-Way 双栏对比（Darcula 暗色）**：自动识别并展示 Git 分支标签（`main (HEAD)` / `feature/...`）、蓝/绿/灰语义差异着色、中英文行内逐字精准高亮、内置 **JetBrains Mono** 等宽连字字体、零撕裂 Retina `<canvas>` 弧形贝塞尔连接带与右侧全局概览标尺：

<p align="center">
  <img src="docs/screenshots/diff-side-by-side.png" alt="Nice Diff — 2-Way 双栏对比（Darcula 暗色）" width="100%" />
</p>

**2. 3-Way 三方合并（`git mergetool`）**：`Local | Result | Remote` 经典三栏布局、左右双贝塞尔连接带、支持字符/词/行粒度的红色冲突高亮、`>> / << / ×` 逐块决断、采纳一侧后的 IDEA 斜向下追加箭头（`↘`/`↙`）、**Resolve Non-Conflicting** 魔棒一键解决非冲突变更与统一撤销/重做：

<p align="center">
  <img src="docs/screenshots/merge-three-way.png" alt="Nice Diff — 3-Way 三方合并" width="100%" />
</p>

**3. 独立单文件提交历史（`nice-diff history <file>`）**：无需先打开对比或合并，直接进入全屏一体化四页签工作区（`File History` | `Code` | `Selection (-L)` | `Code Search (-S)`），完整追踪文件历史（`git log --follow`），支持分支切换、上下拖拽记忆分隔条、`Changes Only` 上下文折叠与 Retina 弧形贝塞尔 Ribbon 连接带：

<p align="center">
  <img src="docs/screenshots/file-history.png" alt="Nice Diff — 独立单文件提交历史" width="100%" />
</p>

**4. 选中代码查看提交历史（右键 / `Cmd+Shift+H`）**：在任意 Diff 或 Merge 面板选中代码行即可执行行级 `git log -L`，自动匹配该侧分支/引用（`HEAD` / 分支名 / `MERGE_HEAD`）并自动映射工作区偏移行号，支持 `-S` 代码内容反查与带贝塞尔 Ribbon 的左右同步字符级对比：

<p align="center">
  <img src="docs/screenshots/selection-history.png" alt="Nice Diff — 选中代码提交历史" width="100%" />
</p>

**5. 查看当次完整提交（Full Commit Inspector）**：一键切换 **Full Commit**（或双击任意提交行），左侧展示该次提交所有改动文件（`M / A / D / R` 状态徽标 + `+增 -删` 统计，支持拖拽调宽），右侧展示带贝塞尔 Ribbon 的完整文件对比与 `↑ / ↓` 变更跳转：

<p align="center">
  <img src="docs/screenshots/full-commit.png" alt="Nice Diff — 查看完整提交" width="100%" />
</p>

<details>
<summary><strong>点击查看 IntelliJ Light 亮色主题预览</strong></summary>
<br/>
<p align="center">
  <img src="docs/screenshots/diff-light.png" alt="Nice Diff — IntelliJ Light 亮色主题" width="100%" />
</p>
</details>

### 与传统对比工具相比的特色

| 对比维度 | 传统对比工具 | Nice Diff |
|---|---|---|
| **块级对齐方式** | 往往在单侧插入大块斜线空白占位（`////`），浪费视野 | 保持左右代码紧凑完整，通过 **Retina 弧形贝塞尔连接带** 直观串联 |
| **改动语义区分** | 新增与修改常混用同一种底色，一眼难区分 | 清晰语义配色（**蓝**=修改 / **绿**=新增 / **灰**=删除，**红**=三方冲突） |
| **行内高亮精度** | 整行泛色或较粗的整词高亮 | **两阶段逐字级高亮**，精确到每一个字符（完整支持中文与 Emoji） |
| **Git 深度融合** | 仅显示 `/tmp/git-blob-xxx` 临时路径，无法查历史 | **分支名徽标**、悬停完整路径 + 一键打开目录、**选中行提交历史 & 完整提交检视** |
| **字体与颜值** | 无语法高亮或老旧界面风格 | **Darcula 暗色 + IntelliJ 亮色**，**内置 JetBrains Mono** + 自由切换本机字体/字号/连字，14+ 语言高亮 |
| **体积与定位** | 完整 IDE（上 GB、冷启动慢）或付费商业软件 | **仅约 13 MB 原生应用**，毫秒启动，**MIT 开源免费** |

## 核心特性

### 2-Way 文件对比（只读展示）
- **双栏（Side-by-Side）与单栏（Unified）视图**一键切换。
- **Retina `<canvas>` 弧形贝塞尔连接带**：滚动、缩放时 60fps 实时重绘，彻底杜绝撕裂残影。
- **IDEA 风格行内逐字高亮（默认）**：多行修改块先做相似度行配对，再以未变更词为锚点细化到**每一个字符**（完整支持中文与 Emoji 的 UTF-16 精确偏移）。
- **纵向 + 横向双向同步滚动**：纵向基于锚点分段线性对齐，横向左右滚动同样保持同步。
- **Git 感知文件头**：`git difftool` 唤起时自动展示清晰分支标签而非临时目录；鼠标悬停文件名查看完整路径，一键在 Finder / 文件管理器中定位文件。
- **纯只读安全展示**：文件对比模式严格只读，杜绝误改原文件；同时内置「Blank Text Compare」空白文本粘贴对比入口。
- **智能差异导航与边界美化**：打开自动定位第一处差异；仅存在 0 或 1 处差异时自动禁用上/下一个按钮；纯增删块自动对齐至空行。

### 3-Way 三方合并（`git mergetool`）
- **经典 IDEA 三栏布局**：`Local（左侧只读） | Result（中间可编辑结果） | Remote（右侧只读）`，左右两侧各配一条实时 Retina 贝塞尔连接带。
- **魔棒一键解决非冲突变更（Resolve Non-Conflicting）**：单次原子操作自动合并全部 `LeftOnly`、`RightOnly` 和 `BothSame` 改动，只留下真正的红色冲突块供人工处理。
- **逐块灵活决断**：支持 `>>`（采纳左侧）、`<<`（采纳右侧）、`×`（忽略）；采纳冲突一侧后，另一侧自动变为 IDEA 风格斜向下追加箭头（`↘`/`↙`）方便保留双方；当冲突另一侧为空/删除时，操作一侧后自动完成双侧决断并显示虚线引导线。
- **统一撤销/重做与偏好记忆**：`Cmd/Ctrl+Z` / `Shift+Z` 原子回滚中间文本与冲突连线状态；高亮粒度、主题与字体偏好在连续多文件 `git mergetool` 任务间自动保持。
- **完整的 `git mergetool` 退出码协议（`trustExitCode = true`）**：点击 **Apply & Finish** 写回 `$MERGED`（保留原编码与换行符）并以退出码 `0` 退出；点击 **Abort** 或直接关窗则以退出码 `1` 退出，避免 Git 误判冲突已解决。

### 独立单文件历史、选中代码历史 & 完整提交检视
- **独立单文件代码历史工作区（`nice-diff history`）**：无需先打开对比或合并，通过命令行（`nice-diff history <file>` / `nice-diff history <file>:40-65` / `nice-diff history <file> -S "代码片段"`）、Welcome 页 **File Code History** 或直接拖入单个文件即可进入全屏一体化四页签视图（`File History` | `Code` | `Selection (-L)` | `Code Search (-S)`），支持分支切换、当前行实时 Git Blame 胶囊及一键 `Diff vs HEAD` / `Compare w/ Current` 跳转 2-Way Diff。
- **整文件完整历史（`git log --follow`）**：追踪文件跨重命名的全部历史提交（带 `A/M/R` 徽标），默认折叠长段未改动上下文（`Changes Only` / `Full File` 一键切换），并配备与主视图一致的 **Retina 弧形贝塞尔 Ribbon 连接带**。
- **选中行历史 + 自动行号映射 + Pickaxe（`-S`）内容反查**：在 Diff / Merge / 单文件代码视图拖选任意行后右键或按 `Cmd/Ctrl + Shift + H` 即可追溯 `git log -L`；自动将工作区编辑后的偏移行号折算回 `<git_ref>` 真实行号，遇到未提交新增或被删改移动的代码可一键切换 `-S` 按代码内容在单文件或全仓库反查。
- **完整提交检视 & 可拖拽记忆分隔条**：一键切换 **Full Commit**（或双击提交行）浏览当次提交全部改动文件（`A/M/D/R` + `+增 -删`），上下提交列表与对比区、左侧文件栏均支持自由拖拽调整大小并自动持久化记忆（双击复位）。

### 字体排版、对比策略与语言支持
- **内置 JetBrains Mono + 工具栏排版设置（`T` 按钮）**：开箱即享官方原版 **JetBrains Mono**（SIL OFL 1.1），并支持切换预设字体、输入任意本机已装字体（如 `Berkeley Mono`、`Maple Mono`）、调节字号（`10px–22px`）及开关编程连字（`=> != ===`）。
- **空白策略**：`Do not ignore` / `Trim whitespaces` / `Ignore whitespaces` / `Ignore whitespaces & empty`。
- **高亮粒度**：`Highlight chars (IDEA)` / `Highlight words` / `Highlight lines` / `Do not highlight`。
- **Diff 算法**：`Myers` 与 `Patience` 自由切换。
- **按需懒加载语法高亮**：TypeScript、JavaScript、Rust、Python、Java/Kotlin、Go、C/C++、JSON、YAML、HTML、CSS、Markdown、SQL、XML。
- **多编码与换行符保留**：自动识别 `UTF-8`、`UTF-8 BOM`、`UTF-16LE/BE`、`GB18030`、二进制文件与 `LF` / `CRLF` / `CR`。

## 常用快捷键

| 快捷键 | 功能 |
|---|---|
| `F7` / `Alt + ↓` | 跳至下一个差异 / 未解决冲突 |
| `Shift + F7` / `Alt + ↑` | 跳至上一个差异 / 未解决冲突 |
| `Cmd / Ctrl + Shift + H` | 查看选中代码的 Git 提交历史 |
| `Cmd / Ctrl + F` | 在当前面板内搜索 |
| `Cmd / Ctrl + Z` / `Shift+Z` | 撤销 / 重做（Merge 中间结果与冲突状态） |
| `Cmd / Ctrl + S` | 保存并完成合并（Merge 模式） |

## 安装方式

### 直接下载安装包（GitHub Releases）

前往仓库右侧 **Releases** 页面下载对应系统的安装包：
- **macOS（Apple Silicon / Intel）**：`.dmg`
- **Windows**：`.exe`（NSIS）或 `.msi`
- **Linux**：`.AppImage` 或 `.deb`

> **macOS 提示**：若开源版未配置 Apple 签名证书，首次打开 `.dmg` 安装的应用如遇系统安全提示，执行一次即可放行：
> ```bash
> xattr -cr "/Applications/Nice Diff.app"
> ```

### 从源码构建

环境要求：**Node.js `>= 20`**、**Rust**（[rustup](https://rustup.rs/)）及对应平台的 Tauri v2 系统依赖。

```bash
git clone https://github.com/graysonjphoenix/nicediff.git
cd nicediff

npm install
npm run tauri build
```

> macOS 快速构建 `.app`（跳过 `.dmg`）：`npm run tauri build -- --bundles app`

### 安装桌面应用与 `nice-diff` 命令

macOS 推荐安装到 `/Applications` 并自动链接 `.app/Contents/MacOS/nice-diff` 到 `/usr/local/bin/nice-diff`（确保 CLI / Git 唤起时 Dock 显示正式图标）：

```bash
sudo ./scripts/install-cli.sh --install-app
```

## 接入 `git difftool` 与 `git mergetool`

一键配置 Git：

```bash
# 配置 git difftool
git config --global diff.tool nicediff
git config --global difftool.nicediff.cmd 'nice-diff "$LOCAL" "$REMOTE"'
git config --global difftool.prompt false

# 配置 git mergetool（三方合并）
git config --global merge.tool nicediff
git config --global mergetool.nicediff.cmd 'nice-diff merge "$LOCAL" "$REMOTE" "$BASE" "$MERGED"'
git config --global mergetool.nicediff.trustExitCode true
git config --global mergetool.keepBackup false
```

或手动写入 `~/.gitconfig`：

```gitconfig
[diff]
    tool = nicediff
[difftool "nicediff"]
    cmd = nice-diff "$LOCAL" "$REMOTE"
[difftool]
    prompt = false

[merge]
    tool = nicediff
[mergetool "nicediff"]
    cmd = nice-diff merge "$LOCAL" "$REMOTE" "$BASE" "$MERGED"
    trustExitCode = true
[mergetool]
    keepBackup = false
```

命令行用法：

```bash
# 双栏对比两个文件
nice-diff path/to/old.ts path/to/new.ts
nice-diff diff a.rs b.rs --title-left "HEAD" --title-right "Working Tree"

# 三方合并
nice-diff merge local.ts remote.ts base.ts merged.ts

# 独立查看单文件 / 选中行 / 代码片段 Git 提交历史
nice-diff history src/app.ts
nice-diff history src/app.ts:40-65
nice-diff history src/app.ts -S "downloadDimensionDetail"

# Git 日常工作流
git difftool
git mergetool
```

## 路线图（Roadmap）

- [x] **v0.1.0**：只读 2-Way 双栏/单栏对比、3-Way 三方合并（魔棒 + 双弧形连接带）、CLI + `git difftool` + `git mergetool`。
- [ ] **v0.2.0**：目录 / 文件夹递归树形对比与多文件标签页。

## 开源协议

本项目基于 [MIT License](./LICENSE) 开源。

内置打包的 [JetBrains Mono](https://www.jetbrains.com/lp/mono/) 字体文件（`src/assets/fonts/jetbrains-mono/`）遵循 [SIL Open Font License 1.1](./src/assets/fonts/jetbrains-mono/OFL.txt) 开源协议。
