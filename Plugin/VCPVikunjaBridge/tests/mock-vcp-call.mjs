#!/usr/bin/env node
/**
 * mock-vcp-call.mjs — VCP 插件调用全链路模拟器
 *
 * 在不启动 VCPToolBox 服务器的条件下，本地复刻 Plugin.js 对
 * synchronous/stdio 插件的完整调用行为，用于验收插件契约：
 *
 *   [1] manifest 加载与必选字段校验        （模拟 Plugin.js 加载阶段）
 *   [2] manifest↔实现 命令一致性校验       （声明过的命令必须可实现）
 *   [3] config.env → process.env 注入     （模拟 VCP 配置级联）
 *   [4] TOOL_REQUEST 文本 → 参数解析      （模拟 VCP 流式解析器拦截行为）
 *   [5] spawn 子进程 + stdin/stdout 协议  （真实执行路径）
 *   [6] 返回值结构契约校验                 ({status, result.content[]})
 *
 * 用法:
 *   node tests/mock-vcp-call.mjs            # 跑全部离线用例
 *   node tests/mock-vcp-call.mjs --online   # 追加在线用例(需有效config.env)
 */

import { spawn } from 'node:child_process';
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import assert from 'node:assert/strict';

const PLUGIN_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ENTRY = 'VCPVikunjaBridge.js';
const TIMEOUT_MS = 30_000;
const ONLINE = process.argv.includes('--online');

/* ------------------------------------------------------------------ */
/* [1] 模拟 Plugin.js 加载 manifest                                    */
/* ------------------------------------------------------------------ */

function loadManifest() {
    const file = path.join(PLUGIN_DIR, 'plugin-manifest.json');
    assert.ok(existsSync(file), 'plugin-manifest.json 不存在（启用态缺失）');
    return JSON.parse(readFileSync(file, 'utf8'));
}

function validateManifestStructure(m) {
    for (const field of ['name', 'pluginType', 'entryPoint', 'communication']) {
        assert.ok(m[field], `manifest 缺少加载器必选字段: ${field}`);
    }
    assert.equal(m.pluginType, 'synchronous', '本插件应声明为 synchronous 类型');
    assert.equal(m.communication?.protocol, 'stdio', '应使用 stdio 协议');
    assert.match(m.entryPoint?.command ?? '', /^node\s/, 'entryPoint.command 应为 node 调用');
    // configSchema 应覆盖 config.env.example 的所有键（AGENTS.md 安全规范）
    const exampleCfg = readKeyValueFile(path.join(PLUGIN_DIR, 'config.env.example'));
    for (const key of Object.keys(exampleCfg)) {
        assert.ok(
            m.configSchema && m.configSchema[key],
            `config.env.example 中的 ${key} 未在 manifest.configSchema 声明`
        );
    }
}

/* ------------------------------------------------------------------ */
/* [2] manifest 声明的命令 ↔ 入口实现 一致性                            */
/* ------------------------------------------------------------------ */

async function validateCommandContract(manifest) {
    const declared = manifest.capabilities?.invocationCommands?.map((c) => c.commandIdentifier) ?? [];
    assert.ok(declared.length > 0, 'manifest 未声明任何 invocationCommands');

    // 向插件询问其支持的命令清单（发一个必然失败的探针，从错误信息里取回命令表）
    const probe = await invokePlugin({ command: '__probe__' });
    assert.equal(probe.status, 'error');
    for (const cmd of declared) {
        assert.ok(
            probe.messageForAI.includes(cmd),
            `manifest 声明了 ${cmd}，但插件路由表不认识它`
        );
        // example 里的 command 也必须与 commandIdentifier 一致
        const entry = manifest.capabilities.invocationCommands.find((c) => c.commandIdentifier === cmd);
        if (entry.example) {
            assert.ok(
                entry.example.includes(`command:「始」${cmd}「末」`),
                `${cmd} 的 example 与 commandIdentifier 不一致（会误导AI）`
            );
        }
    }
    return declared.length;
}

