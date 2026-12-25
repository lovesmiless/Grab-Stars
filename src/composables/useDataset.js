import { computed, onMounted, ref } from 'vue'
import { DatasetClient } from '../lib/data'
import { formatMonthLabel, normalizePeriod } from '../lib/format'

export function useDataset(client = new DatasetClient()) {
  const manifest = ref(null)
  const selectedDate = ref('')
  const pendingDate = ref('')
  const version = ref(0)
  const loading = ref(true)
  const monthLoading = ref(false)
  const error = ref(null)
  const monthError = ref(null)
  const failedDate = ref('')
  let initPromise = null

  const allDates = computed(() => manifest.value?.available_dates || [])
  const months = computed(() => manifest.value?.available_months || [])
  const selectedMonth = computed(() => selectedDate.value.slice(0, 7))
  const selectedIndex = computed(() => allDates.value.indexOf(selectedDate.value))
  const previousDate = computed(() => (
    selectedIndex.value > 0 ? allDates.value[selectedIndex.value - 1] : null
  ))
  const nextDate = computed(() => (
    selectedIndex.value >= 0 && selectedIndex.value < allDates.value.length - 1
      ? allDates.value[selectedIndex.value + 1]
      : null
  ))
  const selectedProjects = computed(() => {
    // Reading the version invalidates this computed after a month enters the cache.
    void version.value
    return client.peekDate(selectedDate.value) || []
  })
  const period = computed(() => normalizePeriod(manifest.value?.ranking?.trending_period))
  const rankBy = computed(() => manifest.value?.ranking?.rank_by || 'stars')
  const dateGroups = computed(() => (
    months.value
      .map((month) => ({
        month,
        label: formatMonthLabel(month),
        dates: [...(manifest.value?.months?.[month]?.dates || [])].reverse(),
      }))
      .filter((group) => group.dates.length)
  ))
  const hasData = computed(() => allDates.value.length > 0)

  async function initialize() {
    if (initPromise) return initPromise
    initPromise = (async () => {
      loading.value = true
      error.value = null
      monthError.value = null
      failedDate.value = ''
      try {
        const loaded = await client.loadManifest()
        manifest.value = loaded
        const dates = loaded.available_dates
        if (!dates.length) {
          selectedDate.value = ''
          return
        }
        const preferred = dates.includes(loaded.latest?.date) ? loaded.latest.date : dates.at(-1)
        selectedDate.value = preferred
        await client.loadMonth(preferred.slice(0, 7))
        version.value = client.version
      } catch (cause) {
        error.value = cause?.message || '数据加载失败'
      } finally {
        loading.value = false
        initPromise = null
      }
    })()
    return initPromise
  }

  async function selectDate(date) {
    if (!allDates.value.includes(date)) return
    if (date === selectedDate.value && client.peekDate(date)) return
    const month = date.slice(0, 7)
    monthError.value = null
    failedDate.value = ''
    if (!client.peekMonth(month)) {
      pendingDate.value = date
      monthLoading.value = true
      try {
        await client.loadMonth(month)
        version.value = client.version
      } catch (cause) {
        failedDate.value = date
        monthError.value = cause?.message || `无法加载 ${month} 的数据`
        return
      } finally {
        monthLoading.value = false
        pendingDate.value = ''
      }
    } else {
      version.value = client.version
    }
    selectedDate.value = date
  }

  function retryFailedMonth() {
    if (failedDate.value) return selectDate(failedDate.value)
    return Promise.resolve()
  }

  function clearMonthError() {
    monthError.value = null
    failedDate.value = ''
  }

  onMounted(initialize)

  return {
    manifest,
    selectedDate,
    pendingDate,
    allDates,
    months,
    selectedMonth,
    selectedIndex,
    previousDate,
    nextDate,
    selectedProjects,
    dateGroups,
    period,
    rankBy,
    hasData,
    loading,
    monthLoading,
    error,
    monthError,
    failedDate,
    initialize,
    selectDate,
    retryFailedMonth,
    clearMonthError,
  }
}
