/**
 * Script en línea (< 400 bytes) para activar `data-lite` en <html> antes del
 * primer pintado en dispositivos Android de bajos recursos o redes 2G/3G.
 */
export const LITE_MODE_INLINE_SCRIPT = `(function(){try{var d=document.documentElement,n=navigator,c=n.connection||n.mozConnection||n.webkitConnection,m=window.matchMedia&&window.matchMedia('(prefers-reduced-motion:reduce)').matches;if((n.deviceMemory&&n.deviceMemory<=2)||(n.hardwareConcurrency&&n.hardwareConcurrency<=4)||(c&&(c.saveData||/^(slow-2g|2g|3g)$/.test(c.effectiveType||'')))||m){d.setAttribute('data-lite','1');}}catch(e){}})();`;

export function isLiteModeActive(): boolean {
  if (typeof document === "undefined") return false;
  return document.documentElement.hasAttribute("data-lite");
}
