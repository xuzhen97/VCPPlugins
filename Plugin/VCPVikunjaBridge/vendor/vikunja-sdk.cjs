"use strict";
var __create = Object.create;
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __getProtoOf = Object.getPrototypeOf;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toESM = (mod, isNodeMode, target) => (target = mod != null ? __create(__getProtoOf(mod)) : {}, __copyProps(
  // If the importer is in node compatibility mode or this is not an ESM
  // file that has been converted to a CommonJS file using a Babel-
  // compatible transform (i.e. "__esModule" has not been set), then set
  // "default" to the CommonJS "module.exports" for node compatibility.
  isNodeMode || !mod || !mod.__esModule ? __defProp(target, "default", { value: mod, enumerable: true }) : target,
  mod
));
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

// src/index.ts
var index_exports = {};
__export(index_exports, {
  HttpClient: () => HttpClient,
  VikunjaClient: () => VikunjaClient,
  VikunjaError: () => VikunjaError,
  cleanHtml: () => cleanHtml,
  loadEnv: () => loadEnv,
  toVikunjaIso: () => toVikunjaIso
});
module.exports = __toCommonJS(index_exports);

// src/errors.ts
var VikunjaError = class _VikunjaError extends Error {
  /** HTTP status code of the failed response. */
  status;
  /** Vikunja-specific error code from the response body (if any). */
  code;
  /** Raw response body, when available. */
  body;
  constructor(status, code, message, body) {
    super(message);
    this.name = "VikunjaError";
    this.status = status;
    this.code = code;
    this.body = body;
  }
  static fromResponse(status, body) {
    const isObj = body !== null && typeof body === "object";
    const code = isObj && typeof body.code === "number" ? body.code : void 0;
    const rawMessage = isObj ? body.message : void 0;
    let message = `HTTP ${status}`;
    if (typeof rawMessage === "string" && rawMessage.length > 0) {
      message = rawMessage;
    } else if (typeof body === "string" && body.length > 0) {
      message = body;
    }
    return new _VikunjaError(status, code, message, body);
  }
};
var VikunjaConfigError = class extends Error {
  constructor(message) {
    super(message);
    this.name = "VikunjaConfigError";
  }
};

// src/client.ts
var RETRYABLE_STATUS = /* @__PURE__ */ new Set([408, 429, 500, 502, 503, 504]);
var sleep = (ms) => new Promise((r) => setTimeout(r, ms));
var HttpClient = class {
  baseUrl;
  token;
  retry;
  timeout;
  fetchImpl;
  constructor({
    baseUrl,
    token,
    retry = 0,
    timeout = 3e4,
    fetchImpl
  }) {
    if (!baseUrl) {
      throw new VikunjaConfigError(
        "HttpClient: baseUrl is required (e.g. https://vikunja.example.com/api/v1)"
      );
    }
    this.baseUrl = baseUrl.replace(/\/+$/, "");
    this.token = token;
    this.retry = retry;
    this.timeout = timeout;
    this.fetchImpl = fetchImpl ?? globalThis.fetch.bind(globalThis);
  }
  /** Build a full URL with query parameters, skipping null/undefined values. */
  buildUrl(path2, query) {
    let url;
    try {
      url = new URL(this.baseUrl + path2);
    } catch {
      throw new VikunjaConfigError(`Invalid URL: ${this.baseUrl}${path2}`);
    }
    if (query) {
      for (const [key, value] of Object.entries(query)) {
        if (value === void 0 || value === null) continue;
        if (Array.isArray(value)) {
          for (const item of value) {
            if (item !== void 0 && item !== null)
              url.searchParams.append(key, String(item));
          }
        } else {
          url.searchParams.set(key, String(value));
        }
      }
    }
    return url.toString();
  }
  /**
   * Perform a request and return the parsed body plus status and headers.
   * Non-2xx responses throw `VikunjaError`.
   */
  async request(path2, {
    method = "GET",
    query,
    body,
    formData
  } = {}, options = {}) {
    const url = this.buildUrl(path2, query);
    const headers = { ...options.headers };
    const token = options.token ?? this.token;
    if (token) headers.Authorization = `Bearer ${token}`;
    let payload;
    if (formData !== void 0) {
      payload = formData;
    } else if (body !== void 0) {
      headers["Content-Type"] = "application/json";
      payload = JSON.stringify(body);
    }
    let lastError;
    for (let attempt = 0; attempt <= this.retry; attempt++) {
      const signal = options.signal ?? (this.timeout > 0 ? AbortSignal.timeout(this.timeout) : void 0);
      try {
        const response = await this.fetchImpl(url, {
          method,
          headers,
          body: payload,
          signal
        });
        const text = await response.text();
        let data;
        if (text.length > 0) {
          try {
            data = JSON.parse(text);
          } catch {
            data = text;
          }
        }
        if (!response.ok) {
          const error = VikunjaError.fromResponse(response.status, data);
          if (RETRYABLE_STATUS.has(response.status) && attempt < this.retry) {
            lastError = error;
            await sleep(2 ** attempt * 500);
            continue;
          }
          throw error;
        }
        return {
          data,
          status: response.status,
          headers: response.headers,
          totalPages: Number(response.headers.get("x-pagination-total-pages") ?? 1),
          resultCount: Number(
            response.headers.get("x-pagination-result-count") ?? 0
          )
        };
      } catch (err) {
        if (err instanceof VikunjaError) throw err;
        lastError = err;
        if (attempt < this.retry) {
          await sleep(2 ** attempt * 500);
        }
      }
    }
    throw lastError instanceof Error ? lastError : new VikunjaError(0, void 0, `Request to ${method} ${path2} failed`);
  }
  /**
   * Perform a request expecting a raw binary body (file downloads).
   *
   * Unlike `request`, the response body is never JSON-parsed; it is returned
   * as an ArrayBuffer so images and other binaries stay byte-identical.
   * Error responses are still decoded and raised as `VikunjaError`.
   */
  async requestBinary(path2, {
    method = "GET",
    query,
    body
  } = {}, options = {}) {
    const url = this.buildUrl(path2, query);
    const headers = { ...options.headers };
    const token = options.token ?? this.token;
    if (token) headers.Authorization = `Bearer ${token}`;
    const payload = body !== void 0 ? JSON.stringify(body) : void 0;
    let lastError;
    for (let attempt = 0; attempt <= this.retry; attempt++) {
      const signal = options.signal ?? (this.timeout > 0 ? AbortSignal.timeout(this.timeout) : void 0);
      try {
        const response = await this.fetchImpl(url, {
          method,
          headers,
          body: payload,
          signal
        });
        if (!response.ok) {
          const text = await response.text();
          let parsed;
          try {
            parsed = text.length > 0 ? JSON.parse(text) : text;
          } catch {
            parsed = text;
          }
          const error = VikunjaError.fromResponse(response.status, parsed);
          if (RETRYABLE_STATUS.has(response.status) && attempt < this.retry) {
            lastError = error;
            await sleep(2 ** attempt * 500);
            continue;
          }
          throw error;
        }
        return {
          data: await response.arrayBuffer(),
          status: response.status,
          headers: response.headers,
          totalPages: Number(response.headers.get("x-pagination-total-pages") ?? 1),
          resultCount: Number(
            response.headers.get("x-pagination-result-count") ?? 0
          )
        };
      } catch (err) {
        if (err instanceof VikunjaError) throw err;
        lastError = err;
        if (attempt < this.retry) {
          await sleep(2 ** attempt * 500);
        }
      }
    }
    throw lastError instanceof Error ? lastError : new VikunjaError(0, void 0, `Request to ${method} ${path2} failed`);
  }
  /**
   * Iterate every page of a paginated list endpoint.
   *
   * Vikunja list endpoints accept `page` / `per_page` query parameters and
   * return `x-pagination-total-pages`. This helper yields each item across
   * all pages.
   */
  async *paginate(path2, {
    query = {},
    perPage = 50,
    maxPages = Infinity,
    method = "GET",
    body
  } = {}, options = {}) {
    for (let page = 1; page <= maxPages; page++) {
      const result = await this.request(
        path2,
        { method, query: { ...query, page, per_page: perPage }, body },
        options
      );
      const items = Array.isArray(result.data) ? result.data : [];
      for (const item of items) yield item;
      if (page >= result.totalPages || items.length === 0) return;
    }
  }
  /** Collect every item from all pages of a paginated list endpoint into an array. */
  async paginateAll(path2, opts, options = {}) {
    const items = [];
    for await (const item of this.paginate(path2, opts, options))
      items.push(item);
    return items;
  }
};

// src/generated/resources/admin.ts
var AdminResource = class {
  constructor(http) {
    this.http = http;
  }
  /**
   * Admin overview — Returns per-instance counts (users, projects, shares) plus version and license info. Instance-admin only, gated by the admin_panel feature.
   *
   * `GET /admin/overview`
   */
  getAdminOverview(options) {
    return this.http.request(`/admin/overview`, { method: "GET" }, options).then((r) => r.data);
  }
  /**
   * List projects (admin) — Paginated list of every project on the instance, regardless of ownership.
   *
   * `GET /admin/projects`
   */
  getAdminProjects(query, options) {
    return this.http.request(`/admin/projects`, { method: "GET", query }, options).then((r) => r.data);
  }
  /**
   * Same as `getAdminProjects` but collects every page of results into a single array.
   *
   * `GET /admin/projects` (auto-paginated)
   */
  getAdminProjectsAll(query, options) {
    const { perPage, maxPages, ...restOptions } = options ?? {};
    return this.http.paginateAll(`/admin/projects`, { query, perPage, maxPages }, restOptions);
  }
  /**
   * Reassign project owner (admin) — Reassign a project's owner. The existing update endpoint doesn't allow owner changes — this is the admin-only escape hatch.
   *
   * `PATCH /admin/projects/{id}/owner`
   */
  patchAdminProjectsForIdOwner(params, body, options) {
    return this.http.request(`/admin/projects/${encodeURIComponent(String(params.id))}/owner`, { method: "PATCH", body }, options).then((r) => r.data);
  }
  /**
   * List users (admin) — Paginated list of all users on the instance. Supports search by username/email. Exposes fields hidden from the normal user API (is_admin, status).
   *
   * `GET /admin/users`
   */
  getAdminUsers(query, options) {
    return this.http.request(`/admin/users`, { method: "GET", query }, options).then((r) => r.data);
  }
  /**
   * Same as `getAdminUsers` but collects every page of results into a single array.
   *
   * `GET /admin/users` (auto-paginated)
   */
  getAdminUsersAll(query, options) {
    const { perPage, maxPages, ...restOptions } = options ?? {};
    return this.http.paginateAll(`/admin/users`, { query, perPage, maxPages }, restOptions);
  }
  /**
   * Create a user (admin) — Create a new local user account. Respects the admin-only fields `is_admin` and `skip_email_confirm`. The public registration toggle is bypassed.
   *
   * `POST /admin/users`
   */
  postAdminUsers(body, options) {
    return this.http.request(`/admin/users`, { method: "POST", body }, options).then((r) => r.data);
  }
  /**
   * Delete a user (admin) — Delete a user. With mode=now the user is removed immediately. With mode=scheduled (the default, matching the CLI) the user receives a confirmation email and is scheduled for deletion just like a self-initiated account deletion.
   *
   * `DELETE /admin/users/{id}`
   */
  deleteAdminUsersById(params, query, options) {
    return this.http.request(`/admin/users/${encodeURIComponent(String(params.id))}`, { method: "DELETE", query }, options).then((r) => r.data);
  }
  /**
   * Promote or demote a user (admin) — Toggle the instance-admin flag on a user. Demoting the last remaining admin is refused with 400.
   *
   * `PATCH /admin/users/{id}/admin`
   */
  patchAdminUsersForIdAdmin(params, body, options) {
    return this.http.request(`/admin/users/${encodeURIComponent(String(params.id))}/admin`, { method: "PATCH", body }, options).then((r) => r.data);
  }
  /**
   * Set a user's status (admin) — Change a user's status without requiring them to log in.
   *
   * `PATCH /admin/users/{id}/status`
   */
  patchAdminUsersForIdStatus(params, body, options) {
    return this.http.request(`/admin/users/${encodeURIComponent(String(params.id))}/status`, { method: "PATCH", body }, options).then((r) => r.data);
  }
};

