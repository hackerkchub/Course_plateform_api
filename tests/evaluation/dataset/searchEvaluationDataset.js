/**
 * Search Quality Evaluation Dataset
 * Phase 4.4: Search Quality Evaluation & Ranking Optimization
 * 
 * Comprehensive, reproducible evaluation benchmark queries across 8 distinct categories.
 * Each case defines target relevant course IDs, expected ranking order, and validation notes.
 */

export const EVALUATION_DATASET_VERSION = 'v1.0.0';

export const SEARCH_EVALUATION_DATASET = Object.freeze([
  // =========================================================================
  // 1. Exact Search Cases (Course title, category, subcategory, tag)
  // =========================================================================
  {
    id: 'exact_title_01',
    query: 'MERN Stack Development',
    category: 'exact',
    expectedRelevantIds: [1, 2],
    expectedRank1Id: 1,
    notes: 'Exact title match to course #1 (score 100), course #2 is relevant secondary full stack.',
  },
  {
    id: 'exact_title_02',
    query: 'React.js Frontend Development',
    category: 'exact',
    expectedRelevantIds: [3],
    expectedRank1Id: 3,
    notes: 'Exact title match for course #3 with score 100.',
  },
  {
    id: 'exact_title_03',
    query: 'Core Java Programming Mastery',
    category: 'exact',
    expectedRelevantIds: [6, 20],
    expectedRank1Id: 6,
    notes: 'Exact title match for course #6, course #20 is secondary Java.',
  },
  {
    id: 'exact_category_01',
    query: 'Cloud Computing',
    category: 'exact',
    expectedRelevantIds: [17, 18],
    notes: 'Exact category match for Cloud Computing courses #17 (AWS) and #18 (Kubernetes).',
  },
  {
    id: 'exact_subcategory_01',
    query: 'Full Stack',
    category: 'exact',
    expectedRelevantIds: [1, 2, 15, 21],
    notes: 'Exact subcategory match for Full Stack web development courses.',
  },
  {
    id: 'exact_tag_01',
    query: 'Docker',
    category: 'exact',
    expectedRelevantIds: [18, 17],
    notes: 'Exact tag match for container courses with Docker tag.',
  },

  // =========================================================================
  // 2. Prefix Search Cases
  // =========================================================================
  {
    id: 'prefix_title_01',
    query: 'Python for Data',
    category: 'prefix',
    expectedRelevantIds: [8],
    expectedRank1Id: 8,
    notes: 'Title prefix match for course #8 "Python for Data Science & Machine Learning".',
  },
  {
    id: 'prefix_title_02',
    query: 'Modern JavaSc',
    category: 'prefix',
    expectedRelevantIds: [7],
    expectedRank1Id: 7,
    notes: 'Title prefix match for course #7 "Modern JavaScript (ES6+) Complete Guide".',
  },
  {
    id: 'prefix_title_03',
    query: 'Cybersecurity Fund',
    category: 'prefix',
    expectedRelevantIds: [24],
    expectedRank1Id: 24,
    notes: 'Title prefix match for course #24 "Cybersecurity Fundamentals".',
  },
  {
    id: 'prefix_title_04',
    query: 'Flutter & Dart',
    category: 'prefix',
    expectedRelevantIds: [22],
    expectedRank1Id: 22,
    notes: 'Title prefix match for course #22 "Flutter & Dart Mobile App Development".',
  },

  // =========================================================================
  // 3. Phrase Search Cases
  // =========================================================================
  {
    id: 'phrase_title_01',
    query: 'Deep Learning & Neural Networks',
    category: 'phrase',
    expectedRelevantIds: [9, 10],
    expectedRank1Id: 9,
    notes: 'Phrase match in title of course #9, GenAI course #10 is secondary AI.',
  },
  {
    id: 'phrase_title_02',
    query: 'Data Structures & Algorithms',
    category: 'phrase',
    expectedRelevantIds: [20],
    expectedRank1Id: 20,
    notes: 'Phrase match for DSA course #20.',
  },
  {
    id: 'phrase_title_03',
    query: 'Backend Development',
    category: 'phrase',
    expectedRelevantIds: [5, 1, 6],
    expectedRank1Id: 5,
    notes: 'Phrase match in title of course #5 Node.js Backend Development.',
  },
  {
    id: 'phrase_title_04',
    query: 'Spring Boot Microservices',
    category: 'phrase',
    expectedRelevantIds: [25, 5],
    expectedRank1Id: 25,
    notes: 'Phrase match in title of course #25 Spring Boot Microservices.',
  },

  // =========================================================================
  // 4. Technology Alias Search Cases
  // =========================================================================
  {
    id: 'alias_nodejs_01',
    query: 'nodejs',
    category: 'alias',
    expectedRelevantIds: [5, 1, 2],
    notes: 'Alias "nodejs" should resolve to "node.js" matching #5 and #1.',
  },
  {
    id: 'alias_nodejs_02',
    query: 'node js',
    category: 'alias',
    expectedRelevantIds: [5, 1, 2],
    notes: 'Alias "node js" should resolve to canonical "node.js" matching #5 and #1.',
  },
  {
    id: 'alias_fullstack_01',
    query: 'fullstack',
    category: 'alias',
    expectedRelevantIds: [2, 1, 15, 21],
    notes: 'Alias "fullstack" expands to "full stack", matching title of #2 and subcategories.',
  },
  {
    id: 'alias_frontend_01',
    query: 'frontend',
    category: 'alias',
    expectedRelevantIds: [3, 7, 14, 16, 19],
    notes: 'Alias "frontend" matches "front end" and subcategory Frontend.',
  },
  {
    id: 'alias_backend_01',
    query: 'backend',
    category: 'alias',
    expectedRelevantIds: [5, 6, 11, 23, 25],
    notes: 'Alias "backend" matches "back end" and subcategory Backend.',
  },
  {
    id: 'alias_js_01',
    query: 'js',
    category: 'alias',
    expectedRelevantIds: [7, 3, 5, 14],
    notes: 'Alias "js" expands to "javascript" with word boundary matching.',
  },
  {
    id: 'alias_ts_01',
    query: 'ts',
    category: 'alias',
    expectedRelevantIds: [14],
    expectedRank1Id: 14,
    notes: 'Alias "ts" expands to "typescript" matching TypeScript course #14.',
  },
  {
    id: 'alias_reactjs_01',
    query: 'reactjs',
    category: 'alias',
    expectedRelevantIds: [3, 1, 2, 4, 15],
    notes: 'Alias "reactjs" maps to canonical "react" matching React courses.',
  },
  {
    id: 'alias_nextjs_01',
    query: 'nextjs',
    category: 'alias',
    expectedRelevantIds: [15],
    expectedRank1Id: 15,
    notes: 'Alias "nextjs" maps to canonical "next.js" matching Next.js course #15.',
  },
  {
    id: 'alias_golang_01',
    query: 'golang',
    category: 'alias',
    expectedRelevantIds: [11],
    expectedRank1Id: 11,
    notes: 'Alias "golang" maps to canonical "go" matching Go course #11.',
  },
  {
    id: 'alias_k8s_01',
    query: 'k8s',
    category: 'alias',
    expectedRelevantIds: [18, 17],
    notes: 'Alias "k8s" maps to canonical "kubernetes" matching #18 and #17.',
  },

  // =========================================================================
  // 5. Semantic Metadata Search Cases (Category, Subcategory, Tag)
  // =========================================================================
  {
    id: 'meta_category_01',
    query: 'Artificial Intelligence',
    category: 'semantic_metadata',
    expectedRelevantIds: [10, 9],
    notes: 'Matches category Artificial Intelligence, retrieving AI courses #10 and #9.',
  },
  {
    id: 'meta_category_02',
    query: 'Data Science',
    category: 'semantic_metadata',
    expectedRelevantIds: [8],
    expectedRank1Id: 8,
    notes: 'Matches category Data Science, retrieving course #8.',
  },
  {
    id: 'meta_subcategory_01',
    query: 'DevOps & CI/CD',
    category: 'semantic_metadata',
    expectedRelevantIds: [17, 18],
    notes: 'Matches subcategory DevOps & CI/CD, retrieving #17 and #18.',
  },
  {
    id: 'meta_subcategory_02',
    query: 'Machine Learning',
    category: 'semantic_metadata',
    expectedRelevantIds: [8],
    expectedRank1Id: 8,
    notes: 'Matches subcategory Machine Learning, retrieving course #8.',
  },
  {
    id: 'meta_tag_01',
    query: 'Kubernetes',
    category: 'semantic_metadata',
    expectedRelevantIds: [18, 17],
    notes: 'Matches tag Kubernetes, retrieving container courses.',
  },
  {
    id: 'meta_tag_02',
    query: 'Terraform',
    category: 'semantic_metadata',
    expectedRelevantIds: [17],
    expectedRank1Id: 17,
    notes: 'Matches tag Terraform, retrieving AWS DevOps course #17.',
  },

  // =========================================================================
  // 6. Multi-Token Search Cases
  // =========================================================================
  {
    id: 'multi_token_01',
    query: 'Full Stack React Node',
    category: 'multi_token',
    expectedRelevantIds: [26],
    expectedRank1Id: 26,
    notes: 'Multi-token combination in title of course #26 "Full Stack React & Node.js Development".',
  },
  {
    id: 'multi_token_02',
    query: 'Development MERN Stack',
    category: 'multi_token',
    expectedRelevantIds: [1, 2],
    notes: 'Reordered tokens of "MERN Stack Development", should retrieve #1 and #2.',
  },
  {
    id: 'multi_token_03',
    query: 'Python Machine Learning',
    category: 'multi_token',
    expectedRelevantIds: [8, 9, 10],
    expectedRank1Id: 8,
    notes: 'Tokens matching both title and tags of course #8.',
  },
  {
    id: 'multi_token_04',
    query: 'AWS Cloud DevOps',
    category: 'multi_token',
    expectedRelevantIds: [17, 18],
    expectedRank1Id: 17,
    notes: 'Multi-token query matching course #17 DevOps with AWS.',
  },

  // =========================================================================
  // 7. Boundary and Ambiguity Protection Cases
  // =========================================================================
  {
    id: 'boundary_java_01',
    query: 'Java',
    category: 'boundary',
    expectedRelevantIds: [6, 20, 25],
    notes: 'CRITICAL: "Java" must match Core Java (#6), DSA in Java (#20), and Spring Boot (#25), but MUST NOT match Modern JavaScript (#7).',
  },
  {
    id: 'boundary_ai_01',
    query: 'AI',
    category: 'boundary',
    expectedRelevantIds: [10, 9],
    notes: 'CRITICAL: "AI" must match AI courses (#10, #9) but MUST NOT match Tailwind CSS (#19) or domain names.',
  },
  {
    id: 'boundary_go_01',
    query: 'Go',
    category: 'boundary',
    expectedRelevantIds: [11],
    expectedRank1Id: 11,
    notes: 'CRITICAL: "Go" must match Go Bootcamp (#11) but MUST NOT match Algorithms (#20) or Django (#21).',
  },
  {
    id: 'boundary_c_01',
    query: 'C',
    category: 'boundary',
    expectedRelevantIds: [12],
    expectedRank1Id: 12,
    notes: 'CRITICAL: Single-character "C" must match C Fundamentals (#12) but MUST NOT match CSS (#19), Cloud (#17), or C++ (#13).',
  },
  {
    id: 'boundary_react_native_01',
    query: 'React Native',
    category: 'boundary',
    expectedRelevantIds: [4, 3],
    expectedRank1Id: 4,
    notes: 'CRITICAL: Searching "React Native" must rank React Native Mobile (#4) ABOVE React.js Web (#3).',
  },

  // =========================================================================
  // 8. Zero-Result Cases
  // =========================================================================
  {
    id: 'zero_result_01',
    query: 'Quantum Fortran Blockchain 1970',
    category: 'zero_result',
    expectedRelevantIds: [],
    notes: 'Nonexistent course combination; must produce exactly 0 results.',
  },
  {
    id: 'zero_result_02',
    query: 'XyZ123NonExistentTech',
    category: 'zero_result',
    expectedRelevantIds: [],
    notes: 'Invalid gibberish technology query; must produce 0 results.',
  },
  {
    id: 'zero_result_03',
    query: 'Italian Pizza Baking Recipes',
    category: 'zero_result',
    expectedRelevantIds: [],
    notes: 'Completely unrelated culinary query; must produce 0 results.',
  },
  {
    id: 'zero_result_04',
    query: 'Cobol Mainframe Assembly 1960',
    category: 'zero_result',
    expectedRelevantIds: [],
    notes: 'Historical legacy language query not in catalog; must return 0 results.',
  },
]);

export default SEARCH_EVALUATION_DATASET;
