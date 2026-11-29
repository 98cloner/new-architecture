import type {CSSProperties, ReactNode} from 'react';
import {tokenVars} from './tokens';
import {useAppearance} from './appearance';

export const FONT = "-apple-system, BlinkMacSystemFont, 'SF Pro Text', 'SF Pro Display', system-ui, sans-serif";

/** Re-applies the iOS tokens, type and ink to content that is presented away from the page (sheets, popovers). */
export function Pane({children, className, style}: {children: ReactNode; className?: string; style?: CSSProperties}) {
  const {scheme} = useAppearance();
  return <div className={`text-(color:--lg-label) ${className ?? ''}`} style={{...tokenVars(scheme), fontFamily: FONT, ...style}}>{children}</div>;
}