// src/generated/resources/api.ts
var ApiTokensResource = class {
  constructor(http) {
    this.http = http;
  }
  /**
   * Get a list of all token api routes — Returns a list of all API routes which are available to use with an api token, not a user login.
   *
   * `GET /routes`
   */
  getRoutes(options) {
    return this.http.request(`/routes`, { method: "GET" }, options).then((r) => r.data);
  }
  /**
   * Same as `getRoutes` but collects every page of results into a single array.
   *
   * `GET /routes` (auto-paginated)
   */
  getRoutesAll(options) {
    const { perPage, maxPages, ...restOptions } = options ?? {};
    return this.http.paginateAll(`/routes`, { query: {}, perPage, maxPages }, restOptions);
  }
  /**
   * Get all api tokens of the current user — Returns all api tokens the current user has created.
   *
   * `GET /tokens`
   */
  getTokens(query, options) {
    return this.http.request(`/tokens`, { method: "GET", query }, options).then((r) => r.data);
  }
  /**
   * Same as `getTokens` but collects every page of results into a single array.
   *
   * `GET /tokens` (auto-paginated)
   */
  getTokensAll(query, options) {
    const { perPage, maxPages, ...restOptions } = options ?? {};
    return this.http.paginateAll(`/tokens`, { query, perPage, maxPages }, restOptions);
  }
  /**
   * Create a new api token — Create a new api token to use on behalf of the user creating it.
   *
   * `PUT /tokens`
   */
  putTokens(body, options) {
    return this.http.request(`/tokens`, { method: "PUT", body }, options).then((r) => r.data);
  }
  /**
   * Deletes an existing api token — Delete any of the user's api tokens.
   *
   * `DELETE /tokens/{tokenID}`
   */
  deleteTokensByTokenID(params, options) {
    return this.http.request(`/tokens/${encodeURIComponent(String(params.tokenID))}`, { method: "DELETE" }, options).then((r) => r.data);
  }
};

// src/generated/resources/assignees.ts
var TaskAssigneesResource = class {
  constructor(http) {
    this.http = http;
  }
  /**
   * Get all assignees for a task — Returns an array with all assignees for this task.
   *
   * `GET /tasks/{taskID}/assignees`
   */
  getTasksForTaskIDAssignees(params, query, options) {
    return this.http.request(`/tasks/${encodeURIComponent(String(params.taskID))}/assignees`, { method: "GET", query }, options).then((r) => r.data);
  }
  /**
   * Same as `getTasksForTaskIDAssignees` but collects every page of results into a single array.
   *
   * `GET /tasks/{taskID}/assignees` (auto-paginated)
   */
  getTasksForTaskIDAssigneesAll(params, query, options) {
    const { perPage, maxPages, ...restOptions } = options ?? {};
    return this.http.paginateAll(`/tasks/${encodeURIComponent(String(params.taskID))}/assignees`, { query, perPage, maxPages }, restOptions);
  }
  /**
   * Add a new assignee to a task — Adds a new assignee to a task. The assignee needs to have access to the project, the doer must be able to edit this task.
   *
   * `PUT /tasks/{taskID}/assignees`
   */
  putTasksForTaskIDAssignees(params, body, options) {
    return this.http.request(`/tasks/${encodeURIComponent(String(params.taskID))}/assignees`, { method: "PUT", body }, options).then((r) => r.data);
  }
  /**
   * Add multiple new assignees to a task — Adds multiple new assignees to a task. The assignee needs to have access to the project, the doer must be able to edit this task. Every user not in the project will be unassigned from the task, pass an empty array to unassign everyone.
   *
   * `POST /tasks/{taskID}/assignees/bulk`
   */
  postTasksForTaskIDAssigneesBulk(params, body, options) {
    return this.http.request(`/tasks/${encodeURIComponent(String(params.taskID))}/assignees/bulk`, { method: "POST", body }, options).then((r) => r.data);
  }
  /**
   * Delete an assignee — Un-assign a user from a task.
   *
   * `DELETE /tasks/{taskID}/assignees/{userID}`
   */
  deleteTasksForTaskIDAssigneesByUserID(params, options) {
    return this.http.request(`/tasks/${encodeURIComponent(String(params.taskID))}/assignees/${encodeURIComponent(String(params.userID))}`, { method: "DELETE" }, options).then((r) => r.data);
  }
};

// src/generated/resources/auth.ts
var AuthResource = class {
  constructor(http) {
    this.http = http;
  }
  /**
   * Authenticate a user with OpenID Connect — After a redirect from the OpenID Connect provider to the frontend has been made with the authentication `code`, this endpoint can be used to obtain a jwt token for that user and thus log them in.
   *
   * `POST /auth/openid/{provider}/callback`
   */
  postAuthOpenidForProviderCallback(params, body, options) {
    return this.http.request(`/auth/openid/${encodeURIComponent(String(params.provider))}/callback`, { method: "POST", body }, options).then((r) => r.data);
  }
  /**
   * Login — Logs a user in. Returns a JWT-Token to authenticate further requests.
   *
   * `POST /login`
   */
  postLogin(body, options) {
    return this.http.request(`/login`, { method: "POST", body }, options).then((r) => r.data);
  }
  /**
   * Register — Creates a new user account.
   *
   * `POST /register`
   */
  postRegister(body, options) {
    return this.http.request(`/register`, { method: "POST", body }, options).then((r) => r.data);
  }
  /**
   * Logout — Destroys the current session and clears the refresh token cookie. For OpenID Connect sessions the response includes an `oidc_logout_url` the client should redirect to so the provider session is ended too.
   *
   * `POST /user/logout`
   */
  postUserLogout(options) {
    return this.http.request(`/user/logout`, { method: "POST" }, options).then((r) => r.data);
  }
  /**
   * Renew link share token — Returns a new valid jwt link share token. Only works for link share tokens.
   *
   * `POST /user/token`
   */
  postUserToken(options) {
    return this.http.request(`/user/token`, { method: "POST" }, options).then((r) => r.data);
  }
  /**
   * Refresh user token — Exchanges the refresh token cookie for a new short-lived JWT.
   *
   * `POST /user/token/refresh`
   */
  postUserTokenRefresh(options) {
    return this.http.request(`/user/token/refresh`, { method: "POST" }, options).then((r) => r.data);
  }
};

// src/generated/resources/filter.ts
var SavedFiltersResource = class {
  constructor(http) {
    this.http = http;
  }
  /**
   * Creates a new saved filter — Creates a new saved filter
   *
   * `PUT /filters`
   */
  putFilters(options) {
    return this.http.request(`/filters`, { method: "PUT" }, options).then((r) => r.data);
  }
  /**
   * Gets one saved filter — Returns a saved filter by its ID.
   *
   * `GET /filters/{id}`
   */
  getFiltersById(params, options) {
    return this.http.request(`/filters/${encodeURIComponent(String(params.id))}`, { method: "GET" }, options).then((r) => r.data);
  }
  /**
   * Updates a saved filter — Updates a saved filter by its ID.
   *
   * `POST /filters/{id}`
   */
  postFiltersById(params, options) {
    return this.http.request(`/filters/${encodeURIComponent(String(params.id))}`, { method: "POST" }, options).then((r) => r.data);
  }
  /**
   * Removes a saved filter — Removes a saved filter by its ID.
   *
   * `DELETE /filters/{id}`
   */
  deleteFiltersById(params, options) {
    return this.http.request(`/filters/${encodeURIComponent(String(params.id))}`, { method: "DELETE" }, options).then((r) => r.data);
  }
};

// src/generated/resources/labels.ts
var LabelsResource = class {
  constructor(http) {
    this.http = http;
  }
  /**
   * Get all labels a user has access to — Returns all labels which are either created by the user or associated with a task the user has at least read-access to.
   *
   * `GET /labels`
   */
  getLabels(query, options) {
    return this.http.request(`/labels`, { method: "GET", query }, options).then((r) => r.data);
  }
  /**
   * Same as `getLabels` but collects every page of results into a single array.
   *
   * `GET /labels` (auto-paginated)
   */
  getLabelsAll(query, options) {
    const { perPage, maxPages, ...restOptions } = options ?? {};
    return this.http.paginateAll(`/labels`, { query, perPage, maxPages }, restOptions);
  }
  /**
   * Create a label — Creates a new label.
   *
   * `PUT /labels`
   */
  putLabels(body, options) {
    return this.http.request(`/labels`, { method: "PUT", body }, options).then((r) => r.data);
  }
  /**
   * Gets one label — Returns one label by its ID.
   *
   * `GET /labels/{id}`
   */
  getLabelsById(params, options) {
    return this.http.request(`/labels/${encodeURIComponent(String(params.id))}`, { method: "GET" }, options).then((r) => r.data);
  }
  /**
   * Update a label — Update an existing label. The user needs to be the creator of the label to be able to do this.
   *
   * `PUT /labels/{id}`
   */
  putLabelsById(params, body, options) {
    return this.http.request(`/labels/${encodeURIComponent(String(params.id))}`, { method: "PUT", body }, options).then((r) => r.data);
  }
  /**
   * Delete a label — Delete an existing label. The user needs to be the creator of the label to be able to do this.
   *
   * `DELETE /labels/{id}`
   */
  deleteLabelsById(params, options) {
    return this.http.request(`/labels/${encodeURIComponent(String(params.id))}`, { method: "DELETE" }, options).then((r) => r.data);
  }
  /**
   * Update all labels on a task. — Updates all labels on a task. Every label which is not passed but exists on the task will be deleted. Every label which does not exist on the task will be added. All labels which are passed and already exist on the task won't be touched.
   *
   * `POST /tasks/{taskID}/labels/bulk`
   */
  postTasksForTaskIDLabelsBulk(params, body, options) {
    return this.http.request(`/tasks/${encodeURIComponent(String(params.taskID))}/labels/bulk`, { method: "POST", body }, options).then((r) => r.data);
  }
  /**
   * Get all labels on a task — Returns all labels which are assicociated with a given task.
   *
   * `GET /tasks/{task}/labels`
   */
  getTasksForTaskLabels(params, query, options) {
    return this.http.request(`/tasks/${encodeURIComponent(String(params.task))}/labels`, { method: "GET", query }, options).then((r) => r.data);
  }
  /**
   * Same as `getTasksForTaskLabels` but collects every page of results into a single array.
   *
   * `GET /tasks/{task}/labels` (auto-paginated)
   */
  getTasksForTaskLabelsAll(params, query, options) {
    const { perPage, maxPages, ...restOptions } = options ?? {};
    return this.http.paginateAll(`/tasks/${encodeURIComponent(String(params.task))}/labels`, { query, perPage, maxPages }, restOptions);
  }
  /**
   * Add a label to a task — Add a label to a task. The user needs to have write-access to the project to be able do this.
   *
   * `PUT /tasks/{task}/labels`
   */
  putTasksForTaskLabels(params, body, options) {
    return this.http.request(`/tasks/${encodeURIComponent(String(params.task))}/labels`, { method: "PUT", body }, options).then((r) => r.data);
  }
  /**
   * Remove a label from a task — Remove a label from a task. The user needs to have write-access to the project to be able do this.
   *
   * `DELETE /tasks/{task}/labels/{label}`
   */
  deleteTasksForTaskLabelsByLabel(params, options) {
    return this.http.request(`/tasks/${encodeURIComponent(String(params.task))}/labels/${encodeURIComponent(String(params.label))}`, { method: "DELETE" }, options).then((r) => r.data);
  }
};

