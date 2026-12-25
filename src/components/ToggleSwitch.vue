<script setup>
defineProps({
  modelValue: {
    type: Boolean,
    default: false,
  },
  disabled: {
    type: Boolean,
    default: false,
  },
  label: {
    type: String,
    required: true,
  },
})

const emit = defineEmits(['update:modelValue'])
</script>

<template>
  <button
    type="button"
    role="switch"
    :aria-checked="modelValue"
    :aria-label="label"
    :disabled="disabled"
    class="relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition duration-200 disabled:cursor-not-allowed disabled:opacity-50"
    :class="modelValue
      ? 'border-ink bg-ink dark:border-accent dark:bg-accent'
      : 'border-line bg-ink/[0.08] hover:border-ink/25 dark:bg-white/[0.07]'"
    @click="emit('update:modelValue', !modelValue)"
  >
    <span
      class="inline-block h-[18px] w-[18px] transform rounded-full shadow-sm transition duration-200"
      :class="modelValue
        ? 'translate-x-[20px] bg-accent dark:bg-accent-ink'
        : 'translate-x-[3px] bg-surface dark:bg-muted'"
      aria-hidden="true"
    />
  </button>
</template>
