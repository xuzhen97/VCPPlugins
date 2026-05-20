// skillDiscover.js
// Agent Skills 技能发现模块
// 负责扫描 skills 目录，解析 SKILL.md 文件，管理技能缓存

const fs = require('fs').promises;
const path = require('path');
const { SkillToolRegistry } = require('./skillToolRegistry');
const SkillFrontmatter = require('./skillFrontmatter');

class SkillDiscover {
    constructor(skillsDir, debugMode = false) {
        this.skillsDir = skillsDir;
        this.debugMode = debugMode;
        this.skillsCache = new Map();
        this.lastScanTime = 0;
        this.cacheValidDuration = 30000; // 缓存30秒
        this.toolRegistry = new SkillToolRegistry();
    }

    log(message) {
        if (this.debugMode) {
            console.log(`[技能发现] ${message}`);
        }
    }

    /**
     * 解析技能文件，优先使用 SKILL.md（兼容 OpenClaw）
     * @param {string} content - 文件内容
     * @param {string} filePath - 文件路径
     * @returns {Object|null} 解析后的技能对象
     */
    parseSkillManifest(content, filePath) {
        let skill = null;
        
        // 尝试使用 SkillFrontmatter 解析
        if (filePath.endsWith('.md')) {
            const frontmatter = SkillFrontmatter.parse(content);
            if (frontmatter && frontmatter.metadata.name) {
                skill = {
                    name: frontmatter.metadata.name,
                    description: frontmatter.metadata.description,
                    metadata: frontmatter.metadata,
                    instructions: frontmatter.instructions,
                    path: path.dirname(filePath)
                };
            }
        }
        
        // 如果 frontmatter 解析失败，使用简单解析
        if (!skill) {
            const frontmatterMatch = content.match(/^---\n([\s\S]*?)\n---/);
            if (!frontmatterMatch) {
                this.log(`警告: ${filePath} 缺少 YAML frontmatter`);
                return null;
            }

            const yamlContent = frontmatterMatch[1];
            const instructions = content.substring(frontmatterMatch[0].length).trim();
            const metadata = {};
            const lines = yamlContent.split('\n');
            
            for (const line of lines) {
                const colonIndex = line.indexOf(':');
                if (colonIndex > 0) {
                    const key = line.substring(0, colonIndex).trim();
                    let value = line.substring(colonIndex + 1).trim();
                    if ((value.startsWith('"') && value.endsWith('"')) ||
                        (value.startsWith("'") && value.endsWith("'"))) {
                        value = value.slice(1, -1);
                    }
                    metadata[key] = value;
                }
            }

            if (!metadata.name || !metadata.description) {
                this.log(`警告: ${filePath} 缺少必需字段`);
                return null;
            }

            skill = {
                name: metadata.name,
                description: metadata.description,
                metadata: metadata,
                instructions: instructions,
                path: path.dirname(filePath)
            };
        }
        
        return skill;
    }

    /**
     * 扫描技能目录
     * @returns {Promise<Array>} 技能列表
     */
    async scanSkillsDirectory() {
        try {
            // 检查目录是否存在
            try {
                await fs.access(this.skillsDir);
            } catch (error) {
                if (error.code === 'ENOENT') {
                    this.log(`技能目录不存在: ${this.skillsDir}`);
                    return [];
                }
                throw error;
            }

            const skills = [];
            const entries = await fs.readdir(this.skillsDir, { withFileTypes: true });

            for (const entry of entries) {
                if (entry.isDirectory()) {
                    const skillPath = path.join(this.skillsDir, entry.name);
                    
                    // 尝试读取技能文件，支持大小写不敏感
                    let skillMdPath = path.join(skillPath, 'SKILL.md');
                    let content = null;
                    
                    try {
                        content = await fs.readFile(skillMdPath, 'utf-8');
                    } catch (error) {
                        if (error.code === 'ENOENT') {
                            // 大写文件不存在，尝试小写
                            skillMdPath = path.join(skillPath, 'skill.md');
                            try {
                                content = await fs.readFile(skillMdPath, 'utf-8');
                            } catch (lowerError) {
                                if (lowerError.code !== 'ENOENT') {
                                    this.log(`读取技能文件失败 ${skillMdPath}: ${lowerError.message}`);
                                }
                            }
                        } else {
                            this.log(`读取技能文件失败 ${skillMdPath}: ${error.message}`);
                        }
                    }
                    
                    let skill = null;
                    
                    if (content) {
                        skill = this.parseSkillManifest(content, skillMdPath);
                    }
                    
                    // 尝试读取 skill.json 来补充信息（SKILL.md 优先）
                    const skillJsonPath = path.join(skillPath, 'skill.json');
                    try {
                        const jsonContent = await fs.readFile(skillJsonPath, 'utf-8');
                        const skillJson = JSON.parse(jsonContent);
                        
                        if (skillJson.name && skillJson.description) {
                            if (skill) {
                                // 合并信息：SKILL.md 优先，skill.json 作为补充
                                skill.metadata = { ...skillJson, ...skill.metadata };
                            } else {
                                skill = {
                                    name: skillJson.name,
                                    description: skillJson.description,
                                    metadata: skillJson,
                                    instructions: skillJson.instructions || skillJson.description,
                                    path: skillPath
                                };
                            }
                        }
                    } catch (jsonError) {
                        // skill.json 不存在或解析失败，忽略
                        if (jsonError.code !== 'ENOENT') {
                            this.log(`读取 skill.json 失败 ${skillJsonPath}: ${jsonError.message}`);
                        }
                    }
                    
                    if (skill) {
                        skill.scripts = await this.scanSkillScripts(skillPath);
                        skills.push(skill);
                        this.log(`发现技能: ${skill.name}`);
                    }
                }
            }

            return skills;
        } catch (error) {
            this.log(`扫描技能目录失败: ${error.message}`);
            return [];
        }
    }

