export type ConstructionSlot = {
  id: string;
  // Coordinates use the shared 1280x720 courtyard artwork space.
  corners: readonly [number, number, number, number, number, number, number, number];
  spark: readonly [number, number];
  secondarySpark: readonly [number, number];
  zone: "west" | "east";
  size: "small" | "medium" | "large";
  allowedBuildingTypes: readonly string[];
};

// Three substantial building pads beside each residential wing; the central monument plaza stays open.
export const CONSTRUCTION_SLOTS: readonly ConstructionSlot[] = [
  { id: "plot-01", corners: [198,320,278,306,291,375,211,391], spark: [244,347], secondarySpark: [267,369], zone: "west", size: "large", allowedBuildingTypes: ["kiosk", "shop", "workshop"] },
  { id: "plot-02", corners: [286,305,366,291,379,360,299,376], spark: [332,332], secondarySpark: [355,354], zone: "west", size: "large", allowedBuildingTypes: ["kiosk", "shop", "workshop"] },
  { id: "plot-03", corners: [374,290,454,276,467,345,387,361], spark: [420,317], secondarySpark: [443,339], zone: "west", size: "large", allowedBuildingTypes: ["kiosk", "shop", "workshop"] },
  { id: "plot-04", corners: [813,330,893,316,906,385,826,401], spark: [859,357], secondarySpark: [882,379], zone: "east", size: "large", allowedBuildingTypes: ["kiosk", "shop", "workshop"] },
  { id: "plot-05", corners: [901,315,981,301,994,370,914,386], spark: [947,342], secondarySpark: [970,364], zone: "east", size: "large", allowedBuildingTypes: ["kiosk", "shop", "workshop"] },
  { id: "plot-06", corners: [989,300,1069,286,1082,355,1002,371], spark: [1035,327], secondarySpark: [1058,349], zone: "east", size: "large", allowedBuildingTypes: ["kiosk", "shop", "workshop"] }
];

export function slotPolygon(corners: ConstructionSlot["corners"], inset = 0): string {
  const [x1,y1,x2,y2,x3,y3,x4,y4] = corners;
  const cx = (x1+x2+x3+x4)/4, cy = (y1+y2+y3+y4)/4;
  return [[x1,y1],[x2,y2],[x3,y3],[x4,y4]].map(([x,y]) =>
    `${cx+(x-cx)*(1-inset)} , ${cy+(y-cy)*(1-inset)}`
  ).join(" ");
}

export function slotCornerMarks(c: ConstructionSlot["corners"]): string {
  const [x1,y1,x2,y2,x3,y3,x4,y4] = c;
  return `M ${x1} ${y1} l 16 0 M ${x2} ${y2} l 0 16 M ${x3} ${y3} l -16 0 M ${x4} ${y4} l 0 -16`;
}
