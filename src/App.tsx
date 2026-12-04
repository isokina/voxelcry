import { useCallback, useEffect, useRef, useState } from 'react';
import { GameHud } from './components/GameHud';
import { VoxelEngine, type GamePhase, type HudSnapshot } from './game/VoxelEngine';

const INITIAL_HUD: HudSnapshot = {
  fps: 60,
  x: 0,
  y: 16,
  z: 0,
  selectedSlot: 0,
  pointerLocked: false,
  inWater: false,
  isSprinting: false,
  modifiedBlocks: 0,
  loadedChunks: 49,
  targetBlockName: null,
  hasSavedWorld: false,
};

export default function App() {
  const canvasMountRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<VoxelEngine | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  const [phase, setPhase] = useState<GamePhase>('title');
  const [hud, setHud] = useState<HudSnapshot>(INITIAL_HUD);
  const [muted, setMuted] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  const showToast = useCallback((message: string) => {
    setToast(message);
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      setToast(null);
    }, 2400);
  }, []);

  const showToastRef = useRef(showToast);
  showToastRef.current = showToast;

  // Mount Three.js WebGLRenderer once in isolated sibling container
  useEffect(() => {
    const mount = canvasMountRef.current;
    if (!mount) return;

    const engine = new VoxelEngine(mount, {
      onPhaseChange: (nextPhase) => setPhase(nextPhase),
      onHudUpdate: (snapshot) => setHud(snapshot),
      onToast: (msg) => showToastRef.current(msg),
    });
    engineRef.current = engine;

    const params = new URLSearchParams(window.location.search);
    if (params.get('autostart') === '1') {
      engine.startGame();
    }

    return () => {
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
      engine.dispose();
      engineRef.current = null;
    };
  }, []);

  // Mute shortcut [M]
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === 'KeyM' && !e.repeat) {
        setMuted((prev) => {
          const next = !prev;
          engineRef.current?.setMuted(next);
          showToastRef.current(next ? 'Звук выключен' : 'Звук включён');
          return next;
        });
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const handleToggleMute = useCallback(() => {
    setMuted((prev) => {
      const next = !prev;
      engineRef.current?.setMuted(next);
      showToastRef.current(next ? 'Звук выключен' : 'Звук включён');
      return next;
    });
  }, []);

  return (
    <main className="relative w-full h-full overflow-hidden bg-[#78b7eb]">
      <div
        ref={canvasMountRef}
        className="fixed inset-0 w-full h-full"
        aria-label="Трёхмерный воксельный мир"
      />

      <GameHud
        phase={phase}
        hud={hud}
        muted={muted}
        toast={toast}
        onStart={() => engineRef.current?.startGame()}
        onResume={() => engineRef.current?.resumeGame()}
        onPause={() => engineRef.current?.pauseGame()}
        onReturnTitle={() => engineRef.current?.returnToTitle()}
        onSelectSlot={(slot) => engineRef.current?.selectSlot(slot)}
        onToggleMute={handleToggleMute}
        onSaveWorld={() => engineRef.current?.saveWorld()}
        onLoadWorld={() => engineRef.current?.loadWorld()}
        onResetWorld={() => engineRef.current?.resetWorld()}
      />
    </main>
  );
}
