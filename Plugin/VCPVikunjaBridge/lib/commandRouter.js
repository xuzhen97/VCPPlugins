const { buildTaskListQuery } = require('./taskQueryBuilder');
const { resolveProjectByName, resolveLabelsByNames } = require('./resolvers');
const { successResult, failureResult } = require('./responseNormalizer');

const ALLOWED_COMMANDS = new Set([
  'listTasks',
  'listLabels',
  'listProjects',
  'createTask',
  'createLabel',
  'createProject',
]);

const SUPPORTED_COMMANDS = Object.freeze([...ALLOWED_COMMANDS]);

const COMMAND_ALIASES = Object.freeze({
  list_tasks: 'listTasks',
  list_labels: 'listLabels',
  list_projects: 'listProjects',
  create_task: 'createTask',
  create_label: 'createLabel',
  create_project: 'createProject',
});

function normalizeCommand(command) {
  if (typeof command !== 'string') {
    return '';
  }

  const trimmed = command.trim();
  if (!trimmed) {
    return '';
  }

  if (ALLOWED_COMMANDS.has(trimmed)) {
    return trimmed;
  }

  return COMMAND_ALIASES[trimmed] || '';
}

function toArray(value) {
  if (value == null) {
    return [];
  }
  return Array.isArray(value) ? value : [value];
}

function mapError(command, error) {
  return failureResult(
    command,
    error.code || 'unexpected_response',
    error.message,
    error.details,
  );
}

function createCommandRouter({ client }) {
  return {
    async handle(params = {}) {
      const inputCommand = typeof params.command === 'string' ? params.command : '';
      const command = normalizeCommand(inputCommand);
      if (!command) {
        return failureResult(command, 'invalid_input', `Unknown command: ${command}`);
      }

      try {
        switch (command) {
          case 'listTasks':
            return await handleListTasks(client, params);
          case 'listLabels':
            return await handleListLabels(client, params);
          case 'listProjects':
            return await handleListProjects(client, params);
          case 'createTask':
            return await handleCreateTask(client, params);
          case 'createLabel':
            return await handleCreateLabel(client, params);
          case 'createProject':
            return await handleCreateProject(client, params);
          default:
            return failureResult(command, 'invalid_input', `Unknown command: ${command}`);
        }
      } catch (error) {
        return mapError(command, error);
      }
    },
  };
}

async function handleListTasks(client, params) {
  const resolvedProject = params.project_name
    ? await resolveProjectByName(client, params.project_name)
    : null;
  const resolvedLabels = params.label_names?.length
    ? await resolveLabelsByNames(client, toArray(params.label_names))
    : [];

  const input = {
    ...params,
    project_id: params.project_id || resolvedProject?.id,
  };
  const { query, appliedFilter } = buildTaskListQuery(input);
  const items = await client.get('/tasks', { query });

  return successResult('listTasks', {
    input: params,
    resolved_project: resolvedProject,
    resolved_labels: resolvedLabels,
    applied_filter: appliedFilter,
    items,
    pagination: null,
    raw: items,
  });
}

async function handleListLabels(client, params) {
  const query = {
    page: params.page,
    per_page: params.per_page,
    s: params.query,
  };
  const items = await client.get('/labels', { query });
  return successResult('listLabels', {
    input: params,
    items,
    pagination: null,
    raw: items,
  });
}

async function handleListProjects(client, params) {
  const query = {
    page: params.page,
    per_page: params.per_page,
    s: params.query,
    is_archived: params.is_archived,
    expand: params.expand,
  };
  const items = await client.get('/projects', { query });
  return successResult('listProjects', {
    input: params,
    items,
    pagination: null,
    raw: items,
  });
}

async function handleCreateTask(client, params) {
  const resolvedProject = params.project_name
    ? await resolveProjectByName(client, params.project_name)
    : params.project_id
      ? { id: params.project_id }
      : null;

  if (!resolvedProject?.id) {
    throw Object.assign(new Error('project is required.'), { code: 'invalid_input' });
  }

  const resolvedLabels = params.label_names?.length
    ? await resolveLabelsByNames(client, toArray(params.label_names))
    : [];

  const body = {
    title: params.title,
    description: params.description,
    priority: params.priority,
    done: params.done,
    due_date: params.due_date,
    start_date: params.start_date,
    end_date: params.end_date,
    percent_done: params.percent_done,
    hex_color: params.hex_color,
    repeat_after: params.repeat_after,
    parent_task_id: params.parent_task_id,
    bucket_id: params.bucket_id,
    assignees: params.assignees,
  };

  const createdTask = await client.put(`/projects/${resolvedProject.id}/tasks`, { body });

  if (resolvedLabels.length > 0) {
    for (const label of resolvedLabels) {
      await client.put(`/tasks/${createdTask.id}/labels`, {
        body: { label_id: label.id },
      });
    }
  }

  return successResult('createTask', {
    input: params,
    resolved_project: resolvedProject,
    resolved_labels: resolvedLabels,
    item: createdTask,
    created_task: createdTask,
    raw: createdTask,
  });
}

async function handleCreateLabel(client, params) {
  const item = await client.put('/labels', {
    body: {
      title: params.title,
      description: params.description,
      hex_color: params.hex_color,
    },
  });

  return successResult('createLabel', {
    input: params,
    item,
    raw: item,
  });
}

async function handleCreateProject(client, params) {
  const item = await client.put('/projects', {
    body: {
      title: params.title,
      description: params.description,
      hex_color: params.hex_color,
      is_favorite: params.is_favorite,
      parent_project_id: params.parent_project_id,
    },
  });

  return successResult('createProject', {
    input: params,
    item,
    raw: item,
  });
}

module.exports = {
  createCommandRouter,
  ALLOWED_COMMANDS,
  SUPPORTED_COMMANDS,
  normalizeCommand,
};