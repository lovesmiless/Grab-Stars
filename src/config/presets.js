import { CATEGORY_IDS } from '../lib/categories'

const DEFAULT_BLOCKLIST = ['interview', 'leetcode', 'roadmap', 'cheatsheet', 'awesome-']
const AI_CATEGORIES = ['llm_agent', 'rag_vector', 'multimodal_diffusion', 'inference_mlops']

function categoryPreferences(enabledIds, weights = {}) {
  const enabled = new Set(enabledIds)
  return CATEGORY_IDS.map((id) => ({
    id,
    enabled: enabled.has(id),
    weight: weights[id] ?? 1,
  }))
}

/**
 * Presets contain overrides on top of the immutable bundled defaults. Editable
 * metadata is kept separate so the settings page can render each template. The
 * live config/scraper.json is deliberately never bundled: it is overwritten by
 * the settings page and must not change what "default" means after a rebuild.
 */
export const PRESETS = [
  {
    id: 'fullstack',
    name: '全栈开发者默认',
    tagline: '均衡覆盖主流语言与全部 18 个领域，按 Stars 总量排序。',
    icon: 'layers',
    accent: '#2dd4bf',
    fetch: {},
    storage: {},
  },
  {
    id: 'ai',
    name: 'AI 专项监控',
    tagline: '只看 AI 四大方向，以周新增 Star 为排序主维度，并提高 Agent / RAG 权重。',
    icon: 'brain',
    accent: '#b8f24a',
    fetch: {
      rank_by: 'trending_stars',
      trending_period: 'week',
      global_limit: 30,
      per_language_limit: 10,
      per_category_limit: 10,
      max_candidates: 600,
      max_pages: 6,
      created_within_days: 0,
      pushed_within_days: 180,
      language_mode: 'all',
      languages: [],
      categories: categoryPreferences(AI_CATEGORIES, {
        llm_agent: 1.25,
        rag_vector: 1.15,
        multimodal_diffusion: 1.1,
        inference_mlops: 1.05,
      }),
      include_forks: false,
      include_archived: false,
      include_awesome: false,
      include_templates: false,
      min_stars: 300,
      min_forks: 20,
      min_today_stars: 20,
      require_description: true,
      keyword_blocklist: [...DEFAULT_BLOCKLIST, 'tutorial', 'course', 'survey', 'paper list'],
      keyword_blocklist_regex: [],
      keyword_allowlist: [],
      keyword_boost: ['agent', 'rag', 'mcp', 'inference', 'multimodal'],
      keyword_boost_weight: 12,
    },
    storage: {},
  },
  {
    id: 'strict',
    name: '严格去噪精简',
    tagline: '高 Star / Fork 门槛、近期活跃要求与更严格的教程和书单过滤，每天只看少量精品。',
    icon: 'filter',
    accent: '#fb923c',
    fetch: {
      rank_by: 'stars',
      trending_period: 'day',
      global_limit: 20,
      per_language_limit: 5,
      per_category_limit: 5,
      max_candidates: 800,
      max_pages: 8,
      created_within_days: 0,
      pushed_within_days: 90,
      language_mode: 'all',
      languages: [],
      categories: categoryPreferences(CATEGORY_IDS),
      include_forks: false,
      include_archived: false,
      include_awesome: false,
      include_templates: false,
      min_stars: 5000,
      min_forks: 300,
      min_today_stars: 20,
      require_description: true,
      keyword_blocklist: [
        ...DEFAULT_BLOCKLIST, 'tutorial', 'course', 'template', 'boilerplate', 'demo',
        'example', 'curated list', 'papers', 'free books',
      ],
      keyword_blocklist_regex: ['\\b(awesome|course|tutorial|books?)\\b'],
      keyword_allowlist: [],
      keyword_boost: [],
      keyword_boost_weight: 0,
    },
    storage: {},
  },
]

export const PRESET_BY_ID = Object.fromEntries(PRESETS.map((preset) => [preset.id, preset]))
