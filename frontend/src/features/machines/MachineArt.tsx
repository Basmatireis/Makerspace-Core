// One line drawing per kind of machine and place, on the grid of Carbon's productive pictograms (32 px, one colour).
import type { ReactNode } from 'react';
import type { ItemIcon } from '../../api/generated/models';

const DRAWINGS: Record<ItemIcon, ReactNode> = {
  printer_closed: (
    <>
      <path d="M5 11h22v19H5zM8 14h16v13H8zM8 24h16M13 24v-3h6v3M16 14v2M14.5 16h3v1.5L16 19l-1.5-1.5zM7 11V5a1 1 0 0 1 1-1h16a1 1 0 0 1 1 1v6" />
      <circle cx="11" cy="7.5" r="1.7" />
      <circle cx="16" cy="7.5" r="1.7" />
      <circle cx="21" cy="7.5" r="1.7" />
    </>
  ),
  printer_open: (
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
  vinyl_cutter: (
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
  // The object in the frame of the scan.
  scanner: (
    <path d="M2 8V2h6M24 2h6v6M30 24v6h-6M8 30H2v-6M16 6l8.5 4.5v10L16 25l-8.5-4.5v-10zM7.5 10.5 16 15l8.5-4.5M16 15v10M2 16h3M27 16h3" />
  ),
  drill: (
    <>
      <path d="M4 29h24M7 29V3h5v26M12 5h11v9H12zM15.5 14v3h4v-3M17.5 17v5M12 24h14v2H12zM23 8h3l2 4" />
      <circle cx="17.5" cy="9.5" r="1.8" />
    </>
  ),
  heat_press: (
    <>
      <path d="M3 29h26v-4H3zM6 25v-3h16v3M6 12h16v3H6zM14 12V8h11v17M14 8V4M10 4h8M9.5 17c-1 1 1 1.5 0 2.5M14 17c-1 1 1 1.5 0 2.5M18.5 17c-1 1 1 1.5 0 2.5" />
    </>
  ),
  screen_printing: (
    <>
      <path d="M4 4h24v20H4zM7 7h18v14H7zM10 13h12v3H10zM14 13V9.5h4V13M10 18.5h12M2 28h28" />
    </>
  ),
  uv_printer: (
    <>
      <path d="M2 21h28v7H2zM6 4h20v7H6zM4 21V7.5h2M28 21V7.5h-2M11 21v-3h10v3M13 11v2M16 11v4M19 11v2M6 24.5h5" />
    </>
  ),
  lathe: (
    <>
      <path d="M2 23h28v4H2zM5 27v3M27 27v3M4 23V9h8v14M12 12h3v7h-3zM15 14.5h8v2h-8zM30 23v-9h-5v9M25 15.5h-2M17 23v-4h3v4" />
      <circle cx="8" cy="13.5" r="1.8" />
    </>
  ),
  // Tools on the wall, a vice on the worktop, drawers below.
  workbench: (
    <path d="M6 2h20v11H6zM9 4.5h6V7H9zM11.2 7h1.6v4h-1.6zM19 4.5v2.5a2 2 0 0 0 1.2 1.8V11h1.6V8.8A2 2 0 0 0 23 7V4.5M19 4.5h1V7h2V4.5h1M2 18h28v3H2zM4 21v9h3v-9M25 21v9h3v-9M16 21h9v6h-9zM19 24h3M4 18v-3h3v3M10 18v-3h3v3M7 16.5h3M13 16.5h3.5M16.5 15v3" />
  ),
  printer_rack: (
    <path d="M4 2v28M28 2v28M4 14.5h24M4 27.5h24M8 4h16v10.5H8zM10.5 6.5h11v5.5h-11zM16 6.5v2M15 8.5h2l-1 1.3zM13.5 12v-1h5v1M8 17h16v10.5H8zM10.5 19.5h11V25h-11zM16 19.5v2M15 21.5h2l-1 1.3zM13.5 25v-1h5v1" />
  ),
  shelf: (
    <path d="M4 2v28M28 2v28M4 10h24M4 19h24M4 28h24M7 5h8v5H7zM10 7h2M18 3.5h3V10h-3zM21 5h3v5h-3zM7 14h5v5H7zM15 12.5h10V19H15zM18.5 15h3M8 22.5h9V28H8zM11 25h3M20 24h5v4h-5z" />
  ),
  cupboard: <path d="M5 2h22v26H5zM16 2v26M14 13v4M18 13v4M7.5 28v2M24.5 28v2M8 5.5h5M8 7.5h5M19 5.5h5M19 7.5h5" />,
  // The station with its display, and the iron in its stand.
  soldering: (
    <path d="M2 14h13v13H2zM4.5 16.5h8v4h-8zM5 24h2M10 22.8a1.3 1.3 0 1 1 0 2.6 1.3 1.3 0 0 1 0-2.6zM2 30h28M18 30l2-3h8l2 3M24.5 27l-3.5-9M19 18.8l4.5-1.8M20 18.4l-1.6-4.2 2.6-1L22.6 17.4M18.8 14l-3.6-9.4a1.1 1.1 0 0 1 2-.8l3.6 9.4M21.8 18l1.7 4.5M16 3.5C12 1 8 4 8 8v6" />
  ),
  computer: <path d="M7 3h18v12H7zM16 15v4M12 19h8M2 21h28v3H2zM4 24v6M28 24v6M10 6h7M10 8.5h4M10 11h9" />,
  woodworking: (
    <path d="M2 24h28v5H2zM5 26.5h9M17 26.5h5M3 20.5 21.5 9l3 5L8 21.5zM21.5 9l3.5-4.5 4.5 1.5v5l-5 3M25.5 7.5l1.5.500v1.8l-1.8 1M5 20.6l.8 1.9 1.5-1 .7 1.4" />
  ),
  // A spray can at work.
  painting: (
    <path d="M12 13h12v17H12zM12 17h12M12 26h12M14 13c0-2 1-3.5 2.5-3.5h3c1.5 0 2.5 1.5 2.5 3.5M16 9.5V6h4v3.5M16 7.5h1.5M13.5 7.5h-1M13 5l-1-.5M13 10l-1 .5M9.5 7.5h-1M9.5 4l-1-.5M9.5 11l-1 .5M5.5 7.5h-1M5.5 2.7l-1-.5M5.5 12.3l-1 .5" />
  ),
  sewing: (
    <path d="M2 24h28v5H2zM27 24V8a2 2 0 0 0-2-2H7a2 2 0 0 0-2 2v7h6v-4h9v13M8 15v6M6.5 21h3M4 24v-1.5h9V24M12 6V3h4v3M11.5 3h5M23.5 11a1.5 1.5 0 1 1 0 3 1.5 1.5 0 0 1 0-3zM30 10v5M27 12.5h3" />
  ),
  bicycle: (
    <path d="M8 16a6 6 0 1 1 0 12 6 6 0 0 1 0-12zM24 16a6 6 0 1 1 0 12 6 6 0 0 1 0-12zM8 22l4.5-10h8L16 22zM12.5 12 16 22M24 22 19.5 8H23M11.5 9.5h-2M14 9.5H9.5M12.5 12l-1-2.5" />
  ),
  photo: (
    <path d="M6 5h5l1.5-2.5h7L21 5h5v12H6zM16 7a4 4 0 1 1 0 8 4 4 0 0 1 0-8zM16 9a2 2 0 1 1 0 4 2 2 0 0 1 0-4zM23 7.5h1M13 17v2h6v-2M15 19 9 30M16 19v11M17 19l6 11" />
  ),
  table: <path d="M7 15h18v3H7zM10 18v11M22 18v11M2 11v18M2 21h5v8M30 11v18M30 21h-5v8M12 15l-2-7h9l2 7M14.5 11.5h2" />,
  sofa: (
    <path d="M7 15V9a3 3 0 0 1 3-3h12a3 3 0 0 1 3 3v6M16 6v13M7 19h18M2 17a2.5 2.5 0 0 1 5 0v5h18v-5a2.5 2.5 0 0 1 5 0v9H2zM5 26v3M27 26v3" />
  ),
  coffee: (
    <path d="M5 12h18v9a6 6 0 0 1-6 6h-6a6 6 0 0 1-6-6zM23 14h2.5a3.5 3.5 0 0 1 0 7H23M3 30h22M10 9c-1.5-1.5 1.5-3 0-5M14 9c-1.5-1.5 1.5-3 0-5M18 9c-1.5-1.5 1.5-3 0-5" />
  ),
  sink: (
    <path d="M2 17h28v3H2zM5 20v5a4 4 0 0 0 4 4h14a4 4 0 0 0 4-4v-5M20 17V8a4 4 0 0 0-8 0v2h3V8a1 1 0 0 1 2 0v9M22 17v-3h4v3M24 14v-2M13.5 12v3" />
  ),
  waste: (
    <path d="M4 7h24M12 7V4h8v3M6 7l2 23h16l2-23M16 12l3.5 5.5h-7zM11.5 20l-1.5 3 1.5 2.5h3M20.5 20l1.5 3-1.5 2.5h-3" />
  ),
  // Sheets standing upright and tubes.
  materials: (
    <path d="M2 28h28M3 28V9l9-5v19l-6 5M6 28V11l9-5v17l-5.5 5M9 28V13l9-5v15l-6 5H9zM21 12h3.5v16H21zM26 8h3v20h-3zM21 14.5h3.5M26 10.5h3" />
  ),
  room: <path d="M2 29h28M7 29V3h18v26M10 29V6l10 3v23l-10-3M17 18.5v2.5" />,
  // Two screens on one long desk, the computer below.
  desk_pcs: (
    <path d="M3 5h12v9H3zM17 5h12v9H17zM9 14v4M23 14v4M6 18h6M20 18h6M1 20h30v3H1zM3 23v7M29 23v7M13 23h6v7h-6zM15 25h2M5.5 8h5M5.5 10.5h3M19.5 8h5M19.5 10.5h3" />
  ),
  drawers: (
    <path d="M6 2h20v26H6zM6 8.5h20M6 15h20M6 21.5h20M13.5 5.2h5M13.5 11.8h5M13.5 18.2h5M13.5 24.8h5M8.5 28v2M23.5 28v2" />
  ),
  toolbox: <path d="M2 12h28v15H2zM2 18h28M11 12V7h10v5M13.5 12V9.5h5V12M7 16.5h4v4H7zM21 16.5h4v4h-4z" />,
  box: <path d="M3 9l13-6 13 6v14l-13 6-13-6zM3 9l13 6 13-6M16 15v14M9.5 6l13 6v5" />,
  // Printing out of a bath of resin, under a hood.
  resin_printer: (
    <path d="M7 2h18v18H7zM5 20h22v10H5zM16 2v5M12 7h8v2h-8zM13.5 9l-.5 4.5h6L18.5 9M10 16h12v4H10zM13 25h6M22.5 25h1" />
  ),
  saw: (
    <path d="M2 17h28v3H2zM5 20v10M27 20v10M5 25h22M10 17a6 6 0 0 1 12 0M10.3 15 9 13.8M11.8 12.7l-.8-1.6M14.3 11.3 14.2 9.5M17.3 11.2l.8-1.7M20 12.5l1.5-1M21.6 14.8l1.8-.3M16 15.5v1.5M25 17v-6M25 11h3" />
  ),
  vacuum: (
    <path d="M6 12h15v14H6zM6 16h15M8 12c0-4 2-6 5.5-6s5.5 2 5.5 6M11.5 6V4h4v2M8.5 26a2 2 0 1 0 0 4 2 2 0 0 0 0-4zM18.5 26a2 2 0 1 0 0 4 2 2 0 0 0 0-4zM21 19h2c5 0 1-14 6-14v17M27 28l2-6 2 6zM11 21h5" />
  ),
  measuring: (
    <path d="M2 6h28v19H2zM5 9h15v13H5zM5 15.5h2.5l2-4 3.5 8 2.5-6 1 2H20M23.5 10.5h3M25 14a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3zM23.5 20.5h3M6 25v2.5M26 25v2.5" />
  ),
  paper_printer: (
    <path d="M8 11V3h16v8M3 11h26v12h-5M8 23H3V11M8 18h16v11H8zM11 21.5h10M11 25h7M24.5 14.5h1.5M11 6.5h10" />
  ),
  oven: (
    <path d="M4 3h24v26H4zM4 9h24M8 13h16v11H8zM8 20h16M8 6h1M11 6h1M20 6h4M12 15.5c-1 1 1 1.5 0 2.5M16 15.5c-1 1 1 1.5 0 2.5M20 15.5c-1 1 1 1.5 0 2.5" />
  ),
  // A box with a window, a panel and a lamp: any machine.
  machine: (
    <path d="M3 9h26v18H3zM6 12h13v10H6zM22 12h4v4h-4zM22 19h1M25 19h1M22 22h4M6 27v3M26 27v3M24 9V6M22.5 3h3v3h-3zM9.5 19l3-4 3 4" />
  ),
};

/** The machine as a pictogram in the text colour, so it is quiet in lists and works in both themes. */
export const MachineArt = ({ art, size = 32 }: { art: ItemIcon; size?: number }) => (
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
