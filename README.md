# VCPPlugins

xuzhen97 的 VCP 插件仓库 —— VCPToolBox 生态的自用插件集合。

## 仓库结构

```
.
├── Plugin/<PluginName>/     # 每个插件自包含一个目录
├── _templates/              # 新插件起步模板（synchronous/stdio 最小骨架）
├── plugins.json             # 插件商店清单（名称/描述/版本/路径）
└── .gitignore               # 密钥兜底防护
```

## 插件清单

| 插件 | 版本 | 说明 |
|---|---|---|
| [VCPVikunjaBridge](Plugin/VCPVikunjaBridge/) | 2.0.0 | Vikunja 任务管理桥接：任务增删改查、项目标签、周报日报，零 npm 依赖 |
| [AgentSkills](Plugin/AgentSkills/) | 1.0.0 | Agent Skills 开放标准实现，发现/加载/执行技能 |

## 部署到 VCP 服务器

```bash
# 1. 拷贝插件目录到服务器
scp -r Plugin/<Name> user@server:/opt/VCPToolBox/Plugin/

# 2. 在服务器上配置密钥
cp Plugin/<Name>/config.env.example Plugin/<Name>/config.env
# 编辑 config.env 填入真实配置

# 3. manifest 变更会自动触发热重载，无需重启
```

## 开发约定

- 新插件从 `_templates/basic-node-plugin/` 起步
- manifest 必选字段：`name` / `pluginType` / `entryPoint` / `communication`
- 协议首选 `synchronous` + `stdio`（黄金路径，参照 VCPVikunjaBridge 与 ScheduleManager）
- **stdout 只输出标准 JSON**，调试日志一律走 stderr
- 返回值使用 content 数组格式（见 VCPToolBox 开发手册 §3.3）
- 密钥只进 `config.env`，并在 manifest 的 `configSchema` 中声明
- 新插件验收前先跑类似 [mock-vcp-call.mjs](Plugin/VCPVikunjaBridge/tests/mock-vcp-call.mjs) 的契约测试
- 官方参考：`VCPToolBox/docs/VCP同步异步插件开发手册.md` 与 `VCPToolBox/Plugin/AGENTS.md`