// src/generated/resources/migration.ts
var MigrationResource = class {
  constructor(http) {
    this.http = http;
  }
  /**
   * Detect CSV structure — Analyzes a CSV file and returns auto-detected columns, delimiter, quote character, and date format with suggested column mappings.
   *
   * `PUT /migration/csv/detect`
   */
  putMigrationCsvDetect(fields, options) {
    const form = new FormData();
    for (const f of Array.isArray(fields.import) ? fields.import : [fields.import]) form.append("import", f);
    return this.http.request(`/migration/csv/detect`, { method: "PUT", formData: form }, options).then((r) => r.data);
  }
  /**
   * Import CSV file — Imports tasks from a CSV file into Vikunja with the provided configuration.
   *
   * `PUT /migration/csv/migrate`
   */
  putMigrationCsvMigrate(fields, options) {
    const form = new FormData();
    for (const f of Array.isArray(fields.import) ? fields.import : [fields.import]) form.append("import", f);
    for (const f of Array.isArray(fields.config) ? fields.config : [fields.config]) form.append("config", f);
    return this.http.request(`/migration/csv/migrate`, { method: "PUT", formData: form }, options).then((r) => r.data);
  }
  /**
   * Preview CSV import — Generates a preview of the first 5 tasks that would be imported with the given configuration.
   *
   * `PUT /migration/csv/preview`
   */
  putMigrationCsvPreview(fields, options) {
    const form = new FormData();
    for (const f of Array.isArray(fields.import) ? fields.import : [fields.import]) form.append("import", f);
    for (const f of Array.isArray(fields.config) ? fields.config : [fields.config]) form.append("config", f);
    return this.http.request(`/migration/csv/preview`, { method: "PUT", formData: form }, options).then((r) => r.data);
  }
  /**
   * Get CSV migration status — Returns if the current user already did the CSV migration or not.
   *
   * `GET /migration/csv/status`
   */
  getMigrationCsvStatus(options) {
    return this.http.request(`/migration/csv/status`, { method: "GET" }, options).then((r) => r.data);
  }
  /**
   * Get the auth url from Microsoft Todo — Returns the auth url where the user needs to get its auth code. This code can then be used to migrate everything from Microsoft Todo to Vikunja.
   *
   * `GET /migration/microsoft-todo/auth`
   */
  getMigrationMicrosoftTodoAuth(options) {
    return this.http.request(`/migration/microsoft-todo/auth`, { method: "GET" }, options).then((r) => r.data);
  }
  /**
   * Migrate all projects, tasks etc. from Microsoft Todo — Migrates all tasklinsts, tasks, notes and reminders from Microsoft Todo to Vikunja.
   *
   * `POST /migration/microsoft-todo/migrate`
   */
  postMigrationMicrosoftTodoMigrate(body, options) {
    return this.http.request(`/migration/microsoft-todo/migrate`, { method: "POST", body }, options).then((r) => r.data);
  }
  /**
   * Get migration status — Returns if the current user already did the migation or not. This is useful to show a confirmation message in the frontend if the user is trying to do the same migration again.
   *
   * `GET /migration/microsoft-todo/status`
   */
  getMigrationMicrosoftTodoStatus(options) {
    return this.http.request(`/migration/microsoft-todo/status`, { method: "GET" }, options).then((r) => r.data);
  }
  /**
   * Import all projects, tasks etc. from a TickTick backup export — Imports all projects, tasks, notes, reminders, subtasks and files from a TickTick backup export into Vikunja.
   *
   * `PUT /migration/ticktick/migrate`
   */
  putMigrationTicktickMigrate(fields, options) {
    const form = new FormData();
    for (const f of Array.isArray(fields.import) ? fields.import : [fields.import]) form.append("import", f);
    return this.http.request(`/migration/ticktick/migrate`, { method: "PUT", formData: form }, options).then((r) => r.data);
  }
  /**
   * Get migration status — Returns if the current user already did the migation or not. This is useful to show a confirmation message in the frontend if the user is trying to do the same migration again.
   *
   * `GET /migration/ticktick/status`
   */
  getMigrationTicktickStatus(options) {
    return this.http.request(`/migration/ticktick/status`, { method: "GET" }, options).then((r) => r.data);
  }
  /**
   * Get the auth url from todoist — Returns the auth url where the user needs to get its auth code. This code can then be used to migrate everything from todoist to Vikunja.
   *
   * `GET /migration/todoist/auth`
   */
  getMigrationTodoistAuth(options) {
    return this.http.request(`/migration/todoist/auth`, { method: "GET" }, options).then((r) => r.data);
  }
  /**
   * Migrate all lists, tasks etc. from todoist — Migrates all projects, tasks, notes, reminders, subtasks and files from todoist to vikunja.
   *
   * `POST /migration/todoist/migrate`
   */
  postMigrationTodoistMigrate(body, options) {
    return this.http.request(`/migration/todoist/migrate`, { method: "POST", body }, options).then((r) => r.data);
  }
  /**
   * Get migration status — Returns if the current user already did the migation or not. This is useful to show a confirmation message in the frontend if the user is trying to do the same migration again.
   *
   * `GET /migration/todoist/status`
   */
  getMigrationTodoistStatus(options) {
    return this.http.request(`/migration/todoist/status`, { method: "GET" }, options).then((r) => r.data);
  }
  /**
   * Get the auth url from trello — Returns the auth url where the user needs to get its auth code. This code can then be used to migrate everything from trello to Vikunja.
   *
   * `GET /migration/trello/auth`
   */
  getMigrationTrelloAuth(options) {
    return this.http.request(`/migration/trello/auth`, { method: "GET" }, options).then((r) => r.data);
  }
  /**
   * Migrate all projects, tasks etc. from trello — Migrates all projects, tasks, notes, reminders, subtasks and files from trello to vikunja.
   *
   * `POST /migration/trello/migrate`
   */
  postMigrationTrelloMigrate(body, options) {
    return this.http.request(`/migration/trello/migrate`, { method: "POST", body }, options).then((r) => r.data);
  }
  /**
   * Get migration status — Returns if the current user already did the migation or not. This is useful to show a confirmation message in the frontend if the user is trying to do the same migration again.
   *
   * `GET /migration/trello/status`
   */
  getMigrationTrelloStatus(options) {
    return this.http.request(`/migration/trello/status`, { method: "GET" }, options).then((r) => r.data);
  }
  /**
   * Import all projects, tasks etc. from a Vikunja data export — Imports all projects, tasks, notes, reminders, subtasks and files from a Vikunjda data export into Vikunja.
   *
   * `POST /migration/vikunja-file/migrate`
   */
  postMigrationVikunjaFileMigrate(fields, options) {
    const form = new FormData();
    for (const f of Array.isArray(fields.import) ? fields.import : [fields.import]) form.append("import", f);
    return this.http.request(`/migration/vikunja-file/migrate`, { method: "POST", formData: form }, options).then((r) => r.data);
  }
  /**
   * Get migration status — Returns if the current user already did the migation or not. This is useful to show a confirmation message in the frontend if the user is trying to do the same migration again.
   *
   * `GET /migration/vikunja-file/status`
   */
  getMigrationVikunjaFileStatus(options) {
    return this.http.request(`/migration/vikunja-file/status`, { method: "GET" }, options).then((r) => r.data);
  }
  /**
   * Import all projects, tasks etc. from a WeKan board export — Imports all projects, tasks, labels, checklists, comments, and attachments from a WeKan board JSON export into Vikunja.
   *
   * `PUT /migration/wekan/migrate`
   */
  putMigrationWekanMigrate(fields, options) {
    const form = new FormData();
    for (const f of Array.isArray(fields.import) ? fields.import : [fields.import]) form.append("import", f);
    return this.http.request(`/migration/wekan/migrate`, { method: "PUT", formData: form }, options).then((r) => r.data);
  }
  /**
   * Get migration status — Returns if the current user already did the migration or not. This is useful to show a confirmation message in the frontend if the user is trying to do the same migration again.
   *
   * `GET /migration/wekan/status`
   */
  getMigrationWekanStatus(options) {
    return this.http.request(`/migration/wekan/status`, { method: "GET" }, options).then((r) => r.data);
  }
};

