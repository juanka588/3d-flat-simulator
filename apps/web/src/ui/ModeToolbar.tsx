import { useStructuralOverlay } from '../state/structuralOverlay';
import { useViewStore } from '../state/viewStore';
import type { ViewMode } from '@flat/viewer';
import { HistoryButtons } from './HistoryButtons';

const MODES: { id: ViewMode; label: string }[] = [
  { id: 'orbit', label: 'Orbit' },
  { id: 'top', label: 'Top' },
  { id: 'walk', label: 'Walk' },
];

function StructuralLegend() {
  const visible = useStructuralOverlay((s) => s.visible);
  const setVisible = useStructuralOverlay((s) => s.setVisible);
  return (
    <div className="structural-legend" data-testid="structural-legend">
      <label className="check">
        <input type="checkbox" checked={visible} onChange={(e) => setVisible(e.target.checked)} />
        <span>Show structural walls</span>
      </label>
      {visible && (
        <ul className="legend-list" aria-label="Wall legend">
          <li>
            <span className="legend-key structural" aria-hidden="true" /> Structural
          </li>
          <li>
            <span className="legend-key removable" aria-hidden="true" /> Removable partition
          </li>
        </ul>
      )}
    </div>
  );
}

/** Toggle of the pink outline around sockets, switches and the door phone (off by default; never in the assistant's pictures). */
function ElectricalToggle() {
  const on = useViewStore((s) => s.showElectrical);
  const setOn = useViewStore((s) => s.setShowElectrical);
  return (
    <button
      type="button"
      className="electrical-toggle"
      data-testid="show-electrical"
      aria-pressed={on}
      title={on ? 'Hide the outline of the sockets and switches' : 'Outline every socket, switch and door phone in bright pink'}
      onClick={() => setOn(!on)}
    >
      Sockets
    </button>
  );
}

export function ModeToolbar({ mode, onChange }: { mode: ViewMode; onChange: (mode: ViewMode) => void }) {
  return (
    <>
      <div role="group" aria-label="Camera mode" className="mode-toolbar">
        {MODES.map((m) => (
          <button key={m.id} type="button" aria-pressed={mode === m.id} onClick={() => onChange(m.id)}>
            {m.label}
          </button>
        ))}
      </div>
      <div role="group" aria-label="Highlights" className="mode-toolbar">
        <ElectricalToggle />
      </div>
      <HistoryButtons />
      {mode === 'top' && <StructuralLegend />}
    </>
  );
}
