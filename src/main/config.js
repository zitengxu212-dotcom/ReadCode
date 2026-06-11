const path = require('path');
const fs = require('fs');

const CONFIG_FILENAME = 'config.json';

/**
 * Lazily get Electron app — avoids module init order issues.
 */
function getApp() {
  const { app } = require('electron');
  return app;
}

/**
 * Get the full path to config.json in Electron's userData directory.
 */
function getConfigPath() {
  const userDataPath = getApp().getPath('userData');
  return path.join(userDataPath, CONFIG_FILENAME);
}

/**
 * Load user configuration, merged with defaults.
 * Priority: env vars > config file > defaults
 */
function load() {
  const defaults = {
    provider: 'openai',
    apiKey: '',
    baseUrl: '',
    model: '',
    models: {
      openai: 'gpt-4o-mini',
      claude: 'claude-haiku-4-5-20251001',
      ollama: 'qwen2.5:7b'
    }
  };

  // Check environment variables
  const envApiKey = process.env.OPENAI_API_KEY || process.env.ANTHROPIC_API_KEY || '';
  const envBaseUrl = process.env.OPENAI_BASE_URL || '';
  const envModel = process.env.OPENAI_MODEL || '';

  let fileConfig = {};
  try {
    const configPath = getConfigPath();
    if (fs.existsSync(configPath)) {
      fileConfig = JSON.parse(fs.readFileSync(configPath, 'utf-8'));
    }
  } catch (e) {
    console.log('[Config] Failed to load config file:', e.message);
  }

  const merged = { ...defaults, ...fileConfig };

  // Env vars take highest priority
  if (envApiKey) merged.apiKey = envApiKey;
  if (envBaseUrl) merged.baseUrl = envBaseUrl;
  if (envModel) merged.model = envModel;

  return merged;
}

/**
 * Save partial config updates (merged with existing).
 */
function save(updates) {
  const configPath = getConfigPath();
  const current = load();

  // Merge updates, stripping runtime-only fields
  const { models, ...currentStripped } = current;
  const merged = { ...currentStripped, ...updates };

  try {
    const dir = path.dirname(configPath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    fs.writeFileSync(configPath, JSON.stringify(merged, null, 2), 'utf-8');
    console.log('[Config] Saved:', configPath);
    return { ...current, ...merged };
  } catch (e) {
    console.log('[Config] Failed to save config:', e.message);
    return current;
  }
}

/**
 * Check if AI is configured (has an API key or is using Ollama).
 */
function isConfigured() {
  const cfg = load();
  if (cfg.provider === 'ollama') return true;
  return !!cfg.apiKey;
}

module.exports = { load, save, isConfigured };
