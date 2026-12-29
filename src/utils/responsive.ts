import { useWindowDimensions } from 'react-native';

export type Breakpoint = 'compact' | 'medium' | 'expanded';

export function useResponsive() {
  const { width, height } = useWindowDimensions();

  const breakpoint: Breakpoint =
    width >= 900 ? 'expanded' : width >= 600 ? 'medium' : 'compact';

  const isTablet = breakpoint === 'expanded';
  const isMedium = breakpoint === 'medium';
  const isCompact = breakpoint === 'compact';
  const isLandscape = width > height;

  const horizontalPadding = isTablet ? 28 : isMedium ? 22 : 16;
  const contentMaxWidth = isTablet ? 1160 : isMedium ? 840 : 600;
  const gridColumns = isTablet ? 3 : isMedium ? 2 : 1;

  return {
    width,
    height,
    breakpoint,
    isTablet,
    isMedium,
    isCompact,
    isLandscape,
    horizontalPadding,
    contentMaxWidth,
    gridColumns,
  };
}
