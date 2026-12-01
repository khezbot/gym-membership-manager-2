// Unit tests for the remaining Assignment 1 functions and the shared Assignment 2
// platform code (health check, instance adapter, error handling, date rules).
// Database calls are stubbed with Sinon, so no MongoDB connection is needed.
const chai = require('chai');
const chaiHttp = require('chai-http');
const sinon = require('sinon');
const mongoose = require('mongoose');
const bcrypt = require('bcrypt');
const jwt = require('jsonwebtoken');
const { EventEmitter } = require('events');

process.env.JWT_SECRET = process.env.JWT_SECRET || 'unit-test-secret';

const User = require('../models/User');
const Plan = require('../models/Plan');
const Membership = require('../models/Membership');
const { registerUser, loginUser, getProfile, updateUserProfile } = require('../controllers/authController');
const { getPlans, updatePlan, deletePlan } = require('../controllers/planController');
const {
  getMyMemberships, getAllMemberships, cancelMembership, reviewMembership,
} = require('../controllers/membershipController');
const { protect } = require('../middleware/authMiddleware');
const { notFound, errorHandler } = require('../middleware/errorHandler');
const { AppError } = require('../errors/AppError');
const { validateRegister, validatePlan, validateMembershipRequest, addMonths } = require('../utils/validation');
const {
  daysFromToday, calendarDate, gymToday, startOfGymDay, startOfGymMonth,
} = require('../utils/dates');
const { getHealth } = require('../controllers/healthController');
const connectDB = require('../config/db');
const { InstanceInfo, Ec2MetadataAdapter, LocalHostAdapter, instanceInfo } = require('../services/instance/InstanceInfo');
const app = require('../server');

chai.use(chaiHttp);
const { expect } = chai;
const id = () => new mongoose.Types.ObjectId();
const mockRes = () => ({ status: sinon.stub().returnsThis(), json: sinon.spy() });
const tokenFor = (user) => jwt.sign({ id: String(user._id), role: user.role }, process.env.JWT_SECRET);
const stubLoggedInUser = (user) => sinon.stub(User, 'findById').returns({ select: sinon.stub().resolves(user) });

afterEach(() => sinon.restore());

