/**
 * Lightweight argument parser for the OpenCode companion CLI.
 */

/**
 * Split a single raw argument string into tokens, respecting quoted segments.
 */
export function splitRawArgumentString(raw) {
  const tokens = [];
  let current = "";
  let inQuote = null;

  for (const ch of raw) {
    if (inQuote) {
      if (ch === inQuote) {
        inQuote = null;
      } else {
        current += ch;
      }
    } else if (ch === '"' || ch === "'") {
      inQuote = ch;
    } else if (ch === " " || ch === "\t") {
      if (current) {
        tokens.push(current);
        current = "";
      }
    } else {
      current += ch;
    }
  }

  if (current) {
    tokens.push(current);
  }

  return tokens;
}

/**
 * Parse an array of argument tokens into { options, positionals }.
 *
 * @param {string[]} argv
 * @param {object} config
 * @param {string[]} [config.valueOptions] - flags that consume the next token as a value
 * @param {string[]} [config.booleanOptions] - flags that are boolean (no value)
 * @param {Record<string,string>} [config.aliasMap] - single-char aliases
 */
export function parseArgs(argv, config = {}) {
  const valueSet = new Set(config.valueOptions ?? []);
  const booleanSet = new Set(config.booleanOptions ?? []);
  const aliasMap = config.aliasMap ?? {};

  const options = {};
  const positionals = [];

  let i = 0;
  while (i < argv.length) {
    const arg = argv[i];

    if (arg === "--") {
      positionals.push(...argv.slice(i + 1));
      break;
    }

    if (arg.startsWith("--")) {
      const key = arg.slice(2);
      if (valueSet.has(key)) {
        const next = argv[++i];
        if (next === undefined || next.startsWith("-")) {
          throw new Error(`Option --${key} requires a value.`);
        }
        options[key] = next;
      } else {
        options[key] = true;
      }
    } else if (arg.startsWith("-") && arg.length === 2) {
      const alias = arg.slice(1);
      const resolved = aliasMap[alias] ?? alias;
      if (valueSet.has(resolved)) {
        const next = argv[++i];
        if (next === undefined || next.startsWith("-")) {
          throw new Error(`Option -${alias} (--${resolved}) requires a value.`);
        }
        options[resolved] = next;
      } else {
        options[resolved] = true;
      }
    } else {
      positionals.push(arg);
    }

    i++;
  }

  return { options, positionals };
}
