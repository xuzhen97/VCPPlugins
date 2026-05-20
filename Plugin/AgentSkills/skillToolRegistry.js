/**
 * 技能工具注册表
 * 支持声明式工具注册和自动转换
 */
class SkillToolRegistry {
  constructor() {
    this.tools = new Map();
  }

  /**
   * 注册工具
   * @param {string} name - 工具名称
   * @param {Object} definition - 工具定义
   */
  register(name, definition) {
    this.tools.set(name, {
      description: definition.description,
      args: definition.args || {},
      execute: definition.execute,
    });
  }

  /**
   * 获取工具
   * @param {string} name - 工具名称
   * @returns {Object|null} 工具定义
   */
  getTool(name) {
    return this.tools.get(name) || null;
  }

  /**
   * 获取所有工具
   * @returns {Array} 工具列表
   */
  getAllTools() {
    return Array.from(this.tools.entries()).map(([name, tool]) => ({
      name,
      description: tool.description,
      args: tool.args,
    }));
  }

  /**
   * 将技能注册为工具
   * @param {string} skillName - 技能名称
   * @param {Object} skillData - 技能数据
   */
  registerSkillAsTool(skillName, skillData) {
    const subSkills = skillData.metadata?.skills || [];
    
    for (const subSkill of subSkills) {
      const actions = subSkill.parameters?.properties?.action?.enum || [];
      
      for (const action of actions) {
        const toolName = `${skillName}_${subSkill.name}_${action}`;
        
        this.register(toolName, {
          description: `${skillData.description} - ${subSkill.description} (${action})`,
          args: this.extractArgs(subSkill.parameters),
          execute: async (args, ctx) => {
            // 这里可以调用 skillExecutor
            // 由于循环依赖问题，实际执行逻辑在外部处理
            return {
              skillName,
              action,
              args
            };
          },
        });
      }
    }
  }

  /**
   * 提取参数定义
   * @param {Object} parameters - 参数定义
   * @returns {Object} 工具参数
   */
  extractArgs(parameters) {
    const args = {};
    if (parameters?.properties) {
      for (const [key, prop] of Object.entries(parameters.properties)) {
        if (key !== 'action') {
          args[key] = {
            type: prop.type,
            description: prop.description,
            required: parameters.required?.includes(key),
            examples: prop.examples,
          };
        }
      }
    }
    return args;
  }

  /**
   * 注销工具
   * @param {string} name - 工具名称
   */
  unregister(name) {
    this.tools.delete(name);
  }

  /**
   * 清空所有工具
   */
  clear() {
    this.tools.clear();
  }
}

module.exports = { SkillToolRegistry };
