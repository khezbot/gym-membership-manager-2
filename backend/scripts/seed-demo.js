// Resets a small set of demo members and memberships, so every team member
// can demonstrate their feature from the same starting point (Postman runs,
// screenshots and the recorded demo).
// Usage (from backend/): DEMO_PASSWORD=... npm run seed:demo
// Only accounts listed below (all @demo.gym) are changed; nothing else is touched.
require('dotenv').config();
const mongoose = require('mongoose');
const User = require('../models/User');
const Plan = require('../models/Plan');
const Membership = require('../models/Membership');

const DAY = 24 * 60 * 60 * 1000;
const daysFromToday = (n) => {
  const d = new Date();
  d.setUTCHours(0, 0, 0, 0);
  return new Date(d.getTime() + n * DAY);
};

const PLANS = [
  { name: 'Monthly Standard', description: 'Gym floor access, 6am–10pm', durationMonths: 1, price: 59 },
  { name: 'Quarterly Plus', description: 'Gym floor + group classes', durationMonths: 3, price: 159 },
  { name: 'Annual Premium', description: '24/7 access, classes and 2 PT sessions', durationMonths: 12, price: 549 },
];

// What each demo member is for in the demonstration.
const MEMBERS = [
  { name: 'Alex Active', email: 'alex@demo.gym', plan: 'Monthly Standard', status: 'active', start: -10, end: 20 },
  { name: 'Sam Pending', email: 'sam@demo.gym', plan: 'Quarterly Plus', status: 'pending', start: 2 },
  { name: 'Jordan Overdue', email: 'jordan@demo.gym', plan: 'Monthly Standard', status: 'active', start: -40, end: -10 },
  { name: 'Casey Ending', email: 'casey@demo.gym', plan: 'Monthly Standard', status: 'active', start: -25, end: 5 },
  { name: 'Taylor New', email: 'taylor@demo.gym' },
];

// Records other features keep about a member (removed when a demo member is reset).
const MEMBER_LINKED_COLLECTIONS = ['notifications', 'checkins'];

(async () => {
  const { MONGO_URI, DEMO_PASSWORD } = process.env;
  if (!MONGO_URI || !DEMO_PASSWORD || DEMO_PASSWORD.length < 8) {
    console.error('Set MONGO_URI and DEMO_PASSWORD (8+ characters) in .env first.');
    process.exit(1);
  }
  await mongoose.connect(MONGO_URI);

  for (const p of PLANS) {
    await Plan.updateOne({ name: p.name }, { $setOnInsert: p }, { upsert: true });
  }
  const plans = await Plan.find({ name: { $in: PLANS.map((p) => p.name) } });
  const planByName = Object.fromEntries(plans.map((p) => [p.name, p]));

  for (const m of MEMBERS) {
    let user = await User.findOne({ email: m.email });
    if (!user) user = new User({ name: m.name, email: m.email, role: 'member' });
    user.name = m.name;
    user.password = DEMO_PASSWORD; // hashed by the User model's pre-save hook
    await user.save();

    await Membership.deleteMany({ member: user._id });
    for (const name of MEMBER_LINKED_COLLECTIONS) {
      await mongoose.connection.collection(name).deleteMany({ $or: [{ member: user._id }, { user: user._id }] });
    }

    if (m.plan) {
      await Membership.create({
        member: user._id,
        plan: planByName[m.plan]._id,
        status: m.status,
        startDate: daysFromToday(m.start),
        endDate: m.end === undefined ? undefined : daysFromToday(m.end),
      });
    }
    console.log(`${m.email.padEnd(18)} ${m.plan ? `${m.status} ${m.plan}` : 'no membership'}`);
  }

  console.log('Demo data ready. All demo members use DEMO_PASSWORD.');
  await mongoose.disconnect();
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
