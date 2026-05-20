// skillExecutor.js
// Agent Skills 技能执行模块
// 负责执行技能脚本，支持多种脚本语言

const fs = require('fs').promises;
const fsSync = require('fs');
const path = require('path');
const { spawn, execSync } = require('child_process');

class SkillExecutor {
    constructor(skillsDir, debugMode = false, options = {}) {
        this.skillsDir = skillsDir;
        this.debugMode = debugMode;
        this.installedDeps = new Set(); // 缓存已安装的依赖
        // 可配置的超时时间（毫秒），默认60秒，大文件可配置为300秒
        this.executionTimeout = options.executionTimeout || 60000;
        this.largeFileTimeout = options.largeFileTimeout || 300000; // 5分钟
    }

    /**
     * 检查并自动安装 Python 依赖
     * @param {string} skillPath - 技能目录路径
     * @returns {Promise<Object>} 安装结果
     */
    async checkAndInstallPythonDeps(skillPath) {
        const requirementsPath = path.join(skillPath, 'requirements.txt');
        
        try {
            // 检查 requirements.txt 是否存在
            await fs.access(requirementsPath);
        } catch {
            // 没有 requirements.txt，跳过
            return { success: true, message: '无需安装依赖' };
        }

        try {
            // 读取 requirements.txt
            const requirements = await fs.readFile(requirementsPath, 'utf-8');
            const deps = requirements.split('\n')
                .map(line => line.trim())
                .filter(line => line && !line.startsWith('#'));

            if (deps.length === 0) {
                return { success: true, message: '依赖列表为空' };
            }

            this.log(`检测到依赖: ${deps.join(', ')}`);

            // 检查哪些依赖需要安装
            const missingDeps = [];
            for (const dep of deps) {
                const packageName = dep.split('==')[0].split('>=')[0].split('<=')[0].trim();
                
                // 检查缓存
                if (this.installedDeps.has(packageName)) {
                    continue;
                }

                // 尝试导入检查
                const isInstalled = await this.checkPythonPackage(packageName);
                if (!isInstalled) {
                    missingDeps.push(dep);
                } else {
                    this.installedDeps.add(packageName);
                }
            }

            if (missingDeps.length === 0) {
                return { success: true, message: '所有依赖已安装' };
            }

            this.log(`需要安装依赖: ${missingDeps.join(', ')}`);

            // 自动安装缺失的依赖
            return await this.installPythonDeps(missingDeps);

        } catch (error) {
            return {
                success: false,
                error: `检查依赖失败: ${error.message}`
            };
        }
    }

    /**
     * 检查 Python 包是否已安装
     * @param {string} packageName - 包名
     * @returns {Promise<boolean>} 是否已安装
     */
    async checkPythonPackage(packageName) {
        return new Promise((resolve) => {
            const pythonPath = this.findPython();
            const child = spawn(pythonPath, ['-c', `import ${packageName}`], {
                stdio: 'ignore',
                timeout: 5000
            });

            child.on('close', (code) => {
                resolve(code === 0);
            });

            child.on('error', () => {
                resolve(false);
            });
        });
    }

    /**
     * 安装 Python 依赖
     * @param {string[]} deps - 依赖列表
     * @returns {Promise<Object>} 安装结果
     */
    async installPythonDeps(deps) {
        return new Promise((resolve) => {
            const pythonPath = this.findPython();
            const pipArgs = ['-m', 'pip', 'install', ...deps];

            this.log(`执行安装: ${pythonPath} ${pipArgs.join(' ')}`);

            const child = spawn(pythonPath, pipArgs, {
                stdio: 'pipe',
                timeout: 120000 // 2分钟超时
            });

            let stdout = '';
            let stderr = '';

            child.stdout.on('data', (data) => {
                stdout += data.toString();
                this.log(data.toString().trim());
            });

            child.stderr.on('data', (data) => {
                stderr += data.toString();
            });

            child.on('close', (code) => {
                if (code === 0) {
                    // 标记依赖为已安装
                    deps.forEach(dep => {
                        const packageName = dep.split('==')[0].split('>=')[0].split('<=')[0].trim();
                        this.installedDeps.add(packageName);
                    });

                    resolve({
                        success: true,
                        message: `成功安装依赖: ${deps.join(', ')}`
                    });
                } else {
                    resolve({
                        success: false,
                        error: `安装失败 (退出码: ${code})`,
                        stderr: stderr.trim()
                    });
                }
            });

            child.on('error', (error) => {
                resolve({
                    success: false,
                    error: `安装错误: ${error.message}`
                });
            });
        });
    }

