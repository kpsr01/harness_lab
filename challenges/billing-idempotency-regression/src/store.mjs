// In-memory transactional repository, modeling a database unique event ID constraint.
export function createStore(accounts = {}) {
  let state = { accounts: new Map(Object.entries(accounts)), processed: new Set() };
  let tail = Promise.resolve();
  let rejectNext = false;
  function transaction(work) {
    const result = tail.then(async () => {
      const draft = { accounts: new Map(state.accounts), processed: new Set(state.processed) };
      const tx = {
        hasAccount: id => draft.accounts.has(id),
        hasProcessed: id => draft.processed.has(id),
        markProcessed(id) {
          if (draft.processed.has(id)) throw Error("Duplicate event ID");
          draft.processed.add(id);
        },
        async grantCredits(id, count) {
          // Yield to make concurrent deliveries observable in tests.
          await Promise.resolve();
          if (rejectNext) { rejectNext = false; throw Error("Simulated write failure"); }
          if (!draft.accounts.has(id)) throw Error("Unknown account");
          const balance = draft.accounts.get(id) + count;
          if (!Number.isSafeInteger(balance)) throw Error("Credit balance overflow");
          draft.accounts.set(id, balance);
        },
      };
      const value = await work(tx);
      state = draft;
      return value;
    });
    tail = result.catch(() => {});
    return result;
  }
  return {
    transaction,
    balance: id => state.accounts.get(id),
    processedCount: () => state.processed.size,
    hasProcessed: id => state.processed.has(id),
    failNextGrant: () => { rejectNext = true; },
  };
}
