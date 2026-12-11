import Image from "next/image";
import Link from "next/link";
import type { MouseEventHandler } from "react";

type BrandLogoProps = {
  className?: string;
  priority?: boolean;
  onClick?: MouseEventHandler<HTMLAnchorElement>;
};

export function BrandLogo({ className = "", priority = false, onClick }: BrandLogoProps) {
  return (
    <Link className={`brand brand-playthox${className ? ` ${className}` : ""}`} href="/" aria-label="PlayThox home" onClick={onClick}>
      <Image src="/brand-mark.svg" alt="" width={38} height={38} priority={priority} />
      <span className="brand-wordmark"><span>Play</span><span className="brand-wordmark-accent">Thox</span></span>
      <span className="brand-spark" aria-hidden="true">✦</span>
    </Link>
  );
}