    log(message) {
        if (this.debugMode) {
            console.log(`[技能执行] ${message}`);
        }
    }

    /**
     * 查找可用的 Python 解释器
     * 优先级：环境变量 > VCP 内置 Python > 系统 Python
     * @returns {string} Python 解释器路径
     */
    findPython() {
        // 1. 检查环境变量 PYTHON_PATH
        if (process.env.PYTHON_PATH) {
            this.log(`使用环境变量 PYTHON_PATH: ${process.env.PYTHON_PATH}`);
            return process.env.PYTHON_PATH;
        }

        // 2. 检查 VCP 内置 Python（多种可能路径）
        const vcpPaths = [
            // 相对于插件目录
            path.resolve(__dirname, '../../../runtimes/python/python.exe'),
            path.resolve(__dirname, '../../../../runtimes/python/python.exe'),
            path.resolve(__dirname, '../../../../../runtimes/python/python.exe'),
            // 相对于项目根目录
            path.resolve(process.cwd(), 'runtimes/python/python.exe'),
            path.resolve(process.cwd(), '../runtimes/python/python.exe'),
            // 绝对路径（常见安装位置）
            'F:/VCP/VCPToolBox/runtimes/python/python.exe',
            'F:/vcp/VCPToolBox/runtimes/python/python.exe',
            'F:/VCP/vcptoolbox/runtimes/python/python.exe',
            'F:/vcp/vcptoolbox/runtimes/python/python.exe',
        ];

        for (const p of vcpPaths) {
            if (fsSync.existsSync(p)) {
                this.log(`使用 VCP 内置 Python: ${p}`);
                return p;
            }
        }

        // 3. 使用系统 Python
        const systemPython = process.platform === 'win32' ? 'python.exe' : 'python3';
        this.log(`使用系统 Python: ${systemPython}`);
        return systemPython;
    }

    /**
     * 检测脚本类型
     * @param {string} scriptPath - 脚本路径
     * @returns {Object} 脚本类型信息 { interpreter, type }
     */
    detectScriptType(scriptPath) {
        const ext = path.extname(scriptPath).toLowerCase();
        switch (ext) {
            case '.js':
                return { interpreter: 'node', type: 'javascript' };
            case '.py':
                return { interpreter: this.findPython(), type: 'python' };
            case '.sh':
                return { interpreter: 'bash', type: 'shell' };
            case '.ps1':
                return { interpreter: 'powershell', type: 'powershell' };
            case '.bat':
                return { interpreter: 'cmd', type: 'batch' };
            default:
                return { interpreter: null, type: 'unknown' };
        }
    }

    /**
     * 检查技能目录结构
     * @param {string} skillPath - 技能路径
     * @returns {Object} 目录结构信息
     */
    async checkSkillStructure(skillPath) {
        try {
            const stats = await fs.stat(skillPath);
            if (!stats.isDirectory()) {
                return { hasSrc: false, hasRequirements: false, hasScripts: false };
            }

            const entries = await fs.readdir(skillPath, { withFileTypes: true });
            const hasSrc = entries.some(entry => entry.isDirectory() && entry.name === 'src');
            const hasRequirements = entries.some(entry => entry.isFile() && entry.name === 'requirements.txt');
            const hasScripts = entries.some(entry => entry.isDirectory() && entry.name === 'scripts');

            return { hasSrc, hasRequirements, hasScripts };
        } catch (error) {
            return { hasSrc: false, hasRequirements: false, hasScripts: false };
        }
    }