describe('FR-01 Accounts (authController)', () => {
  it('registers a member (201) and never takes the role from the request', async () => {
    sinon.stub(User, 'findOne').resolves(null);
    const create = sinon.stub(User, 'create').callsFake(async (d) => ({ id: 'u1', role: 'member', ...d }));
    const res = mockRes();
    await registerUser({ body: { name: 'Ana', email: 'ana@x.com', password: 'longpassword', role: 'admin' } }, res);
    expect(res.status.calledWith(201)).to.be.true;
    expect(create.firstCall.args[0]).to.not.have.property('role');
    expect(res.json.firstCall.args[0]).to.include({ role: 'member' }).and.have.property('token');
  });

  it('refuses invalid registration details (400) without touching the database', async () => {
    const findOne = sinon.stub(User, 'findOne');
    const res = mockRes();
    await registerUser({ body: { name: '', email: 'bad', password: 'short' } }, res);
    expect(res.status.calledWith(400)).to.be.true;
    expect(res.json.firstCall.args[0].errors).to.have.length(3);
    expect(findOne.called).to.be.false;
  });

  it('refuses an email that is already registered (400)', async () => {
    sinon.stub(User, 'findOne').resolves({ _id: id() });
    const res = mockRes();
    await registerUser({ body: { name: 'Ana', email: 'ana@x.com', password: 'longpassword' } }, res);
    expect(res.status.calledWith(400)).to.be.true;
  });

  it('returns 500 if the database fails during registration', async () => {
    sinon.stub(User, 'findOne').rejects(new Error('DB down'));
    const res = mockRes();
    await registerUser({ body: { name: 'Ana', email: 'ana@x.com', password: 'longpassword' } }, res);
    expect(res.status.calledWith(500)).to.be.true;
  });

  it('logs in with the right password (200) and returns a token and role', async () => {
    sinon.stub(User, 'findOne').resolves({ id: 'u1', name: 'Ana', email: 'ana@x.com', role: 'member', password: 'hash' });
    sinon.stub(bcrypt, 'compare').resolves(true);
    const res = mockRes();
    await loginUser({ body: { email: 'ANA@x.com', password: 'longpassword' } }, res);
    const body = res.json.firstCall.args[0];
    expect(body.role).to.equal('member');
    expect(jwt.verify(body.token, process.env.JWT_SECRET).id).to.equal('u1');
  });

  it('refuses a wrong password or unknown email with the same 401 message', async () => {
    const findOne = sinon.stub(User, 'findOne');
    findOne.onFirstCall().resolves({ password: 'hash' });
    findOne.onSecondCall().resolves(null);
    sinon.stub(bcrypt, 'compare').resolves(false);
    const wrongPassword = mockRes();
    const unknownEmail = mockRes();
    await loginUser({ body: { email: 'a@x.com', password: 'nope' } }, wrongPassword);
    await loginUser({ body: { email: 'b@x.com', password: 'nope' } }, unknownEmail);
    expect(wrongPassword.status.calledWith(401)).to.be.true;
    expect(unknownEmail.status.calledWith(401)).to.be.true;
    expect(wrongPassword.json.firstCall.args[0]).to.deep.equal(unknownEmail.json.firstCall.args[0]);
  });

  it('requires both email and password to log in (400)', async () => {
    const res = mockRes();
    await loginUser({ body: { email: 'a@x.com' } }, res);
    expect(res.status.calledWith(400)).to.be.true;
  });

  it('returns 500 if the database fails during login', async () => {
    sinon.stub(User, 'findOne').rejects(new Error('DB down'));
    const res = mockRes();
    await loginUser({ body: { email: 'a@x.com', password: 'longpassword' } }, res);
    expect(res.status.calledWith(500)).to.be.true;
  });

  it('returns the profile without the password (200)', async () => {
    sinon.stub(User, 'findById').resolves({ name: 'Ana', email: 'a@x.com', role: 'member', phone: '0400 000 000', password: 'hash' });
    const res = mockRes();
    await getProfile({ user: { id: 'u1' } }, res);
    expect(res.status.calledWith(200)).to.be.true;
    expect(res.json.firstCall.args[0]).to.not.have.property('password');
  });

  it('returns 404 for a deleted account and 500 on a database error', async () => {
    const findById = sinon.stub(User, 'findById');
    findById.onFirstCall().resolves(null);
    findById.onSecondCall().rejects(new Error('DB down'));
    const missing = mockRes();
    const broken = mockRes();
    await getProfile({ user: { id: 'u1' } }, missing);
    await getProfile({ user: { id: 'u1' } }, broken);
    expect(missing.status.calledWith(404)).to.be.true;
    expect(broken.status.calledWith(500)).to.be.true;
  });

  it('updates phone and address (200) and refuses an invalid phone (400)', async () => {
    const user = { id: 'u1', name: 'Ana', email: 'a@x.com', role: 'member' };
    user.save = sinon.stub().callsFake(async () => user);
    sinon.stub(User, 'findById').resolves(user);
    const ok = mockRes();
    await updateUserProfile({ user: { id: 'u1' }, body: { phone: '0400 123 456', address: '1 Gym St' } }, ok);
    expect(ok.json.firstCall.args[0]).to.include({ phone: '0400 123 456', address: '1 Gym St' });
    const bad = mockRes();
    await updateUserProfile({ user: { id: 'u1' }, body: { phone: 'call me' } }, bad);
    expect(bad.status.calledWith(400)).to.be.true;
  });

  it('returns 404 when updating a deleted account and 500 on a save error', async () => {
    const findById = sinon.stub(User, 'findById');
    findById.onFirstCall().resolves(null);
    findById.onSecondCall().resolves({ save: sinon.stub().rejects(new Error('DB down')) });
    const missing = mockRes();
    const broken = mockRes();
    await updateUserProfile({ user: { id: 'u1' }, body: {} }, missing);
    await updateUserProfile({ user: { id: 'u1' }, body: { name: 'New' } }, broken);
    expect(missing.status.calledWith(404)).to.be.true;
    expect(broken.status.calledWith(500)).to.be.true;
  });
});

