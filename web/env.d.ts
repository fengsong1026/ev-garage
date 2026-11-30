/// <reference types="vite/client" />

declare module '*.vue' {
  import type { DefineComponent } from 'vue';
  const component: DefineComponent<object, object, unknown>;
  export default component;
}

declare module '@fontsource-variable/instrument-sans';
declare module '@fontsource-variable/geist-mono';
