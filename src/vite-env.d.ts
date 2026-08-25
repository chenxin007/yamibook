/// <reference types="vite/client" />

// 支持以字符串形式内联导入 CSS（用于注入 Shadow DOM）
declare module '*.css?inline' {
  const css: string;
  export default css;
}
