import { BLOCK_DEFS, HOTBAR_BLOCKS } from '../game/blocks';
import type { GamePhase, HudSnapshot } from '../game/VoxelEngine';
import { BlockIcon } from './BlockIcon';

interface GameHudProps {
  phase: GamePhase;
  hud: HudSnapshot;
  muted: boolean;
  toast: string | null;
  onStart: () => void;
  onResume: () => void;
  onPause: () => void;
  onReturnTitle: () => void;
  onSelectSlot: (slot: number) => void;
  onToggleMute: () => void;
  onSaveWorld: () => void;
  onLoadWorld: () => void;
  onResetWorld: () => void;
}

export function GameHud({
  phase,
  hud,
  muted,
  toast,
  onStart,
  onResume,
  onPause,
  onReturnTitle,
  onSelectSlot,
  onToggleMute,
  onSaveWorld,
  onLoadWorld,
  onResetWorld,
}: GameHudProps) {
  const selectedBlockId = HOTBAR_BLOCKS[hud.selectedSlot] ?? HOTBAR_BLOCKS[0];
  const selectedDef = BLOCK_DEFS[selectedBlockId];

  return (
    <div className="fixed inset-0 z-10 pointer-events-none flex flex-col justify-between">
      {/* === TITLE SCREEN OVERLAY === */}
      {phase === 'title' && (
        <div className="fixed inset-0 flex flex-col items-center justify-between px-6 py-10 pointer-events-none">
          {/* Upper sky negative-space lockup */}
          <div className="mt-4 sm:mt-8 flex flex-col items-center text-center pointer-events-auto max-w-2xl">
            <svg
              viewBox="0 0 460 118"
              className="w-[min(90vw,460px)] h-auto drop-shadow-[0_8px_18px_rgba(18,32,46,0.45)]"
              role="img"
              aria-label="Воксельный Край"
            >
              {/* Carved voxel crest block on left */}
              <g transform="translate(22, 18)">
                <polygon points="34,4 64,19 34,34 4,19" fill="#6ec04b" stroke="#1b2617" strokeWidth="3.5" strokeLinejoin="round" />
                <polygon points="4,19 34,34 34,68 4,53" fill="#8b603e" stroke="#1b2617" strokeWidth="3.5" strokeLinejoin="round" />
                <polygon points="64,19 34,34 34,68 64,53" fill="#6b482d" stroke="#1b2617" strokeWidth="3.5" strokeLinejoin="round" />
                <polygon points="6,20.5 32.5,34 32.5,44 6,30.5" fill="#5aa83b" />
                <polygon points="62,20.5 35.5,34 35.5,44 62,30.5" fill="#43802a" />
                <polyline points="8,19 34,6.5 60,19" stroke="#b9f29a" strokeWidth="2.4" fill="none" />
              </g>
              {/* Extruded blocky title lettering */}
              <text
                x="104"
                y="56"
                fill="#1d251b"
                fontFamily="Rubik, sans-serif"
                fontWeight="800"
                fontSize="37"
                letterSpacing="1"
                transform="translate(0, 4)"
              >
                ВОКСЕЛЬНЫЙ
              </text>
              <text
                x="104"
                y="56"
                fill="#fffdf5"
                stroke="#1d251b"
                strokeWidth="5"
                paintOrder="stroke fill"
                fontFamily="Rubik, sans-serif"
                fontWeight="800"
                fontSize="37"
                letterSpacing="1"
              >
                ВОКСЕЛЬНЫЙ
              </text>
              <text
                x="104"
                y="98"
                fill="#1d251b"
                fontFamily="Rubik, sans-serif"
                fontWeight="800"
                fontSize="37"
                letterSpacing="2"
                transform="translate(0, 4)"
              >
                КРАЙ
              </text>
              <text
                x="104"
                y="98"
                fill="#f8e389"
                stroke="#1d251b"
                strokeWidth="5"
                paintOrder="stroke fill"
                fontFamily="Rubik, sans-serif"
                fontWeight="800"
                fontSize="37"
                letterSpacing="2"
              >
                КРАЙ
              </text>
            </svg>

            {/* Primary & Secondary Actions (<= 3 actions total) */}
            <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
              <button
                type="button"
                data-start="true"
                onClick={onStart}
                className="voxel-btn-primary font-display text-base sm:text-lg font-bold px-8 py-3.5 rounded-md cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f7e69b]"
              >
                Начать игру
              </button>

              {hud.hasSavedWorld && (
                <button
                  type="button"
                  onClick={() => {
                    onLoadWorld();
                    onStart();
                  }}
                  className="voxel-btn-secondary font-display text-sm sm:text-base font-semibold px-5 py-3.5 rounded-md cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f7e69b]"
                >
                  Загрузить мир
                </button>
              )}
            </div>
          </div>

          {/* Flat borderless control hint line in bottom safe margin */}
          <p className="text-xs sm:text-sm font-medium text-[#f8f6ee] hud-stroke text-center tracking-wide">
            WASD Ходьба · Space Прыжок · Shift Спринт · ЛКМ Ломать · ПКМ Ставить · 1–9 Блоки · Esc Пауза
          </p>
        </div>
      )}

      {/* === ACTIVE PLAYING HUD === */}
      {phase === 'playing' && (
        <>
          {/* Underwater subtle edge tint */}
          {hud.inWater && (
            <div
              className="fixed inset-0 pointer-events-none"
              style={{ background: 'rgba(26, 98, 166, 0.28)' }}
            />
          )}

          {/* Top Perimeter Row */}
          <div className="flex items-start justify-between p-3.5 sm:p-4 gap-4">
            {/* Top-Left Telemetry & Concise Controls Hint */}
            <div className="voxel-panel rounded-md px-3.5 py-2.5 text-xs text-[#f2eee4]">
              <div className="flex items-baseline gap-3 font-mono-hud whitespace-nowrap">
                <div>
                  <span className="text-[10px] text-[#b9b2a4] mr-1">FPS</span>
                  <span className="text-sm font-bold text-[#f7e69b]">{hud.fps}</span>
                </div>
                <span className="text-[#787268]" aria-hidden="true">/</span>
                <div>
                  <span className="text-[10px] text-[#b9b2a4] mr-1">XYZ</span>
                  <span className="text-sm font-semibold text-[#f8f6ee]">
                    {hud.x} {hud.y} {hud.z}
                  </span>
                </div>
                <span className="text-[#787268]" aria-hidden="true">/</span>
                <div>
                  <span className="text-[10px] text-[#b9b2a4] mr-1">ИЗМ</span>
                  <span className="text-sm font-semibold text-[#9be27f]">{hud.modifiedBlocks}</span>
                </div>
              </div>
              <div className="mt-1 text-[11px] text-[#cbc5b7] leading-snug whitespace-nowrap">
                WASD · Space · Shift · ЛКМ / ПКМ · 1–9
              </div>
            </div>

            {/* Top-Right Compact Utility Controls */}
            <div className="flex items-center gap-2 pointer-events-auto">
              <button
                type="button"
                tabIndex={-1}
                aria-label={muted ? 'Включить звук' : 'Выключить звук'}
                title={muted ? 'Включить звук (M)' : 'Выключить звук (M)'}
                onClick={(e) => {
                  e.currentTarget.blur();
                  onToggleMute();
                }}
                className="voxel-btn-secondary w-10 h-10 rounded-md flex items-center justify-center cursor-pointer"
              >
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
                  <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" fill="rgba(255,255,255,0.12)" />
                  {muted ? (
                    <>
                      <line x1="22" y1="9" x2="16" y2="15" />
                      <line x1="16" y1="9" x2="22" y2="15" />
                    </>
                  ) : (
                    <>
                      <path d="M15.54 8.46a5 5 0 0 1 0 7.07" />
                      <path d="M19.07 4.93a10 10 0 0 1 0 14.14" />
                    </>
                  )}
                </svg>
              </button>

              <button
                type="button"
                tabIndex={-1}
                aria-label="Сохранить мир"
                title="Сохранить мир в localStorage (F5)"
                onClick={(e) => {
                  e.currentTarget.blur();
                  onSaveWorld();
                }}
                className="voxel-btn-secondary h-10 px-3 rounded-md flex items-center gap-1.5 text-xs font-semibold cursor-pointer whitespace-nowrap shrink-0"
              >
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z" />
                  <polyline points="17 21 17 13 7 13 7 21" />
                  <polyline points="7 3 7 8 15 8" />
                </svg>
                <span>Сохранить</span>
              </button>

              <button
                type="button"
                tabIndex={-1}
                aria-label="Загрузить мир"
                title="Загрузить мир из localStorage"
                onClick={(e) => {
                  e.currentTarget.blur();
                  onLoadWorld();
                }}
                className="voxel-btn-secondary h-10 px-3 rounded-md flex items-center gap-1.5 text-xs font-semibold cursor-pointer whitespace-nowrap shrink-0"
              >
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                  <polyline points="7 10 12 15 17 10" />
                  <line x1="12" y1="15" x2="12" y2="3" />
                </svg>
                <span>Загрузить</span>
              </button>

              <button
                type="button"
                tabIndex={-1}
                aria-label="Пауза"
                title="Пауза (Esc / P)"
                onClick={(e) => {
                  e.currentTarget.blur();
                  onPause();
                }}
                className="voxel-btn-secondary w-10 h-10 rounded-md flex items-center justify-center cursor-pointer"
              >
                <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor">
                  <rect x="6" y="4" width="4" height="16" rx="1" />
                  <rect x="14" y="4" width="4" height="16" rx="1" />
                </svg>
              </button>
            </div>
          </div>

          {/* Exact Center Crosshair & Subtle Aim Readout */}
          <div className="fixed left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 pointer-events-none flex flex-col items-center">
            <svg width="24" height="24" viewBox="0 0 24 24" aria-hidden="true">
              <path
                d="M12 3v18M3 12h18"
                stroke="#141816"
                strokeWidth="4"
                strokeLinecap="square"
              />
              <path
                d="M12 4v16M4 12h16"
                stroke="#ffffff"
                strokeWidth="2"
                strokeLinecap="square"
              />
            </svg>
            {hud.targetBlockName && (
              <span className="mt-2 text-[11px] font-semibold text-[#f8f6ee] hud-stroke">
                {hud.targetBlockName}
              </span>
            )}
          </div>

          {/* Quiet non-blocking pointer-lock hint when unlocked */}
          {!hud.pointerLocked && (
            <div className="fixed top-20 left-1/2 -translate-x-1/2 pointer-events-none">
              <div className="px-3.5 py-1.5 rounded-md bg-[rgba(22,20,18,0.78)] border border-[rgba(255,248,232,0.2)] text-xs text-[#f4efe2]">
                Кликните по экрану для захвата мыши · Стрелки тоже вращают камеру
              </div>
            </div>
          )}

          {/* Bottom-Center 9-Slot Block Hotbar */}
          <div className="pb-4 px-3 flex flex-col items-center gap-2 pointer-events-none">
            <div className="flex items-center gap-2 text-xs sm:text-sm font-semibold text-[#fffef7] hud-stroke">
              <span className="font-display">{selectedDef.name}</span>
              <span className="opacity-70" aria-hidden="true">·</span>
              <span className="text-[#e7e1d1] font-medium">{selectedDef.shortRole}</span>
            </div>

            <div
              role="toolbar"
              aria-label="Панель выбора блоков"
              className="voxel-panel rounded-lg p-1.5 flex items-center gap-1.5 pointer-events-auto"
            >
              {HOTBAR_BLOCKS.map((blockId, idx) => {
                const def = BLOCK_DEFS[blockId];
                const isActive = idx === hud.selectedSlot;
                return (
                  <button
                    key={blockId}
                    type="button"
                    tabIndex={-1}
                    aria-label={`${idx + 1}: ${def.name}`}
                    aria-pressed={isActive}
                    onClick={(e) => {
                      e.currentTarget.blur();
                      onSelectSlot(idx);
                    }}
                    className={`relative w-11 h-11 sm:w-12 sm:h-12 rounded-md flex items-center justify-center cursor-pointer ${
                      isActive ? 'hotbar-slot-active' : 'hotbar-slot hover:border-[rgba(255,248,225,0.45)]'
                    }`}
                  >
                    <span className="absolute top-0.5 left-1.5 text-[10px] font-mono-hud font-bold text-[#d7d0bf]">
                      {idx + 1}
                    </span>
                    <BlockIcon blockId={blockId} size={30} />
                  </button>
                );
              })}
            </div>
          </div>
        </>
      )}

      {/* === PAUSE MODAL === */}
      {phase === 'paused' && (
        <div
          className="fixed inset-0 flex items-center justify-center p-4 pointer-events-auto"
          style={{ background: 'rgba(14, 18, 22, 0.58)' }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Пауза"
            className="voxel-panel rounded-lg w-full max-w-md p-6 text-[#f6f3e9]"
          >
            <h2 className="font-display text-2xl font-bold tracking-tight text-center text-[#fffef5]">
              Пауза
            </h2>

            {/* 3 tabular-nums stat tiles */}
            <div className="mt-4 grid grid-cols-3 gap-2.5 text-center">
              <div className="rounded-md bg-[rgba(40,37,33,0.9)] border border-[rgba(255,248,232,0.14)] px-2 py-2.5">
                <div className="text-[11px] text-[#b9b2a4]">Изменено</div>
                <div className="mt-0.5 font-mono-hud text-lg font-bold text-[#9be27f]">
                  {hud.modifiedBlocks}
                </div>
              </div>
              <div className="rounded-md bg-[rgba(40,37,33,0.9)] border border-[rgba(255,248,232,0.14)] px-2 py-2.5">
                <div className="text-[11px] text-[#b9b2a4]">Позиция</div>
                <div className="mt-0.5 font-mono-hud text-sm font-bold text-[#f7e69b] leading-7">
                  {hud.x}, {hud.y}, {hud.z}
                </div>
              </div>
              <div className="rounded-md bg-[rgba(40,37,33,0.9)] border border-[rgba(255,248,232,0.14)] px-2 py-2.5">
                <div className="text-[11px] text-[#b9b2a4]">Чанков</div>
                <div className="mt-0.5 font-mono-hud text-lg font-bold text-[#a9dbff]">
                  {hud.loadedChunks}
                </div>
              </div>
            </div>

            <div className="mt-5 flex flex-col gap-2.5">
              <button
                type="button"
                onClick={onResume}
                className="voxel-btn-primary font-display text-base font-bold py-3 rounded-md cursor-pointer"
              >
                Продолжить игру
              </button>

              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={onSaveWorld}
                  className="voxel-btn-secondary text-sm font-semibold py-2.5 rounded-md cursor-pointer"
                >
                  Сохранить мир
                </button>
                <button
                  type="button"
                  onClick={onLoadWorld}
                  className="voxel-btn-secondary text-sm font-semibold py-2.5 rounded-md cursor-pointer"
                >
                  Загрузить мир
                </button>
              </div>

              <button
                type="button"
                onClick={onResetWorld}
                className="voxel-btn-secondary text-sm font-semibold py-2.5 rounded-md cursor-pointer"
              >
                Сбросить мир
              </button>

              <button
                type="button"
                onClick={onReturnTitle}
                className="mt-1 text-sm font-medium text-[#d4cec0] hover:text-white py-2 cursor-pointer transition-colors"
              >
                Выйти в главное меню
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Subtle Toast Confirmation */}
      {toast && (
        <div className="fixed bottom-28 left-1/2 -translate-x-1/2 z-20 pointer-events-none">
          <div className="voxel-panel rounded-md px-4 py-2 text-xs sm:text-sm font-semibold text-[#f7e69b] whitespace-nowrap">
            {toast}
          </div>
        </div>
      )}
    </div>
  );
}
