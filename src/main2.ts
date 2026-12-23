import './style.css'
import * as PIXI from 'pixi.js';
import viteLogo from '/vite.svg';
import kiwi from '/kiwi.png';
import type { DragState, EditTarget, Point } from './types';

// Create the application helper and add its render target to the page
let app = new PIXI.Application();
await app.init({ background: '#1099bb', resizeTo: window });
document.body.appendChild(app.canvas);
const board = app.stage.addChild(new PIXI.Container());

let promise = new Promise((resolve) => {
  let img = new Image();
  img.src = kiwi;
  img.onload = async () => {  
    // 创建canvas来转换图片为base64
    const canvas = document.createElement('canvas');
    canvas.width = img.width;
    canvas.height = img.height;
    const ctx = canvas.getContext('2d');
    ctx?.drawImage(img, 0, 0);
    const base64Url = canvas.toDataURL('image/png');
    await PIXI.Assets.load({ alias: 'kiwi', src: base64Url });
    resolve(base64Url);
  };
});
await PIXI.Assets.load({ alias: 'vite', src: viteLogo });
await promise;
const texture = PIXI.Assets.get('vite');

// Create the sprite and add it to the stage
let sprite = PIXI.Sprite.from(texture);
board.addChild(sprite);
sprite.pivot.x = sprite.width / 2;
sprite.pivot.y = sprite.height / 2;
sprite.y = 100;

// Add a ticker callback to move the sprite back and forth
let elapsed = 0.0;
app.ticker.add((ticker) => {
  const delta = ticker.deltaTime;
  elapsed += delta;
  sprite.x = 100.0 + Math.cos(elapsed / 50.0) * 100.0;
  sprite.rotation -= delta * 0.01;
});

sprite.eventMode = 'static';
sprite.on('pointerdown', () => { console.log('sprite pointer down'); })

const startDrawing = document.querySelector<HTMLButtonElement>('#start-drawing')!;
const clearDrawing = document.querySelector<HTMLButtonElement>('#clear-drawing')!;
const drawingStatus = document.querySelector<HTMLElement>('#drawing-status')!;
const completedPolygons = new PIXI.Graphics();
const editHighlight = new PIXI.Graphics();
const preview = new PIXI.Graphics();
const draft = new PIXI.Graphics();
board.addChild(completedPolygons, editHighlight, preview, draft);
app.canvas.classList.add('drawing-canvas');

const snapRadius = 10;
const vertexHitRadius = 9;
const edgeHitRadius = 7;
const minZoom = 0.25;
const maxZoom = 4;
const polygons: Point[][] = [];
let vertices: Point[] | null = null;
let selectedTarget: EditTarget | null = null;
let hoveredTarget: EditTarget | null = null;
let drag: DragState | null = null;

function drawEdges(graphics: PIXI.Graphics, points: Point[], closed: boolean) {
  graphics.moveTo(points[0].x, points[0].y);
  for (const point of points.slice(1)) graphics.lineTo(point.x, point.y);
  if (closed) graphics.closePath();
  graphics.stroke({ color: 0xffffff, width: 3, cap: 'round', join: 'round' });
}

function redrawPolygons() {
  completedPolygons.clear();
  for (const polygon of polygons) drawEdges(completedPolygons, polygon, true);
  for (const polygon of polygons) {
    for (const point of polygon) {
      completedPolygons.circle(point.x, point.y, 4).fill(0xffdd60);
    }
  }
}

function redrawEditHighlight() {
  editHighlight.clear();
  drawEditTarget(hoveredTarget, 0xa5f3fc, 6, 5);
  drawEditTarget(selectedTarget, 0x22ffff, 8, 7);
}

function drawEditTarget(target: EditTarget | null, color: number, radius: number, width: number) {
  if (!target) return;
  const [start, end] = target;
  if (end) {
    editHighlight.moveTo(start.x, start.y).lineTo(end.x, end.y)
      .stroke({ color, width, cap: 'round' });
  } else {
    editHighlight.circle(start.x, start.y, radius).fill(color);
  }
}

function clearEditSelection() {
  endDrag();
  selectedTarget = null;
  hoveredTarget = null;
  redrawEditHighlight();
}

startDrawing.disabled = false;
clearDrawing.disabled = false;
drawingStatus.textContent = '点击「开始绘图」添加多边形';
startDrawing.addEventListener('click', () => {
  if (vertices) return;
  clearEditSelection();
  vertices = [];
  startDrawing.disabled = true;
  startDrawing.textContent = '绘图中';
  app.canvas.classList.add('is-drawing');
  drawingStatus.textContent = '在画布上单击鼠标左键，添加第一个点';
});

