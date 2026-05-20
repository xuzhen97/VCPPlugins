
const { execSync } = require('child_process');

class SkillEligibilityChecker {
    static async check(skill, config) {
        if (!config?.eligibility?.enabled) {
            return { eligible: true, skipped: true };
        }

        const errors = [];

        if (!this.checkPlatform(skill)) {
            const required = skill.metadata?.openclaw?.os || [];
            errors.push({
                type: 'platform',
                message: '平台不支持',
                level: 1
            });
        }

        const missingBins = await this.checkBinaries(skill);
        if (missingBins.length > 0) {
            errors.push({
                type: 'binaries',
                message: '缺少二进制: ' + missingBins.join(', '),
                level: 2
            });
        }

        const missingEnv = this.checkEnvironment(skill);
        if (missingEnv.length > 0) {
            errors.push({
                type: 'environment',
                message: '缺少环境变量: ' + missingEnv.join(', '),
                level: 2
            });
        }

        return {
            eligible: errors.length === 0,
            errors,
            warnings: []
        };
    }

    static checkPlatform(skill) {
        const os = skill.metadata?.openclaw?.os;
        if (!os || os.length === 0) {
            return true;
        }
        return os.includes(process.platform);
    }

    static async checkBinaries(skill) {
        const bins = skill.metadata?.openclaw?.requires?.bins || [];
        const missing = [];
        for (const bin of bins) {
            if (!await this.binaryExists(bin)) {
                missing.push(bin);
            }
        }
        return missing;
    }

    static binaryExists(bin) {
        return new Promise((resolve) => {
            try {
                const cmd = process.platform === 'win32'
                    ? `where ${bin} >nul 2>&1`
                    : `which ${bin} >/dev/null 2>&1`;
                execSync(cmd);
                resolve(true);
            } catch {
                resolve(false);
            }
        });
    }

    static checkEnvironment(skill) {
        const envVars = skill.metadata?.openclaw?.requires?.env || [];
        const missing = [];
        for (const env of envVars) {
            if (!process.env[env]) {
                missing.push(env);
            }
        }
        return missing;
    }
}

module.exports = SkillEligibilityChecker;

