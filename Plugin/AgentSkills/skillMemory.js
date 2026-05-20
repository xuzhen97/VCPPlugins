const fs = require('fs');
const path = require('path');
const os = require('os');

/**
 * 技能记忆系统
 * 负责保存和加载技能执行历史，提供上下文记忆功能
 */
class SkillMemory {
  constructor(skillName, options = {}) {
    this.skillName = skillName;
    this.maxContextLength = options.maxContextLength || 2000;
    this.maxHistory = options.maxHistory || 10;
    this.storageDir = options.storageDir || path.join(os.homedir(), '.vcp', 'agentskills-memories');
    
    // 修复：清理技能名称中的特殊字符，避免文件名问题
    const safeSkillName = skillName.replace(/[\\/:*?"<>|]/g, '_').trim();
    this.storageFile = path.join(this.storageDir, `${safeSkillName}.json`);
    this.debugMode = options.debugMode || false;
    this.similarityThreshold = options.similarityThreshold || 0.5;
    
    // 确保存储目录存在（修复：使用同步创建，添加错误处理）
    this.ensureDirectoryExists();
  }

  /**
   * 确保存储目录存在
   */
  ensureDirectoryExists() {
    try {
      if (!fs.existsSync(this.storageDir)) {
        fs.mkdirSync(this.storageDir, { recursive: true });
        this.log(`创建存储目录: ${this.storageDir}`);
      }
    } catch (error) {
      console.warn(`[SkillMemory] 创建存储目录失败: ${error.message}`);
      // 降级到临时目录
      this.storageDir = path.join(os.tmpdir(), 'vcp-agentskills-memories');
      this.storageFile = path.join(this.storageDir, `${this.skillName.replace(/[\\/:*?"<>|]/g, '_').trim()}.json`);
      if (!fs.existsSync(this.storageDir)) {
        fs.mkdirSync(this.storageDir, { recursive: true });
      }
    }
  }

  /**
   * 保存执行历史
   * @param {string} action - action 名称
   * @param {Object} params - 执行参数
   * @param {Object} result - 执行结果
   * @param {Object} options - 额外选项
   */
  async saveExecution(action, params, result, options = {}) {
    try {
      const history = await this.loadHistory();
      
      const entry = {
        id: this.generateId(),
        timestamp: Date.now(),
        action,
        params: this.sanitizeParams(params),
        result: this.summarizeResult(result),
        metadata: {
          executionTime: options.executionTime,
          userFeedback: options.userFeedback,
          tags: options.tags || []
        }
      };
      
      history.push(entry);
      
      // 只保留最近 N 条
      if (history.length > this.maxHistory) {
        history.shift();
      }
      
      await this.persist(history);
      
      this.log(`保存执行历史: ${this.skillName}/${action} (ID: ${entry.id})`);
      return entry.id;
    } catch (error) {
      console.warn(`[SkillMemory] 保存历史失败: ${error.message}`);
      return null;
    }
  }

  /**
   * 加载相关上下文
   * @param {string} currentAction - 当前 action
   * @param {Object} currentParams - 当前参数
   * @param {Object} options - 选项
   * @returns {string|null} 格式化的上下文
   */
  async loadRelevantContext(currentAction, currentParams, options = {}) {
    try {
      const history = await this.loadHistory();
      if (history.length === 0) return null;

      const limit = options.limit || 3;
      const minSimilarity = options.minSimilarity || this.similarityThreshold;
      
      // 计算每条记录的相似度并排序
      const scored = history.map(h => ({
        ...h,
        score: this.calculateRelevanceScore(h, currentAction, currentParams)
      })).sort((a, b) => b.score - a.score);

      // 选择最相关的记录
      const relevant = scored.filter(h => h.score >= minSimilarity).slice(0, limit);

      if (relevant.length === 0) return null;

      const context = this.formatContext(relevant, options);
      
      // 长度控制
      if (context.length > this.maxContextLength) {
        return this.truncateContext(context, this.maxContextLength);
      }
      
      return context;
    } catch (error) {
      console.warn(`[SkillMemory] 加载上下文失败: ${error.message}`);
      return null;
    }
  }

  /**
   * 计算相关性分数
   * @param {Object} historyEntry - 历史记录
   * @param {string} currentAction - 当前 action
   * @param {Object} currentParams - 当前参数
   * @returns {number} 相关性分数 (0-1)
   */
  calculateRelevanceScore(historyEntry, currentAction, currentParams) {
    let score = 0;
    
    // Action 匹配得分 (最高)
    if (historyEntry.action === currentAction) {
      score += 0.6;
    }
    
    // 参数相似度得分
    const paramSimilarity = this.calculateSimilarity(historyEntry.params, currentParams);
    score += paramSimilarity * 0.4;
    
    return score;
  }

  /**
   * 格式化上下文
   * @param {Array} records - 历史记录
   * @param {Object} options - 选项
   * @returns {string} 格式化的上下文
   */
  formatContext(records, options = {}) {
    const includeParams = options.includeParams !== false;
    const includeResult = options.includeResult !== false;
    
    let context = `[${this.skillName} 技能历史上下文]\n`;
    context += `以下是你之前执行该技能的相关记录，供参考：\n\n`;
    
    for (const record of records) {
      const date = new Date(record.timestamp).toLocaleString('zh-CN');
      context += `---\n`;
      context += `时间: ${date}\n`;
      context += `Action: ${record.action}\n`;
      
      if (includeParams && record.params) {
        const paramsStr = Object.entries(record.params)
          .map(([k, v]) => `${k}=${JSON.stringify(v)}`)
          .join(', ');
        if (paramsStr) {
          context += `参数: ${paramsStr}\n`;
        }
      }
      
      if (includeResult && record.result) {
        context += `结果: ${record.result}\n`;
      }
      
      if (record.metadata?.userFeedback) {
        context += `反馈: ${record.metadata.userFeedback}\n`;
      }
    }
    
    context += `---\n`;
    context += `\n[历史上下文结束]\n`;
    return context;
  }

  /**
   * 截断上下文
   * @param {string} context - 原始上下文
   * @param {number} maxLength - 最大长度
   * @returns {string} 截断后的上下文
   */
  truncateContext(context, maxLength) {
    if (context.length <= maxLength) return context;
    
    // 尝试保留头部和尾部，截断中间
    const headLength = Math.floor(maxLength * 0.3);
    const tailLength = Math.floor(maxLength * 0.3);
    
    const head = context.substring(0, headLength);
    const tail = context.substring(context.length - tailLength);
    
    return `${head}\n... [中间内容已截断] ...\n${tail}`;
  }

  /**
   * 获取执行统计
   * @returns {Object} 统计信息
   */
  async getStats() {
    try {
      const history = await this.loadHistory();
      
      const stats = {
        totalExecutions: history.length,
        actions: {},
        successRate: 0,
        averageExecutionTime: 0
      };
      
      let successCount = 0;
      let totalExecutionTime = 0;
      let executionTimeCount = 0;
      
      for (const entry of history) {
        // Action 统计
        stats.actions[entry.action] = (stats.actions[entry.action] || 0) + 1;
        
        // 成功率
        if (entry.result && entry.result.includes('成功')) {
          successCount++;
        }
        
        // 执行时间
        if (entry.metadata?.executionTime) {
          totalExecutionTime += entry.metadata.executionTime;
          executionTimeCount++;
        }
      }
      
      stats.successRate = history.length > 0 ? (successCount / history.length * 100).toFixed(1) : 0;
      stats.averageExecutionTime = executionTimeCount > 0 ? (totalExecutionTime / executionTimeCount).toFixed(0) : 0;
      
      return stats;
    } catch (error) {
      console.warn(`[SkillMemory] 获取统计失败: ${error.message}`);
      return null;
    }
  }

  /**
   * 清理敏感参数
   * @param {Object} params - 原始参数
   * @returns {Object} 清理后的参数
   */
  sanitizeParams(params) {
    const sensitiveKeys = ['api_key', 'password', 'token', 'secret', 'auth', 'key', 'credential'];
    const sanitized = { ...params };
    
    for (const key of Object.keys(sanitized)) {
      if (sensitiveKeys.some(sk => key.toLowerCase().includes(sk))) {
        sanitized[key] = '***';
      }
    }
    
    return sanitized;
  }

  /**
   * 总结执行结果
   * @param {Object} result - 执行结果
   * @returns {string} 结果摘要
   */
  summarizeResult(result) {
    if (!result) return '无结果';
    
    if (result.success) {
      if (result.data) {
        const dataType = Array.isArray(result.data) ? 'array' : typeof result.data;
        const length = Array.isArray(result.data) ? result.data.length : 1;
        return `执行成功，返回 ${dataType} (${length} 项)`;
      }
      return '执行成功';
    }
    return `执行失败: ${result.error?.substring(0, 100) || '未知错误'}`;
  }

  /**
   * 计算参数相似度
   * @param {Object} params1 - 参数1
   * @param {Object} params2 - 参数2
   * @returns {number} 相似度 (0-1)
   */
  calculateSimilarity(params1, params2) {
    const keys1 = Object.keys(params1 || {});
    const keys2 = Object.keys(params2 || {});
    
    if (keys1.length === 0 && keys2.length === 0) return 1;
    if (keys1.length === 0 || keys2.length === 0) return 0;
    
    const intersection = keys1.filter(k => keys2.includes(k));
    return intersection.length / Math.max(keys1.length, keys2.length);
  }

  /**
   * 生成唯一 ID
   * @returns {string} 唯一 ID
   */
  generateId() {
    return Date.now().toString(36) + Math.random().toString(36).substr(2, 5);
  }

  /**
   * 加载历史记录
   * @returns {Array} 历史记录
   */
  async loadHistory() {
    try {
      if (!fs.existsSync(this.storageFile)) {
        return [];
      }
      
      const data = fs.readFileSync(this.storageFile, 'utf-8');
      return JSON.parse(data);
    } catch (error) {
      console.warn(`[SkillMemory] 加载历史失败: ${error.message}`);
      return [];
    }
  }

  /**
   * 持久化历史记录
   * @param {Array} history - 历史记录
   */
  async persist(history) {
    try {
      fs.writeFileSync(this.storageFile, JSON.stringify(history, null, 2));
    } catch (error) {
      console.warn(`[SkillMemory] 持久化失败: ${error.message}`);
    }
  }

  /**
   * 清空历史记录
   */
  async clear() {
    try {
      if (fs.existsSync(this.storageFile)) {
        fs.unlinkSync(this.storageFile);
      }
      this.log(`清空历史记录: ${this.skillName}`);
    } catch (error) {
      console.warn(`[SkillMemory] 清空历史失败: ${error.message}`);
    }
  }

  /**
   * 获取所有历史记录
   * @returns {Array} 历史记录
   */
  async getAllHistory() {
    return await this.loadHistory();
  }

  /**
   * 根据 ID 获取历史记录
   * @param {string} id - 记录 ID
   * @returns {Object|null} 历史记录
   */
  async getHistoryById(id) {
    const history = await this.loadHistory();
    return history.find(h => h.id === id) || null;
  }

  /**
   * 添加用户反馈
   * @param {string} id - 记录 ID
   * @param {string} feedback - 用户反馈
   */
  async addFeedback(id, feedback) {
    try {
      const history = await this.loadHistory();
      const entry = history.find(h => h.id === id);
      
      if (entry) {
        entry.metadata = entry.metadata || {};
        entry.metadata.userFeedback = feedback;
        await this.persist(history);
        this.log(`添加反馈: ${id}`);
      }
    } catch (error) {
      console.warn(`[SkillMemory] 添加反馈失败: ${error.message}`);
    }
  }

  /**
   * 日志输出
   * @param {string} message - 日志消息
   */
  log(message) {
    if (this.debugMode) {
      console.log(`[SkillMemory] ${message}`);
    }
  }
}

module.exports = { SkillMemory };
