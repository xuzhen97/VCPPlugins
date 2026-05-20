function successResult(command, payload = {}) {
  return {
    success: true,
    command,
    ...payload,
  };
}

function failureResult(command, error, message, details) {
  return {
    success: false,
    command,
    error,
    message,
    details,
  };
}

module.exports = {
  successResult,
  failureResult,
};