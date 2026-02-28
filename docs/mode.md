# mode功能

本文档描述mode功能的需求和实现。

---

## 需求
为opencode的desktop添加mode功能，实现在应用不同mode时，在对话时，额外使用mode对应的MCPs和skills。

### 功能点
#### 功能1
在packages/desktop/data下创建mode/resources目录，存储不同模式的资源，例如，default、work，结构为
```text
.
├── default/
│   ├── skills/       # skills目录，存放当前mode应用的skills文件，结构和项目中当前的skills相同
│   └── opencode.json # MCP配置文件，配置当前mode应用的MCPs，结构和项目中当前的opencode.json相同
├── work/
│   ├── skills/
│   └── opencode.json
```
mode/resources目录需要打包到desktop的安装包里。

#### 功能2
在session-header.tsx中的share（分享）按钮右边添加模式选择框，枚举值为mode/resources下的模式名称，例如，default、work

#### 功能3
启动时自动加载default mode对应的MCPs、skills，并合并到已有发现机制发现的MCPs、skills中去，需要记录哪些是mode的MCPs、skills

#### 功能4
当用户通过desktop界面的模式选择框切换模式时，动态卸载旧mode对应的MCPs、skills，然后加载新mode对应的MCPs、skills

### 约束项
 - mode的配置持久化使用persist()，保存到default.dat文件中

### 检查项
 - 保证当用户进行会话时可以应用当前mode对应的MCPs、skills
 - 用户输入/mcp时，对应的dialog-select-mcp.tsx的界面中可以看到当前mode对应的MCPs、skills

---

## 实现

### 关键文件

| 文件路径 | 说明 |
|---------|------|
| `packages/desktop/data/mode/resources/` | Mode资源目录 |
| `packages/desktop/src-tauri/tauri.conf.json` | Tauri打包配置 |
| `packages/opencode/src/mode/index.ts` | ModeManager后端实现 |
| `packages/opencode/src/server/routes/mode.ts` | Mode API路由 |
| `packages/opencode/src/server/server.ts` | Server启动时加载默认Mode |
| `packages/app/src/components/session/session-header.tsx` | Mode选择UI |

### API 端点

| 方法 | 路径 | 说明 |
|------|------|------|
| GET | `/mode` | 获取所有可用模式列表 |
| GET | `/mode/current` | 获取当前激活的模式 |
| POST | `/mode/switch` | 切换到指定模式 |

### ModeManager 接口

```typescript
// 获取可用模式列表
function getAvailableModes(): string[]

// 获取当前模式名称
function getCurrentMode(): string | null

// 获取当前模式的MCP名称列表
function getModeMcpNames(): string[]

// 加载指定模式
async function load(modeName: string): Promise<void>

// 卸载当前模式
async function unload(): Promise<void>

// 切换模式
async function switchMode(modeName: string): Promise<void>
```

### 资源路径

Mode资源在以下位置查找（按优先级）：

1. `process.env.OPENCODE_MODE_RESOURCES` 环境变量
2. Tauri打包后的资源目录：`{resourcesPath}/mode/resources`
3. 开发环境：`{projectRoot}/packages/desktop/data/mode/resources`

### MCP配置格式

每个模式的 `opencode.json` 格式与项目配置相同：

```json
{
  "mcp": {
    "my-mcp-server": {
      "type": "remote",
      "url": "https://mcp.example.com/server"
    }
  }
}
```

### Skills支持

Mode的skills存储在 `{mode}/skills/` 目录下，通过 `OPENCODE_MODE_SKILLS_PATH` 环境变量传递给技能发现机制。

---

## 实现细节

### 状态管理

Mode 的状态通过 `ModeManager` 进行管理：

```typescript
// ModeManager 内部状态
let currentMode: string | null = null        // 当前激活的模式
let modeMcpNames: Set<string> = new Set()   // 当前模式的 MCP 名称列表
let modeMcpConfigs: Record<string, Config.Mcp> = {}  // 当前模式的 MCP 配置缓存
let isLoadingMode: boolean = false           // 防止加载过程中的竞态条件
```

### MCP 生命周期管理

#### 1. State 重新初始化问题

`MCP.state` 使用 `Instance.state()` 创建，当项目切换或实例变化时会被重新初始化。为了确保 Mode MCPs 在 state 重新初始化后能自动恢复：

```typescript
// packages/opencode/src/mcp/index.ts

export async function status() {
  const s = await state()

  // 检测 Mode MCPs 是否从 state 中丢失（state 被重新初始化）
  const modeMcpNames = ModeManager.getModeMcpNames()
  const modeMcpsInState = modeMcpNames.filter(name => name in s.clients)

  if (hasModeMcps && modeMcpsInState.length < modeMcpNames.length) {
    // 1. 清理不属于当前 Mode 的旧 MCPs
    for (const [key, client] of Object.entries(s.clients)) {
      if (!(key in config) && !modeMcpNames.includes(key)) {
        await client.close()
        delete s.clients[key]
        delete s.status[key]
      }
    }

    // 2. 重新加载当前 Mode 的 MCPs
    await ModeManager.reloadModeMcp()
  }

  // 3. 只返回当前 Mode 的 MCPs
  for (const [key, status] of Object.entries(s.status)) {
    if (!(key in config)) {
      if (modeMcpNames.includes(key)) {
        result[key] = status
      }
    }
  }
}
```

