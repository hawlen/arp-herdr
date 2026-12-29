import { sanitizeProjectKey } from '../../shared/keys.js';
import { ensureDir, listDirs, readJson, removePath, writeJson } from '../util/fs.js';
import { sameProjectCwd } from '../util/project-cwd.js';
/** Display name of a project: the given name, else the worktree folder name. */
function displayName(cwd, name) {
    return name?.trim() || cwd.split('/').filter(Boolean).pop() || cwd;
}
/** Project-level persistence: meta.json lifecycle + discovery. */
export class ProjectStore {
    layout;
    constructor(layout) {
        this.layout = layout;
    }
    async getOrCreate(cwd, name) {
        const key = sanitizeProjectKey(cwd);
        const existing = await this.get(key);
        if (existing)
            return { meta: existing, created: false };
        return { meta: await this.write(key, cwd, name), created: true };
    }
    /**
     * Create a plan project: one of several plans in the worktree `cwd`, stored
     * under `key` (`<worktree key>.p-<id>`, chosen by the caller). Its display
     * name stays the worktree folder name; the plan title tells plans apart.
     */
    async createPlan(key, cwd, plan, name) {
        return this.write(key, cwd, name, plan);
    }
    async write(key, cwd, name, plan) {
        const now = new Date().toISOString();
        const meta = {
            key,
            name: displayName(cwd, name),
            cwd,
            createdAt: now,
            updatedAt: now,
            currentVersion: 0,
            storage: {},
            ...(plan ? { plan } : {}),
        };
        await ensureDir(this.layout.projectDir(key));
        await writeJson(this.layout.metaFile(key), meta);
        return meta;
    }
    async get(key) {
        return readJson(this.layout.metaFile(key));
    }
    async save(meta) {
        await writeJson(this.layout.metaFile(meta.key), meta);
    }
    /** All projects, most recently active first. */
    async list() {
        const keys = await listDirs(this.layout.projectsDir);
        const metas = [];
        for (const key of keys) {
            const meta = await readJson(this.layout.metaFile(key));
            if (meta)
                metas.push(meta);
        }
        return metas.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    }
    /**
     * Every project of one worktree — its plans and its legacy project — most
     * recently active first. Many projects share a cwd now, so this is how a
     * worktree's plans are found.
     */
    async listByWorktree(cwd) {
        return (await this.list()).filter((p) => sameProjectCwd(p.cwd, cwd));
    }
    async setGistBinding(key, binding) {
        const meta = await this.get(key);
        if (!meta)
            return;
        meta.storage = { ...meta.storage, gist: binding };
        await this.save(meta);
    }
    async remove(key) {
        await removePath(this.layout.projectDir(key));
    }
}
//# sourceMappingURL=projects.js.map