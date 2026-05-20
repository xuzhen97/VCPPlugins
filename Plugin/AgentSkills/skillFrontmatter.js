
/**
 * YAML frontmatter 解析器
 * 兼容 OpenClaw 和 Agent Skills 规范
 * 可移植设计：不依赖外部 npm 包
 */

class SkillFrontmatter {
    static parse(content) {
        const frontmatterMatch = content.match(/^---\n([\s\S]*?)\n---/);
        
        if (!frontmatterMatch) {
            return null;
        }

        const yamlContent = frontmatterMatch[1];
        const instructions = content.substring(frontmatterMatch[0].length).trim();
        
        const metadata = this.parseSimpleYaml(yamlContent);
        
        return {
            metadata,
            instructions,
            hasFrontmatter: true
        };
    }

    static parseSimpleYaml(yamlContent) {
        const metadata = {};
        const lines = yamlContent.split('\n');
        
        for (let i = 0; i < lines.length; i++) {
            let line = lines[i].trimRight();
            
            if (line.trim() === '' || line.trim().startsWith('#')) {
                continue;
            }

            const indentLevel = line.search(/\S/);
            const trimmedLine = line.trim();

            const colonIndex = trimmedLine.indexOf(':');
            
            if (colonIndex > 0) {
                const key = trimmedLine.substring(0, colonIndex).trim();
                let value = trimmedLine.substring(colonIndex + 1).trim();
                
                if (value.startsWith('{')) {
                    try {
                        value = JSON.parse(value);
                    } catch (e) {
                    }
                } else if (value.startsWith('[')) {
                    value = this.parseYamlArray(value);
                } else if (value.startsWith('"') || value.startsWith("'")) {
                    value = value.slice(1, -1);
                } else if (value.toLowerCase() === 'true') {
                    value = true;
                } else if (value.toLowerCase() === 'false') {
                    value = false;
                } else if (!isNaN(value) && value !== '') {
                    value = parseFloat(value);
                }
                
                if (indentLevel === 0) {
                    metadata[key] = value;
                }
            }
        }

        return metadata;
    }

    static parseYamlArray(str) {
        if (str.startsWith('[') && str.endsWith(']')) {
            try {
                return JSON.parse(str);
            } catch (e) {
            }
        }
        
        return str.slice(1, -1).split(',').map(s => s.trim());
    }

    static mergeMetadata(skillJson, frontmatter) {
        if (!frontmatter) {
            return skillJson;
        }

        const result = { ...skillJson };
        
        const meta = frontmatter.metadata;
        if (meta?.name) result.name = meta.name;
        if (meta?.description) result.description = meta.description;
        if (meta?.emoji) result.emoji = meta.emoji;
        if (meta?.homepage) result.homepage = meta.homepage;
        if (meta?.['user-invocable'] !== undefined) {
            result.userInvocable = meta['user-invocable'];
        }
        if (meta?.metadata) result.metadata = meta.metadata;
        if (meta?.os) result.os = meta.os;
        if (meta?.requires) result.requires = meta.requires;
        if (meta?.install) result.install = meta.install;
        if (meta?.primaryEnv) result.primaryEnv = meta.primaryEnv;

        result.instructions = frontmatter.instructions;
        return result;
    }
}

module.exports = SkillFrontmatter;

