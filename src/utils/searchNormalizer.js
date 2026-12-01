/**
 * Search Normalizer Utility
 * 
 * Provides pure query normalization, token extraction, canonical technical
 * alias resolution, and word-boundary term classification for search queries.
 */

/**
 * Current active search ranking algorithm version.
 * Enables future A/B testing, algorithm comparison, and telemetry attribution.
 */
export const SEARCH_ALGORITHM_VERSION = 'v1.4.0';

/**
 * Centralized, audited canonical tech aliases.
 * Maps non-canonical or common developer abbreviations to their canonical equivalents.
 */
export const CANONICAL_ALIASES = Object.freeze({
  'nodejs': 'node.js',
  'node js': 'node.js',
  'fullstack': 'full stack',
  'frontend': 'front end',
  'backend': 'back end',
  'golang': 'go',
  'k8s': 'kubernetes',
  'js': 'javascript',
  'ts': 'typescript',
  'py': 'python',
  'reactjs': 'react',
  'nextjs': 'next.js',
  'vuejs': 'vue',
});

/**
 * Bidirectional / synonym expansions for equivalent tech terminology.
 */
export const TECH_SYNONYMS = Object.freeze({
  'node.js': ['nodejs', 'node js'],
  'nodejs': ['node.js', 'node js'],
  'node js': ['node.js', 'nodejs'],
  'full stack': ['fullstack'],
  'fullstack': ['full stack'],
  'front end': ['frontend'],
  'frontend': ['front end'],
  'back end': ['backend'],
  'backend': ['back end'],
  'go': ['golang'],
  'golang': ['go'],
  'kubernetes': ['k8s'],
  'k8s': ['kubernetes'],
  'javascript': ['js'],
  'js': ['javascript'],
  'typescript': ['ts'],
  'ts': ['typescript'],
  'python': ['py'],
  'py': ['python'],
  'react': ['reactjs'],
  'reactjs': ['react'],
  'next.js': ['nextjs'],
  'nextjs': ['next.js'],
  'vue': ['vuejs'],
  'vuejs': ['vue'],
});

/**
 * Technical terms and languages that require word-boundary matching
 * to prevent substring collisions (e.g. Java in JavaScript, AI in Tailwind, Go in Algorithms).
 */
export const WORD_BOUNDARY_TERMS = Object.freeze(new Set([
  'c',
  'r',
  'go',
  'ai',
  'java',
  'js',
  'ts',
  'py',
]));

/**
 * Normalizes a raw search query string into structured metadata.
 * 
 * @param {string} input - Raw query string from user
 * @returns {object} Normalized query metadata
 */
export function normalizeSearchQuery(input) {
  if (typeof input !== 'string') {
    return {
      rawQuery: '',
      normalizedQuery: '',
      canonicalQuery: '',
      aliasApplied: false,
      synonyms: [],
      tokens: [],
      isSingleChar: false,
      isShortQuery: false,
      requiresWordBoundary: false,
      slugTerm: '',
    };
  }

  // 1. Trim leading and trailing whitespace
  const trimmed = input.trim();

  // 2. Collapse consecutive whitespace characters to a single space
  const collapsed = trimmed.replace(/\s+/g, ' ');

  // 3. Lowercase normalized form
  const normalizedQuery = collapsed.toLowerCase();

  if (!normalizedQuery) {
    return {
      rawQuery: input,
      normalizedQuery: '',
      canonicalQuery: '',
      aliasApplied: false,
      synonyms: [],
      tokens: [],
      isSingleChar: false,
      isShortQuery: false,
      requiresWordBoundary: false,
      slugTerm: '',
    };
  }

  // 4. Canonical alias check
  let canonicalQuery = normalizedQuery;
  let aliasApplied = false;

  if (CANONICAL_ALIASES[normalizedQuery]) {
    canonicalQuery = CANONICAL_ALIASES[normalizedQuery];
    aliasApplied = true;
  }

  // 5. Synonyms resolution
  const synonyms = TECH_SYNONYMS[normalizedQuery]
    || (aliasApplied && TECH_SYNONYMS[canonicalQuery])
    || [];

  // 6. Token extraction & deduplication
  // Preserve semantic symbols (+, #, .)
  const baseTokens = canonicalQuery.split(/\s+/).filter(Boolean);
  const normTokens = normalizedQuery.split(/\s+/).filter(Boolean);
  const tokens = [...new Set([...baseTokens, ...normTokens])];

  // 7. Length classification & boundary protection checks
  const queryLength = normalizedQuery.length;
  const isSingleChar = queryLength === 1;
  const isShortQuery = queryLength <= 2;
  const requiresWordBoundary = isShortQuery
    || WORD_BOUNDARY_TERMS.has(normalizedQuery)
    || WORD_BOUNDARY_TERMS.has(canonicalQuery);

  // 8. Kebab-case slug term
  const slugTerm = canonicalQuery.replace(/[^a-z0-9+#.]+/g, '-').replace(/^-+|-+$/g, '');

  return {
    rawQuery: input,
    normalizedQuery,
    canonicalQuery,
    aliasApplied,
    synonyms,
    tokens,
    isSingleChar,
    isShortQuery,
    requiresWordBoundary,
    slugTerm,
  };
}

export default {
  CANONICAL_ALIASES,
  TECH_SYNONYMS,
  WORD_BOUNDARY_TERMS,
  normalizeSearchQuery,
};
