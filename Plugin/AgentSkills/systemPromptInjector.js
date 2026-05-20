const fs = require('fs');
const path = require('path');

/**
 * 系统提示注入器
 * 负责将可用技能信息注入到 AI 的系统提示中
 */
class SystemPromptInjector {
  constructor(skillDiscover, options = {}) {
    this.skillDiscover = skillDiscover;
    this.maxDescLength = options.maxDescLength || 200;
    this.budgetPercent = options.budgetPercent || 0.02;
    this.contextWindow = options.contextWindow || 8000;
    this.debugMode = options.debugMode || false;
  }

  /**
   * 计算 Token 预算
   * @returns {number} 字符预算
   */
  calculateBudget() {
    return Math.floor(this.contextWindow * 4 * this.budgetPercent);
  }

  /**
   * 注入系统提示
   * @param {Object} input - 输入对象
   * @param {Object} output - 输出对象（包含 system 数组）
   */
  async inject(input, output) {
    try {
      const skills = await this.skillDiscover.getAllSkills();
      if (skills.length === 0) {
        this.log('没有可用技能，跳过注入');
        return;
      }

      const budget = this.calculateBudget();
      const skillPrompt = this.buildSkillPrompt(skills, budget);
      
      if (!output.system) output.system = [];
      output.system.push(skillPrompt);
      
      this.log(`成功注入系统提示，包含 ${skills.length} 个技能`);
      
      // 注入已激活技能的详细指令
      await this.injectActiveSkillInstructions(output);
    } catch (error) {
      this.log(`注入系统提示失败: ${error.message}`);
    }
  }

  /**
   * 构建技能提示文本
   * @param {Array} skills - 技能列表
   * @param {number} budget - 字符预算
   * @returns {string} 技能提示文本
   */
  buildSkillPrompt(skills, budget) {
    let prompt = `## Agent Skills 可用技能\n\n`;
    prompt += `当用户请求与以下技能匹配时，**必须先调用 Skill 工具**，不要直接回答。\n\n`;
    
    let used = prompt.length;
    
    for (const skill of skills) {
      const entry = this.formatSkillEntry(skill);
      if (used + entry.length <= budget) {
        prompt += entry;
        used += entry.length;
      } else {
        // 预算不足，只保留名称列表
        const minimalEntry = `- ${skill.name}\n`;
        if (used + minimalEntry.length <= budget) {
          prompt += minimalEntry;
          used += minimalEntry.length;
        } else {
          break;
        }
      }
    }
    
    prompt += `\n### 调用方式\n`;
    prompt += `1. 发现技能: {"command": "discover-skills"}\n`;
    prompt += `2. 执行技能: {"command": "execute-skill-script", "skill_name": "<name>", "script_name": "main.py", "action": "<action>"}\n`;
    
    return prompt;
  }

  /**
   * 格式化单个技能条目
   * @param {Object} skill - 技能对象
   * @returns {string} 格式化的技能条目
   */
  formatSkillEntry(skill) {
    const subSkills = skill.metadata?.skills || [];
    let entry = `- **${skill.name}**: ${this.truncate(skill.description, this.maxDescLength)}\n`;
    
    if (subSkills.length > 0) {
      const actions = subSkills.map(sub => {
        const names = sub.parameters?.properties?.action?.enum || [];
        const shortName = sub.name.replace(/^bilibili_/, '');
        return `  - ${shortName}: ${names.join(', ')}`;
      }).join('\n');
      entry += actions + '\n';
    }
    
    return entry;
  }

  /**
   * 注入已激活技能的详细指令
   * @param {Object} output - 输出对象
   */
  async injectActiveSkillInstructions(output) {
    // 获取所有已发现的技能（带有 instructions 的）
    const skills = await this.skillDiscover.getAllSkills();
    
    for (const skill of skills) {
      if (skill.instructions && skill.instructions.length > 0) {
        const instructionText = `<skill name="${skill.name}">\n${skill.instructions}\n</skill>`;
        output.system.push(instructionText);
      }
    }
  }

  /**
   * 截断文本
   * @param {string} text - 原文本
   * @param {number} maxLength - 最大长度
   * @returns {string} 截断后的文本
   */
  truncate(text, maxLength) {
    if (!text || text.length <= maxLength) return text || '';
    return text.substring(0, maxLength - 3) + '...';
  }

  /**
   * 日志输出
   * @param {string} message - 日志消息
   */
  log(message) {
    if (this.debugMode) {
      console.log(`[SystemPromptInjector] ${message}`);
    }
  }
}

module.exports = { SystemPromptInjector };