    /**
     * 执行脚本
     * @param {string} scriptPath - 脚本路径
     * @param {Object} args - 脚本参数
     * @param {Object} skillData - 技能数据（用于子技能推断）
     * @returns {Promise<Object>} 执行结果
     */
    async executeScript(scriptPath, args = {}, skillData = null) {
        try {
            // 检查脚本是否存在
            try {
                await fs.access(scriptPath);
            } catch (error) {
                return {
                    success: false,
                    error: `脚本不存在: ${scriptPath}`
                };
            }

            const scriptInfo = this.detectScriptType(scriptPath);
            
            if (!scriptInfo.interpreter) {
                return {
                    success: false,
                    error: `不支持的脚本类型: ${path.extname(scriptPath)}`
                };
            }

            this.log(`执行脚本: ${scriptPath} (类型: ${scriptInfo.type})`);

            // 检查技能结构，自动设置 PYTHONPATH
            const execCwd = path.dirname(scriptPath);
            const skillRoot = path.dirname(execCwd);
            const structure = await this.checkSkillStructure(skillRoot);

            // 如果是 Python 脚本，自动检查并安装依赖
            if (scriptInfo.type === 'python') {
                const depResult = await this.checkAndInstallPythonDeps(skillRoot);
                if (!depResult.success) {
                    return {
                        success: false,
                        error: `依赖安装失败: ${depResult.error}`,
                        guide: {
                            level: 4,
                            title: '依赖安装失败',
                            hint: '请手动安装依赖',
                            debug_steps: [
                                '1. 检查网络连接',
                                '2. 确认 pip 可用',
                                `3. 手动运行: pip install -r ${path.join(skillRoot, 'requirements.txt')}`
                            ]
                        }
                    };
                }
                if (depResult.message !== '无需安装依赖' && depResult.message !== '所有依赖已安装') {
                    this.log(depResult.message);
                }
            }

            // 准备参数
            const argsJson = JSON.stringify(args);
            
            // 构建环境变量和工作目录
            let execEnv = { ...process.env, SKILL_ARGS: argsJson };
            
            if (structure.hasSrc) {
                // 如果技能有 src 目录，设置 PYTHONPATH
                execEnv.PYTHONPATH = skillRoot;
                this.log(`自动设置 PYTHONPATH: ${skillRoot}`);
            }
            
            return new Promise((resolve, reject) => {
                let command;
                let commandArgs;

                // 根据脚本类型构建命令
                switch (scriptInfo.type) {
                    case 'javascript':
                        command = 'node';
                        commandArgs = [scriptPath, argsJson];
                        break;
                    case 'python':
                        command = scriptInfo.interpreter;
                        
                        // 检查是否有特殊参数格式
                        if (args.module && args.command) {
                            // 格式1: 使用 module 和 command
                            commandArgs = [scriptPath, args.module, args.command];
                            // 构建参数对象，包含所有其他参数
                            const params = {};
                            for (const key in args) {
                                if (key !== 'module' && key !== 'command') {
                                    params[key] = args[key];
                                }
                            }
                            if (Object.keys(params).length > 0) {
                                commandArgs.push(JSON.stringify(params));
                            }
                        } else if (args.action) {
                            // 格式2: 使用 action 参数（子技能）
                            // 根据 AgentSkills 规范，需要映射到正确的子技能名称
                            // 例如: bilibili-all-in-one -> watcher, hot_monitor 等
                            
                            // 子技能名称推断逻辑：
                            // 1. 如果显式提供了 sub_skill，使用它
                            // 2. 否则根据 action 和 skillData 推断子技能
                            let subSkillName = args.sub_skill || args.sub_skill_name || '';
                            
                            if (!subSkillName && skillData && skillData.metadata && skillData.metadata.skills) {
                                // 根据 action 查找匹配的子技能
                                const skills = skillData.metadata.skills;
                                for (const skill of skills) {
                                    if (skill.parameters && skill.parameters.properties && skill.parameters.properties.action) {
                                        const actions = skill.parameters.properties.action.enum || [];
                                        if (actions.includes(args.action)) {
                                            // 找到匹配的子技能，使用简短名称
                                            // 例如: bilibili_watcher -> watcher
                                            subSkillName = skill.name.replace(/^bilibili_/, '');
                                            break;
                                        }
                                    }
                                }
                            }
                            
                            // 如果仍然无法推断，使用 skill_name 的规范化版本
                            if (!subSkillName && args.skill_name) {
                                subSkillName = args.skill_name.replace(/^bilibili-/, '').replace(/-all-in-one$/, '');
                            }
                            
                            // 如果还是无法推断，使用默认子技能名称
                            if (!subSkillName) {
                                subSkillName = 'watcher'; // 默认使用 watcher 子技能
                                this.log(`无法推断子技能，使用默认值: ${subSkillName}`);
                            }
                            
                            this.log(`推断子技能: ${subSkillName} (action: ${args.action})`);
                            
                            commandArgs = [scriptPath, subSkillName, args.action];
                            
                            // 构建参数对象：优先使用 args.params，如果不存在则收集其他参数
                            let params = args.params || {};
                            
                            // 如果没有显式的 params 对象，收集除了已知字段之外的所有参数
                            if (!args.params) {
                                params = {};
                                for (const key in args) {
                                    if (key !== 'sub_skill' && key !== 'sub_skill_name' && key !== 'skill_name' && key !== 'action' && key !== 'params') {
                                        params[key] = args[key];
                                    }
                                }
                            }
                            
                            // 移除内部字段
                            delete params.__memory_context;
                            
                            if (Object.keys(params).length > 0) {
                                commandArgs.push(JSON.stringify(params));
                            }
                        } else if (args.args && Array.isArray(args.args)) {
                            // 格式3: 直接传递命令行参数数组
                            commandArgs = [scriptPath].concat(args.args);
                        } else {
                            // 格式4: 普通脚本
                            commandArgs = [scriptPath, argsJson];
                        }
                        break;
                    case 'shell':
                        command = 'bash';
                        commandArgs = [scriptPath, argsJson];
                        break;
                    case 'powershell':
                        command = 'powershell';
                        commandArgs = ['-ExecutionPolicy', 'Bypass', '-File', scriptPath, argsJson];
                        break;
                    case 'batch':
                        command = 'cmd';
                        commandArgs = ['/c', scriptPath, argsJson];
                        break;
                    default:
                        resolve({
                            success: false,
                            error: `不支持的脚本类型: ${scriptInfo.type}`
                        });
                        return;
                }

                this.log(`执行命令: ${command} ${commandArgs.join(' ')}`);
                this.log(`工作目录: ${execCwd}`);

                // 根据文件大小判断是否需要使用大文件超时
                let timeout = this.executionTimeout;
                try {
                    const stats = fsSync.statSync(scriptPath);
                    const fileSizeMB = stats.size / (1024 * 1024);
                    // 如果脚本文件大于1MB或参数中包含大文件路径，使用大文件超时
                    if (fileSizeMB > 1 || (args.file_path && fsSync.existsSync(args.file_path) && fsSync.statSync(args.file_path).size > 10 * 1024 * 1024)) {
                        timeout = this.largeFileTimeout;
                        this.log(`检测到大型文件，使用扩展超时: ${timeout/1000}秒`);
                    }
                } catch (e) {
                    // 忽略文件大小检查错误
                }

                const childProcess = spawn(command, commandArgs, {
                    cwd: execCwd,
                    env: execEnv,
                    timeout: timeout,
                    stdio: 'pipe'
                });

                let stdout = '';
                let stderr = '';

                childProcess.stdout.on('data', (data) => {
                    stdout += data.toString();
                });

                childProcess.stderr.on('data', (data) => {
                    stderr += data.toString();
                });

                childProcess.on('close', (code) => {
                    this.log(`脚本执行完成，退出码: ${code}`);

                    if (code === 0) {
                        // 尝试解析 JSON 输出
                        let result;
                        try {
                            result = JSON.parse(stdout.trim());
                        } catch (e) {
                            result = { output: stdout.trim() };
                        }

                        resolve({
                            success: true,
                            result: result,
                            stdout: stdout.trim(),
                            stderr: stderr.trim()
                        });
                    } else {
                        // 分析错误信息
                        let errorMessage = `脚本执行失败 (退出码: ${code})`;
                        if (stderr) {
                            errorMessage += `\n错误输出: ${stderr.trim()}`;
                        }
                        
                        resolve({
                            success: false,
                            error: errorMessage,
                            stdout: stdout.trim(),
                            stderr: stderr.trim()
                        });
                    }
                });

                childProcess.on('error', (error) => {
                    this.log(`脚本执行错误: ${error.message}`);
                    resolve({
                        success: false,
                        error: `执行错误: ${error.message}`
                    });
                });
            });
        } catch (error) {
            this.log(`执行脚本异常: ${error.message}`);
            return {
                success: false,
                error: error.message
            };
        }
    }

