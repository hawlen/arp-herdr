import path from 'node:path';
export function createLayout(cfg) {
    const home = cfg.home;
    const pad = (n) => String(n).padStart(4, '0');
    return {
        home,
        reviewsDir: path.join(home, 'reviews'),
        projectsDir: path.join(home, 'projects'),
        imagesDir: path.join(home, 'images'),
        projectDir: (key) => path.join(home, 'projects', key),
        metaFile: (key) => path.join(home, 'projects', key, 'meta.json'),
        versionsDir: (key) => path.join(home, 'projects', key, 'versions'),
        commentsDir: (key) => path.join(home, 'projects', key, 'comments'),
        locksDir: (key) => path.join(home, 'projects', key, 'locks'),
        versionMetaFile: (key, n) => path.join(home, 'projects', key, 'versions', `${pad(n)}.json`),
        versionMdFile: (key, n) => path.join(home, 'projects', key, 'versions', `${pad(n)}.md`),
        versionDir: (key, n) => path.join(home, 'projects', key, 'versions', `${pad(n)}`),
        manifestFile: (key, n) => path.join(home, 'projects', key, 'versions', `${pad(n)}`, 'manifest.json'),
        docFile: (key, n, slug) => path.join(home, 'projects', key, 'versions', `${pad(n)}`, `${slug}.md`),
        commentsFile: (key, n) => path.join(home, 'projects', key, 'comments', `${pad(n)}.json`),
        reviewFile: (id) => path.join(home, 'reviews', `${id}.json`),
    };
}
export const padVersion = (n) => String(n).padStart(4, '0');
//# sourceMappingURL=paths.js.map