describe('FR-02, NFR-01 Authentication middleware (protect)', () => {
  it('refuses a request without a Bearer token (401)', async () => {
    const res = mockRes();
    const next = sinon.spy();
    await protect({ headers: {} }, res, next);
    await protect({ headers: { authorization: 'Basic abc' } }, res, next);
    expect(res.status.alwaysCalledWith(401)).to.be.true;
    expect(next.called).to.be.false;
  });

  it('refuses a token signed with another secret (401)', async () => {
    const res = mockRes();
    const next = sinon.spy();
    const forged = jwt.sign({ id: 'u1', role: 'admin' }, 'not-the-server-secret');
    await protect({ headers: { authorization: `Bearer ${forged}` } }, res, next);
    expect(res.status.calledWith(401)).to.be.true;
    expect(next.called).to.be.false;
  });

  it('refuses a valid token whose user no longer exists (401)', async () => {
    stubLoggedInUser(null);
    const res = mockRes();
    await protect({ headers: { authorization: `Bearer ${tokenFor({ _id: id(), role: 'member' })}` } }, res, sinon.spy());
    expect(res.status.calledWith(401)).to.be.true;
  });

  it('attaches the user and calls next() for a valid token', async () => {
    const user = { _id: id(), role: 'member' };
    stubLoggedInUser(user);
    const req = { headers: { authorization: `Bearer ${tokenFor(user)}` } };
    const next = sinon.spy();
    await protect(req, mockRes(), next);
    expect(next.calledOnce).to.be.true;
    expect(req.user).to.equal(user);
  });
});

describe('FR-08 Validation boundaries (equivalence classes and boundary values)', () => {
  const now = new Date('2026-12-01T09:00:00+10:00'); // 1 December in Brisbane
  const p = String(id());

  it('accepts valid registration details and lists every problem with invalid ones', () => {
    expect(validateRegister({ name: 'Ana', email: 'a@x.com', password: '12345678' })).to.deep.equal([]);
    expect(validateRegister({ name: ' ', email: 'a@x', password: '1234567' })).to.have.length(3);
  });

  it('checks only the sent fields when a plan is updated, and limits name and description length', () => {
    expect(validatePlan({ price: 0 }, true)).to.deep.equal([]);
    expect(validatePlan({ isActive: 'yes' }, true)).to.deep.equal(['isActive must be true or false']);
    expect(validatePlan({ name: 'x'.repeat(61), durationMonths: 1, price: 1 })).to.have.length(1);
    expect(validatePlan({ name: 'Plan', description: 'x'.repeat(301), durationMonths: 1, price: 1 })).to.have.length(1);
  });

  it('accepts plan durations of 1 and 24 months but not 0, 25 or 1.5', () => {
    [1, 24].forEach((d) => expect(validatePlan({ name: 'P', durationMonths: d, price: 1 })).to.deep.equal([]));
    [0, 25, 1.5].forEach((d) => expect(validatePlan({ name: 'P', durationMonths: d, price: 1 })).to.have.length(1));
  });

  it('accepts a start date of today and of exactly 60 days ahead', () => {
    expect(validateMembershipRequest({ planId: p, startDate: '2026-12-01' }, now)).to.deep.equal([]);
    expect(validateMembershipRequest({ planId: p, startDate: '2027-01-30' }, now)).to.deep.equal([]);
  });

  it('refuses yesterday, 61 days ahead and impossible dates', () => {
    expect(validateMembershipRequest({ planId: p, startDate: '2026-11-30' }, now)).to.include('Start date cannot be in the past');
    expect(validateMembershipRequest({ planId: p, startDate: '2027-01-31' }, now)).to.include('Start date must be within the next 60 days');
    expect(validateMembershipRequest({ planId: p, startDate: '2026-02-30' }, now)).to.include('Start date is not a valid date');
    expect(validateMembershipRequest({}, now)).to.have.length(2);
  });

  it('refuses a plan id that is not a valid database id', () => {
    expect(validateMembershipRequest({ planId: 'abc', startDate: '2026-12-01' }, now)).to.deep.equal(['The chosen plan is not valid']);
  });

  it('uses the gym time zone for "today", not the server time zone', () => {
    const earlyMorningBrisbane = new Date('2026-12-01T06:30:00+10:00'); // still 30 November in UTC
    expect(calendarDate(earlyMorningBrisbane)).to.equal('2026-12-01');
    expect(daysFromToday('2026-12-01', earlyMorningBrisbane)).to.equal(0);
    expect(gymToday(earlyMorningBrisbane).toISOString()).to.equal('2026-12-01T00:00:00.000Z');
  });

  it('finds the start of the day and month in the gym time zone', () => {
    const moment = new Date('2026-12-15T06:30:00+10:00');
    expect(startOfGymDay(moment).toISOString()).to.equal('2026-12-14T14:00:00.000Z'); // midnight in Brisbane
    expect(startOfGymMonth(moment).toISOString()).to.equal('2026-11-30T14:00:00.000Z');
    expect(startOfGymDay(new Date('2026-12-15T06:30:00Z'), 'UTC').toISOString()).to.equal('2026-12-15T00:00:00.000Z');
  });

  it('keeps the end date inside the month: 31 January + 1 month = 28 February', () => {
    expect(addMonths('2027-01-31', 1).toISOString().slice(0, 10)).to.equal('2027-02-28');
    expect(addMonths('2028-01-31', 1).toISOString().slice(0, 10)).to.equal('2028-02-29');
    expect(addMonths('2026-12-15', 12).toISOString().slice(0, 10)).to.equal('2027-12-15');
  });
});

