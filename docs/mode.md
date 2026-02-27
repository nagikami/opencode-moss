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
