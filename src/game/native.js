// Android アプリ（Capacitor）で動いているか。Web 版では window.Capacitor がないので何もしない
const cap = window.Capacitor;
export const native = !!(cap && cap.isNativePlatform && cap.isNativePlatform());
export const plugin = (name) => (native && cap.Plugins ? cap.Plugins[name] || null : null);
