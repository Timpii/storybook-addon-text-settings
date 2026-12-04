import React from 'react';

/** Big "A", small "a" and an up/down arrow. Follows the theme through currentColor. */
export const TextSettingsIcon = () => (
  <svg
    aria-hidden="true"
    fill="none"
    focusable="false"
    height="14"
    stroke="currentColor"
    strokeLinecap="round"
    strokeLinejoin="round"
    strokeWidth="1"
    viewBox="0 0 14 14"
    width="14"
    xmlns="http://www.w3.org/2000/svg"
  >
    <path d="M0.5 13L4 2L7.5 13M1.6 9.5H6.4" />
    <circle cx="11" cy="11.5" r="1.5" />
    <path d="M12.5 9.5V13" />
    <path d="M11.5 1V6.5M10 2.5L11.5 1L13 2.5M10 5L11.5 6.5L13 5" />
  </svg>
);
