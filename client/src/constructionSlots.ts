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

// Six larger plots follow the two building wings; the monument and central square stay clear.
export const CONSTRUCTION_SLOTS: readonly ConstructionSlot[] = [
  { id: "plot-01", corners: [224,330,286,320,296,374,234,386], spark: [260,350], secondarySpark: [278,366], zone: "west", size: "medium", allowedBuildingTypes: ["kiosk", "shop", "workshop"] },
  { id: "plot-02", corners: [290,320,352,309,362,363,300,375], spark: [326,342], secondarySpark: [344,358], zone: "west", size: "medium", allowedBuildingTypes: ["kiosk", "shop", "workshop"] },
  { id: "plot-03", corners: [356,309,418,299,428,352,366,364], spark: [392,331], secondarySpark: [410,347], zone: "west", size: "medium", allowedBuildingTypes: ["kiosk", "shop", "workshop"] },
  { id: "plot-04", corners: [862,340,924,329,934,383,872,395], spark: [898,360], secondarySpark: [916,377], zone: "east", size: "medium", allowedBuildingTypes: ["kiosk", "shop", "workshop"] },
  { id: "plot-05", corners: [928,329,990,318,1000,372,938,384], spark: [964,349], secondarySpark: [982,366], zone: "east", size: "medium", allowedBuildingTypes: ["kiosk", "shop", "workshop"] },
  { id: "plot-06", corners: [994,318,1056,307,1066,361,1004,373], spark: [1030,338], secondarySpark: [1048,355], zone: "east", size: "medium", allowedBuildingTypes: ["kiosk", "shop", "workshop"] }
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
  return `M ${x1} ${y1} l 13 0 M ${x2} ${y2} l 0 13 M ${x3} ${y3} l -13 0 M ${x4} ${y4} l 0 -13`;
}
