
const path = require('path');
const fs = require('fs');

const SECURITY_LEVELS = {
    basic: {
        blockedEnvVars: [],
        maxSkillFileSize: 1048576,
        allowSymlinks: true
    },
    standard: {
        blockedEnvVars: ['OPENSSL_CONF', 'PATH', 'NODE_OPTIONS', 'LD_PRELOAD'],
        maxSkillFileSize: 262144,
        allowSymlinks: false
    },
    strict: {
        blockedEnvVars: ['OPENSSL_CONF', 'PATH', 'NODE_OPTIONS', 'LD_PRELOAD'],
        maxSkillFileSize: 65536,
        allowSymlinks: false
    }
};

class SkillSecurity {
    constructor(config) {
        const level = config?.security?.level || 'standard';
        const enabled = config?.security?.enabled !== false;
        this.config = enabled ? SECURITY_LEVELS[level] : SECURITY_LEVELS.basic;
    }

    checkPath(root, target) {
        const resolvedRoot = path.resolve(root);
        const resolvedTarget = path.resolve(target);
        
        if (target.includes('../')) {
            throw new Error('不安全路径');
        }
        
        if (!this.config.allowSymlinks) {
            try {
                if (fs.lstatSync(resolvedTarget).isSymbolicLink()) {
                    throw new Error('不安全路径：符号链接');
                }
            } catch {}
        }
        
        return target;
    }

    filterEnvVars(vars) {
        const result = {};
        for (const [key, value] of Object.entries(vars || {})) {
            if (!this.config.blockedEnvVars.includes(key)) {
                result[key] = value;
            }
        }
        return result;
    }
}

module.exports = SkillSecurity;

