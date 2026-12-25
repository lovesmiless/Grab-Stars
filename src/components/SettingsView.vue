<script setup>
import { computed, nextTick, onBeforeUnmount, reactive, ref, watch } from 'vue'
import { CATEGORY_GROUPS } from '../lib/categories'
import { PRESETS } from '../config/presets'
import {
  buildPresetConfig,
  clearDraft,
  deepClone,
  normalizeConfig,
  prepareOutgoingConfig,
  readDraft,
  summarizeConfig,
  validateConfig,
  writeDraft,
} from '../lib/config'
import {
  GitHubError,
  dispatchWorkflow,
  explainGitHubError,
  getConfigFile,
  putConfigFile,
  validateAccess,
} from '../lib/github'
import { inferRepoDefaults, saveRepoTarget } from '../lib/repoDefaults'
import GateView from './GateView.vue'
import SettingsPanel from './SettingsPanel.vue'

const initialTarget = inferRepoDefaults({ storage: globalThis.localStorage })
const auth = reactive({
  owner: initialTarget.owner,
  repo: initialTarget.repo,
  branch: initialTarget.branch,
})

const step = ref('gate')
const token = ref('')
const gateError = ref('')
const validating = ref(false)
const gateInitial = computed(() => ({ owner: auth.owner, repo: auth.repo, branch: auth.branch }))

const remote = ref(null)
const form = ref(null)
const baselineJson = ref('')
const draftRestored = ref(false)
const draftSavedAt = ref('')
const saving = ref(false)
const saveError = ref('')
const saveResult = ref(null)
let draftTimer = null
let suppressDraft = false

const dirty = computed(() => (
  Boolean(form.value && remote.value) && JSON.stringify(form.value) !== baselineJson.value
))
const summary = computed(() => (form.value ? summarizeConfig(form.value) : []))
const formErrors = computed(() => (form.value ? validateConfig(form.value) : []))

async function handleValidate(payload) {
  if (validating.value) return
  validating.value = true
  gateError.value = ''
  try {
    const result = await validateAccess(payload)
    const remoteConfig = normalizeConfig(result.config)
    token.value = payload.token
    auth.owner = payload.owner
    auth.repo = payload.repo
    auth.branch = payload.branch
    saveRepoTarget(auth, globalThis.localStorage)

    remote.value = {
      owner: payload.owner,
      repo: payload.repo,
      branch: payload.branch,
      sha: result.sha,
      config: remoteConfig,
      config_version: Number.isInteger(remoteConfig.config_version) && remoteConfig.config_version > 0
        ? remoteConfig.config_version
        : 0,
    }
    baselineJson.value = JSON.stringify(remoteConfig)
    const draft = readDraft(payload.owner, payload.repo, payload.branch, globalThis.localStorage)
    if (draft) {
      form.value = normalizeConfig(draft.config)
      draftRestored.value = true
      draftSavedAt.value = draft.savedAt || ''
    } else {
      form.value = normalizeConfig(remoteConfig)
      draftRestored.value = false
      draftSavedAt.value = ''
    }
    saveError.value = ''
    saveResult.value = null
    step.value = 'settings'
  } catch (error) {
    gateError.value = explainGitHubError(error, 'gate')
  } finally {
    validating.value = false
  }
}

watch(
  form,
  () => {
    if (step.value !== 'settings' || !form.value || !remote.value || suppressDraft) return
    const serialized = JSON.stringify(form.value)
    const isDirty = serialized !== baselineJson.value
    if (draftTimer) clearTimeout(draftTimer)
    if (isDirty) {
      draftSavedAt.value = ''
      if (saveResult.value) saveResult.value = null
      draftTimer = setTimeout(() => {
        if (step.value !== 'settings' || !form.value || !remote.value) return
        if (JSON.stringify(form.value) === baselineJson.value) return
        const saved = writeDraft(
          remote.value.owner,
          remote.value.repo,
          remote.value.branch,
          form.value,
          new Date().toISOString(),
          globalThis.localStorage,
        )
        if (saved) draftSavedAt.value = saved.savedAt
      }, 280)
    } else {
      draftTimer = setTimeout(() => {
        if (!remote.value) return
        clearDraft(
          remote.value.owner,
          remote.value.repo,
          remote.value.branch,
          globalThis.localStorage,
        )
        draftSavedAt.value = ''
        draftRestored.value = false
      }, 280)
    }
  },
  { deep: true },
)

function handleApplyPreset(presetId) {
  if (!form.value || saving.value) return
  form.value = buildPresetConfig(presetId, form.value)
  draftRestored.value = false
  draftSavedAt.value = ''
  saveError.value = ''
  saveResult.value = null
}

