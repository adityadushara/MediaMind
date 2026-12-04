"use client";

import React from "react";
import { useMediaSrc } from "@/lib/useMediaSrc";

/**
 * Private media needs the session token in the URL, which only exists after
 * auth resolves. This renders through the token-aware hook so a signed-out
 * first paint can never leave a permanently broken frame.
 */
export function AuthedImage({
  src,
  alt,
  className,
  ...rest
}: React.ImgHTMLAttributes<HTMLImageElement> & { src: string | null | undefined }) {
  const resolved = useMediaSrc(src);
  return (
    /* eslint-disable-next-line @next/next/no-img-element */
    <img src={resolved} alt={alt} className={className} referrerPolicy="no-referrer" {...rest} />
  );
}
