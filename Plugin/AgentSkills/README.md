# AgentSkills 插件 (优化版)

> 版本：2.1.0 | 更新：2026-04-30

## 简介

AgentSkills 是一个 VCP 插件，实现了 Agent Skills 开放标准。本版本借鉴了 OpenClaw 的优秀设计，为个人用户提供更稳定、更安全的技能运行环境。

## 核心功能

### 1. 技能格式标准化

- 支持 **SKILL.md** 格式（兼容 OpenClaw）
- 优先使用 SKILL.md，向下兼容 skill.json
- 内置 frontmatter 解析器（无外部依赖）

### 2. 运行时资格检查

- **平台检查**：限制技能只在特定系统运行
- **二进制检查**：验证所需命令是否存在
- **环境变量检查**：检查必需的配置项

### 3. 安全增强

- **路径安全**：防止路径遍历攻击
- **环境变量隔离**：技能环境独立，自动恢复
- **三级安全预设**：basic / standard / strict
- **危险变量黑名单**：防止环境注入

### 4. 技能安装机制

- **常用包管理器支持**：brew / npm / pip
- **自动检测可用性**
- **友好安装提示**

### 5. 增强的子技能推断

- 智能匹配 action 名称
- 启发式推断子技能
- 提高任务执行效率

### 6. 大文件支持

- 自动检测大文件（>10MB）
- 延长超时配置（300秒）
- 支持批量操作

## 技能目录

AgentSkills 插件使用 **VCP 全局 skills 目录**（`VCPToolBox/skills/`）作为默认技能扫描路径。

**路径优先级：**
1. **VCP 全局 skills 目录**（`VCPToolBox/skills/`）- 优先使用
2. **插件自带 skills 目录**（`Plugin/AgentSkills/skills/`）- 备用

## 可用技能

| 技能名称 | 说明 | 功能 |
|----------|------|------|
| `bilibili-all-in-one` | B站全能工具 | 获取视频信息、下载视频等 |
| `Word / DOCX` | Word 文档操作 | 创建、读取、编辑 .docx 文件 |
| `Excel / XLSX` | Excel 表格操作 | 读写 .xlsx 文件 |
| `pdf-processing` | PDF 处理 | 提取文本、合并 PDF 等 |
| `code-review` | 代码审查 | 自动审查代码变更 |
| `test-github` | GitHub 测试 | 技能格式验证工具 |

## 快速开始

### 1. 基本使用

在 VCP 对话中直接使用技能，无需任何配置！

```
用户：帮我获取这个B站视频的信息并保存到Excel
→ Agent 自动调用：
  1. bilibili-all-in-one（获取信息）
  2. Excel / XLSX（保存文件）
```

### 2. 手动调用（开发调试）

如果你需要手动测试，可以使用以下 API：

```javascript
const AgentSkills = require('./AgentSkills');
const path = require('path');

// 配置
const config = {
    DebugMode: true,  // 开启调试日志
    SkillsDir: './skills',
    PROJECT_BASE_PATH: path.resolve(__dirname)
};

// 初始化
AgentSkills.initialize(config);

// 等待初始化完成（可选）
await new Promise(resolve => setTimeout(resolve, 2000));
```

#### 功能 1：发现可用技能

```javascript
const result = await AgentSkills.processToolCall({
    command: 'discover-skills'
});

console.log('发现的技能:', result.skills);
```

#### 功能 2：执行技能

```javascript
// 示例：创建一个 Word 文档
const result = await AgentSkills.processToolCall({
    command: 'execute-skill-script',
    skill_name: 'Word / DOCX',
    script_name: 'main.py',
    action: 'create_document',
    file_path: 'output.docx'
});
```

#### 功能 3：获取技能详细信息

```javascript
const result = await AgentSkills.processToolCall({
    command: 'get-skill-info',
    skill_name: 'pdf-processing'
});
```

## 详细 API 说明

### processToolCall()

