/**
 * Legacy compatibility shim for window.unistudyLucideIcons.
 * All UI icons are now hydrated by the unified DSH × ZCode hairline stroke SVG engine
 * (`src/modules/renderer/app/dom/svgIconHydrator.js`) to ensure 100% icon coverage,
 * uniform 1.45px geometric stroke precision, and zero duplicate MutationObservers.
 */
(function initUniStudyIconBridgeShim() {
  window.unistudyLucideIcons = {
    refresh: () => window.__unistudySvgHydrator?.hydrateAll?.(document),
    render: (root) => window.__unistudySvgHydrator?.hydrateAll?.(root || document),
  };
})();