// src/generated/resources/project.ts
var ProjectsResource = class {
  constructor(http) {
    this.http = http;
  }
  /**
   * Get an unsplash image — Get an unsplash image. **Returns json on error.**
   *
   * `GET /backgrounds/unsplash/image/{image}`
   */
  getBackgroundsUnsplashImageByImage(params, options) {
    return this.http.requestBinary(`/backgrounds/unsplash/image/${encodeURIComponent(String(params.image))}`, { method: "GET" }, options).then((r) => r.data);
  }
  /**
   * Get an unsplash thumbnail image — Get an unsplash thumbnail image. The thumbnail is cropped to a max width of 200px. **Returns json on error.**
   *
   * `GET /backgrounds/unsplash/image/{image}/thumb`
   */
  getBackgroundsUnsplashImageForImageThumb(params, options) {
    return this.http.requestBinary(`/backgrounds/unsplash/image/${encodeURIComponent(String(params.image))}/thumb`, { method: "GET" }, options).then((r) => r.data);
  }
  /**
   * Search for a background from unsplash — Search for a project background from unsplash
   *
   * `GET /backgrounds/unsplash/search`
   */
  getBackgroundsUnsplashSearch(query, options) {
    return this.http.request(`/backgrounds/unsplash/search`, { method: "GET", query }, options).then((r) => r.data);
  }
  /**
   * Same as `getBackgroundsUnsplashSearch` but collects every page of results into a single array.
   *
   * `GET /backgrounds/unsplash/search` (auto-paginated)
   */
  getBackgroundsUnsplashSearchAll(query, options) {
    const { perPage, maxPages, ...restOptions } = options ?? {};
    return this.http.paginateAll(`/backgrounds/unsplash/search`, { query, perPage, maxPages }, restOptions);
  }
  /**
   * Get all projects a user has access to — Returns all projects a user has access to.
   *
   * `GET /projects`
   */
  getProjects(query, options) {
    return this.http.request(`/projects`, { method: "GET", query }, options).then((r) => r.data);
  }
  /**
   * Same as `getProjects` but collects every page of results into a single array.
   *
   * `GET /projects` (auto-paginated)
   */
  getProjectsAll(query, options) {
    const { perPage, maxPages, ...restOptions } = options ?? {};
    return this.http.paginateAll(`/projects`, { query, perPage, maxPages }, restOptions);
  }
  /**
   * Creates a new project — Creates a new project. If a parent project is provided the user needs to have write access to that project.
   *
   * `PUT /projects`
   */
  putProjects(body, options) {
    return this.http.request(`/projects`, { method: "PUT", body }, options).then((r) => r.data);
  }
  /**
   * Gets one project — Returns a project by its ID.
   *
   * `GET /projects/{id}`
   */
  getProjectsById(params, options) {
    return this.http.request(`/projects/${encodeURIComponent(String(params.id))}`, { method: "GET" }, options).then((r) => r.data);
  }
  /**
   * Updates a project — Updates a project. This does not include adding a task (see below).
   *
   * `POST /projects/{id}`
   */
  postProjectsById(params, body, options) {
    return this.http.request(`/projects/${encodeURIComponent(String(params.id))}`, { method: "POST", body }, options).then((r) => r.data);
  }
  /**
   * Deletes a project — Delets a project
   *
   * `DELETE /projects/{id}`
   */
  deleteProjectsById(params, options) {
    return this.http.request(`/projects/${encodeURIComponent(String(params.id))}`, { method: "DELETE" }, options).then((r) => r.data);
  }
  /**
   * Get the project background — Get the project background of a specific project. **Returns json on error.**
   *
   * `GET /projects/{id}/background`
   */
  getProjectsForIdBackground(params, options) {
    return this.http.requestBinary(`/projects/${encodeURIComponent(String(params.id))}/background`, { method: "GET" }, options).then((r) => r.data);
  }
  /**
   * Remove a project background — Removes a previously set project background, regardless of the project provider used to set the background. It does not throw an error if the project does not have a background.
   *
   * `DELETE /projects/{id}/background`
   */
  deleteProjectsForIdBackground(params, options) {
    return this.http.request(`/projects/${encodeURIComponent(String(params.id))}/background`, { method: "DELETE" }, options).then((r) => r.data);
  }
  /**
   * Set an unsplash photo as project background — Sets a photo from unsplash as project background.
   *
   * `POST /projects/{id}/backgrounds/unsplash`
   */
  postProjectsForIdBackgroundsUnsplash(params, body, options) {
    return this.http.request(`/projects/${encodeURIComponent(String(params.id))}/backgrounds/unsplash`, { method: "POST", body }, options).then((r) => r.data);
  }
  /**
   * Upload a project background — Upload a project background.
   *
   * `PUT /projects/{id}/backgrounds/upload`
   */
  putProjectsForIdBackgroundsUpload(params, fields, options) {
    const form = new FormData();
    for (const f of Array.isArray(fields.background) ? fields.background : [fields.background]) form.append("background", f);
    return this.http.request(`/projects/${encodeURIComponent(String(params.id))}/backgrounds/upload`, { method: "PUT", formData: form }, options).then((r) => r.data);
  }
  /**
   * Get users — Lists all users (without emailadresses). Also possible to search for a specific user.
   *
   * `GET /projects/{id}/projectusers`
   */
  getProjectsForIdProjectusers(params, query, options) {
    return this.http.request(`/projects/${encodeURIComponent(String(params.id))}/projectusers`, { method: "GET", query }, options).then((r) => r.data);
  }
  /**
   * Same as `getProjectsForIdProjectusers` but collects every page of results into a single array.
   *
   * `GET /projects/{id}/projectusers` (auto-paginated)
   */
  getProjectsForIdProjectusersAll(params, query, options) {
    const { perPage, maxPages, ...restOptions } = options ?? {};
    return this.http.paginateAll(`/projects/${encodeURIComponent(String(params.id))}/projectusers`, { query, perPage, maxPages }, restOptions);
  }
  /**
   * Get all kanban buckets of a project — Returns all kanban buckets which belong to that project. Buckets are always sorted by their `position` in ascending order. To get all buckets with their tasks, use the tasks endpoint with a kanban view.
   *
   * `GET /projects/{id}/views/{view}/buckets`
   */
  getProjectsForIdViewsForViewBuckets(params, options) {
    return this.http.request(`/projects/${encodeURIComponent(String(params.id))}/views/${encodeURIComponent(String(params.view))}/buckets`, { method: "GET" }, options).then((r) => r.data);
  }
  /**
   * Same as `getProjectsForIdViewsForViewBuckets` but collects every page of results into a single array.
   *
   * `GET /projects/{id}/views/{view}/buckets` (auto-paginated)
   */
  getProjectsForIdViewsForViewBucketsAll(params, options) {
    const { perPage, maxPages, ...restOptions } = options ?? {};
    return this.http.paginateAll(`/projects/${encodeURIComponent(String(params.id))}/views/${encodeURIComponent(String(params.view))}/buckets`, { query: {}, perPage, maxPages }, restOptions);
  }
  /**
   * Create a new bucket — Creates a new kanban bucket on a project.
   *
   * `PUT /projects/{id}/views/{view}/buckets`
   */
  putProjectsForIdViewsForViewBuckets(params, body, options) {
    return this.http.request(`/projects/${encodeURIComponent(String(params.id))}/views/${encodeURIComponent(String(params.view))}/buckets`, { method: "PUT", body }, options).then((r) => r.data);
  }
  /**
   * Duplicate an existing project — Copies the project, tasks, files, kanban data, assignees, comments, attachments, labels, relations and backgrounds from one project to a new one. User/team permissions and link shares are only copied when duplicate_shares is set to true. The user needs read access in the project and write access in the parent of the new project.
   *
   * `PUT /projects/{projectID}/duplicate`
   */
  putProjectsForProjectIDDuplicate(params, body, options) {
    return this.http.request(`/projects/${encodeURIComponent(String(params.projectID))}/duplicate`, { method: "PUT", body }, options).then((r) => r.data);
  }
  /**
   * Update an existing bucket — Updates an existing kanban bucket.
   *
   * `POST /projects/{projectID}/views/{view}/buckets/{bucketID}`
   */
  postProjectsForProjectIDViewsForViewBucketsByBucketID(params, body, options) {
    return this.http.request(`/projects/${encodeURIComponent(String(params.projectID))}/views/${encodeURIComponent(String(params.view))}/buckets/${encodeURIComponent(String(params.bucketID))}`, { method: "POST", body }, options).then((r) => r.data);
  }
  /**
   * Deletes an existing bucket — Deletes an existing kanban bucket and dissociates all of its task. It does not delete any tasks. You cannot delete the last bucket on a project.
   *
   * `DELETE /projects/{projectID}/views/{view}/buckets/{bucketID}`
   */
  deleteProjectsForProjectIDViewsForViewBucketsByBucketID(params, options) {
    return this.http.request(`/projects/${encodeURIComponent(String(params.projectID))}/views/${encodeURIComponent(String(params.view))}/buckets/${encodeURIComponent(String(params.bucketID))}`, { method: "DELETE" }, options).then((r) => r.data);
  }
  /**
   * Get all project views for a project — Returns all project views for a sepcific project
   *
   * `GET /projects/{project}/views`
   */
  getProjectsForProjectViews(params, options) {
    return this.http.request(`/projects/${encodeURIComponent(String(params.project))}/views`, { method: "GET" }, options).then((r) => r.data);
  }
  /**
   * Same as `getProjectsForProjectViews` but collects every page of results into a single array.
   *
   * `GET /projects/{project}/views` (auto-paginated)
   */
  getProjectsForProjectViewsAll(params, options) {
    const { perPage, maxPages, ...restOptions } = options ?? {};
    return this.http.paginateAll(`/projects/${encodeURIComponent(String(params.project))}/views`, { query: {}, perPage, maxPages }, restOptions);
  }
  /**
   * Create a project view — Create a project view in a specific project.
   *
   * `PUT /projects/{project}/views`
   */
  putProjectsForProjectViews(params, body, options) {
    return this.http.request(`/projects/${encodeURIComponent(String(params.project))}/views`, { method: "PUT", body }, options).then((r) => r.data);
  }
  /**
   * Get one project view — Returns a project view by its ID.
   *
   * `GET /projects/{project}/views/{id}`
   */
  getProjectsForProjectViewsById(params, options) {
    return this.http.request(`/projects/${encodeURIComponent(String(params.project))}/views/${encodeURIComponent(String(params.id))}`, { method: "GET" }, options).then((r) => r.data);
  }
  /**
   * Updates a project view — Updates a project view.
   *
   * `POST /projects/{project}/views/{id}`
   */
  postProjectsForProjectViewsById(params, body, options) {
    return this.http.request(`/projects/${encodeURIComponent(String(params.project))}/views/${encodeURIComponent(String(params.id))}`, { method: "POST", body }, options).then((r) => r.data);
  }
  /**
   * Delete a project view — Deletes a project view.
   *
   * `DELETE /projects/{project}/views/{id}`
   */
  deleteProjectsForProjectViewsById(params, options) {
    return this.http.request(`/projects/${encodeURIComponent(String(params.project))}/views/${encodeURIComponent(String(params.id))}`, { method: "DELETE" }, options).then((r) => r.data);
  }
};

// src/generated/resources/service.ts
var ServiceResource = class {
  constructor(http) {
    this.http = http;
  }
  /**
   * Info — Returns the version, frontendurl, motd and various settings of Vikunja
   *
   * `GET /info`
   */
  getInfo(options) {
    return this.http.request(`/info`, { method: "GET" }, options).then((r) => r.data);
  }
};

