const { AppError } = require('../errors/AppError');

// Any /api request that no router handled gets a JSON 404 instead of
// Express's default HTML page.
const notFound = (req, res) =>
  res.status(404).json({ message: `No API route for ${req.method} ${req.originalUrl}`, code: 'NO_ROUTE' });

// Registered last in server.js. Expected errors (AppError) keep their status
// code and message. Anything else is logged on the server and returned as a
// plain 500, so stack traces and database details never reach the browser.
// Express recognises an error handler by its four arguments, so `next` stays.
// eslint-disable-next-line no-unused-vars
const errorHandler = (err, req, res, next) => {
  if (err instanceof AppError) return res.status(err.statusCode).json(err.toJSON());
  if (err.type === 'entity.parse.failed') {
    return res.status(400).json({ message: 'The request body is not valid JSON', code: 'BAD_JSON' });
  }
  if (err.type === 'entity.too.large') {
    return res.status(413).json({ message: 'The request body is too large', code: 'BODY_TOO_LARGE' });
  }
  console.error(err);
  return res.status(500).json({ message: 'Server error', code: 'SERVER_ERROR' });
};

module.exports = { notFound, errorHandler };
