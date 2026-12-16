# PMO Kanban

A multi-bot PMO Kanban board plugin for [Orca](https://orca.dev), built on top of [`ablause/orca-bot-inbox`](https://github.com/ablause/orca-bot-inbox) (MIT License).

Track every open item and recent completion across local and paired-server Orca bots in one place — with **Inbox**, **Kanban**, and **Workstream Swimlanes** views in the right sidebar, plus a full-width **`.pmoboard` custom editor tab** in Orca's main editor area.

![PMO Kanban board organizing multi-bot items across status columns and workstream swimlanes](assets/cover.png)

## Features

- **Three Views + Full-Width `.pmoboard` Tab**:
  - **Inbox**: fast Needs-you triage list (deadlines first, then oldest) with collapsible groups.
  - **Kanban**: status columns (`Needs you` | `In progress` | `Waiting` | `Planned` | optional `Done (7d)`).
  - **Swimlanes**: user-configured Workstream Swimlanes × Statuses with per-lane counts (`needs you`, `active`, `waiting`, `done`) and expandable cards.
  - **Wide Editor Tab**: create a **PMO Kanban Board** (`.pmoboard`) from Orca's tab bar `+` menu or command palette to open the live board across the full main editor area.
- **User-Configurable Workstream Swimlanes**:
  - Starts cleanly with zero hardcoded lanes — automatically groups by Orca's native **Bot Groups** (plus individual ungrouped bots) out of the box.
  - Built-in **Swimlane Config Modal** to create, rename, color, reorder, and delete swimlanes, pick discovered bots via clickable chips, add optional fallback keywords (matched against item title / chat title), and **Export / Import JSON** in one click.
  - Also configurable via the `swimlanesJson` plugin setting; unmatched items automatically land in **Unassigned** / **未分组**.
- **Inline Needs-you Replies & Triage** (preserved from `Bot Inbox`):
  - Expand any card to see bot questions, suggested replies (recommended first and starred), `Other…` custom reply input, **4-second Undo**, multi-question stepping, **Snooze** (tomorrow / Monday / next week at 9 AM), linked GitHub PR badges with CI status, Markdown descriptions, activity history, and one-click **Open chat**.
  - Full keyboard support (`J`/`K`, `1`–`9`, `Enter`, `←`/`→`, `R`, `C`, `?`).
- **7-Day Done Window (`Done (7d)`)**:
  - Configurable `doneWindowDays` setting (`0`–`30`, default `7`; `0` disables Done fetching).
  - Bounded single-page fetch (`--status done --limit 30`) loaded asynchronously off the critical path with TTL caching so open items paint instantly.
- **Real-Time Workspace & Worker Health Strip**:
  - Top health strip displaying live **working agents**, **idle non-bot-home worktrees (24h)**, and **needs-you** counts from `orca worktree ps --since 24h --json`.
  - Click to expand the health drawer listing active workers and stale idle worktrees, and jump directly to any workspace.
- **Native Localization**: English (`en`), Simplified Chinese (`zh` / `简体中文`), French (`fr`), and Korean (`ko`), auto-detected from system locale by default.
- **Side-by-Side Coexistence**: Uses distinct plugin ID (`pmo-kanban`), panel ID, status bar ID (`pmo-needs-you`), command IDs, and storage keys so it installs cleanly alongside `ablause.bot-inbox`.

## Install

Requires Orca `>=1.4.265` with at least one bot.

```sh
orca plugin install liujin112/orca-pmo-kanban
```

Orca will display the plugin's requested permissions and ask you to approve them. Once enabled, open **PMO Kanban** in the right sidebar (or click the **PMO** counter in the status bar), or open a full-width board via **`+` -> PMO Kanban Board** (`.pmoboard`).

## Custom Swimlanes JSON Example

Click the sliders icon in the board header (or paste into Settings → Plugins → **PMO Kanban** → **Workstream swimlanes (JSON)**):

```json
[
  {
    "id": "product",
    "name": "Product & UI",
    "color": "blue",
    "bots": ["frontend-bot"],
    "keywords": ["ui", "design", "checkout"]
  },
  {
    "id": "data-ml",
    "name": "Data & ML",
    "color": "emerald",
    "bots": ["data-bot"],
    "keywords": ["dataset", "pipeline", "eval"]
  },
  {
    "id": "research",
    "name": "Research",
    "color": "violet",
    "bots": ["research-bot"],
    "keywords": ["paper", "benchmark"]
  },
  {
    "id": "platform",
    "name": "Platform",
    "color": "amber",
    "bots": ["infra-bot"]
  }
]
```

Allowed palette colors: `blue`, `emerald`, `violet`, `amber`, `rose`, `cyan`, `slate` (or a `#RGB` / `#RRGGBB` hex value).

## 中文快速上手

1. **安装插件**（需 Orca `>=1.4.265`）：

   ```sh
   orca plugin install liujin112/orca-pmo-kanban
   ```

2. **切换中文界面**：默认跟随系统语言自动切换为 **简体中文**；也可在 `Settings → Plugins → PMO Kanban → Language` 中手动选择 **简体中文**。
3. **三种视图 + 宽屏标签页**：
   - 在右侧边栏打开 **PMO 看板**，可在顶部切换 **收件箱 / 看板 / 泳道** 视图，并一键开关 **已完成 (7天)** 列。
   - 如需宽屏全览，可在主编辑区标签栏点击 **`+` → PMO Kanban Board** 新建 `.pmoboard` 标签页。
4. **自定义业务线泳道**：
   - 默认不内置任何私人泳道，开箱即自动按 Orca 原生机器人分组展示。
   - 点击右上角配置图标即可可视化增删泳道、勾选机器人、配置兜底关键词，并支持一键 **导出 / 导入 JSON**。
5. **工作区健康状态条**：顶部实时展示运行中 Agent 数量、近 24 小时空闲工作树与待处理数，点击即可展开列表并跳转对应工作区。

## What It Is Allowed to Do

PMO Kanban runs as a `trusted-worker` plugin so its Node worker can invoke the local `orca` CLI and read bot avatars from disk:

- **Bot items**: runs read-only `orca bot list`, `orca bot item list` (open items + optional single bounded page of recent `--status done` items), and `orca bot item show` on expand. Never closes, edits, or reassigns items.
- **Bot groups**: reads Orca's local `orchestration.db` in read-only mode to display Orca bot groups and jump to group conversations; never writes to it.
- **Worktree health**: runs read-only `orca worktree ps --since 24h --json` to display active workers and idle worktrees.
- **Inline replies**: sends only the explicit reply you choose or type via `orca orchestration send --from plugin:pmo-kanban` to the owning bot's item chat, after re-verifying the item still needs your answer.
- **Orca capabilities**: `workspace:read` and `workspace:write` (open bot chats and workspaces from the health drawer), `agent:read` (refresh when agent status settles), `notifications:show` (new Needs-you arrivals), `storage:own` (snoozes, seen items, swimlane config, view preference), `settings:own` (language, default view, Done window, optional swimlanes JSON).

It makes no network requests and collects no telemetry.

## Develop

```sh
npm ci
ORCA_VERSION=1.4.272 scripts/orca-types.sh .
npm run check
npm test
orca plugin validate . --json
```

`npm install` writes no symlinks (see `.npmrc`), as Orca refuses plugin directories containing symlinks.

## Attribution & License

Derived from [`ablause/orca-bot-inbox`](https://github.com/ablause/orca-bot-inbox) by [ablause](https://github.com/ablause).  
Released under the [MIT License](LICENSE). Bundled Preact, htm, and Lucide icon paths retain their respective licenses in `src/vendor`.
