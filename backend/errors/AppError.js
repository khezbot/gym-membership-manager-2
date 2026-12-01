// Base class for errors the API expects and can explain to the user.
// Each subclass decides its HTTP status code, so a controller (or the
// errorHandler middleware) can turn any AppError into a clear JSON reply
// without a chain of if/else checks.
class AppError extends Error {
  constructor(message, statusCode = 500, code = 'APP_ERROR') {
    super(message);
    this.name = this.constructor.name;
    this.statusCode = statusCode;
    this.code = code;
  }

  toJSON() {
    return { message: this.message, code: this.code };
  }
}

module.exports = { AppError };
