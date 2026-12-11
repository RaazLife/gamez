import Image from "next/image";

type BrandWatermarkVariant = "frame" | "thumbnail" | "feature" | "micro";

type BrandWatermarkProps = { variant?: BrandWatermarkVariant };

const imageSizes: Record<BrandWatermarkVariant, number> = {
  frame: 20,
  thumbnail: 14,
  feature: 16,
  micro: 12,
};

export function BrandWatermark({ variant = "thumbnail" }: BrandWatermarkProps) {
  return (
    <span className={`brand-watermark brand-watermark-${variant}`} aria-hidden="true">
      <Image src="/brand-mark.svg" alt="" width={imageSizes[variant]} height={imageSizes[variant]} />
      <span>PlayThox</span>
    </span>
  );
}