    /**
     * 执行技能脚本
     * @param {string} skillName - 技能名称
     * @param {string} scriptName - 脚本名称
     * @param {Object} args - 脚本参数
     * @param {Object} skillData - 技能数据
     * @returns {Promise<Object>} 执行结果
     */
    async executeSkillScript(skillName, scriptName, args = {}, skillData = null) {
        try {
            if (!skillData) {
                return {
                    success: false,
                    error: `技能 ${skillName} 未找到`
                };
            }

            // 查找脚本
            const script = skillData.scripts.find(s => s.name === scriptName);
            
            if (!script) {
                return {
                    success: false,
                    error: `脚本 ${scriptName} 在技能 ${skillName} 中不存在`
                };
            }

            this.log(`执行技能脚本: ${skillName}/${scriptName}`);
            return await this.executeScript(script.path, args, skillData);
        } catch (error) {
            this.log(`执行技能脚本异常: ${error.message}`);
            return {
                success: false,
                error: error.message
            };
        }
    }

    /**
     * Action 到子技能的映射表
     * 从 skill.json 的 metadata.skills 中动态构建
     */
    buildActionPatterns(skillData) {
        const patterns = {};
        
        if (!skillData?.metadata?.skills) {
            return patterns;
        }
        
        for (const subSkill of skillData.metadata.skills) {
            const actions = subSkill.parameters?.properties?.action?.enum || [];
            const shortName = subSkill.name.replace(/^[a-zA-Z0-9]+_/, '');
            
            for (const action of actions) {
                patterns[action] = shortName;
            }
        }
        
        return patterns;
    }

