import { padVersion } from './paths.js';
import { ensureDir, exists, listDirs, listFiles, readJson, readText, removePath, writeJson, writeText } from '../util/fs.js';
/**
 * Version persistence — immutable snapshots. Files are written once and never
 * mutated; deletion is the only lifecycle event.
 */
export class VersionStore {
    layout;
    constructor(layout) {
        this.layout = layout;
    }
    async write(projectKey, input) {
        const { n, kind, hash } = input;
        await ensureDir(this.layout.versionsDir(projectKey));
        const info = {
            n,
            createdAt: input.createdAt ?? new Date().toISOString(),
            kind,
            docCount: kind === 'tree' ? (input.manifest?.docs.length ?? 0) : 1,
            hash,
            ...(input.author ? { author: input.author } : {}),
        };
        await writeJson(this.layout.versionMetaFile(projectKey, n), info);
        if (kind === 'single') {
            await writeText(this.layout.versionMdFile(projectKey, n), input.markdown ?? '');
        }
        else {
            const dir = this.layout.versionDir(projectKey, n);
            await ensureDir(dir);
            await writeJson(this.layout.manifestFile(projectKey, n), input.manifest);
            for (const doc of input.manifest.docs) {
                await writeText(this.layout.docFile(projectKey, n, doc.slug), input.docBodies?.get(doc.slug) ?? '');
            }
        }
        return info;
    }
    async readMeta(projectKey, n) {
        return readJson(this.layout.versionMetaFile(projectKey, n));
    }
    async listMetas(projectKey) {
        const names = await listFiles(this.layout.versionsDir(projectKey));
        const metas = [];
        for (const name of names) {
            if (!name.endsWith('.json'))
                continue;
            const meta = await readJson(`${this.layout.versionsDir(projectKey)}/${name}`);
            if (meta)
                metas.push(meta);
        }
        return metas.sort((a, b) => a.n - b.n);
    }
    async readManifest(projectKey, n) {
        return readJson(this.layout.manifestFile(projectKey, n));
    }
    async readMarkdown(projectKey, n) {
        return readText(this.layout.versionMdFile(projectKey, n));
    }
    async readDoc(projectKey, n, slug) {
        return readText(this.layout.docFile(projectKey, n, slug));
    }
    /**
     * Delete one version's files. Returns the surviving version metas so the
     * caller can recompute project meta.
     */
    async deleteFiles(projectKey, n) {
        await removePath(this.layout.versionMetaFile(projectKey, n));
        await removePath(this.layout.versionMdFile(projectKey, n));
        await removePath(this.layout.versionDir(projectKey, n));
    }
    /** True when any version files exist for this project. */
    async hasAny(projectKey) {
        return exists(this.layout.versionsDir(projectKey));
    }
    /** Highest surviving version number (0 when none). */
    async maxSurvivor(projectKey) {
        const metas = await this.listMetas(projectKey);
        return metas.length > 0 ? metas[metas.length - 1].n : 0;
    }
    /** All version directories (used by bulk cleanup sanity checks). */
    async listTreeDirs(projectKey) {
        return listDirs(this.layout.versionsDir(projectKey));
    }
}
export { padVersion };
//# sourceMappingURL=versions.js.map