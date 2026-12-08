export const visualTokens = {
  profile: 'cinematic-glass',
  colors: {
    ink: '#05070b', glass: 'rgba(255,255,255,0.08)', glassStrong: 'rgba(255,255,255,0.14)',
    border: 'rgba(255,255,255,0.18)', text: '#f7f8fb', muted: 'rgba(247,248,251,0.68)',
  },
  typography: {
    display: '"Syne", "Plus Jakarta Sans", system-ui, sans-serif',
    body: '"Plus Jakarta Sans", Inter, system-ui, sans-serif',
  },
  radius: { sm: 12, md: 20, lg: 32, pill: 999 },
  motion: { fast: 160, normal: 320, slow: 720 },
  performance: { enableWebGL: true, maxPixelRatio: 1.75, disableOnSaveData: true },
} as const;

/** Brand profiles are starting points, never permission to overwrite approved identity. */
export const brandVisualProfiles = {
  'izakhono-global': {
    label: 'IZAKHONO Global',
    colors: { background: '#07111d', surface: '#10243a', primary: '#d6ad54', secondary: '#3c9fe8', accent: '#6de0e7', text: '#f7f8fb', muted: '#aab8c8' },
    typography: { display: '"Syne", sans-serif', body: '"Plus Jakarta Sans", sans-serif' },
    treatment: 'premium-african-futurist',
  },
  'entertainment-cinematic': {
    label: 'Entertainment & Streaming',
    colors: { background: '#08090d', surface: '#17191f', primary: '#d7ad54', secondary: '#dce7f4', accent: '#57c7d4', text: '#ffffff', muted: '#aeb5c1' },
    typography: { display: '"Syne", sans-serif', body: '"Plus Jakarta Sans", sans-serif' },
    treatment: 'cinematic-editorial',
  },
  'education-teal': {
    label: 'Education & Learning',
    colors: { background: '#f5fbfa', surface: '#ffffff', primary: '#087f8c', secondary: '#13a58b', accent: '#d5ad46', text: '#17343a', muted: '#61777a' },
    typography: { display: '"Plus Jakarta Sans", sans-serif', body: '"Plus Jakarta Sans", sans-serif' },
    treatment: 'bright-trustworthy-human',
  },
  'music-vibrant': {
    label: 'Music & Culture',
    colors: { background: '#100d1c', surface: '#211832', primary: '#bd74ff', secondary: '#ff805c', accent: '#58d9e9', text: '#ffffff', muted: '#c1b7d2' },
    typography: { display: '"Syne", sans-serif', body: '"Plus Jakarta Sans", sans-serif' },
    treatment: 'high-energy-performance',
  },
  'fintech-trust': {
    label: 'Finance & Professional Services',
    colors: { background: '#0c1720', surface: '#142633', primary: '#58c7a5', secondary: '#d5ad54', accent: '#71b9ed', text: '#f7fafc', muted: '#aab8c2' },
    typography: { display: '"Plus Jakarta Sans", sans-serif', body: '"Plus Jakarta Sans", sans-serif' },
    treatment: 'clear-confident-trust',
  },
  'security-command': {
    label: 'Security & Command',
    colors: { background: '#090e14', surface: '#151f2a', primary: '#e0b454', secondary: '#57c5d8', accent: '#85d6a5', text: '#f5f7fa', muted: '#9eacba' },
    typography: { display: '"Syne", sans-serif', body: '"Plus Jakarta Sans", sans-serif' },
    treatment: 'precision-command-interface',
  },
  'luxury-fashion': {
    label: 'Luxury Fashion & Lifestyle',
    colors: { background: '#080808', surface: '#181818', primary: '#c7a66b', secondary: '#d6d6d6', accent: '#c6283d', text: '#ffffff', muted: '#b7b7b7' },
    typography: { display: '"Syne", sans-serif', body: '"Plus Jakarta Sans", sans-serif' },
    treatment: 'luxury-editorial-product',
  },
} as const;

export type BrandVisualProfileName = keyof typeof brandVisualProfiles;
export type VisualProfile = 'cinematic-glass' | 'semantic-static';
