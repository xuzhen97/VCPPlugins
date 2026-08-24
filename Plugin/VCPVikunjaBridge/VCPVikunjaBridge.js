#!/usr/bin/env node
'use strict';

/**
 * VCPVikunjaBridge — Vikunja 任务管理桥接插件
 *
 * 架构：synchronous / stdio 协议（VCP 经典模式，参照 ScheduleManager）
 *   stdin  ← JSON 参数 { command, ...args }
 *   stdout → { status, result: { content: [{type:'text', text}] }, error?, messageForAI? }
 *   stderr ← 调试日志（stdout 只准有标准 JSON）
 *
 * 依赖：零外部 npm 依赖。SDK 构建产物已 vendor 至 ./vendor/vikunja-sdk.cjs
 * 配置：VIKUNJA_BASE_URL / VIKUNJA_API_TOKEN
 *   优先级：VCP 注入的 process.env > 插件目录 config.env
 */

const path = require('node:path');
const {
    VikunjaClient,
    VikunjaError,
    cleanHtml,
    loadEnv,
    toVikunjaIso,
} = require('./vendor/vikunja-sdk.cjs');

const PLUGIN_NAME = 'VCPVikunjaBridge';

/* ------------------------------------------------------------------ */
/* 配置加载                                                            */
/* ------------------------------------------------------------------ */

class ConfigError extends Error {}

function loadConfig() {
    // loadEnv 不覆盖已有环境变量，因此 process.env（VCP 注入）天然优先
    loadEnv(path.join(__dirname, 'config.env'));
    const baseUrl = (process.env.VIKUNJA_BASE_URL || '').trim();
    const token = (process.env.VIKUNJA_API_TOKEN || '').trim();
    const missing = [];
    if (!baseUrl) missing.push('VIKUNJA_BASE_URL');
    if (!token) missing.push('VIKUNJA_API_TOKEN');
    if (missing.length > 0) {
        throw new ConfigError(
            `缺少必需配置: ${missing.join(', ')}。` +
            `请在插件目录 config.env 中配置（可参考 config.env.example）。`
        );
    }
    return { baseUrl, token };
}

let cachedClient = null;
function getClient() {
    if (!cachedClient) {
        const { baseUrl, token } = loadConfig();
        cachedClient = new VikunjaClient({
            baseUrl,
            token,
            timeout: 20000,
            retry: 1,
        });
        dbg(`client ready -> ${baseUrl.replace(/\/\/[^/]+@/, '//***@')}`);
    }
    return cachedClient;
}

/* ------------------------------------------------------------------ */
/* 小工具                                                              */
/* ------------------------------------------------------------------ */

function dbg(msg) {
    process.stderr.write(`[${PLUGIN_NAME}] ${msg}\n`);
}

const pad2 = (n) => String(n).padStart(2, '0');

function fmtDate(d) {
    return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

function fmtDateTime(d) {
    return `${fmtDate(d)} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

/** 解析 YYYY-MM-DD 为该日 00:00 本地时间 */
function parseDay(dateStr) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(dateStr || '').trim());
    if (!m) return null;
    const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
    return Number.isNaN(d.getTime()) ? null : d;
}

/** 以周一为一周起点，计算本周/上周范围 [start, end) */
function weekRange(period, now = new Date()) {
    const day = now.getDay(); // 0=周日
    const diffToMonday = day === 0 ? -6 : 1 - day;
    const thisMonday = new Date(now.getFullYear(), now.getMonth(), now.getDate() + diffToMonday);
    const lastMonday = new Date(thisMonday);
    lastMonday.setDate(lastMonday.getDate() - 7);
    const nextMonday = new Date(thisMonday);
    nextMonday.setDate(nextMonday.getDate() + 7);
    if (period === 'last-week') {
        return { start: lastMonday, end: thisMonday, label: '上周' };
    }
    return { start: thisMonday, end: nextMonday, label: '本周' };
}

/** 日期参数 → Vikunja filter 片段（ISO 带时区） */
function filterDateRange(field, start, end) {
    return `${field} >= "${toVikunjaIso(start)}" && ${field} < "${toVikunjaIso(end)}"`;
}

/* ------------------------------------------------------------------ */
/* 渲染                                                                */
/* ------------------------------------------------------------------ */

async function getProjectMap(client) {
    const map = new Map();
    try {
        let projects;
        if (typeof client.projects.getProjectsAll === 'function') {
            projects = await client.projects.getProjectsAll({});
        } else {
            projects = await client.projects.getProjects({ page: 1, per_page: 200 });
        }
        for (const p of projects || []) {
            if (p && p.id != null) map.set(p.id, p.title || `项目#${p.id}`);
        }
    } catch (e) {
        dbg(`project map fetch skipped: ${e.message}`);
    }
    return map;
}

