type Point = { x: number; y: number };
type EditTarget = [Point] | [Point, Point];

type DragState = {
  pointerId: number;
  origin: Point;
  points: { point: Point; initial: Point }[];
};

export type { Point, EditTarget, DragState };