// src/generated/resources/sharing.ts
var SharingResource = class {
  constructor(http) {
    this.http = http;
  }
  /**
   * Mark all notifications of a user as read
   *
   * `POST /notifications`
   */
  postNotifications(options) {
    return this.http.request(`/notifications`, { method: "POST" }, options).then((r) => r.data);
  }
  /**
   * Get teams on a project — Returns a project with all teams which have access on a given project.
   *
   * `GET /projects/{id}/teams`
   */
  getProjectsForIdTeams(params, query, options) {
    return this.http.request(`/projects/${encodeURIComponent(String(params.id))}/teams`, { method: "GET", query }, options).then((r) => r.data);
  }
  /**
   * Same as `getProjectsForIdTeams` but collects every page of results into a single array.
   *
   * `GET /projects/{id}/teams` (auto-paginated)
   */
  getProjectsForIdTeamsAll(params, query, options) {
    const { perPage, maxPages, ...restOptions } = options ?? {};
    return this.http.paginateAll(`/projects/${encodeURIComponent(String(params.id))}/teams`, { query, perPage, maxPages }, restOptions);
  }
  /**
   * Add a team to a project — Gives a team access to a project.
   *
   * `PUT /projects/{id}/teams`
   */
  putProjectsForIdTeams(params, body, options) {
    return this.http.request(`/projects/${encodeURIComponent(String(params.id))}/teams`, { method: "PUT", body }, options).then((r) => r.data);
  }
  /**
   * Get users on a project — Returns a project with all users which have access on a given project.
   *
   * `GET /projects/{id}/users`
   */
  getProjectsForIdUsers(params, query, options) {
    return this.http.request(`/projects/${encodeURIComponent(String(params.id))}/users`, { method: "GET", query }, options).then((r) => r.data);
  }
  /**
   * Same as `getProjectsForIdUsers` but collects every page of results into a single array.
   *
   * `GET /projects/{id}/users` (auto-paginated)
   */
  getProjectsForIdUsersAll(params, query, options) {
    const { perPage, maxPages, ...restOptions } = options ?? {};
    return this.http.paginateAll(`/projects/${encodeURIComponent(String(params.id))}/users`, { query, perPage, maxPages }, restOptions);
  }
  /**
   * Add a user to a project — Gives a user access to a project.
   *
   * `PUT /projects/{id}/users`
   */
  putProjectsForIdUsers(params, body, options) {
    return this.http.request(`/projects/${encodeURIComponent(String(params.id))}/users`, { method: "PUT", body }, options).then((r) => r.data);
  }
  /**
   * Update a team <-> project relation — Update a team <-> project relation. Mostly used to update the permission that team has.
   *
   * `POST /projects/{projectID}/teams/{teamID}`
   */
  postProjectsForProjectIDTeamsByTeamID(params, body, options) {
    return this.http.request(`/projects/${encodeURIComponent(String(params.projectID))}/teams/${encodeURIComponent(String(params.teamID))}`, { method: "POST", body }, options).then((r) => r.data);
  }
  /**
   * Delete a team from a project — Delets a team from a project. The team won't have access to the project anymore.
   *
   * `DELETE /projects/{projectID}/teams/{teamID}`
   */
  deleteProjectsForProjectIDTeamsByTeamID(params, options) {
    return this.http.request(`/projects/${encodeURIComponent(String(params.projectID))}/teams/${encodeURIComponent(String(params.teamID))}`, { method: "DELETE" }, options).then((r) => r.data);
  }
  /**
   * Update a user <-> project relation — Update a user <-> project relation. Mostly used to update the permission that user has.
   *
   * `POST /projects/{projectID}/users/{userID}`
   */
  postProjectsForProjectIDUsersByUserID(params, body, options) {
    return this.http.request(`/projects/${encodeURIComponent(String(params.projectID))}/users/${encodeURIComponent(String(params.userID))}`, { method: "POST", body }, options).then((r) => r.data);
  }
  /**
   * Delete a user from a project — Delets a user from a project. The user won't have access to the project anymore.
   *
   * `DELETE /projects/{projectID}/users/{userID}`
   */
  deleteProjectsForProjectIDUsersByUserID(params, options) {
    return this.http.request(`/projects/${encodeURIComponent(String(params.projectID))}/users/${encodeURIComponent(String(params.userID))}`, { method: "DELETE" }, options).then((r) => r.data);
  }
  /**
   * Get all link shares for a project — Returns all link shares which exist for a given project
   *
   * `GET /projects/{project}/shares`
   */
  getProjectsForProjectShares(params, query, options) {
    return this.http.request(`/projects/${encodeURIComponent(String(params.project))}/shares`, { method: "GET", query }, options).then((r) => r.data);
  }
  /**
   * Same as `getProjectsForProjectShares` but collects every page of results into a single array.
   *
   * `GET /projects/{project}/shares` (auto-paginated)
   */
  getProjectsForProjectSharesAll(params, query, options) {
    const { perPage, maxPages, ...restOptions } = options ?? {};
    return this.http.paginateAll(`/projects/${encodeURIComponent(String(params.project))}/shares`, { query, perPage, maxPages }, restOptions);
  }
  /**
   * Share a project via link — Share a project via link. The user needs to have write-access to the project to be able do this.
   *
   * `PUT /projects/{project}/shares`
   */
  putProjectsForProjectShares(params, body, options) {
    return this.http.request(`/projects/${encodeURIComponent(String(params.project))}/shares`, { method: "PUT", body }, options).then((r) => r.data);
  }
  /**
   * Get one link shares for a project — Returns one link share by its ID.
   *
   * `GET /projects/{project}/shares/{share}`
   */
  getProjectsForProjectSharesByShare(params, options) {
    return this.http.request(`/projects/${encodeURIComponent(String(params.project))}/shares/${encodeURIComponent(String(params.share))}`, { method: "GET" }, options).then((r) => r.data);
  }
  /**
   * Remove a link share — Remove a link share. The user needs to have write-access to the project to be able do this.
   *
   * `DELETE /projects/{project}/shares/{share}`
   */
  deleteProjectsForProjectSharesByShare(params, options) {
    return this.http.request(`/projects/${encodeURIComponent(String(params.project))}/shares/${encodeURIComponent(String(params.share))}`, { method: "DELETE" }, options).then((r) => r.data);
  }
  /**
   * Get an auth token for a share — Get a jwt auth token for a shared project from a share hash.
   *
   * `POST /shares/{share}/auth`
   */
  postSharesForShareAuth(params, body, options) {
    return this.http.request(`/shares/${encodeURIComponent(String(params.share))}/auth`, { method: "POST", body }, options).then((r) => r.data);
  }
};

// src/generated/resources/subscriptions.ts
var SubscriptionsResource = class {
  constructor(http) {
    this.http = http;
  }
  /**
   * Get all notifications for the current user — Returns an array with all notifications for the current user. Notifications about a project the current user can no longer read are omitted; the filtering happens in the query, so paging and the `x-pagination-*` headers all describe the visible notifications only.
   *
   * `GET /notifications`
   */
  getNotifications(query, options) {
    return this.http.request(`/notifications`, { method: "GET", query }, options).then((r) => r.data);
  }
  /**
   * Same as `getNotifications` but collects every page of results into a single array.
   *
   * `GET /notifications` (auto-paginated)
   */
  getNotificationsAll(query, options) {
    const { perPage, maxPages, ...restOptions } = options ?? {};
    return this.http.paginateAll(`/notifications`, { query, perPage, maxPages }, restOptions);
  }
  /**
   * Mark a notification as (un-)read — Marks a notification as either read or unread. A user can only mark their own notifications as read.
   *
   * `POST /notifications/{id}`
   */
  postNotificationsById(params, options) {
    return this.http.request(`/notifications/${encodeURIComponent(String(params.id))}`, { method: "POST" }, options).then((r) => r.data);
  }
  /**
   * Subscribes the current user to an entity. — Subscribes the current user to an entity.
   *
   * `PUT /subscriptions/{entity}/{entityID}`
   */
  putSubscriptionsForEntityByEntityID(params, options) {
    return this.http.request(`/subscriptions/${encodeURIComponent(String(params.entity))}/${encodeURIComponent(String(params.entityID))}`, { method: "PUT" }, options).then((r) => r.data);
  }
  /**
   * Unsubscribe the current user from an entity. — Unsubscribes the current user to an entity.
   *
   * `DELETE /subscriptions/{entity}/{entityID}`
   */
  deleteSubscriptionsForEntityByEntityID(params, options) {
    return this.http.request(`/subscriptions/${encodeURIComponent(String(params.entity))}/${encodeURIComponent(String(params.entityID))}`, { method: "DELETE" }, options).then((r) => r.data);
  }
};

