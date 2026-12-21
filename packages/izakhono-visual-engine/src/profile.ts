import { brandVisualProfiles, type BrandVisualProfileName } from './tokens';

export type VisualProfileName =
  | 'cinematic-glass' | 'semantic-static' | 'african-futurist'
  | 'entertainment-cinematic' | 'education-teal' | 'music-vibrant'
  | 'fintech-trust' | 'security-command' | 'luxury-fashion';

export interface VisualProfile {
  name: VisualProfileName;
  webgl: 'progressive' | 'off';
  motion: 'adaptive' | 'reduced';
  glass: 'soft' | 'medium' | 'strong' | 'off';
  liquidLogo: boolean;
  fallback: 'semantic-static';
  brandProfile?: BrandVisualProfileName;
}

const PROFILES: Record<VisualProfileName, VisualProfile> = {
  'cinematic-glass': { name: 'cinematic-glass', webgl: 'progressive', motion: 'adaptive', glass: 'medium', liquidLogo: true, fallback: 'semantic-static' },
  'semantic-static': { name: 'semantic-static', webgl: 'off', motion: 'reduced', glass: 'off', liquidLogo: false, fallback: 'semantic-static' },
  'african-futurist': { name: 'african-futurist', webgl: 'progressive', motion: 'adaptive', glass: 'medium', liquidLogo: true, fallback: 'semantic-static', brandProfile: 'izakhono-global' },
  'entertainment-cinematic': { name: 'entertainment-cinematic', webgl: 'progressive', motion: 'adaptive', glass: 'strong', liquidLogo: true, fallback: 'semantic-static', brandProfile: 'entertainment-cinematic' },
  'education-teal': { name: 'education-teal', webgl: 'off', motion: 'adaptive', glass: 'soft', liquidLogo: false, fallback: 'semantic-static', brandProfile: 'education-teal' },
  'music-vibrant': { name: 'music-vibrant', webgl: 'progressive', motion: 'adaptive', glass: 'medium', liquidLogo: true, fallback: 'semantic-static', brandProfile: 'music-vibrant' },
  'fintech-trust': { name: 'fintech-trust', webgl: 'off', motion: 'adaptive', glass: 'soft', liquidLogo: false, fallback: 'semantic-static', brandProfile: 'fintech-trust' },
  'security-command': { name: 'security-command', webgl: 'off', motion: 'adaptive', glass: 'medium', liquidLogo: false, fallback: 'semantic-static', brandProfile: 'security-command' },
  'luxury-fashion': { name: 'luxury-fashion', webgl: 'progressive', motion: 'adaptive', glass: 'soft', liquidLogo: true, fallback: 'semantic-static', brandProfile: 'luxury-fashion' },
};

export function resolveVisualProfile(name: VisualProfileName = 'cinematic-glass'): VisualProfile {
  return PROFILES[name] ?? PROFILES['semantic-static'];
}
export function visualProfileNames(): VisualProfileName[] {
  return Object.keys(PROFILES) as VisualProfileName[];
}
export function resolveBrandVisualProfile(name: BrandVisualProfileName) {
  return brandVisualProfiles[name];
}