describe('FR-03, FR-04 Plan controller (remaining functions)', () => {
  it('shows admins every plan, including inactive ones', async () => {
    const sort = sinon.stub().resolves([]);
    const find = sinon.stub(Plan, 'find').returns({ sort });
    await getPlans({ user: { role: 'admin' } }, mockRes());
    expect(find.calledWith({})).to.be.true;
  });

  it('returns 500 if plans cannot be loaded', async () => {
    sinon.stub(Plan, 'find').returns({ sort: sinon.stub().rejects(new Error('DB down')) });
    const res = mockRes();
    await getPlans({ user: { role: 'member' } }, res);
    expect(res.status.calledWith(500)).to.be.true;
  });

  it('updates only the fields that were sent (200)', async () => {
    const plan = { name: 'Monthly', price: 59 };
    plan.save = sinon.stub().callsFake(async () => plan);
    sinon.stub(Plan, 'findById').resolves(plan);
    const res = mockRes();
    await updatePlan({ params: { id: 'p1' }, body: { price: 65, isActive: false } }, res);
    expect(plan).to.include({ name: 'Monthly', price: 65, isActive: false });
    expect(res.json.calledWith(plan)).to.be.true;
  });

  it('returns 404 when updating or deleting a plan that does not exist', async () => {
    sinon.stub(Plan, 'findById').resolves(null);
    const upd = mockRes();
    const del = mockRes();
    await updatePlan({ params: { id: 'p1' }, body: { price: 10 } }, upd);
    await deletePlan({ params: { id: 'p1' } }, del);
    expect(upd.status.calledWith(404)).to.be.true;
    expect(del.status.calledWith(404)).to.be.true;
  });

  it('deletes a plan that has no open memberships', async () => {
    const deleteOne = sinon.stub().resolves();
    sinon.stub(Plan, 'findById').resolves({ _id: id(), deleteOne });
    sinon.stub(Membership, 'countDocuments').resolves(0);
    const res = mockRes();
    await deletePlan({ params: { id: 'p1' } }, res);
    expect(deleteOne.calledOnce).to.be.true;
    expect(res.json.firstCall.args[0].message).to.equal('Plan deleted');
  });
});

