import { BLOCK_DEFS, BlockId } from '../game/blocks';

interface BlockIconProps {
  blockId: BlockId;
  size?: number;
}

export function BlockIcon({ blockId, size = 30 }: BlockIconProps) {
  const def = BLOCK_DEFS[blockId] ?? BLOCK_DEFS[BlockId.GRASS];

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      fill="none"
      aria-hidden="true"
      className="shrink-0"
    >
      {/* Top diamond face */}
      <polygon
        points="16,3 28,9.5 16,16 4,9.5"
        fill={def.topColor}
        stroke="#181614"
        strokeWidth="1.4"
        strokeLinejoin="round"
      />
      {/* Left lit face */}
      <polygon
        points="4,9.5 16,16 16,29 4,22.5"
        fill={def.sideColor}
        stroke="#181614"
        strokeWidth="1.4"
        strokeLinejoin="round"
      />
      {/* Right shaded face */}
      <polygon
        points="28,9.5 16,16 16,29 28,22.5"
        fill={def.darkColor}
        stroke="#181614"
        strokeWidth="1.4"
        strokeLinejoin="round"
      />

      {/* Block-specific interior surface detail */}
      {blockId === BlockId.GRASS && (
        <>
          <polygon points="4.8,10 15.6,15.8 15.6,19.4 4.8,13.6" fill="#5da83e" />
          <polygon points="27.2,10 16.4,15.8 16.4,19.4 27.2,13.6" fill="#47852f" />
        </>
      )}

      {blockId === BlockId.WOOD && (
        <>
          <polygon points="16,6 23,9.5 16,13 9,9.5" fill="#9c7a4e" opacity="0.7" />
          <line x1="8" y1="13" x2="8" y2="23.5" stroke="#422c19" strokeWidth="1.2" />
          <line x1="12" y1="15" x2="12" y2="25.5" stroke="#422c19" strokeWidth="1.2" />
          <line x1="21" y1="14.5" x2="21" y2="25" stroke="#362213" strokeWidth="1.2" />
        </>
      )}

      {blockId === BlockId.PLANKS && (
        <>
          <line x1="4.8" y1="14" x2="15.4" y2="19.8" stroke="#7d592d" strokeWidth="1.1" />
          <line x1="4.8" y1="18.4" x2="15.4" y2="24.2" stroke="#7d592d" strokeWidth="1.1" />
          <line x1="27.2" y1="14" x2="16.6" y2="19.8" stroke="#684923" strokeWidth="1.1" />
          <line x1="27.2" y1="18.4" x2="16.6" y2="24.2" stroke="#684923" strokeWidth="1.1" />
        </>
      )}

      {blockId === BlockId.BRICK && (
        <>
          <line x1="4.8" y1="14" x2="15.4" y2="19.8" stroke="#d5ccc0" strokeWidth="1" />
          <line x1="4.8" y1="18.4" x2="15.4" y2="24.2" stroke="#d5ccc0" strokeWidth="1" />
          <line x1="27.2" y1="14" x2="16.6" y2="19.8" stroke="#c3b9ac" strokeWidth="1" />
          <line x1="27.2" y1="18.4" x2="16.6" y2="24.2" stroke="#c3b9ac" strokeWidth="1" />
          <line x1="10" y1="12.5" x2="10" y2="16.8" stroke="#d5ccc0" strokeWidth="1" />
          <line x1="22" y1="16.8" x2="22" y2="21" stroke="#c3b9ac" strokeWidth="1" />
        </>
      )}

      {blockId === BlockId.WATER && (
        <>
          <path d="M9 9.5 Q12.5 8 16 9.5 T23 9.5" stroke="#bfe7ff" strokeWidth="1.3" fill="none" />
          <path d="M11 11.5 Q14 10.5 17 11.5" stroke="#bfe7ff" strokeWidth="1.1" fill="none" opacity="0.8" />
        </>
      )}

      {blockId === BlockId.STONE && (
        <>
          <rect x="7" y="14" width="3" height="2" fill="#63696d" opacity="0.7" />
          <rect x="20" y="17" width="3" height="2" fill="#4f5458" opacity="0.7" />
        </>
      )}

      {/* Subtle top-left bevel highlight */}
      <polyline
        points="4.8,9.5 16,3.8 27.2,9.5"
        stroke="rgba(255,255,255,0.35)"
        strokeWidth="1"
        fill="none"
      />
    </svg>
  );
}
