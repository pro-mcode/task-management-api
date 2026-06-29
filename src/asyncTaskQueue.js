export class AsyncTaskQueue {
  constructor({
    worker,
    concurrency = 2,
    maxAttempts = 3,
    retryDelayMs = 100,
    onFailure = async () => {}
  } = {}) {
    if (typeof worker !== "function") {
      throw new TypeError("AsyncTaskQueue requires a worker function.");
    }

    this.worker = worker;
    this.concurrency = concurrency;
    this.maxAttempts = maxAttempts;
    this.retryDelayMs = retryDelayMs;
    this.onFailure = onFailure;
    this.pending = [];
    this.activeCount = 0;
    this.retryTimerCount = 0;
    this.idleResolvers = [];
  }

  enqueue(job) {
    const queuedJob = {
      ...job,
      attemptsMade: 0
    };

    this.pending.push(queuedJob);
    // Defer draining so callers can finish their response path before work starts.
    queueMicrotask(() => this.drain());
    return queuedJob;
  }

  size() {
    return this.pending.length + this.activeCount + this.retryTimerCount;
  }

  waitForIdle() {
    if (this.isIdle()) {
      return Promise.resolve();
    }

    return new Promise((resolve) => {
      this.idleResolvers.push(resolve);
    });
  }

  isIdle() {
    return this.pending.length === 0 && this.activeCount === 0 && this.retryTimerCount === 0;
  }

  drain() {
    // Start only as many jobs as the configured concurrency allows.
    while (this.activeCount < this.concurrency && this.pending.length > 0) {
      const job = this.pending.shift();
      this.activeCount += 1;

      this.run(job)
        // run() already handles job failure through retries/onFailure.
        .catch(() => {})
        .finally(() => {
          this.activeCount -= 1;
          this.drain();
          this.resolveIdleIfReady();
        });
    }

    this.resolveIdleIfReady();
  }

  async run(job) {
    job.attemptsMade += 1;

    try {
      await this.worker(job, { attempt: job.attemptsMade });
    } catch (error) {
      if (job.attemptsMade < this.maxAttempts) {
        this.retryTimerCount += 1;
        // Linear backoff gives transient failures a little breathing room before retrying.
        setTimeout(() => {
          this.retryTimerCount -= 1;
          this.pending.push(job);
          this.drain();
          this.resolveIdleIfReady();
        }, this.retryDelayMs * job.attemptsMade);
        return;
      }

      await this.onFailure(job, error);
    }
  }

  resolveIdleIfReady() {
    if (!this.isIdle()) {
      return;
    }

    // Tests and graceful workflows can wait until active, pending, and retry jobs settle.
    const resolvers = this.idleResolvers.splice(0);
    for (const resolve of resolvers) {
      resolve();
    }
  }
}
