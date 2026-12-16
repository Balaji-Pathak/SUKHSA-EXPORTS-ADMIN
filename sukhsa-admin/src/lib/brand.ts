import type { StaticImageData } from "next/image";
import { COMPANY, type CompanyId } from "@/lib/company";
import sukhsaLogo from "@/assets/brand/sukhsa-logo.png";
import sukhsaIcon from "@/assets/brand/sukhsa-icon.png";
import sukhsaApple from "@/assets/brand/sukhsa-apple-icon.png";
import sarvottamLogo from "@/assets/brand/sarvottam-logo.png";
import sarvottamIcon from "@/assets/brand/sarvottam-icon.png";
import sarvottamApple from "@/assets/brand/sarvottam-apple-icon.png";

interface Brand {
  /** Full logo on white: pages and PDFs */
  logo: StaticImageData;
  alt: string;
  /** Logo width in the 64px top bar (about 50px tall) */
  barWidth: number;
  /** Browser tab icon and phone home-screen icon */
  icon: StaticImageData;
  appleIcon: StaticImageData;
}

const BRANDS: Record<CompanyId, Brand> = {
  sukhsa: { logo: sukhsaLogo, alt: "Sukhsa Exports – Your Trade Partner From INDIA", barWidth: 96, icon: sukhsaIcon, appleIcon: sukhsaApple },
  sarvottam: { logo: sarvottamLogo, alt: "Sarvottam Emery Stones", barWidth: 74, icon: sarvottamIcon, appleIcon: sarvottamApple },
};

/** The logo and icons of the company this deployment serves. */
export const BRAND: Brand = BRANDS[COMPANY.id];
