const { requireNonEmptyString } = require('./validators');

function createVikunjaClient(config = {}) {
  const baseUrl = requireNonEmptyString(config.VIKUNJA_BASE_URL, 'VIKUNJA_BASE_URL').replace(/\/+$/, '');
  const apiToken = requireNonEmptyString(config.VIKUNJA_API_TOKEN, 'VIKUNJA_API_TOKEN');

  async function request(method, pathname, { query, body } = {}) {
    const url = new URL(baseUrl + pathname);
    if (query && typeof query === 'object') {
      for (const [key, value] of Object.entries(query)) {
        if (value == null) continue;
        if (Array.isArray(value)) {
          for (const item of value) {
            if (item != null) url.searchParams.append(key, String(item));
          }
          continue;
        }
        url.searchParams.set(key, String(value));
      }
    }

    const response = await fetch(url, {
      method,
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiToken}`,
      },
      body: body == null ? undefined : JSON.stringify(body),
    });

    const rawText = await response.text();
    let parsed;
    try {
      parsed = rawText ? JSON.parse(rawText) : null;
    } catch {
      parsed = rawText;
    }

    if (!response.ok) {
      const authError = response.status === 401 ? 'vikunja_auth_failed' : null;
      const forbiddenError = response.status === 403 ? 'vikunja_forbidden' : null;
      const notFoundError = response.status === 404 ? 'vikunja_not_found' : null;
      const error = new Error(`Vikunja request failed with status ${response.status}.`);
      error.code = authError || forbiddenError || notFoundError || 'vikunja_request_failed';
      error.details = parsed;
      throw error;
    }

    return parsed;
  }

  return {
    get(pathname, options) {
      return request('GET', pathname, options);
    },
    put(pathname, options) {
      return request('PUT', pathname, options);
    },
    post(pathname, options) {
      return request('POST', pathname, options);
    },
  };
}

module.exports = {
  createVikunjaClient,
};