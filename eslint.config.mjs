import next from "eslint-config-next/core-web-vitals";
import typescript from "eslint-config-next/typescript";

const eslintConfig = [
  ...next,
  ...typescript,
  // New in eslint-config-next 16: the existing effects (count-ups, syncing server data) and Date.now() in server pages are deliberate.
  { rules: { "react-hooks/set-state-in-effect": "off", "react-hooks/purity": "off" } },
  {
    ignores: [
      "node_modules/**",
      ".next/**",
      "out/**",
      "build/**",
      "next-env.d.ts",
    ],
  },
];

export default eslintConfig;
