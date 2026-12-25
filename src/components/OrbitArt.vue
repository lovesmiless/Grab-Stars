<template>
  <svg viewBox="0 0 520 520" fill="none" aria-hidden="true" class="h-full w-full">
    <defs>
      <radialGradient id="orbit-glow" cx="0" cy="0" r="1" gradientUnits="userSpaceOnUse" gradientTransform="translate(260 260) rotate(90) scale(205)">
        <stop stop-color="#b8f24a" stop-opacity=".24" />
        <stop offset=".62" stop-color="#2dd4bf" stop-opacity=".08" />
        <stop offset="1" stop-color="#2dd4bf" stop-opacity="0" />
      </radialGradient>
      <linearGradient id="orbit-dash" x1="75" y1="80" x2="425" y2="435" gradientUnits="userSpaceOnUse">
        <stop stop-color="currentColor" stop-opacity=".55" />
        <stop offset="1" stop-color="currentColor" stop-opacity=".12" />
      </linearGradient>
    </defs>

    <circle cx="260" cy="260" r="208" fill="url(#orbit-glow)" />
    <g class="text-current opacity-60">
      <circle cx="260" cy="260" r="202" stroke="url(#orbit-dash)" stroke-width="1" stroke-dasharray="2 10" />
      <circle cx="260" cy="260" r="148" stroke="currentColor" stroke-opacity=".09" stroke-width="1" />
      <circle cx="260" cy="260" r="92" stroke="currentColor" stroke-opacity=".1" stroke-width="1" />
    </g>

    <g class="animate-orbit-spin" style="transform-origin: 260px 260px">
      <ellipse cx="260" cy="260" rx="220" ry="82" transform="rotate(-23 260 260)" stroke="#2dd4bf" stroke-opacity=".5" stroke-width="1.3" />
      <circle cx="458" cy="167" r="7" fill="#b8f24a" stroke="#0d1816" stroke-width="3" />
      <circle cx="63" cy="352" r="4.5" fill="#2dd4bf" stroke="#0d1816" stroke-width="2" />
    </g>

    <g class="animate-orbit-spin-reverse" style="transform-origin: 260px 260px">
      <ellipse cx="260" cy="260" rx="190" ry="66" transform="rotate(48 260 260)" stroke="#fbbf24" stroke-opacity=".38" stroke-width="1.1" stroke-dasharray="5 7" />
      <circle cx="386" cy="406" r="5.5" fill="#fb923c" stroke="#0d1816" stroke-width="2.5" />
      <circle cx="143" cy="109" r="4" fill="#f472b6" stroke="#0d1816" stroke-width="2" />
    </g>

    <g>
      <circle cx="260" cy="260" r="38" fill="#b9f24a" />
      <circle cx="260" cy="260" r="46" stroke="#b9f24a" stroke-opacity=".25" stroke-width="1.5" />
      <path d="M260 237.5 267 252.5 282 259.5 267 266.5 260 281.5 253 266.5 238 259.5 253 252.5Z" fill="#0c1811" />
    </g>
  </svg>
</template>