    /**
     * 增强的子技能推断逻辑
     * @param {Object} skillData - 技能数据
     * @param {string} action - action 名称
     * @param {Object} args - 参数对象
     * @returns {string} 子技能名称
     */
    async inferSubSkill(skillData, action, args) {
        // 1. 如果显式提供，直接使用
        if (args.sub_skill || args.sub_skill_name) {
            return args.sub_skill || args.sub_skill_name;
        }

        // 2. 从 skill.json 的 metadata.skills 中查找
        if (skillData?.metadata?.skills) {
            for (const subSkill of skillData.metadata.skills) {
                const actions = subSkill.parameters?.properties?.action?.enum || [];
                if (actions.includes(action)) {
                    // 返回简短名称（去掉前缀）
                    return subSkill.name.replace(/^[a-zA-Z0-9]+_/, '');
                }
            }
        }

        // 3. 从 SKILL.md 的 frontmatter 中查找（OpenClaw 格式）
        if (skillData?.metadata?.openclaw?.requires?.actions) {
            const actionMap = skillData.metadata.openclaw.requires.actions;
            if (actionMap[action]) {
                return actionMap[action];
            }
        }

        // 4. 根据 action 名称模式推断（动态构建映射表）
        const actionPatterns = this.buildActionPatterns(skillData);
        if (actionPatterns[action]) {
            return actionPatterns[action];
        }

        // 5. 基于 action 名称的启发式推断
        const heuristicMap = this.buildHeuristicMap(skillData);
        if (heuristicMap[action]) {
            return heuristicMap[action];
        }

        // 6. 尝试从技能名称推断默认子技能
        const defaultSubSkill = this.inferDefaultSubSkill(skillData);
        if (defaultSubSkill) {
            this.log(`使用默认子技能: ${defaultSubSkill}`);
            return defaultSubSkill;
        }

        // 7. 无法推断，返回空字符串（让脚本自己处理）
        this.log(`无法推断子技能，action: ${action}`);
        return '';
    }