function fmtTaskLine(t, projectMap) {
    const parts = [];
    // 全局 id 醒目前置（taskId 的唯一合法来源），identifier 仅作展示，避免编号错位
    if (t.id != null) parts.push(`**[id:${t.id}${t.identifier ? ` · ${t.identifier}` : ''}]**`);
    parts.push(t.title || '(无标题)');
    const meta = [];
    if (projectMap && t.project_id != null) {
        meta.push(`项目: ${projectMap.get(t.project_id) || t.project_id}`);
    }
    if (t.priority) meta.push(`优先级: ${t.priority}`);
    if (t.due_date) {
        const due = new Date(t.due_date);
        if (!Number.isNaN(due.getTime())) meta.push(`截止: ${fmtDate(due)}`);
    }
    if (t.done && t.done_at) {
        const doneAt = new Date(t.done_at);
        if (!Number.isNaN(doneAt.getTime())) meta.push(`完成于: ${fmtDateTime(doneAt)}`);
    }
    if (Array.isArray(t.labels) && t.labels.length > 0) {
        meta.push(`标签: ${t.labels.map((l) => l.title || l.id).join(', ')}`);
    }
    let out = `- ${parts.join(' ')}`;
    if (meta.length > 0) out += `\n  (${meta.join(' | ')})`;
    const desc = cleanHtml(t.description || '');
    if (desc) {
        const brief = desc.length > 120 ? `${desc.slice(0, 120)}…` : desc;
        out += `\n  ${brief}`;
    }
    return out;
}

function renderTaskSection(title, tasks, projectMap) {
    if (!Array.isArray(tasks) || tasks.length === 0) {
        return `### ${title}\n\n（无任务）`;
    }
    const sorted = [...tasks].sort((a, b) => {
        const da = a.done_at ? new Date(a.done_at).getTime() : 0;
        const db = b.done_at ? new Date(b.done_at).getTime() : 0;
        if (da !== db) return db - da;
        return (b.id || 0) - (a.id || 0);
    });
    return `### ${title}（共 ${sorted.length} 条）\n\n${sorted
        .map((t) => fmtTaskLine(t, projectMap))
        .join('\n')}`;
}

/* ------------------------------------------------------------------ */
/* 命令实现                                                            */
/* ------------------------------------------------------------------ */

async function cmdListProjects(client) {
    let projects;
    if (typeof client.projects.getProjectsAll === 'function') {
        projects = await client.projects.getProjectsAll({});
    } else {
        projects = await client.projects.getProjects({ page: 1, per_page: 200 });
    }
    if (!Array.isArray(projects) || projects.length === 0) {
        return '### 项目列表\n\n（暂无项目）';
    }
    const lines = projects.map(
        (p) => `- **${p.title || `#${p.id}`}** (id: ${p.id})${p.description ? ` — ${cleanHtml(p.description).slice(0, 80)}` : ''}`
    );
    return `### 项目列表（共 ${projects.length} 个）\n\n${lines.join('\n')}`;
}

async function cmdListLabels(client) {
    const labels = await client.labels.getLabels({});
    if (!Array.isArray(labels) || labels.length === 0) {
        return '### 标签列表\n\n（暂无标签）';
    }
    const lines = labels.map(
        (l) => `- **${l.title || `#${l.id}`}** (id: ${l.id})${l.hex_color ? ` ${l.hex_color}` : ''}`
    );
    return `### 标签列表（共 ${labels.length} 个）\n\n${lines.join('\n')}\n\n> 创建任务时可直接使用标签名称，插件会自动解析为 id。`;
}

/**
 * 宽容解析 done 参数：接受多种常见变体，非法值明确报错（绝不静默忽略）。
 * 背景：曾出现 done=1 被静默忽略→返回全部任务，被误判为"done参数失效"。
 */
