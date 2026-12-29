import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
export const APP_NAME = 'agent-plan-review';
/** Keep in sync with package.json version. */
export const APP_VERSION = '1.0.0';
export const DEFAULT_PORT = 4620;
/** Reviews resolved longer than this are pruned. */
export const RESOLVED_TTL_MS = 7 * 24 * 3600 * 1000;
export function loadConfig() {
    // AGENT_PLAN_REVIEW_* is canonical; legacy PLAN_REVIEW_* vars still honored.
    const env = (name) => process.env[`AGENT_PLAN_REVIEW_${name}`]?.trim() || process.env[`PLAN_REVIEW_${name}`]?.trim();
    const home = env('HOME') || path.join(os.homedir(), '.agent-plan-review');
    const port = Number.parseInt(env('PORT') ?? '', 10) || DEFAULT_PORT;
    return { home, port };
}
/** Hard timeout (seconds) for blocking hook waits. */
export function reviewTimeoutSeconds() {
    const raw = process.env.AGENT_PLAN_REVIEW_TIMEOUT?.trim() || process.env.PLAN_REVIEW_TIMEOUT?.trim();
    return Number.parseInt(raw ?? '', 10) || 1800;
}
/**
 * Upper bound (seconds) for plan_review_check long-polls. One long call is the
 * intended wait strategy — agents should request the full ceiling and let the
 * long-poll return early the moment the human decides.
 */
export function maxCheckWaitSeconds() {
    const raw = process.env.AGENT_PLAN_REVIEW_MAX_WAIT?.trim() || process.env.PLAN_REVIEW_MAX_WAIT?.trim();
    return Number.parseInt(raw ?? '', 10) || 172800;
}
/** Interval (ms) between keepalive progress notifications during a check poll. */
export function checkProgressIntervalMs() {
    const raw = process.env.AGENT_PLAN_REVIEW_PROGRESS_MS?.trim();
    return Math.max(Number.parseInt(raw ?? '', 10) || 20000, 250);
}
export function serverJsonPath(cfg) {
    return path.join(cfg.home, 'server.json');
}
export function appConfigPath(home) {
    return path.join(home, 'config.json');
}
/**
 * Read <home>/config.json. A missing, unreadable or malformed file is an empty
 * config — fail open, every integration stays off.
 */
export function readAppConfig(home) {
    try {
        const parsed = JSON.parse(fs.readFileSync(appConfigPath(home), 'utf8'));
        return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
    }
    catch {
        return {};
    }
}
/** Write <home>/config.json atomically (temp file + rename). */
export function writeAppConfig(home, config) {
    const file = appConfigPath(home);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const tmp = `${file}.${process.pid}.${crypto.randomUUID()}.tmp`;
    fs.writeFileSync(tmp, `${JSON.stringify(config, null, 2)}\n`);
    fs.renameSync(tmp, file);
}
/**
 * Effective Herdr settings: config.json, with AGENT_PLAN_REVIEW_HERDR=0|1
 * overriding `enabled`. Anything that is not literally `true` counts as off.
 */
export function herdrSettings(home, env = process.env) {
    const raw = readAppConfig(home).integrations?.herdr;
    const herdr = raw && typeof raw === 'object' ? raw : {};
    let enabled = herdr.enabled === true;
    const override = env.AGENT_PLAN_REVIEW_HERDR?.trim();
    if (override === '1')
        enabled = true;
    else if (override === '0')
        enabled = false;
    return { enabled, openBrowser: herdr.openBrowser === true };
}
/** Persist Herdr settings, keeping every other key of config.json. */
export function setHerdrSettings(home, settings) {
    const config = readAppConfig(home);
    const integrations = config.integrations && typeof config.integrations === 'object' ? config.integrations : {};
    writeAppConfig(home, { ...config, integrations: { ...integrations, herdr: settings } });
}
//# sourceMappingURL=config.js.map