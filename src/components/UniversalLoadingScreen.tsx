import React, { useEffect, useState } from 'react';
import { HomeCardPixelEmblem } from './PixelIcons';

interface UniversalLoadingScreenProps {
  visible: boolean;
  title?: string;
  message?: string;
  detail?: string;
}

export const UniversalLoadingScreen: React.FC<UniversalLoadingScreenProps> = ({
  visible,
  title = 'GLYPH MANIA',
  message = 'Preparing Study…',
  detail,
}) => {
  const [rendered, setRendered] = useState(visible);

  useEffect(() => {
    if (visible) {
      setRendered(true);
      return;
    }
    const timer = window.setTimeout(() => {
      setRendered(false);
    }, 280);
    return () => window.clearTimeout(timer);
  }, [visible]);

  if (!rendered) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      aria-label={message}
      className={`fixed inset-0 z-[100] flex items-center justify-center p-4 bg-[#14100c] text-[#f3e8d6] transition-opacity duration-250 ease-out ${
        visible ? 'opacity-100 pointer-events-auto' : 'opacity-0 pointer-events-none'
      }`}
      style={{
        backgroundImage:
          'radial-gradient(ellipse 64% 54% at 50% 48%, rgba(244, 198, 112, 0.14) 0%, rgba(168, 118, 48, 0.05) 48%, rgba(10, 7, 4, 0.94) 100%)',
      }}
    >
      <div className="relative w-full max-w-[330px] border-[4px] border-[#9a7e5c] bg-[#201710] px-6 py-7 text-center shadow-[6px_6px_0_#070402]">
        {/* Crisp pixel-art corner brass studs */}
        <span aria-hidden="true" className="absolute top-1.5 left-1.5 w-1.5 h-1.5 bg-[#c6984b]" />
        <span aria-hidden="true" className="absolute top-1.5 right-1.5 w-1.5 h-1.5 bg-[#c6984b]" />
        <span aria-hidden="true" className="absolute bottom-1.5 left-1.5 w-1.5 h-1.5 bg-[#c6984b]" />
        <span aria-hidden="true" className="absolute bottom-1.5 right-1.5 w-1.5 h-1.5 bg-[#c6984b]" />

        {/* Framed Diamond Crest */}
        <div className="mx-auto w-14 h-14 border-[3px] border-[#c6984b] bg-[#2a1d13] flex items-center justify-center shadow-[3px_3px_0_#0a0704]">
          <HomeCardPixelEmblem className="w-8 h-8 text-[#fff0c4] animate-home-card-glow" />
        </div>

        <div className="mt-4 font-px text-[12px] tracking-[0.08em] text-[#f4d18b]">
          {title}
        </div>

        <p className="mt-2 font-vt text-[22px] leading-none text-[#efe0c2] tracking-wide">
          {message}
        </p>

        {detail && (
          <p className="mt-1.5 text-[14px] text-[#cbb89d]/85 leading-snug">{detail}</p>
        )}

        {/* Stepped Pixel-Art Progress Bar */}
        <div
          aria-hidden="true"
          className="mt-5 mx-auto w-[196px] h-3.5 border-2 border-[#7c654b] bg-[#140e09] p-0.5 grid grid-cols-6 gap-0.5"
        >
          {[0, 1, 2, 3, 4, 5].map((idx) => (
            <span
              key={idx}
              className="block h-full bg-[#f4d18b] animate-home-load-pip"
              style={{ animationDelay: `${idx * 120}ms` }}
            />
          ))}
        </div>
      </div>
    </div>
  );
};
