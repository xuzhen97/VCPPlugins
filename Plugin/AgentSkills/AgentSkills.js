// AgentSkills.js
// 智能技能插件主入口 - 实现 Agent Skills 开放标准
// 提供技能发现、加载、执行等功能

const path = require('path');
const SkillDiscover = require('./skillDiscover');
const SkillLoader = require('./skillLoader');
const SkillExecutor = require('./skillExecutor');
const { SystemPromptInjector } = require('./systemPromptInjector');
const { SkillMemory } = require('./skillMemory');

let pluginConfig = {};
let debugMode = false;
let skillsDir = '';
let memoryEnabled = true;  // 记忆系统开关

// 模块实例
let skillDiscover = null;
let skillLoader = null;
let skillExecutor = null;
let systemPromptInjector = null;

// 记忆缓存
const memoryCache = new Map();

function log(message) {
    if (debugMode) {
        console.log(`[智能技能] ${message}`);
    }
}

/**
 * 初始化插件
 * @param {Object} config - 插件配置
 */
function initialize(config) {
    pluginConfig = config;
    debugMode = pluginConfig.DebugMode || false;
    memoryEnabled = pluginConfig.MemoryEnabled !== false;  // 默认启用
    
    // 解析技能目录路径 - 优先使用 VCP 全局 skills 目录
    const rawSkillsDir = pluginConfig.SkillsDir || './skills';
    if (path.isAbsolute(rawSkillsDir)) {
        skillsDir = rawSkillsDir;
    } else {
        // 首先尝试 VCP 全局 skills 目录（项目根目录的 skills 文件夹）
        const vcpGlobalSkillsDir = path.join(config.PROJECT_BASE_PATH || process.cwd(), 'skills');
        const fs = require('fs');
        if (fs.existsSync(vcpGlobalSkillsDir)) {
            skillsDir = vcpGlobalSkillsDir;
            log(`使用 VCP 全局技能目录: ${skillsDir}`);
        } else {
            // 回退到插件自带的 skills 目录
            skillsDir = path.join(__dirname, 'skills');
            log(`使用插件自带技能目录: ${skillsDir}`);
        }
    }
    
    // 设置 PYTHON_PATH 环境变量（如果 VCP 传递了配置）
    if (pluginConfig.PYTHON_PATH) {
        process.env.PYTHON_PATH = pluginConfig.PYTHON_PATH;
        log(`使用 VCP 配置的 PYTHON_PATH: ${pluginConfig.PYTHON_PATH}`);
    } else {
        // 如果 VCP 没有传递 PYTHON_PATH，尝试从 config.env 文件读取
        try {
            const fs = require('fs');
            const path = require('path');
            const configEnvPaths = [
                path.resolve(__dirname, '../../../config.env'),
                path.resolve(__dirname, '../../../../config.env'),
                path.resolve(process.cwd(), 'config.env'),
            ];
            
            for (const configEnvPath of configEnvPaths) {
                if (fs.existsSync(configEnvPath)) {
                    const content = fs.readFileSync(configEnvPath, 'utf-8');
                    const match = content.match(/^PYTHON_PATH=(.+)$/m);
                    if (match && match[1]) {
                        process.env.PYTHON_PATH = match[1].trim();
                        log(`从 config.env 读取 PYTHON_PATH: ${process.env.PYTHON_PATH}`);
                        break;
                    }
                }
            }
        } catch (e) {
            // 忽略错误
        }
    }
    
    log(`初始化智能技能插件`);
    log(`技能目录: ${skillsDir}`);
    
    // 检查 Python 可用性
    checkPythonAvailability();
    
    // 初始化模块
    skillDiscover = new SkillDiscover(skillsDir, debugMode);
    skillLoader = new SkillLoader(skillsDir, debugMode);
    skillExecutor = new SkillExecutor(skillsDir, debugMode, {
        executionTimeout: 60000,
        largeFileTimeout: 300000
    });
    
    // 初始化系统提示注入器
    systemPromptInjector = new SystemPromptInjector(skillDiscover, {
        maxDescLength: 200,
        budgetPercent: 0.02,
        contextWindow: 8000,
        debugMode: debugMode
    });
    
    // 初始化时扫描技能并预检查依赖
    skillDiscover.getAllSkills().then(async skills => {
        log(`初始化完成，发现 ${skills.length} 个技能`);
        
        // 预检查 Python 技能的依赖（异步，不阻塞）
        if (skills.length > 0) {
            log('开始预检查技能依赖...');
            for (const skill of skills) {
                // 检查技能是否有 Python 脚本
                const hasPythonScript = skill.scripts && Array.isArray(skill.scripts) && skill.scripts.some(s => typeof s === 'string' && s.endsWith('.py'));
                if (hasPythonScript) {
                    try {
                        const skillPath = path.join(skillsDir, skill.name);
                        const result = await skillExecutor.checkAndInstallPythonDeps(skillPath);
                        if (result.success && result.message !== '无需安装依赖' && result.message !== '所有依赖已安装') {
                            log(`[${skill.name}] ${result.message}`);
                        }
                    } catch (e) {
                        // 忽略预检查错误
                    }
                }
            }
            log('依赖预检查完成');
        }
    }).catch(err => {
        log(`初始化扫描失败: ${err.message}`);
    });
}