// src/generated/resources/task.ts
var TasksResource = class {
  constructor(http) {
    this.http = http;
  }
  /**
   * Create a task — Inserts a task into a project.
   *
   * `PUT /projects/{id}/tasks`
   */
  putProjectsForIdTasks(params, body, options) {
    return this.http.request(`/projects/${encodeURIComponent(String(params.id))}/tasks`, { method: "PUT", body }, options).then((r) => r.data);
  }
  /**
   * Get tasks in a project — Returns all tasks for the selected project. When the requested view is a kanban view, a list of buckets containing the tasks will be returned. Otherwise, a list of tasks will be returned.
   *
   * `GET /projects/{id}/views/{view}/tasks`
   */
  getProjectsForIdViewsForViewTasks(params, query, options) {
    return this.http.request(`/projects/${encodeURIComponent(String(params.id))}/views/${encodeURIComponent(String(params.view))}/tasks`, { method: "GET", query }, options).then((r) => r.data);
  }
  /**
   * Same as `getProjectsForIdViewsForViewTasks` but collects every page of results into a single array.
   *
   * `GET /projects/{id}/views/{view}/tasks` (auto-paginated)
   */
  getProjectsForIdViewsForViewTasksAll(params, query, options) {
    const { perPage, maxPages, ...restOptions } = options ?? {};
    return this.http.paginateAll(`/projects/${encodeURIComponent(String(params.id))}/views/${encodeURIComponent(String(params.view))}/tasks`, { query, perPage, maxPages }, restOptions);
  }
  /**
   * Get one task by its per-project index — Returns a single task identified by its per-project index. Useful when resolving human-readable references like "PROJ-42" to a canonical task object. The `project` path parameter accepts either a numeric project id or the project's identifier (e.g. "PROJ"); values consisting solely of digits are always interpreted as ids. Note that task indexes are reassigned when a task is moved between projects,…
   *
   * `GET /projects/{project}/tasks/by-index/{index}`
   */
  getProjectsForProjectTasksByIndexByIndex(params, query, options) {
    return this.http.request(`/projects/${encodeURIComponent(String(params.project))}/tasks/by-index/${encodeURIComponent(String(params.index))}`, { method: "GET", query }, options).then((r) => r.data);
  }
  /**
   * Update a task bucket — Updates a task in a bucket
   *
   * `POST /projects/{project}/views/{view}/buckets/{bucket}/tasks`
   */
  postProjectsForProjectViewsForViewBucketsForBucketTasks(params, body, options) {
    return this.http.request(`/projects/${encodeURIComponent(String(params.project))}/views/${encodeURIComponent(String(params.view))}/buckets/${encodeURIComponent(String(params.bucket))}/tasks`, { method: "POST", body }, options).then((r) => r.data);
  }
  /**
   * Get tasks — Returns all tasks on any project the user has access to.
   *
   * `GET /tasks`
   */
  getTasks(query, options) {
    return this.http.request(`/tasks`, { method: "GET", query }, options).then((r) => r.data);
  }
  /**
   * Same as `getTasks` but collects every page of results into a single array.
   *
   * `GET /tasks` (auto-paginated)
   */
  getTasksAll(query, options) {
    const { perPage, maxPages, ...restOptions } = options ?? {};
    return this.http.paginateAll(`/tasks`, { query, perPage, maxPages }, restOptions);
  }
  /**
   * Update multiple tasks — Updates multiple tasks atomically. All provided tasks must be writable by the user.
   *
   * `POST /tasks/bulk`
   */
  postTasksBulk(body, options) {
    return this.http.request(`/tasks/bulk`, { method: "POST", body }, options).then((r) => r.data);
  }
  /**
   * Get one task — Returns one task by its ID
   *
   * `GET /tasks/{id}`
   */
  getTasksById(params, query, options) {
    return this.http.request(`/tasks/${encodeURIComponent(String(params.id))}`, { method: "GET", query }, options).then((r) => r.data);
  }
  /**
   * Update a task — Updates a task. This includes marking it as done. Assignees you pass will be updated, see their individual endpoints for more details on how this is done. To update labels, see the description of the endpoint.
   *
   * `POST /tasks/{id}`
   */
  postTasksById(params, body, options) {
    return this.http.request(`/tasks/${encodeURIComponent(String(params.id))}`, { method: "POST", body }, options).then((r) => r.data);
  }
  /**
   * Delete a task — Deletes a task from a project. This does not mean "mark it done".
   *
   * `DELETE /tasks/{id}`
   */
  deleteTasksById(params, options) {
    return this.http.request(`/tasks/${encodeURIComponent(String(params.id))}`, { method: "DELETE" }, options).then((r) => r.data);
  }
  /**
   * Get  all attachments for one task. — Get all task attachments for one task.
   *
   * `GET /tasks/{id}/attachments`
   */
  getTasksForIdAttachments(params, query, options) {
    return this.http.request(`/tasks/${encodeURIComponent(String(params.id))}/attachments`, { method: "GET", query }, options).then((r) => r.data);
  }
  /**
   * Same as `getTasksForIdAttachments` but collects every page of results into a single array.
   *
   * `GET /tasks/{id}/attachments` (auto-paginated)
   */
  getTasksForIdAttachmentsAll(params, query, options) {
    const { perPage, maxPages, ...restOptions } = options ?? {};
    return this.http.paginateAll(`/tasks/${encodeURIComponent(String(params.id))}/attachments`, { query, perPage, maxPages }, restOptions);
  }
  /**
   * Upload a task attachment — Upload a task attachment. You can pass multiple files with the files form param.
   *
   * `PUT /tasks/{id}/attachments`
   */
  putTasksForIdAttachments(params, fields, options) {
    const form = new FormData();
    for (const f of Array.isArray(fields.files) ? fields.files : [fields.files]) form.append("files", f);
    return this.http.request(`/tasks/${encodeURIComponent(String(params.id))}/attachments`, { method: "PUT", formData: form }, options).then((r) => r.data);
  }
  /**
   * Get one attachment. — Get one attachment for download. **Returns json on error.**
   *
   * `GET /tasks/{id}/attachments/{attachmentID}`
   */
  getTasksForIdAttachmentsByAttachmentID(params, query, options) {
    return this.http.requestBinary(`/tasks/${encodeURIComponent(String(params.id))}/attachments/${encodeURIComponent(String(params.attachmentID))}`, { method: "GET", query }, options).then((r) => r.data);
  }
  /**
   * Delete an attachment — Delete an attachment.
   *
   * `DELETE /tasks/{id}/attachments/{attachmentID}`
   */
  deleteTasksForIdAttachmentsByAttachmentID(params, options) {
    return this.http.request(`/tasks/${encodeURIComponent(String(params.id))}/attachments/${encodeURIComponent(String(params.attachmentID))}`, { method: "DELETE" }, options).then((r) => r.data);
  }
  /**
   * Updates a task position — Updates a task position.
   *
   * `POST /tasks/{id}/position`
   */
  postTasksForIdPosition(params, body, options) {
    return this.http.request(`/tasks/${encodeURIComponent(String(params.id))}/position`, { method: "POST", body }, options).then((r) => r.data);
  }
  /**
   * Mark a task as read — Marks a task as read for the current user by removing the unread status entry.
   *
   * `POST /tasks/{projecttask}/read`
   */
  postTasksForProjecttaskRead(params, options) {
    return this.http.request(`/tasks/${encodeURIComponent(String(params.projecttask))}/read`, { method: "POST" }, options).then((r) => r.data);
  }
  /**
   * Get all task comments — Get all task comments. The user doing this need to have at least read access to the task.
   *
   * `GET /tasks/{taskID}/comments`
   */
  getTasksForTaskIDComments(params, query, options) {
    return this.http.request(`/tasks/${encodeURIComponent(String(params.taskID))}/comments`, { method: "GET", query }, options).then((r) => r.data);
  }
  /**
   * Same as `getTasksForTaskIDComments` but collects every page of results into a single array.
   *
   * `GET /tasks/{taskID}/comments` (auto-paginated)
   */
  getTasksForTaskIDCommentsAll(params, query, options) {
    const { perPage, maxPages, ...restOptions } = options ?? {};
    return this.http.paginateAll(`/tasks/${encodeURIComponent(String(params.taskID))}/comments`, { query, perPage, maxPages }, restOptions);
  }
  /**
   * Create a new task comment — Create a new task comment. The user doing this need to have at least write access to the task this comment should belong to.
   *
   * `PUT /tasks/{taskID}/comments`
   */
  putTasksForTaskIDComments(params, body, options) {
    return this.http.request(`/tasks/${encodeURIComponent(String(params.taskID))}/comments`, { method: "PUT", body }, options).then((r) => r.data);
  }
  /**
   * Get a task comment — Get a task comment. The user doing this need to have at least read access to the task this comment belongs to.
   *
   * `GET /tasks/{taskID}/comments/{commentID}`
   */
  getTasksForTaskIDCommentsByCommentID(params, options) {
    return this.http.request(`/tasks/${encodeURIComponent(String(params.taskID))}/comments/${encodeURIComponent(String(params.commentID))}`, { method: "GET" }, options).then((r) => r.data);
  }
  /**
   * Update an existing task comment — Update an existing task comment. The user doing this need to have at least write access to the task this comment belongs to.
   *
   * `POST /tasks/{taskID}/comments/{commentID}`
   */
  postTasksForTaskIDCommentsByCommentID(params, options) {
    return this.http.request(`/tasks/${encodeURIComponent(String(params.taskID))}/comments/${encodeURIComponent(String(params.commentID))}`, { method: "POST" }, options).then((r) => r.data);
  }
  /**
   * Remove a task comment — Remove a task comment. The user doing this need to have at least write access to the task this comment belongs to.
   *
   * `DELETE /tasks/{taskID}/comments/{commentID}`
   */
  deleteTasksForTaskIDCommentsByCommentID(params, options) {
    return this.http.request(`/tasks/${encodeURIComponent(String(params.taskID))}/comments/${encodeURIComponent(String(params.commentID))}`, { method: "DELETE" }, options).then((r) => r.data);
  }
  /**
   * Duplicate a task — Copies a task with all its properties (labels, assignees, attachments, reminders) into the same project. Creates a "copied from" relation between the new and original task.
   *
   * `PUT /tasks/{taskID}/duplicate`
   */
  putTasksForTaskIDDuplicate(params, options) {
    return this.http.request(`/tasks/${encodeURIComponent(String(params.taskID))}/duplicate`, { method: "PUT" }, options).then((r) => r.data);
  }
  /**
   * Create a new relation between two tasks — Creates a new relation between two tasks. The user needs to have update permissions on the base task and at least read permissions on the other task. Both tasks do not need to be on the same project. Take a look at the docs for available task relation kinds.
   *
   * `PUT /tasks/{taskID}/relations`
   */
  putTasksForTaskIDRelations(params, body, options) {
    return this.http.request(`/tasks/${encodeURIComponent(String(params.taskID))}/relations`, { method: "PUT", body }, options).then((r) => r.data);
  }
  /**
   * Remove a task relation
   *
   * `DELETE /tasks/{taskID}/relations/{relationKind}/{otherTaskID}`
   */
  deleteTasksForTaskIDRelationsForRelationKindByOtherTaskID(params, body, options) {
    return this.http.request(`/tasks/${encodeURIComponent(String(params.taskID))}/relations/${encodeURIComponent(String(params.relationKind))}/${encodeURIComponent(String(params.otherTaskID))}`, { method: "DELETE", body }, options).then((r) => r.data);
  }
  /**
   * Get all reactions for an entity — Returns all reactions for an entity
   *
   * `GET /{kind}/{id}/reactions`
   */
  getForKindForIdReactions(params, options) {
    return this.http.request(`/${encodeURIComponent(String(params.kind))}/${encodeURIComponent(String(params.id))}/reactions`, { method: "GET" }, options).then((r) => r.data);
  }
  /**
   * Same as `getForKindForIdReactions` but collects every page of results into a single array.
   *
   * `GET /{kind}/{id}/reactions` (auto-paginated)
   */
  getForKindForIdReactionsAll(params, options) {
    const { perPage, maxPages, ...restOptions } = options ?? {};
    return this.http.paginateAll(`/${encodeURIComponent(String(params.kind))}/${encodeURIComponent(String(params.id))}/reactions`, { query: {}, perPage, maxPages }, restOptions);
  }
  /**
   * Add a reaction to an entity — Add a reaction to an entity. Will do nothing if the reaction already exists.
   *
   * `PUT /{kind}/{id}/reactions`
   */
  putForKindForIdReactions(params, body, options) {
    return this.http.request(`/${encodeURIComponent(String(params.kind))}/${encodeURIComponent(String(params.id))}/reactions`, { method: "PUT", body }, options).then((r) => r.data);
  }
  /**
   * Removes the user's reaction — Removes the reaction of that user on that entity.
   *
   * `POST /{kind}/{id}/reactions/delete`
   */
  postForKindForIdReactionsDelete(params, body, options) {
    return this.http.request(`/${encodeURIComponent(String(params.kind))}/${encodeURIComponent(String(params.id))}/reactions/delete`, { method: "POST", body }, options).then((r) => r.data);
  }
};

// src/generated/resources/team.ts
var TeamsResource = class {
  constructor(http) {
    this.http = http;
  }
  /**
   * Get teams — Returns all teams the current user is part of.
   *
   * `GET /teams`
   */
  getTeams(query, options) {
    return this.http.request(`/teams`, { method: "GET", query }, options).then((r) => r.data);
  }
  /**
   * Same as `getTeams` but collects every page of results into a single array.
   *
   * `GET /teams` (auto-paginated)
   */
  getTeamsAll(query, options) {
    const { perPage, maxPages, ...restOptions } = options ?? {};
    return this.http.paginateAll(`/teams`, { query, perPage, maxPages }, restOptions);
  }
  /**
   * Creates a new team — Creates a new team.
   *
   * `PUT /teams`
   */
  putTeams(body, options) {
    return this.http.request(`/teams`, { method: "PUT", body }, options).then((r) => r.data);
  }
  /**
   * Gets one team — Returns a team by its ID.
   *
   * `GET /teams/{id}`
   */
  getTeamsById(params, options) {
    return this.http.request(`/teams/${encodeURIComponent(String(params.id))}`, { method: "GET" }, options).then((r) => r.data);
  }
  /**
   * Updates a team — Updates a team.
   *
   * `POST /teams/{id}`
   */
  postTeamsById(params, body, options) {
    return this.http.request(`/teams/${encodeURIComponent(String(params.id))}`, { method: "POST", body }, options).then((r) => r.data);
  }
  /**
   * Deletes a team — Delets a team. This will also remove the access for all users in that team.
   *
   * `DELETE /teams/{id}`
   */
  deleteTeamsById(params, options) {
    return this.http.request(`/teams/${encodeURIComponent(String(params.id))}`, { method: "DELETE" }, options).then((r) => r.data);
  }
  /**
   * Add a user to a team — Add a user to a team.
   *
   * `PUT /teams/{id}/members`
   */
  putTeamsForIdMembers(params, body, options) {
    return this.http.request(`/teams/${encodeURIComponent(String(params.id))}/members`, { method: "PUT", body }, options).then((r) => r.data);
  }
  /**
   * Toggle a team member's admin status — If a user is team admin, this will make them member and vise-versa.
   *
   * `POST /teams/{id}/members/{userID}/admin`
   */
  postTeamsForIdMembersForUserIDAdmin(params, options) {
    return this.http.request(`/teams/${encodeURIComponent(String(params.id))}/members/${encodeURIComponent(String(params.userID))}/admin`, { method: "POST" }, options).then((r) => r.data);
  }
  /**
   * Remove a user from a team — Remove a user from a team. This will also revoke any access this user might have via that team. A user can remove themselves from the team if they are not the last user in the team.
   *
   * `DELETE /teams/{id}/members/{username}`
   */
  deleteTeamsForIdMembersByUsername(params, options) {
    return this.http.request(`/teams/${encodeURIComponent(String(params.id))}/members/${encodeURIComponent(String(params.username))}`, { method: "DELETE" }, options).then((r) => r.data);
  }
};

