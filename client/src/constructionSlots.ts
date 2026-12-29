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

export const CONSTRUCTION_SLOTS: readonly ConstructionSlot[] = [
  { id: "plot-01", corners: [278,300,320,294,326,329,284,335], spark: [302,314], secondarySpark: [314,324], zone: "west", size: "small", allowedBuildingTypes: ["kiosk", "shop", "workshop"] },
  { id: "plot-02", corners: [330,292,372,286,378,321,336,327], spark: [354,306], secondarySpark: [366,316], zone: "west", size: "small", allowedBuildingTypes: ["kiosk", "shop", "workshop"] },
  { id: "plot-03", corners: [382,284,424,278,430,313,388,319], spark: [406,298], secondarySpark: [418,308], zone: "east", size: "small", allowedBuildingTypes: ["kiosk", "shop", "workshop"] },
  { id: "plot-04", corners: [850,313,892,307,898,342,856,348], spark: [874,327], secondarySpark: [886,337], zone: "east", size: "small", allowedBuildingTypes: ["kiosk", "shop", "workshop"] },
  { id: "plot-05", corners: [902,305,944,299,950,334,908,340], spark: [926,319], secondarySpark: [938,329], zone: "east", size: "small", allowedBuildingTypes: ["kiosk", "shop", "workshop"] },
  { id: "plot-06", corners: [954,297,996,291,1002,326,960,332], spark: [978,311], secondarySpark: [990,321], zone: "east", size: "small", allowedBuildingTypes: ["kiosk", "shop", "workshop"] }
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
  return `M ${x1} ${y1} l 8 0 M ${x2} ${y2} l 0 8 M ${x3} ${y3} l -8 0 M ${x4} ${y4} l 0 -8`;
}