/**
 * 检查 Python 可用性
 * 在插件启动时检测 Python 环境，提供友好的警告信息
 */
function checkPythonAvailability() {
    const fs = require('fs');
    const path = require('path');
    
    // 检查优先级：环境变量 > 内置 Python > 系统 Python
    let pythonPath = null;
    let source = '';
    
    // 1. 检查环境变量
    if (process.env.PYTHON_PATH) {
        pythonPath = process.env.PYTHON_PATH;
        source = '环境变量 PYTHON_PATH';
    }
    
    // 2. 检查内置 Python
    if (!pythonPath) {
        const builtInPaths = [
            path.resolve(__dirname, '../../../runtimes/python/python.exe'),
            path.resolve(__dirname, '../../../../runtimes/python/python.exe'),
            path.resolve(__dirname, '../../../../../runtimes/python/python.exe'),
        ];
        
        for (const p of builtInPaths) {
            if (fs.existsSync(p)) {
                pythonPath = p;
                source = 'VCP 内置 Python';
                break;
            }
        }
    }
    
    // 3. 检查系统 Python
    if (!pythonPath) {
        const { execSync } = require('child_process');
        try {
            const systemPython = process.platform === 'win32' ? 'python.exe' : 'python3';
            execSync(`${systemPython} --version`, { stdio: 'ignore' });
            pythonPath = systemPython;
            source = '系统 Python';
        } catch (e) {
            // 系统 Python 不可用
        }
    }
    
    if (pythonPath) {
        // 将检测到的 Python 路径设置到环境变量中，确保 skillExecutor 能使用
        if (!process.env.PYTHON_PATH) {
            process.env.PYTHON_PATH = pythonPath;
            log(`自动设置 PYTHON_PATH 环境变量: ${pythonPath}`);
        }
        log(`Python 环境检查通过: ${pythonPath} (来源: ${source})`);
    } else {
        console.warn('[AgentSkills] 警告: 未检测到可用的 Python 环境');
        console.warn('[AgentSkills] Python 技能将无法执行，请通过以下方式配置:');
        console.warn('  1. 设置环境变量: PYTHON_PATH=C:\\Python39\\python.exe');
        console.warn('  2. 修改配置文件: Plugin/AgentSkills/config.env');
        console.warn('  3. 安装系统 Python: https://python.org/downloads');
    }
    
    return pythonPath;
}

/**
 * 处理工具调用 (hybridservice 的 processToolCall 接口)
 * @param {Object} params - 工具调用参数
 * @returns {Promise<Object>} 执行结果
 */
