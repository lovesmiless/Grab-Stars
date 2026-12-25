<script setup>
import { reactive, ref } from 'vue'
import {
  ArrowRight,
  CircleAlert,
  Eye,
  EyeOff,
  KeyRound,
  LoaderCircle,
  LockKeyhole,
  ShieldCheck,
} from '@lucide/vue'
import { validateRepoTarget } from '../lib/repoDefaults'
import BrandMark from './BrandMark.vue'
import OrbitArt from './OrbitArt.vue'

const props = defineProps({
  initial: {
    type: Object,
    default: () => ({ owner: '', repo: '', branch: 'main' }),
  },
  loading: {
    type: Boolean,
    default: false,
  },
  error: {
    type: String,
    default: '',
  },
})

const emit = defineEmits(['submit', 'clear-error'])

const form = reactive({
  owner: props.initial.owner || '',
  repo: props.initial.repo || '',
  branch: props.initial.branch || 'main',
  token: '',
})
const showToken = ref(false)
const localError = ref('')

function clearErrors() {
  localError.value = ''
  if (props.error) emit('clear-error')
}

function submit() {
  localError.value = ''
  const targetError = validateRepoTarget(form)
  if (targetError) {
    localError.value = targetError
    return
  }
  if (!form.token.trim()) {
    localError.value = '请输入 Fine-grained PAT 后再验证。'
    return
  }
  emit('submit', {
    owner: form.owner.trim(),
    repo: form.repo.trim(),
    branch: form.branch.trim(),
    token: form.token.trim(),
  })
}
</script>

