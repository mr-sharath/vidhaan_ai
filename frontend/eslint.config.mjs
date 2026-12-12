import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
  ]),
  {
    rules: {
      // The existing codebase types most API payloads as `any`.  These are
      // downgraded to warnings so the lint gate stays meaningful (real
      // errors still fail CI) while the typing backlog is worked down.
      "@typescript-eslint/no-explicit-any": "warn",
      // Next 16 enables the stricter react-hooks rules.  Several effects in
      // this app intentionally synchronise state on mount; refactoring them
      // is tracked separately and must not block the security CI gate.
      "react-hooks/set-state-in-effect": "warn",
      "react-hooks/exhaustive-deps": "warn",
    },
  },
]);

export default eslintConfig;