function exitDrawingMode(message: string) {
  vertices = null;
  preview.clear();
  draft.clear();
  app.canvas.classList.remove('is-drawing');
  startDrawing.disabled = false;
  startDrawing.textContent = '开始绘图';
  drawingStatus.textContent = message;
}

clearDrawing.addEventListener('click', () => {
  clearEditSelection();
  polygons.length = 0;
  redrawPolygons();
  sprite.visible = false;
  exitDrawingMode('画板已清空，点击「开始绘图」重新绘制');
});

function getScreenPoint(event: MouseEvent): Point | null {
  const bounds = app.canvas.getBoundingClientRect();
  if (bounds.width === 0 || bounds.height === 0) return null;
  return {
    x: (event.clientX - bounds.left) * app.screen.width / bounds.width,
    y: (event.clientY - bounds.top) * app.screen.height / bounds.height,
  };
}

function toBoardPoint(point: Point): Point {
  return {
    x: (point.x - board.x) / board.scale.x,
    y: (point.y - board.y) / board.scale.y,
  };
}

function getCanvasPoint(event: MouseEvent): Point | null {
  const point = getScreenPoint(event);
  return point && toBoardPoint(point);
}

app.canvas.addEventListener('wheel', (event) => {
  event.preventDefault();
  if (drag || event.deltaY === 0) return;

  const screenPoint = getScreenPoint(event);
  if (!screenPoint) return;
  const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? app.screen.height : 1;
  const scale = Math.min(maxZoom, Math.max(minZoom, board.scale.x * Math.exp(-event.deltaY * unit * 0.002)));
  if (scale === board.scale.x) return;

  const anchor = toBoardPoint(screenPoint);
  board.scale.set(scale);
  board.position.set(screenPoint.x - anchor.x * scale, screenPoint.y - anchor.y * scale);

  if (vertices !== null) {
    redrawDraftGeometry(vertices);
    redrawPreview(anchor);
  } else {
    updateEditHover(anchor);
  }
}, { passive: false });

function distanceToSegment(point: Point, start: Point, end: Point): number {
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const lengthSquared = dx * dx + dy * dy;
  const projection = lengthSquared === 0 ? 0
    : ((point.x - start.x) * dx + (point.y - start.y) * dy) / lengthSquared;
  const t = Math.max(0, Math.min(1, projection));
  return Math.hypot(point.x - (start.x + t * dx), point.y - (start.y + t * dy));
}

function hitTest(point: Point): EditTarget | null {
  const vertexTolerance = vertexHitRadius / board.scale.x;
  const edgeTolerance = edgeHitRadius / board.scale.x;
  let vertex: Point | null = null;
  let edge: [Point, Point] | null = null;
  let vertexDistance = Infinity;
  let edgeDistance = Infinity;
  for (let polygonIndex = polygons.length - 1; polygonIndex >= 0; polygonIndex--) {
    const polygon = polygons[polygonIndex];
    for (const [index, start] of polygon.entries()) {
      const distance = Math.hypot(point.x - start.x, point.y - start.y);
      if (distance <= vertexTolerance && distance < vertexDistance) {
        vertex = start;
        vertexDistance = distance;
      }
      const end = polygon[(index + 1) % polygon.length];
      const distanceToEdge = distanceToSegment(point, start, end);
      if (distanceToEdge <= edgeTolerance && distanceToEdge < edgeDistance) {
        edge = [start, end];
        edgeDistance = distanceToEdge;
      }
    }
  }
  return vertex ? [vertex] : edge;
}

function endDrag() {
  const active = drag;
  drag = null;
  app.canvas.classList.remove('can-drag', 'is-dragging');
  if (active && app.canvas.hasPointerCapture(active.pointerId)) {
    app.canvas.releasePointerCapture(active.pointerId);
  }
}

app.canvas.addEventListener('pointerdown', (event) => {
  if (vertices !== null || drag || event.button !== 0) return;
  const origin = getCanvasPoint(event);
  const points = origin && hitTest(origin);
  selectedTarget = points;
  hoveredTarget = null;
  redrawEditHighlight();
  if (!origin || !points) return;
  app.canvas.setPointerCapture(event.pointerId);
  drag = { pointerId: event.pointerId, origin, points: points.map((point) => ({ point, initial: { ...point } })) };
  app.canvas.classList.add('is-dragging');
});

function updateEditHover(cursor: Point | null) {
  const target = cursor && hitTest(cursor);
  app.canvas.classList.toggle('can-drag', target !== null);
  if (target?.[0] !== hoveredTarget?.[0] || target?.[1] !== hoveredTarget?.[1]) {
    hoveredTarget = target;
    redrawEditHighlight();
  }
}