主 API，用于执行技能操作。

**参数：**

| 参数 | 类型 | 必填 | 说明 |
|------|------|------|------|
| command | string | 是 | 执行命令类型 |
| skill_name | string | 否 | 技能名称 |
| script_name | string | 否 | 脚本文件名 |
| action | string | 否 | 操作类型 |
| [其他] | * | 否 | 技能所需的其他参数 |

**支持的 commands：**

| command | 说明 |
|---------|------|
| `discover-skills` | 发现所有可用技能 |
| `load-skill` | 加载技能指令到上下文 |
| `execute-skill-script` | 执行技能脚本（主要方式） |
| `get-skill-info` | 获取技能详细信息 |

### execute-skill-script 调用示例

#### 示例 1：Word 文档操作

```javascript
// 创建文档
await AgentSkills.processToolCall({
    command: 'execute-skill-script',
    skill_name: 'Word / DOCX',
    script_name: 'main.py',
    action: 'create_document',
    file_path: 'document.docx'
});

// 添加段落
await AgentSkills.processToolCall({
    command: 'execute-skill-script',
    skill_name: 'Word / DOCX',
    script_name: 'main.py',
    action: 'add_paragraph',
    file_path: 'document.docx',
    text: '这是一段测试内容'
});

// 批量添加段落（新功能）
await AgentSkills.processToolCall({
    command: 'execute-skill-script',
    skill_name: 'Word / DOCX',
    script_name: 'main.py',
    action: 'add_paragraphs',
    file_path: 'document.docx',
    paragraphs: ['第一段', '第二段', '第三段']
});
```

#### 示例 2：Excel 表格操作

```javascript
// 创建工作簿
await AgentSkills.processToolCall({
    command: 'execute-skill-script',
    skill_name: 'Excel / XLSX',
    script_name: 'main.py',
    action: 'create_workbook',
    file_path: 'data.xlsx'
});

// 写入数据
await AgentSkills.processToolCall({
    command: 'execute-skill-script',
    skill_name: 'Excel / XLSX',
    script_name: 'main.py',
    action: 'write_data',
    file_path: 'data.xlsx',
    sheet_name: 'Sheet1',
    data: [
        ['项目', '数值'],
        ['名称', '测试'],
        ['日期', '2026-04-30']
    ]
});
```

#### 示例 3：PDF 处理

```javascript
// 提取文本
const pdfResult = await AgentSkills.processToolCall({
    command: 'execute-skill-script',
    skill_name: 'pdf-processing',
    script_name: 'main.py',
    action: 'extract_text',
    file_path: 'document.pdf'
});

const extractedText = pdfResult.result.text;
console.log('提取内容：', extractedText);
```

#### 示例 4：B 站数据处理

```javascript
// 获取视频信息
const result = await AgentSkills.processToolCall({
    command: 'execute-skill-script',
    skill_name: 'bilibili-all-in-one',
    script_name: 'main.py',
    action: 'get_stats',
    url: 'BV1h1dJBUEZ6'  // 或完整 URL
});

const videoData = result.result;
console.log('播放量：', videoData.stats.views);
console.log('点赞数：', videoData.stats.likes);
```

## 配置

在 VCP 配置或插件目录下创建 `agentskills.config.json`：

```json
{
  "eligibility": {
    "enabled": true
  },
  "security": {
    "enabled": true,
    "level": "standard"
  },
  "timeout": {
    "default": 60000,
    "largeFile": 300000
  }
}
```

### 安全级别

| 级别    | 说明                    | 适用场景       |
|--------|-------------------------|---------------|
| basic  | 无限制                   | 测试环境       |
| standard (默认) | 阻止危险变量，限制大小 | 日常使用       |
| strict | 严格安全策略             | 高安全要求环境 |

### 超时配置

| 配置项 | 默认值 | 说明 |
|--------|--------|------|
| default | 60000 | 标准任务超时（毫秒） |
| largeFile | 300000 | 大文件任务超时（毫秒） |

