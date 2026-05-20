// skillLoader.js
// Agent Skills 技能加载模块
// 负责将技能指令加载到 AI 上下文，管理已加载技能

const fs = require('fs').promises;
const path = require('path');

class SkillLoader {
    constructor(skillsDir, debugMode = false) {
        this.skillsDir = skillsDir;
        this.debugMode = debugMode;
        this.loadedSkills = new Map(); // 已加载的技能
        this.skillContexts = new Map(); // 技能上下文缓存
    }

    log(message) {
        if (this.debugMode) {
            console.log(`[技能加载] ${message}`);
        }
    }

    /**
     * 加载技能到上下文
     * @param {string} skillName - 技能名称
     * @param {Object} skillData - 技能数据对象
     * @returns {Promise<Object>} 加载结果
     */
    async loadSkill(skillName, skillData) {
        try {
            this.log(`加载技能: ${skillName}`);

            // 构建技能上下文
            const context = {
                name: skillData.name,
                description: skillData.description,
                instructions: skillData.instructions,
                metadata: skillData.metadata,
                loadedAt: new Date().toISOString()
            };

            // 缓存技能上下文
            this.skillContexts.set(skillName, context);
            this.loadedSkills.set(skillName, skillData);

            this.log(`技能 ${skillName} 已加载到上下文`);
            return {
                success: true,
                skill: context
            };
        } catch (error) {
            this.log(`加载技能 ${skillName} 失败: ${error.message}`);
            return {
                success: false,
                error: error.message
            };
        }
    }

    /**
     * 卸载技能
     * @param {string} skillName - 技能名称
     * @returns {Promise<Object>} 卸载结果
     */
    async unloadSkill(skillName) {
        if (this.loadedSkills.has(skillName)) {
            this.loadedSkills.delete(skillName);
            this.skillContexts.delete(skillName);
            this.log(`技能 ${skillName} 已卸载`);
            return { success: true };
        }
        return {
            success: false,
            error: `技能 ${skillName} 未加载`
        };
    }

    /**
     * 获取已加载的技能上下文
     * @param {string} skillName - 技能名称
     * @returns {Object|null} 技能上下文，未找到返回 null
     */
    getSkillContext(skillName) {
        return this.skillContexts.get(skillName) || null;
    }

    /**
     * 获取所有已加载的技能上下文
     * @returns {Array} 技能上下文列表
     */
    getAllLoadedContexts() {
        return Array.from(this.skillContexts.values());
    }

    /**
     * 生成系统提示增强文本
     * @returns {string} 系统提示增强文本
     */
    generateSystemPromptEnhancement() {
        const contexts = this.getAllLoadedContexts();
        
        if (contexts.length === 0) {
            return '';
        }

        const lines = ['\n### 已加载的 Agent Skills\n'];
        
        for (const context of contexts) {
            lines.push(`<skill name="${context.name}">`);
            lines.push(`<description>${context.description}</description>`);
            lines.push(`<instructions>`);
            lines.push(context.instructions);
            lines.push(`</instructions>`);
            lines.push(`</skill>\n`);
        }

        return lines.join('\n');
    }

    /**
     * 检查技能是否已加载
     * @param {string} skillName - 技能名称
     * @returns {boolean} 是否已加载
     */
    isSkillLoaded(skillName) {
        return this.loadedSkills.has(skillName);
    }

    /**
     * 获取已加载技能列表
     * @returns {Array} 技能名称列表
     */
    getLoadedSkillNames() {
        return Array.from(this.loadedSkills.keys());
    }

    /**
     * 清除所有已加载的技能
     */
    clearAll() {
        this.loadedSkills.clear();
        this.skillContexts.clear();
        this.log('所有已加载的技能已清除');
    }
}

module.exports = SkillLoader;
