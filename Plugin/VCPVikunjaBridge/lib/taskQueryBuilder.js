const { assertIsoDateOrDateTime } = require('./validators');

function joinClauses(clauses) {
  return clauses.filter(Boolean).join(' && ');
}

function buildTaskListQuery(input = {}) {
  if (input.done === true && input.not_done === true) {
    throw new Error('done and not_done cannot both be true.');
  }

  assertIsoDateOrDateTime(input.completed_from, 'completed_from');
  assertIsoDateOrDateTime(input.completed_to, 'completed_to');
  assertIsoDateOrDateTime(input.due_from, 'due_from');
  assertIsoDateOrDateTime(input.due_to, 'due_to');

  const clauses = [];
  if (input.done === true) clauses.push('done = true');
  if (input.not_done === true) clauses.push('done = false');
  if (input.completed_from) clauses.push(`done_at >= "${input.completed_from}"`);
  if (input.completed_to) clauses.push(`done_at <= "${input.completed_to}"`);
  if (input.due_from) clauses.push(`due_date >= "${input.due_from}"`);
  if (input.due_to) clauses.push(`due_date <= "${input.due_to}"`);
  if (input.project_id) clauses.push(`project_id = ${input.project_id}`);

  const query = {};
  if (input.query) query.s = input.query;
  if (input.filter_timezone) query.filter_timezone = input.filter_timezone;
  if (input.filter_include_nulls != null) query.filter_include_nulls = input.filter_include_nulls;
  if (input.sort_by) query.sort_by = input.sort_by;
  if (input.order_by) query.order_by = input.order_by;
  if (input.page) query.page = input.page;
  if (input.per_page) query.per_page = input.per_page;
  if (input.expand) query.expand = input.expand;

  const semanticFilter = joinClauses(clauses);
  const explicitFilter = typeof input.filter === 'string' ? input.filter.trim() : '';
  const appliedFilter = explicitFilter || semanticFilter;
  if (appliedFilter) query.filter = appliedFilter;

  return {
    query,
    appliedFilter,
  };
}

module.exports = {
  buildTaskListQuery,
};