function parseDoneArg(v) {
    if (v === undefined || v === null || v === '') return 'false';
    const s = String(v).trim().toLowerCase();
    if (['true', '1', 'yes', 'y', '是', '已完成', 'done'].includes(s)) return 'true';
    if (['false', '0', 'no', 'n', '否', '未完成', 'open', 'undone'].includes(s)) return 'false';
    if (['all', 'any', '*', '全部', '所有'].includes(s)) return 'all';
    throw new UsageError(`done 参数值"${v}"无法识别。合法值: true / false / all（也接受 1/0/是/否 等变体）`);
}

async function cmdListTasks(client, args) {
    const done = parseDoneArg(args.done); // true / false / all（宽容解析，非法值报错）
    const limit = clampInt(args.limit, 1, 500, 50);
    const query = {};
    if (args.search) query.s = String(args.search);
    if (args.sortBy) query.sort_by = String(args.sortBy);

    const conds = [];
    if (args.filter) {
        // 高级模式：原生 filter 直接透传（语法见 https://vikunja.io/docs/filters）
        conds.push(`(${String(args.filter)})`);
    } else {
        if (done === 'true') conds.push('done = true');
        else if (done === 'false') conds.push('done = false');
        // done === 'all' 时不加条件
        if (args.projectId != null && args.projectId !== '') {
            conds.push(`project_id = ${Number(args.projectId)}`);
        }
    }
    // priority 筛选在两种模式下均可用：支持 3 / >=3 / <=4 / >1 / <5
    if (args.priority != null && args.priority !== '') {
        const p = String(args.priority).trim().replace(/\s+/g, '');
        if (/^\d+$/.test(p)) conds.push(`priority = ${p}`);
        else if (/^(>=|<=|>|<)\d+$/.test(p)) conds.push(`priority ${p}`);
        else throw new UsageError(`priority 参数值"${args.priority}"无法识别。支持: 3 / >=3 / <=4 / >1 / <5`);
    }
    if (conds.length > 0) query.filter = conds.join(' && ');

    // 自动翻页获取全量后截断（Vikunja 服务端单页硬上限50，必须翻页）
    let tasks = await client.tasks.getTasksAll(query);
    const truncated = Array.isArray(tasks) && tasks.length > limit;
    if (truncated) tasks = tasks.slice(0, limit);
    const projectMap = await getProjectMap(client);
    const scope = args.filter
        ? '自定义过滤'
        : `done=${done}${args.projectId ? `, 项目 ${args.projectId}` : ''}${args.search ? `, 关键词"${args.search}"` : ''}`;
    const note = truncated ? `\n\n> ⚠️ 结果已按 limit=${limit} 截断，可用 search/projectId/filter 缩小范围。` : '';
    return renderTaskSection(`任务列表（${scope}）`, tasks, projectMap) + note;
}

async function cmdCreateTask(client, args) {
    const projectId = Number(args.projectId);
    if (!Number.isFinite(projectId) || projectId <= 0) {
        throw new UsageError('CreateTask 需要 projectId（数字，目标项目 id）。可先用 ListProjects 查询。');
    }
    const title = String(args.title || '').trim();
    if (!title) throw new UsageError('CreateTask 需要 title（任务标题）。');

    const body = { title };
    if (args.description) body.description = String(args.description);
    if (args.dueDate) body.due_date = toVikunjaIso(args.dueDate);
    if (args.startDate) body.start_date = toVikunjaIso(args.startDate);
    if (args.priority != null && args.priority !== '') {
        const p = Number(args.priority);
        if (Number.isFinite(p)) body.priority = Math.trunc(p);
    }

    const warnings = [];
    const labelIds = await resolveLabelIds(client, args.labels);
    if (labelIds.ids.length > 0) body.labels = labelIds.ids.map((id) => ({ id }));
    warnings.push(...labelIds.warnings);

    const task = await client.tasks.putProjectsForIdTasks({ id: projectId }, body);
    let text =
        `✅ 任务创建成功\n\n` +
        `- **[id:${task.id}${task.identifier ? ` · ${task.identifier}` : ''}]** ${task.title}\n` +
        `- 项目 id: ${projectId}${task.due_date ? `\n- 截止: ${fmtDate(new Date(task.due_date))}` : ''}`;
    if (warnings.length > 0) text += `\n\n⚠️ ${warnings.join('；')}`;
    return text;
}