function handleDiscard() {
  if (!form.value || !remote.value || saving.value) return
  if (draftTimer) clearTimeout(draftTimer)
  suppressDraft = true
  clearDraft(remote.value.owner, remote.value.repo, remote.value.branch, globalThis.localStorage)
  form.value = deepClone(remote.value.config)
  draftRestored.value = false
  draftSavedAt.value = ''
  saveError.value = ''
  saveResult.value = null
  nextTick(() => {
    suppressDraft = false
  })
}

function handleLock() {
  if (saving.value) return
  if (draftTimer) clearTimeout(draftTimer)
  if (form.value && remote.value && JSON.stringify(form.value) !== baselineJson.value) {
    // Flush a pending debounce so a very quick lock never loses the latest edit.
    writeDraft(
      remote.value.owner,
      remote.value.repo,
      remote.value.branch,
      form.value,
      new Date().toISOString(),
      globalThis.localStorage,
    )
  }
  token.value = ''
  gateError.value = ''
  step.value = 'gate'
  remote.value = null
  form.value = null
  baselineJson.value = ''
  draftRestored.value = false
  draftSavedAt.value = ''
  saveError.value = ''
  saveResult.value = null
}

async function handleSave({ trigger } = {}) {
  if (saving.value || !form.value || !remote.value || !token.value) return
  const localErrors = validateConfig(form.value)
  if (localErrors.length) {
    saveError.value = '表单中还有未修正的规则，请根据右侧提示调整后再保存。'
    return
  }

  saving.value = true
  saveError.value = ''
  saveResult.value = null
  const snapshot = normalizeConfig(form.value)
  const context = { ...remote.value }
  let conflictRetried = false

  try {
    let latest = await getConfigFile({
      owner: context.owner,
      repo: context.repo,
      branch: context.branch,
      token: token.value,
    })
    let outgoing = prepareOutgoingConfig(
      snapshot,
      Number(latest.config?.config_version),
      new Date().toISOString(),
    )

    let saved
    try {
      saved = await putConfigFile({
        owner: context.owner,
        repo: context.repo,
        branch: context.branch,
        token: token.value,
        sha: latest.sha,
        config: outgoing,
      })
    } catch (error) {
      if (error instanceof GitHubError && (error.status === 409 || error.status === 422)) {
        // The requirement: refresh the latest SHA and retry exactly once.
        conflictRetried = true
        latest = await getConfigFile({
          owner: context.owner,
          repo: context.repo,
          branch: context.branch,
          token: token.value,
        })
        outgoing = prepareOutgoingConfig(
          snapshot,
          Number(latest.config?.config_version),
          new Date().toISOString(),
        )
        saved = await putConfigFile({
          owner: context.owner,
          repo: context.repo,
          branch: context.branch,
          token: token.value,
          sha: latest.sha,
          config: outgoing,
        })
      } else {
        throw error
      }
    }

    const savedConfig = normalizeConfig(outgoing)
    suppressDraft = true
    if (draftTimer) clearTimeout(draftTimer)
    form.value = deepClone(savedConfig)
    baselineJson.value = JSON.stringify(savedConfig)
    remote.value = {
      ...remote.value,
      config: savedConfig,
      config_version: savedConfig.config_version,
      sha: saved.contentSha || latest.sha,
    }
    clearDraft(context.owner, context.repo, context.branch, globalThis.localStorage)
    draftRestored.value = false
    draftSavedAt.value = ''
    saveResult.value = {
      commitUrl: saved.commitUrl,
      version: savedConfig.config_version,
      savedAt: savedConfig.meta.updated_at,
      conflictRetried,
      trigger: null,
    }

    if (trigger) {
      try {
        await dispatchWorkflow({
          owner: context.owner,
          repo: context.repo,
          branch: context.branch,
          token: token.value,
        })
        saveResult.value.trigger = { ok: true, message: '' }
      } catch (error) {
        saveResult.value.trigger = {
          ok: false,
          message: explainGitHubError(error, 'dispatch'),
        }
      }
    }
    await nextTick()
  } catch (error) {
    saveError.value = explainGitHubError(error, 'save')
  } finally {
    saving.value = false
    suppressDraft = false
  }
}

onBeforeUnmount(() => {
  if (draftTimer) clearTimeout(draftTimer)
  token.value = ''
})
</script>

<template>
  <div class="min-h-[70vh]">
    <GateView
      v-if="step === 'gate'"
      :initial="gateInitial"
      :loading="validating"
      :error="gateError"
      @submit="handleValidate"
      @clear-error="gateError = ''"
    />
    <SettingsPanel
      v-else-if="form && remote"
      :form="form"
      :groups="CATEGORY_GROUPS"
      :presets="PRESETS"
      :summary="summary"
      :errors="formErrors"
      :remote="remote"
      :dirty="dirty"
      :draft-restored="draftRestored"
      :draft-saved-at="draftSavedAt"
      :saving="saving"
      :save-error="saveError"
      :save-result="saveResult"
      @apply-preset="handleApplyPreset"
      @discard="handleDiscard"
      @lock="handleLock"
      @save="handleSave"
    />
  </div>
</template>