async function processToolCall(params) {
    console.log(`[DEBUG] processToolCall 收到完整参数:`, JSON.stringify(params, null, 2));
    
    const command = params.command;
    
    log(`收到工具调用: ${command}`);
    
    try {
        switch (command) {
            case 'discover-skills':
                return await handleDiscoverSkills();
                
            case 'load-skill':
                return await handleLoadSkill(params);
                
            case 'execute-skill-script':
                console.log(`[DEBUG] 准备调用 handleExecuteSkillScript`);
                return await handleExecuteSkillScript(params);
                
            case 'get-skill-info':
                return await handleGetSkillInfo(params);
                
            default:
                return {
                    success: false,
                    error: `未知的命令: ${command}`
                };
        }
    } catch (error) {
        log(`处理命令 ${command} 时发生错误: ${error.message}`);
        return {
            success: false,
            error: error.message
        };
    }
}

/**
 * 发现技能
 * @returns {Promise<Object>} 技能列表
 */
async function handleDiscoverSkills() {
    log('执行 discover-skills');
    
    // 使用缓存，避免重复扫描
    const skills = await skillDiscover.getAllSkills(false);
    
    const skillList = skills.map(skill => ({
        name: skill.name,
        description: skill.description,
        scripts: skill.scripts.map(s => s.name)
    }));
    
    return {
        success: true,
        skills: skillList,
        count: skills.length,
        message: `发现 ${skills.length} 个 Agent Skills`
    };
}

/**
 * 加载技能
 * @param {Object} params - 参数
 * @returns {Promise<Object>} 加载结果
 */
async function handleLoadSkill(params) {
    const skillName = params.skill_name;
    
    if (!skillName) {
        return {
            success: false,
            error: '缺少 skill_name 参数'
        };
    }
    
    log(`执行 load-skill: ${skillName}`);
    
    // 获取技能数据
    const skill = await skillDiscover.getSkill(skillName);
    
    if (!skill) {
        return {
            success: false,
            error: `技能 ${skillName} 不存在`
        };
    }
    
    // 加载技能
    const result = await skillLoader.loadSkill(skillName, skill);
    
    if (result.success) {
        return {
            success: true,
            skill: {
                name: skill.name,
                description: skill.description
            },
            message: `技能 ${skillName} 已加载`
        };
    } else {
        return {
            success: false,
            error: result.error
        };
    }
}

/**
 * 执行技能脚本
 * @param {Object} params - 参数
 * @returns {Promise<Object>} 执行结果
 */