// src/generated/resources/testing.ts
var TestingResource = class {
  constructor(http) {
    this.http = http;
  }
  /**
   * Truncate all tables — Removes all data from every Vikunja table. Used by e2e tests to ensure clean state before each test. Requires the testing token.
   *
   * `DELETE /test/all`
   */
  deleteTestAll(options) {
    return this.http.request(`/test/all`, { method: "DELETE" }, options).then((r) => r.data);
  }
  /**
   * Reset the db to a defined state — Fills the specified table with the content provided in the payload. You need to enable the testing endpoint before doing this and provide the `Authorization: <token>` secret when making requests to this endpoint. See docs for more details.
   *
   * `PATCH /test/{table}`
   */
  patchTestByTable(params, options) {
    return this.http.request(`/test/${encodeURIComponent(String(params.table))}`, { method: "PATCH" }, options).then((r) => r.data);
  }
};

// src/generated/resources/user.ts
var UsersResource = class {
  constructor(http) {
    this.http = http;
  }
  /**
   * Get user information — Returns the current user object with their settings.
   *
   * `GET /user`
   */
  getUser(options) {
    return this.http.request(`/user`, { method: "GET" }, options).then((r) => r.data);
  }
  /**
   * Confirm the email of a new user — Confirms the email of a newly registered user.
   *
   * `POST /user/confirm`
   */
  postUserConfirm(body, options) {
    return this.http.request(`/user/confirm`, { method: "POST", body }, options).then((r) => r.data);
  }
  /**
   * Abort a user deletion request — Aborts an in-progress user deletion.
   *
   * `POST /user/deletion/cancel`
   */
  postUserDeletionCancel(body, options) {
    return this.http.request(`/user/deletion/cancel`, { method: "POST", body }, options).then((r) => r.data);
  }
  /**
   * Confirm a user deletion request — Confirms the deletion request of a user sent via email.
   *
   * `POST /user/deletion/confirm`
   */
  postUserDeletionConfirm(body, options) {
    return this.http.request(`/user/deletion/confirm`, { method: "POST", body }, options).then((r) => r.data);
  }
  /**
   * Request the deletion of the user — Requests the deletion of the current user. It will trigger an email which has to be confirmed to start the deletion.
   *
   * `POST /user/deletion/request`
   */
  postUserDeletionRequest(body, options) {
    return this.http.request(`/user/deletion/request`, { method: "POST", body }, options).then((r) => r.data);
  }
  /**
   * Get current user data export
   *
   * `GET /user/export`
   */
  getUserExport(options) {
    return this.http.request(`/user/export`, { method: "GET" }, options).then((r) => r.data);
  }
  /**
   * Download a user data export.
   *
   * `POST /user/export/download`
   */
  postUserExportDownload(body, options) {
    return this.http.request(`/user/export/download`, { method: "POST", body }, options).then((r) => r.data);
  }
  /**
   * Request a user data export.
   *
   * `POST /user/export/request`
   */
  postUserExportRequest(body, options) {
    return this.http.request(`/user/export/request`, { method: "POST", body }, options).then((r) => r.data);
  }
  /**
   * Change password — Lets the current user change its password.
   *
   * `POST /user/password`
   */
  postUserPassword(body, options) {
    return this.http.request(`/user/password`, { method: "POST", body }, options).then((r) => r.data);
  }
  /**
   * Resets a password — Resets a user email with a previously reset token.
   *
   * `POST /user/password/reset`
   */
  postUserPasswordReset(body, options) {
    return this.http.request(`/user/password/reset`, { method: "POST", body }, options).then((r) => r.data);
  }
  /**
   * Request password reset token — Requests a token to reset a users password. The token is sent via email.
   *
   * `POST /user/password/token`
   */
  postUserPasswordToken(body, options) {
    return this.http.request(`/user/password/token`, { method: "POST", body }, options).then((r) => r.data);
  }
  /**
   * Return user avatar setting — Returns the current user's avatar setting.
   *
   * `GET /user/settings/avatar`
   */
  getUserSettingsAvatar(options) {
    return this.http.request(`/user/settings/avatar`, { method: "GET" }, options).then((r) => r.data);
  }
  /**
   * Set the user's avatar — Changes the user avatar. Valid types are gravatar (uses the user email), upload, initials, marble, ldap (synced from LDAP server), openid (synced from OpenID provider), default.
   *
   * `POST /user/settings/avatar`
   */
  postUserSettingsAvatar(body, options) {
    return this.http.request(`/user/settings/avatar`, { method: "POST", body }, options).then((r) => r.data);
  }
  /**
   * Upload a user avatar — Upload a user avatar. This will also set the user's avatar provider to "upload"
   *
   * `PUT /user/settings/avatar/upload`
   */
  putUserSettingsAvatarUpload(fields, options) {
    const form = new FormData();
    for (const f of Array.isArray(fields.avatar) ? fields.avatar : [fields.avatar]) form.append("avatar", f);
    return this.http.request(`/user/settings/avatar/upload`, { method: "PUT", formData: form }, options).then((r) => r.data);
  }
  /**
   * Update email address — Lets the current user change their email address.
   *
   * `POST /user/settings/email`
   */
  postUserSettingsEmail(body, options) {
    return this.http.request(`/user/settings/email`, { method: "POST", body }, options).then((r) => r.data);
  }
  /**
   * Change general user settings of the current user.
   *
   * `POST /user/settings/general`
   */
  postUserSettingsGeneral(body, options) {
    return this.http.request(`/user/settings/general`, { method: "POST", body }, options).then((r) => r.data);
  }
  /**
   * Returns the caldav tokens for the current user — Return the IDs and created dates of all caldav tokens for the current user.
   *
   * `GET /user/settings/token/caldav`
   */
  getUserSettingsTokenCaldav(options) {
    return this.http.request(`/user/settings/token/caldav`, { method: "GET" }, options).then((r) => r.data);
  }
  /**
   * Same as `getUserSettingsTokenCaldav` but collects every page of results into a single array.
   *
   * `GET /user/settings/token/caldav` (auto-paginated)
   */
  getUserSettingsTokenCaldavAll(options) {
    const { perPage, maxPages, ...restOptions } = options ?? {};
    return this.http.paginateAll(`/user/settings/token/caldav`, { query: {}, perPage, maxPages }, restOptions);
  }
  /**
   * Generate a caldav token — Generates a caldav token which can be used for the caldav api. It is not possible to see the token again after it was generated.
   *
   * `PUT /user/settings/token/caldav`
   */
  putUserSettingsTokenCaldav(options) {
    return this.http.request(`/user/settings/token/caldav`, { method: "PUT" }, options).then((r) => r.data);
  }
  /**
   * Delete a caldav token by id
   *
   * `DELETE /user/settings/token/caldav/{id}`
   */
  deleteUserSettingsTokenCaldavById(params, options) {
    return this.http.request(`/user/settings/token/caldav/${encodeURIComponent(String(params.id))}`, { method: "DELETE" }, options).then((r) => r.data);
  }
  /**
   * Totp setting for the current user — Returns the current user totp setting or an error if it is not enabled.
   *
   * `GET /user/settings/totp`
   */
  getUserSettingsTotp(options) {
    return this.http.request(`/user/settings/totp`, { method: "GET" }, options).then((r) => r.data);
  }
  /**
   * Disable totp settings — Disables any totp settings for the current user.
   *
   * `POST /user/settings/totp/disable`
   */
  postUserSettingsTotpDisable(body, options) {
    return this.http.request(`/user/settings/totp/disable`, { method: "POST", body }, options).then((r) => r.data);
  }
  /**
   * Enable a previously enrolled totp setting. — Enables a previously enrolled totp setting by providing a totp passcode.
   *
   * `POST /user/settings/totp/enable`
   */
  postUserSettingsTotpEnable(body, options) {
    return this.http.request(`/user/settings/totp/enable`, { method: "POST", body }, options).then((r) => r.data);
  }
  /**
   * Enroll a user into totp — Creates an initial setup for the user in the db. After this step, the user needs to verify they have a working totp setup with the "enable totp" endpoint.
   *
   * `POST /user/settings/totp/enroll`
   */
  postUserSettingsTotpEnroll(options) {
    return this.http.request(`/user/settings/totp/enroll`, { method: "POST" }, options).then((r) => r.data);
  }
  /**
   * Totp QR Code — Returns a qr code for easier setup at end user's devices.
   *
   * `GET /user/settings/totp/qrcode`
   */
  getUserSettingsTotpQrcode(options) {
    return this.http.requestBinary(`/user/settings/totp/qrcode`, { method: "GET" }, options).then((r) => r.data);
  }
  /**
   * Get all available time zones on this vikunja instance — Because available time zones depend on the system Vikunja is running on, this endpoint returns a project of all valid time zones this particular Vikunja instance can handle. The project of time zones is not sorted, you should sort it on the client.
   *
   * `GET /user/timezones`
   */
  getUserTimezones(options) {
    return this.http.request(`/user/timezones`, { method: "GET" }, options).then((r) => r.data);
  }
  /**
   * Same as `getUserTimezones` but collects every page of results into a single array.
   *
   * `GET /user/timezones` (auto-paginated)
   */
  getUserTimezonesAll(options) {
    const { perPage, maxPages, ...restOptions } = options ?? {};
    return this.http.paginateAll(`/user/timezones`, { query: {}, perPage, maxPages }, restOptions);
  }
  /**
   * Get users — Search for a user by its username, name or full email. Name (not username) or email require that the user has enabled this in their settings, unless both users share an external team (synced via OIDC/LDAP), in which case they can always find each other.
   *
   * `GET /users`
   */
  getUsers(query, options) {
    return this.http.request(`/users`, { method: "GET", query }, options).then((r) => r.data);
  }
  /**
   * Same as `getUsers` but collects every page of results into a single array.
   *
   * `GET /users` (auto-paginated)
   */
  getUsersAll(query, options) {
    const { perPage, maxPages, ...restOptions } = options ?? {};
    return this.http.paginateAll(`/users`, { query, perPage, maxPages }, restOptions);
  }
  /**
   * User Avatar — Returns the user avatar as image.
   *
   * `GET /{username}/avatar`
   */
  getForUsernameAvatar(params, query, options) {
    return this.http.requestBinary(`/${encodeURIComponent(String(params.username))}/avatar`, { method: "GET", query }, options).then((r) => r.data);
  }
};

