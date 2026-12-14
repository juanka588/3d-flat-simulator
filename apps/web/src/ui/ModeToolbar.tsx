import { useStructuralOverlay } from '../state/structuralOverlay';
import { useViewStore } from '../state/viewStore';
import type { ViewMode } from '@flat/viewer';
import { HistoryButtons } from './HistoryButtons';
import { PaintSummary } from './PaintSummary';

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

/** Top view: room areas and the dimensions of the window, door or item under the pointer (on by default, remembered). */
function MeasuresToggle() {
  const on = useViewStore((s) => s.showMeasures);
  const setOn = useViewStore((s) => s.setShowMeasures);
  return (
    <button
      type="button"
      className="measures-toggle"
      data-testid="show-measures"
      aria-pressed={on}
      title={on ? 'Hide room areas and dimensions' : 'Show room areas, and the dimensions of the window, door or item under the pointer'}
      onClick={() => setOn(!on)}
    >
      Measures
    </button>
  );
}

export function ModeToolbar({ mode, onChange }: { mode: ViewMode; onChange: (mode: ViewMode) => void }) {
  const measures = useViewStore((s) => s.showMeasures);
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
        {mode === 'top' && <MeasuresToggle />}
      </div>
      <HistoryButtons />
      {mode === 'top' && <StructuralLegend />}
      {mode === 'top' && measures && <PaintSummary />}
    </>
  );
}
