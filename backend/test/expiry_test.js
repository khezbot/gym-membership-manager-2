// WP1 tests: FR-09 automatic membership expiry and NFR-05 reliability of the
// hourly expiry check (Singleton pattern, encapsulation).
const chai = require('chai');
const sinon = require('sinon');
const mongoose = require('mongoose');
const Membership = require('../models/Membership');
const { expireOverdue } = require('../services/expiry/expireOverdue');
const { ExpiryScheduler } = require('../services/expiry/ExpiryScheduler');
const { requestMembership, cancelMembership, runExpiryCheck } = require('../controllers/membershipController');

const { expect } = chai;
const id = () => new mongoose.Types.ObjectId();
const mockRes = () => ({ status: sinon.stub().returnsThis(), json: sinon.spy() });
const HOUR = 60 * 60 * 1000;

afterEach(() => {
  sinon.restore();
  ExpiryScheduler.resetForTests();
});

describe('FR-09 Membership expiry (expireOverdue)', () => {
  it('expires only active memberships whose end date has been reached', async () => {
    const now = new Date('2026-12-10T08:00:00+10:00'); // 10 December in Brisbane
    const overdue = [{ _id: id() }, { _id: id() }];
    const find = sinon.stub(Membership, 'find').returns({ select: sinon.stub().resolves(overdue) });
    const updateMany = sinon.stub(Membership, 'updateMany').resolves({ modifiedCount: 2 });
    const expired = await expireOverdue(now);
    expect(find.firstCall.args[0]).to.deep.equal({ status: 'active', endDate: { $lte: new Date('2026-12-10T00:00:00Z') } });
    expect(updateMany.firstCall.args[0]).to.deep.equal({ _id: { $in: overdue.map((m) => m._id) }, status: 'active' });
    expect(updateMany.firstCall.args[1]).to.deep.equal({ $set: { status: 'expired' } });
    expect(expired).to.have.length(2);
  });

  it("uses the gym's midnight: just after midnight in Brisbane, yesterday's end dates are due", async () => {
    const find = sinon.stub(Membership, 'find').returns({ select: sinon.stub().resolves([]) });
    await expireOverdue(new Date('2027-01-01T00:05:00+10:00')); // still 31 December in UTC
    expect(find.firstCall.args[0].endDate.$lte.toISOString()).to.equal('2027-01-01T00:00:00.000Z');
  });

  it('changes nothing when no membership is overdue (a second run is harmless)', async () => {
    sinon.stub(Membership, 'find').returns({ select: sinon.stub().resolves([]) });
    const updateMany = sinon.stub(Membership, 'updateMany');
    expect(await expireOverdue()).to.deep.equal([]);
    expect(updateMany.called).to.be.false;
  });

  it('lets a member with an expired membership request a new plan (expired is not "open")', async () => {
    sinon.stub(require('../models/Plan'), 'findById').resolves({ _id: id(), isActive: true, price: 59 });
    const findOne = sinon.stub(Membership, 'findOne').resolves(null);
    const doc = { status: 'pending', populate: sinon.stub().resolvesThis() };
    sinon.stub(Membership, 'create').resolves(doc);
    const res = mockRes();
    await requestMembership({ user: { id: id() }, body: { planId: id(), startDate: new Date().toLocaleDateString('en-CA') } }, res);
    expect(findOne.firstCall.args[0].status).to.deep.equal({ $in: ['pending', 'active'] });
    expect(res.status.calledWith(201)).to.be.true;
  });

  it('refuses to cancel an expired membership (400)', async () => {
    const memberId = id();
    sinon.stub(Membership, 'findById').resolves({ member: memberId, status: 'expired' });
    const res = mockRes();
    await cancelMembership({ params: { id: 'm1' }, user: { id: memberId } }, res);
    expect(res.status.calledWith(400)).to.be.true;
    expect(res.json.firstCall.args[0].message).to.include('expired');
  });

  it('accepts "expired" as a membership status in the model', () => {
    expect(Membership.STATUSES).to.include('expired');
    const m = new Membership({ member: id(), plan: id(), startDate: new Date(), status: 'expired' });
    expect(m.validateSync()).to.be.undefined;
  });
});

describe('NFR-05 Expiry scheduler (Singleton, encapsulation)', () => {
  it('always returns the same scheduler instance', () => {
    expect(ExpiryScheduler.getInstance()).to.equal(ExpiryScheduler.getInstance());
  });

  it('cannot be created with "new"', () => {
    expect(() => new ExpiryScheduler()).to.throw('singleton');
  });

  it('keeps its timer and job private', () => {
    const scheduler = ExpiryScheduler.getInstance(sinon.stub().resolves([]));
    expect(scheduler.timer).to.be.undefined;
    expect(scheduler.job).to.be.undefined;
    expect(Object.keys(scheduler)).to.deep.equal([]);
  });

  it('runs at start-up and then every 60 minutes, even if start() is called twice', async () => {
    const clock = sinon.useFakeTimers();
    const job = sinon.stub().resolves([]);
    const scheduler = ExpiryScheduler.getInstance(job, HOUR);
    expect(scheduler.start()).to.be.true;
    expect(scheduler.start()).to.be.false; // second call ignored: still one timer
    await clock.tickAsync(2 * HOUR);
    expect(job.callCount).to.equal(3); // at start-up, after 1 hour, after 2 hours
    expect(scheduler.status()).to.include({ running: true, intervalMinutes: 60 });
  });

  it('keeps running after a failed check and records the last successful run', async () => {
    const clock = sinon.useFakeTimers();
    sinon.stub(console, 'error');
    const job = sinon.stub();
    job.onFirstCall().rejects(new Error('DB down'));
    job.resolves([{ _id: id() }]);
    sinon.stub(console, 'log');
    const scheduler = ExpiryScheduler.getInstance(job, HOUR);
    scheduler.start();
    await clock.tickAsync(HOUR);
    expect(job.callCount).to.equal(2);
    expect(scheduler.status()).to.include({ running: true, lastExpiredCount: 1 });
    scheduler.stop();
    expect(scheduler.status().running).to.be.false;
  });
});

describe('FR-09 Admin "Run expiry check" endpoint (runExpiryCheck)', () => {
  it('runs the check now and reports how many memberships expired', async () => {
    sinon.stub(console, 'log');
    ExpiryScheduler.getInstance(sinon.stub().resolves([{ _id: id() }, { _id: id() }]));
    const res = mockRes();
    await runExpiryCheck({}, res);
    expect(res.json.firstCall.args[0]).to.include({ expired: 2 });
  });

  it('returns 500 if the check fails', async () => {
    ExpiryScheduler.getInstance(sinon.stub().rejects(new Error('DB down')));
    const res = mockRes();
    await runExpiryCheck({}, res);
    expect(res.status.calledWith(500)).to.be.true;
  });
});