// src/generated/resources/webhooks.ts
var WebhooksResource = class {
  constructor(http) {
    this.http = http;
  }
  /**
   * Get all api webhook targets for the specified project — Get all api webhook targets for the specified project.
   *
   * `GET /projects/{id}/webhooks`
   */
  getProjectsForIdWebhooks(params, query, options) {
    return this.http.request(`/projects/${encodeURIComponent(String(params.id))}/webhooks`, { method: "GET", query }, options).then((r) => r.data);
  }
  /**
   * Same as `getProjectsForIdWebhooks` but collects every page of results into a single array.
   *
   * `GET /projects/{id}/webhooks` (auto-paginated)
   */
  getProjectsForIdWebhooksAll(params, query, options) {
    const { perPage, maxPages, ...restOptions } = options ?? {};
    return this.http.paginateAll(`/projects/${encodeURIComponent(String(params.id))}/webhooks`, { query, perPage, maxPages }, restOptions);
  }
  /**
   * Create a webhook target — Create a webhook target which receives POST requests about specified events from a project.
   *
   * `PUT /projects/{id}/webhooks`
   */
  putProjectsForIdWebhooks(params, body, options) {
    return this.http.request(`/projects/${encodeURIComponent(String(params.id))}/webhooks`, { method: "PUT", body }, options).then((r) => r.data);
  }
  /**
   * Change a webhook target's events. — Change a webhook target's events. You cannot change other values of a webhook.
   *
   * `POST /projects/{id}/webhooks/{webhookID}`
   */
  postProjectsForIdWebhooksByWebhookID(params, options) {
    return this.http.request(`/projects/${encodeURIComponent(String(params.id))}/webhooks/${encodeURIComponent(String(params.webhookID))}`, { method: "POST" }, options).then((r) => r.data);
  }
  /**
   * Deletes an existing webhook target — Delete any of the project's webhook targets.
   *
   * `DELETE /projects/{id}/webhooks/{webhookID}`
   */
  deleteProjectsForIdWebhooksByWebhookID(params, options) {
    return this.http.request(`/projects/${encodeURIComponent(String(params.id))}/webhooks/${encodeURIComponent(String(params.webhookID))}`, { method: "DELETE" }, options).then((r) => r.data);
  }
  /**
   * Get all user-level webhook targets — Get all webhook targets configured for the current user (not project-specific).
   *
   * `GET /user/settings/webhooks`
   */
  getUserSettingsWebhooks(options) {
    return this.http.request(`/user/settings/webhooks`, { method: "GET" }, options).then((r) => r.data);
  }
  /**
   * Same as `getUserSettingsWebhooks` but collects every page of results into a single array.
   *
   * `GET /user/settings/webhooks` (auto-paginated)
   */
  getUserSettingsWebhooksAll(options) {
    const { perPage, maxPages, ...restOptions } = options ?? {};
    return this.http.paginateAll(`/user/settings/webhooks`, { query: {}, perPage, maxPages }, restOptions);
  }
  /**
   * Create a user-level webhook target — Create a webhook target for the current user that receives events across all projects.
   *
   * `PUT /user/settings/webhooks`
   */
  putUserSettingsWebhooks(body, options) {
    return this.http.request(`/user/settings/webhooks`, { method: "PUT", body }, options).then((r) => r.data);
  }
  /**
   * Get available user-directed webhook events — Get all webhook events that can be used with user-level webhook targets.
   *
   * `GET /user/settings/webhooks/events`
   */
  getUserSettingsWebhooksEvents(options) {
    return this.http.request(`/user/settings/webhooks/events`, { method: "GET" }, options).then((r) => r.data);
  }
  /**
   * Same as `getUserSettingsWebhooksEvents` but collects every page of results into a single array.
   *
   * `GET /user/settings/webhooks/events` (auto-paginated)
   */
  getUserSettingsWebhooksEventsAll(options) {
    const { perPage, maxPages, ...restOptions } = options ?? {};
    return this.http.paginateAll(`/user/settings/webhooks/events`, { query: {}, perPage, maxPages }, restOptions);
  }
  /**
   * Update a user-level webhook target — Update the events for a user-level webhook target.
   *
   * `POST /user/settings/webhooks/{id}`
   */
  postUserSettingsWebhooksById(params, options) {
    return this.http.request(`/user/settings/webhooks/${encodeURIComponent(String(params.id))}`, { method: "POST" }, options).then((r) => r.data);
  }
  /**
   * Delete a user-level webhook target — Delete a user-level webhook target.
   *
   * `DELETE /user/settings/webhooks/{id}`
   */
  deleteUserSettingsWebhooksById(params, options) {
    return this.http.request(`/user/settings/webhooks/${encodeURIComponent(String(params.id))}`, { method: "DELETE" }, options).then((r) => r.data);
  }
  /**
   * Get all possible webhook events — Get all possible webhook events to use when creating or updating a webhook target.
   *
   * `GET /webhooks/events`
   */
  getWebhooksEvents(options) {
    return this.http.request(`/webhooks/events`, { method: "GET" }, options).then((r) => r.data);
  }
  /**
   * Same as `getWebhooksEvents` but collects every page of results into a single array.
   *
   * `GET /webhooks/events` (auto-paginated)
   */
  getWebhooksEventsAll(options) {
    const { perPage, maxPages, ...restOptions } = options ?? {};
    return this.http.paginateAll(`/webhooks/events`, { query: {}, perPage, maxPages }, restOptions);
  }
};

// src/generated/resources.ts
function createResources(http) {
  return {
    admin: new AdminResource(http),
    apiTokens: new ApiTokensResource(http),
    taskAssignees: new TaskAssigneesResource(http),
    auth: new AuthResource(http),
    savedFilters: new SavedFiltersResource(http),
    labels: new LabelsResource(http),
    migration: new MigrationResource(http),
    projects: new ProjectsResource(http),
    sharing: new SharingResource(http),
    subscriptions: new SubscriptionsResource(http),
    tasks: new TasksResource(http),
    teams: new TeamsResource(http),
    testing: new TestingResource(http),
    users: new UsersResource(http),
    webhooks: new WebhooksResource(http),
    service: new ServiceResource(http)
  };
}

// src/utils.ts
var import_node_fs = __toESM(require("node:fs"), 1);
var import_node_path = __toESM(require("node:path"), 1);
function loadEnv(filePath = import_node_path.default.resolve(process.cwd(), ".env")) {
  if (!import_node_fs.default.existsSync(filePath)) return;
  for (const rawLine of import_node_fs.default.readFileSync(filePath, "utf8").split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const sep = line.indexOf("=");
    if (sep <= 0) continue;
    const key = line.slice(0, sep).trim();
    let value = line.slice(sep + 1).trim();
    if (value.startsWith('"') && value.endsWith('"') || value.startsWith("'") && value.endsWith("'")) {
      value = value.slice(1, -1);
    }
    if (!(key in process.env)) process.env[key] = value;
  }
}
function cleanHtml(text) {
  return String(text).replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
}
var pad = (n) => String(n).padStart(2, "0");
function toVikunjaIso(input, tz = "+08:00") {
  if (typeof input === "string" && /^\d{4}-\d{2}-\d{2}$/.test(input)) {
    return `${input}T00:00:00${tz}`;
  }
  const d = input instanceof Date ? input : new Date(input);
  const m = tz.match(/^([+-])(\d{2}):(\d{2})$/);
  const offMin = m ? (m[1] === "-" ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3])) : 0;
  const shifted = new Date(d.getTime() + offMin * 6e4);
  return `${shifted.getUTCFullYear()}-${pad(shifted.getUTCMonth() + 1)}-${pad(shifted.getUTCDate())}T${pad(shifted.getUTCHours())}:${pad(shifted.getUTCMinutes())}:${pad(shifted.getUTCSeconds())}${tz}`;
}

// src/index.ts
var VikunjaClient = class _VikunjaClient {
  /** Low-level HTTP transport — use for raw requests or custom endpoints. */
  http;
  _resources;
  constructor(options) {
    if (!options.baseUrl) {
      throw new Error(
        "VikunjaClient: baseUrl is required, e.g. https://vikunja.example.com/api/v1"
      );
    }
    if (options.envFile) loadEnv(options.envFile);
    const { envFile: _envFile, ...httpOptions } = options;
    this.http = new HttpClient(httpOptions);
    this._resources = createResources(this.http);
  }
  /** All API resource groups, typed. */
  get resources() {
    return this._resources;
  }
  get admin() {
    return this._resources.admin;
  }
  get apiTokens() {
    return this._resources.apiTokens;
  }
  get taskAssignees() {
    return this._resources.taskAssignees;
  }
  get auth() {
    return this._resources.auth;
  }
  get savedFilters() {
    return this._resources.savedFilters;
  }
  get labels() {
    return this._resources.labels;
  }
  get migration() {
    return this._resources.migration;
  }
  get projects() {
    return this._resources.projects;
  }
  get sharing() {
    return this._resources.sharing;
  }
  get subscriptions() {
    return this._resources.subscriptions;
  }
  get tasks() {
    return this._resources.tasks;
  }
  get teams() {
    return this._resources.teams;
  }
  get testing() {
    return this._resources.testing;
  }
  get users() {
    return this._resources.users;
  }
  get webhooks() {
    return this._resources.webhooks;
  }
  get service() {
    return this._resources.service;
  }
  /**
   * Create a client from environment variables:
   * `VIKUNJA_BASE_URL` and optionally `VIKUNJA_API_TOKEN`.
   */
  static fromEnv(env = process.env) {
    loadEnv();
    const e = env === process.env ? process.env : { ...process.env, ...env };
    if (!e.VIKUNJA_BASE_URL) {
      throw new Error("VikunjaClient.fromEnv: VIKUNJA_BASE_URL is not configured");
    }
    return new _VikunjaClient({
      baseUrl: e.VIKUNJA_BASE_URL,
      token: e.VIKUNJA_API_TOKEN
    });
  }
  /** Login with username/password and return an authenticated client. */
  static async login({
    baseUrl,
    username,
    password,
    totpCode,
    ...rest
  }) {
    if (!baseUrl) {
      throw new Error("VikunjaClient.login: baseUrl is required");
    }
    const http = new HttpClient({ baseUrl, ...rest });
    const { data } = await http.request("/login", {
      method: "POST",
      body: { username, password, totp_token: totpCode }
    });
    if (!data.token) {
      throw new VikunjaError(
        401,
        void 0,
        "Login response did not contain a token"
      );
    }
    return new _VikunjaClient({ baseUrl, token: data.token, ...rest });
  }
  /** Raw request passthrough for endpoints not (yet) covered by generated resources. */
  request(path2, init, options) {
    return this.http.request(path2, init, options);
  }
};
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  HttpClient,
  VikunjaClient,
  VikunjaError,
  cleanHtml,
  loadEnv,
  toVikunjaIso
});
