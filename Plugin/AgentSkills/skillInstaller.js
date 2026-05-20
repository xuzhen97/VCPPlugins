
const { execSync } = require('child_process');

class SkillInstaller {
    static getAvailableInstallers() {
        const available = [];
        
        if (process.platform !== 'win32') {
            try {
                execSync('which brew >/dev/null 2>&1');
                available.push('brew');
            } catch {}
        }
        
        try {
            execSync('npm --version >/dev/null 2>&1');
            available.push('npm');
        } catch {}
        
        try {
            execSync('pip --version >/dev/null 2>&1');
            available.push('pip');
        } catch {}
        
        return available;
    }

    static async install(skill, config) {
        const installData = skill.metadata?.openclaw?.install || [];
        if (installData.length === 0) {
            return { success: true, message: '无需安装依赖' };
        }

        const availableInstallers = this.getAvailableInstallers();
        
        for (const item of installData) {
            if (availableInstallers.includes(item.kind)) {
                try {
                    const cmd = this.buildCommand(item);
                    console.log('[AgentSkills] 安装:', cmd);
                    
                    execSync(cmd, { stdio: 'inherit' });
                    return { success: true, message: '安装完成' };
                } catch (e) {
                    console.error('[AgentSkills] 安装失败:', e.message);
                }
            }
        }
        
        return {
            success: false, message: '请手动安装依赖' };
    }

    static buildCommand(item) {
        switch (item.kind) {
            case 'brew':
                return `brew install ${item.formula}`;
            case 'npm':
                return `npm install -g ${item.package || item.formula}`;
            case 'pip':
                return `pip install ${item.package || item.formula}`;
            default:
                throw new Error(`未知安装器: ${item.kind}`);
        }
    }
}

module.exports = SkillInstaller;

