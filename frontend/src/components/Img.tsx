import type { ImgHTMLAttributes, SyntheticEvent } from 'react';
import { PLACEHOLDER_IMAGE } from '../lib/config';

/** <img> that loads lazily and swaps in a neutral placeholder if the picture fails to load. */
export function Img(props: ImgHTMLAttributes<HTMLImageElement>) {
  const onError = (e: SyntheticEvent<HTMLImageElement>) => {
    const img = e.currentTarget;
    // Compare first, so a failing placeholder cannot cause an endless loop of errors.
    if (img.src !== PLACEHOLDER_IMAGE) img.src = PLACEHOLDER_IMAGE;
  };
  return <img loading="lazy" decoding="async" {...props} onError={onError} />;
}