async function resolveLabelIds(client, labelsArg) {
    const ids = [];
    const warnings = [];
    if (labelsArg == null || labelsArg === '') return { ids, warnings };

    const wanted = (Array.isArray(labelsArg) ? labelsArg : String(labelsArg).split(/[,，]/))
        .map((s) => String(s).trim())
        .filter(Boolean);
    if (wanted.length === 0) return { ids, warnings };

    // 纯数字输入直接视为 label id
    const allNumeric = wanted.every((s) => /^\d+$/.test(s));
    if (allNumeric) {
        return { ids: wanted.map(Number), warnings };
    }

    const labels = await client.labels.getLabels({});
    const byTitle = new Map(
        (labels || []).map((l) => [String(l.title || '').trim().toLowerCase(), l.id])
    );
    for (const name of wanted) {
        const id = byTitle.get(name.toLowerCase());
        if (id != null) ids.push(id);
        else warnings.push(`标签"${name}"不存在，已跳过（可用 ListLabels 查看现有标签）`);
    }
    return { ids, warnings };
}

const UPDATABLE_FIELDS = ['title', 'description', 'priority', 'done', 'is_favorite'];

async function cmdUpdateTask(client, args) {
    const taskId = Number(args.taskId);
    if (!Number.isFinite(taskId) || taskId <= 0) {
        throw new UsageError('UpdateTask 需要 taskId（数字）。可先用 ListTasks 查到任务 id。');
    }
    const body = {};
    for (const field of UPDATABLE_FIELDS) {
        const v = args[field];
        if (v === undefined || v === null || v === '') continue;
        if (field === 'priority') {
            const p = Number(v);
            if (Number.isFinite(p)) body.priority = Math.trunc(p);
        } else if (field === 'done' || field === 'is_favorite') {
            body[field] = String(v).toLowerCase() === 'true';
        } else {
            body[field] = String(v);
        }
    }
    if (args.dueDate) body.due_date = toVikunjaIso(args.dueDate);
    if (Object.keys(body).length === 0) {
        throw new UsageError('UpdateTask 未收到任何可更新字段（title/description/dueDate/priority/done/is_favorite）。');
    }
    const task = await client.tasks.postTasksById({ id: taskId }, body);
    const state = task.done ? '已完成 ✅' : '未完成';
    return (
        `✅ 任务更新成功\n\n` +
        `- **[id:${task.id}${task.identifier ? ` · ${task.identifier}` : ''}]** ${task.title}\n` +
        `- 状态: ${state}${task.due_date ? `\n- 截止: ${fmtDate(new Date(task.due_date))}` : ''}`
    );
}

async function cmdCompleteTask(client, args) {
    return cmdUpdateTask(client, { ...args, done: 'true' });
}

async function cmdDeleteTask(client, args) {
    const taskId = Number(args.taskId);
    if (!Number.isFinite(taskId) || taskId <= 0) {
        throw new UsageError('DeleteTask 需要 taskId（数字）。注意：此操作为永久删除，不可恢复！');
    }
    await client.tasks.deleteTasksById({ id: taskId });
    return `🗑️ 任务 #${taskId} 已永久删除。`;
}

async function cmdWeekReport(client, args) {
    const { start, end, label } = weekRange(String(args.period || 'this-week').toLowerCase());
    const completedFilter = `done = true && ${filterDateRange('done_at', start, end)}`;
    const openFilter = 'done = false';

    dbg(`week report: ${label} ${fmtDate(start)} ~ ${fmtDate(end)}`);
    const [completedTasks, openTasks, projectMap] = await Promise.all([
        client.tasks.getTasksAll({ filter: completedFilter }),
        client.tasks.getTasksAll({ filter: openFilter }),
        getProjectMap(client),
    ]);

    return [
        `# 📋 ${label}任务报告`,
        `> 📐 统计口径：按完成时间（done_at）划分，区间 ${fmtDate(start)} 00:00 ~ ${fmtDate(end)} 00:00（UTC+8，周一为周起点）`,
        '',
        renderTaskSection(`${label}已完成的任务`, completedTasks, projectMap),
        '',
        renderTaskSection('当前未完成的任务', openTasks, projectMap),
    ].join('\n');
}

async function cmdDayReport(client, args) {
    const day = args.date ? parseDay(args.date) : (() => {
        const n = new Date();
        return new Date(n.getFullYear(), n.getMonth(), n.getDate());
    })();
    if (!day) {
        throw new UsageError(`无法解析日期"${args.date}"，请使用 YYYY-MM-DD 格式。`);
    }
    const next = new Date(day);
    next.setDate(next.getDate() + 1);
    const filter = `done = true && ${filterDateRange('done_at', day, next)}`;

    dbg(`day report: ${fmtDate(day)}`);
    const [tasks, projectMap] = await Promise.all([
        client.tasks.getTasksAll({ filter }),
        getProjectMap(client),
    ]);

    return renderTaskSection(`${fmtDate(day)} 完成的任务`, tasks, projectMap);
}