#### 2. Mode 切换流程

```typescript
// ModeManager.switchMode(modeName)

async function switchMode(modeName: string) {
  // 1. 设置加载标志，防止竞态条件
  isLoadingMode = true

  try {
    // 2. 如果当前有其他 Mode，先卸载
    if (currentMode && currentMode !== modeName) {
      await unload()
    }

    // 3. 清空旧配置，设置新 Mode
    modeMcpConfigs = {}
    currentMode = modeName

    // 4. 加载新 Mode 的 MCPs
    // - 读取 {mode}/opencode.json
    // - 调用 MCP.add() 添加每个 MCP
    // - 保存配置到 modeMcpConfigs 供后续重载使用
    // - 添加名称到 modeMcpNames

    // 5. 加载新 Mode 的 Skills
    // - 设置 OPENCODE_MODE_SKILLS_PATH 环境变量
  } finally {
    isLoadingMode = false
  }
}
```

#### 3. Mode 卸载流程

```typescript
// ModeManager.unload()

async function unload() {
  // 1. 断开所有 Mode MCPs 的连接
  for (const name of modeMcpNames) {
    await MCP.disconnect(name)  // 完全删除，不保留 disabled 状态
  }

  // 2. 清空所有状态
  modeMcpNames.clear()
  modeMcpConfigs = {}
  currentMode = null
}
```

### 前端状态同步

Mode 切换后，需要确保前端 UI 立即反映最新的 MCP 列表。使用 SolidJS 的 `reconcile` 函数来强制触发响应式更新：

```typescript
// packages/app/src/components/session/session-header.tsx

const handleModeChange = async (newMode: string) => {
  const response = await fetcher(`${serverUrl}/mode/switch`, {
    method: "POST",
    body: JSON.stringify({ mode: newMode }),
  })

  if (response.ok) {
    setMode("value", newMode)

    // 使用 reconcile 确保 SolidJS 检测到变化
    const result = await globalSDK.client.mcp.status()
    if (result.data) {
      sync.set("mcp", reconcile(result.data, { key: "name" }))
    }
  }
}
```

**为什么需要 `reconcile`？**
- 直接赋值 `sync.set("mcp", result.data)` 可能不会触发深层响应式更新
- `reconcile(result.data, { key: "name" })` 会：
  - 基于 `name` 作为唯一标识比较新旧对象
  - 智能地添加新项、删除旧项、更新变化项
  - 强制触发 SolidJS 的响应式更新

### MCP 连接超时配置

Mode MCP 连接超时从默认的 30 秒增加到 60 秒，以适应较慢的 MCP 服务器启动：

```typescript
// packages/opencode/src/mcp/index.ts

const DEFAULT_TIMEOUT = 60_000  // 60 秒
```

Mode 的 MCP 配置可以覆盖此默认值：

```json
{
  "mcp": {
    "my-slow-mcp": {
      "type": "local",
      "command": ["npx", "@modelcontextprotocol/server-slow"],
      "timeout": 120000  // 120 秒
    }
  }
}
```

### 竞态条件防护

为了防止 Mode 加载过程中的竞态条件，使用 `isLoadingMode` 标志：

```typescript
// ModeManager.reloadModeMcp() 只在 Mode 加载完成后执行

export async function reloadModeMcp(): Promise<void> {
  // 如果正在加载 Mode，跳过重载
  if (isLoadingMode) {
    return
  }

  // 重新加载 Mode MCPs...
}
```

这防止了以下问题：
- Mode 切换时，`modeMcpConfigs` 被清空
- 如果此时 `reloadModeMcp()` 被调用（state 重新初始化触发）
- 可能会加载错误的或空的配置
- 使用 `isLoadingMode` 标志确保只有在 Mode 加载完成后才执行重载

---

## 使用说明

### 1. 添加新模式

在 `packages/desktop/data/mode/resources/` 下创建新目录：

```text
packages/desktop/data/mode/resources/
├── default/
│   ├── skills/
│   └── opencode.json
├── work/
│   ├── skills/
│   └── opencode.json
└── mymode/
    ├── skills/
    │   └── myskill/
    │       └── SKILL.md
    └── opencode.json
```

### 2. 配置模式MCP

编辑对应模式的 `opencode.json`，添加MCP配置：

```json
{
  "mcp": {
    "filesystem": {
      "type": "local",
      "command": ["npx", "-y", "@modelcontextprotocol/server-filesystem", "/path/to/dir"]
    }
  }
}
```

### 3. 添加模式Skills

在模式的 `skills/` 目录下添加技能：

```text
mymode/skills/
└── myskill/
    └── SKILL.md
```

SKILL.md 文件格式：

```markdown
---
name: myskill
description: My custom skill description
---

# Skill Instructions

Your skill instructions here...
```

### 4. 切换模式

在Desktop应用的session-header中，点击模式选择器（brain图标旁边）即可切换模式。

---

## 验证方法

1. 打包desktop应用：`bun run --cwd packages/desktop tauri build`
2. 启动应用后检查 `/mcp` 对话框中能看到mode对应的MCPs
3. 切换模式后，MCP列表应相应变化
4. 对话中能使用当前mode的MCPs和skills
