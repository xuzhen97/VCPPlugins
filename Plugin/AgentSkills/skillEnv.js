
class SkillEnv {
    constructor() {
        this.backup = {};
    }

    set(vars) {
        for (const [key, value] of Object.entries(vars || {})) {
            if (process.env[key] !== undefined) {
                this.backup[key] = process.env[key];
            }
            process.env[key] = value;
        }
    }

    restore() {
        for (const [key, value] of Object.entries(this.backup)) {
            process.env[key] = value;
        }
        const keys = Object.keys(process.env);
        for (const key of keys) {
            if (!(key in this.backup)) {
                delete process.env[key];
            }
        }
        this.backup = {};
    }
}

module.exports = SkillEnv;

