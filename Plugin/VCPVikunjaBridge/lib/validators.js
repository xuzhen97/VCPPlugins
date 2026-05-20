function requireNonEmptyString(value, fieldName) {
  if (typeof value !== 'string' || value.trim() === '') {
    throw new Error(`${fieldName} is required.`);
  }
  return value.trim();
}

function assertIsoDateOrDateTime(value, fieldName) {
  if (value == null || value === '') {
    return;
  }

  const text = String(value).trim();
  const isIsoDate = /^\d{4}-\d{2}-\d{2}$/.test(text);
  const isIsoDateTime = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(text);
  if (!isIsoDate && !isIsoDateTime) {
    throw new Error(`${fieldName} must be an ISO date or ISO datetime.`);
  }
}

module.exports = {
  requireNonEmptyString,
  assertIsoDateOrDateTime,
};