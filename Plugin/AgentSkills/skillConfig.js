const fs = require('fs');
const path = require('path');
const os = require('os');

/**
 * 默认配置
 */
const DEFAULT_CONFIG = {
  skills: {
    dir: './skills',
    autoDiscover: true,
    systemPromptInjection: true,
    maxSkillDescLength: 200,
    skillBudgetPercent: 0.02,
    contextWindow: 8000,
  },
  eligibility: {
    enabled: true
  },
  security: {
    enabled: true,
    level: 'standard'
  },
  execution: {
    timeout: 60000,
    maxRetries: 3,
    retryDelay: 1000,
  },
  memory: {
    enabled: true,
    maxHistory: 10,
    maxContextLength: 2000,
  },
  debug: {
    enabled: false,
    logLevel: 'info',
  },
};

/**
 * 配置管理器
 */
class SkillConfig {
  constructor(options = {}) {
    this.config = this.load(options);
  }

  /**
   * 加载配置
   * @param {Object} runtimeOptions - 运行时选项
   * @returns {Object} 合并后的配置
   */
  load(runtimeOptions = {}) {
    let fileConfig = {};
    
    // 多路径搜索配置
    // 使用 __dirname 确保在 VCP 插件环境中路径正确
    const pluginDir = path.dirname(__filename);
    const configPaths = [
      // 插件级配置（最高优先级）
      path.join(pluginDir, 'agentskills.config.json'),
      // 项目级配置
      path.join(process.cwd(), 'agentskills.config.json'),
      path.join(process.cwd(), '.vcp', 'agentskills.json'),
      // 用户级配置
      path.join(os.homedir(), '.vcp', 'agentskills.json'),
      // 系统级配置
      path.join(os.homedir(), '.vcp', 'config', 'agentskills.json'),
    ];
    
    for (const configPath of configPaths) {
      if (fs.existsSync(configPath)) {
        try {
          const content = fs.readFileSync(configPath, 'utf-8');
          fileConfig = JSON.parse(content);
          console.log(`[AgentSkills] Config loaded from: ${configPath}`);
          break;
        } catch (e) {
          console.warn(`[AgentSkills] Failed to parse config: ${configPath}`);
        }
      }
    }
    
    // 深度合并：默认 < 文件 < 运行时
    return this.deepMerge(DEFAULT_CONFIG, fileConfig, runtimeOptions);
  }

  /**
   * 深度合并对象
   * @param {...Object} objects - 要合并的对象
   * @returns {Object} 合并后的对象
   */
  deepMerge(...objects) {
    const result = {};
    
    for (const obj of objects) {
      for (const key of Object.keys(obj || {})) {
        if (obj[key] && typeof obj[key] === 'object' && !Array.isArray(obj[key])) {
          result[key] = this.deepMerge(result[key] || {}, obj[key]);
        } else if (obj[key] !== undefined) {
          result[key] = obj[key];
        }
      }
    }
    
    return result;
  }

  /**
   * 获取配置值
   * @param {string} path - 配置路径（点号分隔）
   * @returns {any} 配置值
   */
  get(path) {
    return path.split('.').reduce((obj, key) => obj?.[key], this.config);
  }

  /**
   * 设置配置值
   * @param {string} path - 配置路径
   * @param {any} value - 配置值
   */
  set(path, value) {
    const keys = path.split('.');
    const lastKey = keys.pop();
    const target = keys.reduce((obj, key) => {
      if (!obj[key]) obj[key] = {};
      return obj[key];
    }, this.config);
    target[lastKey] = value;
  }

  /**
   * 保存配置到文件
   * @param {string} configPath - 配置文件路径
   */
  save(configPath) {
    try {
      fs.writeFileSync(configPath, JSON.stringify(this.config, null, 2));
      console.log(`[AgentSkills] Config saved to: ${configPath}`);
    } catch (error) {
      console.error(`[AgentSkills] Failed to save config: ${error.message}`);
    }
  }
}

module.exports = { SkillConfig, DEFAULT_CONFIG };