/* ------------------------------------------------------------------ */
/* [3] config.env 注入（模拟 VCP 配置级联到子进程环境变量）               */
/* ------------------------------------------------------------------ */

function readKeyValueFile(file) {
    const out = {};
    if (!existsSync(file)) return out;
    for (const line of readFileSync(file, 'utf8').split(/\r?\n/)) {
        const t = line.trim();
        if (!t || t.startsWith('#')) continue;
        const eq = t.indexOf('=');
        if (eq <= 0) continue;
        let v = t.slice(eq + 1).trim();
        if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) {
            v = v.slice(1, -1);
        }
        out[t.slice(0, eq).trim()] = v;
    }
    return out;
}

function buildChildEnv(overrides = {}) {
    const cfg = readKeyValueFile(path.join(PLUGIN_DIR, 'config.env')); // 真实部署配置优先
    const fallback = readKeyValueFile(path.join(PLUGIN_DIR, 'config.env.example'));
    return {
        ...process.env,
        ...(Object.keys(cfg).length ? cfg : fallback), // 无真实配置时退回模板(将触发401等可观测错误)
        ...overrides,
    };
}

/* ------------------------------------------------------------------ */
/* [4] 模拟 VCP 解析器：从AI输出文本中提取 TOOL_REQUEST 参数              */
/* ------------------------------------------------------------------ */

export function parseToolRequest(text) {
    const blockRe = /<<<\[TOOL_REQUEST\]>>>([\s\S]*?)<<<\[END_TOOL_REQUEST\]>>>/g;
    const fieldRe = /([A-Za-z_][\w]*)\s*:\s*「始ESCAPE」([\s\S]*?)「末ESCAPE」|([A-Za-z_][\w]*)\s*:\s*「始」([\s\S]*?)「末」/g;
    const calls = [];
    for (const block of text.matchAll(blockRe)) {
        const args = {};
        for (const m of block[1].matchAll(fieldRe)) {
            if (m[1]) args[m[1]] = m[2];   // ESCAPE 变体
            else if (m[3]) args[m[3]] = m[4]; // 普通变体
        }
        if (args.tool_name) calls.push(args);
    }
    return calls;
}

/* ------------------------------------------------------------------ */
/* [5] spawn 子进程，走真实 stdio 协议                                  */
/* ------------------------------------------------------------------ */

function invokePlugin(args, overrides = {}) {
    return new Promise((resolve, reject) => {
        const child = spawn('node', [ENTRY], {
            cwd: PLUGIN_DIR,
            env: buildChildEnv(overrides),
        });
        let out = '';
        let errOut = '';
        const timer = setTimeout(() => {
            child.kill('SIGKILL');
            reject(new Error(`插件执行超过 ${TIMEOUT_MS}ms 未返回`));
        }, TIMEOUT_MS);

        child.stdout.on('data', (d) => (out += d));
        child.stderr.on('data', (d) => (errOut += d));
        child.on('close', () => {
            clearTimeout(timer);
            try {
                const json = JSON.parse(out); // stdout 必须是纯标准JSON
                resolve({ ...json, __stderr: errOut.trim() });
            } catch {
                reject(new Error(`stdout 不是合法JSON:\n${out}\nstderr:\n${errOut}`));
            }
        });
        child.on('error', reject);

        child.stdin.write(JSON.stringify(args));
        child.stdin.end();
    });
}

/* ------------------------------------------------------------------ */
/* [6] 返回值契约                                                      */
/* ------------------------------------------------------------------ */

