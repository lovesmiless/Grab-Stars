import categoriesJson from '../../config/categories.json'

export const CATEGORIES = categoriesJson
export const CATEGORY_BY_ID = Object.fromEntries(CATEGORIES.map((category) => [category.id, category]))
export const CATEGORY_LABELS = Object.fromEntries(CATEGORIES.map((category) => [category.id, category.label]))
export const CATEGORY_IDS = CATEGORIES.map((category) => category.id)

export const CATEGORY_GROUPS = CATEGORIES.reduce((groups, category) => {
  const group = groups.find((entry) => entry.name === category.group)
  if (group) group.categories.push(category)
  else groups.push({ name: category.group, categories: [category] })
  return groups
}, [])

export function categoryMeta(id) {
  return (
    CATEGORY_BY_ID[id] || {
      id: id || 'unknown',
      label: id || '未分类',
      group: '其他',
      color: '#8ca096',
    }
  )
}
