import { useMemo } from 'react';
import { paintAreas } from '@flat/scene';
import { useSceneStore } from '../state/sceneStore';

const m2 = (v: number) => `${v.toFixed(2)} m²`;

/**
 * Top view, with the measures on: the wall and ceiling areas to paint (openings taken out, balconies left out), and per room
 * on demand. Faces with a tile, wallpaper or wood finish are counted apart. See `paintAreas` for how they are measured.
 */
export function PaintSummary() {
  const scene = useSceneStore((s) => s.scene);
  const paint = useMemo(() => (scene ? paintAreas(scene) : null), [scene]);
  if (!paint || paint.rooms.length === 0) return null;
  return (
    <section className="paint-summary" data-testid="paint-summary" aria-label="Areas to paint">
      <h2>Paint</h2>
      <dl>
        <div>
          <dt>Walls</dt>
          <dd data-testid="paint-walls">{m2(paint.paintedWalls)}</dd>
        </div>
        <div>
          <dt>Ceilings</dt>
          <dd data-testid="paint-ceilings">{m2(paint.ceilings)}</dd>
        </div>
        <div className="paint-total">
          <dt>Total</dt>
          <dd data-testid="paint-total">{m2(paint.total)}</dd>
        </div>
        {paint.otherWalls > 0 && (
          <div className="paint-other" title="Wall faces finished with tiles, wallpaper or panelling: not painted">
            <dt>Other finishes</dt>
            <dd>{m2(paint.otherWalls)}</dd>
          </div>
        )}
      </dl>
      <details>
        <summary>Per room</summary>
        <table>
          <thead>
            <tr>
              <th scope="col">Room</th>
              <th scope="col">Walls</th>
              <th scope="col">Ceiling</th>
            </tr>
          </thead>
          <tbody>
            {paint.rooms.map((r) => (
              <tr key={r.roomId} title={`${r.wallLength.toFixed(2)} m of wall × ${r.height.toFixed(2)} m, less ${m2(r.openings)} of doors and windows`}>
                <th scope="row">{r.name}</th>
                <td>{m2(r.paintedWalls)}</td>
                <td>{r.ceilingPainted ? m2(r.ceiling) : '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
      <p className="paint-note">Floor to ceiling, doors and windows taken out; balconies left out. Add about 10% for losses.</p>
    </section>
  );
}