/* ------------------------------------------------------------------ */
/* 命令路由                                                            */
/* ------------------------------------------------------------------ */

const COMMANDS = {
    ListProjects: { handler: cmdListProjects, desc: '列出所有项目' },
    ListLabels: { handler: cmdListLabels, desc: '列出所有标签' },
    ListTasks: { handler: cmdListTasks, desc: '查询任务列表' },
    CreateTask: { handler: cmdCreateTask, desc: '创建任务' },
    UpdateTask: { handler: cmdUpdateTask, desc: '更新任务' },
    CompleteTask: { handler: cmdCompleteTask, desc: '标记任务完成' },
    DeleteTask: { handler: cmdDeleteTask, desc: '删除任务' },
    WeekReport: { handler: cmdWeekReport, desc: '周报（本周/上周完成+未完成）' },
    DayReport: { handler: cmdDayReport, desc: '日报（指定日期完成）' },
};

class UsageError extends Error {}

function clampInt(v, min, max, dflt) {
    const n = Number(v);
    if (!Number.isFinite(n)) return dflt;
    return Math.min(max, Math.max(min, Math.trunc(n)));
}

/* ------------------------------------------------------------------ */
/* 协议层                                                              */
/* ------------------------------------------------------------------ */

function ok(text) {
    return {
        status: 'success',
        result: { content: [{ type: 'text', text }] },
    };
}

function fail(error, messageForAI) {
    return {
        status: 'error',
        error: String(error),
        messageForAI,
        result: { content: [{ type: 'text', text: `❌ ${messageForAI}` }] },
    };
}

function classifyError(err) {
    if (err instanceof UsageError) {
        return fail(err.message, `${err.message} 请修正参数后重试。`);
    }
    if (err instanceof ConfigError) {
        dbg(`config error: ${err.message}`);
        return fail(err.message, err.message);
    }
    if (err instanceof VikunjaError) {
        const code = err.statusCode || err.status;
        const hint =
            code === 401 || code === 403
                ? '认证失败或权限不足，请检查 VIKUNJA_API_TOKEN 是否有效。'
                : code === 404
                    ? '资源不存在，请确认 id 是否正确（可先用 ListProjects / ListTasks 核对）。'
                    : code === 400
                        ? '请求参数被 Vikunja 拒绝，请检查字段格式（尤其是日期）。'
                        : 'Vikunja API 返回错误，请稍后重试或检查服务可用性。';
        dbg(`VikunjaError ${code}: ${err.message}`);
        return fail(`[HTTP ${code || '?'}] ${err.message}`, hint);
    }
    dbg(`unexpected error: ${err.stack || err}`);
    return fail(err.message || String(err), '插件内部错误，请查看 VCP 服务器日志定位原因。');
}

async function main() {
    let raw = '';
    process.stdin.setEncoding('utf8');
    for await (const chunk of process.stdin) raw += chunk;

    if (!raw.trim()) {
        process.stdout.write(JSON.stringify(
            fail('stdin 为空', `${PLUGIN_NAME} 需要通过 stdin 接收 JSON 参数（含 command 字段）。可用命令: ${Object.keys(COMMANDS).join(', ')}`)
        ));
        return;
    }

    let request;
    try {
        request = JSON.parse(raw);
    } catch (e) {
        process.stdout.write(JSON.stringify(fail(`JSON 解析失败: ${e.message}`, '传入参数不是合法 JSON。')));
        return;
    }

    const command = request && request.command;
    const entry = COMMANDS[command];
    if (!entry) {
        process.stdout.write(JSON.stringify(fail(
            `未知命令: ${command}`,
            `未知命令"${command}"。可用命令: ${Object.keys(COMMANDS).join(', ')}`
        )));
        return;
    }

    try {
        const client = getClient();
        const text = await entry.handler(client, request);
        process.stdout.write(JSON.stringify(ok(text)));
    } catch (err) {
        process.stdout.write(JSON.stringify(classifyError(err)));
    }
}

main().catch((err) => {
    process.stdout.write(JSON.stringify(classifyError(err)));
});
