import React, { useState } from 'react';
import { Globe, LogIn, LogOut } from 'lucide-react';
import { ELEMENT_VISUALS, SIGIL_COVER_IMAGES } from '../engine/sigilRegistry';
import type { ElementId } from '../engine/types';
import type { PlayerProfile } from '../services/firebase';
import type { MatchSettings } from './MatchSetupModal';
import {
  ConcordanceBookIcon,
  ElementPixelIcon,
  FullscreenPixelIcon,
  WizardSprite,
} from './PixelIcons';

interface HomeScreenProps {
  matchSettings: MatchSettings;
  hasActiveMatch: boolean;
  muted: boolean;
  isFullscreen: boolean;
  nickname: string;
  signedInUser: { uid: string; email: string | null } | null;
  playerProfile: PlayerProfile | null;
  authBusy: boolean;
  onChangeNickname: (next: string) => void;
  onGoogleSignIn: () => void;
  onGoogleSignOut: () => void;
  onOpenOnlineHub: () => void;
  onStartSetup: () => void;
  onQuickPlay: () => void;
  onStartTutorial: () => void;
  onResumeMatch: () => void;
  onOpenConcordance: () => void;
  onToggleMute: () => void;
  onToggleFullscreen: () => void;
}

const CREST_ELEMENTS: Array<{ id: ElementId; ml: string }> = [
  { id: 'FIRE', ml: 'eff-fire' },
  { id: 'WATER', ml: 'eff-water' },
  { id: 'EARTH', ml: 'eff-earth' },
  { id: 'AIR', ml: 'eff-air' },
];

