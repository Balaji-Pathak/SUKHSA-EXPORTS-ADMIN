import type { ModelSpecKey } from "./fields";

/**
 * The product sheet's models, in the order form's spelling.
 *   MODEL NO. "14JT 3MM E" -> Size 14JT, Plate 3 MM, Variant E
 *   THALA = Plate · LOCAL = TIGER · HOPPER = Hoper · "70*3 MM" -> "70-3 MM" · Glass ignored
 *   "H/L", "NORMAL/ANGLE" = more than one allowed value (picked per order); Belt is always one value
 *   Color "OPTIONAL" and the Brand list are not part of a model (chosen for every order item).
 * Notes mark the few cells that needed interpretation.
 */
export interface SheetModel {
  size: string;
  plate: string;
  variant: string;
  specs: Record<ModelSpecKey, string[]>;
  note?: string;
}

const P8 = ['8" 2-1 H', '8" 2-1 L'];
const P10 = ['10" 2-1 H', '10" 2-1 L'];
/** Belt is one fixed value per model. "LOCAL/FENNER" in the sheet -> B41 TIGER; other belts go in Special requirements. */
const B41 = ["B41 TIGER"];

const m = (size: string, plate: string, variant: string, s: Partial<Record<ModelSpecKey, string[]>>, note?: string): SheetModel => ({
  size,
  plate,
  variant,
  specs: {
    angle: s.angle ?? ["70-3 MM"],
    khuta: s.khuta ?? ["SQUARE"],
    pulley: s.pulley ?? ['8" 2-1 L'],
    stone: s.stone ?? ["RED"],
    belt: s.belt ?? ["B41 TIGER"],
    shaft: s.shaft ?? ["30MM"],
    handi: s.handi ?? ["LIGHT"],
    hoper: s.hoper ?? ["NORMAL"],
  },
  note,
});

export const SHEET_MODELS: SheetModel[] = [
  m("14JT", "3 MM", "E", { angle: ["55-14 G"], khuta: ["GOL"] }),
  m("14JT", "3 MM", "R", { khuta: ["GOL"] }),
  m("14JT", "3 MM", "H", { pulley: P8 }),
  m("14JT", "4 MM", "E", { angle: ["55-14 G"], khuta: ["GOL"] }),
  m("14JT", "4 MM", "H", { pulley: P8 }),
  m("14JT", "6 MM", "E", { khuta: ["GOL"] }),
  m("14JT", "6 MM", "H", { pulley: P8, belt: B41, hoper: ["NORMAL", "ANGLE"] }),
  m("14JT", "7 MM", "R", { pulley: ['8" 2-1 H'], belt: B41, hoper: ["NORMAL", "ANGLE"] }),
  m("14JT", "7 MM", "H", { angle: ["60-4 MM"], pulley: ['8" 2-1 H'], belt: B41, shaft: ["40MM"], hoper: ["NORMAL", "ANGLE", "WELDING"] }),
  m("16JT", "4 MM", "L", { pulley: ['10" 2-1 L'], belt: ["B46 TIGER"] }),
  m("16JT", "5 MM", "H", { pulley: P10, belt: ["B46 TIGER"] }),
  m("16JT", "8 MM", "H", { angle: ["80-3 MM"], pulley: P10, belt: ["B46 TIGER"], handi: ["HEAVY"] }),
  m("18JT", "8 MM", "H", { pulley: P8, belt: ["B49 TIGER"], handi: ["HEAVY"] }),
  m("18JT", "10 MM", "H", { angle: ["80-3 MM"], pulley: [...P10, '10" 2 B'], belt: ["B49 TIGER"], shaft: ["40MM"], handi: ["40MM HANDI"] }, 'Sheet pulley "10" 2IN1 OR 10*2B": 10" 2-1 H/L or 10" 2 B.'),
  m("18JT", "4 MM", "H", { pulley: ['10" 2-1 L'], belt: ["B49 TIGER"] }),
];