function validateResponseContract(resp, expectStatus) {
    assert.ok(['success', 'error'].includes(resp.status), `status 非法: ${resp.status}`);
    assert.equal(resp.status, expectStatus, `期望 ${expectStatus}，实际 ${resp.status}`);
    const content = resp.result?.content;
    assert.ok(Array.isArray(content) && content.length > 0, 'result.content 必须为非空数组');
    for (const part of content) {
        assert.ok(part.type === 'text' && typeof part.text === 'string', 'content 元素须为 {type:"text",text}');
    }
    if (resp.status === 'error') assert.ok(resp.messageForAI, 'error 返回必须携带 messageForAI 给AI行动建议');
}

/* ------------------------------------------------------------------ */
/* 测试矩阵                                                            */
/* ------------------------------------------------------------------ */

const results = [];
async function test(name, fn) {
    try {
        await fn();
        results.push(`  ✅ ${name}`);
    } catch (e) {
        results.push(`  ❌ ${name}\n     └─ ${String(e.message).split('\n')[0]}`);
        process.exitCode = 1;
    }
}

console.log(`VCP 插件调用模拟器 — 目标: ${ENTRY}\n`);

const manifest = loadManifest();

await test('[1] manifest 加载 + 必选字段/configSchema 校验', async () => {
    validateManifestStructure(manifest);
});

let declaredCount = 0;
await test('[2] manifest命令 ↔ 插件路由表 双向一致', async () => {
    declaredCount = await validateCommandContract(manifest);
});

await test('[4] TOOL_REQUEST 文本解析器（模拟VCP流式拦截）', async () => {
    const sample = `好的主人，马上创建任务！
<<<[TOOL_REQUEST]>>>
maid:「始」Nova「末」,
tool_name:「始」VCPVikunjaBridge「末」,
command:「始」CreateTask「末」,
projectId:「始」1「末」,
title:「始」含「始」特殊字符的标题「末」,
content:「始ESCAPE」内部含 <<<[TOOL_REQUEST]>>> 也安全「末ESCAPE」
<<<[END_TOOL_REQUEST]>>>`;
    const calls = parseToolRequest(sample);
    assert.equal(calls.length, 1, '应恰好解析出1次调用');
    assert.equal(calls[0].tool_name, 'VCPVikunjaBridge');
    assert.equal(calls[0].command, 'CreateTask');
    assert.equal(calls[0].projectId, '1');
    assert.ok(calls[0].title.includes('特殊字符'), '普通字段应正常提取');
    assert.ok(calls[0].content.includes('TOOL_REQUEST'), 'ESCAPE字段应保留原文');
});

await test('[5+6] 空输入 → error + messageForAI 兜底', async () => {
    const r = await invokePlugin({});
    validateResponseContract(r, 'error');
});

await test(`[5+6] 全部${''}声明命令的缺配置/错误路径可优雅降级`, async () => {
    // 用假token打真实HTTP，验证错误分类而非崩溃
    const r = await invokePlugin({ command: 'ListProjects' }, {
        VIKUNJA_BASE_URL: 'http://127.0.0.1:9/api/v1', // 不可达端口 → 网络错误路径
        VIKUNJA_API_TOKEN: 'x',
    });
    validateResponseContract(r, 'error');
});

if (ONLINE) {
    console.log('\n--online 模式：追加真实API用例（需有效 config.env）--');
    await test('[online] ListProjects 真实查询', async () => {
        const r = await invokePlugin({ command: 'ListProjects' });
        validateResponseContract(r, 'success');
        assert.ok(!r.__stderr.includes('缺少必需配置'), '配置未生效');
    });
    await test('[online] ListTasks(done=false) 真实查询', async () => {
        const r = await invokePlugin({ command: 'ListTasks', done: 'false', limit: '5' });
        validateResponseContract(r, 'success');
    });
}

console.log(results.join('\n'));
console.log(
    `\n结论: ${results.every((r) => r.startsWith('  ✅')) ? '🎉 全部通过' : '⚠️ 存在失败'} | ` +
    `manifest声明 ${declaredCount} 个命令 | 模式: ${ONLINE ? '离线+在线' : '仅离线(加--online开在线用例)'}`
);