describe('FR-06, FR-07 Membership controller (remaining functions)', () => {
  it("lists only the logged-in member's memberships, newest first", async () => {
    const sort = sinon.stub().resolves([]);
    const populate = sinon.stub().returns({ sort });
    const find = sinon.stub(Membership, 'find').returns({ populate });
    const memberId = id();
    await getMyMemberships({ user: { id: memberId } }, mockRes());
    expect(find.calledWith({ member: memberId })).to.be.true;
    expect(sort.calledWith({ createdAt: -1 })).to.be.true;
  });

  it('lets admins filter all requests by status', async () => {
    const chain = { populate: sinon.stub().returnsThis(), sort: sinon.stub().resolves([]) };
    const find = sinon.stub(Membership, 'find').returns(chain);
    await getAllMemberships({ query: { status: 'pending' } }, mockRes());
    await getAllMemberships({ query: {} }, mockRes());
    expect(find.firstCall.args[0]).to.deep.equal({ status: 'pending' });
    expect(find.secondCall.args[0]).to.deep.equal({});
  });

  it('returns 500 when memberships cannot be loaded', async () => {
    sinon.stub(Membership, 'find').throws(new Error('DB down'));
    const mine = mockRes();
    const all = mockRes();
    await getMyMemberships({ user: { id: id() } }, mine);
    await getAllMemberships({ query: {} }, all);
    expect(mine.status.calledWith(500)).to.be.true;
    expect(all.status.calledWith(500)).to.be.true;
  });

  it('cancels the member’s own pending membership', async () => {
    const memberId = id();
    const m = { member: memberId, status: 'pending', save: sinon.stub().resolves() };
    m.populate = sinon.stub().resolves(m);
    sinon.stub(Membership, 'findById').resolves(m);
    const res = mockRes();
    await cancelMembership({ params: { id: 'm1' }, user: { id: memberId } }, res);
    expect(m.status).to.equal('cancelled');
    expect(m.save.calledOnce).to.be.true;
  });

  it('refuses to cancel a missing (404) or already rejected (400) membership', async () => {
    const memberId = id();
    const findById = sinon.stub(Membership, 'findById');
    findById.onFirstCall().resolves(null);
    findById.onSecondCall().resolves({ member: memberId, status: 'rejected' });
    const missing = mockRes();
    const rejected = mockRes();
    await cancelMembership({ params: { id: 'm1' }, user: { id: memberId } }, missing);
    await cancelMembership({ params: { id: 'm1' }, user: { id: memberId } }, rejected);
    expect(missing.status.calledWith(404)).to.be.true;
    expect(rejected.status.calledWith(400)).to.be.true;
  });

  it('rejects a pending request with the reason saved as the admin note', async () => {
    const m = { status: 'pending', plan: { durationMonths: 1 }, save: sinon.stub().resolves() };
    sinon.stub(Membership, 'findById').returns({ populate: sinon.stub().resolves(m) });
    await reviewMembership({ params: { id: 'm1' }, body: { decision: 'reject', adminNote: 'Card expired' } }, mockRes());
    expect(m).to.include({ status: 'rejected', adminNote: 'Card expired' });
    expect(m.endDate).to.be.undefined;
  });

  it('refuses an unknown decision (400), a missing request (404) and a request that is not pending (400)', async () => {
    const findById = sinon.stub(Membership, 'findById');
    findById.onFirstCall().returns({ populate: sinon.stub().resolves(null) });
    findById.onSecondCall().returns({ populate: sinon.stub().resolves({ status: 'active' }) });
    const badDecision = mockRes();
    const missing = mockRes();
    const notPending = mockRes();
    await reviewMembership({ params: { id: 'm1' }, body: { decision: 'maybe' } }, badDecision);
    await reviewMembership({ params: { id: 'm1' }, body: { decision: 'approve' } }, missing);
    await reviewMembership({ params: { id: 'm1' }, body: { decision: 'approve' } }, notPending);
    expect(badDecision.status.calledWith(400)).to.be.true;
    expect(missing.status.calledWith(404)).to.be.true;
    expect(notPending.status.calledWith(400)).to.be.true;
  });
});

describe('NFR-03 Health check and instance adapter (Adapter pattern)', () => {
  const fakeImds = (answers) => (options, onResponse) => {
    const req = new EventEmitter();
    req.end = () => {
      const res = new EventEmitter();
      res.statusCode = answers[options.path] ? 200 : 404;
      onResponse(res);
      res.emit('data', answers[options.path] || '');
      res.emit('end');
    };
    req.destroy = (err) => req.emit('error', err);
    return req;
  };

  it('reads the instance ID and Availability Zone through the IMDSv2 token flow', async () => {
    const adapter = new Ec2MetadataAdapter({
      request: fakeImds({
        '/latest/api/token': 'token-123',
        '/latest/meta-data/instance-id': 'i-0abc123',
        '/latest/meta-data/placement/availability-zone': 'ap-southeast-2a',
      }),
    });
    const info = await adapter.getInfo();
    expect(info).to.include({ instanceId: 'i-0abc123', availabilityZone: 'ap-southeast-2a', source: 'ec2-metadata' });
  });

  it('falls back to the local adapter off EC2 and remembers the answer', async () => {
    const failing = { getInfo: sinon.stub().rejects(new Error('no IMDS')) };
    const local = new LocalHostAdapter();
    const spy = sinon.spy(local, 'getInfo');
    const info = new InstanceInfo([failing, local]);
    expect((await info.get()).source).to.equal('local');
    await info.get();
    expect(spy.calledOnce).to.be.true;
  });

  it('returns status ok with the instance details', async () => {
    sinon.stub(instanceInfo, 'get').resolves({ instanceId: 'i-0abc123', availabilityZone: 'ap-southeast-2a' });
    const res = mockRes();
    await getHealth({}, res);
    expect(res.json.firstCall.args[0]).to.include({ status: 'ok' });
    expect(res.json.firstCall.args[0].instance.instanceId).to.equal('i-0abc123');
  });
});

