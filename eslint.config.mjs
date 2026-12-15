import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = [
  ...nextVitals,
  ...nextTs,
  {
    // Preserve pre-existing async effect loading / draft sync patterns across existing pages.
    rules: {
      "react-hooks/set-state-in-effect": "off",
    },
  },
  {
    ignores: [
      ".next/**",
      "out/**",
      "build/**",
      "next-env.d.ts",
      ".agents/**",
      ".gravitas/**",
      ".planning/**",
      "docs/**",
      ".venv/**",
      "graphify-out/**",
      ".data/**",
    ],
  },
];

export default eslintConfig;
