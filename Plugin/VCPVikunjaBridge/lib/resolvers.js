function normalizeTitle(value) {
  return String(value || '').trim().toLowerCase();
}

function createResolutionError(code, message, details) {
  const error = new Error(`${code}: ${message}`);
  error.code = code;
  error.details = details;
  return error;
}

function resolveUniqueByName(items, name, entityName) {
  const target = normalizeTitle(name);
  const exactMatches = items.filter((item) => normalizeTitle(item.title) === target);
  if (exactMatches.length === 1) {
    return exactMatches[0];
  }
  if (exactMatches.length > 1) {
    throw createResolutionError(`${entityName}_ambiguous`, `${entityName} name is ambiguous.`, { name });
  }

  const containsMatches = items.filter((item) => normalizeTitle(item.title).includes(target));
  if (containsMatches.length === 1) {
    return containsMatches[0];
  }
  if (containsMatches.length > 1) {
    throw createResolutionError(`${entityName}_ambiguous`, `${entityName} name is ambiguous.`, { name });
  }

  throw createResolutionError(`${entityName}_not_found`, `${entityName} not found.`, { name });
}

async function resolveProjectByName(client, projectName) {
  const projects = await client.get('/projects');
  return resolveUniqueByName(projects, projectName, 'project');
}

async function resolveLabelsByNames(client, labelNames = []) {
  const labels = await client.get('/labels');
  return labelNames.map((labelName) => resolveUniqueByName(labels, labelName, 'label'));
}

module.exports = {
  resolveProjectByName,
  resolveLabelsByNames,
};