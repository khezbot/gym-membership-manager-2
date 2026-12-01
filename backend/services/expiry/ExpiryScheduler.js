const { expireOverdue } = require('./expireOverdue');

const HOUR_MS = 60 * 60 * 1000;

// Singleton pattern (FR-09, NFR-05).
// Each server process needs exactly one timer that runs the expiry check.
// getInstance() always returns the same scheduler, and start() does nothing
// if the timer is already running, so the job can never be scheduled twice.
//
// Encapsulation: the timer, the job and the last-run details are private
// (#) fields. Other code can only use start(), stop(), runNow() and status(),
// so it cannot replace the job or leave a second timer running.
class ExpiryScheduler {
  static #instance = null;

  static #createToken = Symbol('ExpiryScheduler');

  #job;

  #intervalMs;

  #timer = null;

  #lastRun = null;

  #lastExpiredCount = 0;

  constructor(token, job, intervalMs) {
    if (token !== ExpiryScheduler.#createToken) {
      throw new Error('ExpiryScheduler is a singleton: use ExpiryScheduler.getInstance()');
    }
    this.#job = job;
    this.#intervalMs = intervalMs;
  }

  static getInstance(job = expireOverdue, intervalMs = HOUR_MS) {
    if (!ExpiryScheduler.#instance) {
      ExpiryScheduler.#instance = new ExpiryScheduler(ExpiryScheduler.#createToken, job, intervalMs);
    }
    return ExpiryScheduler.#instance;
  }

  // Runs the check now, then every interval. Returns false if already running.
  start() {
    if (this.#timer) return false;
    this.#tick();
    this.#timer = setInterval(() => this.#tick(), this.#intervalMs);
    if (this.#timer.unref) this.#timer.unref(); // never keeps the process alive on its own
    return true;
  }

  stop() {
    clearInterval(this.#timer);
    this.#timer = null;
  }

  // Runs the check once (also used by the admin "Run expiry check" button).
  async runNow(now = new Date()) {
    const expired = await this.#job(now);
    this.#lastRun = now;
    this.#lastExpiredCount = expired.length;
    if (expired.length) console.log(`[expiry] ${expired.length} membership(s) expired`);
    return expired;
  }

  // Timer callback: a failed run is logged and tried again on the next tick,
  // so one database error never stops the hourly check.
  #tick() {
    return this.runNow().catch((error) => console.error(`[expiry] check failed: ${error.message}`));
  }

  status() {
    return {
      running: this.#timer !== null,
      intervalMinutes: this.#intervalMs / 60000,
      lastRun: this.#lastRun,
      lastExpiredCount: this.#lastExpiredCount,
    };
  }

  // Tests only: forget the instance so each test starts with a fresh scheduler.
  static resetForTests() {
    if (ExpiryScheduler.#instance) ExpiryScheduler.#instance.stop();
    ExpiryScheduler.#instance = null;
  }
}

module.exports = { ExpiryScheduler };
