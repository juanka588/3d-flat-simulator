import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { DEFAULT_PERSON_HEIGHT_CM, FlatCanvas, shellBuildCount } from '@flat/viewer';
import type { Selection, ViewState } from '@flat/viewer';
import { applyPreset, parseScene } from '@flat/scene';
import type { Scene } from '@flat/scene';
import { validateLiveState } from '@flat/scene/live';
import { FIXTURES } from '../state/fixtures';
import { alignContext, contextFor } from '../state/siteContext';
import { demoState } from './demoState';
import './hook-types';

function loadScene(): Scene {
  const parsed = parseScene(JSON.parse(FIXTURES[0]!.text));
  if (!parsed.ok) throw new Error('the demo fixture does not parse');
  return parsed.scene;
}

/**
 * `/?live=demo`: the Charme fixture drawn by the plain `FlatCanvas` with a fake `LiveState` animated on top. It owns its own tiny
 * state: no scene store, no undo, no autosave, no sync, so nothing here can touch the user's flat.
 */
export function LiveDemo() {
  const params = useMemo(() => new URLSearchParams(window.location.search), []);
  const scene = useMemo(() => loadScene(), []);
  // The neighbouring buildings and ground of the fixture, as the app draws them.
  const context = useMemo(() => {
    const raw = contextFor('charme-3205');
    return raw ? alignContext(raw, scene.site).context : null;
  }, [scene]);
  const [mode, setMode] = useState<'orbit' | 'top'>(params.get('view') === 'top' ? 'top' : 'orbit');
  const [t, setTime] = useState(Number(params.get('t') ?? 0) || 0);
  const [playing, setPlaying] = useState(params.get('animate') !== '0');
  const [highlight, setHighlight] = useState<string[]>([]);
  const [ready, setReady] = useState(false);
  const live = useMemo(() => demoState(t), [t]);
  const issues = useMemo(() => validateLiveState(scene, demoState(0)), [scene]);

  // What the hook below reads: kept current after each commit (never written during render).
  const latest = useRef({ t, live, highlight, ready });
  useLayoutEffect(() => {
    latest.current = { t, live, highlight, ready };
  });
  useEffect(() => {
    if (!playing) return;
    const start = performance.now() - latest.current.t * 1000;
    const id = window.setInterval(() => setTime((performance.now() - start) / 1000), 500);
    return () => window.clearInterval(id);
  }, [playing]);

  useEffect(() => {
    window.__flatLive = {
      t: () => latest.current.t,
      setT: (next) => {
        setPlaying(false);
        setTime(next);
      },
      play: () => setPlaying(true),
      state: () => latest.current.live,
      shellBuilds: () => shellBuildCount(),
      highlighted: () => latest.current.highlight,
      ready: () => latest.current.ready,
      setMode,
    };
    return () => {
      delete window.__flatLive;
    };
  }, []);

  // Starts in daylight and goes to the evening once the first frames are drawn: a page that opens straight into a lamp-lit
  // night draws black (see the report), the app itself reaches the evening only by a user action.
  const [evening, setEvening] = useState(false);
  useEffect(() => {
    if (!ready) return;
    const id = window.setTimeout(() => setEvening(true), 1500);
    return () => window.clearTimeout(id);
  }, [ready]);
  const lighting = useMemo(() => (evening && !params.has('day') ? applyPreset({ ...DEMO_LIGHTING }, 'evening', scene.site, scene.lights) : { ...DEMO_LIGHTING, time: '12:00' }), [scene, params, evening]);
  const view = useMemo<ViewState>(() => ({ mode, selection: null, lighting, personHeightCm: DEFAULT_PERSON_HEIGHT_CM, showMeasures: false }), [mode, lighting]);
  const onSelect = (sel: Selection | null) => setHighlight(sel ? [sel.entityId] : []);

  return (
    <>
      <FlatCanvas scene={scene} view={view} context={context} liveState={live} highlight={highlight} onSelect={onSelect} onCreated={() => setReady(true)} />
      <div style={BAR}>
        <strong>Live state demo</strong>
        <button onClick={() => setMode('orbit')} aria-pressed={mode === 'orbit'}>Orbit</button>
        <button onClick={() => setMode('top')} aria-pressed={mode === 'top'}>Top</button>
        <button onClick={() => setPlaying((p) => !p)}>{playing ? 'Pause' : 'Play'}</button>
        <span data-testid="live-clock">t = {t.toFixed(1)} s</span>
        {issues.length > 0 && <span style={{ color: '#d3202c' }}>{issues.length} unknown ids</span>}
      </div>
    </>
  );
}

const DEMO_LIGHTING = { date: '2026-12-21', time: '20:00', sunEnabled: true, lamps: {}, exposureEV: 0, showContext: true } as const;
const BAR = { position: 'absolute', top: 8, left: 8, zIndex: 10, display: 'flex', gap: 8, alignItems: 'center', padding: '6px 10px', background: 'rgba(255,255,255,0.9)', borderRadius: 8, font: '13px system-ui, sans-serif' } as const;
