const fs = require('node:fs');
const path = require('node:path');
const { createCommandRouter, normalizeCommand, SUPPORTED_COMMANDS } = require('./lib/commandRouter');
const { createVikunjaClient } = require('./lib/vikunjaClient');
const { failureResult } = require('./lib/responseNormalizer');

const PLUGIN_NAME = 'VCPVikunjaBridge';

const state = {
  config: {},
  client: null,
  router: null,
  initialized: false,
  initError: null,
  initAt: null,
};

function formatInitError(error) {
  if (!error) {
    return 'Unknown initialization error.';
  }
  return error.message || String(error);
}

function redactBaseUrl(baseUrl) {
  if (typeof baseUrl !== 'string' || baseUrl.trim() === '') {
    return '(missing)';
  }

  try {
    const url = new URL(baseUrl);
    return `${url.protocol}//${url.host}${url.pathname.replace(/\/+$/, '')}`;
  } catch {
    return baseUrl;
  }
}

function classifyInitFailure(message) {
  if (/VIKUNJA_BASE_URL|VIKUNJA_API_TOKEN/i.test(message)) {
    return 'config_missing';
  }
  if (/401|auth/i.test(message)) {
    return 'auth_failed';
  }
  if (/fetch failed|network|ECONNREFUSED|ENOTFOUND|ETIMEDOUT/i.test(message)) {
    return 'network_failed';
  }
  return 'initialization_failed';
}

function getInitFailureResult(command) {
  return failureResult(
    command,
    'plugin_not_initialized',
    `${PLUGIN_NAME} is not initialized.`,
    state.initError || '',
  );
}

function parseSimpleEnv(content) {
  const env = {};
  for (const rawLine of String(content).split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) {
      continue;
    }

    const index = line.indexOf('=');
    if (index <= 0) {
      continue;
    }

    const key = line.slice(0, index).trim();
    let value = line.slice(index + 1).trim();

    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }

    env[key] = value;
  }
  return env;
}

function readPluginLocalEnvConfig() {
  const envPath = path.join(__dirname, 'config.env');
  if (!fs.existsSync(envPath)) {
    return {};
  }

  try {
    return parseSimpleEnv(fs.readFileSync(envPath, 'utf8'));
  } catch (error) {
    console.error(`[${PLUGIN_NAME}] Failed to parse local config.env: ${error.message}`);
    return {};
  }
}

function buildEffectiveConfig(config = {}) {
  const injectedConfig = config && typeof config === 'object' ? config : {};
  const localEnvConfig = readPluginLocalEnvConfig();

  return {
    ...localEnvConfig,
    VIKUNJA_BASE_URL: injectedConfig.VIKUNJA_BASE_URL || process.env.VIKUNJA_BASE_URL || localEnvConfig.VIKUNJA_BASE_URL,
    VIKUNJA_API_TOKEN: injectedConfig.VIKUNJA_API_TOKEN || process.env.VIKUNJA_API_TOKEN || localEnvConfig.VIKUNJA_API_TOKEN,
    ...injectedConfig,
  };
}

async function initialize(config = {}) {
  state.config = buildEffectiveConfig(config);
  state.client = null;
  state.router = null;
  state.initialized = false;
  state.initError = null;
  state.initAt = null;

  try {
    state.client = createVikunjaClient(state.config);
    state.router = createCommandRouter({
      config: state.config,
      client: state.client,
    });
    state.initialized = true;
    state.initError = null;
    state.initAt = new Date().toISOString();

    console.log(
      `[${PLUGIN_NAME}] Initialized successfully. baseURL=${redactBaseUrl(state.config.VIKUNJA_BASE_URL)} initAt=${state.initAt}`,
    );
  } catch (error) {
    const message = formatInitError(error);
    state.initialized = false;
    state.initError = message;
    state.initAt = null;
    state.client = null;
    state.router = null;

    console.error(
      `[${PLUGIN_NAME}] Initialization failed. reason=${classifyInitFailure(message)} message=${message}`,
    );
  }
}

async function processToolCall(params = {}) {
  const rawCommand = typeof params.command === 'string' ? params.command.trim() : '';
  if (!rawCommand) {
    return failureResult(
      rawCommand,
      'invalid_input',
      'Missing required command parameter.',
      {
        supported_commands: [...SUPPORTED_COMMANDS],
      },
    );
  }

  if (!state.initialized || !state.router) {
    return getInitFailureResult(rawCommand);
  }

  const normalizedCommand = normalizeCommand(rawCommand);
  if (!normalizedCommand) {
    return failureResult(
      rawCommand,
      'unsupported_command',
      `Unsupported command \"${rawCommand}\". Supported commands: ${SUPPORTED_COMMANDS.join(', ')}`,
      {
        supported_commands: [...SUPPORTED_COMMANDS],
      },
    );
  }

  try {
    return await state.router.handle({
      ...params,
      command: normalizedCommand,
      original_command: rawCommand,
    });
  } catch (error) {
    const message = error?.message || String(error);
    console.error(
      `[${PLUGIN_NAME}] Runtime error while handling command=${normalizedCommand}. message=${message}`,
    );
    if (error?.stack) {
      const firstLines = String(error.stack).split('\n').slice(0, 4).join(' | ');
      console.error(`[${PLUGIN_NAME}] Runtime trace command=${normalizedCommand} trace=${firstLines}`);
    }

    return failureResult(
      normalizedCommand,
      'plugin_runtime_error',
      message,
      {
        original_command: rawCommand,
      },
    );
  }
}

async function shutdown() {
  state.config = {};
  state.client = null;
  state.router = null;
  state.initialized = false;
  state.initError = null;
  state.initAt = null;
}

module.exports = {
  initialize,
  processToolCall,
  shutdown,
};