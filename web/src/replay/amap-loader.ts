import type { IAmapNamespace } from './amap-types';

export interface IAmapConfig {
  key: string;
  securityCode: string;
}

/** Read the AMap credentials from `.env.local` (Vite only exposes `VITE_` variables). */
export function readAmapConfig(): IAmapConfig | null {
  const key = typeof import.meta.env.VITE_AMAP_KEY === 'string' ? import.meta.env.VITE_AMAP_KEY.trim() : '';
  if (!key) return null;
  const securityCode =
    typeof import.meta.env.VITE_AMAP_SECURITY_CODE === 'string' ? import.meta.env.VITE_AMAP_SECURITY_CODE.trim() : '';
  return { key, securityCode };
}

let scriptPromise: Promise<IAmapNamespace> | undefined;

/** Load the AMap JS API once. The security code must be set before the script is requested. */
export function loadAmap(config: IAmapConfig): Promise<IAmapNamespace> {
  if (window.AMap) return Promise.resolve(window.AMap);
  if (scriptPromise) return scriptPromise;
  scriptPromise = new Promise<IAmapNamespace>((resolve, reject) => {
    if (config.securityCode) {
      window._AMapSecurityConfig = { securityJsCode: config.securityCode };
    }
    const script = document.createElement('script');
    const timer = setTimeout(() => reject(new Error('高德地图脚本加载超时，请检查网络')), 12_000);
    script.src = `https://webapi.amap.com/maps?v=2.0&key=${encodeURIComponent(config.key)}`;
    script.async = true;
    script.onload = () => {
      clearTimeout(timer);
      if (window.AMap) resolve(window.AMap);
      else reject(new Error('高德脚本已加载，但没有找到 AMap 对象'));
    };
    script.onerror = () => {
      clearTimeout(timer);
      reject(new Error('高德地图脚本加载失败，请检查网络和 Key'));
    };
    document.head.appendChild(script);
  });
  return scriptPromise;
}

/** AMap.Driving is a plugin; make sure it is ready before planning routes. */
export function loadDriving(amap: IAmapNamespace): Promise<void> {
  if (typeof amap.Driving === 'function') return Promise.resolve();
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('AMap.Driving 插件加载超时')), 10_000);
    try {
      amap.plugin('AMap.Driving', () => {
        clearTimeout(timer);
        resolve();
      });
    } catch (error) {
      clearTimeout(timer);
      reject(error instanceof Error ? error : new Error('无法加载 AMap.Driving'));
    }
  });
}
