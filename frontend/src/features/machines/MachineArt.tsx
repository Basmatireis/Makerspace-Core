// One line drawing per kind of machine, on the grid of Carbon's productive pictograms (32 px, one colour).
import type { ReactNode } from 'react';
import type { Art } from './machineModel';

const DRAWINGS: Record<Art, ReactNode> = {
  bambu: (
    <>
      <path d="M5 11h22v19H5zM8 14h16v13H8zM8 24h16M13 24v-3h6v3M16 14v2M14.5 16h3v1.5L16 19l-1.5-1.5zM7 11V5a1 1 0 0 1 1-1h16a1 1 0 0 1 1 1v6" />
      <circle cx="11" cy="7.5" r="1.7" />
      <circle cx="16" cy="7.5" r="1.7" />
      <circle cx="21" cy="7.5" r="1.7" />
    </>
  ),
  prusa: (
    <>
      <path d="M5 2h22v28H5zM8 5h16v17H8zM8 9h16M14.5 7.5h3V11L16 12.5 14.5 11zM8 19h16M13 19v-3.5h6V19M8 26h9" />
      <circle cx="22.5" cy="26" r="1.5" />
    </>
  ),
  laser: (
    <>
      <path d="M2 15h28v11H2zM2 15l4-9h20l4 9M7.5 12.5l2-4h13l2 4zM5 26v3M27 26v3M5 18.5h14v4H5z" />
      <circle cx="25" cy="20.5" r="1.8" />
    </>
  ),
  vinyl: (
    <>
      <path d="M2 9h28v7H2zM13 6h6v6h-6zM16 12v2.5M6 16v13h20V16M12 25.5l4-6 4 6z" />
    </>
  ),
  embroidery: (
    <>
      <path d="M3 28h26v-4H11V14h9v4h7V6H5a2 2 0 0 0-2 2zM23.5 18v6M8.5 6V2.5h3V6M15.5 6V2.5h3V6M18 21h11" />
      <circle cx="7" cy="10" r="1.3" />
    </>
  ),
  scanner: (
    <>
      <path d="M3 29h26M6 29V5h7M13 2.5h4v5h-4zM17 6l10 13M17 6v13M17 26h11v3M15.5 26h14" />
      <path d="M22.5 26c-3-1.5-3.5-5 0-6.5 3.5 1.5 3 5 0 6.5z" />
    </>
  ),
  drill: (
    <>
      <path d="M4 29h24M7 29V3h5v26M12 5h11v9H12zM15.5 14v3h4v-3M17.5 17v5M12 24h14v2H12zM23 8h3l2 4" />
      <circle cx="17.5" cy="9.5" r="1.8" />
    </>
  ),
  heat: (
    <>
      <path d="M3 29h26v-4H3zM6 25v-3h16v3M6 12h16v3H6zM14 12V8h11v17M14 8V4M10 4h8M9.5 17c-1 1 1 1.5 0 2.5M14 17c-1 1 1 1.5 0 2.5M18.5 17c-1 1 1 1.5 0 2.5" />
    </>
  ),
  screen: (
    <>
      <path d="M4 4h24v20H4zM7 7h18v14H7zM10 13h12v3H10zM14 13V9.5h4V13M10 18.5h12M2 28h28" />
    </>
  ),
  uv: (
    <>
      <path d="M2 21h28v7H2zM6 4h20v7H6zM4 21V7.5h2M28 21V7.5h-2M11 21v-3h10v3M13 11v2M16 11v4M19 11v2M6 24.5h5" />
    </>
  ),
  metal: (
    <>
      <path d="M2 23h28v4H2zM5 27v3M27 27v3M4 23V9h8v14M12 12h3v7h-3zM15 14.5h8v2h-8zM30 23v-9h-5v9M25 15.5h-2M17 23v-4h3v4" />
      <circle cx="8" cy="13.5" r="1.8" />
    </>
  ),
  bench: (
    <>
      <path d="M2 22h28M5 22v8M27 22v8M10 19l9-9 2 2-9 9zM19 10l5-5a1.4 1.4 0 0 1 2 2l-5 5M10 19l-2.5 3M16 6c-1.5-1 1-2 0-3.5M20 22v-3h6v3" />
    </>
  ),
};

/** The machine as a pictogram in the text colour, so it is quiet in lists and works in both themes. */
export const MachineArt = ({ art, size = 32 }: { art: Art; size?: number }) => (
  <svg
    className="mc-art"
    viewBox="0 0 32 32"
    width={size}
    height={size}
    fill="none"
    stroke="currentColor"
    strokeWidth={size > 48 ? 0.72 : 1}
    strokeLinejoin="round"
    aria-hidden="true"
  >
    {DRAWINGS[art]}
  </svg>
);
