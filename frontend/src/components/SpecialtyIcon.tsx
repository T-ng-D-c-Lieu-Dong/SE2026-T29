import type { ReactNode } from "react";
import {
  BabyIcon,
  DropletIcon,
  EarIcon,
  HeartPulseIcon,
  MedicalCrossIcon,
  StethoscopeIcon,
} from "./Icons";

/** The icon of a specialty, by its code; a medical cross for one the clinic adds later. */
export function SpecialtyIcon({ code }: { code: string }): ReactNode {
  switch (code) {
    case "noi-tong-quat":
      return <StethoscopeIcon />;
    case "tim-mach":
      return <HeartPulseIcon />;
    case "nhi-khoa":
      return <BabyIcon />;
    case "da-lieu":
      return <DropletIcon />;
    case "tai-mui-hong":
      return <EarIcon />;
    default:
      return <MedicalCrossIcon />;
  }
}