    /**
     * 扫描技能目录下的脚本
     * @param {string} skillPath - 技能目录路径
     * @returns {Promise<Array>} 脚本列表
     */
    async scanSkillScripts(skillPath) {
        const scripts = [];

        // 扫描 scripts 目录
        const scriptsDir = path.join(skillPath, 'scripts');
        try {
            const entries = await fs.readdir(scriptsDir, { withFileTypes: true });
            
            for (const entry of entries) {
                if (entry.isFile()) {
                    scripts.push({
                        name: entry.name,
                        path: path.join(scriptsDir, entry.name)
                    });
                }
            }
        } catch (error) {
            // scripts 目录不存在是正常的
            if (error.code !== 'ENOENT') {
                this.log(`扫描脚本目录失败 ${scriptsDir}: ${error.message}`);
            }
        }

        // 扫描技能根目录下的脚本文件
        try {
            const entries = await fs.readdir(skillPath, { withFileTypes: true });
            
            for (const entry of entries) {
                if (entry.isFile()) {
                    const fileName = entry.name;
                    // 只包含常见的脚本文件类型
                    if (fileName.endsWith('.py') || fileName.endsWith('.js') || fileName.endsWith('.sh') || fileName.endsWith('.ps1') || fileName.endsWith('.bat')) {
                        scripts.push({
                            name: fileName,
                            path: path.join(skillPath, fileName)
                        });
                    }
                }
            }
        } catch (error) {
            this.log(`扫描技能根目录失败 ${skillPath}: ${error.message}`);
        }

        return scripts;
    }

    /**
     * 获取所有技能（带缓存）
     * @param {boolean} forceRefresh - 是否强制刷新缓存
     * @returns {Promise<Array>} 技能列表
     */
    async getAllSkills(forceRefresh = false) {
        const now = Date.now();
        
        if (!forceRefresh && 
            this.skillsCache.size > 0 && 
            (now - this.lastScanTime) < this.cacheValidDuration) {
            this.log('使用缓存的技能列表');
            return Array.from(this.skillsCache.values());
        }

        this.log('重新扫描技能目录');
        const skills = await this.scanSkillsDirectory();
        
        // 更新缓存
        this.skillsCache.clear();
        this.toolRegistry.clear();
        
        for (const skill of skills) {
            this.skillsCache.set(skill.name, skill);
            // 自动注册为工具
            this.toolRegistry.registerSkillAsTool(skill.name, skill);
        }
        this.lastScanTime = now;

        return skills;
    }

    /**
     * 获取特定技能
     * @param {string} skillName - 技能名称
     * @returns {Promise<Object|null>} 技能对象，未找到返回 null
     */
    async getSkill(skillName) {
        const skills = await this.getAllSkills();
        return skills.find(s => s.name === skillName) || null;
    }

    /**
     * 获取所有可用工具
     * @returns {Array} 工具列表
     */
    getAllTools() {
        return this.toolRegistry.getAllTools();
    }

    /**
     * 获取工具定义
     * @param {string} name - 工具名称
     * @returns {Object|null} 工具定义
     */
    getTool(name) {
        return this.toolRegistry.getTool(name);
    }

    /**
     * 生成技能列表的文本描述
     * @returns {Promise<string>} 技能描述文本
     */
    async generateSkillsDescription() {
        const skills = await this.getAllSkills();
        
        if (skills.length === 0) {
            return '当前没有可用的 Agent Skills。请在 skills 目录下创建技能文件夹和 SKILL.md 文件。';
        }

        const lines = ['## 可用的 Agent Skills\n'];
        
        for (const skill of skills) {
            lines.push(`### ${skill.name}`);
            lines.push(`描述: ${skill.description}`);
            
            if (skill.scripts.length > 0) {
                lines.push(`可用脚本: ${skill.scripts.map(s => s.name).join(', ')}`);
            }
            
            lines.push('');
        }

        return lines.join('\n');
    }

    /**
     * 清除缓存
     */
    clearCache() {
        this.skillsCache.clear();
        this.lastScanTime = 0;
        this.log('技能缓存已清除');
    }
}

module.exports = SkillDiscover;