### Python 路径配置

AgentSkills 插件会自动检测 Python 解释器路径：

1. **VCP 配置** - 在 VCP 的 `.env` 文件中设置 `PYTHON_PATH`
2. **插件配置** - 在 `plugin-manifest.json` 的 `configSchema` 中声明 `PYTHON_PATH`
3. **自动检测** - 如果未配置，自动检测以下路径：
   - `VCPToolBox/runtimes/python/python.exe` (VCP 内置 Python)
   - 系统 Python (`python.exe` 或 `python3`)

**配置示例：**

在 VCP 的 `.env` 文件中：
```env
PYTHON_PATH=F:/VCP/VCPToolBox/runtimes/python/python.exe
```

## SKILL.md 格式示例

```markdown
---
name: github
description: GitHub 集成技能
emoji: 🐙
homepage: https://github.com
user-invocable: true
metadata:
 {
   "openclaw": {
     "requires": {
       "bins": ["gh"],
       "env": ["GITHUB_TOKEN"]
     },
     "primaryEnv": "GITHUB_TOKEN",
     "os": ["darwin", "linux", "win32"],
     "install": [{"kind": "brew", "formula": "gh"}]
   }
 }
---

# GitHub 技能说明

使用 gh 命令行工具与 GitHub 交互。

## 使用示例

创建仓库、提交代码等。
```

## 开发新技能

### 1. 创建技能文件夹

在 `skills/` 目录下创建文件夹，例如 `my-skill/`

### 2. 添加技能描述

创建 `SKILL.md` 文件（推荐）或 `skill.json`

### 3. 编写技能脚本

在 `scripts/` 子目录中添加脚本文件

### 4. 测试技能

直接在 VCP 中使用，或手动测试

## 向后兼容性

- 原有 `skill.json` 格式完全支持
- 现有功能无破坏性变更
- 所有模块可选启用

## 项目文件结构

```
AgentSkills/
├── README.md                        # 说明文档
├── 使用说明.md                      # 中文快速指南
├── AgentSkills.js                   # 主入口
├── plugin-manifest.json             # 插件清单
├── agentskills.config.example.json  # 配置示例
├── skillConfig.js                   # 配置管理
├── skillDiscover.js                 # 技能发现
├── skillLoader.js                   # 技能加载
├── skillExecutor.js                 # 技能执行
├── skillMemory.js                   # 记忆系统
├── skillToolRegistry.js             # 工具注册
├── systemPromptInjector.js         # 系统提示注入
├── skillFrontmatter.js              # frontmatter 解析器（新增）
├── skillEligibility.js              # 资格检查（新增）
├── skillSecurity.js                 # 安全模块（新增）
├── skillEnv.js                      # 环境隔离（新增）
├── skillInstaller.js                # 安装器（新增）
├── standard-test.js                # 标准测试
├── simple-validate.js              # 简单验证
└── skills/                        # 技能目录
    ├── bilibili-all-in-one/
    ├── Word / DOCX/
    ├── Excel / XLSX/
    ├── pdf-processing/
    ├── code-review/
    └── test-github/
```

## 常见问题

### Q: 插件需要安装 npm 包吗？

A: 不需要！本插件完全无外部 npm 依赖，可直接使用。

### Q: 技能依赖需要手动安装吗？

A: 不需要！插件会自动检测并安装 Python 包等依赖。

### Q: 大文件处理慢怎么办？

A: 插件已针对大文件优化，自动延长超时时间到 5 分钟。

### Q: 如何在对话中使用技能？

A: 直接说你想做的事，Agent 会自动调用合适的技能！

### Q: 我可以创建自己的技能吗？

A: 可以！按照 SKILL.md 格式在 `skills/` 目录添加即可。

## 参考

- Agent Skills 标准：https://agentskills.io
- OpenClaw 技能系统：https://docs.openclaw.ai

---

**优化完成日期**：2026-04-30
