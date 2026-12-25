import { fileURLToPath } from "node:url";
import { transformWithOxc } from "vite";
import { configDefaults, defineConfig } from "vitest/config";

// 画面のファイル（.js）に書かれた JSX も読めるようにする
const jsxInJs = {
  name: "jsx-in-js",
  enforce: "pre",
  transform(code, id) {
    if (!/\/src\/.*\.js$/.test(id)) return null;
    return transformWithOxc(code, id, { lang: "jsx", jsx: { runtime: "automatic" } });
  },
};

export default defineConfig({
  resolve: {
    // jsconfig.json の "@/*" → "./src/*" と同じ
    alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) },
  },
  plugins: [jsxInJs],
  test: {
    environment: "node",
    include: ["src/**/*.test.js"],
    // 本物のDBを使うテストは npm run test:db で実行する
    exclude: [...configDefaults.exclude, "src/**/*.db.test.js"],
    // 復帰用コードなどのハッシュに使う鍵（テスト用の値）
    env: { AUTH_SECRET: "test-secret" },
  },
});
