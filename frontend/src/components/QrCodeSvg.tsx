import type { ReactNode } from "react";
import { encodeQrMatrix } from "../qrEncode";

interface QrCodeSvgProps {
  value: string;
  size?: number;
  label?: string;
}

export function QrCodeSvg({ value, size = 148, label }: QrCodeSvgProps): ReactNode {
  const matrix = encodeQrMatrix(value);
  const count = matrix.length;
  const quiet = 2;
  const viewSize = count + quiet * 2;
  const paths: string[] = [];

  for (let r = 0; r < count; r += 1) {
    for (let c = 0; c < count; c += 1) {
      if (matrix[r]?.[c]) {
        paths.push(`M${c + quiet},${r + quiet}h1v1h-1z`);
      }
    }
  }

  return (
    <svg
      className="qr-svg"
      width={size}
      height={size}
      viewBox={`0 0 ${viewSize} ${viewSize}`}
      role="img"
      aria-label={label ?? `Mã QR check-in ${value}`}
      shapeRendering="crispEdges"
    >
      <rect width={viewSize} height={viewSize} fill="#ffffff" rx="1.5" />
      <path d={paths.join("")} fill="#0f1b24" />
    </svg>
  );
}