describe('NFR-03 Database connection (config/db.js)', () => {
  it('connects with the MONGO_URI from the environment', async () => {
    const connect = sinon.stub(mongoose, 'connect').resolves();
    sinon.stub(console, 'log');
    process.env.MONGO_URI = 'mongodb://example/test';
    await connectDB();
    expect(connect.calledOnceWith('mongodb://example/test')).to.be.true;
  });

  it('stops the server process if the database cannot be reached', async () => {
    sinon.stub(mongoose, 'connect').rejects(new Error('bad credentials'));
    sinon.stub(console, 'error');
    const exit = sinon.stub(process, 'exit');
    await connectDB();
    expect(exit.calledOnceWith(1)).to.be.true;
  });
});

describe('NFR-01 Error handling (errorHandler middleware)', () => {
  it('keeps the status code and message of an expected AppError', () => {
    const res = mockRes();
    errorHandler(new AppError('Plan is full', 409, 'PLAN_FULL'), {}, res, () => {});
    expect(res.status.calledWith(409)).to.be.true;
    expect(res.json.firstCall.args[0]).to.deep.equal({ message: 'Plan is full', code: 'PLAN_FULL' });
  });

  it('hides the details of an unexpected error behind a plain 500', () => {
    const res = mockRes();
    sinon.stub(console, 'error');
    errorHandler(new Error('connection string mongodb://secret@host'), {}, res, () => {});
    expect(res.status.calledWith(500)).to.be.true;
    expect(JSON.stringify(res.json.firstCall.args[0])).to.not.include('secret');
  });

  it('answers an unknown API route with JSON 404', () => {
    const res = mockRes();
    notFound({ method: 'GET', originalUrl: '/api/nothing' }, res);
    expect(res.status.calledWith(404)).to.be.true;
  });
});

describe('FR-02 Route wiring (HTTP requests to the Express app)', () => {
  it('GET /api/health answers 200 without logging in', async () => {
    sinon.stub(instanceInfo, 'get').resolves({ instanceId: 'local' });
    const res = await chai.request(app).get('/api/health');
    expect(res).to.have.status(200);
    expect(res.body.status).to.equal('ok');
  });

  it('refuses an admin route without a token (401) and for a member (403)', async () => {
    const member = { _id: id(), role: 'member' };
    stubLoggedInUser(member);
    const anonymous = await chai.request(app).post('/api/plans').send({});
    const asMember = await chai.request(app).post('/api/plans').set('Authorization', `Bearer ${tokenFor(member)}`).send({});
    expect(anonymous).to.have.status(401);
    expect(asMember).to.have.status(403);
  });

  it('answers an :id that is not a valid database id with 400 before any database call', async () => {
    const admin = { _id: id(), role: 'admin' };
    stubLoggedInUser(admin);
    const findById = sinon.stub(Plan, 'findById');
    const res = await chai.request(app).delete('/api/plans/not-an-id').set('Authorization', `Bearer ${tokenFor(admin)}`);
    expect(res).to.have.status(400);
    expect(res.body.code).to.equal('INVALID_ID');
    expect(findById.called).to.be.false;
  });

  it('answers malformed JSON with a JSON 400 and unknown routes with a JSON 404', async () => {
    const badJson = await chai.request(app).post('/api/auth/login').set('Content-Type', 'application/json').send('{"email":');
    const unknown = await chai.request(app).get('/api/does-not-exist');
    expect(badJson).to.have.status(400);
    expect(badJson.body.code).to.equal('BAD_JSON');
    expect(unknown).to.have.status(404);
    expect(unknown.body.code).to.equal('NO_ROUTE');
  });
});