app.canvas.addEventListener('pointermove', (event) => {
  if (vertices !== null) return;
  const cursor = getCanvasPoint(event);
  if (drag) {
    if (event.pointerId !== drag.pointerId || !cursor) return;
    for (const { point, initial } of drag.points) {
      point.x = initial.x + (cursor.x - drag.origin.x);
      point.y = initial.y + (cursor.y - drag.origin.y);
    }
    redrawPolygons();
    redrawEditHighlight();
  } else {
    updateEditHover(cursor);
  }
});

function finishPointerDrag(event: PointerEvent) {
  if (drag?.pointerId === event.pointerId) endDrag();
}

app.canvas.addEventListener('pointerup', finishPointerDrag);
app.canvas.addEventListener('pointercancel', finishPointerDrag);
app.canvas.addEventListener('lostpointercapture', finishPointerDrag);
app.canvas.addEventListener('pointerleave', () => {
  app.canvas.classList.remove('can-drag');
  if (hoveredTarget) {
    hoveredTarget = null;
    redrawEditHighlight();
  }
});

function getSnappedStart(point: Point): Point | undefined {
  const start = vertices?.[0];
  if (start && Math.hypot(point.x - start.x, point.y - start.y) <= snapRadius / board.scale.x) {
    return start;
  }
}

function redrawPreview(point: Point | null) {
  preview.clear();
  if (!vertices?.length || !point) return;
  const snappedStart = getSnappedStart(point);
  const target = snappedStart ?? point;
  const last = vertices[vertices.length - 1];
  const dx = target.x - last.x;
  const dy = target.y - last.y;
  const length = Math.hypot(dx, dy);
  if (length === 0) return;

  const dashLength = 8 / board.scale.x;
  const gapLength = 6 / board.scale.x;
  for (let start = 0; start < length; start += dashLength + gapLength) {
    const end = Math.min(start + dashLength, length);
    preview.moveTo(last.x + dx * start / length, last.y + dy * start / length);
    preview.lineTo(last.x + dx * end / length, last.y + dy * end / length);
  }
  preview.stroke({ color: snappedStart ? 0xffdd60 : 0xffffff, width: 2 });
}

function redrawDraftGeometry(points: Point[]) {
  draft.clear();
  if (points.length > 1) drawEdges(draft, points, false);
  for (const [index, vertex] of points.entries()) {
    draft.circle(vertex.x, vertex.y, index === 0 ? 5 : 4)
      .fill(index === 0 ? 0xffdd60 : 0xffffff);
  }
  if (points.length >= 3) {
    draft.circle(points[0].x, points[0].y, snapRadius / board.scale.x)
      .stroke({ color: 0xffdd60, width: 2 / board.scale.x });
  }
}

function redrawDraft(points: Point[]) {
  redrawDraftGeometry(points);
  drawingStatus.textContent = points.length === 0
    ? '在画布上单击鼠标左键，添加第一个点'
    : points.length >= 3
      ? `已添加 ${points.length} 个点，点击黄色起点闭合（右键撤回）`
      : `已添加 ${points.length} 个点，至少需要三个点（右键撤回）`;
}

app.canvas.addEventListener('mousemove', (event) => {
  if (vertices?.length) redrawPreview(getCanvasPoint(event));
});

app.canvas.addEventListener('mouseleave', () => preview.clear());

app.canvas.addEventListener('mousedown', (event) => {
  if (event.button !== 2 || !vertices?.length) return;
  vertices.pop();
  redrawDraft(vertices);
  redrawPreview(getCanvasPoint(event));
});

app.canvas.addEventListener('contextmenu', (event) => {
  if (vertices !== null) event.preventDefault();
});

app.canvas.addEventListener('click', (event) => {
  if (!vertices || event.button !== 0) return;

  const point = getCanvasPoint(event);
  if (!point) return;
  if (getSnappedStart(point)) {
    if (vertices.length < 3) {
      drawingStatus.textContent = '至少添加三个不同的点，再点击起点闭合';
      return;
    }
    polygons.push(vertices);
    redrawPolygons();
    exitDrawingMode('多边形已闭合，拖动顶点或线段可编辑');
    return;
  }

  if (vertices.some((vertex) => vertex.x === point.x && vertex.y === point.y)) return;
  vertices.push(point);
  preview.clear();
  redrawDraft(vertices);
});

app.canvas.addEventListener('touchend', ev => {
  console.log('view touchend');
  ev.preventDefault();
})