export const HomeScreen: React.FC<HomeScreenProps> = ({
  matchSettings,
  hasActiveMatch,
  muted,
  isFullscreen,
  nickname,
  signedInUser,
  playerProfile,
  authBusy,
  onChangeNickname,
  onGoogleSignIn,
  onGoogleSignOut,
  onOpenOnlineHub,
  onStartSetup,
  onQuickPlay,
  onStartTutorial,
  onResumeMatch,
  onOpenConcordance,
  onToggleMute,
  onToggleFullscreen,
}) => {
  const [imgErrors, setImgErrors] = useState<Record<string, boolean>>({});
  const [nameDraft, setNameDraft] = useState(nickname);

  const commitName = () => {
    const t = nameDraft.trim();
    if (t && t !== nickname) {
      onChangeNickname(t);
    } else {
      setNameDraft(nickname);
    }
  };

  return (
    <div
      className="relative w-full overflow-hidden bg-white text-[#111] select-none flex flex-col"
      style={{ height: 'var(--app-h, 100svh)' }}
    >
      {/* Top Duelist Split Bar (Crimson P1 / Cobalt P2) */}
      <div aria-hidden="true" className="relative z-20 w-full h-1.5 flex shrink-0">
        <div className="w-1/2 h-full bg-[#d62828]" />
        <div className="w-1/2 h-full bg-[#1d4ed8]" />
      </div>

      {/* Full-Bleed Retro Pixel Arena Backdrop */}
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 z-0">
        <svg
          className="absolute inset-0 w-full h-full"
          viewBox="0 0 400 300"
          preserveAspectRatio="xMidYMax slice"
        >
          {/* Pixel Clouds */}
          <g fill="#ececec">
            <rect x="24" y="34" width="64" height="12" />
            <rect x="38" y="24" width="36" height="12" />
            <rect x="12" y="46" width="88" height="8" />
            <rect x="278" y="54" width="72" height="12" />
            <rect x="292" y="44" width="42" height="12" />
            <rect x="266" y="66" width="96" height="8" />
          </g>
          {/* Distant Pixel Castle Silhouette */}
          <g fill="#e0e0e0" transform="translate(0,-16)">
            <rect x="148" y="156" width="16" height="62" />
            <rect x="144" y="148" width="24" height="10" />
            <rect x="170" y="178" width="44" height="40" />
            <rect x="176" y="172" width="8" height="6" />
            <rect x="200" y="172" width="8" height="6" />
            <rect x="220" y="162" width="16" height="56" />
            <rect x="216" y="154" width="24" height="10" />
            <rect x="184" y="194" width="14" height="24" fill="#d0d0d0" />
          </g>
        </svg>

        {/* Pixel Ground Plane */}
        <div className="absolute left-0 right-0 top-[89%] sm:top-[72%] bottom-0 bg-[#e9e9e9]">
          <svg className="w-full h-full" preserveAspectRatio="none">
            <defs>
              <pattern
                id="title-arena-dots"
                width="24"
                height="16"
                patternUnits="userSpaceOnUse"
              >
                <rect x="4" y="4" width="4" height="4" fill="#bdbdbd" />
                <rect x="16" y="12" width="4" height="4" fill="#bdbdbd" />
              </pattern>
            </defs>
            <rect width="100%" height="100%" fill="url(#title-arena-dots)" />
          </svg>
        </div>
        <div className="absolute left-0 right-0 top-[89%] sm:top-[72%] h-[4px] bg-[#111]" />

        {/* Player 1 Wizard Standing on Left Horizon */}
        <div className="absolute left-[18%] sm:left-[10%] lg:left-[15%] bottom-[5%] sm:bottom-[28%] flex flex-col items-center">
          <div className="animate-mage-idle-bob">
            <WizardSprite
              playerIndex={0}
              className="w-[54px] h-[76px] sm:w-[84px] sm:h-[120px] md:w-[96px] md:h-[136px]"
            />
          </div>
        </div>

        {/* Player 2 Wizard Standing on Right Horizon */}
        <div className="absolute right-[18%] sm:right-[10%] lg:right-[15%] bottom-[5%] sm:bottom-[28%] flex flex-col items-center">
          <div className="animate-mage-idle-bob" style={{ animationDelay: '320ms' }}>
            <WizardSprite
              playerIndex={1}
              className="w-[54px] h-[76px] sm:w-[84px] sm:h-[120px] md:w-[96px] md:h-[136px]"
            />
          </div>
        </div>
      </div>

      {/* Top Corner Controls: Player Identity (Left) + SFX & Fullscreen (Right) */}
      <div className="relative z-20 flex flex-wrap items-center justify-between gap-3 px-3.5 sm:px-6 pt-3.5 sm:pt-4 shrink-0">
        {/* Compact Guest Nickname + Optional Google Sign-In */}
        <div className="flex items-center gap-2.5 sm:gap-3">
          <div className="h-[38px] sm:h-[40px] flex items-center border-[3px] border-[#111] bg-white/95 px-2.5 pixel-shadow-sm gap-2">
            <input
              type="text"
              value={nameDraft}
              maxLength={16}
              onChange={(e) => setNameDraft(e.target.value)}
              onBlur={commitName}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  commitName();
                  (e.target as HTMLInputElement).blur();
                }
              }}
              aria-label="Your duelist nickname"
              className="w-[92px] sm:w-[116px] bg-transparent font-px text-[8px] text-[#111] focus:outline-none"
            />
            {signedInUser && playerProfile && (
              <span className="text-[14px] text-[#1d4ed8] tabular-nums whitespace-nowrap border-l border-[#d4d4d8] pl-1.5">
                {playerProfile.wins}W-{playerProfile.losses}L
              </span>
            )}
          </div>

          {signedInUser ? (
            <button
              type="button"
              disabled={authBusy}
              onClick={onGoogleSignOut}
              title="Sign out of Google"
              className="h-[38px] sm:h-[40px] font-px text-[7.5px] px-2.5 border-[3px] border-[#111] bg-white/95 hover:bg-[#fef2f2] text-[#111] pixel-shadow-sm inline-flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Sign Out</span>
            </button>
          ) : (
            <button
              type="button"
              disabled={authBusy}
              onClick={onGoogleSignIn}
              title="Optional Google Sign-In to save career wins"
              className="h-[38px] sm:h-[40px] font-px text-[7.5px] px-2.5 sm:px-3 border-[3px] border-[#111] bg-white/95 hover:bg-[#eff6ff] text-[#1d4ed8] pixel-shadow-sm inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <LogIn className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">{authBusy ? '…' : 'Sign In'}</span>
            </button>
          )}
        </div>

        <div className="flex items-center gap-2.5 sm:gap-3">
          <button
            type="button"
            onClick={onToggleMute}
            className="h-[38px] sm:h-[40px] font-px text-[8px] px-3 border-[3px] border-[#111] bg-white/95 text-[#111] hover:bg-[#f4f4f5] pixel-shadow-sm inline-flex items-center justify-center whitespace-nowrap cursor-pointer"
          >
            {muted ? 'SFX Off' : 'SFX On'}
          </button>
          <button
            type="button"
            onClick={onToggleFullscreen}
            aria-label={isFullscreen ? 'Exit fullscreen' : 'Enter fullscreen'}
            title={isFullscreen ? 'Exit Fullscreen' : 'Enter Fullscreen'}
            className="h-[38px] sm:h-[40px] font-px text-[8px] px-2.5 sm:px-3 border-[3px] border-[#111] bg-white/95 text-[#111] hover:bg-[#f4f4f5] pixel-shadow-sm inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer"
          >
            <FullscreenPixelIcon isFullscreen={isFullscreen} className="w-3.5 h-3.5 shrink-0" />
            <span className="hidden sm:inline">{isFullscreen ? 'Exit Full' : 'Fullscreen'}</span>
          </button>
        </div>
      </div>

      {/* Centered Game Title Emblem + Balanced Gap + Arcade Menu Stack */}
      <main className="relative z-10 flex-1 flex flex-col items-center justify-center px-4 pt-4 sm:pt-0 pb-[112px] sm:pb-8 gap-10 sm:gap-6">
        {/* Game Logo Lockup */}
        <div className="flex flex-col items-center text-center gap-3.5 sm:gap-3">
          {/* 4 Elemental Sigil Crest Row */}
          <div className="flex items-center justify-center gap-3.5 sm:gap-4">
            {CREST_ELEMENTS.map(({ id, ml }) => {
              const vis = ELEMENT_VISUALS[id];
              return (
                <div
                  key={id}
                  className="w-10 h-10 sm:w-11 sm:h-11 border-[3px] border-[#111] bg-white p-1 flex items-center justify-center"
                  style={{ boxShadow: `3px 3px 0 ${vis.primaryColor}` }}
                >
                  {!imgErrors[ml] ? (
                    <img
                      src={SIGIL_COVER_IMAGES[ml]}
                      alt={`${vis.name} sigil`}
                      referrerPolicy="no-referrer"
                      onError={() => setImgErrors((prev) => ({ ...prev, [ml]: true }))}
                      className="w-full h-full object-contain"
                    />
                  ) : (
                    <ElementPixelIcon element={id} className="w-5 h-5" />
                  )}
                </div>
              );
            })}
          </div>

          <h1
            className="font-px text-[26px] sm:text-[38px] md:text-[46px] leading-tight text-[#111] tracking-tight"
            style={{
              textShadow: '4px 4px 0 #ffffff, 7px 7px 0 #d62828',
            }}
          >
            GLYPH MANIA
          </h1>

          <p className="inline-flex flex-wrap items-center justify-center gap-x-1.5 gap-y-0.5 text-[15px] sm:text-[19px] leading-snug text-[#333] bg-white/90 border-2 border-[#111] px-3 py-1 tabular-nums">
            <span className="whitespace-nowrap">2-Player Spell Duel</span>
            <span aria-hidden="true">·</span>
            <span className="whitespace-nowrap">
              {matchSettings.castTimeSec}s Cast · {matchSettings.startingHp} HP
            </span>
          </p>
        </div>

        {/* Arcade Menu Button Stack */}
        <div className="w-full max-w-[330px] sm:max-w-[360px] flex flex-col gap-2.5">
          {hasActiveMatch && (
            <button
              type="button"
              onClick={onResumeMatch}
              className="pixel-btn w-full bg-[#15803d] hover:bg-[#166534] text-white text-[10.5px] min-h-[48px] px-5 whitespace-nowrap cursor-pointer"
            >
              Resume Local Duel →
            </button>
          )}

          <button
            type="button"
            onClick={onOpenOnlineHub}
            className="pixel-btn w-full bg-[#1d4ed8] hover:bg-[#1e40af] text-white text-[11px] sm:text-[12px] min-h-[54px] px-5 inline-flex items-center justify-center gap-2 whitespace-nowrap cursor-pointer"
          >
            <Globe className="w-4 h-4 shrink-0" />
            <span>Online Duel</span>
          </button>

          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={onStartSetup}
              className="pixel-btn w-full bg-[#d62828] hover:bg-[#b91c1c] text-white text-[9.5px] min-h-[48px] px-3 whitespace-nowrap cursor-pointer"
            >
              Local Setup
            </button>

            <button
              type="button"
              onClick={onQuickPlay}
              className="pixel-btn w-full bg-[#111] hover:bg-[#27272a] text-white text-[9.5px] min-h-[48px] px-3 whitespace-nowrap cursor-pointer"
            >
              Quick Local
            </button>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={onStartTutorial}
              className="pixel-btn w-full bg-[#fef3c7] hover:bg-[#fde68a] text-[#111] text-[9.5px] min-h-[46px] px-3 whitespace-nowrap cursor-pointer"
            >
              Tutorial
            </button>

            <button
              type="button"
              onClick={onOpenConcordance}
              className="pixel-btn w-full bg-white hover:bg-[#f4f4f5] text-[#111] text-[9px] min-h-[46px] px-3 inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              <ConcordanceBookIcon className="w-4 h-4 shrink-0" />
              <span>Concordance</span>
            </button>
          </div>
        </div>
      </main>
    </div>
  );
};
