/**
 * The shadow root's stylesheet. The viewer's own chrome (compass, walk overlay) is styled by the host app in the web app
 * (`apps/web/src/styles.css`); inside a shadow root nothing of the page applies, so the few rules it needs are here.
 * The camera-keys help is hidden: a panel does not want a legend over the picture.
 */
export const ELEMENT_CSS = `
:host { display: block; position: relative; width: 100%; height: 100%; min-height: 200px; overflow: hidden; outline: none; contain: layout paint; }
.stage { position: absolute; inset: 0; }
/* The keyboard goes to the viewer only while it has the focus (see key-policy.ts): the ring says so. */
:host(:focus)::after { content: ''; position: absolute; inset: 0; box-sizing: border-box; border: 2px solid #3d8bfd; border-radius: inherit; pointer-events: none; z-index: 20; }
.viewer, .viewer canvas { touch-action: none !important; -webkit-touch-callout: none; -webkit-user-select: none; user-select: none; -webkit-tap-highlight-color: transparent; }
.viewer { position: absolute; inset: 0; isolation: isolate; }
.viewer canvas { display: block; outline: none; }
.cam-help { display: none; }
.compass { position: absolute; left: 0.75rem; bottom: 0.75rem; width: 64px; height: 64px; border-radius: 50%; background: rgba(255,255,255,0.9); box-shadow: 0 1px 6px rgba(0,0,0,0.2); pointer-events: none; font: 12px system-ui, sans-serif; color: #222; }
.compass-needle { position: absolute; inset: 0; }
.compass-needle::before { content: ''; position: absolute; left: 50%; top: 14px; width: 0; height: 0; margin-left: -6px; border-left: 6px solid transparent; border-right: 6px solid transparent; border-bottom: 18px solid #c62828; }
.compass-n { position: absolute; top: 1px; left: 0; right: 0; text-align: center; font-size: 0.7rem; font-weight: 700; }
.walk-overlay { position: absolute; left: 50%; bottom: 1rem; transform: translateX(-50%); display: flex; align-items: flex-end; gap: 1rem; padding: 0.6rem 0.8rem; background: rgb(20 22 28 / 0.72); color: #fff; border-radius: 10px; font: 0.85rem system-ui, sans-serif; user-select: none; touch-action: none; max-width: calc(100% - 1rem); }
.walk-overlay-collapsed { padding: 0.25rem; }
.walk-help { display: flex; align-items: flex-start; gap: 0.75rem; }
.walk-help ul { margin: 0; padding: 0; list-style: none; line-height: 1.5; }
.walk-toggle { font-size: 0.75rem; padding: 0.15rem 0.5rem; background: rgb(255 255 255 / 0.15); color: #fff; border: 1px solid rgb(255 255 255 / 0.5); border-radius: 6px; cursor: pointer; }
.walk-pad { display: grid; grid-template-columns: repeat(3, 2.6rem); grid-template-rows: repeat(2, 2.6rem); gap: 0.3rem; }
.walk-pad-btn { font-size: 1.3rem; line-height: 1; color: #fff; background: rgb(255 255 255 / 0.18); border: 1px solid rgb(255 255 255 / 0.6); border-radius: 8px; cursor: pointer; touch-action: none; user-select: none; }
.walk-pad-btn:active { background: rgb(255 255 255 / 0.4); }
.walk-move, .walk-turn { display: contents; }
.pad-turn-left { grid-column: 1; grid-row: 1; } .pad-up { grid-column: 2; grid-row: 1; } .pad-turn-right { grid-column: 3; grid-row: 1; }
.pad-left { grid-column: 1; grid-row: 2; } .pad-down { grid-column: 2; grid-row: 2; } .pad-right { grid-column: 3; grid-row: 2; }
.walk-help .walk-exit { display: none; }
.note { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; padding: 1.5rem; text-align: center; font: 14px/1.4 system-ui, sans-serif; color: #333; background: #e8ebf0; }
.note.error { color: #8a1c1c; }
`;
