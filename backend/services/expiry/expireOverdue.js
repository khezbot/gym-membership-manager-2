const Membership = require('../../models/Membership');
const { gymToday } = require('../../utils/dates');

// FR-09: an active membership becomes "expired" on its end date (from midnight
// in the gym's time zone). Returns the memberships that were changed.
//
// NFR-05: safe to run any number of times and on both servers at once.
// Only memberships that are still active are updated, so a second run finds
// nothing left to change and two servers cannot expire the same one twice.
const expireOverdue = async (now = new Date()) => {
  const overdue = await Membership.find({ status: 'active', endDate: { $lte: gymToday(now) } }).select('_id member plan endDate');
  if (overdue.length === 0) return [];
  await Membership.updateMany(
    { _id: { $in: overdue.map((m) => m._id) }, status: 'active' },
    { $set: { status: 'expired' } },
  );
  return overdue;
};

module.exports = { expireOverdue };