async function handleExecuteSkillScript(params) {
    console.log(`[DEBUG] handleExecuteSkillScript 收到参数:`, JSON.stringify(params, null, 2));
    
    const skillName = params.skill_name;
    const scriptName = params.script_name;
    
    console.log(`[DEBUG] skillName: '${skillName}', scriptName: '${scriptName}'`);
    
    // 参数验证 - 第一层：基本参数检查
    if (!skillName) {
        return {
            success: false,
            error: '缺少 skill_name 参数',
            hint: '请先调用 discover-skills 发现可用技能',
            guide: {
                level: 1,
                title: '发现可用技能',
                action: 'discover-skills',
                example: { command: 'discover-skills' },
                next_step: '获取技能列表后，选择要使用的技能'
            }
        };
    }
    
    if (!scriptName) {
        return {
            success: false,
            error: '缺少 script_name 参数',
            hint: '通常使用 "main.py" 作为入口脚本',
            guide: {
                level: 2,
                title: '获取技能详情',
                action: 'get-skill-info',
                example: { 
                    command: 'get-skill-info', 
                    skill_name: skillName 
                },
                next_step: '查看技能详情，确认入口脚本名称'
            }
        };
    }
    
    log(`执行 execute-skill-script: ${skillName}/${scriptName}`);
    
    // 收集所有额外参数（排除 command, skill_name, script_name）
    const args = {};
    for (const key in params) {
        if (key !== 'command' && key !== 'skill_name' && key !== 'script_name') {
            args[key] = params[key];
        }
    }
    
    // 保持 action 字段用于后续验证
    if (params.action && !args.action) {
        args.action = params.action;
    }
    
    // 第二层：技能存在性检查
    const skill = await skillDiscover.getSkill(skillName);
    
    if (!skill) {
        // 获取可用技能列表用于提示
        const availableSkills = await skillDiscover.getAllSkills();
        const skillNames = availableSkills.map(s => s.name).join(', ');
        
        return {
            success: false,
            error: `技能 "${skillName}" 不存在`,
            hint: `可用技能: ${skillNames || '无'}`,
            guide: {
                level: 1,
                title: '选择正确的技能',
                action: 'discover-skills',
                available_skills: availableSkills.map(s => ({ 
                    name: s.name, 
                    description: s.description 
                })),
                example: { command: 'discover-skills' },
                next_step: '从列表中选择正确的技能名称'
            }
        };
    }
    
    // 第三层：action 参数检查
    if (!args.action) {
        // 获取技能支持的 actions
        let actions = [];
        let actionHints = [];
        
        // 从 skill.json 的 metadata 中提取所有 actions
        if (skill.metadata && skill.metadata.skills) {
            for (const subSkill of skill.metadata.skills) {
                if (subSkill.parameters && subSkill.parameters.properties && subSkill.parameters.properties.action) {
                    const subActions = subSkill.parameters.properties.action.enum || [];
                    const subSkillShortName = subSkill.name.replace(/^bilibili_/, '');
                    actions = actions.concat(subActions);
                    actionHints.push(`${subSkillShortName}: ${subActions.join(', ')}`);
                }
            }
        }
        
        // 去重
        actions = [...new Set(actions)];
        
        return {
            success: false,
            error: '缺少 action 参数',
            hint: `技能 "${skillName}" 支持的 actions:\n${actionHints.join('\n') || '未知'}`,
            guide: {
                level: 3,
                title: '选择正确的 action',
                action: 'execute-skill-script',
                available_actions: actionHints,
                example: { 
                    command: 'execute-skill-script', 
                    skill_name: skillName, 
                    script_name: scriptName,
                    action: actions[0] || '<action_name>'
                },
                next_step: '从列表中选择要执行的 action'
            }
        };
    }
    
    // 注意：不要设置 args.sub_skill = skillName
    // 子技能推断应该在 skillExecutor.js 中根据 action 和 skill.json 的 skills 数组来完成
    
    // 第四层：执行脚本
    try {
        // 加载记忆上下文（如果启用）
        let memoryContext = null;
        if (memoryEnabled) {
            const memory = getSkillMemory(skillName);
            const context = await memory.loadRelevantContext(args.action, args);
            
            if (context) {
                // 将记忆上下文通过参数传递，避免使用 process.env
                memoryContext = context;
            }
        }
        
        // 将记忆上下文注入到 args 中（如果存在）
        const execArgs = { ...args };
        if (memoryContext) {
            execArgs.__memory_context = memoryContext;
        }
        
        const result = await skillExecutor.executeSkillScript(skillName, scriptName, execArgs, skill);
        
        // 保存执行历史（如果启用）
        if (memoryEnabled) {
            const memory = getSkillMemory(skillName);
            await memory.saveExecution(args.action, args, result);
        }
        
        // 如果执行失败，添加错误处理提示
        if (!result.success) {
            result.guide = {
                level: 4,
                title: '执行失败排查',
                hint: '检查参数格式和必需参数',
                debug_steps: [
                    '1. 确认 Python 路径是否正确',
                    '2. 确认技能脚本是否存在',
                    '3. 确认参数格式是否符合 skill.json 定义',
                    '4. 查看 stdout/stderr 获取详细错误信息'
                ],
                example: {
                    command: 'execute-skill-script',
                    skill_name: skillName,
                    script_name: scriptName,
                    action: args.action,
                    ...getRequiredParams(skill, args.action)
                }
            };
        }
        
        return result;
    } catch (error) {
        return {
            success: false,
            error: error.message,
            guide: {
                level: 4,
                title: '执行异常',
                hint: '执行过程中发生异常',
                suggestion: '查看 stdout/stderr 获取详细错误信息',
                debug_steps: [
                    '1. 检查技能脚本是否有语法错误',
                    '2. 检查依赖是否安装完整',
                    '3. 检查 Python 环境是否正常'
                ]
            }
        };
    }
}

