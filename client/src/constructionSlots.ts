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
  { id: "plot-01", corners: [276,352,342,343,350,377,284,386], spark: [313,364], secondarySpark: [330,376], zone: "west", size: "large", allowedBuildingTypes: ["kiosk", "shop", "workshop"] },
  { id: "plot-02", corners: [168,399,270,382,284,430,182,449], spark: [226,416], secondarySpark: [253,436], zone: "west", size: "large", allowedBuildingTypes: ["kiosk", "shop", "workshop"] },
  { id: "plot-03", corners: [34,478,194,451,214,523,52,552], spark: [123,499], secondarySpark: [175,527], zone: "west", size: "large", allowedBuildingTypes: ["kiosk", "shop", "workshop"] },
  { id: "plot-04", corners: [938,352,1004,343,1002,377,936,386], spark: [970,364], secondarySpark: [949,376], zone: "east", size: "large", allowedBuildingTypes: ["kiosk", "shop", "workshop"] },
  { id: "plot-05", corners: [1010,399,1112,382,1098,449,996,430], spark: [1060,416], secondarySpark: [1033,436], zone: "east", size: "large", allowedBuildingTypes: ["kiosk", "shop", "workshop"] },
  { id: "plot-06", corners: [1086,478,1246,451,1228,552,1068,523], spark: [1165,499], secondarySpark: [1113,527], zone: "east", size: "large", allowedBuildingTypes: ["kiosk", "shop", "workshop"] }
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
