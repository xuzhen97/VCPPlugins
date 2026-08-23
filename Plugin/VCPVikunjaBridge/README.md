# VCPVikunjaBridge

VCP 同步工具插件：让所有 Agent 通过 `<<<[TOOL_REQUEST]>>>` 协议直接操作自建 Vikunja 任务系统。

## 架构（v2.0 重写版）

- **协议**: synchronous / stdio（VCP 经典模式，参照 ScheduleManager）
- **依赖**: 零外部 npm 依赖 — SDK 构建产物已 vendor 至 `vendor/vikunja-sdk.cjs`
- **入口**: 单文件 `VCPVikunjaBridge.js`

```
Agent TOOL_REQUEST → Plugin.js 编排 → stdin(JSON) → 本插件 → vikunja-sdk → Vikunja API
                   ← stdout({status, result.content[]})
```

## 命令一览

| 命令 | 功能 | 关键参数 |
|---|---|---|
| ListProjects | 项目清单 | - |
| ListLabels | 标签清单 | - |
| ListTasks | 查任务 | done/projectId/search/limit/filter |
| CreateTask | 建任务 | projectId*/title*/description/dueDate/priority/labels |
| UpdateTask | 改任务 | taskId* + 任意字段 |
| CompleteTask | 完成任务 | taskId* |
| DeleteTask | 删任务(永久!) | taskId* |
| WeekReport | 周报 | period: this-week/last-week |
| DayReport | 日报 | date: YYYY-MM-DD |

带 * 为必需。

## 安装与配置

```bash
# 1. 无需 npm install（零依赖）
# 2. 配置
cp config.env.example config.env
# 编辑 config.env 填入 VIKUNJA_BASE_URL 与 VIKUNJA_API_TOKEN
# 3. 热重载由 VCP 自动完成（manifest 变更时触发）
```

## 本地测试

```bash
echo '{"command":"ListProjects"}' | node VCPVikunjaBridge.js
echo '{"command":"DayReport"}' | node VCPVikunjaBridge.js
echo '{"command":"WeekReport","period":"last-week"}' | node VCPVikunjaBridge.js
echo '{"command":"CreateTask","projectId":1,"title":"测试任务"}' | node VCPVikunjaBridge.js
```

调试信息走 stderr；stdout 仅输出标准 JSON 结果。

## SDK 升级方式

```bash
cd D:/VikunjaDev/vikunja-sdk && npm run build   # 重新构建 SDK
cp dist/cjs/index.cjs D:/VCPPlugins/Plugin/VCPVikunjaBridge/vendor/vikunja-sdk.cjs
```

## 设计要点（避坑）

- stdout 只输出标准 JSON，调试日志一律 stderr（AGENTS.md 规范）
- 返回值采用 content 数组格式（开发手册 §3.3），Markdown 零转义直达 AI
- 密钥仅存 config.env + manifest configSchema 声明，源码零硬编码
- 日期统一经 toVikunjaIso 转为带时区 ISO，规避 Vikunja 时区坑
- 标签支持按名称解析（自动查 getLabels 建 title→id 映射）
