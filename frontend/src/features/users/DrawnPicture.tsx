type Look = { skin: string; hair: string; shirt: string; wall: string; long?: boolean };

// Drawn for Makerspace Core. The order is part of who gets which picture: do not reorder, add or remove any lightly.
const LOOKS: Look[] = [
  { skin: '#e8b999', hair: '#4a2c1a', shirt: '#3d6e8f', wall: '#c9d6df', long: true },
  { skin: '#f2cfb3', hair: '#d9a441', shirt: '#8a3f55', wall: '#dfd8c9', long: true },
  { skin: '#d8a27c', hair: '#2a2320', shirt: '#4f7a4a', wall: '#cfd3c4' },
  { skin: '#e3b48f', hair: '#3a2618', shirt: '#5b5599', wall: '#d5dbe0' },
  { skin: '#c98f68', hair: '#1f1a17', shirt: '#a8683a', wall: '#e2ddd0', long: true },
  { skin: '#ecc3a0', hair: '#6b4a2b', shirt: '#4b5d52', wall: '#cdd5da' },
];

/** Scattered over the six, yet always the same for one person, on every page and device. */
const lookOf = (personId: string) => {
  let hash = 0;
  for (const char of personId) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  return LOOKS[hash % LOOKS.length];
};

/**
 * Stands in for the profile image of a person without one. It says nothing about the person and does not tell people
 * apart: two of them can have the same. Wherever a real image matters, the person still counts as having none.
 */
export function DrawnPicture({ personId, className, label }: { personId: string; className: string; label?: string }) {
  const { skin, hair, shirt, wall, long } = lookOf(personId);
  return (
    <svg
      className={className}
      viewBox="0 0 64 64"
      role={label ? 'img' : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      data-drawn-picture=""
    >
      <path fill={wall} d="M0 0h64v64H0z" />
      {long && <path fill={hair} d="M16 28a16 16 0 0 1 32 0v22H16z" />}
      <path fill={shirt} d="M8 64c0-13 10-18 24-18s24 5 24 18z" />
      <rect fill={skin} x="27" y="38" width="10" height="12" rx="5" />
      <ellipse fill={skin} cx="32" cy="29" rx="11" ry="13" />
      <path fill={hair} d="M20 27c0-10 5-14 12-14s12 4 12 14c-4-1-7-4-9-7-3 4-9 6-15 7z" />
    </svg>
  );
}