/**
 * 获取技能信息
 * @param {Object} params - 参数
 * @returns {Promise<Object>} 技能信息
 */
async function handleGetSkillInfo(params) {
    const skillName = params.skill_name;
    
    if (!skillName) {
        return {
            success: false,
            error: '缺少 skill_name 参数'
        };
    }
    
    log(`执行 get-skill-info: ${skillName}`);
    
    // 获取技能数据
    const skill = await skillDiscover.getSkill(skillName);
    
    if (!skill) {
        return {
            success: false,
            error: `技能 ${skillName} 不存在`
        };
    }
    
    // 获取详细信息
    const info = await skillExecutor.getSkillInfo(skill);
    
    return info;
}

/**
 * 获取或创建技能记忆
 * @param {string} skillName - 技能名称
 * @returns {SkillMemory} 技能记忆实例
 */
function getSkillMemory(skillName) {
    if (!memoryCache.has(skillName)) {
        memoryCache.set(skillName, new SkillMemory(skillName));
    }
    return memoryCache.get(skillName);
}

/**
 * 获取系统提示增强 (用于 systemPromptPlaceholders)
 * @returns {Promise<string>} 系统提示增强文本
 */
async function getSystemPromptEnhancement() {
    // 使用注入器生成系统提示
    if (systemPromptInjector) {
        const output = { system: [] };
        await systemPromptInjector.inject({}, output);
        
        if (output.system.length > 0) {
            return output.system.join('\n\n');
        }
    }
    
    // 回退到原有逻辑
    const enhancement = skillLoader.generateSystemPromptEnhancement();
    
    if (enhancement) {
        return enhancement;
    }
    
    // 如果没有已加载的技能，显示可用技能列表
    const description = await skillDiscover.generateSkillsDescription();
    return description;
}

/**
 * 关闭插件
 */
function shutdown() {
    log('关闭智能技能插件');
    
    if (skillLoader) {
        skillLoader.clearAll();
    }
    
    if (skillDiscover) {
        skillDiscover.clearCache();
    }
}

// 如果直接运行此文件，则执行测试
if (require.main === module) {
    const testConfig = {
        DebugMode: true,
        SkillsDir: './skills',
        PROJECT_BASE_PATH: path.resolve(__dirname, '../..')
    };

    initialize(testConfig);

    // 测试发现技能
    processToolCall({ command: 'discover-skills' }).then(result => {
        console.log('[测试] discover-skills:', JSON.stringify(result, null, 2));
    }).catch(err => {
        console.error('[测试] discover-skills 错误:', err.message);
    });
}

/**
 * 获取必需参数示例
 * @param {Object} skill - 技能对象
 * @param {string} action - action 名称
 * @returns {Object} 必需参数示例
 */
function getRequiredParams(skill, action) {
    const subSkills = skill.metadata?.skills || [];
    const subSkill = subSkills.find(sub => {
        const actions = sub.parameters?.properties?.action?.enum || [];
        return actions.includes(action);
    });
    
    if (!subSkill?.parameters?.properties) return {};
    
    const required = subSkill.parameters.required || [];
    const example = {};
    
    for (const paramName of required) {
        if (paramName === 'action') continue;
        const prop = subSkill.parameters.properties[paramName];
        example[paramName] = getExampleValue(prop);
    }
    
    return example;
}

/**
 * 获取参数示例值
 * @param {Object} prop - 参数属性
 * @returns {any} 示例值
 */
function getExampleValue(prop) {
    switch (prop.type) {
        case 'string':
            return prop.examples?.[0] || '<string>';
        case 'number':
            return prop.examples?.[0] || 0;
        case 'boolean':
            return prop.examples?.[0] || true;
        case 'array':
            return prop.examples?.[0] || [];
        case 'object':
            return prop.examples?.[0] || {};
        default:
            return '<value>';
    }
}

module.exports = {
    initialize,
    processToolCall,
    shutdown,
    getSystemPromptEnhancement
};
