const { ZodError } = require("zod");
const { NODE_ENV } = require("../config/env");

const errorMiddleware = (err, req, res, next) => {
  let statusCode = err.statusCode || 500;
  let message = err.message || "Internal Server Error";
  let fields;

  // ZOD VALIDATION ERRORS
  if (err instanceof ZodError) {
    statusCode = 400;
    message = "Validation failed";

    fields = err.issues.reduce((acc, issue) => {
      const field = issue.path.join(".");
      acc[field] = issue.message;
      return acc;
    }, {});
  }

  // JWT ERRORS
  else if (err.name === "JsonWebTokenError") {
    statusCode = 401;
    message = "Invalid token";
  } 
  else if (err.name === "TokenExpiredError") {
    statusCode = 401;
    message = "Token expired";
  }

  // POSTGRES UNIQUE CONSTRAINT
  else if (err.code === "23505") {
    statusCode = 409;
    message = "Resource already exists";
  }

  // POSTGRES FOREIGN KEY VIOLATION
  else if (err.code === "23503") {
    statusCode = 400;
    message = "Related resource does not exist";
  }

  // POSTGRES NOT NULL VIOLATION
  else if (err.code === "23502") {
    statusCode = 400;
    message = "Missing required field";
  }

  const response = {
    success: false,
    message,
  };

  if (fields) {
    response.fields = fields;
  }

  if (NODE_ENV === "development") {
    response.stack = err.stack;
    response.error = err;
  }

  res.status(statusCode).json(response);
};

module.exports = { errorMiddleware };