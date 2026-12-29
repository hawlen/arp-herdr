/**
 * Shared domain model + API contracts.
 *
 * This module is the single source of truth for every shape that crosses the
 * wire between the Express server and the React client. Both sides import from
 * here — never hand-duplicate a DTO.
 */
export const MAX_QUOTE_LEN = 2000;
/**
 * Pseudo project key for a move: "a new plan in the source's worktree". Real
 * keys end in an 8-hex path hash (see keys.ts), so it can never clash with one.
 */
export const NEW_PLAN_TARGET = 'new-plan';
//# sourceMappingURL=types.js.map