// core.setFailed() sets process.exitCode = 1. When jest runs in band (single file, or cached
// timings say the suite is fast) that leaks into jest's own exit code and fails `yarn test`
// even though every test passed.
afterEach(() => {
  process.exitCode = undefined;
});
