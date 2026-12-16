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

### 界面预览

**2-Way 双栏对比（Darcula 暗色）**：语义化蓝/绿/灰差异着色、中英文行内逐字精准高亮、无斜线空白占位的平滑弧形贝塞尔连接带与右侧全局差异概览标尺：

<p align="center">
  <img src="docs/screenshots/diff-side-by-side.png" alt="Nice Diff — 2-Way 双栏对比（Darcula 暗色）" width="100%" />
</p>

**3-Way 三方合并（`git mergetool`）**：`Local | Result | Remote` 经典三栏布局、左右双贝塞尔连接带、红色冲突高亮、`>> / << / ×` 逐块决断与 **Resolve Non-Conflicting** 魔棒一键解决非冲突变更：

<p align="center">
  <img src="docs/screenshots/merge-three-way.png" alt="Nice Diff — 3-Way 三方合并" width="100%" />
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
| **块级对齐方式** | 往往在单侧插入大块斜线空白占位（`////`），浪费视野 | 保持左右代码紧凑完整，通过 **平滑弧形贝塞尔连接带** 直观串联 |
| **改动语义区分** | 新增与修改常混用同一种底色，一眼难区分 | 清晰语义配色（**蓝**=修改 / **绿**=新增 / **灰**=删除，**红**=三方冲突） |
| **行内高亮精度** | 整行泛色或较粗的整词高亮 | **两阶段逐字级高亮**，精确到每一个字符（完整支持中文与 Emoji） |
| **阅读与颜值** | 无语法高亮或老旧界面风格 | 现代 **Darcula 暗色 + IntelliJ 亮色**，14+ 语言按需语法高亮 |
| **体积与定位** | 完整 IDE（上 GB、冷启动慢）或付费商业软件 | **仅约 12 MB 原生应用**，毫秒启动，**MIT 开源免费** |

## 核心特性

### 2-Way 文件对比（只读展示）
- **双栏（Side-by-Side）与单栏（Unified）视图**一键切换。
- **弧形 SVG 贝塞尔连接带**：滚动、缩放时 60fps 实时重绘，直观串联左右差异块。
- **IDEA 风格行内逐字高亮（默认）**：多行修改块先做相似度行配对，再以未变更词为锚点细化到**每一个字符**（完整支持中文与 Emoji 的 UTF-16 精确偏移）。
- **锚点分段线性同步滚动**：即使单侧新增/删除大量代码，未变更对齐行依然保持居中同步。
- **纯只读安全展示**：文件对比模式严格只读，杜绝误改原文件；同时内置「Blank Text Compare」空白文本粘贴对比入口。
- **智能差异导航**：打开后默认自动定位到第一处差异；仅存在 0 或 1 处差异时自动禁用「上一个 / 下一个」按钮与快捷键。
- **差异边界美化**：自动将纯新增/删除块边界对齐到空行，避免函数插入切裂在上一行的 `}` 上。
- **右侧全局差异概览标尺**、**折叠未变更代码块**以及 **Darcula 暗色 & IntelliJ 亮色**双主题。

### 3-Way 三方合并（`git mergetool`）
- **经典 IDEA 三栏布局**：`Local（左侧只读） | Result（中间可编辑结果） | Remote（右侧只读）`，左右两侧各配一条实时贝塞尔连接带。
- **魔棒一键解决非冲突变更（Resolve Non-Conflicting）**：单次原子操作自动合并全部 `LeftOnly`、`RightOnly` 和 `BothSame` 改动，只留下真正的红色冲突块供人工处理。
- **逐块灵活决断**：支持 `>>`（采纳左侧）、`<<`（采纳右侧）、`×`（忽略），并还原 IDEA 经典的 **采纳一侧后继续追加另一侧（保留双方）** 交互，中间面板支持完整 `Cmd/Ctrl+Z` 撤销重做。
- **完整的 `git mergetool` 退出码协议（`trustExitCode = true`）**：点击 **Apply & Finish** 写回 `$MERGED`（保留原编码与换行符）并以退出码 `0` 退出；点击 **Abort** 或直接关窗则以退出码 `1` 退出，避免 Git 误判冲突已解决。

### 对比策略与语言支持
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
| `Cmd / Ctrl + F` | 在当前面板内搜索 |
| `Cmd / Ctrl + Z` / `Shift+Z` | 撤销 / 重做（Merge 中间结果面板） |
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

# Git 日常工作流
git difftool
git mergetool
```

## 路线图（Roadmap）

- [x] **v0.1.0**：只读 2-Way 双栏/单栏对比、3-Way 三方合并（魔棒 + 双弧形连接带）、CLI + `git difftool` + `git mergetool`。
- [ ] **v0.2.0**：目录 / 文件夹递归树形对比与多文件标签页。

## 开源协议

本项目基于 [MIT License](./LICENSE) 开源。
