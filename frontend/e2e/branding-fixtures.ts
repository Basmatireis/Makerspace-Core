export function defaultPublicBrandingConfiguration() {
  return {
    identity: {
      legalOrganizationName: 'HTU Graz',
      displayName: 'Makerspace',
      applicationName: 'HTU Graz Makerspace',
      tagline: null,
      funGreetings: [],
      funGreetingShare: 0,
    },
    colors: {
      primary: '#57569f',
      secondary: '#ffbf3d',
      accent: '#e76f12',
      background: '#111621',
    },
    assets: {
      logoUrl: '/brand/htumkr-symbol.png',
      compactLogoUrl: '/brand/htumkr-symbol.png',
      faviconUrl: '/brand/htumkr-symbol.png',
      applicationBackgroundUrl: '/brand/bg-makerspace.webp',
      authenticationBackgroundUrl: '/brand/bg-makerspace.webp',
    },
    legal: {
      imprint: { mode: 'internal', href: '/legal/imprint' },
      privacy: { mode: 'internal', href: '/legal/privacy' },
    },
    staySignedInDays: 30,
    version: 1,
  };
}
