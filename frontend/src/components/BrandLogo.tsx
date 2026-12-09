/**
 * Brand logo badge for Euro Bangla iT rendered in the main sidebar navigation,
 * shared footer, public landing page, and login screens with light/dark contrast presets.
 */
// Core React library for functional component typing
import React from 'react';

// Display scale and surface contrast configuration for the corporate logo lockup
export interface BrandLogoProps {
  size?: 'xs' | 'sm' | 'md' | 'lg';
  variant?: 'onDark' | 'onLight';
  className?: string;
  imgClassName?: string;
  alt?: string;
}

// Padding and corner radius presets scaled to header, footer, and login containers
const CONTAINER_SIZE_CLASSES: Record<NonNullable<BrandLogoProps['size']>, string> = {
  xs: 'px-2 py-0.5 rounded-md',
  sm: 'px-2.5 py-1 rounded-lg',
  md: 'px-2.5 py-1 rounded-lg',
  lg: 'px-3.5 py-1.5 rounded-xl',
};

// Responsive image heights paired with each container size preset
const IMG_SIZE_CLASSES: Record<NonNullable<BrandLogoProps['size']>, string> = {
  xs: 'h-5',
  sm: 'h-6',
  md: 'h-7',
  lg: 'h-9 sm:h-10',
};

/** Renders the Euro Bangla iT logo inside a light-tinted pill sized to the surrounding backdrop. */
export const BrandLogo: React.FC<BrandLogoProps> = ({
  size = 'md',
  variant = 'onLight',
  className = '',
  imgClassName = '',
  alt = 'Euro Bangla iT',
}) => {
  // Select light-blue pill contrast matching either dark navy bars or white cards
  const surfaceClasses =
    variant === 'onDark'
      ? 'bg-[#dcf0fc] border border-blue-200/70 shadow-2xs'
      : 'bg-[#e3f2fd] border border-blue-200/80 shadow-2xs';

  return (
    <span
      className={`inline-flex items-center justify-center shrink-0 select-none ${surfaceClasses} ${CONTAINER_SIZE_CLASSES[size]} ${className}`}
    >
      <img
        src="/assets/eurobangla-logo.png"
        alt={alt}
        draggable={false}
        referrerPolicy="no-referrer"
        className={`${IMG_SIZE_CLASSES[size]} w-auto max-w-full object-contain block ${imgClassName}`}
      />
    </span>
  );
};
