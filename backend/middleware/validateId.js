// Used with router.param('id', validateId). An :id that is not a 24-character
// MongoDB ObjectId gets a clear 400, instead of reaching the database and
// coming back as a 500 "Cast to ObjectId failed" error.
const OBJECT_ID = /^[a-f\d]{24}$/i;

const validateId = (req, res, next, value) =>
  (OBJECT_ID.test(String(value)) ? next() : res.status(400).json({ message: 'Invalid id', code: 'INVALID_ID' }));

module.exports = { validateId, OBJECT_ID };
