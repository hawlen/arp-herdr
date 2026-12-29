/**
 * Poll the store until a review is decided or the human asks the agent a
 * question (or the timeout elapses).
 *
 * Delivering an Ask marks the conversation cursor, so the same question is
 * never handed over twice — that is what stops a hook round-tripping with the
 * human forever. Marking is "delivered", not "answered": an Ask the agent
 * ignores simply stops being offered, and the thread stays visibly open in the
 * review UI for the human to re-ask or resolve.
 */
export async function waitForDecisionOrAsk(store, reviewId, timeoutSeconds) {
    const deadline = Date.now() + timeoutSeconds * 1000;
    for (;;) {
        const review = await store.getReview(reviewId);
        if (!review)
            return { kind: 'timedOut' };
        if (review.status !== 'pending')
            return { kind: 'decided', review };
        const messages = await store.getReviewMessages(reviewId);
        if (messages.comments.length > 0) {
            await store.markAgentCursor(reviewId, messages.cursor);
            return {
                kind: 'ask',
                review,
                comments: messages.comments,
                cursor: messages.cursor,
            };
        }
        if (Date.now() >= deadline)
            return { kind: 'timedOut' };
        await sleep(500);
    }
}
/**
 * Poll the store until a review is decided (or the timeout elapses).
 * Returns the resolved review, or undefined on timeout / missing review.
 */
export async function waitForDecision(store, reviewId, timeoutSeconds) {
    const outcome = await waitForDecisionOrAsk(store, reviewId, timeoutSeconds);
    if (outcome.kind === 'decided')
        return outcome.review;
    if (outcome.kind === 'ask')
        return outcome.review;
    return undefined;
}
function sleep(ms) {
    return new Promise((r) => setTimeout(r, ms));
}
//# sourceMappingURL=poll.js.map