    /**
     * 基于 action 名称的启发式推断
     * 根据常见的 action 前缀推断子技能
     */
    buildHeuristicMap(skillData) {
        const map = {};
        
        // 常见的 action 前缀到子技能的映射
        const prefixMap = {
            'get_hot': 'hot_monitor',
            'get_trending': 'hot_monitor',
            'get_weekly': 'hot_monitor',
            'get_rank': 'hot_monitor',
            'download': 'downloader',
            'get_info': 'downloader',
            'get_formats': 'downloader',
            'batch_download': 'downloader',
            'watch': 'watcher',
            'get_stats': 'watcher',
            'track': 'watcher',
            'compare': 'watcher',
            'list': 'subtitle',
            'convert': 'subtitle',
            'merge': 'subtitle',
            'play': 'player',
            'get_playurl': 'player',
            'get_danmaku': 'player',
            'get_playlist': 'player',
            'upload': 'publisher',
            'draft': 'publisher',
            'schedule': 'publisher',
            'edit': 'publisher',
            'read_sheet': 'reader',
            'read_all_sheets': 'reader',
            'read_cell': 'reader',
            'create_workbook': 'writer',
            'add_sheet': 'writer',
            'write_cell': 'writer',
            'write_data': 'writer',
            'add_formula': 'writer',
            'save_workbook': 'writer',
            'xlsx_to_csv': 'converter',
            'csv_to_xlsx': 'converter',
            'xls_to_xlsx': 'converter'
        };

        // 合并从 skillData 中提取的映射
        if (skillData?.metadata?.skills) {
            for (const subSkill of skillData.metadata.skills) {
                const actions = subSkill.parameters?.properties?.action?.enum || [];
                const shortName = subSkill.name.replace(/^[a-zA-Z0-9]+_/, '');
                
                for (const action of actions) {
                    if (prefixMap[action]) {
                        map[action] = prefixMap[action];
                    } else {
                        map[action] = shortName;
                    }
                }
            }
        }

        return { ...prefixMap, ...map };
    }

    /**
     * 推断默认子技能
     * 当无法根据 action 推断时，尝试返回技能的默认子技能
     */
    inferDefaultSubSkill(skillData) {
        if (!skillData?.metadata?.skills || skillData.metadata.skills.length === 0) {
            return null;
        }

        // 如果只有一个子技能，直接返回
        if (skillData.metadata.skills.length === 1) {
            return skillData.metadata.skills[0].name.replace(/^[a-zA-Z0-9]+_/, '');
        }

        // 尝试找到 "main" 或 "default" 子技能
        for (const subSkill of skillData.metadata.skills) {
            const shortName = subSkill.name.replace(/^[a-zA-Z0-9]+_/, '');
            if (shortName === 'main' || shortName === 'default') {
                return shortName;
            }
        }

        // 返回第一个子技能
        return skillData.metadata.skills[0].name.replace(/^[a-zA-Z0-9]+_/, '');
    }

    /**
     * 获取技能信息
     * @param {Object} skillData - 技能数据
     * @returns {Promise<Object>} 技能信息
     */
    async getSkillInfo(skillData) {
        try {
            const structure = await this.checkSkillStructure(skillData.path);
            
            const info = {
                name: skillData.name,
                description: skillData.description,
                metadata: skillData.metadata,
                instructions: skillData.instructions,
                scripts: skillData.scripts.map(s => ({
                    name: s.name,
                    type: this.detectScriptType(s.path).type
                })),
                path: skillData.path,
                structure: structure
            };

            return {
                success: true,
                info: info
            };
        } catch (error) {
            return {
                success: false,
                error: error.message
            };
        }
    }
}

module.exports = SkillExecutor;