const express = require('express');
const {
  requestMembership,
  getMyMemberships,
  cancelMembership,
  getAllMemberships,
  reviewMembership,
  runExpiryCheck,
} = require('../controllers/membershipController');
const { protect, authorize } = require('../middleware/authMiddleware');
const { validateId } = require('../middleware/validateId');

const router = express.Router();
router.param('id', validateId);

// Member
router.post('/', protect, authorize('member'), requestMembership);
router.get('/mine', protect, authorize('member'), getMyMemberships);
router.patch('/:id/cancel', protect, authorize('member'), cancelMembership);

// Admin
router.get('/', protect, authorize('admin'), getAllMemberships);
router.patch('/:id/review', protect, authorize('admin'), reviewMembership);
router.post('/expire', protect, authorize('admin'), runExpiryCheck);

module.exports = router;