<template>
  <section class="page-container py-5 sm:py-8 lg:py-10" aria-labelledby="gate-title">
    <div class="grid overflow-hidden rounded-[2rem] border border-line bg-surface shadow-card lg:grid-cols-[0.9fr_1.1fr]">
      <!-- Explanatory panel (desktop only) -->
      <div class="relative hidden min-h-[640px] flex-col justify-between overflow-hidden bg-[#0a1512] p-9 text-white lg:flex xl:p-12">
        <div
          class="pointer-events-none absolute inset-0 opacity-[0.16]"
          style="background-image: linear-gradient(rgba(255,255,255,.45) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,.45) 1px, transparent 1px); background-size: 44px 44px; mask-image: linear-gradient(to bottom, black, transparent 85%);"
          aria-hidden="true"
        />
        <div class="pointer-events-none absolute -right-24 -top-16 h-[430px] w-[430px] text-white/80" aria-hidden="true">
          <OrbitArt />
        </div>

        <div class="relative">
          <div class="flex items-center gap-3">
            <span class="h-9 w-9 overflow-hidden rounded-xl"><BrandMark /></span>
            <span class="font-display text-[18px] font-extrabold tracking-[-0.035em] text-white">Grab Stars</span>
          </div>

          <p class="eyebrow mt-16 text-accent">Secure config access</p>
          <h1 class="mt-5 font-display text-[40px] font-extrabold leading-[1.08] tracking-[-0.05em] text-white xl:text-[46px]">
            先验证身份，<br />再校准雷达。
          </h1>
          <p class="mt-5 max-w-[360px] text-sm leading-7 text-white/65">
            抓取设置会直接覆盖仓库里的
            <code class="rounded bg-white/10 px-1.5 py-0.5 font-mono text-xs text-white/85">config/scraper.json</code>。
            这道门禁负责防呆与体验隔离，真正的写入权限始终由 GitHub 服务端校验。
          </p>
        </div>

        <div class="relative mt-14 space-y-4">
          <div class="flex items-start gap-3">
            <span class="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-white/10 text-accent">
              <KeyRound :size="15" :stroke-width="2.1" aria-hidden="true" />
            </span>
            <div>
              <p class="text-sm font-bold text-white">验证仓库与 Token</p>
              <p class="mt-0.5 text-xs leading-6 text-white/55">检查目标仓库、写权限与配置文件的读取能力。</p>
            </div>
          </div>
          <div class="flex items-start gap-3">
            <span class="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-white/10 text-accent">
              <ShieldCheck :size="15" :stroke-width="2.1" aria-hidden="true" />
            </span>
            <div>
              <p class="text-sm font-bold text-white">凭据只留在当前页面</p>
              <p class="mt-0.5 text-xs leading-6 text-white/55">Token 仅保存在内存中，不写入 localStorage，也不会进入前端产物。</p>
            </div>
          </div>
          <div class="flex items-start gap-3">
            <span class="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-white/10 text-accent">
              <LockKeyhole :size="15" :stroke-width="2.1" aria-hidden="true" />
            </span>
            <div>
              <p class="text-sm font-bold text-white">可随时清除并锁定</p>
              <p class="mt-0.5 text-xs leading-6 text-white/55">设置页顶部的「清除凭据并锁定」会立刻丢弃内存中的 Token。</p>
            </div>
          </div>
        </div>
      </div>

      <!-- Gate form -->
      <div class="flex items-center p-5 sm:p-8 lg:p-10 xl:p-12">
        <div class="mx-auto w-full max-w-[500px]">
          <div class="flex items-center gap-2.5 lg:hidden">
            <span class="h-9 w-9 overflow-hidden rounded-xl"><BrandMark /></span>
            <span class="font-display text-[17px] font-extrabold tracking-[-0.035em] text-ink">Grab Stars</span>
          </div>

          <p class="eyebrow mt-8 lg:mt-0">Token gate</p>
          <h2 id="gate-title" class="mt-3 font-display text-[28px] font-extrabold leading-tight tracking-[-0.04em] text-ink sm:text-[32px]">
            连接你的仓库
          </h2>
          <p class="mt-2.5 text-sm leading-7 text-muted">
            输入目标仓库与 Fine-grained PAT。验证通过并确认具备写权限后，才会解锁抓取设置。
          </p>

          <form class="mt-7 space-y-4" novalidate @submit.prevent="submit">
            <fieldset :disabled="loading" class="min-w-0 space-y-4 border-0 p-0">
              <div class="grid gap-4 sm:grid-cols-2">
                <div class="min-w-0">
                  <label for="gate-owner" class="field-label">Owner</label>
                  <input
                    id="gate-owner"
                    v-model.trim="form.owner"
                    type="text"
                    class="input font-mono text-[13px]"
                    placeholder="octocat"
                    autocomplete="off"
                    autocapitalize="none"
                    spellcheck="false"
                    data-testid="gate-owner"
                    @input="clearErrors"
                  />
                </div>
                <div class="min-w-0">
                  <label for="gate-repo" class="field-label">Repository</label>
                  <input
                    id="gate-repo"
                    v-model.trim="form.repo"
                    type="text"
                    class="input font-mono text-[13px]"
                    placeholder="grab-stars"
                    autocomplete="off"
                    autocapitalize="none"
                    spellcheck="false"
                    data-testid="gate-repo"
                    @input="clearErrors"
                  />
                </div>
              </div>

              <div>
                <label for="gate-branch" class="field-label">Branch</label>
                <input
                  id="gate-branch"
                  v-model.trim="form.branch"
                  type="text"
                  class="input font-mono text-[13px]"
                  placeholder="main"
                  autocomplete="off"
                  autocapitalize="none"
                  spellcheck="false"
                  data-testid="gate-branch"
                  @input="clearErrors"
                />
                <p class="field-hint">通常是默认分支 main；保存时会提交到该分支。</p>
              </div>

              <div>
                <div class="mb-2 flex items-center justify-between gap-3">
                  <label for="gate-pat" class="field-label !mb-0">Fine-grained PAT</label>
                  <a
                    href="https://github.com/settings/personal-access-tokens/new"
                    target="_blank"
                    rel="noopener noreferrer"
                    class="text-[11px] font-bold text-teal underline decoration-teal/35 underline-offset-4 transition hover:decoration-teal"
                  >
                    创建 Token
                  </a>
                </div>
                <div class="relative">
                  <input
                    id="gate-pat"
                    v-model="form.token"
                    :type="showToken ? 'text' : 'password'"
                    class="input pr-12 font-mono text-[13px]"
                    placeholder="粘贴 Fine-grained PAT"
                    autocomplete="off"
                    autocapitalize="none"
                    spellcheck="false"
                    data-testid="gate-pat"
                    @input="clearErrors"
                  />
                  <button
                    type="button"
                    class="absolute right-2 top-1/2 inline-flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-full text-muted transition hover:bg-ink/5 hover:text-ink"
                    :aria-label="showToken ? '隐藏 Token' : '显示 Token'"
                    :title="showToken ? '隐藏 Token' : '显示 Token'"
                    @click="showToken = !showToken"
                  >
                    <EyeOff v-if="showToken" :size="16" :stroke-width="2" aria-hidden="true" />
                    <Eye v-else :size="16" :stroke-width="2" aria-hidden="true" />
                  </button>
                </div>
                <p class="field-hint">
                  需要单仓 <strong class="font-semibold text-ink">Contents: Read and write</strong>。Token 仅保存在当前页面内存，刷新页面或锁定后即清除。
                </p>
              </div>

              <div
                v-if="localError || error"
                class="flex items-start gap-2.5 rounded-2xl border border-danger/25 bg-danger/[0.06] px-4 py-3 text-[13px] leading-6 text-danger"
                role="alert"
                data-testid="gate-error"
              >
                <CircleAlert :size="17" :stroke-width="2.1" class="mt-1 shrink-0" aria-hidden="true" />
                <span>{{ localError || error }}</span>
              </div>

              <button
                type="submit"
                class="btn-primary w-full py-3"
                :disabled="loading"
                data-testid="gate-submit"
              >
                <LoaderCircle v-if="loading" :size="17" :stroke-width="2.2" class="animate-spin" aria-hidden="true" />
                <span>{{ loading ? '正在验证…' : '验证并进入' }}</span>
                <ArrowRight v-if="!loading" :size="16" :stroke-width="2.3" aria-hidden="true" />
              </button>
            </fieldset>
          </form>

          <div class="mt-6 rounded-2xl border border-line bg-raised p-4">
            <div class="flex items-start gap-2.5">
              <LockKeyhole :size="15" :stroke-width="2.1" class="mt-0.5 shrink-0 text-muted" aria-hidden="true" />
              <p class="text-[11.5px] leading-6 text-muted">
                门禁不是安全边界：即使绕过页面直接调用保存接口，没有有效
                <code class="rounded bg-ink/[0.055] px-1.5 py-0.5 font-mono text-[10.5px] text-ink">Authorization</code>
                头的请求仍会被 GitHub 以 401 / 403 拒绝。仓库需要已存在
                <code class="rounded bg-ink/[0.055] px-1.5 py-0.5 font-mono text-[10.5px] text-ink">config/scraper.json</code>。
              </p>
            </div>
          </div>
        </div>
      </div>
    </div>
  </section>
</template>
