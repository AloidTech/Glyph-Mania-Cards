import React from 'react';
import { ArrowLeft } from 'lucide-react';

interface NotFoundPageProps {
  onBackHome: () => void;
}

/**
 * Rendered for unknown routes and for unauthorized access to protected admin routes
 * so non-admins see a standard 404 page with no hint of admin tooling.
 */
export const NotFoundPage: React.FC<NotFoundPageProps> = ({ onBackHome }) => {
  return (
    <div className="min-h-[100dvh] w-full bg-[#14100c] text-[#f3e8d6] flex items-center justify-center p-4">
      <main className="w-full max-w-md border-[4px] border-[#8b7257] bg-[#fbf4e4] text-[#1f150d] pixel-shadow-lg p-6 text-center space-y-4">
        <div className="font-px text-[42px] sm:text-[52px] leading-none text-[#14100c] tracking-wider">
          404
        </div>
        <h1 className="font-px text-[12px] text-[#4f3a26] uppercase">
          Page Not Found
        </h1>
        <p className="text-[17px] text-[#5e4730] leading-snug">
          The page you tried to open does not exist or may have been moved.
        </p>
        <div className="pt-2">
          <button
            type="button"
            onClick={onBackHome}
            className="font-px text-[9px] px-4 py-2.5 border-[3px] border-[#14100c] bg-[#14100c] hover:bg-[#2a1f15] text-[#f4d18b] pixel-shadow-sm inline-flex items-center gap-2 cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Back to Study</span>
          </button>
        </div>
      </main>
    </div>
  );
};
